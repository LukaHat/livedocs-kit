# LiveDocs Kit

Turn code changes into documentation PRs.

LiveDocs Kit is under development. The CLI currently maps committed code changes to candidate documentation. Patch generation and GitHub publishing are upcoming.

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
