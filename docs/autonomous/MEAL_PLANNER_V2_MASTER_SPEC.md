# Meal-Planner V2 — Master Spec

_Created 2026-10-14 by the autonomous-factory setup session. Status: **draft for owner review**._
_Companion files: [IMPLEMENTATION_BACKLOG.md](IMPLEMENTATION_BACKLOG.md) (tasks) · [AGENT_WORKFLOW.md](AGENT_WORKFLOW.md) (how agents execute) · [AUTONOMOUS_STATE.json](AUTONOMOUS_STATE.json) (runtime state) · [AUTONOMOUS_PROGRESS.md](AUTONOMOUS_PROGRESS.md) (run log)._

This document does **not** replace the existing specs. It reconciles them into one V2 frame, records what exists today (with evidence), and lists every decision that is still open as a **SPEC BLOCKER**. Rule: no requirement appears here unless it is (a) written in an existing project document, (b) stated by the owner in the V2 factory brief of 2026-10-14, or (c) an objective property of the current code. Everything else is a blocker, not a guess.

---

## 1. Sources and precedence

| # | Source | Status | Used for |
|---|---|---|---|
| 1 | `CLAUDE.md` | committed, current (701 recipes, ~10767 pages) | build/CI invariants, architecture |
| 2 | `docs/ai/PREMIUM_PRODUCT_SPEC_V1.md` (PPS) | committed | product constitution: principles §1b, stages §9, heavy-lane quality checklist §10 |
| 3 | `docs/MASTER_ROADMAP.md` v1.0 (2026-08-24) | **uncommitted draft** in the main checkout only, "NU e încă aprobat definitiv" | phases, NOW/NEXT/LATER, B2C + Pro strategy, nutrition-display flag |
| 4 | `docs/ai/FUNNEL_ANALYTICS_PLAN.md`, `PLANNER_BRAIN_SPEC.md`, `PLANNER_RESPONSIVE_SPEC.md`, `PDF_EXPERIENCE_PLAN.md` | committed | analytics contract, planner rules, mobile rules, PDF roadmap |
| 5 | Owner's V2 factory brief (2026-10-14) | this session | the 10 V2 areas + cross-cutting list + safety boundaries |
| — | `docs/ai/PRODUCT_SPEC.md`, `SAAS_PLAN.md`, `TASK_BOARD.md` | marked SUPERSEDED in the uncommitted roadmap draft | history only |

**Precedence when sources conflict:** safety boundaries of the brief (§7) > CLAUDE.md invariants > PPS governance flags > roadmap draft > older docs. A conflict that changes what gets built is not resolved by an agent — it becomes a SPEC BLOCKER (§6).

> **Reconciliation note (MASTER_ROADMAP).** The roadmap draft is the newest strategic document but exists only as an untracked file in `/weekly-meal-planner/docs/`; it is not on `main` or on the factory branch, and the factory never reads, edits or commits it. Its binding decisions are summarised below so factory runs can respect them. The full difference report is [reports/ROADMAP_RECONCILIATION.md](reports/ROADMAP_RECONCILIATION.md) (2026-10-14). Owner action: decide the open points there, then commit the roadmap (or declare it obsolete) — see SB-00.

### 1.1 Decisions inherited from existing documents (binding until the owner changes them)

- **Do not rebuild** live systems (roadmap §0b): recipes corpus, 14-language content, taxonomy, search indexes, Explorer, favorites, plan cart, planner, shopping-list engine, PDF engine, SEO generator, analytics pipeline, Stripe/Supabase. V2 **extends or enriches** them.
- **Enrichment over migration** (roadmap §4 Faza 2): nutrition/allergen/quantity data is layered *over* `recipes.js`; pilot on 10–20 recipes with a validator before industrialising.
- **No macros/kcal in the B2C UI** (PPS §1, §4; roadmap §2 flag): data may be built, B2C UI must not show it; display is reserved for a future Pro tier. *Contradiction:* recipe pages already render heuristic nutrition (see §3.1) → SB-01.
- **"Predictable, not intelligent"** (PPS §1b.9) and **no "for you" labels without a taste profile** (BRAIN §4).
- **No rating / stars / trending / popular labels until real data exists** (BRAIN §9, PPS §4).
- **Not a medical tool** (roadmap §2): professionals validate plans for pathologies; the app never claims to.
- **Heavy lane** (PPS §10): anything touching planner / shopping list / PDF / onboarding / pricing / premium needs Problem → Audit → Spec → Mockup → Feedback → branch → preview → test → merge, plus the Quality Checklist (responsive, 14 languages, a11y, PDF unaffected, performance, analytics, SEO, CI). The factory never merges, so its output always waits for that review.
- **Analytics** is cookieless, PII-free (`anon_id`, `email_hash` via HMAC) (FUNNEL §0, §8).
- **Pro / nutritionist features** are LATER and conditional on a commercial signal from 5–10 real professionals (roadmap §4 Faza 7; PPS §9 Stage 5).

