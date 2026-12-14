#!/usr/bin/env node
import { parseArgs } from "node:util";
import { configFilename, initConfig, readConfig } from "./config.js";
import { repositoryRoot } from "./git.js";
import { planChanges } from "./plan.js";
import { generatePatch } from "./run.js";

const help = `LiveDocs Kit

Usage:
  livedocs-kit init
  livedocs-kit plan --base <revision> [--head <revision>]
  livedocs-kit run --base <revision> --agent-script <file> [--head <revision>]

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

  if (command === "plan" || command === "run") {
    const { values } = parseArgs({
      args: rest,
      options: {
        base: { type: "string" },
        head: { type: "string", default: "HEAD" },
        ...(command === "run" ? { "agent-script": { type: "string" as const } } : {}),
      },
    });
    if (!values.base) throw new Error(`${command} requires --base <revision>.`);
    const root = repositoryRoot(process.cwd());
    const plan = planChanges(root, readConfig(root), values.base, values.head);
    if (command === "run") {
      const script = values["agent-script"];
      if (typeof script !== "string" || !script) throw new Error("run requires --agent-script <file>.");
      process.stdout.write(await generatePatch(root, plan, script));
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
