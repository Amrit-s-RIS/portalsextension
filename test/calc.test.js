// Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../extension/calc.js');
const { DEFAULT_RULES, defaultSettings } = require('../extension/defaults.js');

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

// Build a payload with one grid; each row is [class, category, name, score, max]
const grid = (rows, extra = {}) => ({
  grids: [{
    id: 'grdAllAssScores_1',
    columns: [],
    rows: rows.map(([cls, cat, name, score, max, more]) =>
      ({ ClassName: cls, Category: cat, AssignmentName: name, Score: score, MaxPoints: max, ...more })),
    ...extra,
  }],
});
const run = (rows, settings = defaultSettings(), term) => C.compute(grid(rows), settings, term);
const cls = (out, name) => out.classes.find(c => c.label === name);
const notes = c => c.notes.map(n => n.text).join('\n');

// ---------------- score parsing ----------------
test('score formats', () => {
  assert.deepEqual(C.parseScore(45), { n: 45 });
  assert.deepEqual(C.parseScore('45'), { n: 45 });
  assert.deepEqual(C.parseScore(' 45 / 50 '), { n: 45, d: 50 });
  assert.deepEqual(C.parseScore('9.5/10'), { n: 9.5, d: 10 });
  for (const m of ['M', 'm', 'Missing', 'MISSING', '0*']) assert.deepEqual(C.parseScore(m), { missing: true }, m);
  for (const s of [null, undefined, '', '  ', 'EX', 'NG', 'Excused', 'I', NaN]) assert.equal(C.parseScore(s), null, String(s));
});

test('fraction score supplies its own possible points; % column is a fallback', () => {
  const out = C.compute({ grids: [{ id: 'g', columns: [], rows: [
    { ClassName: 'IB English HL', Category: 'Essay', AssignmentName: 'E1', Score: '45/50' },
    { ClassName: 'IB English HL', Category: 'Essay', AssignmentName: 'E2', Score: '', Percent: '80' },
  ] }] }, defaultSettings());
  const e = cls(out, 'IB English HL');
  // 45/50 + 80/100 = 125/150
  near(e.exact, 125 / 150 * 100);
});

test('missing counts as 0; excused / blank are skipped', () => {
  const rows = [
    ['IB English HL', 'Essay', 'A', 10, 10],
    ['IB English HL', 'Essay', 'B', 'M', 10],
    ['IB English HL', 'Essay', 'C', 'EX', 10],
    ['IB English HL', 'Essay', 'D', '', 10],
    ['IB English HL', 'Essay', 'E', '0*', 10],
  ];
  const on = cls(run(rows), 'IB English HL');
  near(on.exact, 10 / 30 * 100);
  assert.match(notes(on), /2 missing assignment\(s\) counted as 0/);
  assert.match(notes(on), /2 ungraded \/ excused/);

  const off = cls(run(rows, { ...defaultSettings(), missingAsZero: false }), 'IB English HL');
  near(off.exact, 100);
  assert.match(notes(off), /2 missing assignment\(s\) left out/);
});

test('assignment weight multiplies points; weight 0 skips', () => {
  const out = C.compute({ grids: [{ id: 'g', columns: [], rows: [
    { ClassName: 'IB English HL', Category: 'Essay', AssignmentName: 'A', Score: 5, MaxPoints: 10, Weight: 2 },
    { ClassName: 'IB English HL', Category: 'Essay', AssignmentName: 'B', Score: 10, MaxPoints: 10, Weight: 1 },
    { ClassName: 'IB English HL', Category: 'Essay', AssignmentName: 'C', Score: 0, MaxPoints: 10, Weight: 0 },
  ] }] }, defaultSettings());
  // (10 + 10) / (20 + 10)
  near(cls(out, 'IB English HL').exact, 20 / 30 * 100);
});

