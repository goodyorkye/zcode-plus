import { managedRoot, prepareRuntime, removeRuntime, canMigrate, isInstallation } from './runtime.mjs';
import { selectionOptions, configureDraft, draftState, propsOf, checkSelection } from './selection.mjs';
// Core helpers for zcode-plus.
// Node >= 22 (global WebSocket is used for CDP).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { renameSync, rmSync } from 'node:fs';
import { acquireSingleInstance, releaseLock, lockSocketPath } from './lock.mjs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveZcodePaths } from './platform.mjs';

const SOURCE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const ROOT = managedRoot(SOURCE, dataRoot());
export const VERSION = JSON.parse(readFileSync(path.join(SOURCE, 'package.json'), 'utf8')).version;
export const MARKET_NAME = 'zcode-plus-local';
export const PLUGIN_NAME = 'zcode-plus';
export const PLUGIN_ID = `${PLUGIN_NAME}@${MARKET_NAME}`;

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function dataRoot() {
  return (process.env.ZCODE_STORAGE_DIR || '').trim() || path.join(os.homedir(), '.zcode');
}

export function cdpPort() {
  return Number(process.env.ZCODE_CDP_PORT || 9333);
}

// ---------------------------------------------------------------------------
// zcode CLI (the bundled one inside the app; not on PATH by default on macOS)
// ---------------------------------------------------------------------------

export function zcodeCli() {
  const p = resolveZcodePaths();
  return { bin: p.cliBin, js: p.cliJs };
}

