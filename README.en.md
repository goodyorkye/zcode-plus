# ZCode Plus

[中文](README.md) · [Architecture](docs/architecture.md) · [Security](SECURITY.md)

Start a ZCode Desktop session from a terminal or MCP client. The session belongs
to the selected workspace and inherits its approval mode. Independent community
project. No third-party runtime dependencies.

## Try it

The original workflow was tested with ZCode Desktop 4.2.1 on macOS.
Windows and Linux support is experimental. The macOS and Windows wrappers can
reuse Electron. For direct execution use Node 22.5+ with SQLite support.

Quit ZCode, then run the following commands.

```sh
git clone https://github.com/goodyorkye/zcode-plus.git
cd zcode-plus
./bin/zcode-plus
```

On Windows use `.\bin\zcode-plus.cmd`. Keep the launcher running. In a second
terminal in the same directory, try a draft in a project you trust.

```sh
./bin/zcode-plus doctor
./bin/zcode-plus create --workspace "$PWD" --prompt "Explain this project" --no-send
```

Omit `--no-send` to submit. The extension calls `startDraft`, then the launcher
locates the matching editor via CDP and clicks Send. Session IDs are inferred
from the task index. If you see `send_unconfirmed`, check ZCode before retrying.
Use one ZCode window when the target is ambiguous.

## MCP and removal

Startup registers the local marketplace, user extension and MCP server.
New sessions can call `zcode_create_session({workspacePath, prompt, send})`
and `zcode_session_status()`. Sending defaults to true. Use `mcp-config` to
print the server entry for another client.

Before moving or deleting the checkout, quit ZCode and run
`./bin/zcode-plus uninstall --dry-run`, then `./bin/zcode-plus uninstall`.
The first backup of an existing configuration remains beside it as
`config.json.pre-zcode-plus`.

[MIT License](LICENSE)
