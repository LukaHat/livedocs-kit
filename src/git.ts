import { execFileSync } from "node:child_process";

function git(cwd: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export function repositoryRoot(cwd: string): string {
  return git(cwd, ["rev-parse", "--show-toplevel"]).trimEnd();
}

export function resolveCommit(root: string, rev: string): string {
  try {
    return git(root, ["rev-parse", "--verify", "--end-of-options", rev + "^{commit}"]).trim();
  } catch {
    throw new Error(`Cannot resolve ${JSON.stringify(rev)} to a commit.`);
  }
}

export function changedPaths(root: string, base: string, head: string): string[] {
  return git(root, ["diff", "--no-ext-diff", "--no-renames", "--name-only", "-z", base, head, "--"])
    .split("\0").filter(Boolean);
}