export function runZcodeCli(args) {
  const { bin, js } = zcodeCli();
  return execFileSync(bin, [js, ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 180000,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function parseJsonOutput(out) {
  const s = String(out ?? '');
  const firstArr = s.indexOf('[');
  const firstObj = s.indexOf('{');
  const idx = firstArr === -1 ? firstObj : (firstObj === -1 ? firstArr : Math.min(firstArr, firstObj));
  if (idx === -1) throw new Error('zcode CLI 没有返回 JSON: ' + s.slice(0, 300));
  return JSON.parse(s.slice(idx));
}

export function listPlugins() {
  const out = runZcodeCli(['plugins', 'list', '--json']);
  const arr = parseJsonOutput(out);
  if (!Array.isArray(arr)) throw new Error('plugins list 返回值不是数组');
  return arr;
}

export function listMarketplaces() {
  return parseJsonOutput(runZcodeCli(['plugins', 'marketplace', 'list', '--json']));
}

export function mcpServerConfig() {
  prepareRuntime(SOURCE, ROOT, VERSION);
  if (process.env.ZCODE_PLUS_NODE) {
    return {
      type: 'stdio',
      command: process.env.ZCODE_PLUS_NODE,
      args: [path.join(ROOT, 'src', 'mcp-server.mjs')],
    };
  }
  // Use ZCode's own Electron runtime as Node — no system Node/npm dependency.
  const p = resolveZcodePaths();
  return {
    type: 'stdio',
    command: p.cliBin,
    args: [path.join(ROOT, 'src', 'mcp-server.mjs')],
    env: { ELECTRON_RUN_AS_NODE: '1' },
  };
}

// Write the MCP server entry into ZCode's own config (mcp.servers['zcode-plus']).
export function ensureMcpConfig({ remove = false, dryRun = false } = {}) {
  const configPath = path.join(dataRoot(), 'cli', 'config.json');
  const read = () => existsSync(configPath) ? readFileSync(configPath, 'utf8') : null;
  const raw = read();
  const cfg = JSON.parse(raw ?? '{}');
  for (const item of [cfg, cfg?.mcp, cfg?.mcp?.servers]) {
    if (item !== undefined && (!item || typeof item !== 'object' || Array.isArray(item))) {
      throw new Error('Invalid MCP configuration: ' + configPath);
    }
  }
  cfg.mcp ??= {};
  const servers = cfg.mcp.servers ??= {};
  const prev = servers[PLUGIN_NAME];
  if (prev !== undefined && prev?.args?.[0] !== path.join(ROOT, 'src', 'mcp-server.mjs')
      && (remove || SOURCE === ROOT || !canMigrate(prev))) {
    throw new Error('Existing zcode-plus entry belongs to another installation: ' + configPath);
  }
  const server = remove ? undefined : mcpServerConfig();
  const changed = JSON.stringify(prev) !== JSON.stringify(server);
  if (changed && !dryRun) {
    if (remove) delete servers[PLUGIN_NAME];
    else servers[PLUGIN_NAME] = server;
    mkdirSync(path.dirname(configPath), { recursive: true });
    const tmp = configPath + '.' + process.pid + '.tmp';
    const backup = configPath + '.pre-zcode-plus';
    if (raw !== null && !existsSync(backup)) {
      writeFileSync(backup, raw, { flag: 'wx', mode: 0o600 });
    }
    writeFileSync(tmp, JSON.stringify(cfg, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    try {
      if (read() !== raw) throw new Error('Configuration changed, please retry');
      renameSync(tmp, configPath);
    } finally { rmSync(tmp, { force: true }); }
  }
  return { changed, configPath, server };
}

export function uninstall(dryRun = false) {
  const market = listMarketplaces().find(m => m.name === MARKET_NAME);
  if (market && market.source?.path !== ROOT) throw new Error('Marketplace belongs to another directory');
  const plugin = !!market && listPlugins().some(p => p.id === PLUGIN_ID);
  const mcp = ensureMcpConfig({ remove: true, dryRun });
  if (!dryRun && market) {
    if (plugin) runZcodeCli(['plugins', 'uninstall', PLUGIN_ID, '--scope', 'user', '--force', '--json']);
    runZcodeCli(['plugins', 'marketplace', 'remove', MARKET_NAME, '--json']);
  }
  if (!dryRun) removeRuntime(SOURCE, ROOT);
  return { dryRun, plugin, marketplace: !!market, mcp: mcp.changed };
}

export function getPluginEntry() {
  try {
    return listPlugins().find((p) => p.id === PLUGIN_ID) || null;
  } catch (e) {
    return null;
  }
}

export function needsMigration() {
  if (SOURCE === ROOT) return false;
  const market = listMarketplaces().find(m => m.name === MARKET_NAME);
  const old = market?.source?.path;
  if (market && old !== ROOT && !isInstallation(old) &&
      !(old && canMigrate({type:'stdio',args:[path.join(old,'src','mcp-server.mjs')]}))) {
    throw new Error('Unknown marketplace source: ' + old);
  }
  return old !== ROOT;
}

export function installPlugin() {
  const migrating = needsMigration();
  prepareRuntime(SOURCE, ROOT, VERSION);
  const steps = [];
  let addError = '';
  try {
    const out = runZcodeCli(['plugins', 'marketplace', 'add', ROOT, '--json']);
    steps.push({ step: 'marketplace add', ok: true, out: String(out).trim().slice(0, 400) });
  } catch (e) {
    addError = String((e && e.stderr) || (e && e.message) || e).slice(0, 600);
    steps.push({ step: 'marketplace add', ok: false, note: addError });
  }
  if (migrating && needsMigration()) throw new Error('Marketplace registration failed: ' + addError);
  let installError = '';
  try {
    const out = runZcodeCli(['plugins', 'install', PLUGIN_ID, '--scope', 'user', '--json']);
    steps.push({ step: 'install', ok: true, out: String(out).trim().slice(0, 800) });
  } catch (e) {
    installError = String((e && e.stderr) || (e && e.message) || e).slice(0, 600);
    steps.push({ step: 'install', ok: false, note: installError });
  }
  let entry = getPluginEntry();
  if (entry && !entry.enabled) {
    try {
      runZcodeCli(['plugins', 'enable', PLUGIN_ID, '--json']);
      steps.push({ step: 'enable', ok: true });
    } catch (e) {
      steps.push({ step: 'enable', ok: false, note: String(e.message || e).slice(0, 300) });
    }
    entry = getPluginEntry();
  }
  if (!entry) {
    throw new Error('插件安装失败。' + (addError || installError || 'plugins list 里没有 ' + PLUGIN_ID));
  }
  return { entry, steps };
}

export function ensurePlugin() {
  const entry = getPluginEntry();
  if (entry && entry.enabled && (!entry.diagnostics || entry.diagnostics.length === 0)) {
    return { entry, installed: false, steps: [] };
  }
  const r = installPlugin();
  return { entry: r.entry, installed: true, steps: r.steps };
}

// ---------------------------------------------------------------------------
// Bridge file written by the extension (ctx.extension.dataPath/bridge.json)
// ---------------------------------------------------------------------------

export function bridgeFilePath(entry) {
  if (!entry || !entry.dataPath) return null;
  return path.join(entry.dataPath, 'bridge.json');
}

export function readBridge(entry) {
  const file = bridgeFilePath(entry);
  if (!file) return null;
  try {
    const j = JSON.parse(readFileSync(file, 'utf8'));
    if (j && j.port && j.token) return { ...j, file };
  } catch {}
  return null;
}

export async function waitForBridge(entry, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const b = readBridge(entry);
    if (b) return b;
    await sleep(300);
  }
  return null;
}

async function callBridge(bridge, payload) {
  const res = await fetch(`http://127.0.0.1:${bridge.port}/create-draft`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-zcode-plus-token': bridge.token,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { ok: false, error: text.slice(0, 200) }; }
  if (!res.ok || !data.ok) throw new Error('扩展 startDraft 请求失败: ' + (data.error || res.status));
  return data;
}

// ---------------------------------------------------------------------------
// CDP (page target only; used ONLY for the final click on the 发送 button)
// ---------------------------------------------------------------------------

export async function getPageTarget(port = cdpPort()) {
  let r;
  try {
    r = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(3000) });
  } catch (e) {
    throw new Error(`连不上 ZCode 的 CDP 端口 ${port}。ZCode 需要用 --remote-debugging-port=${port} 启动。`);
  }
  const arr = await r.json();
  const pages = arr.filter(t => t.type === 'page' && t.webSocketDebuggerUrl);
  const matches = pages.filter(t => /zcode/i.test(t.title + ' ' + t.url));
  const page = matches.length === 1 && matches[0];
  if (!page) throw new Error('无法唯一识别 ZCode 窗口，请检查调试端口或关闭多余窗口');

  return page;
}

export async function cdpEvaluate(wsUrl, expression, timeoutMs = 15000) {
  if (typeof WebSocket !== 'function') {
    throw new Error('当前 Node 没有全局 WebSocket（需要 Node >= 22）');
  }
  return await new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      reject(new Error('CDP evaluate 超时'));
    }, timeoutMs);
    const done = (err, val) => {
      clearTimeout(timer);
      try { ws.close(); } catch {}
      if (err) reject(err); else resolve(val);
    };
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: { expression, returnByValue: true, awaitPromise: true },
      }));
    });
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(String(ev.data)); } catch { return; }
      if (msg.id !== 1) return;
      if (msg.error) return done(new Error(JSON.stringify(msg.error)));
      const r = msg.result;
      if (r && r.exceptionDetails) {
        return done(new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'evaluate exception'));
      }
      done(null, r && r.result ? r.result.value : undefined);
    });
    ws.addEventListener('error', () => done(new Error('CDP websocket error')));
  });
}

