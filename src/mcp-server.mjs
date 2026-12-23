#!/usr/bin/env node
// Minimal stdio MCP server (newline-delimited JSON-RPC) exposing
// zcode_create_session — so a ZCode agent can call this bridge like any other MCP tool.
import readline from 'node:readline';
import { createSession, status, VERSION } from './core.mjs';

import { modes } from './selection.mjs';

const TOOLS = [
  {
    name: 'zcode_create_session',
    description: '在 ZCode 桌面的目标项目中新建会话。ZCode 优先恢复已有草稿配置，否则通常沿用该项目最近使用的审批模式、模型和思考强度。配置缺失或失效时由 ZCode 选择可用的默认值。可选 model、reasoningLevel、mode 覆盖草稿配置；切换模型可能重置思考档位。返回的 draftSelection 为发送前回读值。正式发送可能更新项目最近配置。默认发送首条消息，确认成功后返回 sessionId；send=false 仅创建草稿。',
    inputSchema: {
      type: 'object',
      properties: {
        workspacePath: { type: 'string', description: '项目工作目录的绝对路径；省略时用当前进程 cwd。' },
        prompt: { type: 'string', description: '发给新会话的第一条任务内容。' },
        model: { type: 'string', description: '模型 ID 或 providerId/modelId，同名时指定供应商。' },
        reasoningLevel: { type: 'string', description: '模型支持的思考强度，如 low、medium、high、xhigh、max。' },
        mode: { type: 'string', enum: modes, description: 'build 变更前确认，guarded 自主模式，yolo 完全访问。保留 ZCode 原生确认。' },
        send: { type: 'boolean', description: '默认 true；false 只生成草稿不点发送。' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'zcode_session_status',
    description: '检查 zcode-plus 插件、bridge 文件和 CDP 调试端口的状态。',
    inputSchema: { type: 'object', properties: {} },
  },
];

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function sendResult(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

function toolResult(r, isError = false) {
  const text = typeof r === 'string' ? r : JSON.stringify(r);
  const result = { content: [{ type: 'text', text }], isError };
  if (!isError && r && typeof r === 'object') result.structuredContent = r;
  return result;
}

async function handleLine(line) {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg && msg.method === undefined) return; // a response from the client: ignore
  const id = msg.id;
  try {
    if (msg.method === 'initialize') {
      sendResult(id, {
        protocolVersion: (msg.params && msg.params.protocolVersion) || '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'zcode-plus', version: VERSION },
      });
      return;
    }
    if (msg.method === 'notifications/initialized') return;
    if (msg.method === 'ping') { if (id !== undefined) sendResult(id, {}); return; }
    if (msg.method === 'tools/list') { sendResult(id, { tools: TOOLS }); return; }
    if (msg.method === 'tools/call') {
      const name = msg.params && msg.params.name;
      const args = (msg.params && msg.params.arguments) || {};
      if (name === 'zcode_create_session') {
        const r = await createSession({
          workspacePath: args.workspacePath || process.cwd(),
          prompt: args.prompt,
          model: args.model,
          reasoningLevel: args.reasoningLevel,
          mode: args.mode,
          send: args.send !== false,
        });
        sendResult(id, toolResult(r, !r.ok));
        return;
      }
      if (name === 'zcode_session_status') {
        sendResult(id, toolResult(await status()));
        return;
      }
      sendError(id, -32602, 'Unknown tool: ' + name);
      return;
    }
    if (id !== undefined) sendError(id, -32601, 'Method not found: ' + msg.method);
  } catch (e) {
    if (id !== undefined) sendResult(id, toolResult({ ok: false, error: String((e && e.message) || e) }, true));
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let chain = Promise.resolve();
rl.on('line', (line) => {
  chain = chain.then(() => handleLine(line)).catch((e) => {
    process.stderr.write('mcp handler error: ' + String(e && e.stack || e) + '\n');
  });
});
rl.on('close', () => { chain.finally(() => process.exit(0)); });
