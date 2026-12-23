# zcode-plus

从 ZCode 外部创建一个**归属原项目、继承项目审批模式（如自主模式 guarded）**的新会话，
并发出第一条消息。同时它也是 ZCode 的启动器：只运行 `zcode-plus`，它会自动装好本地
marketplace、插件和 MCP 配置，带调试端口启动 ZCode，并在 ZCode 退出后跟着退出。

[English](README.en.md) · [安全说明](SECURITY.md) · [贡献指南](CONTRIBUTING.md) · [更新日志](CHANGELOG.md) · [架构](docs/architecture.md)

## Features

- **一条命令启动**：`zcode-plus` → 自动准备 → 启动 ZCode → 跟随退出
- **跨平台**：macOS 已验证基础流程，Windows 和 Linux 为实验性支持
- **从进程反查 ZCode 路径**：优先用正在运行的 ZCode 进程定位可执行文件，不依赖固定安装目录
- **官方 Extension API**：用 `ctx.workbench.startDraft` 预填草稿，不绕过宿主权限
- **给 Agent 用的 MCP 工具**：`zcode_create_session` / `zcode_session_status`
- **单实例控制**：unix socket / Windows 命名管道，连接探活，能识别并清理 stale socket
- **零运行时依赖**：只用 Node 内置模块（`node:sqlite`、`fetch`、`WebSocket` 等）

## Requirements

- macOS 13+ 或 Windows 10/11（ZCode 支持的系统）
- ZCode Desktop **4.2.1**（Extension API 1.4.0）
- macOS 和 Windows 包装脚本可使用 ZCode 自带的 Electron。Linux 或未找到内置运行时时需要系统 Node.js
  - 如果你用 `node bin/zcode-plus.mjs` 直接跑，需要 Node.js ≥ 22.5

## Quick start

```bash
git clone https://github.com/goodyorkye/zcode-plus.git
cd zcode-plus

./bin/zcode-plus            # macOS/Linux；或 ~/.local/bin/zcode-plus
# Windows PowerShell 请改用 .\bin\zcode-plus.cmd
```

保留启动终端。在另一个终端进入同一目录，先试一条草稿。去掉 `--no-send` 即自动发送。下文将 `./bin/zcode-plus` 简写为 `zcode-plus`。

```bash
./bin/zcode-plus create --workspace "$PWD" --prompt "介绍这个项目" --no-send
```

第一次启动会：

1. 拿单实例锁（macOS/Linux: `$TMPDIR/zcode-plus-<uid>.sock`；Windows: 命名管道）
2. `zcode plugins marketplace add` 本地市场 `zcode-plus-local`
3. `zcode plugins install zcode-plus@zcode-plus-local --scope user`
4. 写入 `~/.zcode/cli/config.json` 的 `mcp.servers['zcode-plus']`
5. 启动 `/path/to/ZCode --remote-debugging-port=9333`
6. 等 ZCode 退出后自己退出

> 已有 ZCode 在运行但没有开启调试端口时，启动会报错让你先退出它（不会杀进程）。
> 同一个 zcode-plus 重复启动会直接打印 `already running (pid …)` 并退出。

## CLI

```bash
zcode-plus                          # 同 start：准备 + 启动 + 跟随退出
zcode-plus start
zcode-plus --version
zcode-plus doctor                   # 查看插件、Bridge 和 CDP 连通性
zcode-plus uninstall --dry-run      # 预览移除内容
zcode-plus uninstall                # 移除当前安装的插件、市场和 MCP 注册
zcode-plus status                   # 插件 / bridge / CDP 状态
zcode-plus install                  # 只做安装，不启动 ZCode
zcode-plus create --workspace <path> --prompt <text> [--no-send]
                                    # 新建会话并发送，返回 sessionId
zcode-plus mcp-config               # 打印 MCP server 条目
zcode-plus install-mcp              # 只写 MCP 配置
zcode-plus mcp                      # 作为 stdio MCP server 运行
```

`create` 输出（JSON）示例：

```json
{
  "ok": true,
  "stage": "sent",
  "sent": true,
  "sessionId": "sess_12345678-1234-1234-1234-123456789abc",
  "mode": "guarded",
  "taskStatus": "completed",
  "title": "…",
  "workspacePath": "/home/user/projects/my-app"
}
```

## Let an Agent call it

`zcode-plus` 启动时会把 MCP server 写进配置。新开的 ZCode 会话里 Agent 可以看到：

