# Contributing

Thanks for taking the time to improve zcode-plus.

## Development

- Node.js **22.5+** (the built-in `node:sqlite` module is used when available).
- No npm dependencies; everything is in the standard library.
- Run the tests:

  ```bash
  npm test
  ```

- Syntax check:

  ```bash
  npm run check
  ```

## Project layout

| Path | Purpose |
|---|---|
| `src/cli.mjs` | command dispatch |
| `src/core.mjs` | plugin installation, bridge, CDP, session lookup |
| `src/launcher.mjs` | single-instance lock, ZCode launch and lifecycle |
| `src/platform.mjs` | ZCode executable discovery |
| `src/mcp-server.mjs` | stdio MCP server |
| `plugin/` | the ZCode extension loaded by ZCode |
| `docs/` | design notes |
| `test/` | `node:test` tests |

## Guidelines

- Keep zero runtime dependencies. Anything beyond Node built-ins needs a good reason.
- Avoid hard-coded absolute paths in code; add a candidate in `src/platform.mjs`
  or an environment override instead.
- Behaviour that depends on ZCode internals is version-sensitive. Document the
  tested ZCode version in the README.
- Add a test for pure logic where practical. Hardware-bound paths (a real ZCode
  launch) can be covered by a short manual verification note in the PR.
- Keep commit messages in the imperative mood.

## Reporting issues

Please include: OS, ZCode version, Node version (when invoked through Node),
steps to reproduce and the relevant log lines from ZCode's log directory
(`~/.zcode/v2/logs/`).

## Publishing

Keep package.json, marketplace.json and plugin/.zcode-plugin/plugin.json on the
same version. After CI passes, publish a stable GitHub Release tagged
`vX.Y.Z` on that commit. The `publish.yml` workflow tests the tagged source
and publishes to npm through GitHub OIDC. Configure the package trusted
publisher for `goodyorkye/zcode-plus`, file `publish.yml`, direct publishing
enabled, no environment. No npm token is stored in GitHub.
To retry before the version exists on npm, run the workflow on that tag.
