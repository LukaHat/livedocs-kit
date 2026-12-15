import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  if (process.env.LIVEDOCS_TEST_SANDBOX === "1") {
    const script = fileURLToPath(new URL("../examples/fake-agent.mjs", import.meta.url));
    const patch = invoke("run", "--base", "HEAD~1", "--agent-script", script);
    assert.match(patch, /\+Use `--silent`/);
    execFileSync("git", ["apply", "--check", "-"], { cwd: root, input: patch });
    assert.equal(git("status", "--porcelain"), before);
    const deniedScript = join(root, "denied.mjs");
    writeFileSync(deniedScript, readFileSync(script, "utf8").replace(
      `path: "/workspace/README.md", content:`, `path: "/workspace/src/cli flags.txt", content:`,
    ));
    const denied = spawnSync(process.execPath, [cli, "run", "--base", "HEAD~1", "--agent-script", deniedScript], { cwd: root, encoding: "utf8" });
    assert.equal(denied.status, 1);
    assert.equal(denied.stdout, "");
    assert.match(denied.stderr, /outside the documentation candidates/);
    rmSync(deniedScript);
    const brokenScript = join(root, "broken.mjs");
    writeFileSync(brokenScript, readFileSync(script, "utf8").replace(
      '"--silent")', '"--silent") + "\\n[Broken](missing.md)\\n"',
    ));
    const broken = spawnSync(process.execPath, [cli, "run", "--base", "HEAD~1", "--agent-script", brokenScript], {
      cwd: root, encoding: "utf8",
    });
    assert.equal(broken.status, 1);
    assert.equal(broken.stdout, "");
    assert.match(broken.stderr, /README.md:3: Missing link target/);
    rmSync(brokenScript);
  }
  assert.equal(plan("--base", "HEAD").status, "no-changes");

  writeFileSync(join(root, "README.md"), "Use `--silent`.\n");
  commit("Update README");
  assert.equal(plan("--base", "HEAD~1").status, "docs-only");
  assert.equal(plan("--base", "HEAD~2").status, "ready");
  assert.match(invoke("check", "--base", "HEAD~1"), /Checked 1 Markdown file/);
  assert.match(invoke("check", "--base", "HEAD"), /No changed Markdown/);

  writeFileSync(join(root, "usage.md"), "# Quick start\n");
  writeFileSync(join(root, "README.md"), "[Guide](usage.md#quick-start)\n");
  commit("Add usage guide and link");
  assert.match(invoke("check", "--base", "HEAD~1"), /Checked 2 Markdown files/);
  rmSync(join(root, "usage.md"));
  writeFileSync(join(root, "README.md"), "# CLI\n\n[Guide](usage.md#quick-start)\n");
  git("add", "-u");
  commit("Remove guide while updating README");
  const check = spawnSync(process.execPath, [cli, "check", "--base", "HEAD~1"], {
    cwd: root, encoding: "utf8",
  });
  assert.equal(check.status, 1);
  assert.match(check.stderr, /README.md:3: Missing link target/);
  assert.equal(git("status", "--porcelain"), "");

});
