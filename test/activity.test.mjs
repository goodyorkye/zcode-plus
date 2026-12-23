import test from 'node:test';
import assert from 'node:assert/strict';
import { syncActivity } from '../src/activity.mjs';

function fixture() {
  const slot = {
    classList: new Set(['relative']),
    setAttribute() { this.busy = true; },
    removeAttribute() { this.busy = false; },
    querySelector() { return this.spinner; }
  };
  slot.classList.contains = slot.classList.has;
  const info = { phase: 'completedSuccess', hasBackgroundWork: true };
  const row = { dataset: { taskItemKey: 'C:/project:sess_1' }, firstElementChild: slot,
    __reactFiber$test: { alternate: null, memoizedProps: { task: { taskId: 'sess_1', __zcodeSessionActivity: info } } } };
  const pane = { dataset: { sessionId: 'sess_1' }, querySelector: () => null };
  const tick = () => syncActivity({querySelectorAll(selector) {
    if (selector === '[data-task-item-key]') return [row];
    if (selector.startsWith('[data-session-pane-root]')) return [pane];
    return slot.busy ? [slot] : [];
  }});
  return { slot, row, info, pane, tick };
}

test('background work outlives the turn and stops without selecting the session', () => {
  const { slot, info, pane, tick } = fixture();
  pane.dataset.sessionId = 'other';
  tick();
  assert.equal(slot.busy,true);
  info.hasBackgroundWork = false;
  tick();
  assert.equal(slot.busy,false);
});

test('do not double up native activity or leak a ring across recycled rows', () => {
  const { slot, row, info, tick } = fixture();
  tick();
  slot.spinner = true;
  tick();
  assert.equal(slot.busy,false);
  slot.spinner = false;
  info.phase = 'running';
  tick();
  assert.equal(slot.busy,false);
  info.phase = 'completedSuccess';
  row.dataset.taskItemKey = 'project:sess_other';
  tick();
  assert.equal(slot.busy,false);
});

test('visible subagent and background counters work independently of React props', () => {
  const { slot, row, pane, tick } = fixture();
  delete row.__reactFiber$test;
  pane.dataset.runningSubagentIds = 'child';
  tick();
  assert.equal(slot.busy,true);
  pane.dataset.runningSubagentIds = '';
  pane.querySelector = () => ({dataset:{backgroundTotalCount:'1'}});
  tick();
  assert.equal(slot.busy,true);
  pane.querySelector = () => null;
  tick();
  assert.equal(slot.busy,false);
});
