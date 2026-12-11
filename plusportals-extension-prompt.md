# Build a Chrome extension: PlusPortals grade calculator

I have a working DevTools console script, `plusportals-grades.js` (in this folder), that reads my assignment scores from PlusPortals' Kendo grid and calculates my class grades from each syllabus's category weights. Turn it into a Chrome extension (Manifest V3) that does this automatically whenever I open PlusPortals, so I never have to paste anything into the console again.

Read `plusportals-grades.js` first and reuse its field auto-detection, score parsing and weighting logic instead of rewriting it from scratch. Its tested behavior is the baseline; the rules below add to it.

## Background

- PlusPortals (plusportals.com, by Rediker) hides my class averages, but every assignment score is in the page. This works in the console:
  `$('[id^=grdAllAssScores_]').data('kendoGrid').dataSource.data().map(r => r.toJSON())`
- There can be more than one `grdAllAssScores_` grid. Read all of them (jQuery's `.data()` on a multi-element selection only returns the first).
- I don't know the exact field names in the rows. The script guesses them from field names, Kendo column titles and values. Keep that, and always show me what it picked.
- PlusPortals seems to silence `console.log`, so nothing I need to see should depend on the console.

## Architecture

1. **MAIN-world content script** (`"world": "MAIN"`, `run_at: document_idle`): the page's jQuery and Kendo objects are only reachable from the main world. Wait until the grids exist and have data (poll about once a second for up to ~30 s, or use a MutationObserver), then send the raw rows, column fields/titles and grid ids to the isolated-world script with `window.postMessage`, using a unique message type and checking `event.source === window`. Bind to each grid's dataSource `change` event and re-send when it fires (for example, when I switch marking periods).
2. **Isolated-world content script**: loads the rules from `chrome.storage.sync` (defaults below), does the math and renders the panel.
3. Match `*://plusportals.com/*` and `*://*.plusportals.com/*`. Do nothing on pages without the grids. If the grids turn out to live in an iframe, use `all_frames`.
4. **Permissions**: `storage` plus the PlusPortals host only. No network requests, analytics or remote code; my grades never leave the browser.
5. Plain JS, no build step and no npm dependencies unless one is really needed. I'll load it with chrome://extensions → Developer mode → Load unpacked.

## Panel

- A floating, collapsible panel in the bottom-right corner, built in a Shadow DOM so the page's CSS can't break it. Remember whether it's collapsed.
- At the top, a summary row for each class: exact weighted %, rounded %, and letter grade.
- Each class expands to a category table (graded count, earned / possible, %, weight) and notes: categories with no grades yet, unmatched categories, excluded assignments, clobber or cap applied, and how many missing assignments are being counted as 0.
- A Refresh button.
- A collapsed "Fields detected" section per grid (field, column title, sample value, role assigned) so I can spot a wrong guess.
- If a term, marking period or semester field is detected with more than one value, add a dropdown to choose which one to calculate. Default to the latest one; the semester 2 grades start in January.

## Options page

- Edit the class rules: a form, or a JSON textarea with validation. Include a "Reset to syllabus defaults" button.
- A toggle for "count Missing as 0" (on by default).
- Field-name overrides (the same idea as `CONFIG.fields` in the script).

## Calculation rules

- **Score parsing**: same as the script. Numbers, `"45/50"`, and a `%` column as a fallback. "M", "Missing" and "0*" count as 0 under the QLS zero policy. Blank, EX, NG and other non-numeric scores are skipped. An assignment weight field multiplies earned and possible points if one exists; a weight of 0 means the assignment is skipped.
- **Category %** = earned / possible, summed within the category.
- **Class %** = weighted average of the category percentages.
  - Categories that map to the same weight rule are pooled (earned and possible added together) before weighting.
  - Categories with no graded work are dropped, and the remaining weights are renormalized by their total. Say so in the notes.
- **Category matching**: an exact category name match wins. Otherwise use the first rule, in listed order, where any `|`-separated keyword matches at the start of a word in the category name, ignoring case. So "Project" matches "Class Projects" and "Test" matches "Tests", but "IA" must not match "Material". `"*"` is a catch-all for any category nothing else matched. Without a catch-all, unmatched categories are left out of the weighted grade and listed as a warning.
- **Class matching**: a rule's `match` keywords must appear as whole words in the PlusPortals class name, ignoring case ("Calc" alone won't match "Calculus", which is why both are listed). If a rule matches no class, warn me and list the class names that were found.
- **Rounding and letters**: the QLS gradebook rounds .5 and up to the next whole percent (89.5 → 90, 89.49 → 89). The letter comes from the rounded number:
  A+ 97, A 93, A- 90, B+ 87, B 83, B- 80, C+ 77, C 73, C- 70, D+ 67, D 63, D- 60, F below 60.