// Serialized into the target page. Match and click in the same JS turn.
export function inspectComposer(prompt, send) {
  const visible = el => el.getClientRects().length > 0;
  const editors = [...document.querySelectorAll('textarea,[contenteditable="true"],[contenteditable="plaintext-only"]')];
  const normalize = text => text.replace(/\r\n/g, '\n').trim();
  const matching = editors.filter(el => visible(el) && normalize(el.value ?? el.innerText) === normalize(prompt));
  if (matching.length !== 1) return 'missing';
  if (!send) return 'draft';
  for (let root = matching[0].parentElement; root && root !== document.body; root = root.parentElement) {
    if (editors.some(el => el !== matching[0] && visible(el) && root.contains(el))) break;
    const buttons = [...root.querySelectorAll('button')].filter(el => visible(el) &&
      ['发送', 'Send'].includes((el.getAttribute('aria-label') || el.innerText).trim()));
    if (!buttons.length) continue;
    if (buttons.length !== 1 || buttons[0].disabled || buttons[0].getAttribute('aria-disabled') === 'true') break;
    buttons[0].click();
    return 'clicked';
  }
  return 'waiting';
}

export function submissionExpression(prompt, send, expected) {
  const submit = '(' + inspectComposer.toString() + ')(' + JSON.stringify(prompt) + ',' + !!send + ')';
  if (!expected) return submit;
  // Validate the committed configuration and click in a single renderer turn.
  return `(${checkSelection})((${draftState})(${JSON.stringify(prompt)},${propsOf}),${JSON.stringify(expected)})
    ? ${submit} : "changed"`;
}

