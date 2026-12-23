import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zcodePathCandidates, zcodeProcessExecutables } from '../src/platform.mjs';

test('ZCODE_APP_PATH is the first candidate', () => {
  const old = process.env.ZCODE_APP_PATH;
  const fake = '/nonexistent/zcode-for-test';
  process.env.ZCODE_APP_PATH = fake;
  try {
    const c = zcodePathCandidates();
    assert.ok(c.length > 0);
    assert.match(c[0], /zcode-for-test/);
  } finally {
    if (old === undefined) delete process.env.ZCODE_APP_PATH; else process.env.ZCODE_APP_PATH = old;
  }
});

test('macOS .app expands to the inner executable candidate', () => {
  if (process.platform !== 'darwin') return;
  const old = process.env.ZCODE_APP_PATH;
  process.env.ZCODE_APP_PATH = '/Applications/Some ZCode.app';
  try {
    assert.ok(zcodePathCandidates().some((p) => p.endsWith(path.join('Contents', 'MacOS', 'ZCode'))));
  } finally {
    if (old === undefined) delete process.env.ZCODE_APP_PATH; else process.env.ZCODE_APP_PATH = old;
  }
});

test('process executables (if any) are absolute paths', () => {
  const list = zcodeProcessExecutables();
  assert.ok(Array.isArray(list));
  for (const p of list) assert.ok(path.isAbsolute(p));
});

test('data root override is respected', async () => {
  const old = process.env.ZCODE_STORAGE_DIR;
  process.env.ZCODE_STORAGE_DIR = path.join(os.tmpdir(), 'zcode-plus-test-data-root');
  try {
    const { dataRoot } = await import('../src/core.mjs');
    assert.equal(dataRoot(), process.env.ZCODE_STORAGE_DIR);
  } finally {
    if (old === undefined) delete process.env.ZCODE_STORAGE_DIR; else process.env.ZCODE_STORAGE_DIR = old;
  }
  // keep fs import used for symmetry
  assert.equal(typeof fs.existsSync, 'function');
});
