import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export function lockSocketPath() {
  if (process.env.ZCODE_PLUS_SOCKET) return process.env.ZCODE_PLUS_SOCKET;
  if (process.platform === 'win32') {
    let user = 'user';
    try { user = os.userInfo().username || user; } catch {}
    user = user.replace(/[^a-zA-Z0-9_.-]/g, '_');
    return `\\\\.\\pipe\\zcode-plus-${user}`;
  }
  const uid = typeof process.getuid === 'function' ? process.getuid() : 'user';
  return path.join(os.tmpdir(), `zcode-plus-${uid}.sock`);
}

function probeExisting(sock, timeoutMs = 500) {
  return new Promise((resolve, reject) => {
    const s = net.connect(sock);
    let data = '';
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { s.destroy(); } catch {}
      resolve(value);
    };
    const timer = setTimeout(() => finish(0), timeoutMs);
    s.on('data', (d) => { data += d; });
    s.on('end', () => {
      let pid = 0;
      try { pid = JSON.parse(data.trim()).pid || 0; } catch {}
      finish(pid);
    });
    s.on('error', (e) => {
      if (!['ENOENT', 'ECONNREFUSED'].includes(e.code)) reject(e);
      finish(null);
    });
  });
}

function listenServer(server, sock) {
  return new Promise((resolve, reject) => {
    const onError = (e) => { server.off('listening', onOk); reject(e); };
    const onOk = () => { server.off('error', onError); resolve(); };
    server.once('error', onError);
    server.once('listening', onOk);
    server.listen(sock);
  });
}

export async function acquireSingleInstance(sock = lockSocketPath()) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const file = process.platform !== 'win32' && fs.lstatSync(sock, { throwIfNoEntry: false });
    if (file && (!file.isSocket() || file.uid !== process.getuid())) {
      throw new Error('Refusing to remove unexpected socket path: ' + sock);
    }
    const existingPid = await probeExisting(sock);
    if (existingPid !== null) return { ok: false, pid: existingPid || null, socket: sock };
    if (file) {
      // stale socket file left by a dead process: connect() failed above, remove it.
      const current = fs.lstatSync(sock, { throwIfNoEntry: false });
      if (!current?.isSocket() || current.ino !== file.ino || current.dev !== file.dev) continue;
      fs.unlinkSync(sock);
    }
    const server = net.createServer((conn) => {
      // A probe can disconnect before the asynchronous PID write completes.
      conn.on('error', () => conn.destroy());
      conn.end(JSON.stringify({ pid: process.pid, tool: 'zcode-plus' }) + '\n');
    });
    try {
      await listenServer(server, sock);
      // Opening a Windows pipe for chmod can itself create a short-lived client.
      if (process.platform !== 'win32') {
        try { fs.chmodSync(sock, 0o600); } catch {}
      }
      return { ok: true, server, socket: sock };
    } catch (e) {
      try { server.close(); } catch {}
      if (e.code === 'EADDRINUSE') { await sleep(100); continue; }
      throw e;
    }
  }
  return { ok: false, pid: null, socket: sock };
}

export async function releaseLock(lock) {
  if (!lock) return;
  await new Promise(resolve => lock.server.close(resolve));
}
