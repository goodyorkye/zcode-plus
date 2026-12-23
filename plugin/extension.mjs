// zcode-plus — ZCode 官方扩展进程里运行的一个本机 HTTP 入口。
// 只绑定 127.0.0.1，请求必须带 token。收到请求后调用
// ctx.workbench.startDraft(...)（官方能力，grant:none，只写草稿，不发送）。
import http from 'node:http';
import { writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

let state = null;

function json(res, code, obj) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

export async function activate(ctx) {
  if (state) {
    try { state.server.close(); } catch {}
    state = null;
  }
  if (!ctx.extension || !ctx.extension.dataPath) {
    ctx.log.error('[zcode-plus] ctx.extension.dataPath is unavailable');
    return;
  }
  const token = randomBytes(24).toString('hex');
  const server = http.createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      return json(res, 200, { ok: true, pid: process.pid });
    }
    if (req.method !== 'POST' || req.url !== '/create-draft') {
      return json(res, 404, { ok: false, error: 'not-found' });
    }
    if (req.headers['x-zcode-plus-token'] !== token) {
      return json(res, 403, { ok: false, error: 'forbidden' });
    }
    const chunks = [];
    let bytes = 0;
    try {
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 65536) return json(res, 413, { ok: false, error: 'body-too-large' });
        chunks.push(chunk);
      }
    } catch (e) {
      return json(res, 400, { ok: false, error: 'body-read-failed' });
    }
    let data;
    try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return json(res, 400, { ok: false, error: 'invalid-json' }); }
    const text = typeof data?.text === 'string' ? data.text : '';
    if (!text.trim()) return json(res, 400, { ok: false, error: 'empty-text' });
    if (text.length > 4000) return json(res, 400, { ok: false, error: 'text-too-long' });
    const workspace = data.workspace && typeof data.workspace === 'object' ? data.workspace : undefined;
    try {
      await ctx.workbench.startDraft({ text, ...(workspace ? { workspace } : {}) });
      json(res, 200, { ok: true });
    } catch (e) {
      ctx.log.error('[zcode-plus] startDraft failed: ' + (e && e.message || e));
      json(res, 500, { ok: false, error: String(e && e.message || e) });
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  const file = join(ctx.extension.dataPath, 'bridge.json');
  writeFileSync(file, JSON.stringify({
    version: 1,
    port,
    token,
    pid: process.pid,
    startedAt: new Date().toISOString(),
  }), { mode: 0o600 });
  state = { server, file };
  ctx.log.info(`[zcode-plus] listening on 127.0.0.1:${port}`);
}

export function deactivate() {
  if (!state) return;
  try { state.server.close(); } catch {}
  try { rmSync(state.file, { force: true }); } catch {}
  state = null;
}
