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
    { ClassName: 'Spanish 3', Category: 'Essay', AssignmentName: 'E1', Score: '45/50' },
    { ClassName: 'Spanish 3', Category: 'Essay', AssignmentName: 'E2', Score: '', Percent: '80' },
  ] }] }, defaultSettings());
  const e = cls(out, 'Spanish 3');
  // 45/50 + 80/100 = 125/150
  near(e.exact, 125 / 150 * 100);
});

test('missing counts as 0; excused / blank are skipped', () => {
  const rows = [
    ['Spanish 3', 'Essay', 'A', 10, 10],
    ['Spanish 3', 'Essay', 'B', 'M', 10],
    ['Spanish 3', 'Essay', 'C', 'EX', 10],
    ['Spanish 3', 'Essay', 'D', '', 10],
    ['Spanish 3', 'Essay', 'E', '0*', 10],
  ];
  const on = cls(run(rows), 'Spanish 3');
  near(on.exact, 10 / 30 * 100);
  assert.match(notes(on), /2 missing assignment\(s\) counted as 0/);
  assert.match(notes(on), /2 ungraded \/ excused/);

  const off = cls(run(rows, { ...defaultSettings(), missingAsZero: false }), 'Spanish 3');
  near(off.exact, 100);
  assert.match(notes(off), /2 missing assignment\(s\) left out/);
});

test('assignment weight multiplies points; weight 0 skips', () => {
  const out = C.compute({ grids: [{ id: 'g', columns: [], rows: [
    { ClassName: 'Spanish 3', Category: 'Essay', AssignmentName: 'A', Score: 5, MaxPoints: 10, Weight: 2 },
    { ClassName: 'Spanish 3', Category: 'Essay', AssignmentName: 'B', Score: 10, MaxPoints: 10, Weight: 1 },
    { ClassName: 'Spanish 3', Category: 'Essay', AssignmentName: 'C', Score: 0, MaxPoints: 10, Weight: 0 },
  ] }] }, defaultSettings());
  // (10 + 10) / (20 + 10)
  near(cls(out, 'Spanish 3').exact, 20 / 30 * 100);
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
    ['Spanish 3', 'Essays', 'E1', 18, 20],
    ['Spanish 3', 'Classwork', 'C1', 2, 10],
  ], { ...defaultSettings(), rules: [...DEFAULT_RULES, { name: 'Spanish 3', match: 'Spanish' }] }), 'Spanish 3');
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
  assert.equal(C.matchClassRule('Spanish 3', DEFAULT_RULES), null);
});

test('unused rules are a quiet note; a class with no rule is a warning that lists the unused rules', () => {
  const ok = run([['IB English HL', 'Essays', 'E1', 18, 20]]);
  assert.deepEqual(ok.warnings, []);
  assert.ok(ok.unusedRules.includes('AP Physics 1'));

  const miss = run([['IB English HL', 'Essays', 'E1', 18, 20], ['AP Physics Mech', 'Tests', 'T1', 9, 10], ['Spanish 3', 'Quizzes', 'Q', 1, 1]]);
  assert.equal(miss.warnings.length, 1);
  assert.match(miss.warnings[0], /^No rule matched Spanish 3, so it uses total points..*Rules not used here: AP Calculus BC \(Calc\|Calculus\)/);
});

