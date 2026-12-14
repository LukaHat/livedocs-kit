#!/usr/bin/env node
import { parseArgs } from "node:util";
import { configFilename, initConfig, readConfig } from "./config.js";
import { repositoryRoot } from "./git.js";
import { planChanges } from "./plan.js";

const help = `LiveDocs Kit

Usage:
  livedocs-kit init
  livedocs-kit plan --base <revision> [--head <revision>]

plan prints a JSON report. The head defaults to HEAD.`;

function main(args: string[]): void {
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

  if (command === "plan") {
    const { values } = parseArgs({
      args: rest,
      options: {
        base: { type: "string" },
        head: { type: "string", default: "HEAD" },
      },
    });
    if (!values.base) throw new Error("plan requires --base <revision>.");
    const root = repositoryRoot(process.cwd());
    const plan = planChanges(root, readConfig(root), values.base, values.head);
    console.log(JSON.stringify(plan, null, 2));
    return;
  }

  throw new Error(`Unknown command or arguments.\n${help}`);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
