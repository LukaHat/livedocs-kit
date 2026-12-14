import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));

test("the CLI scopes a code change and skips a documentation-only range", (t) => {
  const root = mkdtempSync(join(tmpdir(), "livedocs-kit-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" });
  const invoke = (...args) => execFileSync(process.execPath, [cli, ...args], {
    cwd: root, encoding: "utf8", stdio: "pipe",
  });
  const plan = (...args) => JSON.parse(invoke("plan", ...args));
  const commit = (message) => {
    git("add", ".");
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
      "-c", "commit.gpgsign=false", "commit", "-m", message);
  };

  git("init");
  invoke("init");
  const duplicate = spawnSync(process.execPath, [cli, "init"], { cwd: root });
  assert.equal(duplicate.status, 1);
  mkdirSync(join(root, "src"));
  const source = join(root, "src", "cli flags.txt");
  writeFileSync(source, "--quiet\n");
  writeFileSync(join(root, "README.md"), "Use `--quiet`.\n");
  commit("Initial CLI docs");

  writeFileSync(source, "--silent\n");
  commit("Rename quiet flag");
  const before = git("status", "--porcelain");
  const result = plan("--base", "HEAD~1");
  assert.equal(result.status, "ready");
  assert.deepEqual(result.candidates, [{ path: "README.md", sources: ["src/cli flags.txt"] }]);
  assert.equal(git("status", "--porcelain"), before);
  assert.equal(plan("--base", "HEAD").status, "no-changes");

  writeFileSync(join(root, "README.md"), "Use `--silent`.\n");
  commit("Update README");
  assert.equal(plan("--base", "HEAD~1").status, "docs-only");
  assert.equal(plan("--base", "HEAD~2").status, "ready");
});
