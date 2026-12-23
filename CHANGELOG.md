# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and
this project adheres to [Semantic Versioning](https://semver.org/).

## [0.3.3] - 2026-12-23

- Return the terminal after ZCode starts. Use `start --foreground` for diagnostics.
- Handle early disconnects during single-instance checks on Windows named pipes.

## [0.3.2] - 2026-12-23

- Skip npm publishing when the release version is already published.
- Keep the Windows launcher line endings consistent in published packages.

## [0.3.1] - 2026-12-23

- Keep npm and npx registrations independent of cache directories.
- Publish stable GitHub releases to npm using trusted publishing.

## [0.3.0] - 2026-12-23

### Added

- Added optional model, reasoning level and approval mode overrides to CLI and MCP session creation.
- Added a sidebar ring for background work after the main turn ends.
- Added a launcher status badge and a session token breakdown including nested subagents.

## [0.2.0] - 2026-12-23

### Added

- Added doctor, version output and uninstall with preview.
- Protected regular files during stale socket cleanup and backed up existing MCP configuration.
- Matched visible draft contents before submitting and reported uncertain submission outcomes.

- Discover the ZCode executable from the **running ZCode process**:
  macOS `ps` + `lsof`, Windows PowerShell CIM (with `wmic` fallback), Linux `/proc`.
- `src/platform.mjs`: cross-platform path resolution with `ZCODE_APP_PATH` override.
- `bin/zcode-plus` (sh) and `bin/zcode-plus.cmd`: use ZCode's own Electron
  runtime as Node (`ELECTRON_RUN_AS_NODE=1`) so a system Node.js install is
  not required.
- Unit tests (`node --test`), docs, license, contribution guide and CI workflow.

### Changed

- Repository moved to `zcode-plus` with standard `src/`, `bin/`, `test/`, `docs/` layout.
- Read `tasks-index.sqlite` with Node's built-in `node:sqlite` (sqlite3 CLI only as fallback).
- Removed the `pgrep`-based process check; a conflicting ZCode is detected by
  the spawned child exiting early.
- MCP server config now uses ZCode's own runtime plus `ELECTRON_RUN_AS_NODE=1`
  instead of whichever `node` happened to launch zcode-plus.
- Windows single-instance lock uses a named pipe.

## [0.1.0] - 2026-12-22

### Added

- Initial prototype: official ZCode extension calling `ctx.workbench.startDraft`,
  CDP click on the send button, zcode CLI plugin install, stdio MCP server,
  single-instance socket and a ZCode launcher.