- `zcode_create_session({ workspacePath?, prompt, send? })` → `{ sessionId, … }`
- `zcode_session_status()`

也可以在 `AGENTS.md` 或 skill 里写一句：

> 需要自动新建 ZCode 会话时，调用 MCP 工具 `zcode_create_session`（或
> `zcode-plus create --workspace … --prompt …`），不要用内置 `CreateSession`。

## How ZCode is located

优先级（见 [src/platform.mjs](src/platform.mjs)）：

1. `ZCODE_APP_PATH` 环境变量
2. **正在运行的 ZCode 进程**
   - macOS：`ps -axww -o pid=,comm=` 找 `ZCode`，再用 `lsof -p <pid> -a -d txt -Fn`
     找到以 `/Contents/MacOS/ZCode` 结尾的可执行文件
   - Windows：PowerShell `Get-CimInstance Win32_Process` 的 `ExecutablePath`（失败时 `wmic`）
   - Linux：`/proc/<pid>/comm` + `/proc/<pid>/exe`
3. 常见安装位置：macOS `/Applications/ZCode.app`、`~/Applications/ZCode.app`；
   Windows `%LOCALAPPDATA%\Programs\ZCode\ZCode.exe`、`%LOCALAPPDATA%\ZCode\ZCode.exe`、
   `%ProgramFiles%\ZCode\ZCode.exe` 等；Linux `/opt/ZCode`、`/usr/lib/zcode`
4. `PATH` 上的 `ZCode` / `ZCode.exe`

## Environment variables

| Variable | Meaning |
|---|---|
| `ZCODE_APP_PATH` | ZCode 可执行文件（macOS 可给 `.app`） |
| `ZCODE_CLI_BIN` / `ZCODE_CLI_JS` | ZCode 内置 CLI 运行器 / 入口脚本 |
| `ZCODE_STORAGE_DIR` | ZCode 数据根，默认 `~/.zcode` |
| `ZCODE_CDP_PORT` | CDP 调试端口，默认 9333 |
| `ZCODE_PLUS_SOCKET` | 单实例 socket / 命名管道路径 |
| `ZCODE_PLUS_NODE` | 仅当想把 MCP server 改用指定的 node |

## Repository layout

```text
src/cli.mjs           CLI dispatch
src/core.mjs          plugin install, bridge, CDP, sqlite lookup, createSession
src/launcher.mjs      single-instance lock, ZCode launch lifecycle
src/platform.mjs      ZCode path discovery (process → paths → PATH)
src/mcp-server.mjs    stdio MCP server
plugin/               ZCode extension + manifest
bin/                  zcode-plus wrappers + node entry
docs/architecture.md  design notes
test/                 node:test unit tests
```

## Development

```bash
node --test        # tests
npm run check      # syntax check
```

## 排障与卸载

- 启动失败时完全退出 ZCode，再运行 `./bin/zcode-plus`。用 `./bin/zcode-plus doctor` 查看连接状态。
- 同时只处理一个创建请求。多个 ZCode 窗口无法区分时，关闭多余窗口后再试。
- `send_unconfirmed` 表示可能已提交。先查看项目会话，避免直接重试。会话 ID 通过索引更新时间和标题推断，相似任务可能匹配不准。
- 移动或删除本目录前，退出 ZCode，运行 `./bin/zcode-plus uninstall`。已有配置的首次备份保留在 `~/.zcode/cli/config.json.pre-zcode-plus`，请妥善保管。
- 本项目由社区独立开发，与 ZCode 官方无隶属关系。

## Limitations

- 仅测试过 ZCode 4.2.1 / macOS；Windows 路径、命名管道、`.cmd` 入口已写但未实机验证
- 「发送」点的是页面 `button[aria-label="发送"]`（兼容 `Send`），UI 改版可能失效
- 新会话的审批模式 = 项目当前审批模式，不能在这里显式指定
- 不自动升级已安装的插件代码；不自动以调试端口重启已有 ZCode

## English summary

`zcode-plus` is a launcher + MCP bridge for ZCode Desktop. It installs a small
local extension, starts ZCode with `--remote-debugging-port`, and lets an agent
create a session (in the original project, inheriting its approval mode) via
`zcode_create_session`. The extension calls the official `ctx.workbench.startDraft`
API and a CDP-driven click submits the draft. The launcher is single-instance
and exits with ZCode.

## License

[MIT](LICENSE)
