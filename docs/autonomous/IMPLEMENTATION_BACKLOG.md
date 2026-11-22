# Meal-Planner V2 — Implementation Backlog

_Canonical task definitions for the autonomous factory. Runtime status lives in [AUTONOMOUS_STATE.json](AUTONOMOUS_STATE.json) — run `node scripts/factory/factory.mjs status` for the live view. Requirements and SPEC BLOCKERS (SB-xx) are defined in [MEAL_PLANNER_V2_MASTER_SPEC.md](MEAL_PLANNER_V2_MASTER_SPEC.md); execution rules in [AGENT_WORKFLOW.md](AGENT_WORKFLOW.md)._

## How to read and edit this file

Each task is one `### <ID> — <title>` block, parsed by `scripts/factory/lib/backlog.mjs` (`factory validate` must stay green):

```
### FD-001 — Title
**Meta:** area=1 · priority=P1 · risk=low · deps=none · gate=quick · autonomy=auto [· pilot=yes] [· blocker=SB-02]
**Scope:** `scripts/audit/**`, `tests/audit/**`          ← files the task may change (globs); docs/autonomous/** is always allowed
**Goal.** …
**Acceptance criteria:**
1. … (each becomes an "ACn" line in docs/autonomous/evidence/<ID>.md)
**Test commands:**
- `node --test tests/audit/x.test.mjs`                    ← run by the gate after `npm test`
**Sources:** …
```

- **priority** P0 (skips the queue: payments, security, data corruption, production bug) … P3. **risk** high ⇒ never autonomous. **gate** `quick` = invariants + `npm test` + task tests; `full` = quick + reproducible build + corpus/plan/analytics validators.
- **autonomy=human** ⇒ the worker never picks it (shown as BLOCKED "APPROVAL REQUIRED"). **blocker=SB-xx** ⇒ BLOCKED until the owner resolves the decision in the master spec §6.
- Adding a task: append a block, then `node scripts/factory/factory.mjs sync` (a human, while no run holds the lock). Never renumber existing IDs.
- **Pilot mode** was on for the 5 `pilot=yes` tasks (all DONE 2026-10-14). The next work queue is the owner-approved **batch** in `config.batch` (staged with `factory set-batch`, activated with `factory activate-batch` — AGENT_WORKFLOW §8). Nothing outside the active batch is picked.

Areas: 1 Food data/nutrition · 2 Account & planner language · 3 Safety & hard constraints · 4 Advanced planning · 5 Household · 6 Pantry & substitutions · 7 Time/equipment/leftovers/costs · 8 Adaptive week & taste memory · 9 Reviews/Discover/Community · 10 Professional · X cross-cutting (QA, I18N, GDPR, SEC, AN, MOB, PDF).

---

## Pilot (5 low-risk tasks — run supervised first)

### QA-001 — CI syntax-check list covers every API file

**Meta:** area=X · priority=P1 · risk=low · deps=none · gate=quick · autonomy=auto · pilot=yes
**Scope:** `.github/workflows/build-check.yml`, `tests/ci/**`

**Goal.** CLAUDE.md invariant 6: step 5 of `build-check.yml` runs `node --check` over a hard-coded list, and new handlers silently go unchecked. Today `api/check-token.js` and `api/_lib/rateLimiter.js` are missing (the factory gate reports this as a WARN).

**Acceptance criteria:**
1. Every file returned by `git ls-files 'api/*.js' 'api/_lib/*.js'` appears in the step-5 list of `.github/workflows/build-check.yml` (adds at least `api/check-token.js` and `api/_lib/rateLimiter.js`).
2. `tests/ci/api-syntax-list.test.mjs` (node:test) fails when an API file is missing from that list and passes on the fixed workflow; it is picked up by `npm test`.
3. The workflow diff touches only the step-5 file list (no other step, trigger or permission changes).
4. The gate's "CI node --check list covers every api file" check reports PASS (was WARN).

**Test commands:**
- `node --test tests/ci/api-syntax-list.test.mjs`

**Sources:** CLAUDE.md pre-commit invariant 6; `.github/workflows/build-check.yml` step 5.

### I18N-001 — 14-language completeness guard for the recipe corpora

**Meta:** area=X · priority=P1 · risk=low · deps=none · gate=quick · autonomy=auto · pilot=yes
**Scope:** `tests/content/**`

**Goal.** CLAUDE.md invariant 3 (all 14 codes on every multilingual field) is only checked by hand. Add an automated ratchet so regressions fail `npm test`.

**Acceptance criteria:**
1. `tests/content/recipes-i18n.test.mjs` imports `public/js/recipes.js` and, for every recipe, checks each multilingual field (any object whose keys are language codes — e.g. `name`, `origin`, `category`, `originText`, `ingredients`, `howIsMade`, `featureCards`) has all 14 codes `ro en es fr de pt ru ar zh ja hi tr it ko` with non-empty values, and that per-locale arrays (e.g. `ingredients`, `howIsMade`) have equal length across locales.
2. The same checks run for `public/js/recipes-budget.js`.
3. Existing violations (if any) are recorded in `tests/content/i18n-baseline.json`; the test fails on any violation not in the baseline AND on any baseline entry that no longer occurs (so the baseline only shrinks). Evidence states the baseline size.
4. The test runs in under 10 s and is executed by `npm test`.
5. No recipe data is modified by this task.

**Test commands:**
- `node --test tests/content/recipes-i18n.test.mjs`

**Sources:** CLAUDE.md invariant 3; RESP §6; PHASE_M §4 (no mixed-language content).

### FD-001 — Nutrition coverage and plausibility audit (read-only)

**Meta:** area=1 · priority=P1 · risk=low · deps=none · gate=quick · autonomy=auto · pilot=yes
**Scope:** `scripts/audit/**`, `tests/audit/**`

**Goal.** Quantify the state of nutrition data before Faza 2 enrichment and before the owner decides SB-01/SB-02: 365/701 recipes have `nutrition`, 336 receive heuristic values from `recipeNutrition()` on their pages and in JSON-LD.

**Acceptance criteria:**
1. `node scripts/audit/nutrition-audit.mjs` (no network, deterministic) reports: recipes with/without `nutrition`; per-field completeness (`cal, prot, carb, fat, fib`); Atwater consistency per recipe, flagging relative deviation > 20 % between `cal` and `4·prot + 4·carb + 9·fat`; implausible values (`cal ≤ 0` or `> 2000` per serving, negative macros, `fib > carb`).
2. It reports how many recipes fall back to the `recipeNutrition()` heuristic in `scripts/generate-content.mjs` (i.e. have no `nutrition`) — reading data only, not modifying the generator.
3. `--write` saves `docs/autonomous/reports/FD-001-nutrition-audit.md` (summary table + full list of flagged recipes: id, EN name, reason) and the committed report matches the script output; `--json` prints machine-readable output.
4. `tests/audit/nutrition-audit.test.mjs` covers the Atwater/plausibility functions on fixtures (including zero/missing fields) and runs the script on the real corpus expecting exit 0.
5. No change under `public/`, to `scripts/generate-content.mjs` or to recipe data.

**Test commands:**
- `node --test tests/audit/nutrition-audit.test.mjs`
- `node scripts/audit/nutrition-audit.mjs --json`

**Sources:** MASTER_ROADMAP §4 Faza 2; REPOSITORY_AUDIT Risk 12; RECIPE_PAGE_QUALITY_AUDIT M2; PLANNER_BRAIN_SPEC §9 item 3 ("kcal only after an audit of the nutrition field").

### FD-002 — Full taxonomy validation green (30 recipes without cuisineId)

**Meta:** area=1 · priority=P1 · risk=low · deps=none · gate=full · autonomy=auto · pilot=yes
**Scope:** `scripts/taxonomy/**`, `scripts/migrate/**`, `scripts/run-tests.mjs`, `public/data/**`, `public/**/*.html`, `public/sitemap.xml`, `public/js/*.generated.js`

**Goal.** `node scripts/migrate/validate-full.mjs` exits 1: 30 recipes (ids 409–413, 690+, from the newer country batches) resolve to `cuisineId 'null'`, so the canonical-ingredient/cuisine layer that Faza 2 builds on is incomplete.

**Acceptance criteria:**
1. `node scripts/migrate/validate-full.mjs` exits 0.
2. Root cause is written in the evidence (which origins lack a canonical cuisine entry or alias). The fix adds the missing canonical cuisines/aliases to the taxonomy (with every locale label the file's schema requires) — the validator is not weakened and no recipe is excluded to make it pass.
3. Every generated artifact affected by the taxonomy change (e.g. `public/data/recipe-search-index.*.json`) is regenerated with the normal build and committed; the full gate passes (reproducible build, corpus counts, plan parity).
4. `scripts/migrate/validate-full.mjs` is added to the LEGACY list in `scripts/run-tests.mjs` so `npm test` guards it.

**Test commands:**
- `node scripts/migrate/validate-full.mjs`
- `node scripts/taxonomy/validate.mjs`

**Sources:** MASTER_ROADMAP §0b (taxonomy is live — extend, don't rebuild); `docs/ai/CUISINE_CANONICAL_MAP.md`.

### QA-002 — Repair the two failing search suites

**Meta:** area=X · priority=P1 · risk=low · deps=none · gate=full · autonomy=auto · pilot=yes
**Scope:** `scripts/test-search.mjs`, `scripts/test-full-search.mjs`, `scripts/run-tests.mjs`, `scripts/build-search-index.mjs`, `scripts/build-full-index.mjs`, `public/js/recipe-search.js`, `public/data/**`

**Goal.** Two headless search suites exit 1 and are therefore not run anywhere: `scripts/test-search.mjs` (`filter maxTime<=20 → got [13,15,30]`) and `scripts/test-full-search.mjs` (fixed-id expectations such as "chicken → has 9 & 187" no longer hold with 701 recipes).

**Acceptance criteria:**
1. The root cause of the `maxTime<=20` failure is identified in the evidence. If it is a real filter defect, it is fixed in the search code with a regression assertion; if it is a fixture/expectation error, the test is corrected with a justification comment. Either way the evidence shows before/after output.
2. In `scripts/test-full-search.mjs`, expectations change only where the failure is ranking drift from corpus growth; every changed expectation keeps the relevance intent (e.g. "results for 'chicken' are chicken recipes", asserted via ingredient concept or a set membership rather than two fixed ids) and has a one-line comment saying why.
3. Both scripts exit 0 and are added to the LEGACY list in `scripts/run-tests.mjs`.
4. No ranking/behaviour change in the Recipe Explorer unless AC1 found a real defect.

**Test commands:**
- `node scripts/test-search.mjs`
- `node scripts/test-full-search.mjs`

**Sources:** MASTER_ROADMAP §0b (search indexes, Explorer are live systems).

---

## Area 1 — Food Data / Nutrition V2

### FD-003 — Enrichment data contract v2 (schema + validator, fixtures only)

**Meta:** area=1 · priority=P2 · risk=low · deps=FD-001,FD-002 · gate=quick · autonomy=auto
**Scope:** `scripts/enrichment/**`, `tests/enrichment/**`

**Goal.** Faza 2 needs a schema that layers over `recipes.js` (no migration): per recipe id → canonical ingredient ids, normalized quantity/unit per ingredient line, nutrition per serving with provenance, allergens, dietary classification, equipment/method. Define it and its validator now, without real values.

**Acceptance criteria:**
1. `scripts/enrichment/schema.mjs` documents and exports the overlay shape keyed by recipe id; every value carries provenance (`source`, `verified`, `updatedAt`) so heuristic data can never pass as verified.
2. `scripts/enrichment/validate.mjs <file>` validates an overlay against the schema and against the corpus (recipe ids exist, ingredient line indexes exist in every locale, canonical ingredient ids exist in `scripts/taxonomy/ingredients.mjs`, units from an explicit list), exiting non-zero with readable errors.
3. Fixture overlays (valid + invalid) under `tests/enrichment/fixtures/` drive `tests/enrichment/validate.test.mjs`; any nutrition numbers in fixtures are obviously synthetic (e.g. recipe id 999999, `source: "fixture"`, `verified: false`) and are never derived from real recipes.
4. A design note `docs/autonomous/reports/FD-003-enrichment-contract.md` explains how the overlay serves B2C filters/SEO and a future Pro generator (roadmap §2 test) and lists which fields stay empty until SB-02/SB-05 are resolved.
5. No change to `public/` or recipe data.

**Test commands:**
- `node --test tests/enrichment/validate.test.mjs`
- `node scripts/factory/check-doc.mjs docs/autonomous/reports/FD-003-enrichment-contract.md "Overlay shape" "Provenance" "Open fields"`

**Sources:** MASTER_ROADMAP §2, §4 Faza 2, §0b; MASTER_SPEC §3.1.

### FD-004 — Pilot overlay: canonical ingredients and normalized quantities for the 20 pilot recipes

**Meta:** area=1 · priority=P2 · risk=low · deps=FD-003 · gate=quick · autonomy=auto
**Scope:** `scripts/enrichment/**`, `tests/enrichment/**`, `data/enrichment/**`

**Goal.** Exercise the contract on real data that needs no external source: the 20 recipes already hand-mapped in `scripts/taxonomy/pilot.mjs`.

**Acceptance criteria:**
1. `data/enrichment/pilot.overlay.json` covers exactly the recipe ids of `scripts/taxonomy/pilot.mjs`, with canonical ingredient ids and normalized `{qty, unit}` per ingredient line, derived from the EN line and cross-checked against at least two other locales.
2. Lines that cannot be normalized are marked `unresolved` with a reason — never guessed.
3. `node scripts/enrichment/validate.mjs data/enrichment/pilot.overlay.json` exits 0.
4. **No nutrition, allergen or diet values at all** in the overlay (owner condition 2026-10-14: no unverified nutrition may be published or exposed). The validator rejects a pilot overlay that contains any such value, and every machine-derived field carries `verified: false`.
5. **Not exposed anywhere:** the overlay lives outside `public/`; a test asserts that nothing under `public/`, `api/` or `scripts/generate-content.mjs` imports or reads `data/enrichment/**`, so no page, JSON-LD, search index or PDF can show it.
6. Evidence reports coverage: lines resolved / unresolved per recipe, and states whether `data/` is reachable through GitHub Pages once merged (repo-root hosting) so the owner can decide before integration.

**Test commands:**
- `node scripts/enrichment/validate.mjs data/enrichment/pilot.overlay.json`
- `node --test tests/enrichment/validate.test.mjs`
- `node --test tests/enrichment/not-exposed.test.mjs`

**Sources:** MASTER_ROADMAP §4 Faza 2 ("pilot 10-20 recipes + validator"); owner condition 2026-10-14.

### FD-005 — Pilot nutrition values from the chosen source

**Meta:** area=1 · priority=P2 · risk=medium · deps=FD-004 · gate=quick · autonomy=auto · blocker=SB-02
**Scope:** `scripts/enrichment/**`, `tests/enrichment/**`, `data/enrichment/**`

**Goal.** Fill per-serving nutrition for the pilot overlay using the source and method the owner chooses in SB-02.

**Acceptance criteria:**
1. Values computed with the documented method; provenance set to the chosen source.
2. Atwater consistency within 15 % for every pilot recipe or explained.
3. Comparison table vs the current `nutrition` values in `recipes.js` (where present) in the evidence.

**Test commands:**
- `node scripts/enrichment/validate.mjs data/enrichment/pilot.overlay.json`

**Sources:** MASTER_SPEC SB-02.

### FD-006 — Apply the owner's decision on heuristic nutrition (pages + JSON-LD)

**Meta:** area=1 · priority=P1 · risk=medium · deps=FD-001 · gate=full · autonomy=human · blocker=SB-01
**Scope:** `scripts/generate-content.mjs`, `public/**/*.html`, `public/sitemap.xml`

**Goal.** Implement whatever SB-01 decides for the 336 recipes whose nutrition is heuristic (keep/hide/drop from structured data). Touches the SEO generator (REPOSITORY_AUDIT §6: never change blindly) ⇒ human-supervised.

**Acceptance criteria:**
1. Generator behaviour matches the SB-01 decision for all 14 locales.
2. Full gate passes; page and sitemap counts unchanged.
3. Evidence lists before/after JSON-LD for one recipe with and one without verified nutrition.

**Test commands:**
- `node scripts/verify-corpus-counts.mjs`

**Sources:** MASTER_SPEC SB-01; REPOSITORY_AUDIT Risk 12.

### FD-007 — Ingredient-concept extraction misses (e.g. "chicken thighs and drumsticks")

**Meta:** area=1 · priority=P3 · risk=low · deps=none · gate=full · autonomy=auto
**Scope:** `scripts/migrate/**`, `scripts/taxonomy/**`, `public/data/**`

**Goal.** Found in the pilot (QA-002): recipe 134 "Chicken Paprikash" has no `chicken` concept although its EN line is "1.5 kg bone-in, skin-on chicken thighs and drumsticks". Concept tags drive search relevance and will drive Faza 2 enrichment.

**Acceptance criteria:**
1. Root cause of the miss for recipe 134 identified (which rule in `scripts/migrate/lib.mjs` / `concept-rules.mjs` rejects the line) and fixed without lowering precision elsewhere.
2. A regression case for that line is added to `scripts/migrate/test-precision.mjs` (fails before, passes after).
3. Evidence lists every other recipe whose concept set changed and why; `node scripts/test-full-search.mjs` and `node scripts/migrate/validate-full.mjs` stay green; regenerated indexes committed (full gate).

**Test commands:**
- `node scripts/migrate/test-precision.mjs`
- `node scripts/test-full-search.mjs`

**Sources:** QA-002 evidence (side finding).

---

## Area 2 — Account V2 and independent planner language

### AC-001 — Account V2 options paper (decision-ready, no code)

**Meta:** area=2 · priority=P2 · risk=low · deps=none · gate=quick · autonomy=auto
**Scope:** `docs/autonomous/reports/**`

**Goal.** Give the owner what is needed to decide SB-03 and SB-04: an evidence-based description of today's identity model and 2–3 options for Account V2 and for an independent planner language, with trade-offs. No requirement is invented — each option is labelled as an option.

**Acceptance criteria:**
1. `docs/autonomous/reports/AC-001-account-v2-options.md` documents the current identity/premium flow with file:line references (`api/check-access.js`, `api/_lib/requirePremium.js`, `mp:lastEmail`, `mp:anon`, language resolution in `public/js/app.js`).
2. It lists all localStorage keys the app writes, what each holds and whether it is personal data.
3. It presents options (e.g. email-only + server-side favorites; Supabase Auth magic link; status quo) with security, GDPR, cost and migration impact for each, plus the planner-language surfaces affected (planner UI, plan recipe names, shopping list, PDF).
4. It ends with the explicit questions the owner must answer, mapped to SB-03/SB-04.

**Test commands:**
- `node scripts/factory/check-doc.mjs docs/autonomous/reports/AC-001-account-v2-options.md "Current identity model" "Local storage inventory" "Options" "Questions for the owner"`

**Sources:** MASTER_SPEC §3.2; HOMEPAGE_PREMIUM_AUDIT_V2 #4, #7; SAAS_PLAN (superseded, proposed tables).

### AC-002 — Independent planner language

**Meta:** area=2 · priority=P2 · risk=medium · deps=AC-001 · gate=full · autonomy=human · blocker=SB-03,SB-04,SB-13
**Scope:** `public/js/app.js`, `public/js/i18n.js`, `tests/planner/**`

**Goal.** Implement the planner-language behaviour decided in SB-04 (heavy lane: planner).

**Acceptance criteria:**
1. Behaviour matches the SB-04 decision on every listed surface, in all 14 languages.
2. Existing saved plans keep working (no loss of `mp:plan` data).
3. PPS §10 quality checklist completed in evidence.

**Test commands:**
- `npm test`

**Sources:** MASTER_SPEC SB-04.

### AC-003 — Account V2 implementation

**Meta:** area=2 · priority=P3 · risk=high · deps=AC-001 · gate=full · autonomy=human · blocker=SB-03,SB-12
**Scope:** `api/**`, `public/js/**`, `supabase/**`

**Goal.** Implement the account model chosen in SB-03. Involves auth, database schema and personal data ⇒ never autonomous; production migrations need explicit approval.

**Acceptance criteria:**
1. Matches the SB-03 decision; RLS on every new table; no `.single()` on `tokens`.
2. Migration files are additive and reviewed; nothing applied to production by an agent.

**Test commands:**
- `npm test`

**Sources:** MASTER_SPEC SB-03; SAAS_PLAN security rules.

---

## Area 3 — Safety and hard constraints

### SF-001 — Diet-tag consistency audit (vegetarian / vegan)

**Meta:** area=3 · priority=P1 · risk=low · deps=none · gate=quick · autonomy=auto
**Scope:** `scripts/audit/**`, `tests/audit/**`

**Goal.** Vegetarian/vegan labels come from regex (`recipes-meta.js` `fillDefaults()`, planner chip regex in `app.js`). A wrong "vegetarian" label is a safety/trust defect. Measure it before anything else is built on it.

**Acceptance criteria:**
1. `node scripts/audit/diet-tags-audit.mjs` lists, per recipe, the effective diet tags (explicit meta vs regex default) and flags conflicts: a vegetarian/vegan tag while any locale's ingredients mention meat, fish, seafood, gelatin, lard, fish/oyster sauce, anchovy, bone broth/stock (and for vegan additionally dairy, eggs, honey) — the term list lives in one documented constant with all 14 locales where available.
2. It also flags the reverse (clearly vegetarian recipes not tagged) separately, as lower severity.
3. `--write` saves `docs/autonomous/reports/SF-001-diet-tags-audit.md` with counts and the full conflict list (id, EN name, tag, offending ingredient line).
4. `tests/audit/diet-tags-audit.test.mjs` covers the matcher on fixtures, including false-positive traps (e.g. "eggplant", "coconut milk", "vegetable stock").
5. Read-only: no data change.

**Test commands:**
- `node --test tests/audit/diet-tags-audit.test.mjs`
- `node scripts/audit/diet-tags-audit.mjs --json`

**Sources:** MASTER_SPEC §3.3; CULINARY_METADATA_VALIDATION ("a missing badge is better than a fake badge").

### SF-002 — Allergen data model and verification workflow

**Meta:** area=3 · priority=P2 · risk=medium · deps=FD-003 · gate=quick · autonomy=auto · blocker=SB-05
**Scope:** `scripts/enrichment/**`, `tests/enrichment/**`, `docs/autonomous/reports/**`

**Goal.** Once SB-05 fixes the allergen list and verification standard, add allergens to the enrichment contract with a verification state per recipe (unverified ≠ allergen-free).

**Acceptance criteria:**
1. Allergen ids, 14-locale labels and verification states added to the schema and validator.
2. The validator refuses "allergen-free" claims without a verified review record.

**Test commands:**
- `node --test tests/enrichment/validate.test.mjs`

**Sources:** MASTER_SPEC SB-05; MASTER_ROADMAP §2 ("not a medical tool").

### SF-003 — Correct wrong vegetarian/vegan labels and make the vegetarian filter fail-safe

**Meta:** area=3 · priority=P0 · risk=medium · deps=SF-001 · gate=full · autonomy=auto
**Scope:** `public/js/recipes-meta.js`, `public/js/recipes-meta.min.js`, `public/js/app.js`, `public/js/diet-filter.js`, `public/js/planner-core.js`, `scripts/generate-content.mjs`, `scripts/discovery-config.mjs`, `scripts/audit/**`, `tests/audit/**`, `tests/planner/**`, `public/**/*.html`, `public/sitemap.xml`, `public/data/**`, `public/js/*.generated.js`
_Scope note: `public/js/planner-core.js` added by owner decision 2026-10-15 (see OWNER_DECISIONS.md) — pure planner logic moved out of `app.js` for behavioural tests after review round 1._

**Goal.** SF-001 (report `docs/autonomous/reports/SF-001-diet-tags-audit.md`) found 16 recipes wrongly tagged `vegetarian`, 3 wrongly tagged `vegan`, and 47 recipes with meat or fish that pass the planner's "vegetarian" filter. Two root causes: `fillDefaults()` in `recipes-meta.js` adds `vegetarian`/`vegan` whenever its meat regex finds nothing (unknown ingredients are treated as safe), and the planner chip in `app.js` uses a short negative regex over the RO lines. Owner priority **P0** (2026-10-14): labels shown to users are safety-relevant. AC1–AC5 are the owner's mandatory criteria of 2026-10-14.

**Acceptance criteria:**
1. **None of the 47 known violations remains eligible in vegetarian mode.** The planner "vegetarian" filter no longer uses a negative ingredient regex: it admits a recipe only if the recipe carries a verified `vegetarian` or `vegan` label. The rule lives in one importable function (e.g. `public/js/diet-filter.js`) that `app.js` uses; `tests/planner/vegetarian-filter.test.mjs` pins all 47 ids from the SF-001 report, plus the 16 + 3 below, as not eligible.
2. **The 16 wrong `vegetarian` labels and the 3 wrong `vegan` labels are corrected** (43, 91, 211, 267, 285, 392, 418, 427, 459, 470, 543, 560, 564, 603, 607, 626; vegan 14, 42, 70). Each correction is listed in the evidence with the offending ingredient line.
3. **No automatic classification of unknown ingredients as safe.** `fillDefaults()` no longer adds `vegetarian`/`vegan` because a regex found nothing; these labels come only from hand-authored entries or an explicit, reviewed list. Every default recipe that keeps a vegetarian/vegan label is verified one by one (all-locale audit shows no animal term **and** the full EN ingredient list was read) and listed with its verification in `docs/autonomous/reports/SF-003-diet-label-review.md`; anything not verified loses the label. A test asserts that a recipe without a reviewed label is not vegetarian (newly added recipes start unlabelled).
4. **Optional and ambiguous cases are decided by a written rule**, recorded per case in the evidence (at least 14 Borscht, 324 Lablabi, 12 Dhal, 467 Romanian Eggplant Salad, 624 Cornbread, 401 Moin Moin, 611 Mahshi, plus any new ones). Rule: a label is kept only if the vegetarian/vegan option is explicit in that ingredient line in **all 14 locales** (e.g. "beef or vegetable broth", "ghee (or vegetable oil)") or the animal item is explicitly optional; an unspecified stock/bouillon counts as unknown and the label is removed; if a locale's translation drops the stated alternative, the label is removed and the translation gap is listed for a follow-up.
5. **Regression tests and an independent audit:** `node scripts/audit/diet-tags-audit.mjs` (updated to evaluate the new filter function instead of the old chip regex) reports 0 high-severity label conflicts and 0 filter leaks; the tests below pass; the full gate is green with regenerated pages/indexes committed; the reviewer re-runs the audit and checks at least 20 kept labels against the recipe text.
6. No recipe text (names, ingredients, steps) is edited in this task — only labels, filter logic, default-label logic, tests and regenerated output.
7. **No silent relaxation of a diet constraint** (owner check, 2026-10-15). Found before start: `getGenerationPool()` in `app.js` falls back to the whole corpus when a filtered pool has < 2 recipes; filter chips combine by OR, so "vegetarian + quick" admits quick meat dishes; `autoPlanMeals()` in `generate-content.mjs` tops a short plan up "from the corpus", i.e. with non-vegetarian recipes — and the published W42 vegetarian plan contains 603 Cuy Asado and 607 Nkwobi. Required: the vegetarian constraint is applied as AND to whatever other chips select; the planner never falls back outside the constraint (a too-small pool leaves slots empty instead); reroll and picker recommendations (same pool) respect it; the SEO vegetarian plan never tops up outside the constraint (repeats within the pool, or the build fails loudly below a stated minimum of distinct recipes). Tests cover each path.
8. **Availability and diversity after the change** (owner check, 2026-10-15), in `docs/autonomous/reports/SF-003-diet-label-review.md`: verified vegetarian/vegan counts (total and main meals), distribution by category and cuisine; a simulation of the planner's vegetarian week generation over ≥ 200 seeds (slot fill rate, distinct recipes and countries per week) and of the SEO vegetarian plan over ≥ 12 consecutive `MENU_WEEK`s (distinct recipes, zero non-vegetarian). Any shortfall (e.g. fill rate < 100 %) is reported with numbers, never hidden.

**Test commands:**
- `node --test tests/planner/vegetarian-filter.test.mjs`
- `node --test tests/planner/diet-availability.test.mjs`
- `node --test tests/audit/diet-tags-audit.test.mjs`
- `node scripts/audit/diet-tags-audit.mjs --json`

**Sources:** SF-001 report and evidence; owner decision 2026-10-14 (P0, mandatory criteria); CULINARY_METADATA_VALIDATION ("a missing badge is better than a fake badge").

### SF-004 — Hard-constraint enforcement in the generator

**Meta:** area=3 · priority=P2 · risk=high · deps=SF-002,SF-003 · gate=full · autonomy=human · blocker=SB-05,SB-13
**Scope:** `public/js/app.js`, `tests/planner/**`

**Goal.** Make exclusions (diet, allergens) hard constraints in `smartPickWeek()`/reroll/picker. Heavy lane + safety ⇒ human.

**Acceptance criteria:**
1. No generated, rerolled or recommended recipe violates an active hard constraint (property test over many seeds).
2. UI wording follows SB-05.

**Test commands:**
- `npm test`

**Sources:** MASTER_SPEC SB-05.

---

## Area 4 — Advanced planning

### SF-005 — Dietary vocabulary hardening (SF-003 residual findings)

**Meta:** area=3 · priority=P1 · risk=medium · deps=SF-003 · gate=full · autonomy=auto
**Scope:** `scripts/audit/**`, `tests/audit/**`, `tests/planner/**`, `public/js/recipes-meta.js`, `public/**/*.html`, `public/sitemap.xml`, `public/data/**`, `public/js/*.generated.js`
_Owner request 2026-10-15, asked for as "SF-004": that id already belongs to "Hard-constraint enforcement in the generator", so the next free id is used (OWNER_DECISIONS.md)._

**Goal.** Close the low findings of SF-003 review round 3 (`docs/autonomous/evidence/SF-003.review-3.json`) without weakening anything SF-003 established. **Limits (owner, 2026-10-15):** the recall floors of `tests/audit/diet-vocabulary-coverage.test.mjs` measure how well each locale's vocabulary agrees with the EN line on the same ingredient index — they are quality indicators for the audit, **not food-safety guarantees**; "zero known violations" means that no violation is known after the audits, tests and reviews performed, **not that none is possible**. Label decisions keep following SF-003's fail-safe rules (unknown ⇒ no label).

**Acceptance criteria:**
1. **ja 「だし」:** bare hiragana だし is detected and its contexts are told apart — dashi as fish/bonito stock (flesh), explicitly vegetable/kombu/shiitake dashi (野菜だし, 昆布だし, しいたけだし: clean), generic "broth" mirroring an unspecified EN stock (unspecified stock) — with no false positives on words containing the syllables (e.g. ただし "however"). Probes for each context in the coverage test; the eligible recipes using だし (266, 329, 555) are re-checked and the decision recorded.
2. **tr "et bulyon"** is classified as flesh (meat bouillon), not only as unspecified stock; probe added.
3. **ro "supă de oase"** (bone broth) is classified as flesh; probe added.
4. **en "dripping"** (beef/pork dripping used as a fat) is classified as flesh, with traps for non-fat uses decided by a corpus check; probe added.
5. **Report wording:** the stale "tomato words" in the marker sentence of `docs/autonomous/reports/SF-003-diet-label-review.md` is corrected at its source (`scripts/audit/diet-label-review.mjs`, derived from the current ACCEPTED rules) and the report re-renders byte-identical.
6. **161 Fasolada:** a regression test pins why the vegetarian label is kept — the tr method uses "et suyu" only to describe the pot liquid, never as an instruction to add meat stock, and the tr ingredient line states "su (veya sebze suyu)"; the test fails if either changes (evidence-presence check like 611's), and the justification is written in `scripts/audit/diet-decisions.mjs` and the report.
7. **es "manteca" in 561 and 563:** investigated without assuming butter or lard — the EN line, the other 12 locales, the recipe's origin and regional usage are recorded per recipe; the decision follows SF-003's rules (the label stays only with consistent positive evidence for a vegetarian fat; otherwise it is removed, or the es line is listed as a translation gap for an I18N fix). "manteca" is not added to either vocabulary list without context rules and probes.
8. **No regression and stated limits:** the recall floors do not drop (raise them if recall improves), all SF-003 tests pass, the audit stays at 0 high / 0 medium, any label change regenerates pages with the generated output in sync, and the limits paragraph above appears in the report's coverage section.

**Test commands:**
- `node --test tests/audit/diet-vocabulary-coverage.test.mjs`
- `node --test tests/planner/vegetarian-filter.test.mjs`
- `node --test tests/audit/diet-tags-audit.test.mjs`
- `node scripts/audit/diet-tags-audit.mjs --json`

**Sources:** SF-003 review round 3 (`docs/autonomous/evidence/SF-003.review-3.json`); owner decision 2026-10-15 (OWNER_DECISIONS.md).

---

### PL-001 — Case-insensitive meal-category guard (no desserts/sides in lunch/dinner)

**Meta:** area=4 · priority=P1 · risk=medium · deps=none · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `scripts/generate-content.mjs`, `tests/planner/**`, `public/**/*.html`, `public/sitemap.xml`, `public/js/plan-meals.generated.js`, `public/data/**`

_Delivered on `main` outside the factory (2026-11-21, `bbc067f`): `public/js/meal-category.js` + `scripts/plan-picker.mjs`, `tests/meal-category.test.mjs` (17 tests, CI step 6c), write-up `docs/ai/PL-001_MEAL_CATEGORY_GUARD.md`. Recorded DONE by owner decision 2026-11-21 (OWNER_DECISIONS.md); the AC below are the original factory wording — the test lives at `tests/meal-category.test.mjs`, not `tests/planner/`._

**Goal.** The non-main-meal guard compares exact EN category strings (`app.js` ~l.637; `NON_MEAL_CATEGORIES` in `generate-content.mjs`) while the data mixes "Side Dish"/"Side dish", "Main Course"/"Main course"/"Main". Desserts or sides can therefore land in lunch/dinner slots and in the weekly SEO plans — the exact thing the guard exists to prevent.

**Acceptance criteria:**
1. `tests/planner/meal-category.test.mjs` enumerates every distinct `category.en` value in `recipes.js` and asserts each is classified as main or non-main by one shared normalized (case/whitespace-insensitive) rule; it fails on an unclassified new value.
2. Both guards (`app.js` runtime and `generate-content.mjs` build) use that same rule; Salad stays eligible in the build pool as today.
3. Evidence lists recipes whose eligibility changed and the plan pages that changed as a result (with `MENU_WEEK` pinned by the gate, any plan diff is caused by this fix only).
4. `npm run validate:plans` and the full gate pass; regenerated pages committed.
5. No recipe data is edited.

**Test commands:**
- `node --test tests/planner/meal-category.test.mjs`
- `npm run validate:plans`

**Sources:** MASTER_SPEC §3.4; project memory "no Tiramisu at dinner"; PPS §10 (heavy lane — output waits for owner review, as all factory output does).

### PL-002 — "Use last week's plan" (plan history)

**Meta:** area=4 · priority=P2 · risk=medium · deps=none · gate=full · autonomy=human · blocker=SB-13
**Scope:** `public/js/app.js`, `public/js/i18n.js`, `tests/planner/**`

**Goal.** BRAIN §9 item 1 — first planner feature after the deadline. Heavy lane: needs mockup + feedback.

**Acceptance criteria:**
1. Implements the approved mockup; history in localStorage; 14 languages; PPS §10 checklist.

**Test commands:**
- `npm test`

**Sources:** PLANNER_BRAIN_SPEC §9.1.

### PL-003 — Click-swap between slots

**Meta:** area=4 · priority=P3 · risk=medium · deps=none · gate=full · autonomy=human · blocker=SB-15,SB-13
**Scope:** `public/js/app.js`, `tests/planner/**`

**Goal.** BRAIN 1c: click-swap first; drag only on desktop, never on touch; priority only if ≥3 of 5 testers try to drag.

**Acceptance criteria:**
1. Matches BRAIN 1c; no drag on touch devices.

**Test commands:**
- `npm test`

**Sources:** PLANNER_BRAIN_SPEC §9.1c.

### PL-004 — Multi-step undo

**Meta:** area=4 · priority=P3 · risk=medium · deps=none · gate=full · autonomy=human · blocker=SB-13
**Scope:** `public/js/app.js`, `tests/planner/**`

**Goal.** BRAIN §9 item 8.

**Acceptance criteria:**
1. Undo stack covers generate, reroll, change, remove; PPS §10 checklist.

**Test commands:**
- `npm test`

**Sources:** PLANNER_BRAIN_SPEC §9.8.

### PL-005 — One Meal / One Day modes: unify or remove

**Meta:** area=4 · priority=P3 · risk=medium · deps=none · gate=full · autonomy=human · blocker=SB-16
**Scope:** `public/js/app.js`

**Goal.** Resolve the open question from PRODUCT_RELEASE_AUDIT 3.6 once decided.

**Acceptance criteria:**
1. Implements the SB-16 decision.

**Test commands:**
- `npm test`

**Sources:** PRODUCT_RELEASE_AUDIT 3.6; PLANNER_IMPLEMENTATION_CHECKLIST Minor 2.

---

## Area 5 — Household intelligence

### HH-001 — Servings data audit and invariant guard

**Meta:** area=5 · priority=P2 · risk=low · deps=none · gate=quick · autonomy=auto
**Scope:** `scripts/audit/**`, `tests/content/**`

**Goal.** CLAUDE.md invariant 4: recipes with 9+ ingredients need an explicit `servings: 4`. Household scaling (SB-06) will depend on trustworthy `servings`.

**Acceptance criteria:**
1. `tests/content/servings.test.mjs` fails for any recipe with ≥9 ingredients (EN list) lacking an explicit `servings`, using a baseline ratchet like I18N-001 if violations exist today.
2. `node scripts/audit/servings-audit.mjs --write` saves `docs/autonomous/reports/HH-001-servings-audit.md`: servings distribution, recipes without explicit servings, outliers (e.g. servings ≥ 8 with < 5 ingredients).
3. Read-only: no data change.

**Test commands:**
- `node --test tests/content/servings.test.mjs`
- `node scripts/audit/servings-audit.mjs --json`

**Sources:** CLAUDE.md invariant 4; MASTER_SPEC §3.5.

### HH-002 — Household size and member model

**Meta:** area=5 · priority=P3 · risk=medium · deps=HH-001 · gate=full · autonomy=human · blocker=SB-06,SB-13
**Scope:** `public/js/app.js`, `public/js/shopping-list.js`, `tests/planner/**`

**Goal.** Implement the household model decided in SB-06.

**Acceptance criteria:**
1. Matches SB-06; shopping-list quantities scale correctly (regression tests).

**Test commands:**
- `npm test`

**Sources:** MASTER_SPEC SB-06.

---

## Area 6 — Pantry and validated substitutions

### PS-001 — Shopping list: units fused into names in zh/hi

**Meta:** area=6 · priority=P2 · risk=medium · deps=none · gate=quick · autonomy=auto
**Scope:** `public/js/shopping-list.js`, `tests/shopping-list-regressions.mjs`, `tests/shopping/**`

**Goal.** PRODUCT_RELEASE_AUDIT 2.7: in zh and hi, units are fused into ingredient names in the shopping list. Engine bug fix only — no UI change.

**Acceptance criteria:**
1. Regression cases with the exact raw zh and hi strings that fail today are added (they fail before the fix).
2. Fixed in `parseIngredient`/label building; all existing regressions stay green.
3. Evidence shows before/after shopping-list output for one affected recipe in zh and hi.

**Test commands:**
- `node tests/shopping-list-regressions.mjs`

**Sources:** PRODUCT_RELEASE_AUDIT 2.7; PPS §5 shopping-list Done criteria.

### PS-002 — Pantry ("you already have these?")

**Meta:** area=6 · priority=P3 · risk=medium · deps=none · gate=full · autonomy=human · blocker=SB-07,SB-13
**Scope:** `public/js/shopping-list.js`, `public/js/app.js`

**Goal.** PPS §5 deferred feature; requires interview evidence.

**Acceptance criteria:**
1. Implements the decision recorded in SB-07.

**Test commands:**
- `npm test`

**Sources:** PPS §5.

### PS-003 — Validated substitutions

**Meta:** area=6 · priority=P3 · risk=medium · deps=FD-003 · gate=quick · autonomy=human · blocker=SB-07
**Scope:** `scripts/enrichment/**`, `data/enrichment/**`

**Goal.** Substitution data with validation source per SB-07.

**Acceptance criteria:**
1. Every substitution has a source and a validation state.

**Test commands:**
- `npm test`

**Sources:** MASTER_SPEC SB-07.

---

## Area 7 — Time, equipment, leftovers and costs

### TC-001 — Time/cost metadata provenance audit

**Meta:** area=7 · priority=P2 · risk=low · deps=none · gate=quick · autonomy=auto
**Scope:** `scripts/audit/**`, `tests/audit/**`

**Goal.** ~453 of 701 recipes use tipType-bucket defaults for `time`/`costRon` (`recipes-meta.js` `fillDefaults()`). Planner reroll (±15 min, ±10 RON), the 75-min weekday ceiling and the Week Overview cost all rely on these numbers. Concrete lead from the pilot (QA-002 review): commit `3c9b5de320` (2026-09-25) replaced the hand-curated `QUICK_IDS` fallback (20 min + `quick` tag) with bucket defaults, so e.g. Hummus (24) and Tabbouleh (25) now read 45 min and lost `quick` — quantify every recipe affected by that change.

**Acceptance criteria:**
1. `node scripts/audit/meta-audit.mjs --write` saves `docs/autonomous/reports/TC-001-meta-audit.md` with a **provenance class per recipe for `time`, `costRon` and tags** — `explicit` (hand-authored entry in `recipesMeta`), `timeMins` (from the recipe's own `timeMins`), `bucket-default` (tipType bucket in `fillDefaults()`), and `legacy-quick` (was in `QUICK_IDS` before `3c9b5de320`). Verified/explicit values and defaults are **never merged** into one number or one "verified" count (owner condition 2026-10-14).
2. **QUICK_IDS regression investigation:** the report reconstructs what `QUICK_IDS` contained at `3c9b5de320^` (evaluated through the module, not by text diff), lists every recipe whose effective `time` or `quick` tag changed in that commit (before → after), and quantifies the downstream impact: planner quick chip, ≤30-min badge, 75-min weekday ceiling in `smartPickWeek()`, Explorer `maxTime` filters, Week Overview totals.
3. It gives the owner restoration options with trade-offs (e.g. restore `QUICK_IDS` as an explicit, labelled list; author explicit times; keep defaults) — without choosing or applying one.
4. Flags implausibilities (default time far from step-count/`timeMins` signals; cost 0 or missing — BRAIN §6 says never show 0).
5. `tests/audit/meta-audit.test.mjs` covers the classification on fixtures and runs on the real corpus.
6. Read-only: no change to `recipes-meta.js` or any data.

**Test commands:**
- `node --test tests/audit/meta-audit.test.mjs`
- `node scripts/audit/meta-audit.mjs --json`

**Sources:** PLANNER_BRAIN_SPEC §1–3, §6; MASTER_SPEC §3.7.

### TC-002 — Equipment data field

**Meta:** area=7 · priority=P3 · risk=medium · deps=FD-003 · gate=quick · autonomy=auto · blocker=SB-08
**Scope:** `scripts/enrichment/**`, `tests/enrichment/**`

**Goal.** Add equipment to the enrichment contract per SB-08 (roadmap LATER: Air Fryer/Thermomix filters need it).

**Acceptance criteria:**
1. Vocabulary from SB-08 in schema + validator with 14-locale labels.

**Test commands:**
- `node --test tests/enrichment/validate.test.mjs`

**Sources:** MASTER_ROADMAP §11 LATER.

### TC-003 — Leftovers planning

**Meta:** area=7 · priority=P3 · risk=medium · deps=none · gate=full · autonomy=human · blocker=SB-08,SB-13
**Scope:** `public/js/app.js`

**Goal.** Leftover semantics per SB-08.

**Acceptance criteria:**
1. Implements SB-08.

**Test commands:**
- `npm test`

**Sources:** MASTER_SPEC SB-08.

---

## Area 8 — Adaptive Week and Taste Memory

### AW-001 — Favorites/plan storage by recipe id (migration design)

**Meta:** area=8 · priority=P2 · risk=medium · deps=none · gate=quick · autonomy=auto
**Scope:** `docs/autonomous/reports/**`, `tests/planner/**`

**Goal.** `mp:favorites` stores `{en, display}` and breaks if an EN name (= slug) changes; `public/js/recipe-ref.js` prototypes id-based refs but is unused. Taste memory needs stable ids. This task designs the migration and proves it on fixtures — it does not change the live app (user localStorage must never be lost).

**Acceptance criteria:**
1. `docs/autonomous/reports/AW-001-id-refs-migration.md` inventories every writer/reader of `mp:favorites`, `mp:plan`, `mp:plan-cart` (file:line) and specifies a backward-compatible migration (read old + new, write new, never delete unknown entries).
2. `tests/planner/recipe-ref-migration.test.mjs` exercises `public/js/recipe-ref.js` resolution on fixtures built from real recipes, including renamed/unknown names.
3. No change to `public/js/app.js` or other live writers.

**Test commands:**
- `node --test tests/planner/recipe-ref-migration.test.mjs`
- `node scripts/factory/check-doc.mjs docs/autonomous/reports/AW-001-id-refs-migration.md "Inventory" "Migration" "Rollback"`

**Sources:** PLANNER_BRAIN_SPEC §9.2; MASTER_SPEC §3.8.

### AW-002 — Taste memory and adaptive week

**Meta:** area=8 · priority=P3 · risk=high · deps=AW-001 · gate=full · autonomy=human · blocker=SB-09,SB-13
**Scope:** `public/js/app.js`

**Goal.** Per SB-09; respects "predictable, not intelligent" and BRAIN §4 labelling.

**Acceptance criteria:**
1. Implements SB-09; every recommendation shows a reason that was actually used (BRAIN §2).

**Test commands:**
- `npm test`

**Sources:** PPS §1b.9; PLANNER_BRAIN_SPEC §2, §4.

---

## Area 9 — Reviews, Discover and Community

### RD-001 — Verify and localize the homepage "Cuisine Discover" block

**Meta:** area=9 · priority=P3 · risk=low · deps=none · gate=quick · autonomy=auto
**Scope:** `public/*/index.html`, `public/index.html`, `public/js/app.js`, `public/js/i18n.js`, `tests/content/**`

**Goal.** HOMEPAGE_PREMIUM_AUDIT_V2 #5 reported the block as static and Romanian-only. The 15 homepages are hand-maintained (not generated) and must be edited identically.

**Acceptance criteria:**
1. Evidence states whether the defect still exists on all 15 homepages (with the exact elements checked).
2. If it exists: the block renders in the page's language on all 14 locales with strings in `i18n.js` for all 14 codes; if not: the task records "already fixed" with proof and changes nothing but a guard test.
3. `tests/content/homepage-discover.test.mjs` asserts no Romanian-only strings remain in that block on non-RO homepages.

**Test commands:**
- `node --test tests/content/homepage-discover.test.mjs`

**Sources:** HOMEPAGE_PREMIUM_AUDIT_V2 #5; project memory (homepages are hand-maintained).

### RD-002 — Ratings, reviews and community

**Meta:** area=9 · priority=P3 · risk=high · deps=none · gate=full · autonomy=human · blocker=SB-10
**Scope:** `public/**`, `api/**`

**Goal.** Banned until real data exists (BRAIN §9); requires SB-10.

**Acceptance criteria:**
1. Implements SB-10.

**Test commands:**
- `npm test`

**Sources:** PLANNER_BRAIN_SPEC §9.

---

## Area 10 — Professional features

### PR-001 — Pro prototype (client → targets → 7 days → edit → PDF)

**Meta:** area=10 · priority=P3 · risk=high · deps=FD-005,SF-002 · gate=full · autonomy=human · blocker=SB-11
**Scope:** `public/**`, `api/**`

**Goal.** Roadmap Faza 7 minimal flow, only after a commercial signal.

**Acceptance criteria:**
1. Per roadmap Faza 7 DoD.

**Test commands:**
- `npm test`

**Sources:** MASTER_ROADMAP §4 Faza 7; PPS §9 Stage 5.

### PR-002 — Decide the fate of unused AI endpoints (coach/chat)

**Meta:** area=10 · priority=P3 · risk=medium · deps=none · gate=quick · autonomy=human
**Scope:** `api/coach.js`, `api/chat.js`, `.github/workflows/build-check.yml`

**Goal.** `api/coach.js` and `api/chat.js` are deployed, premium-gated, call OpenAI, and have no UI caller. Owner decides: keep for Pro, or remove the attack/cost surface.

**Acceptance criteria:**
1. Implements the owner's decision; CI list updated accordingly.

**Test commands:**
- `npm test`

**Sources:** MASTER_SPEC §3.10.

---

## Cross-cutting

### QA-003 — Run `npm test` in CI

**Meta:** area=X · priority=P2 · risk=low · deps=QA-001,QA-002,I18N-001,FD-002 · gate=quick · autonomy=auto
**Scope:** `.github/workflows/build-check.yml`, `tests/ci/**`

**Goal.** None of the regression suites run in CI today. After the pilot made them green, run them on every push/PR.
_Note 2026-11-21: `main` CI now runs two suites explicitly (step 6c `tests/meal-category.test.mjs`, step 6d `tests/pdf/*.test.mjs`). When adding `npm test`, avoid running those twice (drop the explicit steps or exclude them, and say which in the evidence)._

**Acceptance criteria:**
1. `build-check.yml` gains one step `npm test` after "Install dependencies" (Node 20 in CI: `scripts/run-tests.mjs` must work on Node 20 — no glob args to `node --test`, no Node ≥21-only APIs; evidence shows a Node 20 compatibility review).
2. `tests/ci/api-syntax-list.test.mjs` (or a sibling test) asserts the step exists.
3. No other workflow change.

**Test commands:**
- `node --test tests/ci/api-syntax-list.test.mjs`

**Sources:** CLAUDE.md "CI is the de facto test suite".

### I18N-002 — Close the 37 known `hi` gaps (35 categories, 2 pairings)

**Meta:** area=X · priority=P2 · risk=low · deps=I18N-001 · gate=full · autonomy=auto
**Scope:** `public/js/recipes.js`, `tests/content/i18n-baseline.json`, `public/**/*.html`, `public/sitemap.xml`, `public/data/**`, `public/js/*.generated.js`

**Goal.** I18N-001 recorded 37 violations of CLAUDE.md invariant 3 in `tests/content/i18n-baseline.json`. Category labels are a small shared vocabulary, so most `hi` values already exist on other recipes with the same English category.

**Acceptance criteria:**
1. Every `category` missing `hi` gets a Hindi label that is checked **semantically, not only syntactically** (owner condition 2026-10-14): for each distinct `category.en` the evidence table lists the candidate Hindi label, where it is already used (recipe ids), an English back-translation, and why it fits a culinary menu context (e.g. "Main course" = मुख्य व्यंजन, not a literal "main path"). If other recipes use several different Hindi labels for the same `category.en`, the variants are listed and one is chosen by an explicit criterion (most frequent *and* semantically correct) — or the entry is blocked; an existing label that is itself wrong is never propagated.
2. The 2 `pairings` entries missing `hi` are translated from the recipe's own pairing text in context: dish names are rendered in Devanagari consistently with that recipe's `name.hi` and with the other recipes' pairings; each has a back-translation and is cross-checked against at least two other locales of the same field.
3. No machine-literal or mixed-script output: every new value is Devanagari (plus accepted loanwords/proper names), no English left untranslated, no placeholder text; the reviewer independently back-translates all new values.
4. The fixed entries are removed from the baseline; `node --test tests/content/recipes-i18n.test.mjs` passes.
5. Curly-quote check passes and `npm run content` output is committed (full gate green, page counts unchanged).

**Test commands:**
- `node --test tests/content/recipes-i18n.test.mjs`

**Sources:** CLAUDE.md invariant 3; I18N-001 evidence.

### DOC-001 — Bring CUISINE_CANONICAL_MAP.md in line with the taxonomy

**Meta:** area=X · priority=P3 · risk=low · deps=none · gate=quick · autonomy=auto
**Scope:** `docs/ai/CUISINE_CANONICAL_MAP.md`

**Goal.** Found in the FD-002 review: the doc does not list Austria, Kenya, Bulgaria; it still marks Myanmar and Bangladesh as "reserved — no recipes yet" and says Austrian dishes sit under Germany, while `scripts/taxonomy/cuisines.mjs` now maps all 94 origins.

**Acceptance criteria:**
1. Every origin in `ORIGIN_TO_CUISINE` appears in the doc with its cuisine id; statements contradicted by the code are corrected, with the date of the update.
2. No code changes.

**Test commands:**
- `node -e "const fs=require('fs');const d=fs.readFileSync('docs/ai/CUISINE_CANONICAL_MAP.md','utf8');for(const o of ['Austria','Kenya','Bulgaria','Myanmar','Bangladesh'])if(!d.includes(o))process.exit(1)"`

**Sources:** FD-002 evidence (review note).

### QA-004 — Normalize 8 NFD-named image files (phantom untracked files on macOS)

_Note 2026-11-21: the factory moved to a Windows laptop. First re-check whether the symptom exists there at all; if not, record that in the evidence and keep the change to a guard test only._

**Meta:** area=X · priority=P3 · risk=low · deps=none · gate=quick · autonomy=auto
**Scope:** `public/images/**`, `tests/content/**`

**Goal.** Eight images uploaded through the GitHub web UI (e.g. `public/images/Künefe.jpeg`, `Crème Brûlée.jpeg`, `Papanași.jpeg`, `Pastéis de Nata.jpeg`, `İskender Kebap.jpeg`, `Mercimek Çorbası.jpeg`, `Soufflé au Fromage.jpeg`, `Tripas à Moda do Porto.jpeg`) are committed under decomposed (NFD) Unicode names. With `core.precomposeunicode=true` every macOS checkout shows them as untracked NFC "phantoms". None of them is referenced by code or generated pages (checked 2026-10-14 with `git grep`).

**Acceptance criteria:**
1. Evidence re-confirms (git grep over `public/`, `scripts/`, `api/`, NFC and NFD spellings) that none of the 8 files is referenced; if any is referenced, the task is blocked instead.
2. Each file is renamed in git to its NFC spelling (content unchanged, blob hashes identical), so `git status` in a fresh checkout shows no phantom entries.
3. `tests/content/filenames-nfc.test.mjs` fails if any tracked path under `public/` is not NFC-normalized.

**Test commands:**
- `node --test tests/content/filenames-nfc.test.mjs`

**Sources:** factory setup audit 2026-10-14 (phantom files seen in every worktree).

### AN-001 — Analytics event contract test

**Meta:** area=X · priority=P2 · risk=low · deps=none · gate=quick · autonomy=auto
**Scope:** `tests/analytics/**`, `docs/autonomous/reports/**`

**Goal.** Keep client events, the `api/event.js` whitelist and FUNNEL_ANALYTICS_PLAN in sync.

**Acceptance criteria:**
1. `tests/analytics/event-contract.test.mjs` extracts every event name emitted from `public/js/**` and asserts each is whitelisted in `api/event.js`; whitelisted-but-never-emitted names are reported (not failed).
2. `docs/autonomous/reports/AN-001-event-contract.md` maps live events to FUNNEL sections and lists specified-but-unimplemented ones (`shopping_item_checked`, `premium_cta_clicked`, `pdf_download_attempt`, …).
3. No analytics behaviour change (analytics v2 needs producer approval).

**Test commands:**
- `node --test tests/analytics/event-contract.test.mjs`

**Sources:** FUNNEL_ANALYTICS_PLAN §0–8; PLANNER_IMPLEMENTATION_CHECKLIST (analytics v2 approval).

### GDPR-001 — Personal-data map (docs)

**Meta:** area=X · priority=P2 · risk=low · deps=none · gate=quick · autonomy=auto
**Scope:** `docs/autonomous/reports/**`

**Goal.** Input for SB-12: where personal data lives and flows today.

**Acceptance criteria:**
1. `docs/autonomous/reports/GDPR-001-data-map.md` lists every personal or pseudonymous datum (email, `email_hash`, `anon_id`, Stripe customer id, localStorage keys, server logs, OpenAI prompts in `api/chat.js`/`api/coach.js`) with location (file:line / table), purpose, retention as implemented, and deletion path.
2. It records the documented residual risk of `api/delete-my-data.js` and the missing pieces the owner must decide (privacy text, email provider, retention).
3. No code change; no production data accessed.

**Test commands:**
- `node scripts/factory/check-doc.mjs docs/autonomous/reports/GDPR-001-data-map.md "Data inventory" "Deletion paths" "Open decisions"`

**Sources:** FUNNEL §0, §8; `api/delete-my-data.js` header; QA_CHECKLIST red lines.

### GDPR-002 — Privacy page and deletion confirmation flow

**Meta:** area=X · priority=P2 · risk=high · deps=GDPR-001 · gate=full · autonomy=human · blocker=SB-12
**Scope:** `api/delete-my-data.js`, `public/**`

**Goal.** Implement SB-12 decisions (legal text, emailed confirmation before deletion).

**Acceptance criteria:**
1. Implements SB-12; deletion requires a confirmation the requester controls.

**Test commands:**
- `npm test`

**Sources:** `api/delete-my-data.js`; MASTER_SPEC SB-12.

### SEC-001 — Security open items (priceId allowlist, webhook events, durable rate limit)

**Meta:** area=X · priority=P1 · risk=high · deps=none · gate=quick · autonomy=human
**Scope:** `api/create-checkout-session.js`, `api/stripe-webhook.js`, `api/_lib/rateLimiter.js`

**Goal.** Open items from SECURITY_FIX_PHASE_1 / PRODUCT_RELEASE_CHECKLIST §6. Billing code ⇒ explicit approval required.

**Acceptance criteria:**
1. Each item fixed or explicitly accepted by the owner, with evidence.

**Test commands:**
- `npm test`

**Sources:** SECURITY_FIX_PHASE_1; PRODUCT_RELEASE_CHECKLIST §6.

### MOB-001 — Real-device mobile checks

**Meta:** area=X · priority=P2 · risk=low · deps=none · gate=quick · autonomy=human
**Scope:** `docs/autonomous/reports/**`

**Goal.** RESP open manual tests: iOS Safari keyboard vs bottom sheet, real phones, physical print. Needs hardware ⇒ human.

**Acceptance criteria:**
1. Results recorded per device in a report.

**Test commands:**
- `npm test`

**Sources:** PLANNER_RESPONSIVE_SPEC §8.

### PDF-001 — Offline PDF test harness for all 14 locales (no secrets, no network)

**Meta:** area=X · priority=P1 · risk=low · deps=none · gate=quick · autonomy=auto
**Scope:** `scripts/pdf/**`, `tests/pdf/**`, `scripts/stress-test-pdf.mjs`, `scripts/preview-pdf.mjs`

_Delivered on `main` outside the factory (2026-11-21, PR #40 / `060a43f`) as `scripts/pdf/render-all.mjs`, `fixture-plan.mjs`, `pdf-inspect.mjs` and `tests/pdf/*.test.mjs` (22 pass + 1 TODO for ar), write-up `docs/ai/PDF-001_OFFLINE_HARNESS.md`. Deviations accepted by the owner when merging: `api/_lib/requirePremium.js` (lazy client) and `api/generate-pdf.js` (exported `pdfLanguageGuard`/`renderPlanPdf`) were changed (AC2 said `api/` untouched); one process for all locales instead of one child per locale (AC1). **Not delivered:** the fontkit uncovered-character check and `PDF-001-baseline.md` (AC3) — moved to PDF-005 (AC5–AC6). Recorded DONE by owner decision 2026-11-21. Later tasks use `scripts/pdf/render-all.mjs` where the text below says `render-locales.mjs`._

**Goal.** Base for PDF-002…PDF-005. Today `scripts/stress-test-pdf.mjs` cannot run locally: importing `api/generate-pdf.js` loads `api/_lib/requirePremium.js`, which builds a Supabase client at import time and throws `supabaseUrl is required` without production env (checked 2026-10-14). Poppler (`pdfinfo`, `pdftotext`, `pdftoppm`, `pdffonts`) is installed on the worker machine. Fonts: Noto Sans Arabic / Devanagari / JP / KR / SC + Roboto (`api/_fonts`); `@react-pdf/renderer` 4.5.1. _(Replaces the earlier PDF-001 "stress test in the gate environment": poppler is available.)_

**Acceptance criteria:**
1. `node scripts/pdf/render-locales.mjs` renders the full premium-equivalent plan through the exported pure builder `MealPlanDocument` (gating bypassed, as in `scripts/preview-pdf.mjs`) for each of the 14 locales from one fixed fixture plan (same recipe ids in every locale). Each locale renders in its own child process with a timeout, so a crash (e.g. Arabic) is recorded, not fatal. Output (PDFs, page PNGs via `pdftoppm`) goes only to the gitignored `scratch_phase2/pdf/` — never into `public/`.
2. No `.env`, no secrets, no network: any variable the import chain needs is set to an inert dummy inside the script (e.g. `SUPABASE_URL=http://localhost.invalid`) and documented; no real email or token is ever used; `api/` code is not modified (the production Arabic 422 guard stays).
3. Per locale it records render status and time, page count (`pdfinfo`), embedded fonts (`pdffonts`), extracted text (`pdftotext`) and the characters of the printed strings that the locale's assigned font does not cover (fontkit cmap) — as JSON and as `docs/autonomous/reports/PDF-001-baseline.md`.
4. `scripts/stress-test-pdf.mjs` runs locally with the same inert environment (fix the import-time crash in the script, not in `api/`); its result is in the evidence.
5. `tests/pdf/harness.test.mjs` covers the harness on en + one non-Latin locale and is fast enough for `npm test` (otherwise it is marked full-gate only and the reason given).

**Test commands:**
- `node --test tests/pdf/harness.test.mjs`
- `node scripts/pdf/render-locales.mjs --json`

**Sources:** PPS §6 (PDF DoD, stress test); PRODUCT_RELEASE_CHECKLIST §4.1–4.2; owner decision 2026-10-14 (P1).

### PDF-002 — Arabic / RTL export: reproduce, diagnose and fix behind the existing guard

**Meta:** area=X · priority=P1 · risk=medium · deps=PDF-001 · gate=full · autonomy=auto
**Scope:** `api/generate-pdf.js`, `scripts/pdf/**`, `tests/pdf/**`, `package.json`, `package-lock.json`
_Owner 2026-11-22: approved the dependency upgrade `@react-pdf/renderer@4.9.0` (→ @react-pdf/layout 5.2.0, @react-pdf/textkit 7.0.1); scope widened to the two npm manifests for it (OWNER_DECISIONS.md)._

**Goal.** Arabic PDF export is commercially blocked (server 422 in `api/generate-pdf.js` + disabled button + native message, validated in production) because of an upstream `@react-pdf` bidi bug; PRODUCT_RELEASE_CHECKLIST §4.1 says: on fix, remove the guards and re-audit the PDF completely.

**Acceptance criteria:**
1. Reproduce with the PDF-001 harness (builder only, isolated child process): record the exact failure — crash and stack, or wrong output (letter joining, word order, numbers/Latin runs inside RTL lines, alignment, mirrored layout) — with page PNGs of the cover, one recipe page and the shopping list.
2. State whether the installed versions (renderer 4.5.1, textkit 6.3.0, fontkit 2.0.4) still have the bug. If the fix needs a dependency upgrade, block with `APPROVAL REQUIRED: dependency upgrade <pkg>@<version>` — no network installs.
3. If fixable in our code, the fix applies to `lang === 'ar'` only (RTL direction/alignment, run reordering, per-run font handling) and changes nothing in the other 13 locales (PDF-004 snapshots identical). The 422 guard and the disabled button stay in place — lifting them is a separate owner decision after visual sign-off.
4. Evidence: before/after page PNGs inspected by the independent reviewer (image review), plus `pdftotext` output showing correct logical order; the harness never crashes on Arabic (timeouts/isolation).

**Test commands:**
- `node --test tests/pdf/arabic.test.mjs`

**Sources:** PRODUCT_RELEASE_CHECKLIST §4.1 and the Arabic row in §1; owner decision 2026-10-14 (P1).

### PDF-003 — Hindi / Devanagari: verify shaping in the PDF and fix defects

**Meta:** area=X · priority=P1 · risk=medium · deps=PDF-001 · gate=full · autonomy=auto
**Scope:** `api/generate-pdf.js`, `scripts/pdf/**`, `tests/pdf/**`

**Goal.** `hi` uses Noto Sans Devanagari through per-language font isolation (PRODUCT_RELEASE_CHECKLIST §4.2 — a deliberate workaround that must not be "simplified"). Devanagari needs OpenType shaping (conjuncts, pre-base matra ि, half forms); it must be verified on real output, not assumed. Known open defect: "~€-63" in the hi PDF hero (PRODUCT_RELEASE_CHECKLIST §3 list).

**Acceptance criteria:**
1. Render the hi fixture and check at least 12 words that actually occur in the recipe/i18n strings the PDF prints, chosen to cover conjuncts and reordering (e.g. words with क्र, स्व, ग्र, च्च, ि-matra): per word, page-PNG inspection by the reviewer plus a `pdftotext` round-trip; pass/fail recorded per word.
2. The "~€-63" hero defect is fixed, or the evidence shows it no longer reproduces and why.
3. If shaping is broken, the cause is documented (fontkit/textkit support) and either fixed in our code or blocked with a precise `APPROVAL REQUIRED` (dependency or renderer change); `hi` never falls back to a Latin font.
4. No change to the other 13 locales' output (PDF-004 snapshots identical).

**Test commands:**
- `node --test tests/pdf/hindi.test.mjs`

**Sources:** PRODUCT_RELEASE_CHECKLIST §3–4.2; owner decision 2026-10-14 (P1).

### PDF-004 — 14-language PDF regression suite

**Meta:** area=X · priority=P1 · risk=low · deps=PDF-001 · gate=full · autonomy=auto
**Scope:** `scripts/pdf/**`, `tests/pdf/**`, `scripts/run-tests.mjs`, `scripts/factory/gate.mjs`

**Goal.** Any change to `api/generate-pdf.js`, `public/js/shopping-list.js` or `i18n.js` can silently break one of 14 PDFs; there is no automated regression today.

**Acceptance criteria:**
1. For every locale (Arabic through the builder in isolation until PDF-002 lifts the guard) the suite checks: render succeeds; page count within the fixture's expected range; the locale's assigned font is embedded and body text uses it (font isolation, §4.2); no missing glyphs for any printed character; localized headings from `i18n.js` present in the `pdftotext` output; "how it's made" / "preparare" never present (as in the stress test); the free 2-day clamp (`gatePlanForAccess`) still yields no shopping list.
2. Normalized `pdftotext` snapshots per locale are committed under `tests/pdf/snapshots/`; unexpected diffs fail and are printed; updating snapshots needs an explicit `--update` and a note in the evidence.
3. Known failures (Arabic until PDF-002, Hindi defects until PDF-003) are an explicit expected-failure list that can only shrink (ratchet, as in I18N-001).
4. The full gate runs the suite whenever a task's diff touches `api/generate-pdf.js`, `public/js/shopping-list.js` or `public/js/i18n.js`; runtime is documented.

**Test commands:**
- `node --test tests/pdf/regression.test.mjs`

**Sources:** PPS §6, §10 (quality checklist: "PDF unaffected"); owner decision 2026-10-14 (P1).

### PDF-005 — Glyph coverage of the bundled PDF fonts for every printed string (14 locales)

**Meta:** area=X · priority=P1 · risk=low · deps=none · gate=quick · autonomy=auto
**Scope:** `scripts/pdf/**`, `tests/pdf/**`

**Goal.** A character missing from a locale's font prints as an empty box. Coverage can be proven statically from the font files (fontkit, already installed) without rendering.

**Acceptance criteria:**
1. For each locale, collect every character the PDF can print: recipe names, ingredient lines and shopping-list output (`buildShoppingFromRawIngredients`), and the PDF UI strings for that locale (from `api/generate-pdf.js` / `i18n.js`).
2. Check each character against the cmap of the font family assigned to that locale (and the Latin fallback only where the code really falls back); list uncovered characters with where they occur.
3. Report `docs/autonomous/reports/PDF-005-glyph-coverage.md`; `tests/pdf/glyph-coverage.test.mjs` fails on any uncovered character not in an explicit baseline (ratchet).
4. Read-only: no font or code change.
5. _(From PDF-001 AC3, owner 2026-11-21.)_ The report also states, per locale, the font family the PDF really assigns to that locale's text in `api/generate-pdf.js` (as read from the code, not assumed) and any locale whose printed characters fall back to another family.
6. _(From PDF-001 AC3, owner 2026-11-21.)_ `docs/autonomous/reports/PDF-001-baseline.md` records, per locale, the result of the existing harness `node scripts/pdf/render-all.mjs` (render status, time, page count, embedded fonts, inspection mode poppler/builtin), so later PDF tasks have a baseline; Arabic is recorded as blocked by the 422 guard, not as a failure.

**Test commands:**
- `node --test tests/pdf/glyph-coverage.test.mjs`

**Sources:** PRODUCT_RELEASE_CHECKLIST §4.2 (per-language fonts); owner decision 2026-10-14 (P1).

