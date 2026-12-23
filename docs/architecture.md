# Architecture

## Flow

The CLI starts a detached launcher and reports startup errors over IPC. Once
CDP is ready, the CLI returns and the launcher monitors ZCode independently.
Use `start --foreground` to run the launcher in the terminal.

```
zcode-plus (launcher)                       ZCode Desktop
   ├─ single-instance lock                     ├─ Extension Host
   ├─ ensure marketplace / plugin / MCP        │    └─ zcode-plus extension  ← HTTP 127.0.0.1 bridge
   ├─ spawn: ZCode --remote-debugging-port ────┤         └─ ctx.workbench.startDraft(...)
   └─ wait for child exit                    │         (official Extension API, draft only)
                                              │
   zcode-plus create / MCP tool                │
     → POST /create-draft to the extension ────┘
     → CDP Runtime.evaluate: click the 发送 button
     → read the new session id from tasks-index.sqlite
```

## Components

| Path | Responsibility |
|---|---|
| `src/cli.mjs` | CLI dispatch: start (default), install, status, create, mcp, mcp-config, install-mcp |
| `src/launcher.mjs` | single-instance lock, prepare, spawn ZCode with CDP port, follow exit |
| `src/platform.mjs` | locate the ZCode executable: running process → standard paths → PATH; also PATH candidates |
| `src/core.mjs` | ZCode CLI wrapper, plugin install, bridge client, CDP client, task index, createSession |
| `src/mcp-server.mjs` | stdio MCP server exposing `zcode_create_session`, `zcode_session_status` |
| `plugin/extension.mjs` | ZCode extension: localhost HTTP bridge → `ctx.workbench.startDraft` |
| `plugin/.zcode-plugin/plugin.json` | extension manifest (`engines.zcode ^1.4.0`) |
| `marketplace.json` | local marketplace `zcode-plus-local` |

## Locating ZCode

`src/platform.mjs` tries, in order:

1. `$ZCODE_APP_PATH`
2. executables of currently running ZCode processes
   - macOS: `ps -axww -o pid=,comm=` finds `ZCode`, then `lsof -p <pid> -a -d txt -Fn`
     finds the txt image ending in `/Contents/MacOS/ZCode`
   - Windows: PowerShell `Get-CimInstance Win32_Process` (`ExecutablePath`), fallback `wmic`
   - Linux: `/proc/<pid>/comm` + `/proc/<pid>/exe`
3. standard install locations (macOS `/Applications` / `~/Applications`,
   Windows `%LOCALAPPDATA%\Programs\ZCode` / Program Files, Linux `/opt/ZCode`, …)
4. `ZCode` / `ZCode.exe` entries on `PATH`

From the executable, the bundled CLI paths are derived:
- macOS: `Contents/Resources/glm/zcode.cjs`, `Contents/Frameworks/ZCode Helper.app/...`
- Windows/Linux: `<dir>/resources/glm/zcode.cjs`, same executable

## Run state and files

- ZCode data root: `~/.zcode` (override `ZCODE_STORAGE_DIR`)
- plugin data path: `.../cli/plugins/data/zcode-plus@zcode-plus-local/`
  - the extension writes `bridge.json` `{port, token, pid, startedAt}` here (0600)
  - the HTTP bridge listens on 127.0.0.1 and requires `x-zcode-plus-token`
- MCP config: `~/.zcode/cli/config.json` → `mcp.servers['zcode-plus']`
- task index (read only): `~/.zcode/v2/tasks-index.sqlite` via `node:sqlite`
  (fallback: `sqlite3 -csv`)
- single-instance lock: `$TMPDIR/zcode-plus-<uid>.sock` (macOS/Linux) or
  `\\.\pipe\zcode-plus-<user>` (Windows)

## Why these pieces

- `ctx.workbench.startDraft` is an official extension capability (`grant: none`)
  that only prefills a draft. The extension does not need `sessions.write`.
- The final click uses CDP so the session still starts from the normal composer
  action (approval mode comes from the workspace's current approval mode).
- `ctx.sessions.createSession({ mode })` would need `sessions.write` and a
  plugin-owned project; not used.

## Tested versions

- ZCode Desktop 4.2.1 (Extension API 1.4.0), macOS
- Windows code paths exist but have not been exercised on a Windows machine.
