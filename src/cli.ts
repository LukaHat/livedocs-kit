#!/usr/bin/env node
import { parseArgs } from "node:util";
import { configFilename, initConfig, readConfig } from "./config.js";
import { repositoryRoot } from "./git.js";
import { planChanges } from "./plan.js";
import { generatePatch } from "./run.js";
import { checkChanges } from "./check.js";

const help = `LiveDocs Kit

Usage:
  livedocs-kit init
  livedocs-kit plan --base <revision> [--head <revision>]
  livedocs-kit check --base <revision> [--head <revision>]
  livedocs-kit run --base <revision> (--agent-script <file> | --codex-image <image>) [--head <revision>]

plan prints a JSON report. The head defaults to HEAD.`;

async function main(args: string[]): Promise<void> {
  const [command, ...rest] = args;
  if (command === undefined || command === "--help" || command === "-h") {
    console.log(help);
    return;
  }

  if (command === "init" && rest.length === 0) {
    initConfig(repositoryRoot(process.cwd()));
    console.log(`Created ${configFilename}`);
    return;
  }

  if (command === "plan" || command === "run" || command === "check") {
    const { values } = parseArgs({
      args: rest,
      options: {
        base: { type: "string" },
        head: { type: "string", default: "HEAD" },
        ...(command === "run" ? {
          "agent-script": { type: "string" as const },
          "codex-image": { type: "string" as const },
        } : {}),
      },
    });
    if (!values.base) throw new Error(`${command} requires --base <revision>.`);
    const root = repositoryRoot(process.cwd());
    const config = readConfig(root);
    if (command === "check") {
      const count = checkChanges(root, config, values.base, values.head);
      console.log(count === 0 ? "No changed Markdown files to check." : `Checked ${count} Markdown file${count === 1 ? "" : "s"}.`);
      return;
    }
    const plan = planChanges(root, config, values.base, values.head);
    if (command === "run") {
      const script = values["agent-script"];
      const image = values["codex-image"];
      if (Boolean(script) === Boolean(image)) {
        throw new Error("run requires exactly one of --agent-script or --codex-image.");
      }
      const agent = typeof image === "string" ? { codexImage: image } : { script: String(script) };
      process.stdout.write(await generatePatch(root, plan, agent));
      return;
    }
    console.log(JSON.stringify(plan, null, 2));
    return;
  }

  throw new Error(`Unknown command or arguments.\n${help}`);
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
