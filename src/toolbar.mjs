import { syncActivity, activityCSS } from './activity.mjs';
import path from 'node:path';
import { cdpEvaluate, cdpPort, dataRoot, getPluginEntry, readBridge, sqlString, sqliteRead, VERSION } from './core.mjs';

export async function usage(id, db = path.join(dataRoot(), 'cli', 'db', 'db.sqlite')) {
  if (!id || id === 'draft') return null;
  const key = sqlString(id);
  // UNION deduplicates session IDs even if the hierarchy contains a cycle.
  const [row] = await sqliteRead(`
    WITH RECURSIVE tree(id) AS (
      SELECT id FROM session WHERE id=${key}
      UNION
      SELECT s.id FROM session s JOIN tree t ON s.parent_id=t.id
      WHERE s.task_type='subagent_child'
    ), calls AS (
      SELECT m.session_id, m.started_at, m.id, m.input_tokens, m.output_tokens,
        m.reasoning_tokens, m.cache_read_input_tokens, m.cache_creation_input_tokens,
        coalesce(m.provider_total_tokens,m.computed_total_tokens) AS total
      FROM tree JOIN model_usage m ON m.session_id=tree.id
      WHERE coalesce(m.provider_total_tokens,m.computed_total_tokens)>0
    )
    SELECT count(*) AS requests, sum(total) AS total,
      sum(case when session_id=${key} then total else 0 end) AS main,
      (select count(*) from tree where id!=${key}) AS children,
      sum(input_tokens) AS input, sum(output_tokens) AS output,
      sum(reasoning_tokens) AS reasoning, sum(cache_read_input_tokens) AS cached,
      sum(cache_creation_input_tokens) AS written,
      (select total from calls order by started_at desc,id desc limit 1) AS recent
    FROM calls HAVING (select count(*) from tree)>0`, db);
  if (!row) return null;
  return Object.fromEntries(Object.entries(row).map(([k,v]) => [k, Number(v || 0)]));
}

// Runs inside the renderer. No database paths, credentials or messages cross CDP.
function currentSession() {
  const panes = [...document.querySelectorAll('[data-session-pane-root][data-session-id]')]
    .filter(el => el.getClientRects().length && el.getAttribute('aria-hidden') !== 'true');
  return panes.find(el => el.contains(document.activeElement)) ||
    (panes.length === 1 ? panes[0] : null);
}