- **Classes with no weights** fall back to total points and are labeled "no syllabus weights".

## Default class rules (from my 2026-27 syllabi)

```json
[
  { "name": "AP Calculus BC", "match": "Calc|Calculus",
    "weights": { "Final": 15, "Engage|Daily": 5, "Quiz": 30, "Test": 50 },
    "clobber": true },
  { "name": "Statistics", "match": "Stat|Stats|Statistics",
    "weights": { "Final": 15, "Engage|Daily": 5, "Quiz": 30, "Test": 50 } },
  { "name": "AP Physics 1", "match": "Physics",
    "weights": { "Final": 15, "Engage|Daily": 5, "Lab": 30, "Homework|HW": 5, "Test": 45 },
    "exclude": "AP Predict|Predicted|AP Score" },
  { "name": "IB ESS", "match": "ESS|Environmental",
    "weights": { "Final": 15, "Engage|Daily": 5, "Lab|IA|Internal": 30, "Test|Exam": 40, "Assignment|Homework|HW": 15 } },
  { "name": "IB Design Technology", "match": "Design|DT|DTech|Detech",
    "weights": { "Final": 15, "*": 85 } },
  { "name": "Fundamentals of Art", "match": "Art",
    "weights": { "Final": 15, "Engage|Daily": 5, "Project": 80 },
    "maxGrade": 100 },
  { "name": "IB English HL", "match": "English" }
]
```

`"Final"` is listed first everywhere on purpose. "Final Exam" would otherwise match "Exam" (ESS) and "Final Project" would match "Project" (Art).

### Class-specific rules

- **Calc BC clobber** (`clobber: true`): once the final exam has a grade, if the final exam % is higher than the lowest Test %, replace that test's score with final % × that test's possible points. This applies to Tests only, not Quizzes. Name the replaced test in the notes.
- **Physics `exclude`**: the syllabus says the "AP predicted grade" column is separate and doesn't count toward the grade. Drop any assignment whose name or category matches an `exclude` keyword (word-start match, ignoring case), and list what was excluded in the notes so I can check it caught the right thing.
- **Art `maxGrade`**: the class grade can't go above 100% (no extra credit).
- **ESS**: the syllabus weights add up to 105% (5 + 15 + 40 + 30 + 15). Keep them as written. Renormalizing by the total treats that as out of 105. Add a note saying it's an assumption.
- **Stats** has no syllabus. I said it uses the same weights as Calc; don't apply the clobber rule to it.
- **English** has no syllabus, so it uses total points.

## Testing (you can't log into my PlusPortals)

- Put the calculation in a pure module with no DOM or Chrome APIs. Unit-test it with Node's built-in `node:test`. Cover:
  - score formats; missing vs. excused
  - pooling; renormalizing when a category is empty; the catch-all; exclusions; clobber (both when it applies and when it doesn't); the cap
  - rounding (89.49 → 89 B+, 89.5 → 90 A-)
  - matching edge cases: "IA" vs "Material", "Stat" vs "Statistics", "Final Exam" vs "Exam", "Final Project" vs "Project"
- Build `test/mock.html` with minimal stand-ins for `$(...)`, `.toArray()`, `.data('kendoGrid')` and a dataSource with `data()` and `bind('change', fn)`. Give it sample rows for each class in a couple of different field-name shapes. Shim `chrome.storage` there so the panel can be checked in a normal browser tab.
- Run the tests and fix whatever fails before you finish.

## Deliverables

- An extension folder ready for Load unpacked, with simple generated icons.
- A short README: how to install, how to edit the rules, and how to fix a wrong field using the "Fields detected" section.
- When you're done, tell me what to check the first time I open PlusPortals: the detected fields, which class names matched which rules, and which categories matched which weights.

Ask me before making any assumption that would change the math.