// ---------------- weighting ----------------
test('categories that map to the same weight are pooled before weighting', () => {
  // Physics: "Homework" and "HW Checks" both map to "Homework|HW"
  const out = run([
    ['AP Physics 1', 'Homework', 'h1', 10, 10],
    ['AP Physics 1', 'HW Checks', 'h2', 0, 30],
    ['AP Physics 1', 'Tests', 't1', 90, 100],
  ]);
  const p = cls(out, 'AP Physics 1');
  const hw = p.rows.find(r => r.key === 'Homework|HW');
  assert.equal(hw.n, 2);
  near(hw.pct, 25); // 10/40, not the average of 100% and 0%
  // Only HW (5) and Test (45) graded: renormalized by 50
  near(p.exact, (5 * 25 + 45 * 90) / 50);
});

test('empty categories are dropped and the rest renormalized, with a note', () => {
  const out = run([
    ['AP Calculus BC', 'Quizzes', 'q1', 8, 10],
    ['AP Calculus BC', 'Tests', 't1', 90, 100],
    ['AP Calculus BC', 'Final Exam', 'Final', '', 100],
  ]);
  const c = cls(out, 'AP Calculus BC');
  near(c.exact, (30 * 80 + 50 * 90) / 80);
  assert.match(notes(c), /No grades yet: Final \(15\), Engage\|Daily \(5\)/);
  assert.match(notes(c), /renormalized by their total \(80\)/);
});

test('catch-all takes categories nothing else matched', () => {
  const out = run([
    ['IB Design Technology', 'Final Project', 'fp', 90, 100],
    ['IB Design Technology', 'Design Folio', 'd1', 40, 50],
    ['IB Design Technology', 'Classwork', 'c1', 10, 10],
  ]);
  const d = cls(out, 'IB Design Technology');
  const star = d.rows.find(r => r.key === '*');
  assert.deepEqual(star.members.map(m => m.category), ['Design Folio', 'Classwork']);
  assert.deepEqual(star.members.map(m => m.how), ['catch-all', 'catch-all']);
  near(d.exact, (15 * 90 + 85 * (50 / 60 * 100)) / 100);
});

test('without a catch-all, unmatched categories are left out and warned', () => {
  const out = run([
    ['AP Calculus BC', 'Tests', 't1', 90, 100],
    ['AP Calculus BC', 'Extra Stuff', 'x', 0, 100],
  ]);
  const c = cls(out, 'AP Calculus BC');
  near(c.exact, 90);
  assert.match(notes(c), /Not in the weighted grade \(no weight matches\): Extra Stuff/);
  assert.ok(c.rows.find(r => r.key === 'Extra Stuff' && r.unmatched));
});

test('ESS weights add to 105 and are renormalized, with an assumption note', () => {
  const out = run([
    ['IB ESS', 'Final Exam', 'f', 100, 100],
    ['IB ESS', 'Engagement', 'e', 100, 100],
    ['IB ESS', 'Labs', 'l', 50, 100],
    ['IB ESS', 'Exams', 'x', 80, 100],
    ['IB ESS', 'Assignments', 'a', 100, 100],
  ]);
  const e = cls(out, 'IB ESS');
  near(e.exact, (15 * 100 + 5 * 100 + 30 * 50 + 40 * 80 + 15 * 100) / 105);
  assert.match(notes(e), /add up to 105/);
  assert.match(notes(e), /Assumption/);
});

test('exclusions drop assignments by name or category and list them', () => {
  const out = run([
    ['AP Physics 1', 'Tests', 'Unit 1 Test', 80, 100],
    ['AP Physics 1', 'Tests', 'AP Predicted Grade', 3, 5],
    ['AP Physics 1', 'AP Score', 'Practice exam', 2, 5],
    ['AP Physics 1', 'Labs', 'Materials lab', 9, 10],
  ]);
  const p = cls(out, 'AP Physics 1');
  near(p.exact, (30 * 90 + 45 * 80) / 75);
  assert.match(notes(p), /Excluded.*"AP Predicted Grade".*"Practice exam"/);
  assert.doesNotMatch(notes(p), /Materials lab/);
});

