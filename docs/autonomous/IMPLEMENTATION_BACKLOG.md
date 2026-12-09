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

**Meta:** area=1 · priority=P2 · risk=medium · deps=FD-004 · gate=quick · autonomy=auto
**Scope:** `scripts/enrichment/**`, `tests/enrichment/**`, `data/enrichment/**`

**Owner decision 2026-11-22 (SB-02):** source = USDA FoodData Central (public domain), computed at ingredient level on the FD-004 overlay; every value stays `verified: false` until a human verifies it; pilot on the 20 pilot recipes.

**Goal.** Fill per-serving nutrition for the pilot overlay using the source and method the owner chooses in SB-02.

**Acceptance criteria:**
1. Values computed with the documented method; provenance set to the chosen source.
2. Atwater consistency within 15 % for every pilot recipe or explained.
3. Comparison table vs the current `nutrition` values in `recipes.js` (where present) in the evidence.

**Test commands:**
- `node scripts/enrichment/validate.mjs data/enrichment/pilot.overlay.json`

**Sources:** MASTER_SPEC SB-02.

### FD-006 — Apply the owner's decision on heuristic nutrition (pages + JSON-LD)

**Meta:** area=1 · priority=P1 · risk=medium · deps=FD-001 · gate=full · autonomy=auto
**Scope:** `scripts/generate-content.mjs`, `public/**/*.html`, `public/sitemap.xml`, `scripts/sitemap-lastmod.json`, `public/hi/recipes/**`

**Owner decision 2026-11-22 (SB-01; run approved):** remove heuristic nutrition from JSON-LD; keep it visible on the page labelled as estimated values. Supervised local run: full gate + independent review; no deploy.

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

**Meta:** area=2 · priority=P2 · risk=medium · deps=AC-001 · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `public/js/i18n.js`, `public/js/plan-lang.js`, `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`

**Goal.** Owner decision (SB-04 resolved by the 2026-12-01 approval): a "Limba planului" selector lets recipe names, ingredients, the shopping list and the PDF use another language than the site UI; stored only in this browser; default = site language.

**Acceptance criteria:**
1. `public/js/plan-lang.js` (pure, tested in `tests/planner/ac002-plan-language.test.mjs`): stored value is one of the 14 language codes or null (= site language); key `mp:plan-lang` in localStorage only; malformed values ignored.
2. A "Limba planului" select in the planner (week, day and meal modes), listing the 14 languages by their own names, default "same as the site". Choosing a language re-localises recipe names in the slots, the meta text, the shopping list and the PDF payload (recipes and shopping list); site UI strings (buttons, headings) stay in the site language.
3. Saved plans keep working: identity (PL-006 recipe id) is unchanged by a language switch; `mp:plan` data is not lost; undo/history/swap keep working.
4. Default behaviour (no choice made) is exactly today's; new strings in all 14 languages; `node --test tests/planner/` and the full gate pass; no existing test changed.

**Test commands:**
- `node --test tests/planner/ac002-plan-language.test.mjs`

**Sources:** MASTER_SPEC SB-04; OWNER_DECISIONS 2026-12-01 (approval of docs/ai/APROBARE_CERINTE_BLOCATE_2026-12-01.md, "Aprob tot, cum e scris"; owner asked for full autonomy).

### AC-003 — Account V2 implementation (C-lite: verified email for Premium recovery)

**Meta:** area=2 · priority=P3 · risk=high · deps=AC-001 · gate=full · autonomy=auto
**Scope:** `api/**`, `public/js/**`, `supabase/**`, `tests/security/**`, `.github/workflows/build-check.yml`, `docs/autonomous/reports/staged/AC-003/**`

_Owner decisions: D1 (2026-11-28) = C-lite — one-time code on email (Supabase Auth OTP) for sensitive actions; launch condition: a Pro buyer recovers the subscription on another device by verifying the email, without paying again; Premium tied to verified identity + Stripe subscription, not localStorage/device; the Free planner stays usable without an account; tests for code expiry, attempt limits, no reuse, no access to another user's subscription; full accounts, synced history and household profiles later. 2026-11-30: blanket approval to unblock and run ("le deblochez pe toate si tu le faci"). SB-03 is resolved by D1 for C-lite; SB-12 (privacy text) applies to full accounts (C), not to this step. **This task is backend only:** the recovery UI is a Premium UI change and needs its mockup first (SB-13, decision 2026-11-22) — separate follow-up. Switching off the legacy unverified email path is an owner decision after that UI ships._

**Goal.** Make "Premium = verified email + Stripe subscription" possible on the server, without breaking current buyers and without any new secret, table or Vercel setting.

