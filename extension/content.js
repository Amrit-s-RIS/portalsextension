/* Isolated-world content script: receives grid rows from page.js, loads the rules
   from chrome.storage.sync, runs the calculation (calc.js) and renders the panel
   in a Shadow DOM. Nothing is sent anywhere. */
(() => {
  'use strict';
  if (window.__ppGradeCalcPanel) return;
  window.__ppGradeCalcPanel = true;

  const TYPE = 'pp-grade-calc:v1';
  const C = globalThis.PPCalc;
  const D = globalThis.PPDefaults;
  const store = chrome.storage;

  let payload = null;
  let settings = D.defaultSettings();
  let selectedTerm = null;
  let ui = { collapsed: false };
  const open = new Set(); // expanded class rows, kept across re-renders
  let host = null, root = null;

  // ---------- storage ----------
  const loadSettings = () => new Promise(res => store.sync.get('settings', r => {
    const s = r && r.settings;
    const d = D.defaultSettings();
    settings = s ? { rules: Array.isArray(s.rules) ? s.rules : d.rules, missingAsZero: s.missingAsZero !== false,
      fields: s.fields && typeof s.fields === 'object' ? s.fields : {} } : d;
    res();
  }));
  const loadUi = () => new Promise(res => store.local.get('panel', r => {
    if (r && r.panel) ui = { ...ui, ...r.panel };
    res();
  }));
  const saveUi = () => store.local.set({ panel: ui });

  // ---------- tiny DOM helper (textContent only: page strings are never parsed as HTML) ----------
  const h = (tag, attrs, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
    return el;
  };
  const fmt = (x, d = 2) => (isFinite(x) ? String(Math.round(x * 10 ** d) / 10 ** d) : '—');
  const pct = x => (isFinite(x) ? `${fmt(x)}%` : '—');

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .panel { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; width: 460px; max-width: calc(100vw - 32px);
      font: 13px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #1d2430; background: #fff;
      border: 1px solid #c9d2df; border-radius: 10px; box-shadow: 0 8px 28px rgba(20,30,50,.22); overflow: hidden; }
    .panel.collapsed { width: auto; }
    header { display: flex; align-items: center; gap: 6px; padding: 7px 8px 7px 12px; background: #1f4e8c; color: #fff; }
    header .title { font-weight: 600; flex: 1; white-space: nowrap; }
    header .mini { font-weight: 600; font-variant-numeric: tabular-nums; }
    button, select { font: inherit; font-size: 12px; border-radius: 6px; border: 1px solid #b7c3d4; background: #fff; color: #1d2430;
      padding: 3px 8px; cursor: pointer; }
    header button { background: rgba(255,255,255,.14); color: #fff; border-color: rgba(255,255,255,.35); }
    header button:hover { background: rgba(255,255,255,.26); }
    header select { max-width: 130px; padding: 2px 4px; }
    .body { max-height: min(70vh, 640px); overflow: auto; padding: 8px 10px 10px; }
    .warn { background: #fff4e0; border: 1px solid #f0c27a; color: #6b4100; border-radius: 6px; padding: 6px 8px; margin: 0 0 6px; }
    .info { color: #4a5568; }
    table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
    th, td { text-align: left; padding: 3px 5px; border-bottom: 1px solid #e6ebf2; vertical-align: top; }
    th { font-size: 11px; font-weight: 600; color: #5a6578; text-transform: uppercase; letter-spacing: .02em; }
    td.n, th.n { text-align: right; }
    .cls { border: 1px solid #dfe5ee; border-radius: 8px; margin: 0 0 6px; }
    .cls > summary { list-style: none; display: grid; grid-template-columns: 1fr auto auto 34px; gap: 10px; align-items: baseline;
      padding: 6px 8px; cursor: pointer; }
    .cls > summary::-webkit-details-marker { display: none; }
    .cls > summary:hover { background: #f5f8fc; }
    .cls[open] > summary { border-bottom: 1px solid #e6ebf2; }
    .cname { font-weight: 600; overflow: hidden; text-overflow: ellipsis; }
    .cname small { display: block; font-weight: 400; color: #6b7587; font-size: 11px; }
    .exact { color: #4a5568; }
    .rounded { font-weight: 600; }
    .letter { font-weight: 700; text-align: center; border-radius: 5px; background: #e8eef7; padding: 0 4px; }
    .detail { padding: 6px 8px 8px; }
    .members { color: #6b7587; font-size: 11px; }
    .unmatched td { color: #8a5a00; }
    ul.notes { margin: 6px 0 0; padding-left: 18px; }
    ul.notes li.warn { background: none; border: 0; padding: 0; margin: 0; color: #8a5a00; }
    details.fields { margin-top: 8px; border-top: 1px dashed #d4dbe6; padding-top: 6px; }
    details.fields > summary { cursor: pointer; color: #1f4e8c; }
    details.fields td { font-size: 12px; word-break: break-word; }
    .role { font-weight: 600; color: #1f4e8c; }
    .foot { color: #6b7587; font-size: 11px; margin-top: 8px; }
    .empty { color: #6b7587; padding: 6px 0; }
  `;

  const ensureHost = () => {
    if (host && host.isConnected) return;
    host = document.createElement('pp-grade-calc');
    root = host.attachShadow({ mode: 'open' });
    (document.body || document.documentElement).appendChild(host);
  };

  // ---------- render ----------
  const render = () => {
    if (!payload || !payload.grids || !payload.grids.length) return; // pages without grids: nothing
    ensureHost();
    // selectedTerm stays null (follow the latest term) until you pick one in the dropdown
    const out = C.compute(payload, settings, selectedTerm);

    const btn = (label, title, fn) => h('button', { type: 'button', title, onclick: e => { e.stopPropagation(); fn(); } }, label);
    const header = h('header', {},
      h('span', { class: 'title' }, 'Grades'),
      ui.collapsed ? h('span', { class: 'mini' },
        out.classes.filter(c => c.letter).map(c => c.letter).join(' · ')) : null,
      !ui.collapsed && out.terms.length > 1 ? h('select', {
        title: 'Term / marking period to calculate',
        onchange: e => { selectedTerm = e.target.value; render(); },
      }, out.terms.map(t => h('option', { value: t, selected: t === out.term }, t + (t === out.defaultTerm ? ' (latest)' : ''))),
      h('option', { value: C.ALL_TERMS, selected: out.term === C.ALL_TERMS }, 'All terms')) : null,
      !ui.collapsed ? btn('Refresh', 'Re-read the grids', refresh) : null,
      !ui.collapsed ? btn('Rules', 'Edit class rules and field overrides', openOptions) : null,
      btn(ui.collapsed ? '▴' : '▾', ui.collapsed ? 'Expand' : 'Collapse', () => { ui.collapsed = !ui.collapsed; saveUi(); render(); }),
    );

    const panel = h('div', { class: 'panel' + (ui.collapsed ? ' collapsed' : '') }, header);
    if (!ui.collapsed) panel.append(renderBody(out));
    root.replaceChildren(h('style', {}, CSS), panel);
  };

  const renderBody = out => {
    const body = h('div', { class: 'body' });
    for (const w of out.warnings) body.append(h('div', { class: 'warn' }, w));
    for (const g of out.grids) for (const p of g.problems) body.append(h('div', { class: 'warn' }, `${g.id}: ${p}`));

    if (!out.classes.length) body.append(h('div', { class: 'empty' }, `Found ${out.grids.length} grid(s) with ${out.rowCount} row(s), but no assignments to calculate yet.`));

    for (const c of out.classes) {
      const d = h('details', { class: 'cls', open: open.has(c.label),
        ontoggle: e => { if (e.target.open) open.add(c.label); else open.delete(c.label); } },
        h('summary', {},
          h('span', { class: 'cname', title: c.label }, c.label,
            h('small', {}, c.rule ? `Rule: ${c.rule}` : 'No matching rule', c.mode === 'points' ? ' · no syllabus weights' : '')),
          h('span', { class: 'exact', title: 'Exact weighted %' }, pct(c.exact)),
          h('span', { class: 'rounded', title: 'Rounded (QLS: .5 rounds up)' }, isFinite(c.rounded) ? `${c.rounded}%` : '—'),
          h('span', { class: 'letter' }, c.letter || '—')),
        renderClass(c));
      body.append(d);
    }

    for (const g of out.grids) {
      body.append(h('details', { class: 'fields' },
        h('summary', {}, `Fields detected — ${g.id} (${g.rowCount} rows)`),
        g.classSource ? h('div', { class: 'info' }, `Class name comes from: ${g.classSource}`) : null,
        h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, 'Field'), h('th', {}, 'Column title'), h('th', {}, 'Sample'), h('th', {}, 'Role'))),
          h('tbody', {}, g.fields.map(f => h('tr', {},
            h('td', {}, f.field), h('td', {}, f.title), h('td', {}, f.sample.slice(0, 60)),
            h('td', { class: 'role' }, f.roles.join(', '))))))));
    }
    body.append(h('div', { class: 'foot' },
      `${out.rowCount} row(s) in ${out.grids.length} grid(s). Missing ${settings.missingAsZero ? 'counts as 0' : 'is left out'}. Calculated in your browser; nothing is sent anywhere.`));
    return body;
  };

  const renderClass = c => {
    const weighted = c.mode === 'weighted';
    const head = h('tr', {}, h('th', {}, weighted ? 'Weight rule ← categories' : 'Category'), h('th', { class: 'n' }, 'Graded'),
      h('th', { class: 'n' }, 'Earned / possible'), h('th', { class: 'n' }, '%'), weighted ? h('th', { class: 'n' }, 'Weight') : null);
    const rows = c.rows.map(r => h('tr', { class: r.unmatched ? 'unmatched' : null },
      h('td', {}, weighted ? (r.unmatched ? `${r.key} (no weight)` : r.key) : r.key,
        weighted && !r.unmatched ? h('div', { class: 'members' },
          r.members.length ? r.members.map(m => `${m.category}${m.how === 'keyword' ? '' : ` (${m.how})`}`).join(', ') : 'no categories') : null),
      h('td', { class: 'n' }, r.n),
      h('td', { class: 'n' }, r.n ? `${fmt(r.earned)} / ${fmt(r.possible)}` : '—'),
      h('td', { class: 'n' }, pct(r.pct)),
      weighted ? h('td', { class: 'n', title: isFinite(r.share) ? `${fmt(r.share, 1)}% of the grade after renormalizing` : '' },
        isFinite(r.weight) ? fmt(r.weight) : '—') : null));
    return h('div', { class: 'detail' },
      h('table', {}, h('thead', {}, head), h('tbody', {}, rows)),
      c.notes.length ? h('ul', { class: 'notes' }, c.notes.map(n => h('li', { class: n.level === 'warn' ? 'warn' : null }, n.text))) : null);
  };

  // ---------- actions ----------
  const refresh = () => window.postMessage({ type: TYPE, dir: 'to-page', cmd: 'refresh' }, '*');
  const openOptions = () => { try { chrome.runtime.sendMessage({ type: 'openOptions' }); } catch (e) { /* extension reloaded */ } };

  window.addEventListener('message', ev => {
    if (ev.source !== window || !ev.data || ev.data.type !== TYPE || ev.data.dir !== 'to-ext') return;
    if (!Array.isArray(ev.data.grids)) return;
    payload = { grids: ev.data.grids };
    render();
  });

  store.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.settings) loadSettings().then(render);
  });

  Promise.all([loadSettings(), loadUi()]).then(() => {
    render();
    refresh(); // ask page.js for data in case it posted before this script was listening
  });
})();
