import { createInterface } from "node:readline";

const send = (body) => console.log(JSON.stringify({ jsonrpc: "2.0", ...body }));
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method } = JSON.parse(line);
  if (method === "initialize") send({ id, result: { protocolVersion: 1 } });
  if (method === "authenticate") send({ id, result: {} });
  if (method === "session/new") send({ id, result: { sessionId: "fixture" } });
  if (method === "session/prompt") {
    send({
      method: "session/update",
      params: {
        sessionId: "fixture",
        update: {
          sessionUpdate: "agent_message_chunk",
          content: {
            type: "text",
            text: JSON.stringify([{ path: "README.md", content: "Use `--silent`.\n" }]),
          },
        },
      },
    });
    send({ id, result: { stopReason: "end_turn" } });
  }
}
