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

export function commitText(root: string, commit: string, path: string, writable = false): string {
  const entry = git(root, ["--literal-pathspecs", "ls-tree", "-z", "--full-tree", commit, "--", path]);
  const match = /^(100644|100755) blob ([a-f0-9]+)\t([^\0]+)\0$/.exec(entry);
  if (!match || match[3] !== path || (writable && match[1] !== "100644")) {
    throw new Error(`Expected a regular tracked file at ${JSON.stringify(path)}.`);
  }

  const size = Number(git(root, ["cat-file", "-s", match[2]]));
  if (size > 128_000) throw new Error(`File exceeds the text limit: ${JSON.stringify(path)}.`);
  const content = git(root, ["cat-file", "blob", match[2]]);
  if (/[\0\uFFFD]/.test(content)) throw new Error(`Expected UTF-8 text at ${JSON.stringify(path)}.`);
  return content;
}

export function changeContext(root: string, base: string, head: string): string {
  const diff = git(root, [
    "diff", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames", base, head, "--",
  ]);
  if (Buffer.byteLength(diff) > 160_000) throw new Error("Source diff exceeds the prompt budget.");
  return diff;
}

export function commitPaths(root: string, commit: string): Set<string> {
  const paths = new Set<string>();
  for (const entry of git(root, ["ls-tree", "-r", "-t", "-z", "--full-tree", commit]).split("\0")) {
    if (entry) paths.add(entry.slice(entry.indexOf("\t") + 1));
  }
  return paths;
}
