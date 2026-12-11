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
    { name: 'AP Physics 1', match: 'Physics',
      weights: { 'Final': 15, 'Engage|Daily': 5, 'Lab': 30, 'Homework|HW': 5, 'Test': 45 },
      exclude: 'AP Predict|Predicted|AP Score' },
    { name: 'IB ESS', match: 'ESS|Environmental',
      weights: { 'Final': 15, 'Engage|Daily': 5, 'Lab|IA|Internal': 30, 'Test|Exam': 40, 'Assignment|Homework|HW': 15 } },
    { name: 'IB Design Technology', match: 'Design|DT|DTech|Detech',
      weights: { 'Final': 15, '*': 85 } },
    { name: 'Fundamentals of Art', match: 'Art',
      weights: { 'Final': 15, 'Engage|Daily': 5, 'Project|Classwork': 80 }, // Classwork = the syllabus's projects
      maxGrade: 100 },
    { name: 'IB English HL', match: 'English' },
  ];

  // Field roles that can be overridden (same idea as CONFIG.fields in plusportals-grades.js).
  const FIELD_ROLES = ['cls', 'name', 'category', 'score', 'max', 'percent', 'weight', 'catWeight', 'term', 'date'];

  const defaultSettings = () => ({
    rules: JSON.parse(JSON.stringify(DEFAULT_RULES)),
    missingAsZero: true,
    fields: {},
  });

  return { DEFAULT_RULES, FIELD_ROLES, defaultSettings };
});
