import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from '../src/core.mjs';

test('parseCsv handles quoted commas, quotes and newlines', () => {
  const rows = parseCsv('a,b,c\n1,"x,y","he said ""hi"""\n2,"line1\nline2",z\n');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].a, '1');
  assert.equal(rows[0].b, 'x,y');
  assert.equal(rows[0].c, 'he said "hi"');
  assert.equal(rows[1].b, 'line1\nline2');
});

test('parseCsv returns [] for header only', () => {
  assert.deepEqual(parseCsv('a,b\n'), []);
  assert.deepEqual(parseCsv(''), []);
});
