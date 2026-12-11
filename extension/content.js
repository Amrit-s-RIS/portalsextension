/* Isolated-world content script: receives grid rows from page.js, loads the rules
   from chrome.storage.sync, runs the calculation (calc.js) and renders the panel
   in a Shadow DOM. Nothing is sent anywhere.
   The panel is an "island": a black pill at the top of the page that morphs into a card. */
(() => {
  'use strict';
  if (window.__ppGradeCalcPanel) return;
  window.__ppGradeCalcPanel = true;

  const TYPE = 'pp-grade-calc:v1';
  const C = globalThis.PPCalc;
  const D = globalThis.PPDefaults;
  const store = chrome.storage;
  const VERSION = (() => { try { return chrome.runtime.getManifest().version; } catch (e) { return '?'; } })();
  const reducedMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  let payload = null;
  let settings = D.defaultSettings();
  let selectedTerm = null; // null = follow the latest term until you pick one
  let ui = { collapsed: false };
  let out = null;
  const open = new Set(); // expanded class rows, kept across re-renders
  let host = null, root = null, island = null;

  // ---------- storage ----------
  const loadSettings = () => new Promise(res => store.sync.get('settings', r => {
    settings = D.readStoredSettings(r && r.settings);
    res();
  }));
  const loadUi = () => new Promise(res => store.local.get('panel', r => {
    if (r && r.panel) ui = { ...ui, ...r.panel };
    res();
  }));
  const saveUi = () => store.local.set({ panel: ui });

  // ---------- fonts (embedded by fonts.js; registered once, only on pages that get a panel) ----------
  let fontsDone = false;
  const loadFonts = () => {
    if (fontsDone || !globalThis.PPFonts || typeof FontFace !== 'function') return;
    fontsDone = true;
    for (const f of globalThis.PPFonts) {
      try {
        const bytes = Uint8Array.from(atob(f.data), c => c.charCodeAt(0));
        const face = new FontFace(f.family, bytes.buffer, { weight: f.weight, display: 'swap' });
        document.fonts.add(face);
        face.load().catch(() => {});
      } catch (e) { /* fall back to the system stack */ }
    }
  };

  // ---------- tiny DOM helpers (textContent only: page strings are never parsed as HTML) ----------
  const h = (tag, attrs, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
    return el;
  };
  const SVG = 'http://www.w3.org/2000/svg';
  const s = (tag, attrs, ...kids) => {
    const el = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
    el.append(...kids);
    return el;
  };
  const icon = (d, cls = 'icon') => s('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true', class: cls }, s('path', { d }));
  const ICON = {
    bars: 'M4 12.5V9.5M8 12.5V6M12 12.5V3.5',
    refresh: 'M13 8a5 5 0 1 1-1.6-3.7M13 2.5v3h-3',
    sliders: 'M2.5 5h6.5M12 5h1.5M2.5 11h1.5M7 11h6.5M10.5 3.2v3.6M5.5 9.2v3.6',
    up: 'M4 10l4-4 4 4',
    right: 'M6 4l4 4-4 4',
  };
  const fmt = (x, d = 2) => (isFinite(x) ? String(Math.round(x * 10 ** d) / 10 ** d) : '—');
  const pct = x => (isFinite(x) ? `${fmt(x)}%` : '—');
  const prettyLetter = l => (l ? l.replace('-', '−') : '—');
  const band = l => (!l ? 'none' : { A: 'a', B: 'b', C: 'c', D: 'd', F: 'f' }[l[0]] || 'none');
  const bandForPct = p => (!isFinite(p) ? 'none' : band(C.letterFor(C.roundQLS(p))));
  const keyLabel = k => (k.trim() === '*' ? 'Everything else' : k.split('|').map(x => x.trim()).join(' / '));
  const subtitle = c => [
    !c.rule ? 'No matching rule' : c.rule.trim().toLowerCase() !== c.label.trim().toLowerCase() ? `${c.rule} rule` : null,
    c.mode === 'points' ? 'Total points' : 'Syllabus weights',
  ].filter(Boolean).join(' · ');

  // Activity-style ring: progress = rounded %, letter in the middle
  const ring = c => {
    const r = 17, circ = 2 * Math.PI * r;
    const p = isFinite(c.rounded) ? Math.max(0, Math.min(100, c.rounded)) / 100 : 0;
    return h('span', { class: `ring band-${band(c.letter)}`, 'aria-hidden': 'true' },
      s('svg', { viewBox: '0 0 40 40' },
        s('circle', { cx: 20, cy: 20, r, class: 'track' }),
        s('circle', { cx: 20, cy: 20, r, class: 'fill', 'stroke-dasharray': `${p * circ} ${circ}`, transform: 'rotate(-90 20 20)' })),
      h('span', { class: 'ring-letter' }, prettyLetter(c.letter)));
  };

  const CSS = `
    :host { all: initial; }
    .stage { position: fixed; top: 10px; left: 0; right: 0; z-index: 2147483647; display: flex; justify-content: center; pointer-events: none;
      --bg: #000; --raised: #1c1c1e; --raised-2: #2c2c2e; --sep: rgba(84, 84, 88, .55);
      --label: #fff; --label-2: rgba(235, 235, 245, .62); --label-3: rgba(235, 235, 245, .34);
      --a: #30d158; --b: #64d2ff; --c: #ffd60a; --d: #ff9f0a; --f: #ff453a; --none: rgba(235, 235, 245, .3); --warn: #ff9f0a;
      --spring: cubic-bezier(.32, 1.25, .42, 1);
      --display: "PPGC Display", "Bricolage Grotesque", Georgia, serif;
      --text: "PPGC Text", "Inter Tight", "Segoe UI", sans-serif;
      --mono: "PPGC Mono", "IBM Plex Mono", Consolas, monospace; }
    .stage *, .stage *::before, .stage *::after { box-sizing: border-box; }
    .band-a { --tone: var(--a); } .band-b { --tone: var(--b); } .band-c { --tone: var(--c); }
    .band-d { --tone: var(--d); } .band-f { --tone: var(--f); } .band-none { --tone: var(--none); }

    .island { pointer-events: auto; position: relative; overflow: hidden; background: var(--bg); color: var(--label);
      font: 400 13px/1.45 var(--text); letter-spacing: -.005em; -webkit-font-smoothing: antialiased;
      border-radius: 22px; box-shadow: 0 0 0 1px rgba(255, 255, 255, .07), 0 12px 32px -8px rgba(0, 0, 0, .55), 0 2px 6px rgba(0, 0, 0, .3);
      transition: border-radius .5s var(--spring), transform .25s var(--spring); }
    .island.morphing { transition: width .55s var(--spring), height .55s var(--spring), border-radius .55s var(--spring); }
    .island.expanded { width: 468px; max-width: calc(100vw - 16px); max-height: min(84vh, 760px); border-radius: 32px; display: flex; flex-direction: column; }
    button { font: inherit; color: inherit; background: none; border: 0; margin: 0; padding: 0; cursor: pointer; }
    :focus { outline: none; }
    :focus-visible { outline: 2px solid var(--b); outline-offset: 2px; border-radius: 12px; }
    .icon { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; flex: none; }

    /* ---- compact pill ---- */
    .pill { display: flex; align-items: center; gap: 10px; height: 38px; padding: 0 14px 0 12px; white-space: nowrap; }
    .island.compact:hover { transform: scale(1.035); }
    .island.compact:active { transform: scale(.98); }
    .pill .glyph { color: var(--label); }
    .pill .letters { display: flex; gap: 9px; font: 700 13.5px/1 var(--display); letter-spacing: -.01em; }
    .pill .lt { color: var(--tone); }
    .pill .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--warn); margin-left: 2px; }
    .pill .wait { color: var(--label-2); font-size: 12px; }

    /* ---- expanded card ---- */
    .view { display: flex; flex-direction: column; min-height: 0; flex: 1; }
    .view.enter { animation: viewIn .42s cubic-bezier(.2, .8, .2, 1) .06s both; }
    @keyframes viewIn { from { opacity: 0; filter: blur(8px); transform: scale(.97); } to { opacity: 1; filter: none; transform: none; } }

    .top { display: flex; align-items: center; gap: 8px; padding: 16px 16px 10px 22px; flex: none; }
    .title { margin-right: auto; min-width: 0; }
    .title b { display: block; font: 650 20px/1.1 var(--display); letter-spacing: -.02em; }
    .title span { display: block; font-size: 12px; color: var(--label-2); margin-top: 2px; }
    .round { width: 34px; height: 34px; border-radius: 50%; background: var(--raised); color: var(--label); display: grid; place-items: center;
      transition: background .15s ease, transform .2s var(--spring); }
    .round:hover { background: var(--raised-2); }
    .round:active { transform: scale(.9); }
    .round.spin .icon { animation: spin .6s cubic-bezier(.3, .7, .3, 1); }
    @keyframes spin { to { transform: rotate(360deg); } }

    .seg { display: flex; padding: 2px; border-radius: 10px; background: var(--raised); flex: none; }
    .seg button { padding: 6px 10px; border-radius: 8px; font-size: 12px; font-weight: 600; color: var(--label-2); transition: background .2s ease, color .2s ease; }
    .seg button[aria-pressed="true"] { background: #636366; color: var(--label); }
    select.term { appearance: none; height: 34px; padding: 0 26px 0 12px; border-radius: 17px; border: 0; background: var(--raised); color: var(--label);
      font: 600 12px/1 var(--text); cursor: pointer;
      background-image: linear-gradient(45deg, transparent 50%, var(--label-2) 50%), linear-gradient(135deg, var(--label-2) 50%, transparent 50%);
      background-position: right 14px top 50%, right 10px top 50%; background-size: 4px 4px; background-repeat: no-repeat; }
    select.term option { background: var(--raised); color: var(--label); }

    .scroll { overflow: auto; overscroll-behavior: contain; padding: 4px 12px 14px; min-height: 0; flex: 1; scrollbar-width: thin; scrollbar-color: #3a3a3c transparent; }
    .alert { display: flex; gap: 10px; align-items: flex-start; margin: 0 4px 10px; padding: 10px 12px; border-radius: 14px;
      background: rgba(255, 159, 10, .12); color: #ffc46b; font-size: 12px; }
    .alert::before { content: ""; flex: none; width: 6px; height: 6px; margin-top: .5em; border-radius: 50%; background: var(--warn); }

    .group { background: var(--raised); border-radius: 20px; overflow: hidden; }
    .cls + .cls { border-top: 1px solid var(--sep); }
    .row { width: 100%; display: grid; grid-template-columns: 40px minmax(0, 1fr) auto 14px; align-items: center; gap: 12px;
      padding: 11px 14px 11px 12px; text-align: left; transition: background .15s ease; }
    .row:hover { background: rgba(255, 255, 255, .04); }
    .row > .icon { width: 13px; height: 13px; color: var(--label-3); transition: transform .35s var(--spring); }
    .row[aria-expanded="true"] > .icon { transform: rotate(90deg); }
    .ring { position: relative; width: 40px; height: 40px; display: grid; place-items: center; }
    .ring svg { position: absolute; inset: 0; width: 40px; height: 40px; }
    .ring circle { fill: none; stroke-width: 4; }
    .ring .track { stroke: rgba(255, 255, 255, .09); }
    .ring .fill { stroke: var(--tone); stroke-linecap: round; transition: stroke-dasharray .8s cubic-bezier(.2, .8, .2, 1); }
    .ring-letter { position: relative; font: 700 13px/1 var(--display); color: var(--tone); letter-spacing: -.02em; }
    .name { min-width: 0; }
    .name b { display: block; font-weight: 600; font-size: 14.5px; line-height: 1.25; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .name span { display: block; font-size: 12px; color: var(--label-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .score { text-align: right; font-variant-numeric: tabular-nums; }
    .score b { display: block; font: 650 20px/1.05 var(--display); letter-spacing: -.02em; }
    .score span { display: block; font-size: 11.5px; color: var(--label-2); }

    .detail { padding: 2px 16px 16px 64px; }
    .detail.enter { animation: viewIn .38s cubic-bezier(.2, .8, .2, 1) both; }
    .cat { padding: 9px 0; }
    .cat + .cat { border-top: 1px solid var(--sep); }
    .cat-head { display: flex; align-items: baseline; gap: 10px; }
    .cat-head b { font-weight: 600; font-size: 13px; margin-right: auto; }
    .cat-head .p { font-variant-numeric: tabular-nums; font-weight: 600; }
    .bar { height: 5px; border-radius: 3px; background: rgba(255, 255, 255, .08); margin: 6px 0 5px; overflow: hidden; }
    .bar i { display: block; height: 100%; border-radius: 3px; background: var(--tone); transform-origin: left; animation: grow .7s cubic-bezier(.2, .8, .2, 1) both; }
    @keyframes grow { from { transform: scaleX(0); } }
    .meta { display: flex; gap: 10px; font-size: 11.5px; color: var(--label-2); font-variant-numeric: tabular-nums; }
    .meta .who { margin-right: auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
    .cat.off .cat-head b, .cat.off .p { color: var(--warn); }
    .notes { list-style: none; margin: 10px 0 0; padding: 0; font-size: 12px; color: var(--label-2); }
    .notes li { position: relative; padding-left: 14px; margin: 0 0 4px; }
    .notes li::before { content: ""; position: absolute; left: 2px; top: .6em; width: 4px; height: 4px; border-radius: 50%; background: var(--label-3); }
    .notes li.warn { color: #ffc46b; }
    .notes li.warn::before { background: var(--warn); }

    .fields { margin-top: 10px; background: var(--raised); border-radius: 16px; overflow: hidden; }
    .fields > summary { list-style: none; cursor: pointer; display: flex; align-items: center; gap: 8px; padding: 11px 14px; font-size: 12.5px; color: var(--label-2); }
    .fields > summary::-webkit-details-marker { display: none; }
    .fields > summary .icon { width: 12px; height: 12px; transition: transform .3s var(--spring); }
    .fields[open] > summary .icon { transform: rotate(90deg); }
    .fields > summary b { color: var(--label); font-weight: 600; }
    .fields .inner { padding: 0 14px 12px; }
    .src { font-size: 12px; color: var(--label-2); margin: 0 0 6px; }
    table { border-collapse: collapse; width: 100%; }
    th { font-size: 10.5px; font-weight: 600; text-transform: uppercase; letter-spacing: .05em; color: var(--label-3); text-align: left; padding: 4px 8px 6px 0; }
    td { font-size: 11.5px; padding: 6px 8px 6px 0; border-top: 1px solid var(--sep); vertical-align: top; color: var(--label-2); overflow-wrap: anywhere; }
    td.f { font-family: var(--mono); color: var(--label); white-space: nowrap; overflow-wrap: normal; }
    td.role { white-space: nowrap; overflow-wrap: normal; color: var(--b); font-weight: 600; }
    td.role i { font-style: normal; color: var(--warn); font-weight: 500; }
    .foot { margin: 12px 6px 0; font-size: 11px; color: var(--label-3); }
    .foot .unused { display: block; margin-top: 3px; }
    .foot .method { display: flex; align-items: center; gap: 2px; margin-top: 10px; padding: 2px; border-radius: 10px; background: var(--raised); width: max-content; }
    .foot .method > span { padding: 0 8px 0 10px; color: var(--label-2); font-size: 11.5px; }
    .foot .method button { padding: 5px 10px; border-radius: 8px; font-size: 11.5px; font-weight: 600; color: var(--label-2); }
    .foot .method button[aria-pressed="true"] { background: #636366; color: var(--label); }
    .foot .copy { display: inline-block; margin-top: 8px; padding: 6px 12px; border-radius: 14px; background: var(--raised); color: var(--b);
      font-size: 12px; font-weight: 600; transition: background .15s ease; }
    .foot .copy:hover { background: var(--raised-2); }
    .empty { padding: 18px 12px; color: var(--label-2); text-align: center; }

    @media (max-width: 560px) {
      .stage { top: 6px; }
      .top { flex-wrap: wrap; row-gap: 10px; padding-left: 18px; }
      .title { flex: 1 0 100%; }
      .seg, select.term { margin-right: auto; }
      .island.expanded { max-height: 86vh; }
      .round { width: 44px; height: 44px; }
      .seg button { padding: 10px 12px; }
      select.term { height: 44px; }
      .detail { padding-left: 16px; }
    }
    @media (prefers-reduced-motion: reduce) {
      .island, .island.morphing, .row > .icon, .ring .fill, .fields > summary .icon { transition: none !important; }
      .view.enter, .detail.enter, .bar i, .round.spin .icon { animation: none !important; }
    }
  `;

  // ---------- morph: animate the island between its old and new size (FLIP on width/height) ----------
  let morphTimer = 0;
  const morph = mutate => {
    if (!island || reducedMotion()) { mutate(); return; }
    const from = island.getBoundingClientRect();
    clearTimeout(morphTimer);
    island.classList.remove('morphing');
    island.style.width = ''; island.style.height = '';
    mutate();
    const to = island.getBoundingClientRect();
    if (Math.abs(to.width - from.width) < 1 && Math.abs(to.height - from.height) < 1) return;
    island.style.width = `${from.width}px`; island.style.height = `${from.height}px`;
    void island.offsetWidth; // commit the starting size
    island.classList.add('morphing');
    island.style.width = `${to.width}px`; island.style.height = `${to.height}px`;
    morphTimer = setTimeout(() => { island.classList.remove('morphing'); island.style.width = ''; island.style.height = ''; }, 620);
  };

  const ensureHost = () => {
    if (host && host.isConnected) return;
    loadFonts();
    host = document.createElement('pp-grade-calc');
    root = host.attachShadow({ mode: 'open' });
    island = h('div', { class: 'island' });
    root.append(h('style', {}, CSS), h('div', { class: 'stage' }, island));
    (document.body || document.documentElement).appendChild(host);
  };

  const setExpanded = (expand, animate = true) => {
    if (ui.collapsed === !expand) return;
    ui.collapsed = !expand;
    saveUi();
    if (animate) morph(() => paint(true)); else paint(true);
  };

  // ---------- render ----------
  const render = () => {
    if (!payload || !payload.grids || !payload.grids.length) return; // pages without grids: nothing
    ensureHost();
    out = C.compute(payload, settings, selectedTerm);
    paint(false);
  };

  // Rebuild the island's content. enter = play the content fade-in (after a morph).
  const paint = enter => {
    if (!out) return;
    const prevScroll = island.querySelector('.scroll') ? island.querySelector('.scroll').scrollTop : 0;
    island.className = `island ${ui.collapsed ? 'compact' : 'expanded'}`;
    if (ui.collapsed) {
      island.setAttribute('role', 'button');
      island.setAttribute('tabindex', '0');
      island.setAttribute('aria-expanded', 'false');
      island.setAttribute('aria-label', `Show grades. ${out.classes.map(c => `${c.label}: ${c.letter || 'none'}`).join('; ')}`);
      island.title = out.classes.map(c => `${prettyLetter(c.letter)}  ${C.courseName(c.label)}`).join('\n');
      island.replaceChildren(renderPill());
    } else {
      for (const a of ['role', 'tabindex', 'aria-expanded', 'aria-label', 'title']) island.removeAttribute(a);
      island.replaceChildren(renderCard(enter));
      const sc = island.querySelector('.scroll');
      if (sc && !enter) sc.scrollTop = prevScroll;
    }
  };

  const ORDER_LOST = 'Your rules were saved by an older version, which lost the order of the weights ("first match wins" may pick the wrong one). Open Rules and click Save once to fix it.';
  const alertList = () => [...(settings.orderLost ? [ORDER_LOST] : []), ...out.warnings,
    ...out.grids.flatMap(g => g.problems.map(p => `${g.id}: ${p}`))];

  const renderPill = () => {
    const alerts = alertList().length +
      out.classes.reduce((t, c) => t + c.notes.filter(n => n.level === 'warn' && !/^Assumption/.test(n.text)).length, 0);
    const graded = out.classes.filter(c => c.letter);
    return h('div', { class: 'pill' },
      icon(ICON.bars, 'icon glyph'),
      graded.length
        ? h('span', { class: 'letters' }, graded.map(c => h('span', { class: `lt band-${band(c.letter)}` }, prettyLetter(c.letter))))
        : h('span', { class: 'wait' }, 'No grades yet'),
      alerts ? h('span', { class: 'dot', title: `${alerts} thing(s) to check` }) : null);
  };

  const renderCard = enter => {
    const termCtl = out.terms.length > 1 ? (out.terms.length <= 3
      ? h('div', { class: 'seg', role: 'group', 'aria-label': 'Term' },
        [...out.terms, C.ALL_TERMS].map(t => h('button', { type: 'button', 'aria-pressed': String(t === out.term),
          title: t === out.defaultTerm ? 'Latest term' : t === C.ALL_TERMS ? 'All terms' : null,
          onclick: () => { selectedTerm = t; render(); } }, t === C.ALL_TERMS ? 'All' : t)))
      : h('select', { class: 'term', 'aria-label': 'Term', onchange: e => { selectedTerm = e.target.value; render(); } },
        out.terms.map(t => h('option', { value: t, selected: t === out.term }, t + (t === out.defaultTerm ? ' · latest' : ''))),
        h('option', { value: C.ALL_TERMS, selected: out.term === C.ALL_TERMS }, 'All terms'))) : null;

    const termName = out.term === C.ALL_TERMS ? 'All terms' : out.term;
    const top = h('div', { class: 'top' },
      h('div', { class: 'title' },
        h('b', {}, 'Grades'),
        h('span', {}, [termName, `${out.classes.length} class${out.classes.length === 1 ? '' : 'es'}`].filter(Boolean).join(' · '))),
      termCtl,
      h('button', { type: 'button', class: 'round', title: 'Re-read the grids', 'aria-label': 'Refresh',
        onclick: e => { const b = e.currentTarget; b.classList.remove('spin'); void b.offsetWidth; b.classList.add('spin'); refresh(); } }, icon(ICON.refresh)),
      h('button', { type: 'button', class: 'round', title: 'Class rules and field names', 'aria-label': 'Rules', onclick: openOptions }, icon(ICON.sliders)),
      h('button', { type: 'button', class: 'round', title: 'Collapse (Esc)', 'aria-label': 'Collapse', onclick: () => setExpanded(false) }, icon(ICON.up)));

    const scroll = h('div', { class: 'scroll' });
    const alerts = alertList();
    for (const a of alerts) scroll.append(h('div', { class: 'alert' }, a));

    if (!out.classes.length) {
      scroll.append(h('p', { class: 'empty' }, `Found ${out.grids.length} grid(s) with ${out.rowCount} row(s), but nothing graded yet.`));
    } else {
      scroll.append(h('div', { class: 'group' }, out.classes.map(renderClassRow)));
    }

    for (const g of out.grids) {
      scroll.append(h('details', { class: 'fields' },
        h('summary', {}, icon(ICON.right), h('b', {}, 'Fields detected'), `${g.id.replace(/^grdAllAssScores_/, 'grid ')} · ${g.rowCount} rows`),
        h('div', { class: 'inner' },
          g.classSource ? h('p', { class: 'src' }, `Class name from ${g.classSource}`) : null,
          h('table', {},
            h('thead', {}, h('tr', {}, h('th', {}, 'Field'), h('th', {}, 'Column'), h('th', {}, 'Sample'), h('th', {}, 'Role'))),
            h('tbody', {}, g.fields.map(f => h('tr', {},
              h('td', { class: 'f' }, f.field), h('td', {}, f.title), h('td', {}, f.sample.slice(0, 48)),
              h('td', { class: 'role' }, f.roles.map((r, i) => [i ? ', ' : '', r.endsWith('(override)')
                ? [r.replace(' (override)', ''), ' ', h('i', {}, 'override')] : r])))))))));
    }
    scroll.append(h('p', { class: 'foot' },
      h('span', { class: 'meta-line' },
        `v${VERSION} · ${settings.source === 'saved' ? 'your edited rules' : 'built-in rules'} · ${out.rowCount} rows · missing work ${settings.missingAsZero ? 'counts as 0' : 'left out'}`),
      h('span', { class: 'method', role: 'group', 'aria-label': 'Category % method' },
        h('span', {}, 'Category %'),
        [['points', 'Total points'], ['percent', 'Average of %']].map(([m, label]) => h('button', { type: 'button',
          'aria-pressed': String(settings.method === m), onclick: () => setMethod(m) }, label))),
      h('button', { type: 'button', class: 'copy', title: 'Copy what the panel calculated, to send to whoever maintains the extension',
        onclick: e => copyReport(e.currentTarget) }, 'Copy report'),
      out.unusedRules && out.unusedRules.length ? h('span', { class: 'unused' }, `Rules not used here: ${out.unusedRules.join(', ')}`) : null));

    return h('div', { class: `view${enter ? ' enter' : ''}` }, top, scroll);
  };

  const renderClassRow = c => {
    const isOpen = open.has(c.label);
    const wrap = h('div', { class: 'cls' });
    const row = h('button', { type: 'button', class: 'row', 'aria-expanded': String(isOpen),
      onclick: () => morph(() => {
        const nowOpen = !open.has(c.label);
        if (nowOpen) open.add(c.label); else open.delete(c.label);
        row.setAttribute('aria-expanded', String(nowOpen));
        const old = wrap.querySelector('.detail');
        if (old) old.remove();
        if (nowOpen) wrap.append(renderDetail(c, true));
      }) },
      ring(c),
      h('span', { class: 'name', title: c.label }, h('b', {}, C.courseName(c.label)), h('span', {}, subtitle(c))),
      h('span', { class: 'score' },
        h('b', { title: 'Rounded the QLS way (.5 rounds up)' }, isFinite(c.rounded) ? `${c.rounded}%` : '—'),
        h('span', { title: 'Exact' }, pct(c.exact))),
      icon(ICON.right));
    wrap.append(row);
    if (isOpen) wrap.append(renderDetail(c, false));
    return wrap;
  };

  const renderDetail = (c, enter) => {
    const weighted = c.mode === 'weighted';
    const cats = c.rows.map(r => {
      const members = r.members.length
        ? r.members.map(m => `${m.category}${m.how === 'keyword' || m.how === 'points' || m.how === 'none' ? '' : ` (${m.how})`}`).join(', ')
        : 'No categories yet';
      const name = r.unmatched ? `${r.key} · no weight` : weighted ? keyLabel(r.key) : r.key;
      return h('div', { class: `cat band-${bandForPct(r.pct)}${r.unmatched ? ' off' : ''}` },
        h('div', { class: 'cat-head' },
          h('b', { title: weighted && !r.unmatched ? `Rule key: ${r.key}` : null }, name),
          h('span', { class: 'p' }, pct(r.pct))),
        h('div', { class: 'bar' }, isFinite(r.pct) ? h('i', { style: `width:${Math.max(0, Math.min(100, r.pct))}%` }) : null),
        h('div', { class: 'meta' },
          h('span', { class: 'who', title: members }, weighted && !r.unmatched ? members : `${r.n} graded`),
          r.n ? h('span', {}, `${fmt(r.earned)}/${fmt(r.possible)}`) : null,
          weighted && isFinite(r.weight) ? h('span', { title: isFinite(r.share) ? `${fmt(r.share, 1)}% of the grade after renormalizing` : 'Not counted yet' },
            `wt ${fmt(r.weight)}`) : null));
    });
    return h('div', { class: `detail${enter ? ' enter' : ''}` }, cats,
      c.notes.length ? h('ul', { class: 'notes' }, c.notes.map(n => h('li', { class: n.level === 'warn' ? 'warn' : null }, n.text))) : null);
  };

  // ---------- debug report (plain text: what the panel calculated, no raw rows) ----------
  const report = () => {
    const L = [];
    const src = { saved: 'your edited rules', upgraded: 'built-in rules (older saved copy replaced)', defaults: 'built-in rules' }[settings.source] || settings.source;
    L.push(`PlusPortals Grade Calculator v${VERSION} · ${src} · missing work ${settings.missingAsZero ? 'counts as 0' : 'left out'} · category % by ${settings.method === 'percent' ? 'average of assignment %' : 'total points'}`);
    for (const a of alertList()) L.push(`! ${a}`);
    for (const g of out.grids) {
      L.push(`Grid ${g.id}: ${g.rowCount} rows · class name from ${g.classSource || '?'}`);
      L.push(`  fields: ${Object.entries(g.F).map(([role, f]) => `${role} ${f}`).join(', ')}`);
    }
    L.push(`Term: ${out.term || 'none'}${out.terms.length ? ` (found: ${out.terms.join(', ')})` : ''}`);
    for (const c of out.classes) {
      L.push('', `${c.label} -> ${c.rule || 'NO RULE'} (${c.mode === 'points' ? 'total points' : 'weighted'}): ${pct(c.exact)} -> ${isFinite(c.rounded) ? c.rounded + '%' : '-'} ${c.letter || ''}`);
      for (const r of c.rows) {
        L.push(`  ${r.key}${r.unmatched ? ' [NO WEIGHT]' : ''} <- ${r.members.map(m => m.category).join(', ') || '-'}: ` +
          `${r.n} graded, ${fmt(r.earned)}/${fmt(r.possible)} = ${pct(r.pct)}${isFinite(r.weight) ? `, weight ${fmt(r.weight)}` : ''}`);
      }
      for (const n of c.notes) L.push(`  - ${n.text}`);
    }
    if (out.unusedRules && out.unusedRules.length) L.push('', `Rules not used: ${out.unusedRules.join(', ')}`);
    return L.join('\n');
  };
  // Panel toggle: saves the method to the same settings the Rules page uses (merging, so nothing else changes)
  const setMethod = m => store.sync.get('settings', r => {
    const cur = (r && r.settings) || { useDefaults: true };
    store.sync.set({ settings: { ...cur, method: m } });
  });

  const copyReport = async btn => {
    const text = report();
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {
      const ta = h('textarea', { style: 'position:fixed;left:-9999px' }, text);
      root.append(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
      ta.remove();
    }
    btn.textContent = ok ? 'Copied' : "Couldn't copy";
    setTimeout(() => { if (btn.isConnected) btn.textContent = 'Copy report'; }, 1600);
  };

  // ---------- actions ----------
  const refresh = () => window.postMessage({ type: TYPE, dir: 'to-page', cmd: 'refresh' }, '*');
  const openOptions = () => { try { chrome.runtime.sendMessage({ type: 'openOptions' }); } catch (e) { /* extension reloaded */ } };

  // Compact pill: click / Enter / Space expands. Expanded: Esc or a click outside collapses.
  document.addEventListener('click', e => {
    if (!island || !host) return;
    const inside = e.composedPath().includes(host);
    if (inside && ui.collapsed && e.composedPath().includes(island)) setExpanded(true);
    else if (!inside && !ui.collapsed) setExpanded(false);
  }, true);
  document.addEventListener('keydown', e => {
    if (!island || !host) return;
    if (e.key === 'Escape' && !ui.collapsed) setExpanded(false);
    else if ((e.key === 'Enter' || e.key === ' ') && ui.collapsed && e.composedPath().includes(island)) { e.preventDefault(); setExpanded(true); }
  }, true);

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
