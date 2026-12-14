import { client, ndJsonStream, PROTOCOL_VERSION } from "@agentclientprotocol/sdk";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { Readable, Writable } from "node:stream";

const sessionRoot = "/workspace";

export async function collectEdits(
  agentScript: string,
  prompt: string,
  read: (path: string) => string,
  candidates: ReadonlySet<string>,
): Promise<Map<string, string>> {
  const script = realpathSync(agentScript);
  if (!lstatSync(script).isFile()) throw new Error("--agent-script must point to a regular file.");

  const container = "livedocs-" + randomUUID();
  if (lstatSync(script).size > 20_000) throw new Error("ACP script exceeds the 20 KB limit.");
  const source = readFileSync(script).toString("base64");

  const cleanup = () => spawn("docker", ["rm", "-f", container], { stdio: "ignore" })
    .on("error", () => {});

  try {
    execFileSync("docker", [
      "create", "--name", container, "--interactive", "--network", "none",
      "--read-only", "--cap-drop", "ALL",
      "--pids-limit", "64", "--memory", "256m", "--user", "1000:1000",
      "--tmpfs", "/tmp:rw,noexec,nosuid,size=32m", "--env", "HOME=/tmp",
      "--workdir", sessionRoot, "--env", "LIVEDOCS_AGENT_SOURCE",
      "--entrypoint", "/usr/local/bin/node", "node:22-bookworm-slim", "--permission", "--input-type=module", "--eval",
      "const source = process.env.LIVEDOCS_AGENT_SOURCE; delete process.env.LIVEDOCS_AGENT_SOURCE; await import('data:text/javascript;base64,' + source);",
    ], {
      stdio: "pipe", timeout: 120_000,
      env: { ...process.env, LIVEDOCS_AGENT_SOURCE: source },
    });
  } catch (error) {
    cleanup();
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

  const app = client()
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
        if (!candidates.has(file)) throw new Error("Agent attempted to write outside the documentation candidates.");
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
  const timeout = setTimeout(() => connection.close(new Error("ACP agent timed out.")), 60_000);

  try {
    const initialized = await connection.agent.request("initialize", {
      protocolVersion: PROTOCOL_VERSION,
      clientCapabilities: { fs: { readTextFile: true, writeTextFile: true }, terminal: false },
    });
    if (initialized.protocolVersion !== PROTOCOL_VERSION) throw new Error("Incompatible ACP protocol version.");

    const session = await connection.agent.request("session/new", { cwd: sessionRoot, mcpServers: [] });
    sessionId = session.sessionId;
    const result = await connection.agent.request("session/prompt", {
      sessionId, prompt: [{ type: "text", text: prompt }],
    });
    if (policyError) throw policyError;
    if (result.stopReason !== "end_turn") throw new Error(`ACP turn stopped with ${result.stopReason}.`);
    return edits;
  } catch (error) {
    if (policyError) throw policyError;
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`ACP run failed: ${detail}${stderr.trim() ? "\n" + stderr.trim() : ""}`);
  } finally {
    clearTimeout(timeout);
    connection.close();
    agent.kill("SIGKILL");
    cleanup();
  }
}
