# LiveDocs Kit

Turn code changes into documentation PRs.

LiveDocs Kit is under development. The CLI currently maps committed code changes to candidate documentation. The experimental run command can generate a patch with an offline ACP agent. An experimental Codex adapter runs in a separate container. GitHub publishing is upcoming.

## Local development

Requires Node.js 22.20 or newer and Git. From the LiveDocs Kit checkout, build and link the CLI:

```sh
npm ci
npm run build
npm link
```

From a repository you want to scan:

```sh
livedocs-kit init
livedocs-kit plan --base HEAD~1
```

`init` creates `livedocs.config.json` in the repository root. Edit its `documentation` globs to identify docs-only changes and its `mappings` to connect changed source paths to individual doc files. The starter rules map `src/**` to `README.md`.

`plan` compares the two committed trees. It defaults to `HEAD` for the target, and accepts a different target through `--head`. The JSON report includes the resolved commits, changed paths, candidate docs with their source paths, and any unmapped source paths. A ready plan can include unmapped paths alongside mapped candidates.

## Experimental ACP patch generation

With Docker running in Linux container mode on macOS, Windows, or Linux, pass a trusted, self-contained Node.js ACP script up to 20 KB. The script can import Node built-ins:

```sh
livedocs-kit run --base HEAD~1 --agent-script /path/to/agent.mjs > /tmp/docs.patch
```

Docker downloads the `node:22-bookworm-slim` image on the first run if it is missing. The agent runs with a read-only container filesystem and a private temporary directory. Node permissions disable direct filesystem access and child processes. The working checkout is never mounted.

The runner exposes committed text through ACP file reads and stages writes to existing Markdown candidates in memory. It disables networking, supplies no provider credentials, and emits a bounded patch on stdout. An empty result means no patch was generated. Before emitting a patch, the CLI rejects new broken relative links, GitHub-style Markdown heading links, and invalid JSON or YAML fences in edited files. Link targets resolve against the proposed docs and the selected commit. External URLs, HTML anchors, and inbound links from untouched files are outside this check.

The development fixture in [examples/fake-agent.mjs](examples/fake-agent.mjs) replaces `--quiet` with `--silent` in candidate README content. Run the sandbox integration test with `LIVEDOCS_TEST_SANDBOX=1 npm test`.

## Check committed documentation changes

```sh
livedocs-kit check --base HEAD~1
```

`check` validates changed Markdown files that match the configured documentation globs, including newly added files. It compares links, heading anchors, and JSON or YAML fences against the base commit and exits with status 1 for newly introduced issues. Use `--head` to check a different target commit. This command runs with Node.js and Git alone and reads both trees from Git.

## Experimental Codex adapter

Build the pinned adapter image from this checkout:

```sh
docker build -t livedocs-codex:2.15.0 -f agents/codex.Dockerfile agents
```

Set `CODEX_API_KEY` or `OPENAI_API_KEY` in your environment, then run in the target repository:

```sh
livedocs-kit run --base HEAD~1 --codex-image livedocs-codex:2.15.0 > docs.patch
```

The Codex container uses networking and receives the selected API key. It sends the source diff and candidate documents to the model provider. Use an image you built or trust and a key intended for this workload. The container has no checkout mount, and LiveDocs Kit validates the returned document replacements before emitting a patch. The offline `--agent-script` path remains available.
