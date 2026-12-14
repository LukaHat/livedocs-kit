# LiveDocs Kit

Turn code changes into documentation PRs.

LiveDocs Kit is under development. The CLI currently maps committed code changes to candidate documentation. The experimental run command can generate a patch with an offline ACP agent. Live provider integration and GitHub publishing are upcoming.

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

On Linux with Bubblewrap at `/usr/bin/bwrap` and user namespaces enabled, pass a trusted, self-contained Node.js ACP script:

```sh
livedocs-kit run --base HEAD~1 --agent-script /path/to/agent.mjs > /tmp/docs.patch
```

The runner exposes committed text through ACP file reads and stages writes to existing Markdown candidates in memory. It disables networking, supplies no provider credentials, and emits a bounded patch on stdout. An empty result means no patch was generated. Structural checks for links and code fences are planned.

The development fixture in [examples/fake-agent.mjs](examples/fake-agent.mjs) replaces `--quiet` with `--silent` in candidate README content. Run the sandbox integration test with `LIVEDOCS_TEST_SANDBOX=1 npm test`.
