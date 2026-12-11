// PlusPortals grade calculator
// Paste this whole thing into the DevTools console on the page where your
// grdAllAssScores_ command works, then press Enter. Safe to re-run.
(() => {
  // ======================== CONFIG ========================
  const CONFIG = {
    // If the class weights categories (check the syllabus), put the weights here.
    // Names must match the categories printed in the table (case doesn't matter). Any scale works.
    //   One class:      { "Tests": 50, "Quizzes": 30, "Homework": 20 }
    //   Several classes (key = part of the class name):
    //                   { "Calc": { "Tests": 70, "Homework": 30 }, "English": { "Essays": 60, "Classwork": 40 } }
    categoryWeights: {},

    // Auto-detected. If a column is picked wrong, put the exact field name here
    // (every field is listed in the "Fields found" table).
    fields: { cls: null, name: null, category: null, score: null, max: null, percent: null, weight: null, catWeight: null },

    // "M" / "Missing" scores: true = count as 0, false = leave out
    missingCountsAsZero: true,
  };
  // ========================================================

  // In case the page silences console.log, borrow a clean console from a hidden blank iframe.
  const con = (() => {
    try {
      const f = document.createElement('iframe');
      f.style.display = 'none';
      document.body.appendChild(f);
      return f.contentWindow.console;
    } catch (e) { return console; }
  })();

  const isNum = x => typeof x === 'number' ? isFinite(x) : /^\s*-?\d*\.?\d+\s*%?\s*$/.test(String(x));
  const num = v => v == null || v === '' ? NaN : typeof v === 'number' ? v : parseFloat(String(v).replace(/[%,\s]/g, ''));
  const round = x => (isFinite(x) ? Math.round(x * 100) / 100 : '');

  // Reads one score cell: 45, "45", "45/50", "M". Returns null for blank / EX / NG etc.
  const parseScore = v => {
    if (v == null) return null;
    if (typeof v === 'number') return isFinite(v) ? { n: v } : null;
    const s = String(v).trim();
    if (!s) return null;
    if (/^(m|missing|msg|z|0\*)$/i.test(s)) return { missing: true };
    const frac = s.match(/^(-?\d*\.?\d+)\s*\/\s*(\d*\.?\d+)/);
    if (frac) return { n: +frac[1], d: +frac[2] };
    const n = s.match(/^(-?\d*\.?\d+)/);
    return n ? { n: +n[1] } : null;
  };

  // Which field plays which role, guessed from field names, column titles and values.
  const ROLES = {
    catWeight: { inc: /categ.*weight|weight.*categ/i, kind: 'num' },
    weight:    { inc: /weight/i, exc: /categ/i, kind: 'num' },
    max:       { inc: /max|possible|out\s*of|outof|total\s*p/i, kind: 'num' },
    percent:   { inc: /percent|pct|%/i, kind: 'num' },
    score:     { inc: /score|earned|points|pts|mark|grade|result/i,
                 exc: /max|possible|out\s*of|total|percent|pct|%|letter|weight|date|comment|categ|type|avg|average|period|term|semester|quarter|id$/i, kind: 'score' },
    category:  { inc: /categ|type|group|subtotal/i, exc: /weight|id$/i, kind: 'text' },
    cls:       { inc: /class|course|section|subject/i, exc: /id$|code$/i, kind: 'text' },
    name:      { inc: /assign|name|title|desc/i, exc: /categ|class|course|teacher|section|type|id$/i, kind: 'text' },
  };

  const detect = (rows, titles) => {
    const keys = [...new Set(rows.flatMap(r => Object.keys(r)))].filter(k => k !== 'uid' && !k.startsWith('_'));
    const fit = (k, kind) => {
      const v = rows.map(r => r[k]).filter(x => x != null && String(x).trim() !== '');
      if (!v.length) return 0;
      const ok = kind === 'num' ? v.filter(isNum).length
        : kind === 'score' ? v.filter(x => parseScore(x)).length
        : v.filter(x => typeof x === 'string' && !isNum(x)).length;
      return ok / v.length;
    };
    const F = {}, used = new Set();
    for (const [role, R] of Object.entries(ROLES)) {
      if (CONFIG.fields[role]) { F[role] = CONFIG.fields[role]; used.add(F[role]); continue; }
      let best = null, bestFit = 0;
      for (const k of keys) {
        if (used.has(k)) continue;
        const label = `${k} ${titles[k] || ''}`;
        if (!R.inc.test(label) || (R.exc && R.exc.test(label))) continue;
        const f = fit(k, R.kind);
        if (f >= 0.5 && f > bestFit) { best = k; bestFit = f; }
      }
      if (best) { F[role] = best; used.add(best); }
    }
    return { F, keys };
  };

  const findWeights = label => {
    const cw = CONFIG.categoryWeights || {};
    const nested = Object.keys(cw).find(x => cw[x] && typeof cw[x] === 'object' && label.toLowerCase().includes(x.toLowerCase()));
    return nested ? cw[nested] : Object.fromEntries(Object.entries(cw).filter(([, v]) => typeof v !== 'object'));
  };
  const lookup = (obj, k) => {
    const hit = Object.keys(obj).find(x => x.trim().toLowerCase() === k.trim().toLowerCase());
    return hit === undefined ? undefined : +obj[hit];
  };

  // Every grid on the page (jQuery's .data() on its own only reads the first one)
  const grids = $('[id^=grdAllAssScores_]').toArray()
    .map(el => ({ id: el.id, grid: $(el).data('kendoGrid') }))
    .filter(g => g.grid);
  if (!grids.length) {
    const m = 'No grdAllAssScores_ grids on this page. Open the page where your command worked.';
    con.warn(m); return m;
  }

  const byClass = {};
  const problems = [];
  let skipped = 0, rowCount = 0;
  for (const { id, grid } of grids) {
    const rows = grid.dataSource.data().map(r => (r.toJSON ? r.toJSON() : r));
    rowCount += rows.length;
    if (!rows.length) continue;
    const titles = Object.fromEntries((grid.columns || []).filter(c => c.field)
      .map(c => [c.field, String(c.title || '').replace(/<[^>]*>/g, '').trim()]));
    const { F, keys } = detect(rows, titles);

    con.groupCollapsed(`Fields found in ${id} (click to expand and check the "usedAs" column)`);
    con.table(Object.fromEntries(keys.map(k => [k, {
      column: titles[k] || '',
      sample: String(rows.map(r => r[k]).find(v => v != null && v !== '') ?? ''),
      usedAs: Object.keys(F).filter(role => F[role] === k).join(', '),
    }])));
    con.groupEnd();

    if (!F.score && !F.percent) {
      const m = `${id}: couldn't find a score column. Fields are: ${keys.join(', ')}. Set CONFIG.fields.score to the right one and run again.`;
      con.warn(m); problems.push(m);
      continue;
    }

    for (const r of rows) {
      const label = String((F.cls && r[F.cls]) || id.replace(/^grdAllAssScores_/, 'Grid ')).trim();
      const sc = F.score ? parseScore(r[F.score]) : null;
      let earned = null;
      let possible = sc && sc.d != null ? sc.d : num(F.max ? r[F.max] : null);
      if (sc && sc.missing) { if (!CONFIG.missingCountsAsZero) { skipped++; continue; } earned = 0; }
      else if (sc) earned = sc.n;
      if (earned == null || !isFinite(possible)) {
        const p = F.percent ? num(r[F.percent]) : NaN; // fall back to a % column, out of 100
        if (!isFinite(p)) { skipped++; continue; }      // ungraded / excused
        earned = p; possible = 100;
      }
      const w = F.weight ? num(r[F.weight]) : 1;
      const wt = isFinite(w) ? w : 1;
      if (wt === 0) { skipped++; continue; }

      const cat = String((F.category && r[F.category]) || 'Uncategorized').trim();
      const c = (byClass[label] ||= {});
      const a = (c[cat] ||= { earned: 0, possible: 0, n: 0, catWeight: NaN });
      a.earned += earned * wt; a.possible += possible * wt; a.n++;
      if (F.catWeight && !isFinite(a.catWeight)) a.catWeight = num(r[F.catWeight]);
    }
  }

  const summary = {};
  for (const [label, cats] of Object.entries(byClass)) {
    const weights = findWeights(label);
    const table = {}, noWeight = [];
    let E = 0, P = 0, wSum = 0, wPct = 0;
    for (const [cat, a] of Object.entries(cats)) {
      const pct = a.possible > 0 ? (a.earned / a.possible) * 100 : NaN;
      let w = lookup(weights, cat);
      if (w === undefined && isFinite(a.catWeight)) w = a.catWeight;
      E += a.earned; P += a.possible;
      if (isFinite(pct)) { if (w !== undefined) { wSum += w; wPct += w * pct; } else noWeight.push(cat); }
      table[cat] = { graded: a.n, earned: round(a.earned), possible: round(a.possible), '%': round(pct), weight: w ?? '' };
    }
    const points = P > 0 ? (E / P) * 100 : NaN;
    const weighted = wSum > 0 ? wPct / wSum : NaN;

    con.log(`%c${label}`, 'font-weight:bold;font-size:14px');
    con.table(table);
    con.log(`Total points: ${round(E)} / ${round(P)} = ${round(points)}%`);
    if (wSum > 0) con.log(`Category-weighted: ${round(weighted)}%` +
      (noWeight.length ? `   (left out, no weight given: ${noWeight.join(', ')})` : ''));
    summary[label] = { 'points %': round(points), 'weighted %': round(weighted) };
  }

  con.log('%cSummary', 'font-weight:bold;font-size:14px');
  con.table(summary);
  if (skipped) con.log(`${skipped} ungraded/excused assignment(s) not counted.`);
  if (!Object.values(summary).some(s => s['weighted %'] !== '')) {
    con.log('Classes that weight categories: add the weights to CONFIG.categoryWeights and run again.');
  }
  window.myGrades = byClass; // per-category totals, if you want to poke at them

  // Also return the result, so the console shows it even if logging is blocked
  if (!Object.keys(summary).length) {
    return problems.length ? problems.join('\n')
      : `Found ${grids.length} grid(s) with ${rowCount} row(s), but no graded assignments in them.`;
  }
  return summary;
})();