---

## 2. V2 objective

Maximise verified progress on the 10 V2 areas while respecting §1.1, without changing production. Concretely V2 means:

1. Turn existing heuristic or regex-derived data (nutrition, diet tags, time/cost defaults) into **audited, validated, provenance-tagged data** — the foundation every later area needs.
2. Close **correctness gaps** in what is already live (failing validators, drifted tests, leaky meal-category filter, CI coverage holes).
3. Produce **decision-ready specs** for areas whose requirements do not exist yet, so the owner can unblock them quickly.
4. Only then build user-facing V2 features, each through the heavy lane.

North Star metrics stay as defined in the roadmap draft (`weekly_return`, commercial chain). The factory does not optimise metrics directly; it only ships verifiable work.

---

## 3. Area-by-area: current state → V2 scope → open decisions

Evidence is from the code at `origin/main` e973f5b (2026-10-12). "Scope" lists only what sources §1 support.

### 3.1 Food Data / Nutrition V2
**Today.** 701 recipes; `nutrition {cal, prot, carb, fat, fib}` per serving present on 365 (`public/js/recipes.js`). The other 336 get synthetic values from the regex heuristic `recipeNutrition()` (`scripts/generate-content.mjs` ~l.3693), which also feed schema.org JSON-LD (~l.4039). Flagged as a trust/legal risk in REPOSITORY_AUDIT Risk 12. Pages carry a localized "estimated values" disclaimer. Ingredients are free-text, index-aligned across 14 locales; only the 35 budget recipes have structured `{q,u,n}`. Taxonomy: 69 canonical ingredient concepts with 14-locale aliases (`scripts/taxonomy/ingredients.mjs`), 20 hand-mapped pilot recipes (`scripts/taxonomy/pilot.mjs`). `scripts/migrate/validate-full.mjs` currently **fails** (30 recipes with `cuisineId null`).
**V2 scope.** Roadmap Faza 2 pipeline: recipeId → canonical ingredient IDs → normalized qty/unit → nutrition → allergens → dietary classification → equipment/method; pilot 10–20 recipes + validator; data must serve both SEO/B2C filters and a future Pro generator.
**Open.** SB-01 (heuristic nutrition on pages/JSON-LD), SB-02 (nutrition data source and method).

### 3.2 Account V2 and independent planner language
**Today.** No authentication. Premium = "whoever types the email" checked against Supabase `tokens` (`api/check-access.js`, `api/_lib/requirePremium.js`); email cached as `mp:lastEmail`; `anon_id` in `mp:anon`. One global UI language resolved URL → `localStorage.lastLang` → browser → `ro` (`public/js/app.js` ~l.209); the planner cannot use a different language than the page; saved plans re-localize on load. Favorites/plan/cart live only in localStorage.
**V2 scope.** The brief names "Account V2" and "independent planner language". Older docs propose (not built) Supabase tables `user_favorites`, `saved_meal_plans` and an account page (SAAS_PLAN, superseded).
**Open.** SB-03 (account model), SB-04 (planner-language semantics).

