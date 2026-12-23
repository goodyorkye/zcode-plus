import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ensureMcpConfig, inspectComposer, getPageTarget, ROOT, VERSION } from '../src/core.mjs';
import { acquireSingleInstance } from '../src/lock.mjs';

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zcp-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('a non-socket is preserved', { skip: process.platform === 'win32' }, async t => {
  const file = path.join(temp(t), 'data');
  fs.writeFileSync(file, 'original');
  await assert.rejects(acquireSingleInstance(file), /unexpected socket/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'original');
});

test('MCP config is reversible and preserves unrelated entries', t => {
  const root = temp(t);
  const old = process.env;
  process.env = { ...old, ZCODE_STORAGE_DIR: root, ZCODE_PLUS_NODE: process.execPath };
  t.after(() => { process.env = old; });
  const file = path.join(root, 'cli', 'config.json');
  fs.mkdirSync(path.dirname(file));
  const original = { mcp: { servers: { another: {} } }, theme: 'light' };
  fs.writeFileSync(file, JSON.stringify(original));
  assert.ok(ensureMcpConfig().changed);
  assert.equal(ensureMcpConfig().changed, false);
  assert.ok(ensureMcpConfig({ remove: true, dryRun: true }).changed);
  assert.ok(ensureMcpConfig({ remove: true }).changed);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), original);
  assert.deepEqual(JSON.parse(fs.readFileSync(file + '.pre-zcode-plus')), original);
  for (const raw of ['{', '{"mcp":[]}', '{"mcp":{"servers":{"zcode-plus":{}}}}']) {
    fs.writeFileSync(file, raw);
    assert.throws(() => ensureMcpConfig());
    assert.equal(fs.readFileSync(file, 'utf8'), raw);
  }
});

test('only a unique ZCode page is selected', async t => {
  const page = { type: 'page', title: 'ZCode', webSocketDebuggerUrl: 'ws://localhost:9333/test' };
  const pages = [{ ...page, title: 'Other' }];
  t.mock.method(globalThis, 'fetch', async () => ({ json: async () => pages }));
  await assert.rejects(getPageTarget());
  pages.push(page);
  assert.equal(await getPageTarget(), page);
  pages.push(page);
  await assert.rejects(getPageTarget());
});

test('history, edited drafts, ambiguous buttons and draft mode never trigger a click', t => {
  const prompt = 'x'.repeat(45) + 'end';
  let clicks = 0;
  const visible = () => [{}];
  const button = { getClientRects: visible, getAttribute: k => k === 'aria-label' ? 'Send' : null, click: () => clicks++ };
  const buttons = [button];
  const editor = { value: prompt + 'edited', getClientRects: visible, parentElement: { querySelectorAll: () => buttons } };
  globalThis.document = { body: { innerText: prompt }, querySelectorAll: () => [editor] };
  t.after(() => { delete globalThis.document; });
  assert.equal(inspectComposer(prompt, true), 'missing');
  editor.value = prompt;
  assert.equal(inspectComposer(prompt, false), 'draft');
  buttons.push(button);
  assert.equal(inspectComposer(prompt, true), 'waiting');
  buttons.pop();
  assert.equal(clicks, 0);
  assert.equal(inspectComposer(prompt, true), 'clicked');
  assert.equal(clicks, 1);
});

test('manifest versions agree', () => {
  const read = file => JSON.parse(fs.readFileSync(path.join(ROOT, file)));
  assert.equal(read('plugin/.zcode-plugin/plugin.json').version, VERSION);
  assert.equal(read('marketplace.json').plugins[0].version, VERSION);
});
