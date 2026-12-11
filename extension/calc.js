/* Pure grade calculation for the PlusPortals grade calculator.
   No DOM and no Chrome APIs: loaded as a content script (sets globalThis.PPCalc)
   and required by the Node tests.
   Field detection, score parsing and per-assignment weighting are carried over
   from plusportals-grades.js; the class rules (matching, pooling, clobber,
   exclusions, cap, rounding) are added on top. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PPCalc = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ---------- helpers from plusportals-grades.js ----------
  const isNum = x => typeof x === 'number' ? isFinite(x) : /^\s*-?\d*\.?\d+\s*%?\s*$/.test(String(x));
  const num = v => v == null || v === '' ? NaN : typeof v === 'number' ? v : parseFloat(String(v).replace(/[%,\s]/g, ''));
  const round2 = x => (isFinite(x) ? Math.round(x * 100) / 100 : NaN);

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

  // Dates: ISO, M/D/YYYY, or ASP.NET "/Date(1700000000000)/". NaN if not a date.
  const parseDate = v => {
    if (v == null || v === '') return NaN;
    if (v instanceof Date) return v.getTime();
    const s = String(v).trim();
    const ms = s.match(/^\/Date\((-?\d+)/);
    if (ms) return +ms[1];
    if (/^\d{4}-\d{2}-\d{2}/.test(s) || /^\d{1,2}\/\d{1,2}\/\d{2,4}/.test(s)) {
      const t = Date.parse(s);
      return isFinite(t) ? t : NaN;
    }
    return NaN;
  };
  const isDate = v => isFinite(parseDate(v));

  // Which field plays which role, guessed from field names, column titles and values.
  // Order matters: a field taken by an earlier role can't be taken by a later one.
  // term and date are new; name also excludes them so "MarkingPeriodName" isn't read as the assignment name.
  const ROLES = {
    catWeight: { inc: /categ.*weight|weight.*categ/i, kind: 'num' },
    weight:    { inc: /weight/i, exc: /categ/i, kind: 'num' },
    max:       { inc: /max|possible|out\s*of|outof|total\s*p/i, kind: 'num' },
    percent:   { inc: /percent|pct|%/i, kind: 'num' },
    score:     { inc: /score|earned|points|pts|mark|grade|result/i,
                 exc: /max|possible|out\s*of|total|percent|pct|%|letter|weight|date|comment|categ|type|avg|average|period|term|semester|quarter|id$/i, kind: 'score' },
    category:  { inc: /categ|type|group|subtotal/i, exc: /weight|id$/i, kind: 'text' },
    term:      { inc: /term|marking|semester|quarter|grading\s*period|\bmp\b/i, exc: /weight|id$/i, kind: 'any' },
    date:      { inc: /date|due/i, exc: /id$/i, kind: 'date' },
    cls:       { inc: /class|course|section|subject/i, exc: /id$|code$/i, kind: 'text' },
    name:      { inc: /assign|name|title|desc/i,
                 exc: /categ|class|course|teacher|section|type|term|marking|semester|quarter|date|due|id$/i, kind: 'text' },
  };
  const ROLE_NAMES = Object.keys(ROLES);

  const fieldKeys = rows => [...new Set(rows.flatMap(r => Object.keys(r || {})))].filter(k => k !== 'uid' && !k.startsWith('_'));

  const detectFields = (rows, titles = {}, overrides = {}) => {
    const keys = fieldKeys(rows);
    const fit = (k, kind) => {
      const v = rows.map(r => r[k]).filter(x => x != null && String(x).trim() !== '');
      if (!v.length) return 0;
      const ok = kind === 'num' ? v.filter(isNum).length
        : kind === 'score' ? v.filter(x => parseScore(x)).length
        : kind === 'date' ? v.filter(isDate).length
        : kind === 'any' ? v.length
        : v.filter(x => typeof x === 'string' && !isNum(x)).length;
      return ok / v.length;
    };
    const F = {}, used = new Set(), overridden = {}, ignoredOverrides = {};
    // Overrides first, so auto-detection can't take a field you assigned to another role.
    for (const role of ROLE_NAMES) {
      const o = overrides && overrides[role] ? String(overrides[role]).trim() : '';
      if (!o) continue;
      if (keys.includes(o)) { F[role] = o; used.add(o); overridden[role] = true; }
      else ignoredOverrides[role] = o;
    }
    for (const [role, R] of Object.entries(ROLES)) {
      if (F[role]) continue;
      let best = null, bestFit = 0;
      for (const k of keys) {
        if (used.has(k)) continue;
        const label = `${k} ${titles[k] || ''}`;
        // exc is also tested on the bare field name: with a title appended, /id$/ could never match "MpId"
        if (!R.inc.test(label) || (R.exc && (R.exc.test(label.trim()) || R.exc.test(k)))) continue;
        const f = fit(k, R.kind);
        if (f >= 0.5 && f > bestFit) { best = k; bestFit = f; }
      }
      if (best) { F[role] = best; used.add(best); }
    }
    return { F, keys, overridden, ignoredOverrides };
  };

  const fieldsTable = (rows, titles, F, keys, overridden = {}) => keys.map(k => ({
    field: k,
    title: titles[k] || '',
    sample: String(rows.map(r => r[k]).find(v => v != null && v !== '') ?? ''),
    roles: ROLE_NAMES.filter(role => F[role] === k).map(role => overridden[role] ? `${role} (override)` : role),
  }));

  // ---------- keyword matching ----------
  const splitKw = s => String(s == null ? '' : s).split('|').map(x => x.trim()).filter(Boolean);
  // Is there a word break between s[i-1] and s[i]? Besides spaces and punctuation, PlusPortals squeezes
  // class names together, so a lowercase→uppercase change ("PhysCMe" = Phys|CMe, "IBDTechHL1" = IBDTech|HL1)
  // and a letter↔digit change ("Eng 3H" = 3|H) also count. Case never matters for the keyword itself.
  const isAlnum = c => /[A-Za-z0-9]/.test(c);
  const isBreak = (s, i) => {
    if (i <= 0 || i >= s.length) return true;
    const a = s[i - 1], b = s[i];
    if (!isAlnum(a) || !isAlnum(b)) return true;
    if (/[a-z]/.test(a) && /[A-Z]/.test(b)) return true;
    return /[0-9]/.test(a) !== /[0-9]/.test(b);
  };
  const hasKw = (text, kw, whole) => {
    const s = String(text == null ? '' : text).replace(/\s+/g, ' ');
    const k = String(kw).trim().replace(/\s+/g, ' ').toLowerCase();
    if (!k || k === '*') return false;
    const lower = s.toLowerCase();
    for (let i = lower.indexOf(k); i !== -1; i = lower.indexOf(k, i + 1)) {
      if (isBreak(s, i) && (!whole || isBreak(s, i + k.length))) return true;
    }
    return false;
  };
  // Any keyword starting a word in text ("Test" matches "Tests", "IA" doesn't match "Material").
  const wordStartMatch = (text, kws) => splitKw(kws).some(k => hasKw(text, k, false));
  // Any keyword as a whole word in text ("Calc" doesn't match "Calculus").
  const wholeWordMatch = (text, kws) => splitKw(kws).some(k => hasKw(text, k, true));

  // "AP Calc BC (B) 0213/02" -> "AP Calc BC". The (letter) is the period and the number the section; both vary
  // by student, so they're left out of matching (and a period "(C)" can't look like part of "Phys C").
  const courseName = name => {
    const s = String(name == null ? '' : name).trim();
    return s.replace(/\s*\([A-Za-z0-9]{1,3}\)\s*[\d/.-]*$/, '').trim() || s;
  };

  const matchClassRule = (className, rules) =>
    (rules || []).find(r => r && r.match && wholeWordMatch(courseName(className), r.match)) || null;

  const isCatchAll = key => splitKw(key).includes('*');

  // Category name -> weight key. Exact name wins, then the first key (in listed order)
  // with a word-start keyword match, then a "*" catch-all.
  const matchCategory = (category, weights) => {
    const keys = Object.keys(weights || {});
    const lc = String(category).trim().toLowerCase();
    const exact = keys.find(k => !isCatchAll(k) &&
      (k.trim().toLowerCase() === lc || splitKw(k).some(a => a.toLowerCase() === lc)));
    if (exact !== undefined) return { key: exact, how: 'exact' };
    const kw = keys.find(k => wordStartMatch(category, k));
    if (kw !== undefined) return { key: kw, how: 'keyword' };
    const star = keys.find(isCatchAll);
    if (star !== undefined) return { key: star, how: 'catch-all' };
    return null;
  };

  // ---------- rounding / letters ----------
  // QLS rounds .5 and up to the next whole percent. toFixed(9) strips float noise (89.4999999999 -> 89.5).
  const roundQLS = x => (isFinite(x) ? Math.floor(Number(x.toFixed(9)) + 0.5) : NaN);
  const LETTERS = [[97, 'A+'], [93, 'A'], [90, 'A-'], [87, 'B+'], [83, 'B'], [80, 'B-'],
    [77, 'C+'], [73, 'C'], [70, 'C-'], [67, 'D+'], [63, 'D'], [60, 'D-']];
  const letterFor = rounded => {
    if (!isFinite(rounded)) return '';
    for (const [min, l] of LETTERS) if (rounded >= min) return l;
    return 'F';
  };

  // ---------- rows -> assignment records (score logic from plusportals-grades.js) ----------
  const str = v => (v == null ? '' : String(v).trim());

  const extractAssignments = (rows, F, gridLabel, opts = {}) => {
    const missingAsZero = opts.missingAsZero !== false;
    return rows.map(r => {
      const rec = {
        cls: str(F.cls && r[F.cls]) || gridLabel,
        name: str(F.name && r[F.name]),
        category: str(F.category && r[F.category]) || 'Uncategorized',
        term: str(F.term && r[F.term]),
        date: F.date ? parseDate(r[F.date]) : NaN,
        raw: F.score ? r[F.score] : F.percent ? r[F.percent] : '',
        catWeight: F.catWeight ? num(r[F.catWeight]) : NaN,
        earned: NaN, possible: NaN, missing: false, counted: false, skip: '',
      };
      const sc = F.score ? parseScore(r[F.score]) : null;
      let earned = null;
      let possible = sc && sc.d != null ? sc.d : num(F.max ? r[F.max] : null);
      if (sc && sc.missing) {
        rec.missing = true;
        if (!missingAsZero) { rec.skip = 'missing'; return rec; }
        earned = 0;
      } else if (sc) earned = sc.n;
      if (earned == null || !isFinite(possible)) {
        const p = F.percent ? num(r[F.percent]) : NaN; // fall back to a % column, out of 100
        if (!isFinite(p)) { rec.skip = rec.missing ? 'missing-no-points' : 'ungraded'; return rec; }
        earned = p; possible = 100;
      }
      const w = F.weight ? num(r[F.weight]) : 1;
      const wt = isFinite(w) ? w : 1;
      if (wt === 0) { rec.skip = 'weight0'; return rec; }
      rec.earned = earned * wt;
      rec.possible = possible * wt;
      rec.wt = wt;
      rec.counted = true;
      return rec;
    });
  };

  // ---------- one class ----------
  const pctStr = x => (isFinite(x) ? `${round2(x)}%` : '—');
  const sum = (arr, f) => arr.reduce((t, a) => t + f(a), 0);

  // % of a set of assignments. points: total earned / total possible. percent: the average of each
  // assignment's own % (weighted by its assignment weight); assignments worth 0 points have no % and are skipped.
  const pctOf = (as, method) => {
    if (method === 'percent') {
      const withPts = as.filter(a => a.possible > 0);
      const W = sum(withPts, a => (isFinite(a.wt) ? a.wt : 1));
      return W > 0 ? sum(withPts, a => (isFinite(a.wt) ? a.wt : 1) * (a.earned / a.possible) * 100) / W : NaN;
    }
    const P = sum(as, a => a.possible);
    return P > 0 ? (sum(as, a => a.earned) / P) * 100 : NaN;
  };

  const applyClobber = (counted, keyOf, weights, clobber, notes, method) => {
    const cfg = clobber === true ? { final: 'Final', target: 'Test' }
      : { final: clobber.final || 'Final', target: clobber.target || 'Test' };
    const keys = Object.keys(weights);
    const keyWith = word => keys.find(k => splitKw(k).some(a => a.toLowerCase() === word.toLowerCase()));
    const finalKey = keyWith(cfg.final), testKey = keyWith(cfg.target);
    if (finalKey === undefined || testKey === undefined) {
      notes.push({ level: 'warn', text: `Clobber is on, but there's no "${cfg.final}" or "${cfg.target}" weight to work with.` });
      return;
    }
    const inKey = (a, key) => { const m = keyOf.get(a.category); return m && m.key === key; };
    const finals = counted.filter(a => inKey(a, finalKey));
    const fP = sum(finals, a => a.possible);
    if (!(fP > 0)) {
      notes.push({ level: 'info', text: 'Clobber: no final exam grade yet, so no test is replaced.' });
      return;
    }
    const finalPct = pctOf(finals, method) / 100;
    const tests = counted.filter(a => inKey(a, testKey) && a.possible > 0);
    if (!tests.length) {
      notes.push({ level: 'info', text: 'Clobber: no graded tests to replace.' });
      return;
    }
    let low = tests[0];
    for (const t of tests) if (t.earned / t.possible < low.earned / low.possible) low = t;
    const lowPct = low.earned / low.possible;
    const label = low.name || '(unnamed test)';
    if (finalPct > lowPct) {
      const before = low.earned;
      low.earned = finalPct * low.possible;
      low.clobbered = true;
      notes.push({ level: 'info', text: `Clobber applied: final exam ${pctStr(finalPct * 100)} replaced lowest test "${label}" ` +
        `(${round2(before)}/${round2(low.possible)} = ${pctStr(lowPct * 100)} → ${round2(low.earned)}/${round2(low.possible)}).` });
    } else {
      notes.push({ level: 'info', text: `Clobber not applied: final exam ${pctStr(finalPct * 100)} isn't higher than ` +
        `the lowest test "${label}" (${pctStr(lowPct * 100)}).` });
    }
  };

  const computeClass = (label, recs, rule, opts = {}) => {
    const notes = [];
    const weights = rule && rule.weights && typeof rule.weights === 'object' && Object.keys(rule.weights).length
      ? rule.weights : null;
    const method = rule && (rule.method === 'percent' || rule.method === 'points') ? rule.method
      : opts.method === 'percent' ? 'percent' : 'points';

    // Exclusions (name or category, word-start match)
    const excluded = [];
    let pool = recs;
    if (rule && rule.exclude) {
      pool = recs.filter(a => {
        const hit = wordStartMatch(a.name, rule.exclude) || wordStartMatch(a.category, rule.exclude);
        if (hit) excluded.push(a);
        return !hit;
      });
    }
    if (excluded.length) {
      notes.push({ level: 'info', text: `Excluded (${rule.exclude}): ` +
        excluded.map(a => `"${a.name || '(unnamed)'}" [${a.category}]${a.counted ? '' : ' (ungraded)'}`).join(', ') });
    }

    const counted = pool.filter(a => a.counted).map(a => ({ ...a }));
    const missingZero = counted.filter(a => a.missing).length;
    if (missingZero) notes.push({ level: 'info', text: `${missingZero} missing assignment(s) counted as 0.` });
    const missingSkipped = pool.filter(a => a.skip === 'missing').length;
    if (missingSkipped) notes.push({ level: 'info', text: `${missingSkipped} missing assignment(s) left out ("count Missing as 0" is off).` });
    const missingNoPts = pool.filter(a => a.skip === 'missing-no-points').length;
    if (missingNoPts) notes.push({ level: 'warn', text: `${missingNoPts} missing assignment(s) have no point value, so they can't be counted as 0.` });
    const ungraded = pool.filter(a => a.skip === 'ungraded' || a.skip === 'weight0').length;
    if (ungraded) notes.push({ level: 'info', text: `${ungraded} ungraded / excused assignment(s) not counted.` });

    // Raw categories, in order of appearance (includes categories with nothing graded yet)
    const raw = new Map();
    for (const a of pool) if (!raw.has(a.category)) raw.set(a.category, { category: a.category, catWeight: NaN });
    for (const a of pool) if (isFinite(a.catWeight) && !isFinite(raw.get(a.category).catWeight)) raw.get(a.category).catWeight = a.catWeight;

    if (method === 'percent') {
      notes.push({ level: 'info', text: `${weights ? 'Category' : 'Class'} % = the average of each assignment's %, not total points` +
        `${rule && rule.method === 'percent' ? ' (set in this class\'s rule)' : ''}.` });
      const zero = counted.filter(a => !(a.possible > 0)).length;
      if (zero) notes.push({ level: 'info', text: `${zero} assignment(s) worth 0 points have no % to average, so they're left out.` });
    }

    const result = { label, rule: rule ? rule.name : null, mode: weights ? 'weighted' : 'points', method,
      rows: [], notes, exact: NaN, rounded: NaN, letter: '', graded: counted.length, total: recs.length };

    if (weights) {
      const keyOf = new Map(), unmatched = [];
      for (const c of raw.keys()) {
        const m = matchCategory(c, weights);
        if (m) keyOf.set(c, m); else unmatched.push(c);
      }
      if (rule.clobber) applyClobber(counted, keyOf, weights, rule.clobber, notes, method);

      const groups = Object.keys(weights).map(key => ({ key, weight: num(weights[key]),
        members: [...keyOf].filter(([, m]) => m.key === key).map(([c, m]) => ({ category: c, how: m.how })),
        n: 0, earned: 0, possible: 0, pct: NaN, as: [] }));
      const byKey = Object.fromEntries(groups.map(g => [g.key, g]));
      for (const a of counted) {
        const m = keyOf.get(a.category);
        if (!m) continue;
        const g = byKey[m.key];
        g.n++; g.earned += a.earned; g.possible += a.possible; g.as.push(a);
      }
      for (const g of groups) g.pct = pctOf(g.as, method);
      const present = groups.filter(g => isFinite(g.pct) && isFinite(g.weight));
      const empty = groups.filter(g => !isFinite(g.pct));
      const wAll = sum(groups, g => (isFinite(g.weight) ? g.weight : 0));
      const wSum = sum(present, g => g.weight);
      result.exact = wSum > 0 ? sum(present, g => g.weight * g.pct) / wSum : NaN;
      for (const g of groups) g.share = isFinite(g.pct) && wSum > 0 ? (g.weight / wSum) * 100 : NaN;

      if (empty.length && present.length) {
        notes.push({ level: 'info', text: `No grades yet: ${empty.map(g => `${g.key} (${g.weight})`).join(', ')}. ` +
          `Dropped, and the other weights renormalized by their total (${round2(wSum)}).` });
      } else if (!present.length) {
        notes.push({ level: 'info', text: 'No graded work in any weighted category yet.' });
      }
      if (Math.abs(wAll - 100) > 1e-9) {
        notes.push({ level: 'warn', text: `Assumption: the syllabus weights add up to ${round2(wAll)}, not 100. They're used as written ` +
          `and the grade is divided by the total weight of the graded categories (so out of ${round2(wAll)} once every category has grades).` });
      }
      if (unmatched.length) {
        notes.push({ level: 'warn', text: `Not in the weighted grade (no weight matches): ${unmatched.join(', ')}.` });
      }
      result.rows = groups.map(g => ({ key: g.key, weight: g.weight, share: g.share, members: g.members,
        n: g.n, earned: g.earned, possible: g.possible, pct: g.pct }));
      for (const c of unmatched) {
        const as = counted.filter(a => a.category === c);
        const E = sum(as, a => a.earned), P = sum(as, a => a.possible);
        result.rows.push({ key: c, unmatched: true, weight: NaN, share: NaN, members: [{ category: c, how: 'none' }],
          n: as.length, earned: E, possible: P, pct: pctOf(as, method) });
      }
    } else {
      const how = method === 'percent' ? 'averaging every assignment\'s %' : 'using total points';
      notes.unshift({ level: 'info', text: rule ? `No syllabus weights: ${how}.`
        : `No class rule matched this name: ${how}.` });
      for (const c of raw.keys()) {
        const as = counted.filter(a => a.category === c);
        const E = sum(as, a => a.earned), P = sum(as, a => a.possible);
        result.rows.push({ key: c, weight: NaN, share: NaN, members: [{ category: c, how: 'points' }],
          n: as.length, earned: E, possible: P, pct: pctOf(as, method) });
      }
      result.exact = pctOf(counted, method);
      const cw = [...raw.values()].filter(c => isFinite(c.catWeight));
      if (cw.length) {
        notes.push({ level: 'info', text: `PlusPortals lists category weights (${cw.map(c => `${c.category} ${c.catWeight}`).join(', ')}), ` +
          'but this class has no syllabus weights, so they are not used.' });
      }
    }

    if (rule && isFinite(num(rule.maxGrade)) && result.exact > num(rule.maxGrade)) {
      notes.push({ level: 'info', text: `Capped at ${num(rule.maxGrade)}% (was ${pctStr(result.exact)}).` });
      result.exact = num(rule.maxGrade);
    }
    result.rounded = roundQLS(result.exact);
    result.letter = letterFor(result.rounded);
    return result;
  };

  // ---------- terms ----------
  const termNumber = t => { const m = String(t).match(/\d+(\.\d+)?/); return m ? +m[0] : NaN; };

  // Order terms by the number in their name when they all have one, else by appearance.
  const orderTerms = terms => (terms.every(t => isFinite(termNumber(t)))
    ? [...terms].sort((a, b) => termNumber(a) - termNumber(b)) : [...terms]);

  // Latest term = the one with the most recent graded assignment (by date when dates are known),
  // otherwise the last term, in order, that has graded work.
  const latestTerm = (ordered, recs) => {
    const graded = ordered.filter(t => recs.some(a => a.term === t && a.counted));
    const cands = graded.length ? graded : ordered;
    const lastDate = t => Math.max(-Infinity, ...recs.filter(a => a.term === t && (a.counted || !graded.length) && isFinite(a.date)).map(a => a.date));
    if (cands.every(t => isFinite(lastDate(t)))) {
      return cands.reduce((best, t) => (lastDate(t) >= lastDate(best) ? t : best), cands[0]);
    }
    return cands[cands.length - 1];
  };

  // ---------- everything ----------
  const ALL_TERMS = '__all__';

  const normalizeSettings = s => ({
    rules: Array.isArray(s && s.rules) ? s.rules : [],
    missingAsZero: !(s && s.missingAsZero === false),
    fields: (s && s.fields && typeof s.fields === 'object') ? s.fields : {},
    method: s && s.method === 'percent' ? 'percent' : 'points',
  });

  // payload: { grids: [{ id, rows, columns: [{field, title}], heading }] }
  const compute = (payload, settingsIn, selectedTerm) => {
    const settings = normalizeSettings(settingsIn);
    const grids = (payload && payload.grids) || [];
    const warnings = [];
    const gridInfo = [];
    const all = [];

    // A heading next to a grid is only used as the class name if no other grid shares it.
    const headingCount = {};
    for (const g of grids) if (g.heading) headingCount[g.heading] = (headingCount[g.heading] || 0) + 1;

    for (const g of grids) {
      const rows = Array.isArray(g.rows) ? g.rows : [];
      const titles = {};
      for (const c of g.columns || []) if (c && c.field) titles[c.field] = String(c.title || '').replace(/<[^>]*>/g, '').trim();
      const { F, keys, overridden, ignoredOverrides } = detectFields(rows, titles, settings.fields);
      const info = { id: g.id, rowCount: rows.length, F, fields: fieldsTable(rows, titles, F, keys, overridden), problems: [] };
      gridInfo.push(info);
      for (const [role, f] of Object.entries(ignoredOverrides)) {
        info.problems.push(`Override ${role} = "${f}" isn't a field in this grid, so it was auto-detected instead.`);
      }
      if (!rows.length) { info.problems.push('No rows in this grid yet.'); continue; }
      if (!F.score && !F.percent) {
        info.problems.push(`Couldn't find a score column. Fields are: ${keys.join(', ')}. Set the score field in Options.`);
        continue;
      }
      const useHeading = g.heading && headingCount[g.heading] === 1;
      const gridLabel = useHeading ? g.heading : String(g.id || 'Grid').replace(/^grdAllAssScores_/, 'Grid ');
      info.classSource = F.cls ? `field "${F.cls}"` : useHeading ? `heading next to the grid ("${g.heading}")` : 'grid id (no class field found)';
      for (const rec of extractAssignments(rows, F, gridLabel, settings)) { rec.gridId = g.id; all.push(rec); }
    }

    // Terms
    const termVals = [...new Set(all.map(a => a.term).filter(Boolean))];
    const terms = orderTerms(termVals);
    let term = null, defaultTerm = null, recs = all;
    if (terms.length > 1) {
      defaultTerm = latestTerm(terms, all);
      term = selectedTerm === ALL_TERMS || terms.includes(selectedTerm) ? selectedTerm : defaultTerm;
      if (term !== ALL_TERMS) {
        recs = all.filter(a => a.term === term);
        const blank = all.filter(a => !a.term).length;
        if (blank) warnings.push(`${blank} row(s) have no term value and aren't included in "${term}". Pick "All terms" to include them.`);
      }
    }

    // Classes (matched against every class found, even ones with no rows in the selected term)
    const classNames = [...new Set(all.map(a => a.cls))];
    const ruleFor = Object.fromEntries(classNames.map(c => [c, matchClassRule(c, settings.rules)]));
    const classes = classNames.map(c => {
      const rs = recs.filter(a => a.cls === c);
      const res = computeClass(c, rs, ruleFor[c], settings);
      if (!rs.length) res.notes.unshift({ level: 'info', text: 'No assignments in the selected term.' });
      return res;
    });

    // Rules for classes you don't take are normal (the defaults cover several schedules), so an unused
    // rule is only a warning when some class here has no rule at all, or when an earlier rule took its class.
    const unused = settings.rules.filter(r => r && r.match && !classNames.some(c => ruleFor[c] === r));
    const noRule = classNames.filter(c => !ruleFor[c]);
    if (noRule.length) {
      warnings.push(`No rule matched ${noRule.join(', ')}, so ${noRule.length > 1 ? 'they use' : 'it uses'} total points. ` +
        'If a rule is meant for it, add a word from its PlusPortals name to that rule\'s "match" on the Rules page.' +
        (unused.length ? ` Rules not used here: ${unused.map(r => `${r.name} (${r.match})`).join(', ')}.` : ''));
    }
    for (const r of unused) {
      const taken = classNames.filter(c => wholeWordMatch(courseName(c), r.match));
      if (taken.length) {
        warnings.push(`Rule "${r.name}" matches ${taken.join(', ')}, but an earlier rule (${[...new Set(taken.map(c => ruleFor[c].name))].join(', ')}) ` +
          `took ${taken.length > 1 ? 'them' : 'it'}. Move "${r.name}" up on the Rules page if it's the right one.`);
      }
    }

    return { grids: gridInfo, classes, warnings, unusedRules: unused.map(r => r.name), terms, term, defaultTerm,
      rowCount: grids.reduce((t, g) => t + ((g.rows && g.rows.length) || 0), 0) };
  };

  // ---------- rules validation (options page) ----------
  const RULE_KEYS = ['name', 'match', 'weights', 'clobber', 'exclude', 'maxGrade', 'method'];
  const validateRules = rules => {
    const errors = [];
    if (!Array.isArray(rules)) return ['The rules must be a JSON array: [ { "name": ..., "match": ... }, ... ]'];
    rules.forEach((r, i) => {
      const at = `Rule ${i + 1}${r && r.name ? ` ("${r.name}")` : ''}`;
      if (!r || typeof r !== 'object' || Array.isArray(r)) { errors.push(`${at}: must be an object.`); return; }
      if (typeof r.name !== 'string' || !r.name.trim()) errors.push(`${at}: "name" must be a non-empty string.`);
      if (typeof r.match !== 'string' || !splitKw(r.match).length) errors.push(`${at}: "match" must be keywords like "Calc|Calculus".`);
      if (r.weights !== undefined) {
        if (!r.weights || typeof r.weights !== 'object' || Array.isArray(r.weights)) errors.push(`${at}: "weights" must be an object like { "Test": 50 }.`);
        else for (const [k, v] of Object.entries(r.weights)) {
          if (typeof v !== 'number' || !isFinite(v) || v < 0) errors.push(`${at}: weight "${k}" must be a number ≥ 0.`);
          if (!splitKw(k).length) errors.push(`${at}: empty weight name.`);
        }
      }
      if (r.clobber !== undefined && typeof r.clobber !== 'boolean' &&
        !(r.clobber && typeof r.clobber === 'object' && !Array.isArray(r.clobber))) errors.push(`${at}: "clobber" must be true/false.`);
      if (r.exclude !== undefined && typeof r.exclude !== 'string') errors.push(`${at}: "exclude" must be a string like "AP Predict|AP Score".`);
      if (r.maxGrade !== undefined && (typeof r.maxGrade !== 'number' || !isFinite(r.maxGrade))) errors.push(`${at}: "maxGrade" must be a number.`);
      if (r.method !== undefined && r.method !== 'points' && r.method !== 'percent') errors.push(`${at}: "method" must be "points" or "percent".`);
      for (const k of Object.keys(r)) if (!RULE_KEYS.includes(k)) errors.push(`${at}: unknown key "${k}" (allowed: ${RULE_KEYS.join(', ')}).`);
    });
    return errors;
  };

  return {
    isNum, num, round2, parseScore, parseDate, ROLES, ROLE_NAMES, detectFields, fieldsTable,
    splitKw, wordStartMatch, wholeWordMatch, courseName, matchClassRule, matchCategory,
    roundQLS, letterFor, extractAssignments, computeClass, orderTerms, latestTerm,
    compute, validateRules, ALL_TERMS,
  };
});
