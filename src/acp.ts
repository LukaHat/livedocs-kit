import { client, ndJsonStream, PROTOCOL_VERSION } from "@agentclientprotocol/sdk";
import { execFile, execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { Readable, Writable } from "node:stream";

const sessionRoot = "/workspace";

export type Agent = { script: string } | { codexImage: string };

export async function collectEdits(
  agentConfig: Agent,
  prompt: string,
  read: (path: string) => string,
  candidates: ReadonlySet<string>,
): Promise<Map<string, string>> {
  const container = "livedocs-" + randomUUID();
  const online = "codexImage" in agentConfig;
  const env = { ...process.env };
  let runtime: string[];
  if (online) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._:/@-]*$/.test(agentConfig.codexImage)) {
      throw new Error("Provide a valid local Docker image name.");
    }
    const key = process.env.CODEX_API_KEY || process.env.OPENAI_API_KEY;
    if (!key) throw new Error("Set CODEX_API_KEY or OPENAI_API_KEY to run Codex.");
    env.CODEX_API_KEY = key;
    runtime = ["--pull", "never", "--env", "CODEX_API_KEY", agentConfig.codexImage];
  } else {
    const script = realpathSync(agentConfig.script);
    const stat = lstatSync(script);
    if (!stat.isFile()) throw new Error("--agent-script must point to a regular file.");
    if (stat.size > 20_000) throw new Error("ACP script exceeds the 20 KB limit.");
    env.LIVEDOCS_AGENT_SOURCE = readFileSync(script).toString("base64");
    runtime = [
      "--network", "none", "--env", "LIVEDOCS_AGENT_SOURCE",
      "--entrypoint", "/usr/local/bin/node", "node:22-bookworm-slim", "--permission", "--input-type=module", "--eval",
      "const source = process.env.LIVEDOCS_AGENT_SOURCE; delete process.env.LIVEDOCS_AGENT_SOURCE; await import('data:text/javascript;base64,' + source);",
    ];
  }

  const cleanup = () => new Promise<void>((resolve) => {
    execFile("docker", ["rm", "-f", container], { timeout: 10_000 }, () => resolve());
  });

  try {
    execFileSync("docker", [
      "create", "--name", container, "--interactive", "--read-only", "--cap-drop", "ALL",
      "--pids-limit", "64", "--memory", online ? "768m" : "256m", "--user", "1000:1000",
      "--tmpfs", "/tmp:rw,noexec,nosuid,size=64m", "--env", "HOME=/tmp",
      "--workdir", sessionRoot, ...runtime,
    ], { stdio: "pipe", timeout: 120_000, env });
  } catch (error) {
    await cleanup();
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error("Cannot prepare the ACP container. Run Docker with Linux containers enabled. " + detail);
  }

  const agent = spawn("docker", ["start", "--attach", "--interactive", container]);

  let stderr = "";
  agent.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr = (stderr + chunk).slice(-2000);
  });

  const edits = new Map<string, string>();
  let sessionId: string | undefined;
  let policyError: Error | undefined;
  let readBudget = 512_000;
  function checkedPath(requestSession: string, path: string): string {
    if (!sessionId || requestSession !== sessionId || !path.startsWith(sessionRoot + "/")) {
      throw new Error("File request is outside the active workspace.");
    }
    const relative = path.slice(sessionRoot.length + 1);
    if (!relative.split("/").every((part) => part && part !== "." && part !== ".." && part !== ".git")
      || /[\\:\x00-\x1f\x7f]/.test(relative)) {
      throw new Error("Invalid workspace path.");
    }
    return relative;
  }

  let response = "";
  const app = client()
    .onNotification("session/update", ({ params }) => {
      const { update } = params;
      if (!online || params.sessionId !== sessionId || update.sessionUpdate !== "agent_message_chunk"
        || update.content.type !== "text") return;
      response += update.content.text;
      if (response.length > 800_000) {
        policyError = new Error("ACP response exceeds the output budget.");
        connection.close(policyError);
      }
    })
    .onRequest("session/request_permission", () => ({ outcome: { outcome: "cancelled" } }))
    .onRequest("fs/read_text_file", ({ params: { sessionId: id, path, line, limit } }) => {
      const file = checkedPath(id, path);
      let content = edits.get(file) ?? read(file);
      if (line != null || limit != null) {
        const start = (line ?? 1) - 1;
        const lines = content.split("\n");
        content = lines.slice(start, limit == null ? undefined : start + limit).join("\n");
      }
      readBudget -= Buffer.byteLength(content);
      if (readBudget < 0) throw new Error("ACP read budget exceeded.");
      return { content };
    })
    .onRequest("fs/write_text_file", ({ params: { sessionId: id, path, content } }) => {
      try {
        const file = checkedPath(id, path);
        if (online || !candidates.has(file)) throw new Error("Agent attempted to write outside the documentation candidates.");
        if (Buffer.byteLength(content) > 128_000 || /[\0\uFFFD]/.test(content)) {
          throw new Error("Agent proposed non-text content or exceeded the per-file limit.");
        }
        edits.set(file, content);
        return {};
      } catch (error) {
        policyError = error instanceof Error ? error : new Error(String(error));
        throw policyError;
      }
    });

  const stream = ndJsonStream(
    Writable.toWeb(agent.stdin),
    Readable.toWeb(agent.stdout) as ReadableStream<Uint8Array>,
  );
  const connection = app.connect(stream);
  agent.once("error", (error) => connection.close(error));
  agent.stdin.on("error", (error) => connection.close(error));
  const timeout = setTimeout(() => connection.close(new Error("ACP agent timed out.")), online ? 180_000 : 60_000);

  try {
    const initialized = await connection.agent.request("initialize", {
      protocolVersion: PROTOCOL_VERSION,
      clientCapabilities: { fs: { readTextFile: true, writeTextFile: !online }, terminal: false },
    });
    if (initialized.protocolVersion !== PROTOCOL_VERSION) throw new Error("Incompatible ACP protocol version.");
    if (online) await connection.agent.request("authenticate", { methodId: "api-key" });

    const session = await connection.agent.request("session/new", { cwd: sessionRoot, mcpServers: [] });
    sessionId = session.sessionId;
    const result = await connection.agent.request("session/prompt", {
      sessionId, prompt: [{ type: "text", text: prompt }],
    });
    if (policyError) throw policyError;
    if (result.stopReason !== "end_turn") throw new Error(`ACP turn stopped with ${result.stopReason}.`);
    if (online) {
      const proposed: unknown = JSON.parse(response);
      if (!Array.isArray(proposed)) throw new Error("Expected an array of proposed documentation edits.");
      for (const edit of proposed) {
        if (!edit || typeof edit.path !== "string" || !candidates.has(edit.path) || edits.has(edit.path)
          || typeof edit.content !== "string" || Buffer.byteLength(edit.content) > 128_000
          || /[\0\uFFFD]/.test(edit.content)) {
          throw new Error("Codex returned an invalid, duplicate, or out-of-scope documentation edit.");
        }
        edits.set(edit.path, edit.content);
      }
    }
    return edits;
  } catch (error) {
    if (policyError) throw policyError;
    const detail = online ? "Verify the image, API key, and plain JSON response format."
      : error instanceof Error ? error.message : String(error);
    throw new Error(`ACP run failed: ${detail}${!online && stderr.trim() ? "\n" + stderr.trim() : ""}`);
  } finally {
    clearTimeout(timeout);
    connection.close();
    agent.kill("SIGKILL");
    await cleanup();
  }
}
