import { createInterface } from "node:readline";

const send = (body) => console.log(JSON.stringify({ jsonrpc: "2.0", ...body }));
const sessionId = "fixture";
let globalPromptId;

for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, result, error } = JSON.parse(line);
  if (method === "initialize") send({ id, result: { protocolVersion: 1 } });
  if (method === "session/new") send({ id, result: { sessionId } });
  if (method === "session/prompt") {
    globalPromptId = id;
    send({ id: "read", method: "fs/read_text_file", params: { sessionId, path: "/workspace/README.md" } });
  }
  if (id === "read" && result) {
    send({
      id: "write", method: "fs/write_text_file",
      params: { sessionId, path: "/workspace/README.md", content: result.content.replaceAll("--quiet", "--silent") },
    });
  }
  if (id === "write" || error) send({ id: globalPromptId, result: { stopReason: "end_turn" } });
}
