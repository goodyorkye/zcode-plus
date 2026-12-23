import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { selectionOptions, resolveModel, checkSelection } from '../src/selection.mjs';
import { submissionExpression } from '../src/core.mjs';

test('omitted parameters preserve the existing path and invalid inputs fail', () => {
  assert.equal(selectionOptions({}), null);
  assert.throws(() => selectionOptions({mode:'other'}));
  assert.throws(() => selectionOptions({model: ' '}));
  assert.throws(() => selectionOptions({reasoningLevel: 1}));
  assert.equal(selectionOptions({reasoningLevel:'low'}).mode,undefined);
  assert.doesNotMatch(submissionExpression('test',true,null),/reactFiber/);
});

test('disambiguate a model by provider and retain provider IDs containing colons', () => {
  const groups = ['first','account:second'].map(id => ({
    key:'registry-provider:'+id, label:id, items:[{key:'registry-provider:'+id+':demo',name:'Demo'}],
  }));
  assert.throws(() => resolveModel(groups,'demo'),/不唯一/);
  assert.throws(() => resolveModel(groups,'missing'),/找不到/);
  assert.equal(resolveModel(groups,'account:second/demo').provider,'account:second');
  assert.equal(resolveModel(groups.slice(0,1),'demo').model,'demo');
});

test('the actual serialized submission checks the draft before clicking', () => {
  const expected = {workspace:'/test',provider:'p',model:'demo',mode:'build',reasoningLevel:'low',plan:false};
  const draftConfig = {mode:'build',modelSelection:{providerId:'p',modelId:'demo',options:{reasoningLevel:'low'}}};
  const node = {memoizedProps:{workspacePath:'/test',draftConfig},stateNode:{}};
  node.stateNode.current = node;
  const trigger = {__reactFiber$test:node};
  let clicks = 0;
  const visible = () => [{}];
  const button = {getClientRects:visible,getAttribute:()=> 'Send',click:()=>clicks++};
  const input = {innerText:'hello',getClientRects:visible,parentElement:{querySelectorAll:()=>[button]}};
  const pane = {getClientRects:visible,querySelector:s=>s.includes('input')?input:trigger};
  const document = {querySelectorAll:s=>s.includes('session-pane')?[pane]:[input]};
  const run = (send,config) => vm.runInNewContext(submissionExpression('hello',send,config),{document});
  for (const key of Object.keys(expected)) {
    const changed = {...expected,[key]:'other'};
    assert.equal(checkSelection(expected, changed),false);
    assert.equal(run(true,changed),'changed');
  }
  assert.equal(run(false,expected),'draft');
  assert.equal(clicks,0);
  assert.equal(run(true,expected),'clicked');
  assert.equal(clicks,1);
});
