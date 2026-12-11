/* Minimal stand-ins for PlusPortals' jQuery + Kendo grid, with sample rows.
   Two grids use different field-name shapes so the auto-detection is exercised. */
(() => {
  'use strict';

  // ---- fake Kendo DataSource / Grid ----
  class DataSource {
    constructor(rows) { this._rows = rows; this._handlers = {}; }
    data() {
      // Kendo returns ObservableObjects: extra uid, methods, and toJSON()
      return this._rows.map((r, i) => Object.assign(Object.create({ toJSON() { const o = { ...this }; delete o.uid; return o; }, dirty: false }),
        { uid: `uid-${i}` }, r));
    }
    bind(ev, fn) { (this._handlers[ev] ||= []).push(fn); }
    setRows(rows) { this._rows = rows; (this._handlers.change || []).forEach(fn => fn({ sender: this })); }
  }
  class Grid {
    constructor(columns, rows) { this.columns = columns; this.dataSource = new DataSource(rows); }
  }

  // ---- fake jQuery: $(selector), $(element), .toArray(), .data('kendoGrid') ----
  const wrap = els => ({
    length: els.length,
    toArray: () => els.slice(),
    data: key => (key === 'kendoGrid' && els[0] ? els[0].__kendoGrid : undefined),
  });
  window.jQuery = window.$ = sel => wrap(typeof sel === 'string' ? [...document.querySelectorAll(sel)] : sel ? [sel] : []);

  // ---- sample data ----
  // Shape A: CourseName / AssignmentName / CategoryName / Score ("45/50" or number) / MaxScore / MarkingPeriod / DueDate
  const A = (course, cat, name, score, max, mp = 'S1', due = '2026-10-15') =>
    ({ CourseName: course, AssignmentName: name, CategoryName: cat, Score: score, MaxScore: max, MarkingPeriod: mp, DueDate: due, AssignmentId: 1000 + Math.floor(Math.random() * 9000) });
  const shapeA = [
    // AP Calculus BC: final 88% beats the lowest test (Unit 2, 70%) -> clobber
    A('AP Calculus BC', 'Tests', 'Unit 1 Test', '46/50', 50),
    A('AP Calculus BC', 'Tests', 'Unit 2 Test', 35, 50),
    A('AP Calculus BC', 'Tests', 'Unit 3 Test', 'EX', 50),
    A('AP Calculus BC', 'Quizzes', 'Quiz 1', 9, 10),
    A('AP Calculus BC', 'Quizzes', 'Quiz 2', 'M', 10),
    A('AP Calculus BC', 'Daily Work', 'Warm-ups wk 1-6', 28, 30),
    A('AP Calculus BC', 'Final Exam', 'Semester 1 Final', 88, 100, 'S1', '2026-12-16'),
    A('AP Calculus BC', 'Tests', 'Unit 5 Test', '', 50, 'S2', '2027-01-25'),
    // AP Statistics: same weights, no clobber, no final yet
    A('AP Statistics', 'Tests', 'Ch 1-3 Test', 41, 50),
    A('AP Statistics', 'Quizzes', 'Quiz 3.1', '0*', 10),
    A('AP Statistics', 'Quizzes', 'Quiz 3.2', 8, 10),
    A('AP Statistics', 'Engagement', 'Participation', 10, 10),
    A('AP Statistics', 'Final Exam', 'Semester 1 Final', '', 100, 'S1', '2026-12-17'),
    // AP Physics 1: HW + Homework pooled, AP predicted grade excluded
    A('AP Physics 1', 'Homework', 'HW 1', 5, 5),
    A('AP Physics 1', 'HW Checks', 'Notebook check', 3, 5),
    A('AP Physics 1', 'Labs', 'Pendulum lab', 18, 20),
    A('AP Physics 1', 'Tests', 'Kinematics Test', 38, 50),
    A('AP Physics 1', 'Tests', 'AP Predicted Grade', 4, 5),
    A('AP Physics 1', 'Daily', 'Bell work', 9, 10),
  ];
  // Shape B: Subject / Title / AssignmentType / PointsEarned / PointsPossible / Weight / Pct / Term
  const B = (subject, type, title, earned, possible, extra = {}) =>
    ({ Subject: subject, Title: title, AssignmentType: type, PointsEarned: earned, PointsPossible: possible, Weight: 1, Pct: '', Term: 'S1', ...extra });
  const shapeB = [
    // IB ESS: weights sum to 105; "Class Materials" doesn't match ("IA" mustn't match "Material")
    B('IB Environmental Systems & Societies', 'Internal Assessment', 'IA proposal', 17, 20),
    B('IB Environmental Systems & Societies', 'Labs', 'Biome lab', 9, 10),
    B('IB Environmental Systems & Societies', 'Exams', 'Unit 1 Exam', 33, 40),
    B('IB Environmental Systems & Societies', 'Homework', 'Reading notes', 10, 10),
    B('IB Environmental Systems & Societies', 'Class Materials', 'Binder check', 5, 5),
    B('IB Environmental Systems & Societies', 'Engagement', 'Discussion', 'Missing', 5),
    // IB Design Technology: catch-all
    B('IB Design Technology SL', 'Design Folio', 'Criterion A', 22, 24),
    B('IB Design Technology SL', 'Prototypes', 'Prototype 1', 15, 20, { Weight: 2 }),
    B('IB Design Technology SL', 'Classwork', 'Sketches', 'NG', 10),
    // Fundamentals of Art: extra credit, capped at 100
    B('Fundamentals of Art', 'Classwork', 'Still life', 105, 100),
    B('Fundamentals of Art', 'Classwork', 'Color wheel', 50, 50),
    B('Fundamentals of Art', 'Final Project', 'Portfolio', '', 100),
    B('Fundamentals of Art', 'Engagement', 'Sketchbook', 10, 10),
    // IB English HL: Daily Engagement 5 / Assignments 80 / Final 15; one score only as a %
    B('IB English HL', 'Assignments', 'Paper 1 practice', 16, 20),
    B('IB English HL', 'Assignments', 'Annotations', '', '', { Pct: '90' }),
    B('IB English HL', 'Assignments', 'Paper 2 practice', 'EX', 20),
    B('IB English HL', 'Assignments', 'Semester 2 essay', '', 20, { Term: 'S2' }),
  ];

  const colsA = [
    { field: 'CourseName', title: 'Course' }, { field: 'AssignmentName', title: 'Assignment' },
    { field: 'CategoryName', title: 'Category' }, { field: 'Score', title: '<span>Score</span>' },
    { field: 'MaxScore', title: 'Max' }, { field: 'MarkingPeriod', title: 'MP' }, { field: 'DueDate', title: 'Due' },
    { title: 'Actions', command: ['edit'] },
  ];
  const colsB = [
    { field: 'Subject', title: 'Class' }, { field: 'Title', title: 'Assignment' },
    { title: 'Grade', columns: [{ field: 'PointsEarned', title: 'Earned' }, { field: 'PointsPossible', title: 'Possible' }, { field: 'Pct', title: '%' }] },
    { field: 'AssignmentType', title: 'Category' }, { field: 'Weight', title: 'Weight' }, { field: 'Term', title: 'Term' },
  ];

  // Grids appear after a delay, like the real page's AJAX load
  const mount = () => {
    const host = document.getElementById('grids');
    [['grdAllAssScores_101', colsA, shapeA], ['grdAllAssScores_202', colsB, shapeB]].forEach(([id, cols, rows]) => {
      const el = document.createElement('div');
      el.id = id;
      el.className = 'k-grid';
      el.textContent = `${id}: ${rows.length} rows (fake Kendo grid)`;
      el.__kendoGrid = new Grid(cols, rows);
      host.append(el);
    });
  };
  setTimeout(mount, Number(new URLSearchParams(location.search).get('delay') || 1500));

  // Simulate switching marking periods: new data + dataSource 'change'
  window.mockSwitchData = () => {
    const el = document.getElementById('grdAllAssScores_202');
    const ds = el.__kendoGrid.dataSource;
    const rows = ds._rows.map(r => (r.Title === 'Semester 2 essay' ? { ...r, PointsEarned: 18 } : r));
    ds.setRows(rows);
  };
})();
