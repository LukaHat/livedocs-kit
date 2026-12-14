import { matchesGlob } from "node:path";
import type { Config } from "./config.js";
import { changedPaths, resolveCommit } from "./git.js";

export function planChanges(root: string, config: Config, baseRef: string, headRef: string) {
  const base = resolveCommit(root, baseRef);
  const head = resolveCommit(root, headRef);
  const changed = changedPaths(root, base, head);
  const source = changed.filter(
    (path) => !config.documentation.some((glob) => matchesGlob(path, glob)),
  );

  const candidates = new Map<string, Set<string>>();
  const unmapped = [];
  for (const path of source) {
    const rules = config.mappings.filter((rule) => matchesGlob(path, rule.source));
    if (rules.length === 0) unmapped.push(path);
    for (const rule of rules) {
      for (const doc of rule.docs) {
        const paths = candidates.get(doc) ?? new Set<string>();
        paths.add(path);
        candidates.set(doc, paths);
      }
    }
  }

  return {
    base,
    head,
    status: changed.length === 0 ? "no-changes"
      : source.length === 0 ? "docs-only"
      : candidates.size === 0 ? "no-candidates"
      : "ready",
    changed,
    candidates: Array.from(candidates, ([path, sources]) => ({ path, sources: [...sources] })),
    unmapped,
  };
}
