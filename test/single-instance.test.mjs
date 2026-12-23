import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { acquireSingleInstance, releaseLock, lockSocketPath } from '../src/launcher.mjs';

const skip = process.platform === 'win32' ? 'unix socket behavior is POSIX-only' : false;

test('acquire/release: a second acquire is refused, release frees it', async (t) => {
  const prev = process.env.ZCODE_PLUS_SOCKET;
  const sock = process.platform === 'win32' ? String.raw`\\.\pipe\zcode-plus-test-${process.pid}`
    : path.join(os.tmpdir(), `zcode-plus-test-${process.pid}-${Date.now()}.sock`);
  process.env.ZCODE_PLUS_SOCKET = sock;
  t.after(() => {
    if (prev === undefined) delete process.env.ZCODE_PLUS_SOCKET; else process.env.ZCODE_PLUS_SOCKET = prev;
    if (!skip) try { fs.unlinkSync(sock); } catch {}
  });

  assert.equal(lockSocketPath(), sock);
  const a = await acquireSingleInstance();
  assert.equal(a.ok, true);
  t.after(() => { if (a.server.listening) a.server.close(); });
  const probe = new EventEmitter();
  probe.destroy = () => { probe.destroyed = true; };
  probe.end = () => queueMicrotask(() => probe.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })));
  a.server.emit('connection', probe);
  await Promise.resolve();
  assert.equal(probe.destroyed, true);
  const b = await acquireSingleInstance();
  assert.equal(b.ok, false);
  await releaseLock(a);
  if (!skip) assert.equal(fs.existsSync(sock), false);
  const c = await acquireSingleInstance();
  assert.equal(c.ok, true);
  await releaseLock(c);
});

test('a stale socket file left by a killed listener is cleared and re-bound', { skip }, async (t) => {
  const prev = process.env.ZCODE_PLUS_SOCKET;
  const sock = path.join(os.tmpdir(), `zcode-plus-stale-${process.pid}-${Date.now()}.sock`);
  process.env.ZCODE_PLUS_SOCKET = sock;
  t.after(() => {
    if (prev === undefined) delete process.env.ZCODE_PLUS_SOCKET; else process.env.ZCODE_PLUS_SOCKET = prev;
    try { fs.unlinkSync(sock); } catch {}
  });

  // Child holds the lock and is killed with SIGKILL, leaving the socket file behind.
  const code = `import(${JSON.stringify(new URL('../src/launcher.mjs', import.meta.url).href)}).then(async (m) => {
    const l = await m.acquireSingleInstance();
    console.log(l.ok ? 'ready' : 'busy');
    if (l.ok) setInterval(() => {}, 1000);
  });`;
  const { spawn } = await import('node:child_process');
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], {
    env: { ...process.env, ZCODE_PLUS_SOCKET: sock },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('child did not become ready')), 5000);
    child.stdout.on('data', (d) => {
      if (String(d).includes('ready')) { clearTimeout(timer); resolve(); }
    });
  });
  child.kill('SIGKILL');
  await new Promise((resolve) => child.once('exit', resolve));
  assert.equal(fs.existsSync(sock), true, 'SIGKILL leaves the unix socket file behind');

  const lock = await acquireSingleInstance();
  assert.equal(lock.ok, true);
  await releaseLock(lock);
});