### 3.3 Safety and hard constraints
**Today.** No allergen data anywhere. Vegetarian/vegan come from regex: the planner chip uses a negative ingredient regex (`app.js` ~l.1963); `recipes-meta.js` `fillDefaults()` auto-tags ~453 recipes by regex (~l.1513–1541). No exclusion lists, no hard-constraint enforcement in the generator.
**V2 scope.** The brief names "safety and hard constraints". Documented: diet filters vegetarian/vegan/gluten-free (PRODUCT_SPEC P1, superseded); allergen data is part of Faza 2; "not a medical tool".
**Principle adopted for V2 (derived from existing rules, not new):** a *missing* badge is better than a *wrong* one (CULINARY_METADATA_VALIDATION) — but for allergens absence of a tag must never be presented as "safe". Any constraint shown to users must be backed by verified data.
**Open.** SB-05 (allergen list, verification standard, liability wording).

### 3.4 Advanced planning
**Today (substantial).** Week/day/meal modes, fixed 2 slots/day (lunch, dinner); generator `smartPickWeek()` with diversity caps and a 75-min weekday ceiling (`app.js` ~l.1329–1428); multi-select filter chips (max 4, OR); per-slot reroll (±15 min, ±10 RON), one-step undo; picker with search/recommendations/favorites; plan cart; `?autoplan=` deep links. **Defect:** the non-main-meal guard compares exact English category strings while the data mixes "Side Dish"/"Side dish", "Main Course"/"Main course" (`app.js` ~l.637; `NON_MEAL_CATEGORIES` in `generate-content.mjs`), so desserts/sides can leak into lunch/dinner.
**V2 scope.** BRAIN §9 ordered backlog: history/"use last week's plan", recipe side panel, click-swap between slots (drag only on desktop, never on touch; gated on user tests), plan cart, favorites, kcal (gated), reroll by protein/cuisine, multi-step undo.
**Open.** SB-13 (heavy-lane mockup/feedback), SB-15 (user-test evidence for swap/drag), SB-16 (One Meal / One Day modes: unify or remove).

### 3.5 Household intelligence
**Today.** `servings` per recipe is display-only; no scaling; "2 people" hard-coded label (`i18n.js` ~l.82); shopping list sums authored quantities; no member profiles.
**V2 scope.** PPS §1b.10 frames the plan as a family negotiation tool; "family" is a Stage-3 candidate segment. No functional requirements exist.
**Open.** SB-06.

### 3.6 Pantry and validated substitutions
**Today.** Only a "pantry staples" shopping category without quantities (`shopping-list.js` ~l.138–154). No "what I have", no substitution data. Known list defects: zh/hi units fused into names (PRODUCT_RELEASE_AUDIT 2.7).
**V2 scope.** PPS §5: pantry features ("you already have these?", hiding staples) must "earn their right through interviews". Substitutions appear only as an AI-chat idea (SAAS_PLAN, superseded).
**Open.** SB-07.

### 3.7 Time, equipment, leftovers and costs
**Today.** `recipes-meta.js` covers all 701 recipes with `{time, costRon, tags, desc}`, ~453 of them filled from tipType-bucket defaults. Costs are manual per-portion RON estimates, EUR at fixed 4.97, always shown with "~" (BRAIN §6). No equipment field, no leftovers logic.
**V2 scope.** BRAIN §6 cost rules; roadmap LATER: equipment filters (Air Fryer, Thermomix) "require an extended data model".
**Open.** SB-08.

### 3.8 Adaptive Week and Taste Memory
**Today.** `mp:favorites` (`{en, display}`) only feeds a picker section; `mp:plan` stores the current week only; `public/js/recipe-ref.js` prototypes id-based references but is not wired in. No history, ratings or preference model.
**V2 scope.** BRAIN §9.2: favorites become the data source for recommendations; FUNNEL §7 thresholds (≥40 % of plans hand-edited ⇒ invest in preferences; ≥3 rerolls/plan ⇒ rebuild generator); PPS Stage 4 = personalisation.
**Open.** SB-09.

### 3.9 Reviews, Discover and Community
**Today.** Discover exists (homepage discovery blocks, 53 cuisine hubs, 11 rotating themed plans, Recipe Explorer). No ratings/reviews/UGC/sharing beyond og tags. HOMEPAGE_PREMIUM_AUDIT_V2 #5: the "Cuisine Discover" block was static and Romanian-only (to re-verify).
**V2 scope.** Ratings/reviews are banned until real data exists (BRAIN §9). Community features have no documented requirements.
**Open.** SB-10.

