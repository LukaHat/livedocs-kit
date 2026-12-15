import { matchesGlob } from "node:path";
import type { Config } from "./config.js";
import { changedPaths, commitPaths, commitText, resolveCommit } from "./git.js";
import { validateMarkdown } from "./validation.js";

export function checkChanges(root: string, config: Config, baseRef: string, headRef: string): number {
  const base = resolveCommit(root, baseRef);
  const head = resolveCommit(root, headRef);
  const changed = changedPaths(root, base, head).filter(
    (path) => /\.md$/i.test(path) && config.documentation.some((glob) => matchesGlob(path, glob)),
  );
  if (changed.length === 0) return 0;

  const headPaths = commitPaths(root, head);
  const basePaths = commitPaths(root, base);
  const originals = new Map<string, string>();
  const edits = new Map<string, string>();
  for (const path of changed) {
    if (!headPaths.has(path)) continue;
    originals.set(path, basePaths.has(path) ? commitText(root, base, path) : "");
    edits.set(path, commitText(root, head, path));
  }

  validateMarkdown(originals, edits, headPaths, (path) => commitText(root, head, path), {
    paths: basePaths,
    read: (path) => commitText(root, base, path),
  });
  return edits.size;
}