async function submitDraft(page, prompt, send, expected) {
  const expr = submissionExpression(prompt, send, expected);
  const until = Date.now() + 20000;
  let seen = false;
  while (Date.now() < until) {
    const state = await cdpEvaluate(page.webSocketDebuggerUrl, expr);
    if (state === 'clicked' || state === 'draft') return true;
    if (state === 'changed') return false;
    if (state === 'waiting') seen = true;
    else if (seen) break;
    await sleep(300);
  }
  return false;
}

// ---------------------------------------------------------------------------
// Read-only task index lookup (sqlite3 CLI; no DB writes)
// ---------------------------------------------------------------------------

// macOS ships sqlite3 3.32 which has no -json / json_object. Use CSV + a tiny parser.
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else { quoted = false; }
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  const header = rows.shift();
  if (!header) return [];
  return rows.filter((r) => r.length === header.length)
    .map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
}

let nodeSqliteModule;
let nodeSqliteTried = false;

export async function sqliteRead(sql, db = path.join(dataRoot(), 'v2', 'tasks-index.sqlite')) {
  if (!existsSync(db)) throw new Error('找不到数据库: ' + db);
  if (!nodeSqliteTried) {
    nodeSqliteTried = true;
    try { nodeSqliteModule = await import('node:sqlite'); } catch { nodeSqliteModule = null; }
  }
  if (nodeSqliteModule && nodeSqliteModule.DatabaseSync) {
    const d = new nodeSqliteModule.DatabaseSync(db, { readOnly: true });
    try {
      return d.prepare(sql).all();
    } finally {
      try { d.close(); } catch {}
    }
  }
  // Fallback for older Node: the sqlite3 command line client (CSV output).
  let out = '';
  try {
    out = execFileSync('sqlite3', ['-readonly', '-csv', '-header', db, sql], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      timeout: 15000,
    });
  } catch (e) {
    throw new Error('读取 SQLite 失败: ' + String(e.message || e));
  }
  if (!out.trim()) return [];
  return parseCsv(out);
}

export function sqlString(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}

// The new session may reuse an already existing draft placeholder task row
// (its created_at can predate the send), so match on the prompt text in
// meta_json/title plus a recent updated_at instead of on a task_id diff.
export async function waitForNewSession(workspacePath, prompt, sinceMs, timeoutMs = 30000, previous = []) {
  const ws = sqlString(workspacePath);
  const sql = `select task_id, title, mode, task_status, workspace_path, created_at, updated_at, meta_json from tasks where deleted=0 and workspace_path=${ws} order by updated_at desc limit 100`;
  const needle = String(prompt).replace(/\s+/g, ' ').trim().slice(0, 30);
  const start = Date.now();
  let last = null;
  while (Date.now() - start < timeoutMs) {
    try {
      const rows = await sqliteRead(sql);
      const hits = rows.filter((r) => {
        if (previous.some(p => p.task_id === r.task_id && p.updated_at === r.updated_at)) return false;
        if (Number(r.updated_at) < sinceMs - 5000) return false;
        if ((r.title || '').includes(needle)) return true;
        try {
          const meta = JSON.parse(r.meta_json || '{}');
          return String(meta.title || '').includes(needle);
        } catch { return false; }
      });
      if (hits.length > 1) return null;
      const [hit] = hits;
      if (hit) {
        last = hit;
        // mode flips from default -> guarded shortly after the send; wait a moment.
        if (hit.mode && hit.mode !== 'default') return hit;
      }
    } catch {}
    await sleep(500);
  }
  return last;
}