### 3.10 Professional features
**Today.** None. `api/coach.js` and `api/chat.js` exist (premium-gated, OpenAI) but no UI calls them.
**V2 scope.** Roadmap Faza 7: minimal flow (client → kcal/macros/restrictions → 7 days → manual edit → PDF) tested with 5–10 real professionals, conditional, outside the current 90-day window. PPS: forbidden before Stage 4–5.
**Open.** SB-11.

---

## 4. Cross-cutting requirements

| Topic | Requirement (source) | Current state | Factory rule |
|---|---|---|---|
| **GDPR** | No cookies/PII in analytics; `email_hash` only (FUNNEL §0, §8). "User data leaked in API response" is a red line (QA_CHECKLIST). | `api/delete-my-data.js` exists, email-gated, protects active/lifetime subs, documents its residual risk; not linked from UI; no privacy page. | No task may add PII collection, cookies or third-party trackers. Privacy text, consent and retention policy = SB-12. Never process real customer data. |
| **Security** | Server-side premium checks; `requirePremium` canonical; never `.single()` on `tokens`; service-role key only via `process.env` in `api/` (CLAUDE.md). | In-memory rate limiter (per instance); open items: `priceId` allowlist, webhook events, deployment protection (SECURITY_FIX_PHASE_1). | Gate enforces secret scan + `node --check`. Billing/subscription code changes need explicit approval (§7). |
| **Mobile** | Breakpoints 700/960 px, ≥44 px touch targets, nothing depends on hover, no drag on touch (RESP §1–5). | Implemented; manual iOS-Safari checks open. | UI tasks must state how mobile was verified; real-device checks are human-only. |
| **14 languages** | Every multilingual field and i18n key in `ro, en, es, fr, de, pt, ru, ar, zh, ja, hi, tr, it, ko` (CLAUDE.md #3, RESP §6); no mixed-language tips (PHASE_M §4). | Guard test planned (I18N-001). | Any user-visible string ships in all 14 or not at all. |
| **PDF** | "Bought, not exported"; free = 2 days, no shopping list (PPS §6); server-side `api/generate-pdf.js`. | Arabic export blocked (422) by an upstream bidi bug; Hindi hero defect open; the stress test cannot run locally without production env. | Owner P1 (2026-10-14): PDF-001 offline harness (poppler is installed) → PDF-002 Arabic/RTL, PDF-003 Hindi/Devanagari, PDF-004 14-language regression suite, PDF-005 glyph coverage. PDF-touching tasks run PDF-004 in the full gate once it exists. |
| **Testing** | CLAUDE.md invariants; CI `build-check.yml`. | `npm test` (new) runs node:test suites + 4 legacy suites; full gate adds build reproducibility, corpus counts, plan parity, analytics smoke. | No task is DONE without a passing gate on the committed HEAD and an independent review. |
| **Analytics** | Event contract FUNNEL §1–2; `weekly_return` KPI. | 13 client events live + `subscription_active` server-side. | New features declare their events against FUNNEL; analytics v2 needs producer approval (IMPL). |

---

## 5. Delivery model

- Work is organised as tasks in [IMPLEMENTATION_BACKLOG.md](IMPLEMENTATION_BACKLOG.md) with IDs `<AREA>-<NNN>`, priority P0–P3, risk, dependencies, scope globs, acceptance criteria and test commands.
- States: **READY → RUNNING → REVIEW → DONE**, or **BLOCKED** (SPEC BLOCKER, approval required, repair budget exhausted, repeated interruption).
- The autonomous worker only takes tasks with `autonomy=auto`, no open blocker, risk ≠ high and all dependencies DONE. Everything else waits for the owner.
- Output stays on the local factory branch. Integration into `main` is the owner's call (SB-14).

---

## 6. SPEC BLOCKERS (owner decisions needed)

Each blocker names the tasks it holds back. Resolving one = write the decision here (date + choice), remove `blocker=` from the task meta, run `factory unblock <ID> --note "…"`.

| ID | Decision needed | Why it cannot be guessed | Blocks |
|---|---|---|---|
| SB-00 | Commit `docs/MASTER_ROADMAP.md` (currently untracked in the main checkout) or declare it obsolete. | It is the newest strategy doc but marked "not finally approved" and invisible to any other checkout. | precedence of §1 |
| SB-01 | What to do with **heuristic nutrition** shown on 336 recipe pages and emitted in JSON-LD: keep (with disclaimer), hide until verified, or keep on page but drop from structured data. Also: does the PPS "no kcal/macros" ban cover recipe pages or only the planner? | SEO + legal/trust trade-off (REPOSITORY_AUDIT Risk 12) and a direct contradiction between docs. | FD-006 |
| SB-02 | **Nutrition source and method**: manual per recipe, computed from ingredient-level data (which database, which licence), or hybrid; precision/rounding; who verifies. | Determines data licensing, effort and accuracy claims. | FD-005 |
| SB-03 | **Account model**: keep email-only identity, add Supabase Auth (magic link?), what is stored server-side (favorites, plans, preferences, history), retention. | Security, GDPR basis and infrastructure choices. | AC-002, AC-003 |
| SB-04 | **Independent planner language** semantics: which surfaces (planner UI, recipe names in plan, shopping list, PDF) follow it, default, persistence. | No document defines it. | AC-002 |
| SB-05 | **Allergens / hard constraints**: allergen list (e.g. EU 14), verification standard per recipe (human review?), user-facing wording/disclaimer, liability position. | Wrong data is a safety risk; "not a medical tool" boundary. | SF-002, SF-004 |
| SB-06 | **Household model**: members, portion scaling rules, per-member constraints. | No requirements exist. | HH-002 |
| SB-07 | **Pantry & substitutions**: interview evidence PPS §5 requires; substitution validation source. | PPS explicitly gates it on interviews. | PS-002, PS-003 |
| SB-08 | **Equipment / leftovers / costs**: equipment vocabulary, leftover semantics, cost source outside Romania. | Roadmap says the data model must be extended first; nothing specifies how. | TC-002, TC-003 |
| SB-09 | **Taste memory**: which signals, local vs account storage, explanation rules, FUNNEL thresholds met? | PPS "predictable, not intelligent"; needs data. | AW-002 |
| SB-10 | **Reviews / community**: whether at all, moderation, UGC legal terms. | Banned until real data (BRAIN §9). | RD-002 |
| SB-11 | **Professional features**: commercial signal from 5–10 professionals (roadmap Faza 7). | Explicitly conditional. | PR-001 |
| SB-12 | **GDPR baseline**: privacy policy text, transactional-email provider for deletion confirmation, retention periods. | Legal call for the owner (stated in `api/delete-my-data.js`). | GDPR-002 |
| SB-13 | **Heavy-lane UI changes**: mockup + feedback loop before any planner/list/PDF/onboarding/pricing/premium UI change. | PPS §10 requires human feedback. | PL-002…PL-004, AC-002, SF-004, HH-002, PS-002, TC-003, AW-002 |
| SB-14 | **Integration path** for factory output (review cadence, who merges to `main`, cherry-pick vs merge). | Owner's workflow (direct-to-main) vs factory's isolated branch. | none (operational) |
| SB-15 | **User-test evidence** for slot swap / drag (≥3 of 5 testers try to drag, BRAIN 1c). | Explicit gate in spec. | PL-003 |
| SB-16 | **One Meal / One Day modes**: unify with week view or remove (PRODUCT_RELEASE_AUDIT 3.6). | Open question in docs. | PL-005 |

---

## 7. Safety boundaries (from the owner's brief — non-negotiable for agents)

Allowed without additional approval: local source changes inside a task's declared scope; local tests; documentation; test fixtures; local git commits on the factory branch; checkpoint updates.

Forbidden without explicit owner approval in chat: `git push`, merge into any shared branch, production deployment (Vercel/GitHub Pages), production database changes or migrations, destructive migrations, deleting user data, billing/subscription changes (Stripe, `tokens`), reading or printing secrets (`.env*`), processing real customer data, buying credits or enabling extra usage. Never bypass usage limits, authentication or permission prompts.

---

## 8. Non-goals for V2 (until a blocker is resolved)

Showing kcal/macros in B2C UI · ratings/stars/trending · drag-and-drop on touch · embedding the planner in static pages · a Pro platform · rewriting `recipes.js` into a new format · bulk-generating budget recipes (budget line is on hold).
