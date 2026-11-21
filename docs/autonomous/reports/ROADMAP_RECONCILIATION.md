# MASTER_ROADMAP.md ↔ Meal-Planner V2 Master Spec — reconciliation

_2026-10-14. Read-only comparison. `docs/MASTER_ROADMAP.md` was **not modified, copied or committed**: it remains an untracked file in the main checkout (`/weekly-meal-planner/docs/MASTER_ROADMAP.md`, 272 lines, 20 002 bytes, mtime 2026-08-24 11:39, sha256 `86c56475b53bfcce22b7acd5fcfb6c5b5662ccfa93e76d2a35f80b40de935c3e`). Compared against `docs/autonomous/MEAL_PLANNER_V2_MASTER_SPEC.md` and the backlog on the factory branch._

Legend: **=** consistent · **Δ** different, needs an owner decision · **stale** roadmap fact overtaken by reality · **gap** present in one document only.

## 1. Facts that changed since the roadmap was written (2026-08-24)

| Topic | Roadmap says | Reality / V2 spec | Kind |
|---|---|---|---|
| Recipe corpus | 225 main recipes (§0b, §7); target 500, deficit ~275 | 701 recipes, 94 origins, 53 cuisine hubs, ~10 767 pages (CLAUDE.md on main, 2026-09-30) | stale — the 500 target is exceeded |
| Current phase | NOW = Faza 1 stabilisation (§5); Faza 2 "săpt. 2-3" (1–14 Sep); Faza 3 content engine from 15 Sep | Faza 3 has clearly run (701 recipes). Faza 2 (Recipe Data Foundation pilot + validator) has **not** been delivered: no enrichment schema, no validated pilot overlay (FD-003/FD-004 pending) | stale + Δ (which phase is NOW?) |
| 90-day window | 2026-08-25 → 2026-11-22 | today is week 8 of 12 | info |
| Nutrition on pages | Flag: build data, B2C UI must not show kcal/macros (§2) | Recipe pages already show heuristic kcal for 336/701 recipes and emit JSON-LD `calories` for all (FD-001) — the roadmap does not mention this | Δ → SB-01 |
| Phase-2 inputs | "existing ingredients → canonical ingredient IDs …" (§4) | taxonomy now validates for all 701 recipes (FD-002); 365/701 explicit nutrition values are internally consistent but of unproven accuracy (FD-001) | info (helps Faza 2) |

## 2. Governance and process

| Topic | Roadmap | V2 spec / factory | Kind |
|---|---|---|---|
| Authority | "The only place that says what we do NOW" (role statement); agents must read it first (§0) | V2 spec precedence: brief safety boundaries > CLAUDE.md > PPS flags > roadmap draft (§1). Factory workers cannot read the roadmap (it is not on any branch) | **Δ** — who wins when they disagree? |
| Approval status | "draft pentru review — NU e încă aprobat definitiv" | V2 spec is also a draft for owner review | = (both unapproved) |
| Work intake | NOW = one project, NEXT ≤ 3, LATER needs explicit promotion at the weekly review (§11–12) | Backlog of 46 tasks across 10 areas; only owner-approved batches run (batch-2 = 10 tasks); LATER-type items are BLOCKED/human | Δ — V2 is broader than NEXT; batches are the promotion mechanism, but not tied to the weekly review |
| Commit lanes | Fast lane: commit straight to `main`; heavy lane: branch → preview → merge, STOP and ask for review (§0) | Everything on an isolated local branch; no push, no merge; owner integrates (SB-14) | Δ — factory is stricter than both lanes |
| Weekly review | Sunday, 5 questions (§12) | No link yet | gap — proposal: review factory output + stage the next batch at the same Sunday review |
| Quality gates | PPS §10 checklist for heavy lane; CLAUDE.md invariants for every commit (§10) | Gate automates the CLAUDE.md invariants + build reproducibility; PPS §10 visual/a11y/mobile items stay human | = (V2 automates part of it) |

## 3. Strategy and scope

| Topic | Roadmap | V2 spec | Kind |
|---|---|---|---|
| North Star (`weekly_return`) + commercial chain | §1, §1b | inherited, not redefined | = |
| B2C + Pro, "not a medical tool" | §2 | §1.1, §3.10, SB-11 | = |
| Faza 2 data foundation must also serve future Pro | §2 test, §4 | FD-003 design note must pass the same test | = |
| Content engine / coverage matrix | §7 (5/day, coverage matrix) | no content-production area in V2 | gap — target reached; roadmap needs a new content goal or none |
| SEO growth (Faza 4) | §8, review at each 50-recipe threshold | no SEO tasks in V2 (not in the brief) | gap |
| Monetization experiments (Faza 6) | §2 pricing, §9 | no tasks in V2 (not in the brief) | gap |
| Retention instrumentation (Faza 5) | FUNNEL events | AN-001 (contract test only) | partial |
| Account V2, planner language, household, pantry, adaptive week, community | not in roadmap (LATER list mentions ratings/sharing only) | V2 areas 2, 5, 6, 8, 9 — all blocked on SPEC BLOCKERS except docs/audits | gap (new in V2 brief) |
| Allergens / equipment / 3-meals generator | LATER (§11) | SF-002/SF-004, TC-002/TC-003 blocked; audits allowed | = (V2 keeps them gated) |
| Budget recipes | on hold (§7) | non-goal (§8) | = |

## 4. Batch-2 against the roadmap

| Task | Roadmap anchor | Verdict |
|---|---|---|
| FD-003, FD-004 | NEXT #1 — Faza 2 pilot + validator | aligned (core of the roadmap's next step) |
| SF-001 | Faza 2 "dietary classification" | aligned (audit only) |
| TC-001 | Faza 2 data quality; BRAIN §6 cost rules | aligned (audit only) |
| HH-001, I18N-002, QA-003 | §10 quality gates / CLAUDE.md invariants (fast lane) | aligned |
| AN-001 | Faza 1 DoD (events emit correctly), Faza 5 | aligned |
| GDPR-001 | not in roadmap; cross-cutting legal hygiene | new, documentation only |
| AC-001 | not in roadmap (V2 brief area 2) | new, documentation only (options paper) |

No batch-2 task touches B2C UI, nutrition display, Pro features or anything on the roadmap's LATER list.

## 5. Decisions for the owner (nothing has been changed)

1. **Authority (SB-00):** keep the roadmap as the top strategic document (then V2 spec §1 precedence is updated to match), or let V2 supersede named roadmap sections.
2. **Phase:** declare the current phase (Faza 2 not done although Faza 3 ran past target) and whether V2 batches count as the NEXT items.
3. **Refresh stale facts** in the roadmap (225 → 701, target 500 met) — owner edit, then commit it on `main`.
4. **Heuristic nutrition (SB-01):** the roadmap's display flag should state what happens to the kcal already on recipe pages and in JSON-LD.
5. **Gaps:** add SEO / monetization / content goals to V2, or confirm they stay roadmap-only.
6. **Cadence:** tie batch staging to the Sunday weekly review.

Until these are decided, the factory keeps treating the roadmap as advisory input summarised in V2 spec §1.1, and does not read, edit or commit the file.
