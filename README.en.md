# ZCode Plus

[中文](README.md) · [Architecture](docs/architecture.md) · [Security](SECURITY.md)

Start a ZCode Desktop session from a terminal or MCP client. The session belongs
to the selected workspace and inherits its approval mode. Independent community
project. No third-party runtime dependencies.

## Try it

The original workflow was tested with ZCode Desktop 4.2.1 on macOS.
Windows and Linux support is experimental. The macOS and Windows wrappers can
reuse Electron. For direct execution use Node 22.5+ with SQLite support.

Quit ZCode and run `npx zcode-plus@latest` with Node 22.5+ (24 recommended).
After startup you can close the terminal. The launcher runs in the background
until ZCode exits. Use `npx zcode-plus start --foreground` for diagnostics.
Use `npx zcode-plus doctor` to check the installation. npm installs keep the
extension and MCP runtime under `~/.zcode/zcode-plus/runtime` independently of
the npm cache. To remove them, quit ZCode and run `npx zcode-plus uninstall`.

Alternatively, run from source:

```sh
git clone https://github.com/goodyorkye/zcode-plus.git
cd zcode-plus
./bin/zcode-plus
```

On Windows use `.\bin\zcode-plus.cmd`. In the same terminal, try a draft in a project you trust.

```sh
./bin/zcode-plus doctor
./bin/zcode-plus create --workspace "$PWD" --prompt "Explain this project" --no-send
```

Omit `--no-send` to submit. The extension calls `startDraft`, then the launcher
locates the matching editor via CDP and clicks Send. Session IDs are inferred
from the task index. If you see `send_unconfirmed`, check ZCode before retrying.
Use one ZCode window when the target is ambiguous.

## Sidebar activity

A blue ring marks background work after a turn ends. It preserves unread dots and yields to the native spinner. Only work reported by ZCode is tracked.

## Toolbar

Hover over **ZCode+** to check the injected UI version and extension bridge (green when connected). The token counter refreshes about every five seconds and includes nested subagents, excluding forks and side chats. Hover for the breakdown and latest recorded request across the tree. Cache and reasoning details are not added twice. Totals come from the local read-only usage database and do not represent context occupancy or cost. The counter is hidden for drafts.

## MCP and removal

Startup registers the local marketplace, user extension and MCP server.
New sessions can call `zcode_create_session({workspacePath, prompt, send, model, reasoningLevel, mode})`
and `zcode_session_status()`. Sending defaults to true. Use `mcp-config` to
print the server entry for another client.

Optional CLI flags are `--model [providerId/]modelId`, `--reasoning-level low`
(use an available level) and `--mode build|guarded|yolo`. Without overrides,
ZCode restores the draft or uses recent project settings. Changing models can
reset the reasoning level. Specify both to pin it. Native confirmations remain
in place, including for full access. The returned `draftSelection` records the
pre-send configuration. Sending may update recent project settings. If setup
fails, inspect the partially configured draft before retrying.

Before moving or deleting the checkout, quit ZCode and run
`./bin/zcode-plus uninstall --dry-run`, then `./bin/zcode-plus uninstall`.
The first backup of an existing configuration remains beside it as
`config.json.pre-zcode-plus`.

[MIT License](LICENSE)