// ---------------------------------------------------------------------------
// The whole flow
// ---------------------------------------------------------------------------

export async function status() {
  const entry = getPluginEntry();
  const out = {
    pluginId: PLUGIN_ID,
    installed: !!entry,
    enabled: !!(entry && entry.enabled),
    diagnostics: entry ? (entry.diagnostics || []) : null,
    dataPath: entry ? entry.dataPath || null : null,
    bridge: false,
    cdp: false,
    cdpPort: cdpPort(),
    dataRoot: dataRoot(),
  };
  const bridge = readBridge(entry);
  if (bridge) try {
    const r = await fetch(`http://127.0.0.1:${bridge.port}/health`, { signal: AbortSignal.timeout(1500) });
    out.bridge = r.ok && (await r.json()).pid === bridge.pid;
  } catch {}
  try {
    const r = await fetch(`http://127.0.0.1:${out.cdpPort}/json/version`, { signal: AbortSignal.timeout(2000) });
    out.cdp = r.ok;
  } catch {}
  return out;
}

export async function createSession(opts = {}) {
  const lock = await acquireSingleInstance(lockSocketPath() + '.send');
  if (!lock.ok) throw new Error('另一个会话正在创建，请稍后重试');
  try { return await createLocked(opts); }
  finally { await releaseLock(lock); }
}

async function createLocked(opts) {
  const {
    workspacePath,
    prompt,
    send = true,
    installIfMissing = true,
    bridgeTimeoutMs = 20000,
    sessionTimeoutMs = 30000,
  } = opts;
  const options = selectionOptions(opts);
  if (!workspacePath) throw new Error('缺少 workspacePath');
  if (!prompt || !String(prompt).trim()) throw new Error('缺少 prompt');
  if (!existsSync(workspacePath)) throw new Error('workspacePath 不存在: ' + workspacePath);

  let entry = getPluginEntry();
  let installed = false;
  if (!entry || !entry.enabled) {
    if (!installIfMissing) throw new Error('插件未安装/未启用: ' + PLUGIN_ID);
    const r = installPlugin();
    entry = r.entry;
    installed = true;
  }
  if (!entry) throw new Error('找不到插件 ' + PLUGIN_ID);

  const page = await getPageTarget(); // fail fast if ZCode has no debug port
  let bridge = await waitForBridge(entry, bridgeTimeoutMs);
  if (!bridge) {
    throw new Error('插件没有写出 bridge.json（扩展可能还没激活）。如果刚安装，请重启 ZCode 再试。');
  }

  const previous = send ? await sqliteRead('select task_id, updated_at from tasks where deleted=0 and workspace_path=' + sqlString(workspacePath) + ' order by updated_at desc limit 100') : [];
  const since = Date.now();
  await callBridge(bridge, { text: prompt, workspace: { workspacePath } });
  const expected = options ? await configureDraft(
    expr => cdpEvaluate(page.webSocketDebuggerUrl, expr), prompt, path.resolve(workspacePath), options
  ) : null;
  const details = expected ? { draftSelection: {
    providerId: expected.provider, model: expected.model, reasoningLevel: expected.reasoningLevel, mode: expected.mode,
  }} : {};
  const unknown = { ...details, ok: false, stage: 'send_unconfirmed', sent: null, retrySafe: false,
    error: '发送结果未确认，请先检查 ZCode，避免重复发送' };
  let confirmed;
  try { confirmed = await submitDraft(page, prompt, send, expected); }
  catch (e) {
    if (send) return unknown;
    throw e;
  }
  if (!confirmed) throw new Error('无法确认草稿、配置或发送按钮，未点击发送');
  if (!send) return { ok: true, stage: 'draft', sent: false, workspacePath, installed, ...details };
  const row = await waitForNewSession(workspacePath, prompt, since, sessionTimeoutMs, previous);
  if (!row) return unknown;
  return {
    ok: true,
    ...details,
    stage: 'sent',
    sent: true,
    sessionId: row.task_id,
    mode: row.mode,
    taskStatus: row.task_status,
    title: row.title,
    workspacePath: row.workspace_path || workspacePath,
    installed,
  };
}
