# zcode-plus

**让当前 ZCode 会话自动创建新会话，指定审批模式，直接把任务交给它执行。**

[English](README.en.md) · [安全说明](SECURITY.md) · [贡献指南](CONTRIBUTING.md) · [更新日志](CHANGELOG.md) · [架构](docs/architecture.md)

在 ZCode 里，让 Agent 另开会话干活，常常卡在审批这一步。受官方会话创建方式的限制，新会话可能要等你手动批准才能继续。一次分出去几个任务，就得挨个切回去确认。

用 zcode-plus，你可以直接在当前会话里说：

> 在当前项目里新开一个会话，用自主模式修复登录失败的问题并补上回归测试。我们在这里继续讨论下一版需求。

当前 Agent 通过 MCP 创建新会话，**先设置审批模式，再自动发送任务**。不指定模式时，ZCode 优先恢复已有草稿的设置，否则通常沿用项目最近使用的模式。需要原生授权的操作仍由你确认。

另外，zcode-plus 还解决了两个日常问题：

- **回复结束了，哪些会话还在跑？** 只要 ZCode 仍报告有后台任务或子 Agent 在运行，侧栏会话标题旁就会显示旋转的蓝圈。
- **当前会话用了多少 Token？** 顶栏直接显示累计消耗，包含各级子 Agent。鼠标悬停即可查看明细。

## 快速开始

先退出 ZCode，再用 Node.js 22.5+ 和 npm 运行以下命令（推荐 Node.js 24）。

```bash
npx zcode-plus@latest
```

zcode-plus 会自动安装本地插件、配置 MCP，并开启调试端口启动 ZCode。**启动成功后即可关闭终端**，zcode-plus 会在后台运行，随 ZCode 退出。看到顶栏的 **ZCode+** 标识就说明界面增强已加载。打开会话后即可查看 Token 用量。

已在 macOS 上验证 ZCode Desktop 4.2.1 的基础流程。Windows 和 Linux 仍为实验性支持。

### 检查、升级与卸载

- **检查状态** — 运行 `npx zcode-plus doctor`。
- **升级** — 退出 ZCode，重新运行 `npx zcode-plus@latest`。如果镜像尚未同步，可用 `npx --registry=https://registry.npmjs.org zcode-plus@latest`。
- **全局安装** — 运行 `npm install -g zcode-plus`，之后用 `zcode-plus` 启动。
- **卸载** — 退出 ZCode，运行 `npx zcode-plus uninstall`。全局安装用户再运行 `npm uninstall -g zcode-plus`。

npm 版将插件和 MCP 运行文件保存在 `~/.zcode/zcode-plus/runtime`（随 `ZCODE_STORAGE_DIR` 变化）。首次启动会接管可识别的旧源码注册。

## 界面提示与统计口径

### 侧栏活动提示

主轮次结束后，如果 ZCode 仍报告后台任务或子 Agent 运行，标题左侧会显示蓝色旋转细圈。原生加载图标优先，未读点保留。提示依赖 ZCode 的会话活动状态，无法追踪脱离 ZCode 管理的系统进程。

### 顶栏

顶栏的 **ZCode+** 表示界面注入已连接。绿点表示插件 Bridge 正常，黄点表示等待连接。悬浮可查看版本。

右上角 **Token** 在打开会话后显示累计用量，约每 5 秒刷新。悬浮可查看主会话、所有层级子 Agent、输入、输出、缓存、推理和最近一次请求。最近一次请求可能来自子 Agent。统计按有用量记录的模型请求汇总，优先使用渠道总数，缺失时采用 ZCode 计算值。缓存和推理单列，不能再加入总数。分叉和侧聊不计入。累计值不代表上下文占用或费用。

新建任务页或无法确定当前会话时隐藏用量徽标。数据来自本机只读的 `~/.zcode/cli/db/db.sqlite`。顶栏依赖桌面 UI 结构，版本变化时可能不可用。

## 从源码运行

### 环境要求

- macOS 13+ 或 Windows 10/11（ZCode 支持的系统）
- ZCode Desktop **4.2.1**（Extension API 1.4.0）
- macOS 和 Windows 包装脚本可使用 ZCode 自带的 Electron。Linux 或未找到内置运行时时需要系统 Node.js
  - 如果你用 `node bin/zcode-plus.mjs` 直接跑，需要 Node.js ≥ 22.5

### 启动与试用

```bash
git clone https://github.com/goodyorkye/zcode-plus.git
cd zcode-plus

./bin/zcode-plus            # macOS/Linux；或 ~/.local/bin/zcode-plus
# Windows PowerShell 请改用 .\bin\zcode-plus.cmd
```

启动成功后，在同一终端试一条草稿。去掉 `--no-send` 即自动发送。下文将 `./bin/zcode-plus` 简写为 `zcode-plus`。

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
zcode-plus                          # 同 start：启动后自动转入后台
zcode-plus start
zcode-plus start --foreground       # 前台运行，便于排查问题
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

- `zcode_create_session({ workspacePath?, prompt, send?, model?, reasoningLevel?, mode? })` → `{ sessionId, … }`
- `zcode_session_status()`

也可以在 `AGENTS.md` 或 skill 里写一句：

> 需要自动新建 ZCode 会话时，调用 MCP 工具 `zcode_create_session`（或
> `zcode-plus create --workspace … --prompt …`），不要用内置 `CreateSession`。

## 指定模型、思考强度和审批模式

三项都可省略。未指定时优先恢复已有草稿，否则通常沿用目标项目最近的配置。切换模型时 ZCode 可能自动重设思考强度，需固定档位时请同时指定。正式发送可能改变项目的最近使用记录。

```bash
./bin/zcode-plus create --workspace "$PWD" --prompt "检查测试覆盖率" \
  --model openai/gpt-6.2-astra --reasoning-level low --mode build --no-send
```

MCP 工具 `zcode_create_session` 的等价参数示例（省略目录时使用 MCP 进程的工作目录）：

```json
{
  "prompt": "检查测试覆盖率",
  "model": "openai/gpt-6.2-astra",
  "reasoningLevel": "low",
  "mode": "build",
  "send": false
}
```

- `model` 可以写模型 ID，同名时用 `providerId/modelId`。示例需要替换为本机已配置的模型。
- `reasoningLevel` 按模型可用档位填写，例如 `low`、`medium`、`high`。
- `mode` 支持 `build`（变更前确认）、`guarded`（自主模式）、`yolo`（完全访问）。工具不会替你点击原生授权确认。
- 指定任一选项后，`draftSelection` 返回草稿回读值。失败时草稿可能保留部分变更，请检查后再试。去掉 `--no-send` 或将 `send` 设为 true 即提交。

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
- 指定草稿选项依赖 ZCode 4.2.1 的界面结构。选项不可用或需要原生确认时会停止发送。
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
