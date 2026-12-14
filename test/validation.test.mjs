import assert from "node:assert/strict";
import test from "node:test";
import { validateMarkdown } from "../dist/validation.js";

test("Markdown validation resolves links against the proposed files", () => {
  const paths = new Set(["README.md", "docs", "docs/usage.md", "docs/asset file.png"]);
  const originals = new Map([
    ["README.md", "[Old issue](missing.md)\n"],
    ["docs/usage.md", "# Usage\n"],
  ]);
  const edits = new Map([
    ["README.md", "[Old issue](missing.md)\n[Guide][guide]\n\n[guide]: docs/usage.md#quick-start-1\n\n![Image](docs/asset%20file.png)\n"],
    ["docs/usage.md", "# Quick Start\n## Quick Start\n"],
  ]);
  const read = () => assert.fail("all Markdown targets are supplied");
  assert.doesNotThrow(() => validateMarkdown(originals, edits, paths, read));

  edits.set("docs/usage.md", "# Quick Start\n");
  assert.throws(() => validateMarkdown(originals, edits, paths, read), /README.md:2: Missing Markdown heading/);
});

test("Markdown validation reports new broken links and invalid supported fences", () => {
  const paths = new Set(["README.md"]);
  const originals = new Map([["README.md", "```json\n{old invalid}\n```\n"]]);
  const edits = new Map([["README.md", originals.get("README.md") +
    "\n[missing](other.md)\n\n```json\n{new invalid}\n```\n\n```yaml\nlist: [missing close\n```\n",
  ]]);
  assert.throws(() => validateMarkdown(originals, edits, paths, () => ""), (error) => {
    assert.match(error.message, /README.md:5: Missing link target/);
    assert.match(error.message, /README.md:7: Invalid JSON code fence/);
    assert.match(error.message, /README.md:11: Invalid YAML code fence/);
    assert.doesNotMatch(error.message, /README.md:1:/);
    return true;
  });
});
