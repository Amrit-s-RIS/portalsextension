/* Runs in the page's MAIN world, where PlusPortals' jQuery and Kendo objects live.
   Reads every grdAllAssScores_ grid and posts the raw rows to the extension's
   isolated-world script (content.js). Makes no network requests. */
(() => {
  'use strict';
  if (window.__ppGradeCalcPage) return;
  window.__ppGradeCalcPage = true;

  const TYPE = 'pp-grade-calc:v1';
  const SELECTOR = '[id^=grdAllAssScores_]';
  const bound = new WeakSet();
  let lastSent = '';
  let debounce = 0;

  const stripHtml = s => String(s == null ? '' : s).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

  const flatColumns = cols => (cols || []).flatMap(c => (c && c.columns ? flatColumns(c.columns) : [c]));

  // Text of the nearest heading before the grid, used as the class name only if rows carry none.
  const headingNear = el => {
    const HEAD = 'h1,h2,h3,h4,h5,h6,legend,[class*=title],[class*=Title],[class*=header]:not(.k-grid-header):not(.k-header)';
    let node = el;
    for (let depth = 0; node && depth < 6; depth++, node = node.parentElement) {
      let sib = node.previousElementSibling;
      for (let i = 0; sib && i < 4; i++, sib = sib.previousElementSibling) {
        if (sib.closest('.k-grid')) continue;
        const hd = sib.matches(HEAD) ? sib : sib.querySelector(HEAD);
        const text = hd ? stripHtml(hd.textContent) : '';
        if (text.length >= 2 && text.length <= 80) return text;
      }
    }
    return '';
  };

  const collect = () => {
    const $ = window.jQuery || window.$;
    if (typeof $ !== 'function') return null;
    let els;
    try { els = $(SELECTOR).toArray(); } catch (e) { return null; }
    const grids = [];
    for (const el of els) {
      // One grid at a time: .data() on a multi-element selection only returns the first.
      const grid = $(el).data('kendoGrid');
      const ds = grid && grid.dataSource;
      if (!ds || typeof ds.data !== 'function') continue;
      if (!bound.has(ds) && typeof ds.bind === 'function') {
        bound.add(ds);
        ds.bind('change', () => schedule(150));
      }
      const data = ds.data() || [];
      const rows = Array.prototype.map.call(data, r => (r && typeof r.toJSON === 'function' ? r.toJSON() : r));
      grids.push({
        id: el.id,
        // JSON round trip: plain data only (Dates become ISO strings), safe for postMessage
        rows: JSON.parse(JSON.stringify(rows)),
        columns: flatColumns(grid.columns).filter(c => c && c.field)
          .map(c => ({ field: String(c.field), title: stripHtml(c.title) })),
        heading: headingNear(el),
      });
    }
    return grids;
  };

  const send = force => {
    const grids = collect();
    if (!grids || !grids.length) return false; // no grids: do nothing
    const msg = JSON.stringify(grids);
    if (!force && msg === lastSent) return true;
    lastSent = msg;
    window.postMessage({ type: TYPE, dir: 'to-ext', grids }, '*');
    return true;
  };

  function schedule(ms) {
    clearTimeout(debounce);
    debounce = setTimeout(() => send(false), ms);
  }

  const hasRows = () => {
    const grids = collect();
    return grids && grids.some(g => g.rows.length);
  };

  // Poll about once a second for up to 30 s until the grids exist and have data.
  let tries = 0;
  const poll = setInterval(() => {
    tries++;
    if (hasRows()) { clearInterval(poll); send(false); }
    else if (tries >= 30) { clearInterval(poll); send(false); } // grids with no rows still get a panel
  }, 1000);

  // Grids loaded later (switching class tabs, AJAX views) are caught by a debounced observer.
  const mo = new MutationObserver(() => {
    if (document.querySelector(SELECTOR)) schedule(700);
  });
  mo.observe(document.documentElement, { childList: true, subtree: true });

  // Refresh / hello requests from the extension
  window.addEventListener('message', ev => {
    if (ev.source !== window || !ev.data || ev.data.type !== TYPE || ev.data.dir !== 'to-page') return;
    send(true);
  });
})();
