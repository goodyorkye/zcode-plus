// Optional ZCode 4.2.1 draft overrides. No renderer access on the default path.
export const modes = ['build', 'guarded', 'yolo'];

export function selectionOptions({ model, reasoningLevel, mode }) {
  if ([model, reasoningLevel, mode].every(v => v === undefined)) return null;
  for (const [key, value] of Object.entries({ model, reasoningLevel, mode })) {
    if (value !== undefined && (typeof value !== 'string' || !value.trim() || value !== value.trim())) {
      throw new Error('Invalid ' + key);
    }
  }
  if (mode && !modes.includes(mode)) throw new Error('mode: ' + modes.join(', '));
  return { model, reasoningLevel, mode };
}

// These functions are serialized into the page. Only read the current component
// props. All changes go through the visible controls, including permission prompts.
export function propsOf(el, key) {
  const node = el[Object.keys(el).find(k => k.startsWith('__reactFiber$'))];
  if (!node) return;
  let root = node;
  while (root.return) root = root.return;
  let f = root.stateNode?.current === root ? node : node.alternate;
  for (; f; f = f.return) if (f.memoizedProps?.[key]) return f.memoizedProps;
}

export function draftState(prompt, props) {
  const panes = [...document.querySelectorAll('[data-session-pane-root][data-session-id="draft"]')]
    .filter(p => p.getClientRects().length);
  if (panes.length !== 1) return null;
  const pane = panes[0];
  const input = pane.querySelector('[data-testid="v4-composer-input"]');
  const normalize = s => s.replace(/\r\n/g, '\n').trim();
  if (!input?.getClientRects().length || normalize(input.value ?? input.innerText) !== normalize(prompt)) return null;
  const trigger = pane.querySelector('[data-testid="chat-model-select-trigger"]');
  const owner = trigger && props(trigger, 'draftConfig');
  const config = owner?.draftConfig;
  const selection = config?.modelSelection;
  if (!selection || !config.mode) return null;
  return { workspace: owner.workspacePath, provider: selection.providerId, model: selection.modelId,
    reasoningLevel: selection.options?.reasoningLevel, mode: config.mode, plan: !!config.planEnabled };
}

export function resolveModel(groups, model) {
  const candidates = [];
  for (const group of groups) {
    const provider = group.key.replace(/^registry-provider:/, '');
    for (const item of group.items) {
      const id = item.key.slice(group.key.length + 1);
      if ([id, item.name, provider + '/' + id, group.label + '/' + id].includes(model)) {
        candidates.push({ provider, group: group.key, model: id });
      }
    }
  }
  if (candidates.length !== 1) throw new Error(candidates.length ?
    '模型名称不唯一，请指定 providerId/modelId' : '找不到模型: ' + model);
  return candidates[0];
}

export function checkSelection(actual, expected) {
  return !!actual && ['workspace','provider','model','reasoningLevel','mode','plan']
    .every(k => expected[k] === actual[k]);
}

// Each evaluation performs at most one UI action. Poll from Node because
// Chromium throttles timers on background windows.
export function step(action, arg, props) {
  const by = key => document.querySelector('[data-testid="' + CSS.escape(key) + '"]');
  const trigger = by('chat-model-select-trigger');
  const panel = by('composer-model-panel');
  const click = el => {
    if (!el?.getClientRects().length || el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
    el.click();
    return true;
  };
  switch (action) {
    case 'open': return !!panel || click(trigger);
    case 'groups': {
      const item = document.querySelector('[data-testid^="chat-model-select-item-"]');
      const groups = item && props(item, 'groups')?.groups;
      return groups?.map(g => ({ key:g.key, label:g.label, items:g.items.map(i => ({key:i.key,name:i.name})) }));
    }
    case 'providers': return click(by('composer-provider-trigger'));
    case 'provider': return click(by('chat-model-select-group-' + arg));
    case 'dismissProviders':
      return !by('chat-model-select-group-' + arg)?.getClientRects().length || click(by('composer-provider-trigger'));
    case 'model': {
      const el = by('chat-model-select-item-custom:' + arg.provider + ':' + arg.model) ||
        by('chat-model-select-item-' + arg.group + ':' + arg.model);
      if (el?.dataset.modelOptionLocked === 'true') throw new Error('模型不可用');
      return click(el);
    }
    case 'level': {
      const slider = by('composer-thought-slider');
      if (!slider || slider.getAttribute('aria-disabled') === 'true') return false;
      const levels = JSON.parse(slider.dataset.levels);
      const index = levels.indexOf(arg);
      if (index < 0) throw new Error('不支持该思考强度，可用值: ' + levels.join(', '));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(slider, String(index));
      for (const name of ['input','change']) slider.dispatchEvent(new Event(name,{bubbles:true}));
      return true;
    }
    case 'close': return !panel || click(trigger);
    case 'modes': {
      const el = by('chat-mode-select-trigger');
      if (!el || el.disabled) return false;
      if (el.getAttribute('aria-expanded') !== 'true') {
        el.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,pointerType:'mouse'}));
      }
      return true;
    }
    case 'mode': return click(by('chat-mode-select-item-' + arg));
  }
}

export async function configureDraft(evaluate, prompt, workspace, options) {
  const read = '(' + draftState + ')(' + JSON.stringify(prompt) + ',' + propsOf + ')';
  const wait = async (fn, message, timeout = 4000) => {
    const end = Date.now() + timeout;
    do {
      const result = await fn();
      if (result) return result;
      await new Promise(resolve => setTimeout(resolve, 150));
    } while (Date.now() < end);
    throw new Error(message);
  };
  const initial = await wait(() => evaluate(read), '无法确认新草稿', 15000);
  if (initial.workspace !== workspace) throw new Error('草稿工作目录与目标不一致');
  const act = (action, arg) => wait(() => evaluate(`(()=>{
    const current=${read};
    if (!current || current.workspace !== ${JSON.stringify(workspace)}) throw new Error("草稿已变化");
    return (${step})(${JSON.stringify(action)},${JSON.stringify(arg)},${propsOf});
  })()`), '无法操作草稿控件: ' + action);
  const until = (predicate, message) => wait(async () => {
    const current = await evaluate(read);
    return current && predicate(current) && current;
  }, message);
  const expected = {...initial};
  if (options.model || options.reasoningLevel) {
    await act('open');
    try {
      if (options.model) {
        const target = resolveModel(await act('groups'), options.model);
        if (target.provider !== initial.provider) {
          await act('providers');
          await act('provider',target.group);
          await until(s => s.provider === target.provider,'供应商切换失败');
          await act('dismissProviders',target.group);
        }
        if ((await evaluate(read))?.model !== target.model) await act('model',target);
        const selected = await until(s => s.provider === target.provider && s.model === target.model,'模型切换失败');
        Object.assign(expected,{provider:target.provider,model:target.model,reasoningLevel:selected.reasoningLevel});
      }
      if (options.reasoningLevel && options.reasoningLevel !== expected.reasoningLevel) {
        await act('open');
        await act('level',options.reasoningLevel);
        expected.reasoningLevel = options.reasoningLevel;
        await until(s => s.reasoningLevel === expected.reasoningLevel,'思考强度切换失败');
      }
    } finally { await act('close'); }
  }
  if (options.mode && options.mode !== initial.mode) {
    expected.mode = options.mode;
    await act('modes');
    await act('mode',options.mode);
  }
  return until(s => checkSelection(s,expected), '草稿配置不匹配或需在 ZCode 中确认，未发送');
}
