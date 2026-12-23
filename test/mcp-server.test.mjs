import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const server = path.join(here, '..', 'src', 'mcp-server.mjs');

test('MCP server answers initialize and tools/list', async () => {
  const child = spawn(process.execPath, [server], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = readline.createInterface({ input: child.stdout });
  const messages = [];
  const waitFor = (id) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('MCP response timeout')), 5000);
    const onLine = (l) => {
      try {
        const m = JSON.parse(l);
        if (m.id === id) { clearTimeout(timer); lines.off('line', onLine); resolve(m); }
      } catch {}
    };
    lines.on('line', onLine);
  });

  try {
    const initP = waitFor(1);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } }) + '\n');
    const init = await initP;
    assert.equal(init.result.serverInfo.name, 'zcode-plus');

    const listP = waitFor(2);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n');
    const list = await listP;
    const create = list.result.tools.find(t => t.name === 'zcode_create_session');
    assert.deepEqual(create.inputSchema.required, ['prompt']);
    const props = create.inputSchema.properties;
    assert.equal(props.model.type, 'string');
    assert.equal(props.reasoningLevel.type, 'string');
    assert.deepEqual(props.mode.enum, ['build','guarded','yolo']);
    const names = list.result.tools.map((t) => t.name).sort();
    assert.deepEqual(names, ['zcode_create_session', 'zcode_session_status']);
  } finally {
    child.kill();
  }
});
