import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { usage } from '../src/toolbar.mjs';

test('draft does not open a database', async () => {
  assert.equal(await usage('draft', 'missing.sqlite'), null);
});

test('usage includes nested agents once, excludes forks and side chats', async t => {
  const { DatabaseSync } = await import('node:sqlite').catch(() => ({}));
  if (!DatabaseSync) return t.skip('node:sqlite unavailable');
  const dir = mkdtempSync(join(tmpdir(),'zcp-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const file = join(dir,'usage.sqlite');
  const db = new DatabaseSync(file);
  db.exec(`
    create table session(id text primary key,parent_id text,task_type text);
    insert into session values ('a',null,'interactive'),('b','a','subagent_child'),
      ('c','b','subagent_child'),('d','a','fork'),('e','a','selection_side_chat'),('f',null,'interactive');
    create table model_usage(id integer,session_id text,started_at integer,input_tokens integer,
      output_tokens integer,reasoning_tokens integer,cache_read_input_tokens integer,
      cache_creation_input_tokens integer,provider_total_tokens integer,computed_total_tokens integer);
    insert into model_usage values (1,'a',1,90,10,3,50,4,100,100),
      (2,'b',2,30,5,0,20,0,null,35),(3,'c',3,5,2,0,0,0,7,9),
      (4,'d',4,80,1,0,0,0,81,81),(5,'e',5,80,1,0,0,0,81,81);
  `);
  db.close();
  assert.deepEqual(await usage('a',file), {requests:3,total:142,main:100,children:2,
    input:125,output:17,reasoning:3,cached:70,written:4,recent:7});
  assert.equal((await usage('b',file)).total,42);
  assert.equal((await usage('f',file)).total,0);
  assert.equal(await usage("a' OR 1=1 --",file),null);
});