test('clobber replaces the lowest test when the final is higher (tests only)', () => {
  const out = run([
    ['AP Calculus BC', 'Tests', 'Unit 1 Test', 60, 100],
    ['AP Calculus BC', 'Tests', 'Unit 2 Test', 45, 50], // 90%
    ['AP Calculus BC', 'Quizzes', 'Quiz 1', 2, 10],     // 20%, quizzes are never clobbered
    ['AP Calculus BC', 'Final Exam', 'Final', 85, 100],
  ]);
  const c = cls(out, 'AP Calculus BC');
  const test = c.rows.find(r => r.key === 'Test');
  near(test.earned, 85 + 45);
  near(test.pct, 130 / 150 * 100);
  near(c.rows.find(r => r.key === 'Quiz').pct, 20);
  assert.match(notes(c), /Clobber applied: final exam 85% replaced lowest test "Unit 1 Test"/);
  near(c.exact, (15 * 85 + 30 * 20 + 50 * (130 / 150 * 100)) / 95);
});

test('clobber does nothing when the final is not higher, or not graded yet', () => {
  const lower = cls(run([
    ['AP Calculus BC', 'Tests', 'Unit 1 Test', 70, 100],
    ['AP Calculus BC', 'Final Exam', 'Final', 65, 100],
  ]), 'AP Calculus BC');
  near(lower.rows.find(r => r.key === 'Test').pct, 70);
  assert.match(notes(lower), /Clobber not applied/);

  const none = cls(run([
    ['AP Calculus BC', 'Tests', 'Unit 1 Test', 70, 100],
    ['AP Calculus BC', 'Final Exam', 'Final', '', 100],
  ]), 'AP Calculus BC');
  near(none.exact, 70);
  assert.match(notes(none), /no final exam grade yet/);
});

test('Statistics uses the Calc weights without clobber', () => {
  const s = cls(run([
    ['AP Statistics', 'Tests', 'T1', 60, 100],
    ['AP Statistics', 'Final Exam', 'Final', 100, 100],
  ]), 'AP Statistics');
  assert.equal(s.rule, 'Statistics');
  near(s.exact, (15 * 100 + 50 * 60) / 65);
  assert.doesNotMatch(notes(s), /Clobber/);
});

