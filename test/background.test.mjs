import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { acquireSingleInstance, releaseLock } from '../src/lock.mjs';
import { PLUGIN_ID, VERSION } from '../src/core.mjs';

test('launcher returns after startup, reports duplicates and releases the lock on exit', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zcp-bg-'));
  const socket = process.platform === 'win32' ? String.raw`\\.\pipe\zcp-bg-${process.pid}` : path.join(root, 'test.sock');
  const app = path.join(root, 'bin', 'fake');
  const cli = path.join(root, process.platform === 'darwin' ? 'Resources' : 'bin/resources', 'glm/zcode.cjs');
  fs.mkdirSync(path.dirname(app), { recursive: true });
  fs.mkdirSync(path.dirname(cli), { recursive: true });
  fs.writeFileSync(app, '');
  fs.writeFileSync(cli, `console.log(JSON.stringify([${JSON.stringify({id:PLUGIN_ID, enabled:true, version:VERSION})}]))`);
  const server = http.createServer((req, res) => res.end('[]'));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    if (server.listening) server.close();
    fs.rmSync(root, { recursive:true, force:true });
  });
  const env = { ...process.env, ZCODE_STORAGE_DIR:root, ZCODE_APP_PATH:app,
    ZCODE_CLI_BIN:process.execPath, ZCODE_CLI_JS:cli, ZCODE_PLUS_NODE:process.execPath,
    ZCODE_CDP_PORT:String(server.address().port), ZCODE_PLUS_SOCKET:socket };
  const run = (...args) => promisify(execFile)(process.execPath, ['bin/zcode-plus.mjs', ...args], { env, timeout:15000 });
  fs.mkdirSync(path.join(root, 'cli'));
  const config = path.join(root, 'cli/config.json');
  fs.writeFileSync(config, '[]');
  await assert.rejects(run('start'), e => e.code === 1 && e.stdout.includes('Invalid MCP configuration'));
  fs.unlinkSync(config);
  assert.match((await run()).stdout, /running in background/);
  assert.match((await run('start')).stdout, /already running/);
  server.close();
  server.closeAllConnections();
  for (let i = 0; i < 40; i++) {
    await sleep(200);
    const lock = await acquireSingleInstance(socket);
    if (lock.ok) return releaseLock(lock);
  }
  assert.fail('background launcher kept the lock after CDP shutdown');
});
