# PlusPortals Grade Calculator (Chrome extension)

Shows your class grades on PlusPortals, calculated from each syllabus's category weights. It does the same job as `plusportals-grades.js`, but runs on its own every time you open PlusPortals. Everything is calculated in your browser. The extension makes no network requests, has no analytics, and only asks for the `storage` permission plus access to plusportals.com.

## Install

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and pick the **`extension`** folder in this repo.
3. Open PlusPortals and go to the page with your assignment scores (where `$('[id^=grdAllAssScores_]')` works). A **Grades** panel appears in the bottom-right corner within a few seconds.

After you edit any file, click the reload icon on the extension's card in `chrome://extensions`, then reload PlusPortals.

## The panel

A black pill sits at the top center of PlusPortals, showing your letter grades colored by band: A green, B cyan, C yellow, D orange, F red. An orange dot means something needs checking.

- **Click the pill** (or press Enter) to expand it into the full card. **Click anywhere outside** or press **Esc** to shrink it back. It remembers which state you left it in.
- **Each class** shows a ring for the rounded %, the exact %, and how it was graded. Click a class to see its categories, weights and notes.
- **Term control** (S1 / S2 / All): appears when a term, marking period or semester field has more than one value. By default it picks the latest term that has graded work, so semester 2 takes over in January once its first grades are in.
- **Refresh** (circular arrow) re-reads the grids. The card also updates by itself when the grid data changes.
- **Rules** (sliders icon) opens the options page. So does clicking the extension's toolbar icon.

## Edit the class rules

Open the options page (the **Rules** button or the toolbar icon). The rules are a JSON list with one object per class:

```json
{ "name": "AP Calculus BC", "match": "Calc|Calculus",
  "weights": { "Final": 15, "Engage|Daily": 5, "Quiz": 30, "Test": 50 },
  "clobber": true }
```

- `match`: keywords separated by `|`. A class uses the first rule with a keyword that appears as a **whole word** in its PlusPortals name, ignoring case. For example, `Calc` matches "AP Calc BC" but not "Calculus".
- `weights`: category keyword → weight.
  - An exact category name wins.
  - Otherwise the first key, in the order listed, whose keyword **starts a word** in the category name wins. `Test` matches "Unit Tests", and `IA` doesn't match "Material".
  - `"*"` catches every category that nothing else matched.
  - Categories that map to the same key are pooled together.
  - Keys with no graded work are dropped, and the remaining weights are renormalized.
  - Leave `weights` out to use total points.
- `clobber: true`: once the final exam is graded, if it's higher than your lowest test %, it replaces that test's score.
- `exclude`: keywords (word-start match) for assignments to drop, matched against the assignment name or category.
- `maxGrade`: a cap on the class %.

The box is checked as you type, and **Save** stays disabled until the rules are valid. Art's Classwork category counts as the syllabus's Project weight (`"Project|Classwork": 80`). **Reset to syllabus defaults** puts back the 2026-27 rules (it isn't saved until you click Save). The options page also has the **Count Missing as 0** toggle.

## If someone's grades look wrong

1. **Make sure they have the latest copy.** The panel footer shows the version (for example `v1.1.0`). Anyone with an older copy should download the folder again, then click the reload arrow on the extension's card in `chrome://extensions`.
2. **Check which rules they're using.** The footer says either "built-in rules" or "your edited rules".
   - Built-in rules update automatically with the extension.
   - Saved rules that are just an untouched older copy of the built-in ones switch to the current built-in rules on their own.
   - Rules someone actually edited are kept. To go back to the built-in rules, open Rules, click **Reset to syllabus defaults**, then **Save**.
3. **Look for orange warnings.** "No rule matched …" means a class's PlusPortals name isn't in any rule's `match` keywords, so that class is using total points. Add a word from the class name to the right rule. Names like "AP PhysCMe" or "Eng 3H" already split at case and digit changes.
4. **Try the other calculation method.** The footer switch changes how each category's % is figured: **Total points** (earned ÷ possible) or **Average of %** (each assignment counts equally). Some teachers' gradebooks work one way and some the other. A rule can set `"method": "percent"` or `"method": "points"` for just one class.
5. **Send a report.** Click **Copy report** at the bottom of the panel and paste it to whoever maintains the extension. It lists the version, the detected fields, and each class's rule, categories, weights and notes. It doesn't include the raw assignment list, though notes can name a few assignments (excluded ones, or a clobbered test).

## Fix a wrong field guess

The extension guesses which field in the grid rows is the class, assignment name, category, score, and so on, using the same method as the console script (field names, column titles and values).

1. In the panel, open **Fields detected — grdAllAssScores_…**. It lists every field with its column title, a sample value and the **Role** assigned to it. The line above the table says where the class name comes from.
2. If a role is on the wrong field, or missing, copy the correct field name from the first column.
3. On the options page, under **Field-name overrides**, paste it into that role's box (for example, **Score (earned) — score**) and click Save. The panel recalculates right away, and the role shows "(override)".

| Role | Meaning |
|---|---|
| `cls` | Class name |
| `name` | Assignment name |
| `category` | Category |
| `score` | Score (`45`, `"45/50"`, `M`…) |
| `max` | Points possible |
| `percent` | % column, used when there's no score |
| `weight` | Per-assignment multiplier (0 = skip) |
| `catWeight` | Category weight from PlusPortals (shown in the notes, not used) |
| `term` | Term or marking period, for the dropdown |
| `date` | Due date, used to pick the latest term |

## Development

No build step and no dependencies. You need Node 20 or later.

```powershell
npm test
```

```powershell
node test/serve.js
```

- `npm test` runs the unit tests (`node:test`). One test runs the original console script on the same rows and checks that the totals match.
- `node test/serve.js` serves the mock page at http://localhost:8642/test/mock.html. It uses fake jQuery/Kendo grids and a `chrome.storage` shim, so you can check the panel in a normal tab. `http://localhost:8642/extension/options.html` works the same way, and saving there updates the mock tab.
- `npm run icons` regenerates the icons.
- `npm run fonts` rebuilds `extension/fonts.js` from `extension/fonts/*.woff2`. The panel uses Bricolage Grotesque, Inter Tight and IBM Plex Mono (SIL Open Font License, see `extension/fonts/licenses`). They are embedded as data and registered with the FontFace API, so they load without any network request or extra permission.

Files: `extension/calc.js` is the pure calculation module (no DOM or Chrome APIs). `page.js` runs in the page's main world and reads the Kendo grids. `content.js` renders the panel. `defaults.js` holds the syllabus rules.
