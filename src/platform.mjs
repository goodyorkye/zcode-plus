// Cross-platform lookup of the ZCode Desktop app + its bundled CLI runtime.
// Override with: ZCODE_APP_PATH (the app executable), ZCODE_CLI_BIN, ZCODE_CLI_JS.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';

function exists(p) {
  try { return !!p && fs.existsSync(p); } catch { return false; }
}

function fromExe(appExe) {
  if (isMac) {
    const contents = path.resolve(path.dirname(appExe), '..');
    const cliJs = path.join(contents, 'Resources', 'glm', 'zcode.cjs');
    const helper = path.join(contents, 'Frameworks', 'ZCode Helper.app', 'Contents', 'MacOS', 'ZCode Helper');
    return { appExe, cliJs, cliBin: exists(helper) ? helper : appExe };
  }
  const dir = path.dirname(appExe);
  return { appExe, cliJs: path.join(dir, 'resources', 'glm', 'zcode.cjs'), cliBin: appExe };
}

function runQuiet(cmd, args, timeout = 8000) {
  try {
    return execFileSync(cmd, args, {
      encoding: 'utf8',
      timeout,
      maxBuffer: 8 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    }) || '';
  } catch {
    return '';
  }
}

// Find the ZCode executable from currently running ZCode processes. This is
// the most reliable way when the user installed ZCode in a non-standard place
// (the process itself knows where its binary is).
export function zcodeProcessExecutables() {
  const out = [];
  const add = (p) => {
    p = String(p || '').trim().replace(/^"|"$/g, '');
    if (p && !out.includes(p)) out.push(p);
  };

  if (isMac) {
    // The Electron main process changes its process title to "ZCode", so
    // `ps ... command` no longer shows the path; lsof can read the txt image.
    const ps = runQuiet('ps', ['-axww', '-o', 'pid=,comm=']);
    for (const line of ps.split('\n')) {
      const m = line.trim().match(/^(\d+)\s+(.+)$/);
      if (!m) continue;
      if (path.basename(m[2].trim()) !== 'ZCode') continue;
      const lsof = runQuiet('/usr/sbin/lsof', ['-p', m[1], '-a', '-d', 'txt', '-Fn'])
        || runQuiet('lsof', ['-p', m[1], '-a', '-d', 'txt', '-Fn']);
      for (const l of lsof.split('\n')) {
        if (!l.startsWith('n')) continue;
        const f = l.slice(1);
        if (/\/Contents\/MacOS\/ZCode$/i.test(f)) add(f);
      }
    }
  } else if (isWin) {
    const script = "$ErrorActionPreference='SilentlyContinue'; Get-CimInstance Win32_Process -Filter \"Name='ZCode.exe'\" | ForEach-Object { $_.ExecutablePath }";
    const ps = runQuiet('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], 15000);
    for (const line of ps.split(/\r?\n/)) {
      if (/\.exe$/i.test(line.trim())) add(line);
    }
    if (out.length === 0) {
      const wmic = runQuiet('wmic', ['process', 'where', "name='ZCode.exe'", 'get', 'ExecutablePath', '/value']);
      for (const line of wmic.split(/\r?\n/)) {
        const m = line.match(/^ExecutablePath=(.+)$/i);
        if (m) add(m[1]);
      }
    }
  } else {
    try {
      for (const name of fs.readdirSync('/proc')) {
        if (!/^\d+$/.test(name)) continue;
        try {
          const comm = fs.readFileSync(`/proc/${name}/comm`, 'utf8').trim();
          if (!/zcode/i.test(comm)) continue;
          add(fs.readlinkSync(`/proc/${name}/exe`).replace(/ \(deleted\)$/, ''));
        } catch {}
      }
    } catch {}
  }
  return out;
}

export function zcodePathCandidates() {
  const out = [];
  const seen = new Set();
  const add = (p) => {
    if (!p) return;
    let cand = p;
    if (isMac && /\.app[\\/]?$/i.test(p)) cand = path.join(p, 'Contents', 'MacOS', 'ZCode');
    else if (isWin && exists(p)) {
      try { if (fs.statSync(p).isDirectory()) cand = path.join(p, 'ZCode.exe'); } catch {}
    }
    if (!seen.has(cand)) { seen.add(cand); out.push(cand); }
  };

  add(process.env.ZCODE_APP_PATH);
  for (const p of zcodeProcessExecutables()) add(p);

  if (isMac) {
    add('/Applications/ZCode.app');
    add(path.join(os.homedir(), 'Applications', 'ZCode.app'));
    for (const base of ['/Applications', path.join(os.homedir(), 'Applications')]) {
      try {
        for (const name of fs.readdirSync(base)) {
          if (/^zcode.*\.app$/i.test(name)) add(path.join(base, name));
        }
      } catch {}
    }
  } else if (isWin) {
    const local = process.env.LOCALAPPDATA;
    if (local) {
      add(path.join(local, 'Programs', 'ZCode'));
      add(path.join(local, 'ZCode'));
    }
    for (const key of ['ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432']) {
      const root = process.env[key];
      if (root) add(path.join(root, 'ZCode'));
    }
  } else {
    for (const p of ['/opt/ZCode/zcode', '/opt/zcode/zcode', '/usr/lib/zcode/zcode',
      '/usr/lib/zcode-desktop/zcode', '/usr/bin/zcode']) add(p);
  }

  // Last resort: whatever is on PATH.
  const names = isWin ? ['ZCode.exe', 'zcode.exe'] : ['ZCode', 'zcode'];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const n of names) add(path.join(dir, n));
  }
  return out;
}

let cached = null;

export function resolveZcodePaths() {
  if (cached) return cached;
  const tried = [];
  for (const appExe of zcodePathCandidates()) {
    const c = fromExe(appExe);
    tried.push(c.appExe);
    if (!exists(c.appExe) || !exists(c.cliJs)) continue;
    if (process.env.ZCODE_CLI_JS) c.cliJs = process.env.ZCODE_CLI_JS;
    if (process.env.ZCODE_CLI_BIN) c.cliBin = process.env.ZCODE_CLI_BIN;
    cached = c;
    return c;
  }
  throw new Error(
    '找不到 ZCode Desktop（或它的 CLI 资源）。已尝试：' + tried.slice(0, 12).join(' | ') +
    '。可以用 ZCODE_APP_PATH 指定 ZCode 可执行文件（macOS 的 .app 或 Windows 的 ZCode.exe）。'
  );
}