test('a rule whose class was taken by an earlier rule is called out', () => {
  const rules = [{ name: 'Any Physics', match: 'Phys' }, { name: 'Physics C', match: 'PhysCMe' }];
  const out = C.compute(grid([['AP PhysCMe (E) 0397/01', 'Tests', 'T1', 9, 10]]), { rules });
  assert.equal(out.classes[0].rule, 'Any Physics');
  assert.match(out.warnings[0], /Rule "Physics C" matches AP PhysCMe \(E\) 0397\/01, but an earlier rule \(Any Physics\) took it\./);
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
    ['Spanish 3', 'Essays', 'E1', 18, 20, { Term: 'S1', Due: '2026-10-01' }],
    ['Spanish 3', 'Essays', 'E2', '', 20, { Term: 'S2', Due: '2027-01-20' }],
  ];
  let out = run(rows);
  assert.deepEqual(out.terms, ['S1', 'S2']);
  assert.equal(out.term, 'S1'); // S2 has nothing graded yet
  rows[1][3] = 10;
  out = run(rows);
  assert.equal(out.term, 'S2');
  near(cls(out, 'Spanish 3').exact, 50);
  out = run(rows, defaultSettings(), 'S1');
  near(cls(out, 'Spanish 3').exact, 90);
  out = run(rows, defaultSettings(), C.ALL_TERMS);
  near(cls(out, 'Spanish 3').exact, 70);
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

// ---------------- the real PlusPortals shape (field, class and category names from a live grid; scores made up) ----------------
test('real PlusPortals grid: detection, class rules and category weights', () => {
  const columns = [['SectionName', 'Class'], ['Description', 'Description'], ['Category', 'Category'], ['ActivityDate', 'Date'],
    ['Score', 'Score'], ['PossiblePoints', 'Possible Points'], ['Average', 'Average'], ['Note', 'Note'],
    ['MpShortName', 'Marking Period'], ['MpId', 'Marking Period']].map(([field, title]) => ({ field, title }));
  const row = (cls, cat, desc, score, possible) => ({ Id: 0, Title: '', Description: desc, Category: cat, SectionId: 24452,
    SectionName: cls, ActivityDate: '2026-12-10T08:00:00.000Z', PossiblePoints: possible, Score: score,
    Average: score === 'Exempt' ? '-' : '88.00%', Note: '', ShortName: desc, MpId: 170, MpShortName: 'Sem' });
  const rows = [
    row('Fund Art (A) 0519/03', 'Daily Engagement', '12/10 DE', '3.00', '3.00'),
    row('Fund Art (A) 0519/03', 'Classwork', 'Storyline Self Portrait Guide', '90.00', '100.00'),
    row('IB Eng HL1 (D) 0115/02', 'Assignments', 'Essay draft', '18.00', '20.00'),
    row('IB Env HL1 (H) 0330/02', 'Tests and Quizzes', 'Unit test', '80.00', '100.00'),
    row('IB Env HL1 (H) 0330/02', 'Homework/Classwork', 'Reading', 'Exempt', '10.00'),
    row('AP Stat (G) 0214/02', 'Tests/Projects', 'Test 1', '45.00', '50.00'),
    row('AP Calc BC (B) 0213/02', 'Quizzes', 'Quiz 1', '9.00', '10.00'),
    row('IBDTechSL1 (F) 0357/01', 'assessments and projects', 'Criterion A', '20.00', '24.00'),
    row('IBDTechSL1 (F) 0357/01', 'Attndance', 'This is an attendance column.', '27.00', '28.00'),
    row('AP Phys 1 (C) 0343/01', 'Practical Work', 'Density Lab', '20.00', '20.00'),
    row('AP Phys 1 (C) 0343/01', 'AP PG', 'Forces Test AP PG', '5.00', '0.00'),
    row('AP Phys 1 (C) 0343/01', 'Tests & Quizzes', 'Forces Test', '40.00', '50.00'),
  ];
  const out = C.compute({ grids: [{ id: 'grdAllAssScores_24452', columns, rows }] }, defaultSettings());

  assert.deepEqual(out.grids[0].F, { max: 'PossiblePoints', score: 'Score', category: 'Category', term: 'MpShortName',
    date: 'ActivityDate', cls: 'SectionName', name: 'Description' });
  assert.deepEqual(out.terms, ['Sem']);
  assert.deepEqual(out.warnings, []); // every class has a rule; rules for other schedules are just listed
  assert.deepEqual(out.unusedRules, ['AP Physics C: E&M', 'AP Chemistry', 'Psychology', 'English 3 Honors']);
  const rule = Object.fromEntries(out.classes.map(c => [c.label, c.rule]));
  assert.deepEqual(rule, {
    'Fund Art (A) 0519/03': 'Fundamentals of Art', 'IB Eng HL1 (D) 0115/02': 'IB English HL', 'IB Env HL1 (H) 0330/02': 'IB ESS',
    'AP Stat (G) 0214/02': 'Statistics', 'AP Calc BC (B) 0213/02': 'AP Calculus BC',
    'IBDTechSL1 (F) 0357/01': 'IB Design Technology', 'AP Phys 1 (C) 0343/01': 'AP Physics 1' });

  const keyOf = (cls, cat) => out.classes.find(c => c.label === cls).rows.find(r => r.members.some(m => m.category === cat)).key;
  assert.equal(keyOf('Fund Art (A) 0519/03', 'Daily Engagement'), 'Engage|Daily');
  assert.equal(keyOf('Fund Art (A) 0519/03', 'Classwork'), 'Project|Classwork');
  assert.equal(keyOf('IB Env HL1 (H) 0330/02', 'Tests and Quizzes'), 'Test|Exam');
  assert.equal(keyOf('IB Env HL1 (H) 0330/02', 'Homework/Classwork'), 'Assignment|Homework|HW');
  assert.equal(keyOf('AP Stat (G) 0214/02', 'Tests/Projects'), 'Test');
  assert.equal(keyOf('IBDTechSL1 (F) 0357/01', 'Attndance'), '*');
  assert.equal(keyOf('AP Phys 1 (C) 0343/01', 'Practical Work'), 'Lab|Practical');
  assert.equal(keyOf('AP Phys 1 (C) 0343/01', 'Tests & Quizzes'), 'Test');

  const phys = out.classes.find(c => c.label === 'AP Phys 1 (C) 0343/01');
  assert.match(notes(phys), /Excluded.*"Forces Test AP PG" \[AP PG\]/);
  near(phys.exact, (30 * 100 + 45 * 80) / 75);
  const ess = out.classes.find(c => c.label === 'IB Env HL1 (H) 0330/02');
  assert.match(notes(ess), /1 ungraded \/ excused/); // "Exempt"
  near(out.classes.find(c => c.label === 'IBDTechSL1 (F) 0357/01').exact, 47 / 52 * 100);
});

// ---------------- stored settings keep the weight order ----------------
test('rules saved as JSON text keep their weight order; old object saves are flagged', () => {
  const { readStoredSettings } = require('../extension/defaults.js');
  const rules = [{ name: 'X', match: 'X', weights: { 'Final': 15, 'Exam': 85 } }];
  const fresh = readStoredSettings({ rulesJson: JSON.stringify(rules), missingAsZero: false });
  assert.deepEqual(Object.keys(fresh.rules[0].weights), ['Final', 'Exam']);
  assert.equal(fresh.orderLost, false);
  assert.equal(fresh.missingAsZero, false);
  assert.equal(C.matchCategory('Final Exam', fresh.rules[0].weights).key, 'Final');

  // What chrome.storage hands back for an object: keys sorted, so "Exam" now wins for "Final Exam"
  const sorted = readStoredSettings({ rules: [{ name: 'X', match: 'X', weights: { 'Exam': 85, 'Final': 15 } }] });
  assert.equal(sorted.orderLost, true);
  assert.equal(C.matchCategory('Final Exam', sorted.rules[0].weights).key, 'Exam');

  assert.deepEqual(readStoredSettings(undefined).rules, DEFAULT_RULES);
  assert.deepEqual(readStoredSettings({ rulesJson: 'not json' }).rules, DEFAULT_RULES);
});

// ---------------- AP Physics C, AP Chemistry, English 3 Honors ----------------
test('new syllabi: class names go to the right rule without clashing', () => {
  const ruleFor = n => (C.matchClassRule(n, DEFAULT_RULES) || {}).name;
  assert.equal(ruleFor('AP Phys C (D) 0345/01'), 'AP Physics C: E&M');
  assert.equal(ruleFor('AP Physics C: E&M'), 'AP Physics C: E&M');
  assert.equal(ruleFor('AP PhysC E&M (A) 0346/01'), 'AP Physics C: E&M');
  assert.equal(ruleFor('AP Phys 1 (C) 0343/01'), 'AP Physics 1'); // the "(C)" section letter isn't "Phys C"
  assert.equal(ruleFor('AP Chem (E) 0350/01'), 'AP Chemistry');
  assert.equal(ruleFor('AP Chemistry'), 'AP Chemistry');
  assert.equal(ruleFor('Eng 3 H (B) 0120/01'), 'English 3 Honors');
  assert.equal(ruleFor('English 3 Honors'), 'English 3 Honors');
  assert.equal(ruleFor('IB Eng HL1 (D) 0115/02'), 'IB English HL');
});

test('new syllabi: categories map to the syllabus weights', () => {
  const w = n => DEFAULT_RULES.find(r => r.name === n).weights;
  const key = (n, cat) => (C.matchCategory(cat, w(n)) || {}).key;
  assert.equal(key('AP Physics C: E&M', 'Final Exam'), 'Final');
  assert.equal(key('AP Physics C: E&M', 'Exams'), 'Exam|Test');
  assert.equal(key('AP Physics C: E&M', 'Quizzes'), 'Quiz');
  assert.equal(key('AP Physics C: E&M', 'Participation'), 'Engage|Daily|Participation');
  assert.equal(key('AP Physics C: E&M', 'Problem Sets'), 'Homework|HW|Problem');
  assert.equal(key('AP Physics C: E&M', 'Labs'), 'Lab|Practical');
  assert.equal(key('AP Chemistry', 'Final Exam'), 'Final');
  assert.equal(key('AP Chemistry', 'Classwork/Homework'), 'Classwork|Homework|HW');
  assert.equal(key('AP Chemistry', 'Tests and Quizzes'), 'Test|Quiz|Exam');
  assert.equal(key('AP Chemistry', 'Labs/Projects'), 'Lab|Project');
  assert.equal(key('AP Chemistry', 'Pre-labs'), 'Lab|Project');
  assert.equal(key('English 3 Honors', 'Daily Engagement'), 'Engage|Daily');
  assert.equal(key('English 3 Honors', 'Classwork'), 'Classwork');
  for (const n of ['AP Physics C: E&M', 'AP Chemistry', 'English 3 Honors']) {
    assert.equal(Object.values(w(n)).reduce((a, b) => a + b, 0), 100, n);
  }
});

test('AP Chemistry semester 2 (no final) matches the syllabus percentages', () => {
  const c = cls(run([
    ['AP Chem (E) 0350/01', 'Homework/Classwork', 'HW 1', 10, 10],
    ['AP Chem (E) 0350/01', 'Daily Engagement', 'DE', 5, 5],
    ['AP Chem (E) 0350/01', 'Tests', 'Unit 1 Test', 45, 50],
    ['AP Chem (E) 0350/01', 'Labs', 'Titration', 18, 20],
  ]), 'AP Chem (E) 0350/01');
  const share = k => C.round2(c.rows.find(r => r.key === k).share);
  // Syllabus: "Homework and Daily engagement will be 5.9%, tests/quizzes will be 64.7%, and labs will be 23.5%"
  assert.equal(Math.round(share('Classwork|Homework|HW') * 10) / 10, 5.9);
  assert.equal(Math.round(share('Engage|Daily') * 10) / 10, 5.9);
  assert.equal(Math.round(share('Test|Quiz|Exam') * 10) / 10, 64.7);
  assert.equal(Math.round(share('Lab|Project') * 10) / 10, 23.5);
});

// ---------------- squeezed PlusPortals class names (from a second student's schedule) ----------------
test('squeezed class names: case and digit changes count as word breaks', () => {
  const ruleFor = n => (C.matchClassRule(n, DEFAULT_RULES) || {}).name;
  assert.deepEqual(['AP Stat (C) 0214/01', 'IBDTechHL1 (F) 0359/01', 'AP Calc BC (D) 0213/01', 'Fund Art (A) 0519/03',
    'AP PhysCMe (E) 0397/01', 'Eng 3H (B) 0178/02', 'AP Chem (G) 0310/01'].map(ruleFor),
  ['Statistics', 'IB Design Technology', 'AP Calculus BC', 'Fundamentals of Art', 'AP Physics C: E&M', 'English 3 Honors', 'AP Chemistry']);
  assert.equal(ruleFor('IBDTechSL1 (F) 0357/01'), 'IB Design Technology');
  // still whole words: no break inside a run of lowercase letters or capitals
  assert.equal(C.wholeWordMatch('AP Calculus BC', 'Calc'), false);
  assert.equal(C.wholeWordMatch('Artificial Intelligence', 'Art'), false);
  assert.equal(C.wholeWordMatch('IBDTechHL1', 'DTech'), false);
  assert.equal(C.wholeWordMatch('AP PhysCMe', 'PhysC'), false);
  assert.equal(C.wholeWordMatch('AP PhysCMe', 'Phys'), true);
  assert.equal(C.wholeWordMatch('Eng 3H', 'Eng 3'), true);
  assert.equal(C.wholeWordMatch('IB Eng HL1', 'Eng 3'), false);
});

// ---------------- average-of-percentages method ----------------
test('percent method averages assignment percentages within each category', () => {
  const rows = [
    ['AP Calculus BC', 'Tests', 'T1', 90, 100],   // 90%
    ['AP Calculus BC', 'Tests', 'T2', 5, 10],     // 50%
    ['AP Calculus BC', 'Quizzes', 'Q1', 8, 10],   // 80%
  ];
  const pts = cls(run(rows), 'AP Calculus BC');
  near(pts.rows.find(r => r.key === 'Test').pct, 95 / 110 * 100);        // total points
  const avg = cls(run(rows, { ...defaultSettings(), method: 'percent' }), 'AP Calculus BC');
  assert.equal(avg.method, 'percent');
  near(avg.rows.find(r => r.key === 'Test').pct, 70);                    // (90 + 50) / 2
  near(avg.exact, (50 * 70 + 30 * 80) / 80);
  assert.match(notes(avg), /average of each assignment's %/);
});

test('percent method: total-points classes average every assignment; 0-point items are skipped', () => {
  const rows = [
    ['Spanish 3', 'Essays', 'E1', 18, 20],   // 90%
    ['Spanish 3', 'Essays', 'E2', 1, 2],     // 50%
    ['Spanish 3', 'Bonus', 'B', 3, 0],       // no %
  ];
  const e = cls(run(rows, { ...defaultSettings(), method: 'percent' }), 'Spanish 3');
  near(e.exact, 70);
  assert.match(notes(e), /averaging every assignment's %/);
  assert.match(notes(e), /1 assignment\(s\) worth 0 points/);
});

test('a rule can set its own method; the clobber uses that method for the final', () => {
  const rules = DEFAULT_RULES.map(r => (r.name === 'AP Calculus BC' ? { ...r, method: 'percent' } : r));
  const out = run([
    ['AP Calculus BC', 'Tests', 'T1', 60, 100],      // 60%
    ['AP Calculus BC', 'Final Exam', 'F1', 45, 50],  // 90%
    ['AP Calculus BC', 'Final Exam', 'F2', 5, 10],   // 50%  -> final avg 70% (points would be 83.3%)
    ['AP Statistics', 'Tests', 'T1', 9, 10],
    ['AP Statistics', 'Tests', 'T2', 50, 100],
  ], { ...defaultSettings(), rules });
  const calc = cls(out, 'AP Calculus BC');
  assert.equal(calc.method, 'percent');
  assert.match(notes(calc), /final exam 70% replaced lowest test "T1"/);
  assert.match(notes(calc), /set in this class's rule/);
  const stat = cls(out, 'AP Statistics');
  assert.equal(stat.method, 'points');
  near(stat.rows.find(r => r.key === 'Test').pct, 59 / 110 * 100);
  assert.equal(C.validateRules([{ name: 'X', match: 'X', method: 'average' }]).length, 1);
});

// ---------------- saved rules that are just an older built-in copy ----------------
test('saved copies of older built-in rules switch to the current built-in rules', () => {
  const { readStoredSettings, sameAsDefaults } = require('../extension/defaults.js');
  const fs = require('node:fs');
  const path = require('node:path');
  // the first version's built-in rules, saved the old way (keys sorted, as chrome.storage returns them)
  const sortKeys = v => (Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object'
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeys(v[k])])) : v);
  const v1 = [{ name: 'AP Calculus BC', match: 'Calc|Calculus', weights: { Final: 15, 'Engage|Daily': 5, Quiz: 30, Test: 50 }, clobber: true },
    { name: 'Statistics', match: 'Stat|Stats|Statistics', weights: { Final: 15, 'Engage|Daily': 5, Quiz: 30, Test: 50 } },
    { name: 'AP Physics 1', match: 'Physics', weights: { Final: 15, 'Engage|Daily': 5, Lab: 30, 'Homework|HW': 5, Test: 45 }, exclude: 'AP Predict|Predicted|AP Score' },
    { name: 'IB ESS', match: 'ESS|Environmental', weights: { Final: 15, 'Engage|Daily': 5, 'Lab|IA|Internal': 30, 'Test|Exam': 40, 'Assignment|Homework|HW': 15 } },
    { name: 'IB Design Technology', match: 'Design|DT|DTech|Detech', weights: { Final: 15, '*': 85 } },
    { name: 'Fundamentals of Art', match: 'Art', weights: { Final: 15, 'Engage|Daily': 5, Project: 80 }, maxGrade: 100 },
    { name: 'IB English HL', match: 'English' }];
  const old = readStoredSettings({ rules: sortKeys(v1), missingAsZero: true });
  assert.equal(old.source, 'upgraded');
  assert.deepEqual(old.rules, DEFAULT_RULES);
  assert.equal(old.orderLost, false);

  const edited = JSON.parse(JSON.stringify(DEFAULT_RULES));
  edited[0].weights.Test = 49;
  const mine = readStoredSettings({ rulesJson: JSON.stringify(edited) });
  assert.equal(mine.source, 'saved');
  assert.equal(mine.rules[0].weights.Test, 49);

  assert.equal(readStoredSettings({ useDefaults: true, method: 'percent' }).source, 'defaults');
  assert.equal(readStoredSettings({ useDefaults: true, method: 'percent' }).method, 'percent');
  assert.equal(readStoredSettings({ rulesJson: JSON.stringify(DEFAULT_RULES) }).source, 'defaults');
  assert.ok(sameAsDefaults(sortKeys(DEFAULT_RULES)));
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'extension', 'defaults.js')));
});

