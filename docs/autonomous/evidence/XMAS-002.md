# Evidence — XMAS-002: Port the production holiday package (XMAS-001) into V2

Backlog: IMPLEMENTATION_BACKLOG.md line 1794 · area X · P1 · risk low · gate full

## Acceptance criteria

Replace ⏳ with ✅ and a one-line pointer to the proof (test name, command output, file:line). `done` refuses while any AC lacks ✅.

- AC1 ✅ — `cmp` against `git show 5beeead2d4:<file>` = identical for all 8 (7 files + tests/holiday/holiday.test.mjs); `node scripts/build-holiday-menus.mjs` in V2 regenerates `holiday-menus.generated.js` byte-identical to main. No documented difference needed.
- AC2 ✅ — `public/js/app.js`: import `seasonFor, seasonNow` from `./holiday-season.js` (line 29, replaces UI-004 import); `HOLIDAY_SEASON` + `let holidayMenuModule = null` declared before `setSeasonTheme` IIFE, `mountHolidayMenu()` dynamic `import('./holiday-menu.js')` only when `HOLIDAY_SEASON.menu`; re-mount after `applyTranslations()` in the language switch — same code as main. `season-theme.js` kept only as a re-export of `seasonFor` (no remaining importers). `tests/planner/season-theme.test.mjs`: boundaries now Bucharest instants + a 6 Jan 23:30 UTC = 7 Jan Bucharest case; app.js assertion now checks `seasonFor(seasonNow())`; CSS assertions unchanged — 17/17 pass.
- AC3 ✅ — `analytics.js` first statement `import './season-theme-site.js'` (same line as main); `analytics.min.js` rebuilt by `npm run build` (build:js); `node scripts/smoke-analytics.mjs` → "Funnel measurement foundation verified."; holiday test "site-wide theme … via the shared analytics bundle" passes.
- AC4 ✅ — the winter/holiday block in `style.css` replaced by main's block verbatim (snow html::after z150, lights html::before z140, one reduced-motion rule for both, print hides lights + `.holiday-menu`); main's `XMAS-001 HOLIDAY MENU` section appended, `diff` vs main = identical. No UI-003/UI-004 duplicates left (single rule per selector). `style.min.css` rebuilt; season-theme + winter-snow CSS tests pass on both files.
- AC5 ✅ — `generate-content.mjs`: one line, `<script type="module" src="/js/holiday-plans.js"></script>` after the plan_index analytics tag. Build with the gate's pin `MENU_WEEK=150`: `factory diff XMAS-002` shows 0 FOREIGN files; generated changes = the 14 plan-index pages (diff = that one line) + exactly 14 changed entries in `sitemap.xml` and 14 in `sitemap-lastmod.json`. (A first unpinned build rotated the 154 plan pages + `plan-meals.generated.js`; reverted by rebuilding with MENU_WEEK=150 and restoring both sitemap files from the baseline before regenerating.)
- AC6 ✅ — local build on :4322. 1280 px, 2026-12-15: `.holiday-menu` right after `.hero`, 8 cards / 8 photos loaded, theme-winter + theme-holiday. 2026-12-31: "New Year's Eve Menu", 5 cards / 5 photos. 2027-01-07: theme-winter only, no menu, plan-index Family Weekend card back. 2027-02-01: no classes, no menu. Plan index 2026-12-15: menu card in `.recipe-groups-grid`, 8 photos, no family-sunday link. Recipe page /en/recipes/pierogi/: both theme classes. /ar/ at 1280 and 375: dir=rtl, menu present, no overflow; /en/ at 375: no overflow. 0 JS errors (window error listener empty; console only 404s from `POST /api/event`, no API on the static server). Planner in season: Create My Free Plan → filled state ("Generate another plan", Undo, 7 days), Yakisoba Details opens the PL-016 side panel (photo, ingredients, Replace, full recipe).
- AC7 ✅ — `node --test tests/holiday/ tests/planner/` → 251/251 pass (holiday 27, winter-sticky-header, winter-snow, season-theme 17); full gate: see Gate runs.

## Implementation notes

