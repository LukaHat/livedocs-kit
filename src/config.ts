import { readFileSync, writeFileSync } from "node:fs";
import { join, matchesGlob } from "node:path";
import { z } from "zod";

export const configFilename = "livedocs.config.json";

function isRepositoryRelative(value: string): boolean {
  return !/[\\:\0]/.test(value)
    && value.split("/").every((part) => part !== "" && part !== ".." && part !== ".");
}

const pattern = z.string().refine(isRepositoryRelative, "Use a repository-relative glob");
const docPath = z.string().refine(
  (value) => isRepositoryRelative(value) && !/[*?\[\]{}]/.test(value),
  "Use a concrete repository-relative path",
);

const schema = z.strictObject({
  version: z.literal(1),
  documentation: z.array(pattern).min(1),
  mappings: z.array(z.strictObject({
    source: pattern,
    docs: z.array(docPath).min(1),
  })),
}).superRefine((config, context) => {
  for (const [index, mapping] of config.mappings.entries()) {
    for (const [docIndex, path] of mapping.docs.entries()) {
      if (!config.documentation.some((glob) => matchesGlob(path, glob))) {
        context.addIssue({
          code: "custom",
          path: ["mappings", index, "docs", docIndex],
          message: "Must match a documentation glob",
        });
      }
    }
  }
});

export type Config = z.infer<typeof schema>;

const defaults: Config = {
  version: 1,
  documentation: ["**/*.md", "docs/**"],
  mappings: [{ source: "src/**", docs: ["README.md"] }],
};

export function readConfig(root: string): Config {
  const path = join(root, configFilename);
  try {
    return schema.parse(JSON.parse(readFileSync(path, "utf8")));
  } catch (error) {
    throw new Error(`Cannot load ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function initConfig(root: string): void {
  writeFileSync(join(root, configFilename), JSON.stringify(defaults, null, 2) + "\n", { flag: "wx" });
}
