# DOC-003 — Evidence bookkeeping for UI-002, UI-003, UI-004 (2026-12-09)

Audit 2026-12-08 §7: the three evidence files still showed their acceptance criteria as ⏳ although each task
had a full gate PASS and an independent review PASS (state: all three DONE).

## What changed

| Evidence file | AC lines | Proof each line now points to | "Later changes" note |
|---|---|---|---|
| `evidence/UI-002.md` | 4 × ⏳ → ✅ | gate log `<git-common-dir>/factory/logs/r-20261208-132123-c927/gate-UI-002-2026-12-08T132243187Z.log`, gate table @ wt:fe45ae5f4c, review 2026-12-08T13:31:58Z PASS | same rule shipped by XMAS-001 and kept by XMAS-002 |
| `evidence/UI-003.md` | 5 × ⏳ → ✅ | gate log `…/r-20261208-135227-28f3/gate-UI-003-2026-12-08T140310618Z.log` (after repair 1), gate table @ wt:8ecd23f1e2, re-review 2026-12-08T14:09:34Z PASS | snow adopted by XMAS-001; V2 block replaced by XMAS-002 (same rule, merged reduced-motion block, site-wide via `season-theme-site.js`) |
| `evidence/UI-004.md` | 5 × ⏳ → ✅ | gate log `…/r-20261208-144010-0efb/gate-UI-004-2026-12-08T144141472Z.log`, gate table @ wt:0f7d98af99, review 2026-12-08T14:57:04Z PASS | local-date `seasonFlags` superseded by XMAS-001 Europe/Bucharest `seasonFor`; `season-theme.js` now a re-export; test boundaries moved by XMAS-002 |

Each ✅ keeps the original criterion text and appends "**Proof:** …" with the gate log, the gate table and the
review that confirmed it. No ❌ was needed: every criterion was confirmed by its gate and review.

## History kept

The original "Gate runs", "Review" and "Acceptance criteria evidence" sections are untouched. The supersession
is a new "Later changes (DOC-003, 2026-12-09)" section pointing to `evidence/XMAS-002.md`; nothing was rewritten.
The template's instruction line ("Replace ⏳ with ✅ …") is boilerplate, not a criterion, and stays.

## Repair 1 (review-1)

Review 1 found that `evidence/UI-003.md` named XMAS-001/XMAS-002 without linking the supersession evidence. All three "Later changes" sections now carry a Markdown link `[evidence/XMAS-002.md](XMAS-002.md)` (`grep -c "(XMAS-002.md)"` = 1 in each file).

## Check

`node scripts/factory/factory.mjs validate` → `VALID: 98 tasks, state consistent`.