- Port of production XMAS-001 (main @ 5beeead2d4). Owner grant 2026-12-09 for app.js, analytics.js/.min.js, season-theme.js, style.css/.min.css, generate-content.mjs, sitemap.xml, sitemap-lastmod.json, the 14 plan-index pages, tests/planner/**.
- Always build with `MENU_WEEK=150` (gate pin); an unpinned build rotates the weekly menus outside this task's scope.
- Review 1 low finding (not fixed, does not fail the task): the working copy of `public/js/analytics.js` has CRLF endings; core.autocrlf=true normalizes them on commit, and the content change is the single import line.

## Gate runs

_Started attempt 1 in r-20261209-052436-3ee8 at 2026-12-09T05:25:24.835Z (base 31dde5ccaf)._
_No-commit mode: baseline checkpoint #1; 10608 pre-existing uncommitted file(s) are off-limits to this task: .github/workflows/build-check.yml, CLAUDE.md, api/_lib/recipeRatings.js, api/_lib/requirePremium.js, api/_lib/verifiedIdentity.js, api/chat.js, api/check-access.js, api/check-token.js, api/checkout-config.js, api/coach.js, api/create-checkout-session.js, api/delete-my-data.js …._

## BLOCKED 2026-12-09T05:26:34.322Z

needs owner grant for pre-existing files changed by UI-002/003/004, PL-011 and other DONE-but-uncommitted tasks (grant is human-only); no work done yet

No-commit mode: the task's uncommitted work stays in the working tree; a "blocked" checkpoint records it (factory checkpoints XMAS-002).

_Started attempt 2 in r-20261209-062738-1e03 at 2026-12-09T06:28:18.505Z (base 31dde5ccaf)._
_No-commit mode: baseline checkpoint #3; 10608 pre-existing uncommitted file(s) are off-limits to this task: .github/workflows/build-check.yml, CLAUDE.md, api/_lib/recipeRatings.js, api/_lib/requirePremium.js, api/_lib/verifiedIdentity.js, api/chat.js, api/check-access.js, api/check-token.js, api/checkout-config.js, api/coach.js, api/create-checkout-session.js, api/delete-my-data.js …._

### Gate 2026-12-09T06:45:49.934Z — PASS (full) @ wt:5cfd3a36fa

| result | check | time |
|---|---|---|
| ✅ PASS | factory state valid | 0.0s |
| ✅ PASS | branch guard | 0.0s |
| ✅ PASS | task is RUNNING or REVIEW in this run | 0.0s |
| ✅ PASS | no-commit baseline recorded at task start | 0.0s |
| ✅ PASS | HEAD unchanged since task start (no commits in no-commit mode) | 0.0s |
| ✅ PASS | task has uncommitted changes since start | 0.0s |
| ✅ PASS | ownership: no edits to files that were already modified at task start | 0.0s |
| ✅ PASS | scope | 0.0s |
| ✅ PASS | no curly quotes in public/js/recipes.js | 0.1s |
| ✅ PASS | node --check api/**/*.js + factory scripts | 2.6s |
| ⚠️ WARN | CI node --check list covers every api file (CLAUDE.md invariant 6) | 0.1s |
| ✅ PASS | no secrets committed | 7.0s |
| ✅ PASS | npm test | 210.1s |
| ✅ PASS | task test: node --test tests/holiday/ tests/planner/winter-sticky-header.test.mjs tests/planner/winter-snow.test.mjs tests/planner/season-theme.test.mjs | 2.0s |
| ✅ PASS | build (MENU_WEEK=150) | 43.8s |
| ✅ PASS | npm run validate:plans | 1.5s |
| ✅ PASS | verify-corpus-counts | 4.0s |
| ✅ PASS | validate:budget | 0.8s |
| ✅ PASS | smoke-analytics | 8.1s |
| ✅ PASS | generated output in sync with sources | 6.4s |

## Review 2026-12-09T07:00:26.922Z — PASS @ wt:5cfd3a36fa

All 7 AC met; 8 holiday files byte-identical to main; gate full PASS; 1 low (analytics.js CRLF working copy, normalized by autocrlf)

<details><summary>Reviewer report</summary>