**Acceptance criteria:**
1. New route `api/verify-access.js`: `step: 'request'` sends a Supabase Auth one-time code **only** to an email that has a `tokens` row and answers `{ sent: true }` the same way otherwise (no account probing, no Auth user created for non-buyers); `step: 'confirm'` returns the access status (`active`, `found`, `until`) and the Supabase session (access + refresh token) only after `verifyOtp` succeeds for that same email; `step: 'refresh'` renews the session. Rate limits per email and per IP on request, per email on confirm. No `.single()` on `tokens`. Auth down → 503, fails closed.
2. `api/_lib/verifiedIdentity.js` reads `Authorization: Bearer <access token>` and resolves the email via Supabase Auth. `api/check-access.js` and `api/_lib/requirePremium.js`: when a Bearer token is present the decision uses **only** the verified email (a different email in the body never grants another user's subscription); an invalid or expired token is refused (401) and never falls back to the body email. Without a Bearer token the current behaviour and response body are unchanged (existing tests compare the whole body); a verified answer carries `verified: true`.
3. Offline tests (`tests/security/verify-access.test.mjs`, fake Supabase Auth + in-memory `tokens`, 127.0.0.1 only): Pro recovery on a second device with nothing in storage (email + code → active, no payment); Free user / unknown email (no code sent, same answer); code expiry; wrong code; attempt limit; code reuse rejected; token of user A + body email of user B → only A's status; expired/forged token → 401 without fallback; refresh; Auth down → 503; no plaintext email in logs; every DB call uses the service key, never the user's token.
4. No new table and no migration (Supabase Auth + existing `tokens`), so no RLS change; this is stated in the evidence. If one turns out to be needed it is only staged in `docs/autonomous/reports/staged/AC-003/`, never applied.
5. `api/verify-access.js` and `api/_lib/verifiedIdentity.js` are added to the `node --check` list in `.github/workflows/build-check.yml` (CLAUDE.md invariant 6).
6. Existing security tests are unchanged and green; no UI file changes.

**Test commands:**
- `node --test tests/security/`
- `npm test`

**Sources:** MASTER_SPEC SB-03; SAAS_PLAN security rules; DECIZII_PRODUS_V2 D1; api/delete-my-data.js (GDPR-002 OTP flow).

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

**Meta:** area=3 · priority=P2 · risk=medium · deps=FD-003 · gate=quick · autonomy=auto
**Scope:** `scripts/enrichment/**`, `tests/enrichment/**`, `docs/autonomous/reports/**`

**Owner decision 2026-11-22 (SB-05):** EU-14 allergen groups (Regulation 1169/2011 Annex II) as the vocabulary; a value is shown/claimed only when verified by a human (`verified: true` + `ref`); unverified ≠ allergen-free; no "free from X" claim before verification; pilot on the 20 pilot recipes; user-facing wording "not a medical tool — check labels" (final liability text: lawyer).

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

### SF-006 — Vegan claims require verification (SB-05 extension)

**Meta:** area=3 · priority=P1 · risk=low · deps=SF-002 · gate=quick · autonomy=auto
**Scope:** `scripts/enrichment/**`, `tests/enrichment/**`

**Owner decision 2026-11-22:** the vegan label is a claim that needs verification; no unverified label is shown to users.

**Goal.** In the enrichment contract, `diet.vegan: true` is accepted only with a verified review record (same standard as allergen-free claims), and it must agree with a verified allergen list (no milk, eggs, fish, crustaceans, molluscs).

**Acceptance criteria:**
1. The validator refuses `diet.vegan: true` without `verified: true` + `ref` and a verified `allergens` list free of milk, eggs, fish, crustaceans and molluscs.
2. Regression tests cover acceptance and every refusal path; FD-003/FD-004/SF-002/TC-002/FD-005 tests unchanged.
3. Evidence states how vegan labels are shown on the live site today and what the owner must decide for them (no site change in this task).

**Test commands:**
- `node --test tests/enrichment/validate.test.mjs`

**Sources:** owner decision 2026-11-22; SF-002 review 2 (vegan open question).

### SF-004 — Hard-constraint enforcement in the generator

**Meta:** area=3 · priority=P2 · risk=high · deps=SF-002,SF-003 · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `public/js/diet-filter.js`, `tests/planner/**`

**Goal.** Make exclusions (diet, allergens) hard constraints in `smartPickWeek()`/reroll/picker. Heavy lane + safety ⇒ human.

**Acceptance criteria:**
1. No generated, rerolled or recommended recipe violates an active hard constraint (property test over many seeds).
2. UI wording follows SB-05.

**Test commands:**
- `npm test`

**Sources:** MASTER_SPEC SB-05.

---

### SF-009 — Allergen pre-classification and documented verification process

**Meta:** area=3 · priority=P1 · risk=high · deps=SF-002,SF-004 · gate=full · autonomy=auto
**Scope:** `scripts/allergens/**`, `data/allergens/**`, `tests/allergens/**`, `docs/autonomous/reports/allergens/**`
_Registered 2026-11-28 at the owner's request ("Înregistrează SF-009"); draft: docs/ai/ALLERGEN_PRECLASSIFICATION_TASK.md (worktree). Owner decided 2026-11-28: single reviewer = the owner; second-reviewer rule OFF (AC4 switch). Accepted source: Annex II definition only (POSSIBLE signals therefore stay unresolved/excluded). Order: recipes with Search Console impressions first, then main meals, then the rest. Spec decisions complete; running still needs `approve-run` + a batch (owner)._

**Goal.** An internal, verifiable allergen-classification process (owner, 2026-11-28): automatic pre-classification of every recipe (Regulation (EU) 1169/2011 Annex II groups, rules shared with SF-004), then human verification documented with source and history. No UI change; allergen chips stay hidden. Inferences never become verified:true.

**Acceptance criteria:**
1. `scripts/allergens/preclassify.mjs` writes, for all main + budget recipes, per allergen the state CONFIRMED / POSSIBLE / UNKNOWN with the matching lines, terms and the rules version (`PRECLASSIFY_RULES_VERSION`), importing the SF-004 rules from `public/js/diet-filter.js` (single source, no copy). Output `data/allergens/preclassification.json` + a review sheet (CSV).
2. Verification record schema `data/allergens/verifications.jsonl` (append-only): recipeId, allergen, decision (PRESENT / ABSENT / POSSIBLE_RESOLVED_ABSENT / POSSIBLE_RESOLVED_PRESENT), sourceType (annex-ii-definition, product-label, manufacturer-spec, reference-recipe, other-documented), sourceRef, reviewer (human id), reviewedAt, ingredientsHash (EN lines + all 14 locales), note. A later decision supersedes an earlier one; nothing is deleted (history).
3. Validator (`node --test tests/allergens/`) refuses: a decision without sourceType + sourceRef + reviewer + date; a reviewer or source naming an AI/automatic tool; an ABSENT decision contradicting a CONFIRMED pre-classification; a POSSIBLE resolved without a source; a decision whose ingredientsHash no longer matches the recipe (stale ⇒ treated as unverified).
4. Second-reviewer rule for ABSENT decisions, switchable by the owner (default: required).
5. Locale consistency check: a recipe whose 14 ingredient lists disagree on an allergen-relevant ingredient cannot be verified until fixed; the report lists them.
6. Build step `data/allergens/verified-records.json` in the shape SF-004's `verifiedOf()` expects (`{ verified: true, ref, list, resolved }`), only from valid, current, human decisions. Not wired into the planner (that needs the launch decision + mockup).
7. Coverage report per allergen in `docs/autonomous/reports/allergens/`: verified main recipes, POSSIBLE pending, stale, inconsistent.
8. Synthetic fixtures only in tests; no real reviewer names in tests.

**Test commands:**
- `node --test tests/allergens/`
- `node --test tests/planner/sf004-hard-constraints.test.mjs`

**Sources:** OWNER_DECISIONS.md 2026-11-28; SF-002 contract; SF-004 engine; docs/ai/ALLERGEN_RISK_ASSESSMENT.md (worktree).

---

### SF-010 — English allergen rules: close the gaps found by the cross-locale check

**Meta:** area=3 · priority=P1 · risk=medium · deps=SF-004,SF-009 · gate=full · autonomy=auto
**Scope:** `public/js/diet-filter.js`, `tests/planner/**`, `tests/allergens/**`, `data/allergens/**`, `docs/autonomous/reports/allergens/**`
_Registered 2026-11-29 at the owner's request ("Repar regulile EN", "Da, rulează tu"). **Spec corrected by the owner 2026-11-29 ("SF-010 — CORECȚIE DE SPECIFICAȚIE"):** the rule is no longer "only stricter" but "no regression that lets a recipe with a confirmed allergen pass"; documented, tested false-positive corrections are allowed. No UI change; allergen chips stay hidden._

**Goal.** SF-009's locale conflicts (docs/autonomous/reports/allergens/locale-conflicts.md) show English ingredient words the SF-004 rules miss while 4+ locales name the allergen: gluten (dough, flatbread, baguette, ciabatta, lavash, pide, cornbread, batter, plural "breads" …), milk (Emmental, queso, crema, "buttered" …), fish (rockfish, rascasse, weever, wrasse and other species), soybeans (bean curd). Add them with the right level (CONFIRMED vs POSSIBLE), keep the masks, bump the rules version and regenerate SF-009's outputs.

**Acceptance criteria:**
1. Every EN line that 4+ locales flag for an allergen (gaps listed in the goal) is now CONFIRMED or POSSIBLE for it, unless documented as a locale false hit (e.g. glutinous rice flour, candlenuts, coconut cream); a test pins each added term and each documented exception.
2. No regression that lets a recipe with a confirmed allergen pass the filter: no term is removed; a recipe × allergen state may go down (CONFIRMED→POSSIBLE/UNKNOWN, POSSIBLE→UNKNOWN) only through an entry of a documented, tested correction list (false positive, or ambiguity), and a masked phrase never hides another ingredient of the same allergen in the same recipe (tested). All SF-004 and SF-009 tests pass; whole-word guards still hold.
3. Ambiguous ingredients are POSSIBLE or UNKNOWN, never CONFIRMED without evidence. Gluten: a dish or product name that usually contains wheat but has gluten-free versions (bread, pasta, flatbread, pizza dough, brioche, crackers …) is POSSIBLE; CONFIRMED only for the cereal itself or its direct derivatives (wheat, barley, rye, oats, spelt, semolina, bulgur, seitan, malt …) or a line that names it; "gluten-free" variants stay POSSIBLE.
4. Milk: distinct tests for bean curd, tofu, soy milk, coconut milk, dairy milk, lactose-free milk (milk protein ⇒ milk CONFIRMED) and a recipe that combines tofu with dairy (milk still CONFIRMED).
5. `PRECLASSIFY_RULES_VERSION` is bumped; `node scripts/allergens/preclassify.mjs --check` passes on the regenerated outputs; the report (docs/autonomous/reports/allergens/sf010-before-after.md) states before/after counts and, separately: false positives corrected, false negatives corrected, ambiguous classifications, conflicts between the 14 languages, limits of the corpus check.

**Test commands:**
- `node --test tests/planner/`
- `node --test tests/allergens/`

**Sources:** SF-009 review-2 + locale-conflicts.md (2026-11-28); OWNER_DECISIONS.md 2026-11-29.

---

### SF-011 — Locale allergen lexicon: remove the documented false hits

**Meta:** area=3 · priority=P2 · risk=medium · deps=SF-009,SF-010 · gate=full · autonomy=auto
**Scope:** `scripts/allergens/locale-lexicon.mjs`, `tests/allergens/**`, `data/allergens/**`, `docs/autonomous/reports/allergens/**`
_Registered 2026-11-29 at the owner's request ("Repar vocabularul limbilor", "Da, rulează tu"). Same rule as SF-010 (owner spec correction 2026-11-29): no regression that lets a recipe with a confirmed allergen pass; corrections of false positives are allowed when documented and tested._

**Goal.** SF-010's report (§4) lists the cross-locale conflicts that are locale false hits: gluten-free flours and starches read as "flour" (rice, glutinous rice, buckwheat, chickpea / gram, corn, masa harina, cornmeal / polenta, cassava / farofa, tapioca, potato), rice / glass noodles, garlic / chilli / ginger "paste" read as pasta / pâte, coconut milk / cream, cream of tartar, butter beans, butternut, beurre noisette, fish roe read as eggs, candlenuts. Remove them with locale masks so the conflict list shows real translation problems.

**Acceptance criteria:**
1. Each documented false-hit group is masked in the locales where it occurs; a test per group shows the masked phrase no longer hits in those locales, and a test shows the same allergen is still detected when a real allergen word appears on the same line (e.g. rice flour + wheat flour).
2. No regression: no lexicon term removed; masks are phrase-level only; the review-1 reproduction (DE Butter / FR oeufs) still blocks ABSENT; recall floors (pair ≥ 70 %, allergen ≥ 85 %) still pass and no pair's recall drops by more than 2 points versus the 2026-11-29 measurement.
3. Every locale-conflict row removed by this task is listed with its recipe, allergen, locale and phrase, and classified as a false hit; no removed row has an allergen word of the same allergen in that locale line after masking.
4. Outputs regenerated, `node scripts/allergens/preclassify.mjs --check` passes; report `docs/autonomous/reports/allergens/sf011-locale-lexicon.md` gives before/after conflict counts per allergen and locale, the removed rows, ambiguous cases left as they are, and the limits of the check.

**Test commands:**
- `node --test tests/allergens/`
- `node --test tests/planner/`

**Sources:** docs/autonomous/reports/allergens/sf010-before-after.md §4; OWNER_DECISIONS.md 2026-11-29.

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

**Meta:** area=4 · priority=P2 · risk=medium · deps=PL-004 · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `public/js/i18n.js`, `public/js/plan-history.js`, `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`

**Goal.** BRAIN §9 item 1. Owner decision D11 (2026-11-28): local history of the last 4 weeks; mockup `docs/mockups/v2-planner-mockups-2026-11-30.html` approved by the owner in chat on 2026-11-30 ("Aprob toate 4"), with the mockup's recommendation for its open question (button in week mode only).

**Acceptance criteria:**
1. `public/js/plan-history.js` holds the pure history logic, tested in `tests/planner/pl002-plan-history.test.mjs`: one entry per calendar week (key = that week's Monday, local date), at most the 4 newest weeks, the oldest dropped, malformed or foreign storage data ignored without throwing. Storage key `mp:plan-history` (`{ v: 1, weeks: [...] }`) in localStorage only; nothing is sent to a server.
2. A successful week-mode Generate creates or updates the current week's entry with the plan's slots (same slot shape as `mp:plan`, incl. the PL-006 recipe id). Later saves of a non-empty week plan update the current week's entry only if it already exists; clearing the plan never deletes history.
3. A "Planuri anterioare" button in the week plan header (not in the O masă / O zi modes) opens a list: localized week date range, the first 3 recipe names in the active language, number of meals, and a "Folosește" button per week. With an empty history the button is disabled and explains "Generează un plan ca să apară aici". Under 700 px the list is a bottom sheet; Esc and a second click close it and focus returns to the button.
4. "Folosește" replaces the current plan. Recipes resolve by stable identity (PL-006 `findRecipeByStoredRef`); recipes that no longer exist or fail the active hard constraints (SF-004) are left empty and the user is told how many. The reapply is one undo step (PL-004) and shows a short toast.
5. Every new string exists in all 14 languages in `i18n.js`; `node --test tests/planner/` and the full gate pass; no existing test is changed, except the SF-004 slot-write inventory in `tests/planner/sf004-hard-constraints.test.mjs` (owner approval in chat, 2026-11-30): its count rises by exactly the one new write path (the history reapply), the reason is written next to it, and a new test in this task proves that path checks the active hard constraints.

**Test commands:**
- `node --test tests/planner/pl002-plan-history.test.mjs`

**Sources:** PLANNER_BRAIN_SPEC §9.1; OWNER_DECISIONS D11 + 2026-11-30 mockup approval.

### PL-003 — Click-swap between slots

**Meta:** area=4 · priority=P3 · risk=medium · deps=PL-004 · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `public/js/i18n.js`, `public/js/plan-swap.js`, `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`

**Goal.** BRAIN 1c. Owner decision D12 (2026-11-28): click-swap only, on every device; drag-and-drop stays gated by SB-15 (5-tester check) and is out of scope. Mockup approved in chat on 2026-11-30 ("Aprob toate 4"), with its recommendation: ⇄ always visible, also on phones.

**Acceptance criteria:**
1. Every filled week slot has a ⇄ button next to 🎲 and ✕, always visible (no hover dependence), ≥44 px on touch, aria-label "<Schimbă> <rețeta> (<zi>, <masă>) …" in the active language.
2. Step 1 (⇄) marks the source slot (highlight + `aria-pressed="true"`) and shows a banner "Alege unde muți <rețeta>" with a "Renunță" button. Step 2: clicking another slot swaps the two slots' values and recipe identities (PL-006); an empty target receives the meal (move). Clicking the source again, Esc or "Renunță" cancels without changes.
3. The swap is one undo step (PL-004) and shows a toast naming both meals and slots; shopping list, cost and overview recalculate through `setSlotValue`.
4. No drag-and-drop: no `draggable` attribute and no drag/drop event listener is added.
5. The pure swap logic lives in `public/js/plan-swap.js`, tested in `tests/planner/pl003-click-swap.test.mjs`; new strings in all 14 languages; `node --test tests/planner/` and the full gate pass; no existing test changed, except the SF-004 slot-write inventory in `tests/planner/sf004-hard-constraints.test.mjs` (owner approval in chat, 2026-11-30): its count rises by exactly the one new write path (the click-swap), the reason is written next to it, and a new test in this task proves that path brings no new recipe into the plan (it only writes the two involved slots' own meals and identities), so there is nothing for SF-004 to filter.

**Test commands:**
- `node --test tests/planner/pl003-click-swap.test.mjs`

**Sources:** PLANNER_BRAIN_SPEC §9.1c; OWNER_DECISIONS D12 + 2026-11-30 mockup approval.

### PL-004 — Multi-step undo

**Meta:** area=4 · priority=P3 · risk=medium · deps=none · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `public/js/i18n.js`, `public/js/plan-undo.js`, `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`

**Goal.** BRAIN §9 item 8. Owner decision D13 (2026-11-28): up to 10 steps + Ctrl+Z. Mockup approved in chat on 2026-11-30 ("Aprob toate 4"), with its recommendation: undo only, no redo button in V2.

**Acceptance criteria:**
1. `public/js/plan-undo.js` exports a pure undo stack, tested in `tests/planner/pl004-undo-stack.test.mjs`: at most 10 steps, last in first out, the oldest step dropped on the 11th push, `clear()`, and a step with no slot entries is ignored.
2. Every planner change pushes exactly one step: Generate (also on an empty plan, when a slot changed), reroll, change or add through the picker, remove, and "Golește planul". Undoing a step restores the previous values and recipe identities (PL-006) through `setSlotValue`, so cost, shopping list and overview recalculate.
3. An "Anulează" button in the week plan header shows the number of available steps (0–10), is disabled at 0, has a ≥44 px touch target and a tooltip/aria-label naming the action it undoes. The change toast's "Anulează" undoes the same top step. No redo button.
4. Ctrl+Z / ⌘Z undoes one step; it is ignored while focus is in an input, textarea, select or contenteditable element, and while the recipe picker is open.
5. The stack lives in page memory only (nothing stored) and is cleared when the planner re-renders (mode or language switch).
6. Every new string exists in all 14 languages in `i18n.js`; `node --test tests/planner/` and the full gate pass; no existing test is changed.

**Test commands:**
- `node --test tests/planner/pl004-undo-stack.test.mjs`

**Sources:** PLANNER_BRAIN_SPEC §9.8; OWNER_DECISIONS D13 + 2026-11-30 mockup approval.

### PL-010 — Planner bar: one primary action (owner's variant A)

**Meta:** area=4 · priority=P2 · risk=low · deps=PL-002,PL-003,PL-004,HH-002 · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`

**Goal.** Owner feedback 2026-11-30 (screenshot): "Generează săptămâna" is not distinct enough; behaviour is fine, layout must be rethought. Owner chose variant A of `docs/mockups/v2-planner-toolbar-2026-11-30.html`.

**Acceptance criteria:**
1. `#auto-menu-btn` is the single primary action: solid brand background, white bold text, at least 56 px tall, alone on its row under the mode toggle; full width under 700 px. Its behaviour and text are unchanged.
2. In week mode the plan header is a discreet tools bar: Anulează (with its count), Planuri anterioare and the household control, with Golește at the end. Tool buttons have no border until hover/focus. Under 700 px the tools show icons only; every tool keeps an aria-label naming it; touch targets are at least 44 px.
3. The household control sits in the tools bar in week mode; in the O masă / O zi modes it is its own centered row under the primary button, never on the button's row. There is always exactly one `#hh-control`, also after mode and language switches.
4. Review follow-ups: a planner re-render while a swap is pending clears the swap's visual state (PL-003 review low note); the unused `slotPosition` import is removed.
5. No behaviour change; no existing test is changed; `tests/planner/pl010-toolbar.test.mjs` covers 1–4; `node --test tests/planner/` and the full gate pass.

**Test commands:**
- `node --test tests/planner/pl010-toolbar.test.mjs`

**Sources:** OWNER_DECISIONS 2026-11-30 (feedback + variant A); mockup v2-planner-toolbar-2026-11-30.

### PL-011 — State-based planner (owner-approved "plannerul pe stări")

**Meta:** area=4 · priority=P2 · risk=medium · deps=PL-010 · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `public/js/i18n.js`, `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`

**Goal.** Owner, 2026-11-30: rethink the planner bar "as professionally as possible" using outside sources; approved `docs/mockups/v2-planner-states-2026-11-30.html` ("Da, implementează"), with the correction that the primary next step is "📄 Descarcă planul (PDF)" (the on-page shopping list stays hidden; Premium offer unchanged). Replaces PL-010's variant A layout.

**Acceptance criteria:**
1. Week mode, empty plan: the plan card shows one big primary "✨ Generează săptămâna" (it runs the existing Generate button's flow), plus small links "alege tu fiecare masă" (reveals the empty day slots) and "folosește un plan anterior" (only when the local history has a week). No undo, history, clear, persons, overview or next-step controls are visible; the bar's own Generate button is hidden in week mode (O masă / O zi keep it as their single primary action).
2. Week mode, plan ready: the card header holds "↶ Anulează (n)" only while there are steps (hidden at 0), a secondary "🔀 Generează alt plan" and a "⋯" menu with "Planuri anterioare" (when history exists) and "Golește planul"; the menu has aria-haspopup/aria-expanded, closes on Esc, outside click and after a choice. The household control sits under the estimated cost.
3. Plan ready: a "Gata? Pasul următor" block with the primary "📄 Descarcă planul (PDF)", which runs the existing PDF button's flow (no change to Free/Premium). Under 700 px the same PDF button is in a fixed bottom bar while the plan is on screen, and the Premium sticky pill is hidden while that bar shows.
4. Behaviour of every existing feature is unchanged (generate, undo, history, swap, household, PDF); under 700 px tools show icons with aria-labels and ≥44 px targets; new strings exist in all 14 languages.
5. `tests/planner/pl011-planner-states.test.mjs` covers 1–4. It replaces `tests/planner/pl010-toolbar.test.mjs` (owner approval 2026-11-30: that test pinned the replaced variant-A layout; its still-valid checks are carried over). No other existing test changes; `node --test tests/planner/` and the full gate pass.

**Test commands:**
- `node --test tests/planner/pl011-planner-states.test.mjs`

**Sources:** OWNER_DECISIONS 2026-11-30; mockup v2-planner-states-2026-11-30 (NN/g progressive disclosure, Carbon/Polaris/Canva single primary action, Material snackbar undo, Wix/Smashing hidden vs disabled).

### PL-012 — Planner tools in view, primary button centred (owner feedback on PL-011)

**Meta:** area=4 · priority=P2 · risk=low · deps=PL-011 · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `public/js/i18n.js`, `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`

**Goal.** Owner, 2026-12-01 (screenshots): the tools must not be hidden in a "⋯" menu. After generation the primary button stays big in the centre; the other buttons appear in view only when they make sense — Anulează only once there are steps, Planuri anterioare only when there are saved weeks, Golește planul always while a plan exists. The empty-state sentence "matching your filters" is unclear: it must name the active filter chips.

**Acceptance criteria:**
1. Plan ready (and manual): a big centred primary "🔀 Generează alt plan" (same style as the empty-state button, existing Generate flow); under it, a centred row of visible buttons: "↶ Anulează (n)" only while there are steps, "🕘 Planuri anterioare" only when the local history has a week, "⌫ Golește planul" whenever the plan has a meal. The "⋯" menu and its code are removed.
2. The empty-state sentence names the active filter chip(s), e.g. "14 mese echilibrate cu filtrul ales mai sus: 🌍 Toate", and updates when the chips change; new wording in all 14 languages.
3. Closing the history panel returns focus to a visible control (the history button, or the empty-state link) — PL-011 review-2 low note.
4. Behaviour of every feature is unchanged; ≥44 px touch targets on phones; persons under the cost and the PDF next step stay as in PL-011.
5. `tests/planner/pl011-planner-states.test.mjs` is updated only where it pinned the "⋯" menu (owner approval 2026-12-01); new `tests/planner/pl012-tools-in-view.test.mjs`; no other test changes; `node --test tests/planner/` and the full gate pass.

**Test commands:**
- `node --test tests/planner/pl012-tools-in-view.test.mjs`

**Sources:** OWNER_DECISIONS 2026-12-01 (feedback with screenshots).

### PL-013 — Persons between the buttons; back-to-top never hidden (owner feedback)

**Meta:** area=4 · priority=P2 · risk=low · deps=PL-012 · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`

**Goal.** Owner, 2026-12-01: the household control belongs between the primary "Generează alt plan" button and the other buttons, not in the cost card; the "back to top" arrow is hidden behind the "Get Premium" pill on the homepage.

**Acceptance criteria:**
1. Plan ready: the household control (label in view) sits between the primary button and the row of tools; the cost card no longer holds it. Still exactly one `#hh-control`; O masă / O zi keep it as their own row in the planner bar.
2. The "back to top" button is never covered: while the Premium sticky pill or the phone PDF dock is shown, it moves above them.
3. Stale comments about the removed ⋯ menu are corrected (PL-012 review low note).
4. No behaviour change; ≥44 px touch targets on phones.
5. The PL-011 and PL-012 tests are updated only in the assertion that pinned "persons under the cost" (owner approval 2026-12-01); new `tests/planner/pl013-persons-backtotop.test.mjs`; no other test changes; `node --test tests/planner/` and the full gate pass.

**Test commands:**
- `node --test tests/planner/pl013-persons-backtotop.test.mjs`

**Sources:** OWNER_DECISIONS 2026-12-01.

### PL-014 — Planner follow-up fixes (owner: "repară și follow-up-urile mici")

**Meta:** area=4 · priority=P3 · risk=low · deps=PL-013 · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `public/js/i18n.js`, `public/js/shopping-list.js`, `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`, `tests/pdf/snapshots/**`, `public/*/*/asian-fusion/index.html`, `public/*/*/budget/index.html`, `public/*/*/eastern-european/index.html`, `public/*/*/family-sunday/index.html`, `public/*/*/latin-american/index.html`, `public/*/*/mediterranean/index.html`, `public/*/*/quick-easy/index.html`, `public/*/*/summer-light/index.html`, `public/*/*/vegetarian/index.html`, `public/*/*/winter-comfort/index.html`, `public/*/*/world-tour/index.html`, `public/ro/meniu-saptamanal/*/index.html`, `public/sitemap.xml`, `scripts/sitemap-lastmod.json`

**Goal.** Owner, 2026-12-01: fix the small follow-ups noted by the independent reviews of PL-002…PL-013.

**Acceptance criteria:**
1. Cleanup: the PL-011 state comment no longer says "persons under the cost"; the dead `.pw-ov-card-cost` CSS is removed (style.css + style.min.css).
2. The undo toast is not squeezed on phones: it takes its content width up to the existing max width (no word-per-line wrapping at 375 px).
3. The phone PDF dock re-evaluates when the viewport crosses 700 px (rotation/resize), via a media-query listener.
4. The history "skipped" message also names recipes that are no longer available (all 14 languages, `{n}` kept).
5. A swap pending when switching to O masă / O zi is cancelled at that moment (no stale `_pwSwapFrom`).
6. Shopping list: a counted ingredient without a unit ("3 eggs", "2 carrots") shows its count, summed across recipes and scaled by the household factor (rounded up when scaled). It changes the PDF shopping list, so the PDF regression snapshots in `tests/pdf/snapshots/` are regenerated with `node scripts/pdf/regression.mjs --update` (owner approval 2026-12-01: "Activează și actualizează snapshot-urile"); every snapshot change is listed in the evidence and is only an added count on a unit-less item. The 11 themed weekly-plan pages in 14 languages show the same shopping list, so they (and the sitemap lastmod data) are regenerated with the content generator; only shopping-list counts change.
7. No other behaviour change; no existing test is changed apart from the regenerated PDF snapshots of AC6; new `tests/planner/pl014-followups.test.mjs`; `node --test tests/planner/`, `npm test` and the full gate pass.

**Test commands:**
- `node --test tests/planner/pl014-followups.test.mjs`

**Sources:** review notes in `evidence/PL-002…PL-013.review-*.json`; OWNER_DECISIONS 2026-12-01.

### PL-015 — Sunday spans the full grid width (owner screenshot)

**Meta:** area=4 · priority=P3 · risk=low · deps=PL-014 · gate=full · autonomy=auto
**Scope:** `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`

**Goal.** Owner, 2026-12-01: on the two-column week grid Sunday sits alone on the last row; it must be as wide as Friday + Saturday together.

**Acceptance criteria:**
1. ≥ 700 px: the last day card, when alone on its row, spans both columns and lays its lunch and dinner side by side (RTL-safe divider); one column below 700 px unchanged.
2. CSS only; `tests/planner/pl015-sunday.test.mjs`; `node --test tests/planner/` and the full gate pass; no existing test changed.

**Test commands:**
- `node --test tests/planner/pl015-sunday.test.mjs`

**Sources:** OWNER_DECISIONS 2026-12-01.

### PL-005 — One Meal / One Day modes: unify or remove

**Meta:** area=4 · priority=P3 · risk=medium · deps=none · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `public/js/i18n.js`, `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`, `tests/analytics/**`

**Goal.** Owner decision (SB-16 resolved by the 2026-12-01 approval): no removal without data. Instrument the mode so D15 ("< 5 % of sessions → remove, else unify") can be applied on real data, and unify the O masă / O zi UI with the week planner.

**Acceptance criteria:**
1. The generator-button `plan_generated` carries `props.mode` ∈ {week, day, meal}. Deep-link `plan_generated` events keep their props unchanged (pinned by `scripts/smoke-analytics.mjs`); they always build a week plan, so their mode is "week" by construction. The analytics contract test (AN-001) and smoke-analytics still pass; a new test pins the prop.
2. O masă / O zi show the same card layout as the week (day card with lunch/dinner slots, recipe-name buttons, ⇄/🎲/✕, picker) instead of the legacy table; undo, persons and the PDF next step work there too.
3. The week planner, saved plans and every existing test keep working; `node --test tests/planner/` and the full gate pass; no existing test changed.

**Test commands:**
- `node --test tests/planner/pl005-modes.test.mjs`

**Sources:** PRODUCT_RELEASE_AUDIT 3.6; D15; OWNER_DECISIONS 2026-12-01 (approval of docs/ai/APROBARE_CERINTE_BLOCATE_2026-12-01.md, "Aprob tot, cum e scris"; owner asked for full autonomy).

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

**Meta:** area=5 · priority=P3 · risk=medium · deps=HH-001 · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `public/js/i18n.js`, `public/js/shopping-list.js`, `public/js/household.js`, `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`

**Goal.** Owner decision D3 (2026-11-28): household size only, a 1–8 people multiplier, no member profiles. Mockup approved in chat on 2026-11-30 ("Aprob toate 4"; household size in the PDF title). Owner answers 2026-11-30: free for everyone ("Gratuit pentru toți"); default "ca în rețetă" until the user picks a size ("„Ca în rețetă” până alege"), because today's list sums each recipe as written (656 of 701 recipes serve 4) — the mockup's "2 persoane today" was wrong.

**Acceptance criteria:**
1. `public/js/household.js` holds the pure logic, tested in `tests/planner/hh002-household.test.mjs`: stored value 1–8 or null ("as in the recipe"), key `mp:household` in localStorage only; stepper from null only "+" acts (→ 4), limits 1 and 8; factor = people / that recipe's own servings (4 when missing), 1 while none is chosen; scaled cost rounded to whole RON.
2. With no size chosen, the shopping list, costs and PDF are exactly as today (test on a real 14-recipe week: no factor, factor 1 and a junk factor give an identical list).
3. With a size chosen, the on-page shopping list and the PDF shopping list scale every recipe's quantities by its factor; counted items round up to whole units (2.5 eggs → 3); masses and volumes use the existing formatting. Week overview, day costs, shopping cost summary, toast deltas and PDF meal/day costs use the scaled cost; the shopping summary and the PDF title show the household size.
4. A "Gătesc pentru − N +" control in the planner bar (every mode), with a "ca în rețetă" button to go back; ≥44 px touch targets; aria-labels; no Premium check (free for everyone).
5. Every new string exists in all 14 languages in `i18n.js`; `node --test tests/planner/` and the full gate pass (incl. the PDF regression and glyph-coverage suites); no existing test is changed; no member profiles or per-person data.

**Test commands:**
- `node --test tests/planner/hh002-household.test.mjs`

**Sources:** MASTER_SPEC SB-06; OWNER_DECISIONS D3 + 2026-11-30 mockup approval and answers.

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

**Meta:** area=6 · priority=P3 · risk=medium · deps=none · gate=full · autonomy=auto
**Scope:** `public/js/shopping-list.js`, `public/js/app.js`, `public/js/i18n.js`, `public/js/pantry.js`, `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`, `tests/pdf/snapshots/**`

**Goal.** Owner decision (SB-07 resolved by the 2026-12-01 approval): a local "Am deja acasă" list of staples; in the shopping list (PDF) those items are listed separately under "Verifică dacă mai ai", never silently dropped.

**Acceptance criteria:**
1. `public/js/pantry.js` (pure, tested in `tests/planner/ps002-pantry.test.mjs`): a fixed list of common staples (canonical shopping-list names), the user's ticked set stored in `mp:pantry` (localStorage only), malformed data ignored.
2. An "Am deja acasă" control near the planner tools opens a checklist of the staples; ticks persist.
3. The PDF shopping list moves ticked items into a separate "Verifică dacă mai ai" group (with their quantities); with nothing ticked the list is exactly today's.
4. New strings in all 14 languages; `node --test tests/planner/` and the full gate pass; no existing test changed.

**Test commands:**
- `node --test tests/planner/ps002-pantry.test.mjs`

**Sources:** PPS §5; OWNER_DECISIONS 2026-12-01 (approval of docs/ai/APROBARE_CERINTE_BLOCATE_2026-12-01.md, "Aprob tot, cum e scris"; owner asked for full autonomy).

### PS-003 — Validated substitutions

**Meta:** area=6 · priority=P3 · risk=medium · deps=FD-003 · gate=quick · autonomy=auto
**Scope:** `scripts/enrichment/**`, `data/enrichment/**`, `tests/enrichment/**`

**Goal.** Owner decision (SB-07 resolved by the 2026-12-01 approval): substitution data + validator; every entry has a cited public source and a validation state; seeded with a small set from public sources marked "source-cited, not specialist-validated". Nothing is shown to users until a specialist validates it (allergy safety, SF-004).

**Acceptance criteria:**
1. `data/enrichment/substitutions.json` + `scripts/enrichment/validate-substitutions.mjs`: each entry has from, to, ratio, use context, source {title, url, publisher} and state ∈ {source-cited, specialist-validated}; the validator rejects missing fields, unknown states and duplicate pairs.
2. Seed entries only from public sources (e.g. USDA / FDA / university extension pages), each with its URL, all in state "source-cited"; allergen-relevant swaps are flagged (`allergenNote`).
3. No UI and no app.js change; `tests/enrichment/ps003-substitutions.test.mjs` runs the validator; quick gate passes.

**Test commands:**
- `node --test tests/enrichment/ps003-substitutions.test.mjs`

**Sources:** MASTER_SPEC SB-07; OWNER_DECISIONS 2026-12-01 (approval of docs/ai/APROBARE_CERINTE_BLOCATE_2026-12-01.md, "Aprob tot, cum e scris"; owner asked for full autonomy).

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

**Meta:** area=7 · priority=P3 · risk=medium · deps=FD-003 · gate=quick · autonomy=auto
**Scope:** `scripts/enrichment/**`, `tests/enrichment/**`

**Owner decision 2026-11-22 (SB-08, equipment part):** vocabulary = the `EQUIPMENT` list already in the FD-003 contract (`scripts/enrichment/schema.mjs`); leftovers and non-RO costs stay deferred (TC-003).

**Goal.** Add equipment to the enrichment contract per SB-08 (roadmap LATER: Air Fryer/Thermomix filters need it).

**Acceptance criteria:**
1. Vocabulary from SB-08 in schema + validator with 14-locale labels.

**Test commands:**
- `node --test tests/enrichment/validate.test.mjs`

**Sources:** MASTER_ROADMAP §11 LATER.

### TC-003 — Leftovers planning

**Meta:** area=7 · priority=P3 · risk=medium · deps=none · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `public/js/i18n.js`, `public/js/leftovers.js`, `public/js/shopping-list.js`, `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`

**Goal.** Owner decision (SB-08 resolved by the 2026-12-01 approval): "Gătesc dublu" on a dinner makes the next day's lunch "resturi" of the same recipe; the shopping list counts that recipe once at double portion; undoable.

**Acceptance criteria:**
1. `public/js/leftovers.js` (pure, tested in `tests/planner/tc003-leftovers.test.mjs`): pairs dinner d → lunch d+1 (Sunday dinner has no pair), stored with the plan.
2. A "Gătesc dublu" action on a filled dinner (days 1–6) fills the next lunch with the same recipe marked "resturi"; the action is one undo step; clearing or replacing either slot removes the link.
3. Shopping list and PDF list: a linked pair counts the recipe once with factor ×2 (× household factor), not twice with two separate lists; costs count it once ×2.
4. New strings in 14 languages; `node --test tests/planner/` and the full gate pass; no existing test changed, except the SF-004 slot-write inventory in `tests/planner/sf004-hard-constraints.test.mjs` (+1: the leftover copy — it copies the dinner's own recipe, already in the plan, into the next lunch; owner autonomy grant 2026-12-01, same reasoning as the owner-approved PL-003 swap), with a new test proving the path picks no new recipe. Shopping list and costs need no change: a recipe counted twice equals once at double portion (proved by a test).

**Test commands:**
- `node --test tests/planner/tc003-leftovers.test.mjs`

**Sources:** MASTER_SPEC SB-08; OWNER_DECISIONS 2026-12-01 (approval of docs/ai/APROBARE_CERINTE_BLOCATE_2026-12-01.md, "Aprob tot, cum e scris"; owner asked for full autonomy).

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

**Meta:** area=8 · priority=P3 · risk=high · deps=AW-001 · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `public/js/i18n.js`, `public/js/taste.js`, `public/js/planner-core.js`, `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`

**Goal.** Owner decision (SB-09 resolved by the 2026-12-01 approval): local 👍/👎 on recipes; the generator avoids 👎 recipes; when a pick actually used a 👍 the UI shows that real reason (BRAIN §2, "predictable, not intelligent").

**Acceptance criteria:**
1. `public/js/taste.js` (pure, tested in `tests/planner/aw002-taste.test.mjs`): likes/dislikes by stable recipe id in `mp:taste` (localStorage only); malformed data ignored; nothing sent to a server.
2. 👍/👎 controls on filled slots, and liked recipes marked with 👍 in the picker; Generate and reroll never pick a 👎 recipe (shortage handled like SF-004: say so, never relax hard constraints); a 👍 recipe gets a deterministic preference.
3. A meal chosen because of a 👍 shows "pentru că ți-a plăcut" only when that preference was actually used for that pick; no other invented reasons.
4. New strings in 14 languages; `node --test tests/planner/` and the full gate pass; no existing test changed.

**Test commands:**
- `node --test tests/planner/aw002-taste.test.mjs`

**Sources:** PPS §1b.9; PLANNER_BRAIN_SPEC §2, §4; OWNER_DECISIONS 2026-12-01 (approval of docs/ai/APROBARE_CERINTE_BLOCATE_2026-12-01.md, "Aprob tot, cum e scris"; owner asked for full autonomy).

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

**Meta:** area=9 · priority=P3 · risk=high · deps=none · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `public/js/i18n.js`, `public/js/ratings.js`, `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`

**Goal.** Owner decision (SB-10 resolved by the 2026-12-01 approval): personal ratings only — ★1–5 per recipe, visible only to the user, stored in this browser, optionally used for sorting in the picker. No public reviews or community (needs a live database, moderation and GDPR work; BRAIN §9).

**Acceptance criteria:**
1. `public/js/ratings.js` (pure, tested in `tests/planner/rd002-ratings.test.mjs`): ratings 1–5 by stable recipe id in `mp:ratings` (localStorage only), malformed data ignored.
2. A ★ control (1–5) on filled slots; the picker shows my rating next to each recipe and can sort "My ratings first"; ratings are labelled as private ("doar tu vezi").
3. No server call, no public display, no api/ change; new strings in 14 languages; `node --test tests/planner/` and the full gate pass; no existing test changed.

**Test commands:**
- `node --test tests/planner/rd002-ratings.test.mjs`

**Sources:** PLANNER_BRAIN_SPEC §9; OWNER_DECISIONS 2026-12-01 (approval of docs/ai/APROBARE_CERINTE_BLOCATE_2026-12-01.md, "Aprob tot, cum e scris"; owner asked for full autonomy).

---

## Area 10 — Professional features

### PR-001 — Pro prototype (client → targets → 7 days → edit → PDF)

**Meta:** area=10 · priority=P3 · risk=high · deps=FD-005,SF-002 · gate=full · autonomy=auto
**Scope:** `public/pro/**`, `public/js/pro.js`, `public/css/pro.css`, `tests/pro/**`

**Goal.** Owner decision (SB-11 resolved by the 2026-12-01 approval): an unlisted local prototype page `/pro/` (noindex, no link from the site): client → targets (kcal, protein) → 7 days generated from existing data → edit → PDF. No payment, no server-side client accounts, no marketing.

**Acceptance criteria:**
1. `public/pro/index.html` with `<meta name="robots" content="noindex,nofollow">`, not in the sitemap, not linked from any page; `public/js/pro.js` pure planning core tested in `tests/pro/pr001-pro.test.mjs`.
2. Flow: client form (name, kcal target, protein target, diet chips reusing the SF-004 hard-constraint engine) → generate 7 days (lunch + dinner) choosing recipes whose nutrition best fits the targets → per-day totals vs targets → swap a meal → print/PDF via the browser print stylesheet (no API call).
3. Client data stays in this browser (`mp:pro-clients`); no api/ or Stripe/Supabase code; sitemap URL count unchanged (the page is not in the generated sitemap); the HTML page count grows by exactly 1 (this unlisted page), within the verify-corpus-counts tolerance; full gate passes.

**Test commands:**
- `node --test tests/pro/pr001-pro.test.mjs`

**Sources:** MASTER_ROADMAP §4 Faza 7; OWNER_DECISIONS 2026-12-01 (approval of docs/ai/APROBARE_CERINTE_BLOCATE_2026-12-01.md, "Aprob tot, cum e scris"; owner asked for full autonomy).

### PR-002 — Decide the fate of unused AI endpoints (coach/chat)

**Meta:** area=10 · priority=P3 · risk=medium · deps=none · gate=quick · autonomy=auto
**Scope:** `api/coach.js`, `api/chat.js`, `.github/workflows/build-check.yml`, `CLAUDE.md`

**RC sprint 2026-11-27:** references verified (only the CI `node --check` list; `vercel.json` uses a generic rewrite; no frontend, test or script calls them). The removal is prepared in `docs/autonomous/reports/staged/RC-2026-11-27/PR-002/` (REMOVE.txt + CLAUDE.md + CI list); independent review PASS. Recoverable from git history.

**Goal.** `api/coach.js` and `api/chat.js` are deployed, premium-gated, call OpenAI, and have no UI caller. Owner decides: keep for Pro, or remove the attack/cost surface.

**Owner decision 2026-11-27:** remove, if really unused (owner message: prepare reversible local changes and regression tests; no irreversible deletion). Re-checked 2026-11-27: the only references are the CI `node --check` list and `CLAUDE.md`; `api/_lib/rateLimiter.js` and `requirePremium.js` are shared with other handlers and stay.

**Acceptance criteria:**
1. `api/chat.js` and `api/coach.js` removed from the working tree (no commit; recoverable with `git show 31dde5c:api/chat.js` / `api/coach.js`), their CI `node --check` entries removed, `CLAUDE.md` AI-endpoints section updated.
2. Regression: `tests/ci/api-syntax-list.test.mjs` green (no stale CI entry, every remaining API file listed); `node --test tests/security/` green (Premium checks: check-access, requirePremium-based PDF, webhook untouched); no remaining code reference to `/api/chat` or `/api/coach`.
3. Nothing else changes: `rateLimiter.js`, `requirePremium.js`, `package.json` (`openai` stays; removing it is a separate lockfile change).

**Test commands:**
- `node --test tests/ci/ tests/security/`
- `npm test`

**Sources:** MASTER_SPEC §3.10; staged RC-2026-11-27/PR-002/.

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
**Scope:** `public/js/recipes.js`, `tests/content/i18n-baseline.json`, `public/**/*.html`, `public/sitemap.xml`, `public/data/**`, `public/js/*.generated.js`, `public/js/recipe-packs/**`, `scripts/sitemap-lastmod.json`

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

### GDPR-002 — Deletion endpoint: identity confirmed by a one-time code (code only)

**Meta:** area=X · priority=P1 · risk=high · deps=GDPR-001 · gate=full · autonomy=auto
**Scope:** `api/delete-my-data.js`, `tests/security/**`

**Split 2026-11-27 (owner approved preparing GDPR-002):** the live `api/delete-my-data.js` deletes a non-subscriber's `tokens` rows and analytics trail for **whoever types the email** (no identity check). The code fix does not depend on SB-12's legal questions, so it is separated from the privacy page / legal text, which move to GDPR-003 (still blocked on SB-12). The identity provider is Supabase Auth OTP (already in the project, no new service). Prepared and reviewed in `docs/autonomous/reports/staged/RC-2026-11-27/GDPR-002/` (tests 13/13; RC mirror security+ci 90/90 on 2026-11-27). `tests/security/_lib/offline-backends.mjs` belongs to SEC-002 (DONE) → needs `grant`. Production activation needs owner Supabase Auth settings (email templates with `{{ .Token }}`) — until then the endpoint answers 503 and deletes nothing (fails closed).

**Acceptance criteria:**
1. Deletion happens only after `verifyOtp` proves the requester controls the mailbox; email alone deletes nothing; a code or session for another address never deletes this one (tests).
2. Active or lifetime subscription → 409, nothing deleted; Auth email failure → 503, nothing deleted; per-email and per-IP rate limits; no account probing; no plaintext email in logs (tests).
3. Only the requester's own rows are deleted (shared-browser `anon_id` guard); the `data_deletion_requested` audit row (email hash only) is kept (tests).
4. Tests use only synthetic data and offline fakes; `npm test` and `node --test tests/security/` green.

**Test commands:**
- `node --test tests/security/`
- `npm test`

**Sources:** `api/delete-my-data.js`; MASTER_SPEC SB-12; staged RC-2026-11-27/GDPR-002/README.md.

### GDPR-003 — Privacy page, terms and public deletion form (step 1: drafts for the lawyer)

**Meta:** area=X · priority=P2 · risk=high · deps=GDPR-002 · gate=full · autonomy=auto
**Scope:** `docs/autonomous/reports/staged/GDPR-003/**`

_Owner decisions: D10 (2026-11-28) — Brevo (EU) as transactional email provider and the proposed retention periods go to a lawyer; draft texts may be prepared; publication only after legal sign-off and the owner's company data. 2026-11-30: blanket approval to unblock and run. **This step produces drafts only:** nothing under `public/`, no translation, no publication; step 2 (14 languages + public pages + form) stays blocked on SB-12 legal sign-off and company data._

**Goal.** Bring the GDPR-002 Romanian drafts (`staged/RC-2026-11-27/GDPR-002/legal/*.md`) up to date with D10 and with what changed since (AC-003 verified-email recovery, SF-004 allergen wording), and give the owner one package to take to the lawyer.

**Acceptance criteria:**
1. `staged/GDPR-003/POLITICA_CONFIDENTIALITATE_DRAFT_RO.md` and `TERMENI_SI_CONDITII_DRAFT_RO.md` are updated drafts: D10 proposals appear only as **proposals for the lawyer** (never as legal bases or final periods); the AC-003 Supabase Auth users for buyers who recover Premium and the SF-004 allergen/diet limits are described from the code; every company datum, legal basis, retention period and legal choice stays a `[DE COMPLETAT]` / `[DE DECIS]` / `[DE VALIDAT JURIDIC]` marker — nothing invented.
2. `staged/GDPR-003/INTREBARI_JURIST.md` lists every open legal question of the two drafts (each traced to its section), plus the deletion-form and lifetime-plan (409) questions.
3. `staged/GDPR-003/README.md` states what changed against the GDPR-002 drafts, what the owner must supply, and the order: company data → lawyer → RO final → 13 translations → public pages + form (GDPR-002 two-step endpoint) → owner's Supabase Auth SMTP (Brevo) setup. Nothing under `public/` changes; nothing is published or sent.

**Test commands:**
- `npm test`

**Sources:** MASTER_SPEC SB-12; GDPR-002; DECIZII_PRODUS_V2 D10; AC-003; SF-004.

### SEC-001 — Security open items (priceId allowlist, webhook events, durable rate limit)

**Meta:** area=X · priority=P1 · risk=high · deps=none · gate=quick · autonomy=auto
**Scope:** `api/create-checkout-session.js`, `api/stripe-webhook.js`, `api/_lib/rateLimiter.js`, `tests/security/**`

**Owner 2026-11-22 (run approved via `factory approve-run`, supervised; risk stays high — local only, mocks / no live keys; integration still needs owner review):** no production services touched, no live Stripe keys. Items the code cannot close (Stripe dashboard webhook subscription, a durable rate-limit store) are documented for owner acceptance.

**Goal.** Open items from SECURITY_FIX_PHASE_1 / PRODUCT_RELEASE_CHECKLIST §6. Billing code ⇒ explicit approval required.

**Acceptance criteria:**
1. Each item fixed or explicitly accepted by the owner, with evidence.

**Test commands:**
- `npm test`

**Sources:** SECURITY_FIX_PHASE_1; PRODUCT_RELEASE_CHECKLIST §6.

### MOB-001 — Real-device mobile checks

**Meta:** area=X · priority=P2 · risk=low · deps=none · gate=quick · autonomy=auto
**Scope:** `docs/autonomous/reports/**`

_Owner decision 2026-11-28 (MOB-001) + 2026-11-30 ("le deblochez pe toate si tu le faci"): the agent prepares a 10-minute real-device checklist; the owner runs it on real hardware. The agent never fills in device results._

**Goal.** RESP open manual tests: iOS Safari keyboard vs bottom sheet, real phones, physical print. Needs hardware ⇒ the agent prepares, the owner executes.

**Acceptance criteria:**
1. `docs/autonomous/reports/MOB-001-device-checklist.md` lists every open manual check from PLANNER_RESPONSIVE_SPEC §8 (each traced to its spec line), with exact steps, URL, expected result and a pass/fail/notes column per device (iOS Safari, Android Chrome, physical print), sized to about 10 minutes in total.
2. The result columns are left empty for the owner; the report states that no device result was produced by the agent.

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

**Owner 2026-11-22:** investigate PDF generation through the browser engine (HTML → PDF, e.g. headless Chromium/Edge) for `ar`, with tests for glyphs, RTL, layout, copy, search and Unicode extraction; DONE only when the acceptance criteria are met. Scope widened to `public/pdf/**` only if a print template is needed there (none so far).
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


### PL-006 — Planner correctness fixes: saved-recipe identity, unverified vegan chip

**Meta:** area=4 · priority=P1 · risk=medium · deps=SF-006,PDF-002 · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `public/js/recipe-lookup.js`, `tests/planner/**`

**Owner 2026-11-23 (overnight sprint, priority 2):** fix `DAY_ABBREV.ar`; fix the wrong restore of saved recipes (Mercimek Çorbası / Lentil Soup) with stable identifiers, not translated names; apply in V2 the rule that the vegan label is not shown without verification (planner part here; static pages/search in SF-007). One task because both change `public/js/app.js` (factory ownership: a DONE task keeps its files).
_Split 2026-11-23 (agent, before the gate): the Arabic-weekday part changes the ar PDF snapshot owned by DONE PDF-002 and needs an owner grant → moved to PL-008. Scope reduced accordingly (no widening)._

**Goal.**
- **(a)** PDF day headers for `ar` are cut to ambiguous 3-letter fragments ("الا", "الأ" twice). Source: `app.js` DAY_ABBREV only overrides `tr`.
- **(b)** `app.js` resolves stored favourites, plan slots and cart entries by matching the stored EN name against every locale. Four EN names collide with another recipe's localized name, so "Mercimek Çorbası" (329) is restored as Lentil Soup (95). The issue is documented in AW-001.
- **(c)** The planner shows a "🌿 Vegan" chip from unverified tags. Per SF-006 and the owner, no unverified vegan label is shown.

**Acceptance criteria:**
1. Every stored-name lookup in `app.js` (favourites picker, plan restore, cart fill) uses one shared resolver: recipeId if present → exact EN (case-sensitive) → EN case-insensitive → any-locale fallback. A regression test covers all 4 ambiguous names (329 is no longer restored as 95) plus unambiguous names in several locales.
2. The planner no longer renders a vegan chip/label while no verified vegan record exists. `vegan` still counts as vegetarian for the vegetarian filter (diet-filter unchanged). A test pins this.
3. Full gate passes; `node --test tests/planner/ tests/pdf/` green; no change to recipe data.

**Test commands:**
- `node --test tests/planner/`

**Sources:** owner 2026-11-23; AW-001 report §live bug; SF-006 evidence; PDF-002 evidence (DAY_ABBREV follow-up).

### PL-008 — Arabic weekday labels in the PDF (DAY_ABBREV.ar)

**Meta:** area=X · priority=P1 · risk=low · deps=PL-006 · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `tests/pdf/fixture.test.mjs`, `tests/pdf/snapshots/ar.txt`

**Owner 2026-11-23:** fix `DAY_ABBREV.ar` and check the Arabic weekdays (split from PL-006).

**Goal.**
- `app.js` builds PDF day headers with `slice(0,3)`. For `ar` this keeps only "ال" + one letter: "الا", "الث", and "الأ" twice (Wednesday and Sunday).
- Fix: an `ar` override with the 7 full weekday names from `i18n.ar.weekdays`. Arabic has no standard 3-letter forms.
- Verified locally (2026-11-23):
  - the change is one line in `app.js`;
  - the PDF-004 regression then fails only on the `ar` snapshot (day names), as intended;
  - the other 13 locales are unchanged.

**Acceptance criteria:**
1. The `ar` payload has the 7 full, unique weekday names. The fixture todo test becomes a normal passing test, and the other 13 locales' labels and snapshots are unchanged.
2. The `ar` snapshot is updated deliberately (`--update`), with the diff limited to the day headers.
3. Full gate passes.

**Test commands:**
- `node --test tests/pdf/`

**Note:**
- `tests/pdf/snapshots/ar.txt` belongs to DONE PDF-002, and `public/js/app.js` to PL-006 once DONE. In no-commit mode this needs an owner `factory grant PL-008 --paths "public/js/app.js,tests/pdf/snapshots/ar.txt"`.
- Until then: BLOCKED — APPROVAL REQUIRED: ownership grant.

**Sources:** owner 2026-11-23; PDF-002 evidence; tests/pdf/fixture.test.mjs todo.

### SF-007 — Unverified vegan label off the static site and search (V2)

**Meta:** area=3 · priority=P1 · risk=medium · deps=SF-006 · gate=full · autonomy=auto
**Scope:** `scripts/generate-content.mjs`, `public/**/*.html`, `public/sitemap.xml`, `scripts/sitemap-lastmod.json`, `public/data/**`, `scripts/build-search-index.mjs`, `scripts/build-full-index.mjs`, `tests/content/**`

**Owner 2026-11-25:** scope extended with `scripts/build-full-index.mjs` (chat: "Yes, add to scope") — it builds the shipped `public/data/recipe-search-index.<lc>.json` read by the explorer.

**Owner 2026-11-23:** apply in V2 the rule "no vegan label without verification", including tiles and search. Local only; production untouched.

**Goal.**
- Recipe tiles (first 2 tags) and Recipe JSON-LD `keywords` print the localized "Vegan" label for 37 recipes that have no verified record.
- Search indexes may expose it too.
- The fix is to stop printing the vegan label until a verified overlay record exists (SF-006 contract).

**Acceptance criteria:**
1. No generated page or search index shows the vegan label/keyword for a recipe without a verified vegan record (today: none). The vegetarian label is unaffected.
2. Page and sitemap counts unchanged; full gate passes.
3. Evidence: before/after for one vegan-tagged recipe (tile + JSON-LD keywords).

**Test commands:**
- `node scripts/verify-corpus-counts.mjs`

**Note:**
- Regenerated outputs overlap files owned by FD-006 and I18N-002 (DONE): `public/hi/recipes/**`, sitemap, lastmod, search indexes. In no-commit mode this needs an owner `factory grant` before it can pass the ownership gate.
- Until then: BLOCKED — APPROVAL REQUIRED: ownership grant.

**Sources:** owner 2026-11-23; SF-006 evidence (live vegan labels).

### QA-005 — Cypress coverage of the main user flows (local V2, all APIs mocked)

**Meta:** area=X · priority=P1 · risk=low · deps=PL-006 · gate=quick · autonomy=auto
**Scope:** `cypress/**`

**Owner 2026-11-23 (overnight sprint, priority 3):** extend Cypress for the important user flows. Test V2 locally; on meal-planner.ro only public, non-destructive, limited checks. A feature counts as tested only when its effect is asserted, not just that the page exists.

**Goal.** The current suite (6 specs, 56 tests) covers homepages, planner basics, recipes, explorer, SEO plans and diet safety. Missing:
- generator + diet restrictions end to end;
- search/filters/ingredients results;
- save/restore of a plan, including the PL-006 identity fix;
- shopping list contents;
- language switch + RTL;
- PDF export request payload;
- premium gating with mocked check-access;
- checkout request (mocked `/api/create-checkout-session`: same-origin URLs, allowed priceId).

**Acceptance criteria:**
1. New specs assert observable results for each flow listed in Goal. All `/api/*` calls are stubbed: no network to Stripe, Supabase or OpenAI, and no real keys.
2. `npm run cy:local` is green (all old and new tests). The summary JSON is saved as evidence.
3. No spec writes to production. Any prod run is limited to read-only checks already allowed by the config.

**Test commands:**
- `node scripts/dev/run-cypress.mjs local`

**Sources:** owner 2026-11-23; cypress.config.mjs; existing specs.

### PL-009 — PDF payload and shopping list use the slot identity (PL-006 residual)

**Meta:** area=4 · priority=P2 · risk=low · deps=PL-006 · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `tests/planner/**`, `cypress/**`

**Found 2026-11-24** in QA-005 review 2 (confirmed read-only by the reviewer). PL-006 made planner slots carry `data-recipe-id`, but two paths still resolve the slot text by name only:
- `buildPdfV2Payload` → `findRecipe` (~L1529);
- the shopping-list ingredient builder in `updateShoppingList` (~L2186).

For the 15 identical-name pairs (e.g. tr "Mercimek Çorbası" 329 / 95, ar "شكشوكة" 44 / 179), the PDF or the shopping list can carry the twin recipe's ingredients and cost.

**Acceptance criteria:**
1. Both paths resolve each meal through the slot identity (same rule as `getRecipeByInput(val, el)`). For unambiguous names, behaviour is unchanged.
2. Regression tests: unit tests plus Cypress (tr 329 vs 95: PDF payload and shopping list show 329's ingredients).
3. Full gate passes; Cypress suite green.

**Test commands:**
- `node --test tests/planner/`

**Note:**
- `public/js/app.js` belongs to DONE PL-006 and `cypress/**` to DONE QA-005. This needs an owner `factory grant PL-009 --paths "public/js/app.js,cypress/e2e/**"`.
- Until then: BLOCKED — APPROVAL REQUIRED: ownership grant.

**Sources:** QA-005 evidence + review 2; PL-006 evidence.

### SEC-002 — Stripe webhook: late, duplicate and out-of-order events (SEC-001 residual)

**Meta:** area=X · priority=P1 · risk=high · deps=SEC-001 · gate=full · autonomy=auto
**Scope:** `api/stripe-webhook.js`, `tests/security/**`

**Owner 2026-11-26** (chat, "MEAL PLANNER V2 — CONTINUARE DUPĂ SEC-001", priority 1): investigate and fix locally the reviewer's observation that an old subscription event can restore access after cancellation. Handle duplicate, late and out-of-order events without revoking legitimately paid access. Do not treat the risk as accepted because it is LOW. Local, reversible; no Stripe/Vercel/Supabase/production change.

**Reproduced 2026-11-26 (offline):** with the SEC-001 webhook, a late `customer.subscription.updated(active)` after `.deleted` and a re-delivered `checkout.session.completed` both restore access (`scratch_phase2/sec002-repro.mjs`). Staged suite: `tests/security/` 54/54 on the staged fix (ordering suite 24 cases), and 14/54 fail on the SEC-001 webhook.

**Acceptance criteria:**
1. Access is derived from the subscription's **current** state (re-read from Stripe), not from the event snapshot. Duplicates are idempotent, and any arrival order converges.
2. An ended subscription never restores access: late `updated`, late or duplicate checkout, late renewal invoice. Events of an old subscription never touch a new subscription's row. A live new subscription may take over an ended row.
3. Legitimately paid access is kept: a stale `past_due` after the recovery, renewal, cancel at period end.
4. Failed payment (past_due keeps access while Stripe retries; unpaid revokes), incomplete (no access), incomplete → active (access) and reinstatement after `unpaid` → paid are all tested.
5. Stripe unreachable: grant-type events answer 500 (Stripe retries) and write nothing. Checkout included, except a provisional (+35 days, never lifetime) row for a brand-new, paid customer. `.deleted` still revokes; a 404 subscription grants nothing. No subscription row ever gets a NULL expiry.
5b. Concurrent deliveries: a stale read cannot resurrect a row of the same subscription that is already terminal (`canceled` / `incomplete_expired`) and cannot shorten a later expiry; a provisional row (`subscription_status = provisional`) may be corrected down. A second live subscription never takes over a live row. No reliance on a UNIQUE constraint the repo cannot prove (plain insert; 23505 = row exists).
6. Existing security tests stay green with their assertions unchanged (only an offline Stripe-API stub is added to their harness). Full gate and an independent review pass.

**Test commands:**
- `node --test tests/security/`

**Note:**
- `api/stripe-webhook.js` and two test files belong to DONE SEC-001. This needs an owner `factory grant SEC-002 --paths "api/stripe-webhook.js,tests/security/stripe-webhook-basil.test.mjs,tests/security/stripe-webhook-insert-path.test.mjs"`.
- risk=high needs `factory approve-run SEC-002`.
- Prepared and reviewed in `docs/autonomous/reports/staged/SEC-002/`.

**Sources:** SEC-001 review 3 (low: event order); owner 2026-11-26.

### QA-006 — Security suite is a mandatory, non-removable part of the automated check

**Meta:** area=X · priority=P1 · risk=low · deps=none · gate=quick · autonomy=auto
**Scope:** `tests/ci/**`, `scripts/run-tests.mjs`

**Owner 2026-11-26** (priority 2): every test in `tests/security/` must be part of the mandatory automated check, so that any security regression stops validation. Do not change or weaken existing tests.

**Finding 2026-11-26:** `npm test` (`scripts/run-tests.mjs`) already discovers `tests/**/*.test.mjs` recursively, including the 5 `tests/security` files, and CI (`build-check.yml`) and the factory gate both run `npm test`. Proof: with the pre-SEC-001 webhook, `npm test` exits 1. What is missing is protection against the suite silently dropping out (deleted, renamed, skipped, wiring changed). QA-003 forbids running suites twice in CI, so the guard lives inside `npm test`.

**Acceptance criteria:**
1. `tests/ci/security-suite-wired.test.mjs` fails if:
   - a required security file is missing;
   - the suite has fewer than 30 test cases;
   - any security test is skip / todo / only;
   - `npm test` stops discovering `tests/security` recursively or stops failing on a failed suite;
   - CI stops running `npm test` on push/PR or allows it to fail;
   - the factory gate stops running `npm test`.
2. `scripts/run-tests.mjs --list` prints the real discovery (no execution), and the guard checks it. Runner failure propagation is checked on a copy in a temp dir. Mutation evidence for each guard (12 mutations). `npm test` exits 1 when a security test fails.
3. No existing test changed; `npm test` and the gate pass.

**Test commands:**
- `node --test tests/ci/`

**Sources:** owner 2026-11-26; QA-003; SEC-001.

### SEC-003 — Premium access end to end + email out of URLs and logs

**Meta:** area=X · priority=P1 · risk=high · deps=SEC-002 · gate=full · autonomy=auto
**Scope:** `api/check-access.js`, `public/js/app.js`, `public/js/content.js`, `cypress/e2e/08-user-flows.cy.js`, `tests/security/**`

**Owner 2026-11-27** (RC sprint, phase 2): verify the full Premium flow locally with mocks; remove emails from URLs and logs, with tests against data leaks.

**Finding 2026-11-27:** `check-access` and `requirePremium` (the Premium decision) had no test. The client sends `GET /api/check-access?email=…` in 3 places, so the email lands in Vercel/CDN logs, browser history and Referer headers. Server logs are already clean (SEC-001 hashes the webhook log).

**Acceptance criteria:**
1. `check-access` accepts `POST {email, session_id}`. `GET` stays answered for cached clients during one release. `Cache-Control: no-store`; other methods → 405.
2. `app.js` and `content.js` never put an email in a URL (test).
3. `tests/security/premium-access.test.mjs` covers, through both gates (`check-access`, `requirePremium`): buy → cancel → resubscribe; past_due/unpaid; seconds vs ms; lifetime; several rows; fail closed (missing email, DB down, forged session); no plaintext email in any log line.
4. Cypress `08-user-flows` intercepts POST and asserts no email in the URL. No other test weakened.

**Test commands:**
- `node --test tests/security/`

**Note:** prepared in `docs/autonomous/reports/staged/RC-2026-11-27/SEC-003/`; test 7/7; 6 of 7 fail on the current code. The files belong to DONE tasks (PL-006/PL-009/QA-005/SEC-001), so this needs owner `grant` + `approve-run`.

### SEC-004 — Remove the legacy anon-key `tokens` reader (api/check-token.js)

**Meta:** area=X · priority=P1 · risk=high · deps=none · gate=full · autonomy=auto
**Scope:** `api/check-token.js`, `.github/workflows/build-check.yml`, `tests/ci/**`

**Finding 2026-11-27:** `api/check-token.js` reads `tokens` with `SUPABASE_ANON_KEY`, which works only if RLS lets the anon role read `tokens`. An anon key is in the repository's git history under `public/`. If production RLS is permissive, customer emails are publicly readable. No page calls check-token; only a Cypress stub mentions it.

**Acceptance criteria:**
1. `api/check-token.js` removed together with its CI `node --check` entry; nothing else references it (CI tests green). The positive control in `tests/ci/api-syntax-list.test.mjs` (it removed check-token from the YAML) is rebuilt on a file that is really listed, so it does not become vacuous.
2. The owner runs `staged/RC-2026-11-27/SUPABASE/01-readonly-schema-check.sql` §5–7. If anon can read `tokens`/`events`, `03-PROPOSAL-rls-lockdown.sql` is applied **after** this removal is deployed (owner-only, production).

**Test commands:**
- `node --test tests/ci/`

### SEC-005 — Stripe read-time ordering column (closes R1 in both directions)

**Meta:** area=X · priority=P2 · risk=high · deps=SEC-002 · gate=full · autonomy=auto
**Scope:** `api/stripe-webhook.js`, `tests/security/**`, `docs/autonomous/reports/staged/SEC-005/**`

**Owner decision (2026-11-28, "APROB SEC-005: cod local, migrația o execut eu ulterior"; run approved 2026-11-30, "Da, rulează tu"):** implement and test offline the protection against duplicate, late and reordered Stripe events; prepare the SQL for `tokens.stripe_synced_at` but do not run it; keep SEC-002 active. Production: the owner runs the migration, then the webhook is deployed (never the other way round).

**Acceptance criteria:**
1. Every subscription write records when its Stripe read started (`stripe_synced_at`, ms, taken immediately before `stripe.subscriptions.retrieve`) and is accepted only if that read is not older than the stored one; the existing SEC-002 guards (terminal states, not shorter, event de-duplication) stay active.
2. Ordering never uses the webhook receipt time or the event's `created` time as the subscription's state: a late or replayed old event re-reads the current subscription from Stripe and can neither revoke nor restore access against a newer read (tested explicitly).
3. Offline tests (fake Stripe + fake Supabase, no network, no keys) for: duplicate delivery, late delivery, reordered delivery in both directions (stale active after unpaid, stale unpaid after payment), cancellation, legitimate reactivation, renewal, late payment, replay of an old event; the race tests fail without the guard and pass with it.
4. Before the migration exists the webhook keeps working (missing column tolerated, falls back to SEC-002 behaviour) — tested.
5. `docs/autonomous/reports/staged/SEC-005/` holds the migration SQL, read-only pre-checks and post-checks, the rollback plan and the exact order migration → deploy (and rollback order); nothing is run against Supabase.
6. The existing security tests stay green.

**Test commands:**
- `node --test tests/security/`

### DOC-002 — RC documents: Supabase check result, applied RLS lockdown, SEC-004 closure

**Meta:** area=X · priority=P1 · risk=low · deps=SEC-004 · gate=quick · autonomy=auto
**Scope:** `docs/autonomous/reports/RC_V2_FINAL_REPORT_2026-11-27.md`, `docs/autonomous/reports/LAUNCH_PACKAGE_2026-11-27.md`, `docs/autonomous/reports/staged/RC-2026-11-27/SUPABASE/**`, `docs/autonomous/reports/staged/RC-2026-11-27/SEC-004/**`

**Goal.** Docs written during SEC-004's REVIEW were set aside so `done` judged exactly the submitted tree; they are redone here as their own task. Owner-approved production change 2026-11-27: policy `Allow select for all` dropped on `tokens`, all privileges revoked from anon/authenticated on `tokens`/`events` (verified by catalog query; site check-access still answers).

**Acceptance criteria:**
1. `SUPABASE/01-RESULTS-2026-11-27.md` records the read-only check result and the applied lockdown with its verification; `03-PROPOSAL-rls-lockdown.sql` is marked as applied (targeted form) on 2026-11-27.
2. `RC_V2_FINAL_REPORT` §9 records batch-13 results and SEC-004 DONE; `LAUNCH_PACKAGE` no longer treats the lockdown as conditional (applied) and lists anon-key rotation as an owner recommendation.
3. The staged SEC-004 copy of `tests/ci/api-syntax-list.test.mjs` matches the factory version.
4. No code outside `docs/` changes.

**Test commands:**
- `node -e "const fs=require('fs');const r='docs/autonomous/reports/';const a=fs.readFileSync(r+'staged/RC-2026-11-27/SUPABASE/01-RESULTS-2026-11-27.md','utf8');const l=fs.readFileSync(r+'LAUNCH_PACKAGE_2026-11-27.md','utf8');const f=fs.readFileSync(r+'RC_V2_FINAL_REPORT_2026-11-27.md','utf8');const n=s=>s.replace(/\r/g,'');if(!/APLICAT/.test(a)||!/APLICAT/.test(l)||!/SEC-004.*DONE/.test(f)||n(fs.readFileSync('tests/ci/api-syntax-list.test.mjs','utf8'))!==n(fs.readFileSync(r+'staged/RC-2026-11-27/SEC-004/files/tests/ci/api-syntax-list.test.mjs','utf8')))process.exit(1)"`

### UI-001 — Planner card: 👎 + 🍲 only (rating moves to recipe pages)

**Meta:** area=4 · priority=P2 · risk=low · deps=TC-003,AW-002,RD-002 · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`

**Goal.** Owner, 2026-12-01: TC-003/AW-002/RD-002 each added a row under every meal (day card 416 → 592 px; mobile dinner ~366 px). After the frontend council and the owner's decision (AskUserQuestion 2026-12-01: rating = Google-style public ★ average + count on the recipe page, any verified account, shown from 5 ratings — built separately in RT-001, not activated; planner card = "👎 + average only"), the planner card keeps only the local 👎 "nu mi-o mai propune" (AW-002, affects generation) and the 🍲 "Gătesc dublu" pill; the per-slot 👍 and ★ controls go away. The read-only average chip is RT-001's job.

**Acceptance criteria:**
1. Each filled meal has one `.pw-foot` row after `.pw-meta` with only: the leftover badge (lunches), 👎 (`data-act="dislike"`, `aria-pressed`, label `aw.dislike`) and the 🍲 pill (Mon–Sat dinners, `aria-pressed`, title matching its state); no 👍 and no ★ buttons on slots; 👎 still removes the recipe from Generate and 🎲 (AW-002).
2. "pentru că ți-a plăcut" still appears in the kind row (never under the ⇄ 🎲 ✕ actions, LTR and RTL) when a stored like actually drove the pick; the picker keeps the 👍 mark and the personal ★ display + "My ratings first" toggle only when such data is stored; no private-rating legend on the planner; logical CSS only; 44 px targets on coarse pointers.
3. Measured in a browser: desktop meal ≤ 200 px (was 254), mobile 375 px lunch and dinner ≤ 270 px (was 317/366), one feedback row on every meal at 360 px and 375 px in ro, ar and hi; no horizontal overflow.
4. `tests/planner/ui001-compact-controls.test.mjs`; the RD-002 test assertions about the removed per-slot ★ (rd002 AC2/AC3 slot parts) are replaced by assertions of the owner's new behaviour (documented in evidence, no other existing test changed); `node --test tests/planner/` and the full gate pass.

**Test commands:**
- `node --test tests/planner/ui001-compact-controls.test.mjs`

**Sources:** OWNER_DECISIONS 2026-12-01 (frontend council; owner AskUserQuestion on recipe ratings).

### RT-001 — Public recipe ratings (Google-style): built and tested, NOT activated

**Meta:** area=9 · priority=P3 · risk=medium · deps=AC-003,UI-001 · gate=full · autonomy=auto
**Scope:** `public/js/recipe-ratings.js`, `api/_lib/recipeRatings.js`, `.github/workflows/build-check.yml`, `docs/autonomous/reports/staged/RT-001/**`, `tests/ratings/**`

**Goal.** Owner decision 2026-12-01 (chat + AskUserQuestion; council q2–q4): recipe ratings like Google reviews for businesses — ★1–5, the page shows the average and the number of ratings, only on the recipe page, any verified account (one rating per recipe, editable), stars only, shown from 5 ratings; the planner later shows the read-only average. Owner: implement now but do not put it into production ("o să implementăm dar nu o să le punem acum în main"). This task builds the inert core only.

**Acceptance criteria:**
1. `public/js/recipe-ratings.js` (pure, no DOM/network, `RATINGS_PUBLIC = false`, `MIN_RATINGS = 5`): validation, aggregation (count + 1-decimal average), the single static `ratings.json` format + tolerant parser, threshold (`displayFor` → null below 5), localized chip text and screen-reader label, schema.org `AggregateRating` only ≥ 5.
2. `api/_lib/recipeRatings.js` (not a route): only a verified account (AC-003 identity) may rate — legacy/refused → 401, never an email from the body; one editable rating per account and recipe (upsert); own rating deletable; account stored as an HMAC of the email (ANALYTICS_HASH_SALT convention), no salt → 503; 405/400 validation; nightly file builder.
3. `docs/autonomous/reports/staged/RT-001/`: SPEC.md (decisions, data contract, owner-only launch steps incl. privacy text, migration, route + CI list, flag) and an additive `migration.sql` (table + RLS service-role only + totals view) — nothing applied, nothing in `supabase/migrations/`, no route, no change to app.js, the generator or vercel.json.
4. `tests/ratings/rt001-ratings.test.mjs` offline (fake identity + fake DB); the new `api/_lib` file is added to the `node --check` list in `.github/workflows/build-check.yml` (QA-001 guard); full gate passes; no existing test changed.

**Test commands:**
- `node --test tests/ratings/rt001-ratings.test.mjs`

**Sources:** OWNER_DECISIONS 2026-12-01 (recipe ratings Google-style).

### RT-002 — Recipe ratings UI (recipe-page block + planner chip), strings, RT-001 follow-ups — NOT activated

**Meta:** area=9 · priority=P3 · risk=medium · deps=RT-001 · gate=full · autonomy=auto
**Scope:** `public/js/recipe-rating-widget.js`, `public/js/recipe-ratings.js`, `public/js/i18n.js`, `api/_lib/recipeRatings.js`, `docs/autonomous/reports/staged/RT-002/**`, `tests/ratings/**`

**Goal.** Owner decision 2026-12-01 (Google-style ratings, only on the recipe page, planner shows the average subtly, from 5 ratings, built but not in production) and owner 2026-12-02 ("treci la următoarele cerințe"; next-work choice left to the agent). Build the UI pieces and close the RT-001 review follow-ups, still inert.

**Acceptance criteria:**
1. `public/js/recipe-rating-widget.js`: recipe-page block (average from 5 ratings, otherwise an invitation; 1–5 stars with `aria-pressed` only for a verified session, otherwise a confirm-email button) and a read-only planner chip ('' below 5); escaped HTML; one delegated click handler; `loadRatings()` makes no request while `RATINGS_PUBLIC` is false; nothing imports the module yet.
2. `rt.*` strings in all 14 languages with `{n}` / `{avg}` / `{count}` placeholders kept.
3. RT-001 follow-ups: numeric recipe ids must be safe integers; a dedicated `RATINGS_HASH_SALT` (never the analytics salt); `eraseRatingsFor(email)` helper for the deletion flow.
4. `docs/autonomous/reports/staged/RT-002/LAUNCH.md`: owner-only launch steps, including the decision needed because AC-003 codes go only to buyers while the owner chose "any verified account" (conflict with D1).
5. `tests/ratings/rt002-widget.test.mjs`; RT-001 tests unchanged and green; full gate passes.

**Test commands:**
- `node --test tests/ratings/rt002-widget.test.mjs`

**Sources:** OWNER_DECISIONS 2026-12-01 (recipe ratings Google-style; RT-001 follow-ups), 2026-12-02.

### PL-016 — Recipe detail panel in the planner (owner-approved mockup A1)

**Meta:** area=4 · priority=P2 · risk=low · deps=UI-001,HH-002 · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `public/js/i18n.js`, `public/js/recipe-panel.js`, `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`

**Goal.** Owner, 2026-12-02: "Approve A1 and B1" (mockup `docs/mockups/v2-side-panel-reroll-2026-12-02.html`, BRAIN §9 1b). See a recipe's photo, first ingredients and the way to the full recipe without leaving the planner. The meal name keeps opening the replace picker (2-second rule); no 4th action button on the card.

**Acceptance criteria:**
1. A "Detalii ›" button in each filled meal's feedback row (after 👎; placed there instead of the clamped description so it can never be cut off) opens a modal dialog: side panel ≥ 700 px, bottom sheet below; focus moves in; Esc, ✕ and the backdrop close it; focus returns to "Detalii".
2. Panel content: photo (existing image map, lazy; placeholder when none), name and chips in the planner language, servings ("ca în rețetă" or "pentru N pers."), first 4 ingredients scaled to the household (unit-less counts round up, never 0) + "+N ingrediente", "⇄ Înlocuiește" (same picker as the name) and "Vezi rețeta completă ↗" to the existing recipe page of that language.
3. Card height unchanged (desktop ≤ 200 px, mobile ≤ 270 px, one feedback row at 360/375 px in ro, ar, hi), no horizontal overflow; strings in 14 languages; logical CSS; 44 px touch targets.
4. `tests/planner/pl016-recipe-panel.test.mjs` (incl. the full-recipe link resolving to a generated page in all 14 languages); `node --test tests/planner/` and the full gate pass; no existing test changed.

**Test commands:**
- `node --test tests/planner/pl016-recipe-panel.test.mjs`

**Sources:** OWNER_DECISIONS 2026-12-02 (mockup approval A1 + B1).

### PL-017 — Reroll with a criterion in the change toast (owner-approved mockup B1)

**Meta:** area=4 · priority=P2 · risk=low · deps=PL-004,PL-016 · gate=full · autonomy=auto
**Scope:** `public/js/app.js`, `public/js/i18n.js`, `public/js/reroll-criteria.js`, `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`

**Goal.** Owner, 2026-12-02: "Approve A1 and B1" (mockup B1, BRAIN §9.4). After 🎲 the change toast offers "⏱ mai rapidă · 💰 mai ieftină · 🌍 altă bucătărie"; a tap rerolls the same slot with that criterion. No new button on the card; "same protein" is not offered (no data for the corpus).

**Acceptance criteria:**
1. `public/js/reroll-criteria.js` (pure): faster (time strictly lower), cheaper (cost strictly lower), other cuisine (different origin); missing data → no candidates; only criteria that can succeed are offered.
2. A criterion reroll draws only from the pool that already passed every hard constraint (diet, 👎, max time, no duplicates) — it can only narrow it; nothing found → a plain message ("Nu am găsit o rețetă mai rapidă care respectă filtrele"), no change, no undo step; a success is one undo step (PL-004) and the toast offers the criteria again for the new meal.
3. Options wrap under the toast text, 44 px touch targets, logical CSS, strings in 14 languages; no change to the analytics event contract.
4. `tests/planner/pl017-reroll-criteria.test.mjs`; `node --test tests/planner/` and the full gate pass; no existing test changed.

**Test commands:**
- `node --test tests/planner/pl017-reroll-criteria.test.mjs`

**Sources:** OWNER_DECISIONS 2026-12-02 (mockup approval A1 + B1).

### PL-018 — Recipe panel shows the same photo as the recipe page

**Meta:** area=4 · priority=P2 · risk=low · deps=PL-016 · gate=full · autonomy=auto
**Scope:** `scripts/build-recipe-image-index.mjs`, `public/js/recipe-image-index.js`, `package.json`, `public/js/app.js`, `public/js/recipe-panel.js`, `tests/planner/**`

**Goal.** Owner, 2026-12-02 (screenshots): in "Detalii" some recipes show their photo and others the 🍽️ placeholder. Cause: the panel read only `recipe-images.js` (the auto map), while the static recipe pages first use a local `/images/<slug>.webp|jpg|png` — 507 of 701 recipes have only a local photo.

**Acceptance criteria:**
1. `scripts/build-recipe-image-index.mjs` writes `public/js/recipe-image-index.js` (id → photo) with exactly the recipe pages' precedence (local file webp/jpg/png, then recipe-images.js, then budget-images.js); it runs in `npm run build:packs`; the generated file is committed and in sync.
2. The panel lazy-loads that index (budget recipes included) and accepts same-origin `/images/…` URLs besides https; the placeholder remains only for a recipe without any photo (0 today).
3. Browser: the owner's examples (e.g. Bibim Naengmyeon) and a sample across ro / ar show a loaded photo; no new network endpoint; the index is loaded only when the panel opens.
4. `tests/planner/pl018-panel-photos.test.mjs` (index == recipe-page precedence for every recipe, every main recipe has a photo, panel accepts `/images/`); `node --test tests/planner/` and the full gate pass; no existing test changed.

**Test commands:**
- `node --test tests/planner/pl018-panel-photos.test.mjs`

**Sources:** owner chat 2026-12-02 (Detalii photo screenshots).

### SEO-001 — Recipe structured data: step name/url and ingredient length (Search Console warnings)

**Meta:** area=11 · priority=P2 · risk=medium · deps=none · gate=full · autonomy=auto
**Scope:** `scripts/lib/recipe-jsonld.mjs`, `scripts/generate-content.mjs`, `scripts/sitemap-lastmod.json`, `public/**/*.html`, `public/sitemap.xml`, `tests/content/**`

**Goal.** Owner, 2026-12-02 ("Yes, fix them", after the Search Console "Recipes → Improve item appearance" screenshot): fix the warnings that can be fixed honestly — "Missing name / url (in recipeInstructions)" (310) and "Invalid string length in recipeIngredient" (21). Not fixed on purpose: per-step image/video and video (no such content), aggregateRating (only real ratings, RT-001/002). These are enhancement warnings on valid items; they are not the cause of the traffic drop (SEO_INCIDENT_2026-11-27).

**Acceptance criteria:**
1. `scripts/lib/recipe-jsonld.mjs` (pure): `howToSteps(steps, pageUrl)` gives every HowToStep a short `name` (first phrase, ≤ 70 chars + "…") and `url` = page URL + `#step-N`; `splitLongIngredients(list)` splits only lines longer than 200 chars at top-level " + " / commas (never inside parentheses, never "1,5 kg") and drops a "Pentru …:" header.
2. Recipe pages: each step `<li>` carries `id="step-N"`; the JSON-LD uses both helpers; visible ingredient lists and `recipes.js` unchanged (index alignment across locales kept); no per-step image/video, no aggregateRating added.
3. All generated recipe pages regenerated (`npm run content`): no JSON-LD ingredient over 250 chars (the 21 flagged pages are exactly those with a line over 260); page/sitemap counts unchanged.
4. `tests/content/seo001-recipe-jsonld.test.mjs`; full gate passes; no existing test changed.

**Test commands:**
- `node --test tests/content/seo001-recipe-jsonld.test.mjs`

**Sources:** owner chat 2026-12-02 (Search Console screenshot); docs/ai/SEO_INCIDENT_2026-11-27.md.

### PAY-001 — Configurable Stripe price: no live price id in the client (OP-14)

**Meta:** area=X · priority=P1 · risk=high · deps=none · gate=full · autonomy=auto
**Scope:** `api/checkout-config.js`, `api/create-checkout-session.js`, `public/js/checkout.js`, `public/js/checkout.min.js`, `.github/workflows/build-check.yml`, `tests/security/**`

**Goal.** Owner, 2026-12-07 ("reia și continuă cu ce aveai de făcut", plan OP-14 in docs/ai/PLAN_IZOLARE_SI_LANSARE_2026-12-02.md): the Pay button must use the price of the environment it runs in. Today `public/js/checkout.js` hard-codes the live price `price_1RvvfC…`, so on the isolated Preview (Stripe test key + `STRIPE_ALLOWED_PRICE_IDS` = test price) checkout is rejected with "Unknown priceId" and acceptance test A3 cannot run. Production behaviour must stay identical (same live price, same allowlist default).

**Acceptance criteria:**
1. New `api/checkout-config.js`: `GET` → `200 { priceId }` = the first entry of `allowedPriceIds(env)` (re-used from `api/create-checkout-session.js`, not re-implemented), `Cache-Control: no-store`; any other method → `405` with `Allow: GET`. No secret is ever returned (only a price id, which is public).
2. `public/js/checkout.js` contains no `price_…` literal: on click it fetches `/api/checkout-config`, uses the returned `priceId` for both `checkout_started` and the session request; if the config call fails or returns no priceId, it shows the existing error alert and releases the button (no checkout with a guessed price). The in-flight guard, the `if (!redirecting)` release and `return true; } // redirecting` stay as they are (scripts/smoke-analytics.mjs checks).
3. `api/create-checkout-session.js` unchanged in behaviour: POST-only, `priceId` still required and checked against the allowlist, `DEFAULT_PRICE_IDS` (server side) still the live price when `STRIPE_ALLOWED_PRICE_IDS` is unset → production unchanged.
4. `api/checkout-config.js` added to the `node --check` list in `.github/workflows/build-check.yml` (CLAUDE.md invariant 6; tests/ci/api-syntax-list.test.mjs).
5. `public/js/checkout.min.js` rebuilt with `npm run build:js`.
6. `tests/security/checkout-config.test.mjs`: GET returns the default live price with no env, the first allowlisted price with `STRIPE_ALLOWED_PRICE_IDS`, 405 for POST; a source check that `public/js/checkout.js` and `checkout.min.js` contain no `price_` literal. Full gate passes; no existing test changed.

**Test commands:**
- `node --test tests/security/checkout-config.test.mjs tests/security/checkout-session.test.mjs tests/ci/api-syntax-list.test.mjs`
- `node scripts/smoke-analytics.mjs`

**Sources:** owner chat 2026-12-07; docs/ai/PLAN_IZOLARE_SI_LANSARE_2026-12-02.md (OP-04 gap, OP-14, A3).

### PAY-002 — Checkout error message in all 14 languages

**Meta:** area=X · priority=P1 · risk=high · deps=PAY-001 · gate=full · autonomy=auto
**Scope:** `public/js/checkout.js`, `public/js/checkout.min.js`, `tests/security/**`

**Goal.** Owner, 2026-12-07 ("tot ce facem trebuie să fie disponibil în toate limbile"): the Pay button's failure messages are Romanian-only ("Nu am putut crea sesiunea de checkout.", reused by PAY-001 when /api/checkout-config fails) or show the server's English developer text (`data.error`, e.g. "Unknown priceId"). Every buyer must see the message in their page language.

**Acceptance criteria:**
1. `public/js/checkout.js` has one message map `CHECKOUT_ERROR` with exactly the 14 site language codes (ro, en, es, fr, de, pt, ru, ar, zh, ja, hi, tr, it, ko), each a short, natural "we couldn't start the payment, please try again" sentence; the language comes from the existing `mpUiLang()`.
2. Both failure paths (no price from /api/checkout-config; session request without a URL) show `CHECKOUT_ERROR[mpUiLang()]`; the server's `data.error` text is no longer shown to buyers (it stays in the network response for debugging). No Romanian-only or English-only user-facing literal remains in checkout.js.
3. Guards unchanged (`_checkoutInFlight`, `if (!redirecting)`, `return true; } // redirecting`); no price id literal (PAY-001 test still passes).
4. `public/js/checkout.min.js` rebuilt with `npm run build:js`.
5. New `tests/security/checkout-messages.test.mjs`: the map has exactly the 14 codes, every value non-empty, no value identical to the Romanian one except `ro`, and both alert calls use the map; `scripts/smoke-analytics.mjs` passes. Full gate passes; no existing test changed.

**Test commands:**
- `node --test tests/security/checkout-messages.test.mjs tests/security/checkout-config.test.mjs`
- `node scripts/smoke-analytics.mjs`

**Sources:** owner chat 2026-12-07; PAY-001 evidence.

### REC-001 — Recover Pro on another device: email → 6-digit code → session (OP-15, 14 languages)

**Meta:** area=X · priority=P1 · risk=high · deps=AC-003 · gate=full · autonomy=auto
**Scope:** `public/js/pro-recovery.js`, `public/js/app.js`, `public/js/i18n.js`, `public/css/style.css`, `public/css/style.min.css`, `scripts/generate-content.mjs`, `public/index.html`, `public/*/index.html`, `public/sitemap.xml`, `scripts/sitemap-lastmod.json`, `tests/planner/**`, `tests/security/**`

**Goal.** Owner, 2026-12-07: approved the mockup `docs/mockups/v2-pro-recovery-2026-12-07.html` (session worktree claude/unruffled-babbage-3e8a3d) with its 5 decisions as proposed ("Mockup + push A3"), and requires that Pro recovery "and all the rest" exist in **all 14 languages**. The backend `/api/verify-access` (AC-003: steps `request` → `confirm`, `refresh`) is done, but no screen uses it (release report M4).

**Approved decisions (from the mockup):**
1. Entry point: a link "Ai deja Pro? Recuperează-l" (14 languages) under the Pay & Download button; the code flow **replaces** the current `#access-card` "Verifică Email" box (email-only unlock via `/api/check-access` is no longer offered to users as a way to unlock Pro on a new device).
2. After "Send code": the same neutral text for every address ("If this address has Pro, we sent you a code"), matching the backend's `{sent:true}` for unknown emails.
3. Code: 6 digits, auto-submit on the 6th digit; "resend" enabled after 60 s; client-side hint of at most 3 codes per hour; `429 rate_limited` shows the wait from `retryAfterSec`.
4. After success: store the returned session; refresh it with `step: 'refresh'` on later visits; a link "Sign out on this device" clears it locally (no server sign-out exists).
5. Expired Pro (`found:true, active:false`): show the end date and a Renew button (opens the normal checkout), not an error.

**Acceptance criteria:**
1. New module `public/js/pro-recovery.js` (ES module, imported by `app.js`) implements decisions 1–5 against the real `/api/verify-access` contract (request/confirm/refresh bodies and every response listed in the mockup's mapping table: 200 sent, 400 invalid_email / invalid_code, 429 rate_limited, 503 verification_unavailable, 401 invalid_session, 500 / network). Wrong and expired code share one message (the backend cannot tell them apart).
2. **Every user-facing string of the feature (link, titles, labels, buttons, hints, all error and success texts, sign-out, renew) exists in all 14 languages** (ro, en, es, fr, de, pt, ru, ar, zh, ja, hi, tr, it, ko) in `i18n.js` (or one map in the module), chosen by the page language; Arabic renders RTL. A test checks that every key has exactly the 14 codes, none empty, none a copy of the English text outside `en`.
3. `#access-card` in the generated homepages (via `scripts/generate-content.mjs`) and in `app.js` hosts the new flow; all affected pages regenerated (`npm run content`), page/sitemap counts unchanged; CSS follows the mockup and the 375 px mobile layout; `style.min.css` rebuilt if CSS changes.
4. Premium gating stays server-verified: Pro is shown only from a `verify-access` answer with `active:true` (or an existing valid session refresh); no client-only unlock is added; the session token is never logged or sent anywhere but `/api/verify-access`; no email or code in analytics events.
5. Offline tests in `tests/planner/` (DOM via the existing test helpers, `fetch` stubbed): request → confirm success; neutral text for unknown email; invalid code; 429 with retry text; 503; expired Pro → renew; refresh on reload; sign-out clears storage; 6-digit auto-submit; 60 s resend lock. Full gate passes; no existing test weakened.

**Test commands:**
- `node --test tests/planner/pro-recovery.test.mjs`

**Sources:** owner chat 2026-12-07; mockup docs/mockups/v2-pro-recovery-2026-12-07.html; api/verify-access.js; docs/ai/RELEASE_ACCEPTANCE_2026-12-02.md (M4); docs/ai/PREGATIRE_OP-11_OP-13_OP-14_2026-12-07.md (OP-13 email in 14 languages is a separate step).

### EML-001 — Verification-code email in all 14 languages (OP-13 code part)

**Meta:** area=X · priority=P1 · risk=high · deps=REC-001 · gate=full · autonomy=auto
**Scope:** `api/verify-access.js`, `api/delete-my-data.js`, `public/js/pro-recovery.js`, `tests/security/**`, `tests/planner/**`, `docs/autonomous/reports/staged/OP-13/**`

**Goal.** Owner, 2026-12-07/08 ("everything must be available in all languages"; "Yes, OP-13"; test SMTP = Mailtrap): the 6-digit code email that Supabase Auth sends for Pro recovery (REC-001) and data deletion must arrive in the user's page language. Supabase has one template per project, so the language travels as Auth user metadata and the template picks the text with Go template conditionals.

**Acceptance criteria:**
1. `api/verify-access.js` (step `request`) and `api/delete-my-data.js` (code request) accept an optional language from the JSON body field `lang` or, if absent, the request header `X-MP-Lang`, validated against exactly the 14 codes (ro, en, es, fr, de, pt, ru, ar, zh, ja, hi, tr, it, ko; anything else → `en`), and pass it as `options: { shouldCreateUser: true, data: { lang } }` to `signInWithOtp`. Nothing else in their behaviour, responses or rate limits changes; existing security tests unchanged and passing.
2. `public/js/pro-recovery.js` sends the page language as the request header `X-MP-Lang` on the `request` step only; the JSON bodies of request/confirm/refresh stay exactly as they are (REC-001 tests pin them; no existing test is changed).
3. `docs/autonomous/reports/staged/OP-13/` contains ready-to-paste Supabase Auth templates for **Magic Link** and **Confirm signup**: subject and HTML body, no links, no images, the code `{{ .Token }}` large and identical for everyone, and a short text block (your code / expires soon / single use / ignore if you did not ask) in **all 14 languages** selected with `{{ if eq .Data.lang "xx" }} … {{ else if … }} … {{ else }}` English `{{ end }}`; Arabic block `dir="rtl"`. Plus a README: where to paste them, OTP length 6, expiry, Mailtrap SMTP fields (no credentials), and the known limit: Supabase keeps the metadata from the user's FIRST code request, so a later request in another language still uses the first language (fallback English when unknown).
4. Tests: verify-access/delete-my-data pass the validated lang to the (stubbed) Auth client, unknown/missing lang → `en`; pro-recovery sends lang; a template test parses the staged HTML and checks every one of the 14 codes has a non-empty block, the else-branch is English, `{{ .Token }}` appears, and there is no `href`/`<img`. Full gate passes; no existing test weakened.

**Test commands:**
- `node --test tests/security/eml001-code-email-lang.test.mjs`

**Sources:** owner chat 2026-12-07/08; docs/ai/PREGATIRE_OP-11_OP-13_OP-14_2026-12-07.md (OP-13 section, session worktree).

### UI-002 — Homepage header stays sticky under the winter theme

**Meta:** area=X · priority=P1 · risk=low · deps=none · gate=full · autonomy=auto
**Scope:** `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`

**Goal.** Owner, 2026-12-08: on the homepage the menu scrolls away, while on every other page it stays stuck at the top. Cause: the Dec–Jan winter theme (`theme-winter`, set by `app.js` only on the homepage/planner) puts `.app-header` in the `position: relative; z-index: 2` rule, which overrides `.app-header { position: sticky; top: 0; z-index: 200 }`. Same one-rule fix as the production hotfix on `main` (b771f2a513).

**Acceptance criteria:**
1. `body.theme-winter .app-header` is no longer in the `position: relative` rule; a separate rule sets `position: sticky; top: 0; z-index: 200` (above the snow layers at z-index 0/1). `.app-main` and `.hero` keep `position: relative; z-index: 2`.
2. Snow layers, print and pdf-exporting rules unchanged.
3. `public/css/style.min.css` rebuilt with `npm run build:css`.
4. New `tests/planner/winter-sticky-header.test.mjs` checks both points in `style.css` and `style.min.css`. Full gate passes; no existing test changed.

**Test commands:**
- `node --test tests/planner/winter-sticky-header.test.mjs`

**Sources:** owner chat 2026-12-08; production hotfix b771f2a513.

### UI-003 — Visible snowflakes for the winter theme

**Meta:** area=X · priority=P2 · risk=low · deps=UI-002 · gate=full · autonomy=auto
**Scope:** `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`

**Goal.** Owner, 2026-12-08: the winter theme shows no snowflakes. Cause: `public/css/premium-polish.css` (Aug 2026) reuses `body::after` for the mouse-follow glow (`opacity: 0`, 320px, `z-index: -1`), so the theme's snow layer on `body.theme-winter::after` is never visible; its 1px white dots under the content would also be invisible on the cream background. Owner approved the in-tab prototype for the preview first.

**Acceptance criteria:**
1. The old snow rule on `body.theme-winter:not(.pdf-exporting)::after` and its `snowFall` keyframes are removed, so `body::after` belongs to the premium-polish glow again.
2. A new snow layer on `html:has(body.theme-winter:not(.pdf-exporting))::after`: `position: fixed`, `pointer-events: none`, `z-index: 150` (above the content, below the sticky header at 200), white + light-blue flakes 1–3px, slow fall animated with `background-position` (no layout or transform of the page).
3. `prefers-reduced-motion: reduce` stops the animation; print and `pdf-exporting` never show the snow.
4. `public/css/style.min.css` rebuilt with `npm run build:css`.
5. New `tests/planner/winter-snow.test.mjs` checks 1–3 in `style.css` and `style.min.css`; UI-002's test still passes. Full gate passes; no existing test changed.

**Test commands:**
- `node --test tests/planner/winter-snow.test.mjs tests/planner/winter-sticky-header.test.mjs`

**Sources:** owner chat 2026-12-08 (prototype screenshot on meal-planner.ro/ro/).

### UI-004 — Subtle holiday lights 1 Dec – 6 Jan (snow stays until 31 Jan)

**Meta:** area=X · priority=P2 · risk=low · deps=UI-003 · gate=full · autonomy=auto
**Scope:** `public/js/season-theme.js`, `public/js/app.js`, `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`

**Goal.** Owner, 2026-12-08: add only subtle lights in the background for the holidays (no Santa hat, no greeting text); everything Christmas-related must disappear on 7 January; the snow stays until 31 January. Owner saw the in-tab prototype (blurred red/gold/green lights, slow pulse).

**Acceptance criteria:**
1. New pure module `public/js/season-theme.js` exports `seasonFlags(date)` → `{ winter, holiday }`, using the visitor's local date: `winter` = December or January (unchanged behaviour); `holiday` = 1 December to 6 January inclusive (false from 7 January).
2. `app.js` uses it: toggles `theme-winter` as before and a new `theme-holiday` class on `<body>`; the old inline month check is gone.
3. CSS: `html:has(body.theme-holiday:not(.pdf-exporting))::before` draws ~10 blurred light spots (red, gold, green), fixed, `pointer-events: none`, `z-index: 140` (below the snow at 150 and the header at 200), slow opacity pulse; `prefers-reduced-motion: reduce` (same selector, later) stops the pulse; print hides it; PDF export excluded by the selector. No text, no Santa hat.
4. `public/css/style.min.css` rebuilt with `npm run build:css`.
5. New `tests/planner/season-theme.test.mjs`: boundary dates (30 Nov, 1 Dec, 24 Dec, 31 Dec, 1 Jan, 6 Jan 23:59, 7 Jan 00:00, 31 Jan, 1 Feb), app.js wiring, and the CSS rules in both files. UI-002/UI-003 tests still pass. Full gate passes; no existing test changed.

**Test commands:**
- `node --test tests/planner/season-theme.test.mjs tests/planner/winter-snow.test.mjs tests/planner/winter-sticky-header.test.mjs`

**Sources:** owner chat 2026-12-08.

## Post-audit remediation (owner 2026-12-09: "reluăm planul de remediere V2" — FACTORY V2)

Source: `docs/ai/AUDIT_FINAL_V2_2026-12-08.md` §7 (corrected backlog) in the main repo worktree. XMAS-001 itself shipped to production on `main` (`5beeead2d4`, 2026-12-09) outside the factory; XMAS-002 brings it into V2 so the V2 release cannot regress it.

### XMAS-002 — Port the production holiday package (XMAS-001) into V2

**Meta:** area=X · priority=P1 · risk=low · deps=UI-004 · gate=full · autonomy=auto
**Scope:** `public/js/holiday-season.js`, `public/js/holiday-strings.js`, `public/js/holiday-menus.generated.js`, `public/js/holiday-menu.js`, `public/js/holiday-plans.js`, `public/js/season-theme-site.js`, `public/js/season-theme.js`, `public/js/app.js`, `public/js/analytics.js`, `public/js/analytics.min.js`, `public/css/style.css`, `public/css/style.min.css`, `scripts/build-holiday-menus.mjs`, `scripts/generate-content.mjs`, `public/sitemap.xml`, `scripts/sitemap-lastmod.json`, `public/ar/khitat-usbuiya/index.html`, `public/de/wochenplan/index.html`, `public/en/weekly-meal-plan/index.html`, `public/es/plan-semanal/index.html`, `public/fr/plan-semaine/index.html`, `public/hi/weekly-plan/index.html`, `public/it/piano-settimanale/index.html`, `public/ja/weekly-menu/index.html`, `public/ko/jugan-menu/index.html`, `public/pt/plano-semanal/index.html`, `public/ro/meniu-saptamanal/index.html`, `public/ru/nedelnoe-menyu/index.html`, `public/tr/haftalik-menu/index.html`, `public/zh/zhoujicaidan/index.html`, `tests/holiday/**`, `tests/planner/**`

**Goal.** Production (`main` @ `5beeead2d4`) now has the owner-approved holiday package XMAS-001: Christmas menu 1–26 Dec and New Year's Eve menu 27 Dec–6 Jan (Europe/Bucharest), 8 + 5 real catalog recipes with their own photos, drinks with alcohol-free alternatives in 14 languages, menu under the homepage hero and in place of the Family Weekend card on the 14 plan-index pages, snow (1 Dec–31 Jan) and lights (1 Dec–6 Jan) on every page via `analytics.min.js`. The factory still has the older UI-003/UI-004 versions (visitor-local dates, homepage only, no menu). Bring V2 to exactly the production behaviour. The owner's XMAS-001 decision (Bucharest time zone, site-wide atmosphere) supersedes UI-004's local-date `seasonFlags`.

**Acceptance criteria:**
1. The 7 XMAS-001 files (`holiday-season.js`, `holiday-strings.js`, `holiday-menus.generated.js`, `holiday-menu.js`, `holiday-plans.js`, `season-theme-site.js`, `scripts/build-holiday-menus.mjs`) and `tests/holiday/holiday.test.mjs` are byte-identical to `main` @ `5beeead2d4` (LF), except where the factory's generated pages force a documented difference (none expected).
2. `app.js` (V2 version) applies the theme with `seasonFor(seasonNow())` from `holiday-season.js` and mounts the holiday menu exactly as in `main` (dynamic import only in season, `let holidayMenuModule` declared before use, re-mount after a language switch). `season-theme.js` is removed, or kept only as a re-export of `holiday-season.js`; `tests/planner/season-theme.test.mjs` is updated accordingly (owner decision XMAS-001 supersedes UI-004 AC1–AC2; the boundary dates are now Europe/Bucharest).
3. `analytics.js` imports `./season-theme-site.js` as in `main`; `analytics.min.js` rebuilt with `npm run build:js`; `smoke-analytics` still passes.
4. CSS: the snow, lights, holiday-menu (even card grid) and print/reduced-motion rules match `main`; no duplicate or conflicting UI-003/UI-004 rules remain; `style.min.css` rebuilt with `npm run build:css`.
5. `generate-content.mjs` adds the `holiday-plans.js` script tag to the 14 plan-index pages only; after `npm run build` the only generated-page changes are those 14 pages plus their `sitemap.xml`/`sitemap-lastmod.json` entries.
6. Browser check on the local build (desktop 1280 and mobile 375, `?season-date=` 2026-12-15, 2026-12-31, 2027-01-07, 2027-02-01): homepage menu right under the hero with 8 (Christmas) / 5 (New Year) photos, plan-index card swap, snow + lights on a recipe page, Arabic RTL, no horizontal overflow, 0 JS errors; the V2 planner states (PL-011) and the recipe panel (PL-016) still work in season.
7. `tests/holiday` (27), UI-002/UI-003 tests and the full gate pass.

**Test commands:**
- `node --test tests/holiday/ tests/planner/winter-sticky-header.test.mjs tests/planner/winter-snow.test.mjs tests/planner/season-theme.test.mjs`

**Sources:** owner chat 2026-12-08/09; `docs/ai/XMAS_HOTFIX_PACKAGE_2026-12-08.md`; `main` @ `5beeead2d4`.

### QA-007 — Repair the Cypress E2E suite (26 FAIL after PL-011 / REC-001)

**Meta:** area=X · priority=P1 · risk=low · deps=none · gate=full · autonomy=auto
**Scope:** `cypress/**`, `scripts/dev/run-cypress.mjs`, `cypress.config.mjs`

**Goal.** Audit 2026-12-08: local Cypress (mocked APIs) = 51 PASS / 26 FAIL / 8 SKIPPED of 85; the last documented run was 85/85. Cause 1 (22 FAIL + 8 SKIP): `#auto-menu-btn` is `display:none` on load under the PL-011 state-driven planner. Cause 2 (3 FAIL): `#emailInput` no longer exists (REC-001 replaced the old box). Decide per failure whether the test is stale or the product regressed, fix stale tests, and stop for regressions.

**Acceptance criteria:**
1. The evidence file has a table of all 26 failing + 8 skipped tests: spec, test name, cause, verdict **stale test** or **product regression**, with the PL-011/REC-001 spec line that justifies "stale".
2. Every stale test is updated to the current UI flow (the PL-011 state the user actually sees, the REC-001 recovery entry) without weakening what it asserts: same user outcome checked, no `{ force: true }` clicks on hidden elements, no deleted assertions, no new `.skip`.
3. Any product regression found is NOT fixed here: it is listed in the evidence with reproduction steps and the task stops (BLOCKED) so the owner can open a fix task.
4. `npm run cy:local` passes 85/85 (or the new total if a spec legitimately splits) with 0 skipped, three consecutive runs, with `retries` set to 0 for those runs; logs saved under `cypress/results/local/`.
5. Full gate passes; no unit test changed.

**Test commands:**
- `npm run cy:local`

**Sources:** `docs/ai/AUDIT_FINAL_V2_2026-12-08.md` §3; `cypress/results/local/summary.json` (2026-12-08 17:14).

### QA-008 — Cypress becomes part of the factory's full gate

**Meta:** area=X · priority=P1 · risk=medium · deps=QA-007 · gate=full · autonomy=auto
**Scope:** `scripts/factory/**`, `tests/factory/**`

**Goal.** The factory reported 87/87 DONE while 26 E2E tests failed, because the gate never runs Cypress. Close the process gap.

**Acceptance criteria:**
1. `gate=full` runs `npm run cy:local` after the build; any Cypress failure or skipped test makes the gate FAIL (not WARN), with the failing spec names in the gate log.
2. `gate=quick` is unchanged (fast loop stays fast); the gate log states that Cypress was not run for quick gates.
3. If Cypress cannot start (missing binary, no display), the full gate FAILS with a clear reason; it never silently passes.
4. `tests/factory/` gains tests for 1–3 (with a stubbed Cypress runner); all existing factory tests pass unchanged.
5. A real full gate on the current tree runs Cypress and passes (after QA-007).

**Test commands:**
- `node --test tests/factory/`

**Sources:** `docs/ai/AUDIT_FINAL_V2_2026-12-08.md` §3 and §7.

### I18N-003 — Cross-cutting audit of the 14-language rule (screens, alerts, emails)

**Meta:** area=X · priority=P1 · risk=low · deps=none · gate=full · autonomy=auto
**Scope:** `tests/i18n/**`, `scripts/audit/**`, `public/js/i18n.js`, `public/js/holiday-strings.js`, `docs/ai/I18N_AUDIT_*.md`

**Goal.** Owner rule (2026-12-07): every UI string, alert, error and email ships in all 14 languages (`ro, en, es, fr, de, pt, ru, ar, zh, ja, hi, tr, it, ko`). Only PAY-002, REC-001 and EML-001 checked it so far. Build a global guard and fix the gaps that live in the translation tables.

**Acceptance criteria:**
1. New `tests/i18n/fourteen-languages.test.mjs`: every key of every translation table used by the client (`i18n.js` UI strings, alerts/toasts, checkout errors, recovery/GDPR screens, holiday strings, PDF messages) and every server message/email (verification-code email subject and body, API error messages shown to users) has a non-empty value in all 14 languages, and non-English values are not identical to English (documented allow-list for brand names and numbers only).
2. A scan of `public/js/**/*.js` and `api/**/*.js` lists user-visible literals that bypass the tables (`alert(`, `confirm(`, `textContent =`/`innerText =` with a hard-coded natural-language string, thrown errors returned to the client); each one is either moved to a table in this task (if it lives in `i18n.js`) or listed in `docs/ai/I18N_AUDIT_2026-12.md` with file:line as a follow-up.
3. Every gap fixed in `i18n.js` / `holiday-strings.js` has real translations (no English placeholders, no machine-garbled text); Arabic strings render RTL in the browser check.
4. Browser spot check in 3 scripts (ar, ja, hi): homepage, planner states, recovery screen, checkout error, holiday menu — no English leftovers in what the user sees.
5. Full gate passes.

**Test commands:**
- `node --test tests/i18n/`

**Sources:** owner rule 2026-12-07 (memory "All 14 languages"); audit §1 N5.

### DOC-003 — Evidence bookkeeping for UI-002, UI-003, UI-004

**Meta:** area=X · priority=P3 · risk=low · deps=none · gate=quick · autonomy=auto
**Scope:** `docs/autonomous/**`

**Goal.** Audit: the evidence files of UI-002/UI-003/UI-004 still show acceptance criteria as ⏳ although gate and review passed. Fill them from the existing gate logs and review reports.

**Acceptance criteria:**
1. Each AC line in `evidence/UI-002.md`, `UI-003.md`, `UI-004.md` points to its proof (gate log path, review report, test name) and is ✅, or is ❌ with the reason; no ⏳ remains.
2. Each file notes that XMAS-001/XMAS-002 later superseded parts of the behaviour (link), without rewriting the history.
3. `factory validate` stays green.

**Test commands:**
- `node scripts/factory/factory.mjs validate`

**Sources:** audit §7.

### QA-009 — Stabilise the flaky planner E2E test (02-planner "random menu fills every slot", en/ro)

**Meta:** area=X · priority=P2 · risk=low · deps=QA-008 · gate=full · autonomy=auto
**Scope:** `cypress/**`, `docs/autonomous/reports/**`

**Goal.** Owner, 2026-12-09 ("Da, adaugă-l"): the QA-008 review's full gate showed `02-planner.cy.js › Planner (en|ro) › random menu fills every slot with a known recipe, no desserts` passing only on the 2nd attempt (the new "Cypress: no test needed a retry" WARN caught it); QA-007 saw one unexplained retry too. Find the cause and make the test deterministic without weakening it.

**Acceptance criteria:**
1. Root cause written in `docs/autonomous/reports/QA-009_FLAKE_<date>.md`: the failing assertion and error of the first attempt (from `cypress/results/local/summary*.json` with per-test attempts), and why it fails intermittently (e.g. waiting on slot values before the recipe pack/identity lands, a name lookup against a pack that has not loaded, or a timing race with the PL-011 state switch).
2. The test waits on the real readiness signal (an element/state the user sees, or the recipe pack request) instead of timing; same assertions (every slot filled, every name a known recipe, no desserts) — none deleted, no `.skip`, no `{ force: true }`, no longer timeouts as the only fix.
3. If the cause is a product bug (e.g. a slot briefly shows a non-recipe name), do NOT fix it here: document reproduction steps and stop (BLOCKED) for an owner fix task.
4. `node scripts/dev/run-cypress.mjs local --retries 0 --spec cypress/e2e/02-planner.cy.js` passes 10 consecutive runs, then the full suite with `--retries 0` passes 3 consecutive runs (85/85, attempts = 85 each); summaries saved under `cypress/results/local/`.
5. Full gate passes with "Cypress: no test needed a retry" PASS (not WARN).

**Test commands:**
- `node scripts/dev/run-cypress.mjs local --retries 0 --spec cypress/e2e/02-planner.cy.js`

**Sources:** owner chat 2026-12-09; evidence/QA-008.review-1.json (low defect 2); evidence/QA-007.md (implementation notes).

### ACC-004 — Homepage FAQ in 14 languages + end date for the legacy email-only unlock

**Meta:** area=2 · priority=P1 · risk=low · deps=REC-001 · gate=full · autonomy=human
**Scope:** `public/js/i18n.js`, `public/js/app.js`, `scripts/generate-content.mjs`, `public/*/index.html`, `public/index.html`, `tests/planner/**`

**Goal.** Owner decision 2026-12-08 ("Keep it for now") kept the legacy email-only unlock next to REC-001. The homepage FAQ still describes the old box. Needs the owner's review/removal date before it can run (autonomy=human until then).

**Acceptance criteria:**
1. The FAQ answer about restoring Premium describes the REC-001 flow (email → 6-digit code) and the legacy path, in all 14 languages.
2. The legacy path's review or removal date chosen by the owner is recorded in OWNER_DECISIONS.md and in code next to the legacy handler.
3. Homepages regenerated; only the FAQ text changes; full gate passes.

**Test commands:**
- `node --test tests/planner/`

**Sources:** audit §1 N4.

### UX-005 — Personal 👍/★ ratings: restore an input path or remove the dead code

**Meta:** area=8 · priority=P2 · risk=low · deps=UI-001 · gate=full · autonomy=human
**Scope:** `public/js/app.js`, `public/js/**`, `public/css/style.css`, `public/css/style.min.css`, `tests/planner/**`

**Goal.** UI-001 removed the rating controls from the planner card, so RD-002/AW-002 ("prefer what I like") can never receive input. The owner must choose: (A) an input path (e.g. in the PL-016 recipe panel), or (B) remove RD-002/AW-002 code. autonomy=human until chosen.

**Acceptance criteria:**
1. The owner's choice is recorded in OWNER_DECISIONS.md.
2. (A) the user can rate from the chosen place in 14 languages and the next generation prefers liked dishes (test), or (B) the dead code and its tests are removed with no behaviour change elsewhere.
3. Full gate passes.

**Test commands:**
- `node --test tests/planner/`

**Sources:** audit §5 item 4, §7.

### GDPR-004 — Public privacy/terms pages in 14 languages + public deletion form

**Meta:** area=X · priority=P1 · risk=high · deps=GDPR-003 · gate=full · autonomy=human
**Scope:** `public/**`, `scripts/generate-content.mjs`, `tests/**`

**Goal.** D10 step 2 (DECIZII_PRODUS_V2 §5): needs the lawyer's sign-off on the GDPR-003 drafts and the company data. Blocked on the owner.

**Acceptance criteria:**
1. Lawyer-approved texts published in 14 languages, linked from every page footer, with canonical/hreflang.
2. Public deletion form wired to the existing GDPR-002 flow.
3. Full gate passes.

**Test commands:**
- `npm test`

**Sources:** audit §1 N6.

### RT-003 — Activate public recipe ratings

**Meta:** area=9 · priority=P3 · risk=high · deps=RT-002 · gate=full · autonomy=human
**Scope:** `public/js/recipe-ratings.js`, `api/**`, `supabase/**`, `tests/ratings/**`

**Goal.** Optional after launch: the A/B/C decision, migration, salt and switch from `staged/RT-002/LAUNCH.md`. Owner only.

**Acceptance criteria:**
1. Owner decision recorded; steps of `staged/RT-002/LAUNCH.md` executed with approval; deletion included in the GDPR flow.

**Test commands:**
- `node --test tests/ratings/`

**Sources:** audit §1 N7.

### SEC-007 — Durable rate limit (Supabase table)

**Meta:** area=X · priority=P3 · risk=high · deps=none · gate=full · autonomy=human
**Scope:** `api/_lib/rateLimiter.js`, `supabase/**`, `tests/security/**`

**Goal.** Optional after launch: apply `rate_limit.sql` (variant B) and wire it, with approval for the migration.

**Acceptance criteria:**
1. Migration applied with owner approval; limiter survives function restarts (test); fallback to in-memory if the table is unreachable.

**Test commands:**
- `node --test tests/security/`

**Sources:** audit §1 N8.

### PDF-006 — Arabic PDF through a browser engine + missing glyphs

**Meta:** area=X · priority=P3 · risk=medium · deps=PDF-005 · gate=full · autonomy=human
**Scope:** `api/generate-pdf.js`, `api/_lib/**`, `tests/pdf/**`

**Goal.** Optional: lift `PDF_BLOCKED_LANGS=['ar']` with correct shaping and fix the Hindi copy/search and 37 lost glyphs. Needs an owner decision on the rendering engine.

**Acceptance criteria:**
1. Owner engine decision recorded; Arabic PDF shaped and selectable; Hindi copy/search works for the 14 test words; the PDF ratchet is updated only where the defect is fixed.

**Test commands:**
- `node --test tests/pdf/`

**Sources:** audit §5 items 1 and 9.