// ---------------- every class name from the portal, with any period letter ----------------
test('portal class names match the same rule whatever the period letter', () => {
  const ruleFor = n => (C.matchClassRule(n, DEFAULT_RULES) || {}).name || null;
  const expect = {
    'Fund Art': 'Fundamentals of Art', 'IB Eng HL1': 'IB English HL', 'IB Env HL1': 'IB ESS',
    'IBDTechSL1': 'IB Design Technology', 'AP Calc BC': 'AP Calculus BC', 'AP Phys 1': 'AP Physics 1', 'AP Stat': 'Statistics',
    'RoboticsIS': null, 'Sci Olympi': null, 'Advisory11': null, 'College 11': null, // no syllabus: total points if graded
  };
  for (const [course, rule] of Object.entries(expect)) {
    for (const period of ['A', 'C', 'D', 'X']) assert.equal(ruleFor(`${course} (${period}) 0213/02`), rule, `${course} (${period})`);
  }
  assert.equal(C.courseName('AP Calc BC (B) 0213/02'), 'AP Calc BC');
  assert.equal(C.courseName('Sci Olympi (X) 1312/02'), 'Sci Olympi');
  assert.equal(C.courseName('Calculus'), 'Calculus');
  // a period letter never counts as part of the name
  assert.equal(ruleFor('AP Phys 1 (C) 0343/01'), 'AP Physics 1');
  assert.equal(C.matchClassRule('Lab (DT) 0100/01', [{ name: 'DT', match: 'DT' }]), null);
});