test('maxGrade caps the class grade', () => {
  const a = cls(run([
    ['Fundamentals of Art', 'Projects', 'P1', 110, 100],
    ['Fundamentals of Art', 'Final Project', 'FP', 100, 100],
  ]), 'Fundamentals of Art');
  assert.equal(a.exact, 100);
  assert.equal(a.rounded, 100);
  assert.match(notes(a), /Capped at 100% \(was 108\.42/);
});

test('no syllabus weights falls back to total points', () => {
  const e = cls(run([
    ['IB English HL', 'Essays', 'E1', 18, 20],
    ['IB English HL', 'Classwork', 'C1', 2, 10],
  ]), 'IB English HL');
  assert.equal(e.mode, 'points');
  near(e.exact, 20 / 30 * 100);
  assert.match(notes(e), /No syllabus weights/);
});

// ---------------- rounding ----------------
test('QLS rounding and letters', () => {
  assert.equal(C.roundQLS(89.49), 89);
  assert.equal(C.letterFor(C.roundQLS(89.49)), 'B+');
  assert.equal(C.roundQLS(89.5), 90);
  assert.equal(C.letterFor(C.roundQLS(89.5)), 'A-');
  assert.equal(C.roundQLS(89.49999999999), 90); // float noise from 89.5
  const cases = { 97: 'A+', 96: 'A', 93: 'A', 92: 'A-', 90: 'A-', 87: 'B+', 83: 'B', 80: 'B-', 77: 'C+',
    73: 'C', 70: 'C-', 67: 'D+', 63: 'D', 60: 'D-', 59: 'F', 0: 'F', 100: 'A+' };
  for (const [n, l] of Object.entries(cases)) assert.equal(C.letterFor(+n), l, n);
});

// ---------------- matching edge cases ----------------
test('category matching: IA vs Material, Final Exam vs Exam, Final Project vs Project', () => {
  const ess = DEFAULT_RULES.find(r => r.name === 'IB ESS').weights;
  assert.equal(C.matchCategory('Material Science', ess), null);
  assert.equal(C.matchCategory('IA Draft', ess).key, 'Lab|IA|Internal');
  assert.equal(C.matchCategory('Internal Assessment', ess).key, 'Lab|IA|Internal');
  assert.equal(C.matchCategory('Final Exam', ess).key, 'Final');
  assert.equal(C.matchCategory('Unit Exam', ess).key, 'Test|Exam');
  const art = DEFAULT_RULES.find(r => r.name === 'Fundamentals of Art').weights;
  assert.equal(C.matchCategory('Final Project', art).key, 'Final');
  assert.equal(C.matchCategory('Classwork', art).key, 'Project|Classwork'); // Art's projects live in Classwork
  assert.equal(C.matchCategory('Class Projects', art).key, 'Project|Classwork');
  const calc = DEFAULT_RULES[0].weights;
  assert.equal(C.matchCategory('Tests', calc).key, 'Test');
  assert.equal(C.matchCategory('Daily Work', calc).key, 'Engage|Daily');
  assert.equal(C.matchCategory('Contests', calc), null); // "Test" isn't at a word start
});

test('exact category name beats keyword order', () => {
  const w = { 'Final': 10, 'Final Exam Review': 5, 'Exam': 85 };
  assert.deepEqual(C.matchCategory('final exam review', w), { key: 'Final Exam Review', how: 'exact' });
  assert.deepEqual(C.matchCategory('Final Exam', w), { key: 'Final', how: 'keyword' });
  assert.deepEqual(C.matchCategory('Daily', { 'Engage|Daily': 5 }), { key: 'Engage|Daily', how: 'exact' });
});

test('class matching: whole words, Stat vs Statistics', () => {
  assert.equal(C.wholeWordMatch('AP Statistics', 'Stat'), false);
  assert.equal(C.wholeWordMatch('AP Statistics', 'Stat|Stats|Statistics'), true);
  assert.equal(C.wholeWordMatch('AP Calculus BC', 'Calc'), false);
  assert.equal(C.matchClassRule('AP Calculus BC (2)', DEFAULT_RULES).name, 'AP Calculus BC');
  assert.equal(C.matchClassRule('Calc BC', DEFAULT_RULES).name, 'AP Calculus BC');
  assert.equal(C.matchClassRule('IB Environmental Systems & Societies SL', DEFAULT_RULES).name, 'IB ESS');
  assert.equal(C.matchClassRule('IB DT SL', DEFAULT_RULES).name, 'IB Design Technology');
  assert.equal(C.matchClassRule('Fundamentals of Art', DEFAULT_RULES).name, 'Fundamentals of Art');
  assert.equal(C.matchClassRule('Particle Physics', DEFAULT_RULES).name, 'AP Physics 1');
  assert.equal(C.matchClassRule('Artificial Intelligence', DEFAULT_RULES), null); // "Art" is not a whole word here
  assert.equal(C.matchClassRule('Chemistry', DEFAULT_RULES), null);
});

test('a rule that matches no class is reported with the class names found', () => {
  const out = run([['IB English HL', 'Essays', 'E1', 18, 20]]);
  assert.ok(out.warnings.some(w => /Rule "AP Physics 1" .* didn't match any class\. Classes found: IB English HL\./.test(w)));
});

test('exclude uses word-start matching', () => {
  assert.equal(C.wordStartMatch('AP Predicted Score', 'AP Predict'), true);
  assert.equal(C.wordStartMatch('SNAP Predict', 'AP Predict'), false);
});

// ---------------- field detection & terms ----------------
test('detects fields from names, titles and values, and honors overrides', () => {
  const rows = [
    { Course: 'AP Physics 1', Assignment: 'Lab 1', AssignmentType: 'Labs', PointsEarned: '9', PointsPossible: 10, MarkingPeriod: 'S1', DueDate: '2026-09-01' },
    { Course: 'AP Physics 1', Assignment: 'Quiz', AssignmentType: 'Tests', PointsEarned: 'EX', PointsPossible: 10, MarkingPeriod: 'S1', DueDate: '2026-09-02' },
  ];
  const { F } = C.detectFields(rows, {});
  assert.deepEqual(F, { score: 'PointsEarned', max: 'PointsPossible', category: 'AssignmentType', term: 'MarkingPeriod',
    date: 'DueDate', cls: 'Course', name: 'Assignment' });
  const titled = C.detectFields([{ c1: 'Calc', c2: 'Test 1', c3: '45/50' }], { c1: 'Class', c2: 'Assignment', c3: 'Score' }).F;
  assert.deepEqual(titled, { score: 'c3', cls: 'c1', name: 'c2' });
  const o = C.detectFields(rows, {}, { name: 'Course', cls: 'Assignment' }).F;
  assert.equal(o.name, 'Course');
  assert.equal(o.cls, 'Assignment');
});

test('term dropdown defaults to the latest term with graded work', () => {
  const rows = [
    ['IB English HL', 'Essays', 'E1', 18, 20, { Term: 'S1', Due: '2026-10-01' }],
    ['IB English HL', 'Essays', 'E2', '', 20, { Term: 'S2', Due: '2027-01-20' }],
  ];
  let out = run(rows);
  assert.deepEqual(out.terms, ['S1', 'S2']);
  assert.equal(out.term, 'S1'); // S2 has nothing graded yet
  rows[1][3] = 10;
  out = run(rows);
  assert.equal(out.term, 'S2');
  near(cls(out, 'IB English HL').exact, 50);
  out = run(rows, defaultSettings(), 'S1');
  near(cls(out, 'IB English HL').exact, 90);
  out = run(rows, defaultSettings(), C.ALL_TERMS);
  near(cls(out, 'IB English HL').exact, 70);
});

test('rules validation', () => {
  assert.deepEqual(C.validateRules(DEFAULT_RULES), []);
  assert.equal(C.validateRules({}).length, 1);
  const errs = C.validateRules([{ name: 'X', match: '', weights: { Test: '50' }, clobbr: true }]);
  assert.equal(errs.length, 3);
});

// ---------------- parity with the original console script ----------------
test('matches plusportals-grades.js on total points (same detection and parsing)', () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'plusportals-grades.js'), 'utf8');
  const shapes = [
    [{ field: 'CourseName', title: 'Course' }, { field: 'AssignmentName', title: 'Assignment' },
      { field: 'CategoryName', title: 'Category' }, { field: 'Score', title: 'Score' }, { field: 'MaxScore', title: 'Max' }],
    [{ field: 'c', title: 'Class' }, { field: 'n', title: 'Title' }, { field: 't', title: 'Type' }, { field: 's', title: 'Points' }],
  ];
  const grids = [
    { id: 'grdAllAssScores_11', columns: shapes[0], rows: [
      { CourseName: 'Chemistry', AssignmentName: 'Lab 1', CategoryName: 'Labs', Score: '8', MaxScore: 10 },
      { CourseName: 'Chemistry', AssignmentName: 'Lab 2', CategoryName: 'Labs', Score: 'M', MaxScore: 10 },
      { CourseName: 'Chemistry', AssignmentName: 'Test 1', CategoryName: 'Tests', Score: 'EX', MaxScore: 50 },
      { CourseName: 'Chemistry', AssignmentName: 'Test 2', CategoryName: 'Tests', Score: 41.5, MaxScore: 50 },
      { CourseName: 'History', AssignmentName: 'Essay', CategoryName: 'Essays', Score: '17', MaxScore: 20 },
    ] },
    { id: 'grdAllAssScores_12', columns: shapes[1], rows: [
      { c: 'Latin', n: 'Quiz 1', t: 'Quizzes', s: '9/10' },
      { c: 'Latin', n: 'Quiz 2', t: 'Quizzes', s: '0*' },
      { c: 'Latin', n: 'Quiz 3', t: 'Quizzes', s: 'NG' },
    ] },
  ];
  // Quiz 2 ("0*") has no max field, so both versions skip it.
  const els = grids.map(g => ({ id: g.id, g }));
  const $ = sel => {
    if (typeof sel === 'object') return { data: () => ({ columns: sel.g.columns, dataSource: { data: () => sel.g.rows } }) };
    return { toArray: () => els };
  };
  const quiet = new Proxy({}, { get: () => () => {} });
  const summary = vm.runInNewContext(src, { $, console: quiet, window: {} });
  const out = C.compute({ grids }, { rules: [], missingAsZero: true, fields: {} });
  assert.deepEqual(Object.keys(summary), out.classes.map(c => c.label));
  for (const c of out.classes) assert.equal(summary[c.label]['points %'], C.round2(c.exact), c.label);
});