{
  "task": "XMAS-002",
  "head": "wt:5cfd3a36fa",
  "verdict": "PASS",
  "acceptance": [
    { "ac": 1, "met": true, "evidence": "scratch_phase2/review/x002cmp.mjs byte-compares working tree vs `git show 5beeead2d4:<file>`: all 8 files (holiday-season.js, holiday-strings.js, holiday-menus.generated.js, holiday-menu.js, holiday-plans.js, season-theme-site.js, scripts/build-holiday-menus.mjs, tests/holiday/holiday.test.mjs) IDENTICAL, LF." },
    { "ac": 2, "met": true, "evidence": "public/js/app.js:29 imports { seasonFor, seasonNow } from ./holiday-season.js; lines 3909-3926 (HOLIDAY_SEASON, `let holidayMenuModule = null` before the IIFE, mountHolidayMenu with dynamic import gated on HOLIDAY_SEASON.menu) match main app.js:2867-2883; app.js:6894 re-mount after applyTranslations() as main:5844. season-theme.js is only a seasonFor re-export; grep finds no other importer except its test. tests/planner/season-theme.test.mjs uses Bucharest instants + 6 Jan 23:30 UTC case." },
    { "ac": 3, "met": true, "evidence": "analytics.js has `import './season-theme-site.js'` (main's line); analytics.min.js byte-identical to main's and to a fresh `esbuild public/js/analytics.js --bundle --minify` into scratch; smoke-analytics PASS in the full gate." },
    { "ac": 4, "met": true, "evidence": "x002css.mjs: XMAS-001 HOLIDAY MENU block identical to main (157 lines, 0 diffs); snow→lights→reduced-motion region identical (2625 bytes); print block identical; key selector counts equal to main (snow 2, lights 2, prefers-reduced-motion 5, @keyframes 10) → no duplicates. style.min.css byte-identical to fresh `esbuild style.css --minify`." },
    { "ac": 5, "met": true, "evidence": "generate-content.mjs +1 line (holiday-plans.js module script after plan_index analytics tag). factory diff: 14 plan-index pages differ by that line only; sitemap.xml exactly 14 lastmod changes; sitemap-lastmod.json exactly 14 entries, all plan-index URLs. No other generated files; gate 'generated output in sync' PASS." },
    { "ac": 6, "met": true, "evidence": "Builder's server localhost:4322 (served app.js/style.css byte sizes equal worktree). 2026-12-15: menu next sibling after hero, 8 cards, 8 imgs loaded, theme-winter+theme-holiday. 2026-12-31: New Year's Eve Menu, 5 cards, all 5 imgs load when scrolled (lazy). 2027-01-07: winter only, no menu, plan-index family card restored. 2027-02-01: no classes. Plan index 12-15: 8-card menu, family link swapped. /en/recipes/pierogi/: both classes. /ar/ at 375: dir=rtl, 8 cards, scrollWidth 375, no overflowing elements. Console errors only 404 POST /api/event (static server). In season: planner reaches filled state ('Generate another plan'); Details opens PL-016 panel (.pw-rp, Yakisoba)." },
    { "ac": 7, "met": true, "evidence": "Task test command 54/54 pass (holiday 27 incl.); npm test 'all suites green'; gate.mjs --level full GATE PASS (13 checks)." }
  ],
  "defects": [
    { "severity": "low", "verified": true, "file": "public/js/analytics.js", "line": 1, "description": "Working copy of analytics.js has CRLF line endings (129/130 lines) while the task baseline was LF, so `factory diff` shows a whole-file rewrite. core.autocrlf=true normalizes on commit; content change is the single import line.", "reproduction": "node -e counting \r\n in public/js/analytics.js → 129 CRLF / 130 lines; `git config core.autocrlf` → true; `git diff 31dde5ccaf -- public/js/analytics.js` shows only the +import line" }
  ],
  "tests_run": [
    { "command": "node --test tests/holiday/ tests/planner/winter-sticky-header.test.mjs tests/planner/winter-snow.test.mjs tests/planner/season-theme.test.mjs", "exit": 0 },
    { "command": "npm test", "exit": 0 },
    { "command": "node scripts/factory/gate.mjs --level full", "exit": 0 },
    { "command": "node scratch_phase2/review/x002cmp.mjs (byte compare vs 5beeead2d4)", "exit": 0 },
    { "command": "node scratch_phase2/review/x002css.mjs (CSS block compare vs main)", "exit": 0 },
    { "command": "esbuild style.css / analytics.js rebuilt into scratch and byte-compared", "exit": 0 }
  ],
  "notes": "factory diff --json fingerprint wt:5cfd3a36fac5… matches submit; no FOREIGN files; all changed files within Scope; gate ownership PASS for granted pre-existing files. The gate WARN about api/chat.js, check-token.js, coach.js missing from build-check.yml node --check list is pre-existing and unrelated."
}

</details>
