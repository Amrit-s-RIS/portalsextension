/* Default settings: class rules from the 2026-27 syllabi.
   Loaded as a classic script (sets globalThis.PPDefaults) and by the Node tests. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PPDefaults = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // "Final" is listed first in every class on purpose: "Final Exam" would otherwise
  // match "Exam" (ESS) and "Final Project" would match "Project" (Art).
  const DEFAULT_RULES = [
    { name: 'AP Calculus BC', match: 'Calc|Calculus',
      weights: { 'Final': 15, 'Engage|Daily': 5, 'Quiz': 30, 'Test': 50 },
      clobber: true },
    { name: 'Statistics', match: 'Stat|Stats|Statistics',
      weights: { 'Final': 15, 'Engage|Daily': 5, 'Quiz': 30, 'Test': 50 } },
    // Before AP Physics 1, whose "Phys" would also match "AP Phys C"
    { name: 'AP Physics C: E&M', match: 'Phys C|Physics C|PhysC|E&M',
      weights: { 'Final': 15, 'Engage|Daily|Participation': 5, 'Homework|HW|Problem': 10, 'Quiz': 15, 'Lab|Practical': 25, 'Exam|Test': 30 } },
    { name: 'AP Physics 1', match: 'Physics|Phys', // PlusPortals: "AP Phys 1"
      weights: { 'Final': 15, 'Engage|Daily': 5, 'Lab|Practical': 30, 'Homework|HW': 5, 'Test': 45 }, // labs are graded as "Practical Work"
      exclude: 'AP Predict|Predicted|AP Score|AP PG' }, // PlusPortals category "AP PG" = AP predicted grade
    { name: 'IB ESS', match: 'ESS|Environmental|Env', // PlusPortals: "IB Env HL1"
      weights: { 'Final': 15, 'Engage|Daily': 5, 'Lab|IA|Internal': 30, 'Test|Exam': 40, 'Assignment|Homework|HW': 15 } },
    { name: 'IB Design Technology', match: 'Design|DT|DTech|Detech|IBDTechSL1|IBDTechSL2', // PlusPortals: "IBDTechSL1" (one word)
      weights: { 'Final': 15, '*': 85 } },
    { name: 'Fundamentals of Art', match: 'Art',
      weights: { 'Final': 15, 'Engage|Daily': 5, 'Project|Classwork': 80 }, // Classwork = the syllabus's projects
      maxGrade: 100 },
    // No extra credit; semester 2 has no final, and renormalizing gives the syllabus's 5.9 / 64.7 / 23.5
    { name: 'AP Chemistry', match: 'Chem|Chemistry',
      weights: { 'Final': 15, 'Engage|Daily': 5, 'Classwork|Homework|HW': 5, 'Test|Quiz|Exam': 55, 'Lab|Project': 20 },
      maxGrade: 100 },
    // Before IB English HL, whose "Eng" would also match "Eng 3"
    { name: 'English 3 Honors', match: 'English 3|Eng 3|Eng3|Eng3H|Eng3Hon',
      weights: { 'Final': 15, 'Engage|Daily': 5, 'Classwork': 80 } },
    { name: 'IB English HL', match: 'English|Eng' }, // PlusPortals: "IB Eng HL1"
  ];

  // Field roles that can be overridden (same idea as CONFIG.fields in plusportals-grades.js).
  const FIELD_ROLES = ['cls', 'name', 'category', 'score', 'max', 'percent', 'weight', 'catWeight', 'term', 'date'];

  const defaultSettings = () => ({
    rules: JSON.parse(JSON.stringify(DEFAULT_RULES)),
    missingAsZero: true,
    fields: {},
  });

  // chrome.storage hands objects back with their keys sorted alphabetically, which would scramble
  // the "first matching weight, in listed order" rule. So rules are saved as JSON text (rulesJson).
  // Settings saved before that (a `rules` object) still load, flagged orderLost so the panel can say so.
  const readStoredSettings = s => {
    const d = defaultSettings();
    if (!s || typeof s !== 'object') return { ...d, rulesJson: null, orderLost: false };
    let rules = d.rules, rulesJson = null, orderLost = false;
    if (typeof s.rulesJson === 'string') {
      try { const r = JSON.parse(s.rulesJson); if (Array.isArray(r)) { rules = r; rulesJson = s.rulesJson; } } catch (e) { /* keep defaults */ }
    } else if (Array.isArray(s.rules)) {
      rules = s.rules;
      orderLost = rules.some(r => r && r.weights && typeof r.weights === 'object' && Object.keys(r.weights).length > 1);
    }
    return { rules, rulesJson, orderLost, missingAsZero: s.missingAsZero !== false,
      fields: s.fields && typeof s.fields === 'object' ? s.fields : {} };
  };

  return { DEFAULT_RULES, FIELD_ROLES, defaultSettings, readStoredSettings };
});
