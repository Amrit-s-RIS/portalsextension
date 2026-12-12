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
    { name: 'AP Physics C: E&M', match: 'Phys C|Physics C|PhysC|PhysCMe|PhysCM|E&M', // PlusPortals: "AP PhysCMe"
      weights: { 'Final': 15, 'Engage|Daily|Participation': 5, 'Homework|HW|Problem': 10, 'Quiz': 15, 'Lab|Practical': 25, 'Exam|Test': 30 } },
    { name: 'AP Physics 1', match: 'Physics|Phys', // PlusPortals: "AP Phys 1"
      weights: { 'Final': 15, 'Engage|Daily': 5, 'Lab|Practical': 30, 'Homework|HW': 5, 'Test': 45 }, // labs are graded as "Practical Work"
      exclude: 'AP Predict|Predicted|AP Score|AP PG' }, // PlusPortals category "AP PG" = AP predicted grade
    { name: 'IB ESS', match: 'ESS|Environmental|Env', // PlusPortals: "IB Env HL1"
      weights: { 'Final': 15, 'Engage|Daily': 5, 'Lab|IA|Internal': 30, 'Test|Exam': 40, 'Assignment|Homework|HW': 15 } },
    { name: 'IB Design Technology', match: 'Design|DT|DTech|Detech|IBDTech', // PlusPortals: "IBDTechSL1", "IBDTechHL1"
      weights: { 'Final': 15, '*': 85 } },
    { name: 'Fundamentals of Art', match: 'Art',
      weights: { 'Final': 15, 'Engage|Daily': 5, 'Project|Classwork': 80 }, // Classwork = the syllabus's projects
      maxGrade: 100 },
    // No extra credit; semester 2 has no final, and renormalizing gives the syllabus's 5.9 / 64.7 / 23.5
    { name: 'AP Chemistry', match: 'Chem|Chemistry',
      weights: { 'Final': 15, 'Engage|Daily': 5, 'Classwork|Homework|HW': 5, 'Test|Quiz|Exam': 55, 'Lab|Project': 20 },
      maxGrade: 100 },
    // AP or regular: any class with "Psych", "Psychology" or "Psy" in its name
    { name: 'Psychology', match: 'Psych|Psychology|Psy|APPsych',
      weights: { 'Final': 15, 'Engage|Daily': 5, 'Project|Quiz|Test|Essay|Exam': 70, 'HW|CW|Homework|Classwork|Note': 10 } },
    // Before IB English HL, whose "Eng" would also match "Eng 3"
    { name: 'English 3 Honors', match: 'English 3|Eng 3|Eng3', // PlusPortals: "Eng 3H"
      weights: { 'Final': 15, 'Engage|Daily': 5, 'Classwork': 80 } },
    { name: 'IB English HL', match: 'English|Eng', // PlusPortals: "IB Eng HL1"
      weights: { 'Final': 15, 'Engage|Daily': 5, 'Assignment': 80 } }, // IB Lit A syllabus (Papanikolas 26-27)
  ];

  // Built-in rules from earlier versions (keys sorted). Saved rules equal to one of these are an untouched
  // older copy, so the current built-in rules are used instead and fixes reach everyone.
  const PAST_DEFAULTS = [
    "[{\"clobber\":true,\"match\":\"Calc|Calculus\",\"name\":\"AP Calculus BC\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Quiz\":30,\"Test\":50}},{\"match\":\"Stat|Stats|Statistics\",\"name\":\"Statistics\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Quiz\":30,\"Test\":50}},{\"exclude\":\"AP Predict|Predicted|AP Score\",\"match\":\"Physics\",\"name\":\"AP Physics 1\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Homework|HW\":5,\"Lab\":30,\"Test\":45}},{\"match\":\"ESS|Environmental\",\"name\":\"IB ESS\",\"weights\":{\"Assignment|Homework|HW\":15,\"Engage|Daily\":5,\"Final\":15,\"Lab|IA|Internal\":30,\"Test|Exam\":40}},{\"match\":\"Design|DT|DTech|Detech\",\"name\":\"IB Design Technology\",\"weights\":{\"*\":85,\"Final\":15}},{\"match\":\"Art\",\"maxGrade\":100,\"name\":\"Fundamentals of Art\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Project\":80}},{\"match\":\"English\",\"name\":\"IB English HL\"}]",
    "[{\"clobber\":true,\"match\":\"Calc|Calculus\",\"name\":\"AP Calculus BC\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Quiz\":30,\"Test\":50}},{\"match\":\"Stat|Stats|Statistics\",\"name\":\"Statistics\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Quiz\":30,\"Test\":50}},{\"exclude\":\"AP Predict|Predicted|AP Score\",\"match\":\"Physics\",\"name\":\"AP Physics 1\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Homework|HW\":5,\"Lab\":30,\"Test\":45}},{\"match\":\"ESS|Environmental\",\"name\":\"IB ESS\",\"weights\":{\"Assignment|Homework|HW\":15,\"Engage|Daily\":5,\"Final\":15,\"Lab|IA|Internal\":30,\"Test|Exam\":40}},{\"match\":\"Design|DT|DTech|Detech\",\"name\":\"IB Design Technology\",\"weights\":{\"*\":85,\"Final\":15}},{\"match\":\"Art\",\"maxGrade\":100,\"name\":\"Fundamentals of Art\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Project|Classwork\":80}},{\"match\":\"English\",\"name\":\"IB English HL\"}]",
    "[{\"clobber\":true,\"match\":\"Calc|Calculus\",\"name\":\"AP Calculus BC\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Quiz\":30,\"Test\":50}},{\"match\":\"Stat|Stats|Statistics\",\"name\":\"Statistics\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Quiz\":30,\"Test\":50}},{\"exclude\":\"AP Predict|Predicted|AP Score|AP PG\",\"match\":\"Physics|Phys\",\"name\":\"AP Physics 1\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Homework|HW\":5,\"Lab|Practical\":30,\"Test\":45}},{\"match\":\"ESS|Environmental|Env\",\"name\":\"IB ESS\",\"weights\":{\"Assignment|Homework|HW\":15,\"Engage|Daily\":5,\"Final\":15,\"Lab|IA|Internal\":30,\"Test|Exam\":40}},{\"match\":\"Design|DT|DTech|Detech|IBDTechSL1|IBDTechSL2\",\"name\":\"IB Design Technology\",\"weights\":{\"*\":85,\"Final\":15}},{\"match\":\"Art\",\"maxGrade\":100,\"name\":\"Fundamentals of Art\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Project|Classwork\":80}},{\"match\":\"English|Eng\",\"name\":\"IB English HL\"}]",
    "[{\"clobber\":true,\"match\":\"Calc|Calculus\",\"name\":\"AP Calculus BC\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Quiz\":30,\"Test\":50}},{\"match\":\"Stat|Stats|Statistics\",\"name\":\"Statistics\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Quiz\":30,\"Test\":50}},{\"match\":\"Phys C|Physics C|PhysC|E&M\",\"name\":\"AP Physics C: E&M\",\"weights\":{\"Engage|Daily|Participation\":5,\"Exam|Test\":30,\"Final\":15,\"Homework|HW|Problem\":10,\"Lab|Practical\":25,\"Quiz\":15}},{\"exclude\":\"AP Predict|Predicted|AP Score|AP PG\",\"match\":\"Physics|Phys\",\"name\":\"AP Physics 1\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Homework|HW\":5,\"Lab|Practical\":30,\"Test\":45}},{\"match\":\"ESS|Environmental|Env\",\"name\":\"IB ESS\",\"weights\":{\"Assignment|Homework|HW\":15,\"Engage|Daily\":5,\"Final\":15,\"Lab|IA|Internal\":30,\"Test|Exam\":40}},{\"match\":\"Design|DT|DTech|Detech|IBDTechSL1|IBDTechSL2\",\"name\":\"IB Design Technology\",\"weights\":{\"*\":85,\"Final\":15}},{\"match\":\"Art\",\"maxGrade\":100,\"name\":\"Fundamentals of Art\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Project|Classwork\":80}},{\"match\":\"Chem|Chemistry\",\"maxGrade\":100,\"name\":\"AP Chemistry\",\"weights\":{\"Classwork|Homework|HW\":5,\"Engage|Daily\":5,\"Final\":15,\"Lab|Project\":20,\"Test|Quiz|Exam\":55}},{\"match\":\"English 3|Eng 3|Eng3|Eng3H|Eng3Hon\",\"name\":\"English 3 Honors\",\"weights\":{\"Classwork\":80,\"Engage|Daily\":5,\"Final\":15}},{\"match\":\"English|Eng\",\"name\":\"IB English HL\"}]",
    "[{\"clobber\":true,\"match\":\"Calc|Calculus\",\"name\":\"AP Calculus BC\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Quiz\":30,\"Test\":50}},{\"match\":\"Stat|Stats|Statistics\",\"name\":\"Statistics\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Quiz\":30,\"Test\":50}},{\"match\":\"Phys C|Physics C|PhysC|PhysCMe|PhysCM|E&M\",\"name\":\"AP Physics C: E&M\",\"weights\":{\"Engage|Daily|Participation\":5,\"Exam|Test\":30,\"Final\":15,\"Homework|HW|Problem\":10,\"Lab|Practical\":25,\"Quiz\":15}},{\"exclude\":\"AP Predict|Predicted|AP Score|AP PG\",\"match\":\"Physics|Phys\",\"name\":\"AP Physics 1\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Homework|HW\":5,\"Lab|Practical\":30,\"Test\":45}},{\"match\":\"ESS|Environmental|Env\",\"name\":\"IB ESS\",\"weights\":{\"Assignment|Homework|HW\":15,\"Engage|Daily\":5,\"Final\":15,\"Lab|IA|Internal\":30,\"Test|Exam\":40}},{\"match\":\"Design|DT|DTech|Detech|IBDTech\",\"name\":\"IB Design Technology\",\"weights\":{\"*\":85,\"Final\":15}},{\"match\":\"Art\",\"maxGrade\":100,\"name\":\"Fundamentals of Art\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Project|Classwork\":80}},{\"match\":\"Chem|Chemistry\",\"maxGrade\":100,\"name\":\"AP Chemistry\",\"weights\":{\"Classwork|Homework|HW\":5,\"Engage|Daily\":5,\"Final\":15,\"Lab|Project\":20,\"Test|Quiz|Exam\":55}},{\"match\":\"English 3|Eng 3|Eng3\",\"name\":\"English 3 Honors\",\"weights\":{\"Classwork\":80,\"Engage|Daily\":5,\"Final\":15}},{\"match\":\"English|Eng\",\"name\":\"IB English HL\"}]",
    "[{\"clobber\":true,\"match\":\"Calc|Calculus\",\"name\":\"AP Calculus BC\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Quiz\":30,\"Test\":50}},{\"match\":\"Stat|Stats|Statistics\",\"name\":\"Statistics\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Quiz\":30,\"Test\":50}},{\"match\":\"Phys C|Physics C|PhysC|PhysCMe|PhysCM|E&M\",\"name\":\"AP Physics C: E&M\",\"weights\":{\"Engage|Daily|Participation\":5,\"Exam|Test\":30,\"Final\":15,\"Homework|HW|Problem\":10,\"Lab|Practical\":25,\"Quiz\":15}},{\"exclude\":\"AP Predict|Predicted|AP Score|AP PG\",\"match\":\"Physics|Phys\",\"name\":\"AP Physics 1\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Homework|HW\":5,\"Lab|Practical\":30,\"Test\":45}},{\"match\":\"ESS|Environmental|Env\",\"name\":\"IB ESS\",\"weights\":{\"Assignment|Homework|HW\":15,\"Engage|Daily\":5,\"Final\":15,\"Lab|IA|Internal\":30,\"Test|Exam\":40}},{\"match\":\"Design|DT|DTech|Detech|IBDTech\",\"name\":\"IB Design Technology\",\"weights\":{\"*\":85,\"Final\":15}},{\"match\":\"Art\",\"maxGrade\":100,\"name\":\"Fundamentals of Art\",\"weights\":{\"Engage|Daily\":5,\"Final\":15,\"Project|Classwork\":80}},{\"match\":\"Chem|Chemistry\",\"maxGrade\":100,\"name\":\"AP Chemistry\",\"weights\":{\"Classwork|Homework|HW\":5,\"Engage|Daily\":5,\"Final\":15,\"Lab|Project\":20,\"Test|Quiz|Exam\":55}},{\"match\":\"English 3|Eng 3|Eng3\",\"name\":\"English 3 Honors\",\"weights\":{\"Classwork\":80,\"Engage|Daily\":5,\"Final\":15}},{\"match\":\"English|Eng\",\"name\":\"IB English HL\",\"weights\":{\"Assignment\":80,\"Engage|Daily\":5,\"Final\":15}}]"
  ];

  // Same rules, ignoring key order (chrome.storage may have sorted the keys)
  const canon = v => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object'
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v);
  const sameAsDefaults = rules => JSON.stringify(canon(rules)) === JSON.stringify(canon(DEFAULT_RULES));
  const isPastDefaults = rules => PAST_DEFAULTS.includes(JSON.stringify(canon(rules)));

  // Field roles that can be overridden (same idea as CONFIG.fields in plusportals-grades.js).
  const FIELD_ROLES = ['cls', 'name', 'category', 'score', 'max', 'percent', 'weight', 'catWeight', 'term', 'date'];

  const defaultSettings = () => ({
    rules: JSON.parse(JSON.stringify(DEFAULT_RULES)),
    missingAsZero: true,
    fields: {},
    method: 'points', // 'points' = total earned / total possible; 'percent' = average of each assignment's %
  });

  // chrome.storage hands objects back with their keys sorted alphabetically, which would scramble
  // the "first matching weight, in listed order" rule. So rules are saved as JSON text (rulesJson).
  // Settings saved before that (a `rules` object) still load, flagged orderLost so the panel can say so.
  // source: 'defaults' = the built-in rules (they update with the extension); 'upgraded' = saved rules were an
  // untouched older copy of the built-in rules, so the current ones are used; 'saved' = your own edited rules.
  const readStoredSettings = s => {
    const d = defaultSettings();
    if (!s || typeof s !== 'object') return { ...d, rulesJson: null, orderLost: false, source: 'defaults' };
    let rules = d.rules, rulesJson = null, orderLost = false, source = 'defaults';
    let saved = null;
    if (!s.useDefaults && typeof s.rulesJson === 'string') {
      try { const r = JSON.parse(s.rulesJson); if (Array.isArray(r)) saved = r; } catch (e) { /* keep defaults */ }
    } else if (!s.useDefaults && Array.isArray(s.rules)) saved = s.rules;
    if (saved) {
      if (sameAsDefaults(saved)) source = 'defaults';
      else if (isPastDefaults(saved)) source = 'upgraded';
      else {
        rules = saved;
        source = 'saved';
        if (typeof s.rulesJson === 'string') rulesJson = s.rulesJson;
        else orderLost = rules.some(r => r && r.weights && typeof r.weights === 'object' && Object.keys(r.weights).length > 1);
      }
    }
    return { rules, rulesJson, orderLost, source, missingAsZero: s.missingAsZero !== false,
      method: s.method === 'percent' ? 'percent' : 'points',
      fields: s.fields && typeof s.fields === 'object' ? s.fields : {} };
  };

  return { DEFAULT_RULES, FIELD_ROLES, defaultSettings, readStoredSettings, sameAsDefaults };
});
