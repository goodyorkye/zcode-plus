// Serialized into the desktop renderer. Read the committed row, never mutate React state.
export function syncActivity(doc = document) {
  const attr = 'data-zcode-plus-busy';
  const marked = new Set(doc.querySelectorAll('[' + attr + ']'));
  const panes = new Map();
  for (const pane of doc.querySelectorAll('[data-session-pane-root][data-session-id]')) {
    const d = pane.dataset;
    const count = pane.querySelector('[data-background-total-count]')?.dataset.backgroundTotalCount;
    if (Number(count) > 0 || d.runningSubagentIds || d.runningSubagentWorkIds) panes.set(d.sessionId, true);
  }

  function activity(row) {
    // ZCode 4.2.1 attaches the live session summary to task props. The DOM's
    // fiber pointer may reference the previous render after a status change.
    const node = row[Object.keys(row).find(k => k.startsWith('__reactFiber$'))];
    if (!node) return;
    let root = node;
    while (root.return) root = root.return;
    let f = root.stateNode?.current === root.alternate ? node.alternate : node;
    for (let i = 0; f && i < 36; f = f.return, i++) {
      const task = f.memoizedProps?.task;
      if (task?.taskId && row.dataset.taskItemKey.endsWith(':' + task.taskId) &&
          task.__zcodeSessionActivity) return task.__zcodeSessionActivity;
    }
  }

  for (const row of doc.querySelectorAll('[data-task-item-key]')) {
    const slot = row.firstElementChild;
    if (!slot?.classList.contains('relative') || slot.querySelector('.lucide-loader-circle,.animate-spin,[role="progressbar"]')) continue;
    const info = activity(row);
    if (info?.phase === 'running' || info?.phase === 'prewarming') continue;
    const id = row.dataset.taskItemKey.split(':').pop();
    if (!info?.hasBackgroundWork && !panes.has(id)) continue;
    if (!marked.delete(slot)) slot.setAttribute(attr,'');
  }
  for (const slot of marked) slot.removeAttribute(attr);
}

export const activityCSS = `
@keyframes zcp-orbit {to {transform:rotate(1turn)}}
[data-zcode-plus-busy]:not(:has(.lucide-loader-circle,.animate-spin,[role="progressbar"]))::after {
  content:"";position:absolute;inset:0;margin:auto;box-sizing:border-box;
  width:15px;height:15px;border:1.6px solid #669fff;border-right-color:transparent;
  border-radius:50%;pointer-events:none;animation:zcp-orbit 1.05s linear infinite;
}
@media (prefers-reduced-motion:reduce) {
  [data-zcode-plus-busy]::after {animation:none!important}
}`;
