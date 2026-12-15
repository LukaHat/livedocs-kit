import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { collectEdits } from "../dist/acp.js";

test("Codex image flow authenticates and collects a streamed proposal", {
  skip: process.env.LIVEDOCS_TEST_SANDBOX !== "1",
}, async (t) => {
  const image = "livedocs-test:" + randomUUID();
  const context = fileURLToPath(new URL("../examples", import.meta.url));
  execFileSync("docker", ["build", "-t", image, "-f", "-", context], {
    input: 'FROM node:22-bookworm-slim\nCOPY fake-codex.mjs /agent.mjs\nENTRYPOINT ["node","/agent.mjs"]\n',
  });
  const oldKey = process.env.CODEX_API_KEY;
  process.env.CODEX_API_KEY = "fixture-only";
  t.after(() => {
    if (oldKey === undefined) delete process.env.CODEX_API_KEY;
    else process.env.CODEX_API_KEY = oldKey;
    execFileSync("docker", ["image", "rm", image]);
  });
  const agent = { codexImage: image };
  const read = () => assert.fail("fixture does not request files");
  const edits = await collectEdits(agent, "Update the docs.", read, new Set(["README.md"]));
  assert.equal(edits.get("README.md"), "Use `--silent`.\n");
  await assert.rejects(collectEdits(agent, "Update the docs.", read, new Set()), /ACP run failed/);
});
