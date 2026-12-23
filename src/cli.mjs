#!/usr/bin/env node
// zcode-plus — create a ZCode session from outside ZCode.
//
//   zcode-plus install             安装本地插件（本地 marketplace + zcode plugins install）
//   zcode-plus status              查看插件 / bridge / CDP 状态
//   zcode-plus create --workspace <path> --prompt <text> [--no-send]
//   zcode-plus mcp                 以 stdio MCP server 方式运行（同 mcp-server.mjs）
import { parseArgs } from 'node:util';
import path from 'node:path';
import {
  VERSION, uninstall,
  createSession,
  ensureMcpConfig,
  installPlugin,
  mcpServerConfig,
  status,
  PLUGIN_ID,
  ROOT,
} from './core.mjs';
import { launch } from './launcher.mjs';

const [cmd, ...rest] = process.argv.slice(2);

function print(obj) {
  process.stdout.write(JSON.stringify(obj, null, 2) + '\n');
}

async function main() {
  if (cmd === '--version') return console.log(VERSION);
  if (cmd === 'uninstall') {
    const { values } = parseArgs({ args: rest, options: { 'dry-run': { type: 'boolean' } } });
    return print(uninstall(!!values['dry-run']));
  }
  if (cmd === 'doctor') {
    const info = await status();
    for (const key of ['installed', 'enabled', 'bridge', 'cdp']) {
      console.log(info[key] ? '✓' : '✗', key);
      if (!info[key]) process.exitCode = 1;
    }
    return;
  }
  if (cmd === '-h' || cmd === '--help' || cmd === 'help') {
    process.stdout.write([
      'zcode-plus <command>',
      '',
      '  (no command) / start              准备插件与 MCP，启动 ZCode（带调试端口），等到 ZCode 退出才退出',
      '  install                          安装/启用 zcode-plus 本地插件',
      '  status                           查看安装、bridge 和 CDP 状态',
      '  create --workspace <path> --prompt <text> [--no-send]',
      '         [--model [providerId/]modelId] [--reasoning-level <level>] [--mode build|guarded|yolo]',
      '                                   新建草稿并发送（默认），返回 sessionId',
      '  mcp                              作为 stdio MCP server 运行',
      '  doctor / --version               检查运行状态 / 显示版本',
      '  uninstall [--dry-run]            卸载或预览变更',
      '  mcp-config                       打印要写进 ZCode MCP 配置的 server 条目',
      '  install-mcp                      把 mcp-server 写进 ~/.zcode/cli/config.json 的 mcp.servers',
      '',
      `插件 id: ${PLUGIN_ID}`,
      `本地 marketplace: ${ROOT}`,
      '',
      '环境变量: ZCODE_STORAGE_DIR (数据根，默认 ~/.zcode), ZCODE_CDP_PORT (默认 9333)',
      '',
    ].join('\n'));
    return;
  }

  if (!cmd || cmd === 'start') {
    const code = await launch();
    if (code) process.exitCode = code;
    return;
  }

  if (cmd === 'install') {
    const r = installPlugin();
    print({ ok: true, pluginId: PLUGIN_ID, entry: r.entry, steps: r.steps });
    return;
  }

  if (cmd === 'status') {
    print(await status());
    return;
  }

  if (cmd === 'create') {
    const { values } = parseArgs({
      args: rest,
      options: {
        workspace: { type: 'string', short: 'w' },
        prompt: { type: 'string', short: 'p' },
        model: { type: 'string' },
        'reasoning-level': { type: 'string' },
        mode: { type: 'string' },
        'no-send': { type: 'boolean' },
        'no-install': { type: 'boolean' },
        'json': { type: 'boolean' },
      },
      allowPositionals: true,
      strict: true,
    });
    const workspacePath = path.resolve(values.workspace || process.cwd());
    const prompt = values.prompt;
    if (!prompt) throw new Error('缺少 --prompt');
    const r = await createSession({
      workspacePath,
      prompt,
      model: values.model,
      reasoningLevel: values['reasoning-level'],
      mode: values.mode,
      send: !values['no-send'],
      installIfMissing: !values['no-install'],
    });
    if (!r.ok) process.exitCode = 1;
    print(r);
    return;
  }

  if (cmd === 'mcp') {
    await import('./mcp-server.mjs');
    return;
  }

  if (cmd === 'mcp-config') {
    print({ 'zcode-plus': mcpServerConfig() });
    return;
  }

  if (cmd === 'install-mcp') {
    const r = ensureMcpConfig();
    print({ ok: true, config: r.configPath, changed: r.changed, server: r.server });
    return;
  }

  throw new Error('未知命令: ' + cmd);
}

main().catch((e) => {
  process.stdout.write(JSON.stringify({ ok: false, error: String((e && e.message) || e) }, null, 2) + '\n');
  process.exitCode = 1;
});
