// zcode-plus launcher:
//   1. single-instance lock (per-user unix socket; named pipe on Windows)
//   2. ensure local marketplace + plugin + MCP config are in place
//   3. start ZCode with --remote-debugging-port (or attach to one already running with it)
//   4. stay alive until ZCode exits; then exit too
import { acquireSingleInstance, releaseLock } from './lock.mjs';
export * from './lock.mjs';
import { startToolbar } from './toolbar.mjs';
import { spawn } from 'node:child_process';
import {
  cdpPort,
  ensureMcpConfig,
  getPluginEntry, needsMigration, VERSION,
  installPlugin,
  sleep,
} from './core.mjs';
import { resolveZcodePaths } from './platform.mjs';



export async function cdpAlive(port = cdpPort()) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1200) });
    return r.ok;
  } catch {
    return false;
  }
}

// Returns {ok:true} | {ok:false, exited:true, exitInfo} | {ok:false, timeout:true}
async function waitForCdpOrExit(child, port, timeoutMs = 30000) {
  const start = Date.now();
  let exitInfo = null;
  child.once('exit', (code, signal) => { exitInfo = { code, signal }; });
  while (Date.now() - start < timeoutMs) {
    if (await cdpAlive(port)) return { ok: true };
    if (exitInfo) return { ok: false, exited: true, exitInfo };
    await sleep(400);
  }
  return { ok: false, timeout: true };
}

export function prepareAll(log = () => {}) {
  const changed = [];
  let entry = getPluginEntry();
  if (!entry || !entry.enabled || entry.version !== VERSION || needsMigration()) {
    log('[zcode-plus] installing local marketplace + plugin …');
    const r = installPlugin();
    entry = r.entry;
    changed.push('plugin');
  }
  const mcp = ensureMcpConfig();
  if (mcp.changed) changed.push('mcp');
  return { entry, changed };
}

async function monitorCdpUntilGone(port) {
  let misses = 0;
  for (;;) {
    await sleep(1000);
    if (await cdpAlive(port)) misses = 0;
    else {
      misses++;
      if (misses >= 3) return;
    }
  }
}

export async function launch(onReady = () => {}, log = console.log) {
  const lock = await acquireSingleInstance();
  if (!lock.ok) {
    log(`[zcode-plus] already running${lock.pid ? ` (pid ${lock.pid})` : ''}; this invocation exits.`);
    return 0;
  }
  let stopToolbar;
  try {
    const port = cdpPort();
    const cdpUp = await cdpAlive(port);
    let appExe = null;

    if (!cdpUp) {
      appExe = resolveZcodePaths().appExe;
    }

    const prep = prepareAll(log);
    log(`[zcode-plus] prepared${prep.changed.length ? ' (' + prep.changed.join(', ') + ' updated)' : ' (nothing to update)'}`);

    let child = null;
    if (cdpUp) {
      log(`[zcode-plus] reusing the ZCode already running on CDP ${port}`);
    } else {
      const env = { ...process.env };
      delete env.ELECTRON_RUN_AS_NODE;
      const c = spawn(appExe, [`--remote-debugging-port=${port}`], {
        stdio: 'ignore',
        detached: false,
        env,
      });
      child = await new Promise((resolve, reject) => {
        c.once('error', reject);
        c.once('spawn', () => resolve(c));
      });
      const r = await waitForCdpOrExit(child, port, 30000);
      if (!r.ok) {
        if (r.exited) {
          throw new Error(
            `ZCode 进程启动后马上退出了（code=${r.exitInfo && r.exitInfo.code}, signal=${r.exitInfo && r.exitInfo.signal}）。` +
            `如果已有 ZCode 在运行（通常是没有 --remote-debugging-port=${port}），请先完全退出它，再启动 zcode-plus。`
          );
        }
        try { child.kill('SIGTERM'); } catch {}
        throw new Error(`ZCode did not open CDP port ${port} after starting it`);
      }
      log(`[zcode-plus] started ZCode (pid ${child.pid}) with --remote-debugging-port=${port}`);
    }

    stopToolbar = startToolbar();
    onReady();
    if (child && child.exitCode === null && child.signalCode === null) {
      await new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
    } else if (!child) {
      await monitorCdpUntilGone(port);
    }
    log('[zcode-plus] ZCode exited; zcode-plus exits too.');
    return 0;
  } finally {
    stopToolbar?.();
    await releaseLock(lock);
  }
}