test('IB English HL uses its syllabus weights with the real categories', () => {
  const e = cls(run([
    ['IB Eng HL1 (D) 0115/02', 'Daily Engagement', '12/10 DE', 1, 1],
    ['IB Eng HL1 (D) 0115/02', 'Assignments', 'Gwendolyn Brooks Homage', 46, 50],
    ['IB Eng HL1 (D) 0115/02', 'Assignments', 'HL Reading Goal Check-In', 5, 5],
  ]), 'IB Eng HL1 (D) 0115/02');
  assert.equal(e.rule, 'IB English HL');
  assert.equal(e.mode, 'weighted');
  near(e.exact, (5 * 100 + 80 * (51 / 55 * 100)) / 85);
  assert.match(notes(e), /No grades yet: Final \(15\)/);
});

// ---------------- Psychology (AP or regular) ----------------
test('Psychology matches any psych class and maps the syllabus categories', () => {
  const ruleFor = n => (C.matchClassRule(n, DEFAULT_RULES) || {}).name || null;
  for (const n of ['AP Psych (A) 0410/01', 'Psychology (C) 0411/02', 'Psych 1 (D) 0412/01', 'APPsych (B) 0413/01', 'AP Psy (E) 0414/01', 'AP Psychology'])
    assert.equal(ruleFor(n), 'Psychology', n);
  assert.equal(ruleFor('AP Phys 1 (C) 0343/01'), 'AP Physics 1');
  const w = DEFAULT_RULES.find(r => r.name === 'Psychology').weights;
  assert.equal(Object.values(w).reduce((x, y) => x + y, 0), 100);
  const key = cat => (C.matchCategory(cat, w) || {}).key;
  assert.equal(key('Final Exam'), 'Final');
  assert.equal(key('Engagement'), 'Engage|Daily');
  assert.equal(key('Projects/Quizzes/Tests/Essays'), 'Project|Quiz|Test|Essay|Exam');
  assert.equal(key('Unit Test'), 'Project|Quiz|Test|Essay|Exam');
  assert.equal(key('HW/CW/Notes'), 'HW|CW|Homework|Classwork|Note');
  assert.equal(key('Notes'), 'HW|CW|Homework|Classwork|Note');
  const p = cls(run([
    ['AP Psych (A) 0410/01', 'Engagement', 'DE', 5, 5],
    ['AP Psych (A) 0410/01', 'Projects/Quizzes/Tests/Essays', 'Unit 1 Test', 40, 50],
    ['AP Psych (A) 0410/01', 'HW/CW/Notes', 'Ch 1 notes', 9, 10],
  ]), 'AP Psych (A) 0410/01');
  near(p.exact, (5 * 100 + 70 * 80 + 10 * 90) / 85);
});