export function renderToolbar(state, getSession = currentSession, sync = syncActivity, css = activityCSS) {
  const pane = getSession();
  const id = pane?.dataset.sessionId || '';
  const root = document.documentElement;
  const key = Symbol.for('zcode-plus.toolbar');
  const old = root[key];
  const find = labels => [...document.querySelectorAll('button[aria-label]')].find(b =>
    labels.includes(b.getAttribute('aria-label')) && b.getClientRects().length && b.getBoundingClientRect().top < 60);
  const left = find(['前进','Forward','Go forward']);
  const right = find(['帮助','Help']);
  if (!left || !right || state.id !== id) {
    old?.remove();
    return;
  }
  if (!old || old.left !== left || old.right !== right || old.id !== id ||
      !old.a.isConnected || !old.b.isConnected) {
    old?.remove();
    function badge(label) {
      const host = document.createElement('span');
      host.dataset.zcodePlus = label;
      host.style.cssText = 'display:inline-flex;align-items:center;flex:none;-webkit-app-region:no-drag;pointer-events:auto';
      const shadow = host.attachShadow({mode:'open'});
      shadow.innerHTML = `<style>
        button {display:flex;align-items:center;gap:5px;color:inherit;font:500 12px system-ui;
          font-variant-numeric:tabular-nums;border:none;border-radius:7px;background:transparent;
          cursor:default;height:25px;padding:0 6px;opacity:.86;white-space:nowrap}
        button:hover,button:focus-visible {background:color-mix(in srgb,currentColor 10%,transparent);opacity:1}
        :host([data-zcode-plus="usage"]) button {
          height:23px;padding:0 10px;border-radius:999px;font-weight:600;opacity:1;
          background:color-mix(in srgb,#639bfa 12%,transparent);
          border:1px solid color-mix(in srgb,#639bfa 32%,transparent);
          transition:background .15s,border-color .15s}
        :host([data-zcode-plus="usage"]) button:is(:hover,:focus-visible) {
          background:color-mix(in srgb,#639bfa 22%,transparent);border-color:#639bfa99}
        i {width:7px;height:7px;border-radius:50%;background:var(--dot)}
        div {display:none;position:fixed;inset:auto;margin:0;box-sizing:border-box;
          width:min(264px,94vw);padding:14px 16px;border:1px solid #8885;border-radius:13px;
          background:Canvas;color:CanvasText;box-shadow:0 10px 35px #0003;
          font:13px/1.85 system-ui;font-variant-numeric:tabular-nums;pointer-events:none}
        div:popover-open {display:block}
        p {margin:0;display:flex;justify-content:space-between;gap:8px}
        p:first-child {font-weight:600;margin-bottom:7px;padding-bottom:6px;border-bottom:1px solid #8884}
        strong {font-weight:500}
      </style><button type="button"><i></i><span></span></button><div popover="manual"></div>`;
      const btn = shadow.querySelector('button'), tip = shadow.querySelector('div');
      function show() {
        const r = btn.getBoundingClientRect();
        tip.style.colorScheme = document.documentElement.classList.contains('dark') ||
          getComputedStyle(btn).color.match(/rgb\((\d+)/)?.[1] > 150 ? 'dark' : 'light';
        tip.style.top = r.bottom + 7 + 'px';
        tip.showPopover();
        tip.style.left = Math.max(6,Math.min(innerWidth-tip.offsetWidth-6,
          label === 'usage' ? r.right-tip.offsetWidth : r.left)) + 'px';
      }
      btn.onmouseenter = btn.onfocus = show;
      btn.onmouseleave = btn.onblur = () => tip.hidePopover();
      btn.onkeydown = e => { if (e.key === 'Escape') tip.hidePopover(); };
      host.update = (text, dot, rows) => {
        shadow.querySelector('span').textContent = text;
        shadow.querySelector('i').style.cssText = dot ? '--dot:'+dot : 'display:none';
        btn.setAttribute('aria-label', rows.map(r => r.join(' ')).join('，'));
        tip.replaceChildren(...rows.map(([name,value]) => {
          const p = document.createElement('p'), strong = document.createElement('strong');
          strong.textContent = value;
          p.append(name,strong);
          return p;
        }));
      };
      return host;
    }
    const style = document.createElement('style');
    style.textContent = css;
    document.head.append(style);
    const a = badge('status'), b = badge('usage');
    b.style.display = id && id !== 'draft' ? 'inline-flex' : 'none';
    b.style.marginRight = '6px';
    left.after(a);
    // Keep the navigation group intact when the sidebar is resized.
    const align = () => {
      const edge = pane?.getBoundingClientRect().left;
      const rect = a.getBoundingClientRect();
      const base = rect.right - (parseFloat(a.style.marginLeft) || 0);
      a.style.marginLeft = Math.max(0, (edge || 0) - base - 12) + 'px';
    };
    const resize = new ResizeObserver(align);
    if (pane) resize.observe(pane);
    resize.observe(document.documentElement);
    align();
    right.before(b);
    const observer = new MutationObserver(() => {
      if (pane && (!pane.isConnected || pane.dataset.sessionId !== id)) root[key]?.remove();
    });
    if (pane) observer.observe(pane,{attributes:true,attributeFilter:['data-session-id']});
    root[key] = { a,b,left,right,id,align,remove() {
      observer.disconnect();
      resize.disconnect();
      clearTimeout(this.timer);
      style.remove();
      for (const el of document.querySelectorAll('[data-zcode-plus-busy]')) el.removeAttribute('data-zcode-plus-busy');
      a.remove(); b.remove(); delete root[key];
    }};
  }
  const ui = root[key];
  ui.align();
  clearTimeout(ui.timer);
  ui.timer = setTimeout(() => ui.remove(), 12000);
  try { sync(); } catch { /* Sidebar changes should never disable the toolbar. */ }
  const signature = JSON.stringify(state);
  if (signature === ui.signature) return;
  ui.signature = signature;
  ui.a.update('ZCode+',state.bridge ? '#39c98a' : '#e8a542',[
    ['ZCode Plus','v'+state.version],['界面注入','已连接'],['插件 Bridge',state.bridge ? '正常':'等待连接']
  ]);
  const u = state.usage;
  const fmt = n => n.toLocaleString('en-US');
  const short = n => new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:2}).format(n);
  ui.b.update(u ? short(u.total) : '—',null,u ? [
    ['当前会话 Token',fmt(u.total)],['主会话',fmt(u.main)],['子 Agent · '+u.children+' 个',fmt(u.total-u.main)],
    ['输入',fmt(u.input)],['缓存读取',fmt(u.cached)],['缓存写入',fmt(u.written)],
    ['输出',fmt(u.output)],['推理',fmt(u.reasoning)],['有用量的请求',fmt(u.requests)],['最近一次请求（含子 Agent）',fmt(u.recent)]
  ] : [['Token', !id || id==='draft' ? '未选择会话':'暂无用量数据']]);
}

export function startToolbar() {
  let entry;
  let stopped = false, timer, lastId, lastRead = 0, stats, bridge = false;
  async function tick() {
    try {
      const base = '127.0.0.1:' + cdpPort();
      const res = await fetch('http://'+base+'/json/list',{signal:AbortSignal.timeout(1500)});
      for (const page of await res.json()) {
        const ws = page.webSocketDebuggerUrl;
        if (page.type !== 'page' || !ws?.startsWith('ws://'+base+'/') ||
            !/^file:.*\/app\.asar\/out\/renderer\/index\.html/i.test(page.url) || !/zcode/i.test(page.url)) continue;
        const call = state => cdpEvaluate(ws,'('+renderToolbar.toString()+')('+JSON.stringify(state)+','+currentSession.toString()+','+syncActivity.toString()+','+JSON.stringify(activityCSS)+')',2500);
        const id = await cdpEvaluate(ws, '(' + currentSession.toString() + ')()?.dataset.sessionId || ""', 2500);
        if (typeof id !== 'string' || id.length > 200) continue;
        if (lastId !== id || Date.now()-lastRead >= 4500) {
          lastId = id;
          lastRead = Date.now();
          stats = await usage(id).catch(() => null);
          entry ??= getPluginEntry();
          const info = readBridge(entry);
          bridge = false;
          if (info) try {
            const health = await fetch('http://127.0.0.1:'+info.port+'/health',{signal:AbortSignal.timeout(800)});
            bridge = health.ok && (await health.json()).pid === info.pid;
          } catch {}
        }
        if (!stopped) await call({id,version:VERSION,bridge,usage:stats});
      }
    } catch { /* Window closed or reloading. Retry independently of the launcher. */ }
    if (!stopped) timer = setTimeout(tick, 1000);
  }
  tick();
  return () => { stopped = true; clearTimeout(timer); };
}
