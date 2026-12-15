import { posix } from "node:path";
import GithubSlugger from "github-slugger";
import type { Root, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { toString } from "mdast-util-to-string";
import { parseAllDocuments } from "yaml";

function* nodes(root: Root | RootContent): Generator<RootContent> {
  if ("children" in root) {
    for (const child of root.children) {
      yield child;
      yield* nodes(child);
    }
  }
}

function markdownAnchors(tree: Root): Set<string> {
  const slugger = new GithubSlugger();
  const anchors = new Set<string>();
  for (const node of nodes(tree)) {
    if (node.type === "heading") anchors.add(slugger.slug(toString(node)));
  }
  return anchors;
}

function linkIssue(
  source: string, url: string, paths: ReadonlySet<string>, anchors: (path: string) => Set<string>,
): string | undefined {
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(url)) return;
  const [address, fragment] = url.split(/#(.*)/s, 2);
  let target: string;
  let anchor: string | undefined;
  try {
    const path = decodeURIComponent(address.split("?")[0]);
    target = path === "" ? source : posix.normalize(
      path.startsWith("/") ? path.slice(1) : posix.join(posix.dirname(source), path),
    ).replace(/\/$/, "");
    anchor = fragment ? decodeURIComponent(fragment) : undefined;
  } catch {
    return `Invalid URL encoding in ${JSON.stringify(url)}`;
  }

  if (target !== "." && !paths.has(target)) return `Missing link target ${JSON.stringify(url)}`;
  if (anchor && /\.md$/i.test(target) && !anchors(target).has(anchor)) {
    return `Missing Markdown heading ${JSON.stringify(url)}`;
  }
}

function issues(
  path: string, tree: Root, paths: ReadonlySet<string>, anchors: (path: string) => Set<string>,
) {
  const definitions = new Map<string, string>();
  for (const node of nodes(tree)) {
    if (node.type === "definition" && !definitions.has(node.identifier)) definitions.set(node.identifier, node.url);
  }

  const found: { key: string; message: string; line: number }[] = [];
  for (const node of nodes(tree)) {
    const line = node.position?.start.line ?? 1;
    const url = node.type === "link" || node.type === "image" ? node.url
      : node.type === "linkReference" || node.type === "imageReference" ? definitions.get(node.identifier)
      : undefined;
    if (url !== undefined) {
      const message = linkIssue(path, url, paths, anchors);
      if (message) found.push({ key: message, message, line });
    }
    if (node.type !== "code") continue;
    const lang = node.lang?.toLowerCase();
    let message: string | undefined;
    if (lang === "json") {
      try {
        JSON.parse(node.value);
      } catch {
        message = "Invalid JSON code fence";
      }
    } else if (lang === "yaml" || lang === "yml") {
      if (parseAllDocuments(node.value).some((doc) => doc.errors.length)) message = "Invalid YAML code fence";
    }
    if (message) found.push({ key: message + "\0" + node.value, message, line });
  }
  return found;
}

export function validateMarkdown(
  originals: ReadonlyMap<string, string>,
  edits: ReadonlyMap<string, string>,
  paths: ReadonlySet<string>,
  read: (path: string) => string,
  baseline: { paths: ReadonlySet<string>; read: (path: string) => string } = { paths, read },
): void {
  const errors: string[] = [];
  const before = new Map<string, Root>();
  const after = new Map<string, Root>();
  function load(tree: Map<string, Root>, path: string): Root {
    const existing = tree.get(path);
    if (existing) return existing;
    const text = (tree === after ? edits.get(path) : undefined) ?? originals.get(path) ?? (tree === before ? baseline.read(path) : read(path));
    const parsed = fromMarkdown(text);
    tree.set(path, parsed);
    return parsed;
  }

  for (const [path, content] of edits) {
    if (content === originals.get(path)) continue;
    const oldIssues = new Map<string, number>();
    for (const issue of issues(path, load(before, path), baseline.paths, (target) => markdownAnchors(load(before, target)))) {
      oldIssues.set(issue.key, (oldIssues.get(issue.key) ?? 0) + 1);
    }
    for (const issue of issues(path, load(after, path), paths, (target) => markdownAnchors(load(after, target)))) {
      const count = oldIssues.get(issue.key) ?? 0;
      if (count > 0) oldIssues.set(issue.key, count - 1);
      else errors.push(`${path}:${issue.line}: ${issue.message}`);
    }
  }

  if (errors.length) throw new Error("Documentation validation failed:\n" + errors.join("\n"));
}
