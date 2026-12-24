# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run build         # full build: generate-content.mjs + search index + recipe packs + esbuild JS/CSS
npm run build:js      # bundles checkout.js, portal.js, analytics.js → *.min.js (app.js is served unbundled)
npm run build:packs   # writes public/js/recipe-packs/<lc>.js (planner's per-locale recipe data)
npm run build:css     # minifies public/css/style.css → style.min.css
npm run content       # regenerates ~10400 HTML pages + public/sitemap.xml
npm run sitemap       # alias for npm run content — generate-sitemap.cjs used to hand-build a
                       # 15-URL sitemap independently and could wipe the real one; it now just
                       # delegates to generate-content.mjs, the only correct source of the page list
```

No test runner is configured. The CI workflow (`.github/workflows/build-check.yml`) is the de facto test suite: it runs the curly-quote check, `node --check` on every API file, the full build, then asserts:
- HTML page + sitemap counts match a **content-derived** invariant (not a magic number): `scripts/verify-corpus-counts.mjs` computes `EXPECTED_PAGES = 14 × (recipes + eligibleCuisines + plans) + 71` (57 + 14 Pro landing pages) from `recipes.js` + `plan-meals.generated.js`, tolerance ±14. Currently 701 recipes + 53 cuisine hubs + 11 plans → 10781 pages / 10766 sitemap URLs (the 14 `/{lc}/pro/` pages stay out of the sitemap, noindex, until `PRO_LANDING_PUBLIC` in `scripts/pro-landing-copy.mjs`; the script also asserts that explicitly). Adding recipes/cuisines/plans auto-tracks; a regenerate bug still fails.
- No `sk_live_` Stripe keys anywhere in source
- No hard-coded `SUPABASE_SERVICE_ROLE_KEY=…` assignments (only `process.env.SUPABASE_SERVICE_ROLE_KEY` reads allowed, in `api/`)

Run any of those checks locally before committing if you touch recipes, generators, or API handlers.

## Pre-commit invariants

Violating these will silently break production or trip CI:

1. **Curly quotes (U+2018 / U+2019) in `public/js/recipes.js` break JS parsing.** Always grep before committing:
   `python3 -c "s=open('public/js/recipes.js',encoding='utf-8').read(); print(s.count('‘')+s.count('’'))"` must be `0`.
2. **Any edit to `public/js/recipes.js` requires `npm run content`** to regenerate HTML; the page count auto-tracks via `scripts/verify-corpus-counts.mjs` (currently ~10767), so adding recipes is fine — just don't leave the generated HTML/sitemap out of sync with the data.
3. **Every multilingual field needs all 14 language codes**: `ro, en, es, fr, de, pt, ru, ar, zh, ja, hi, tr, it, ko`. Older recipes are often missing `hi` — add it.
4. **Recipes with 9+ ingredients need an explicit `servings: 4` override** at the recipe-object level (default scaling assumptions otherwise produce wrong amounts).
5. **Never commit `.env` or `.env.local`** — gitignored, hold Stripe + Supabase + OpenAI secrets.
6. **Adding a new `api/*.js` route?** Add it to the `node --check` list in `.github/workflows/build-check.yml` step 5 — that step iterates a hard-coded file list, not a glob, so new handlers go unchecked silently until you add them.
7. **Marketing counters are hand-maintained** — when recipes or cuisine hubs grow, update: `RECIPE_COUNT_ROUND` ("700+", round down to 100) and the `700+` literals in `public/js/app.js` + `public/js/i18n.js`; the cuisine/country count (currently **53** = origins with ≥2 recipes, digits and spelled-out numerals in all 14 languages) in `scripts/generate-content.mjs` + `public/js/app.js`. `RECIPE_COUNT` syncs automatically via `npm run sync:counts`.

Workflow: commit directly to `main` and push. No feature branches, no PRs. (See `memory/feedback_worktree.md`.)

## Architecture

### Two halves: static site + serverless API

- **Static site** lives in `public/` and is served as-is (Vercel `@vercel/static` + GitHub Pages). The browser loads `public/js/app.js` directly as an ES module (no bundle).
- **Serverless API** lives in `api/*.js` (Vercel `@vercel/node`). `vercel.json` rewrites `/api/foo` → `/api/foo.js`. Files under `api/_lib/` are NOT routes (Vercel ignores leading underscore); they are shared modules.

### Content pipeline

`scripts/generate-content.mjs` is the engine. It imports `public/js/recipes.js`, `public/js/recipes-budget.js`, and `public/js/i18n.js`, then writes ~10767 static HTML pages:

- 14 language home indexes (`/{lc}/`) + root
- 11 themed weekly plans × 14 languages + 14 plan indexes = 168 plan pages
- 701 recipes × 14 languages = 9814 recipe pages (under language-specific dirs like `/ro/retete/`, `/en/recipes/`, `/de/rezepte/`, etc.)
- 14 pricing pages
- 53 cuisine hubs (origins with ≥2 recipes) × 14 locales = 742 hub pages + 14 hub indexes (under language-specific prefixes like `/en/recipes/<country>/`, `/ro/retete/<country>/`, `/de/rezepte/<country>/`)
- `public/sitemap.xml` (~10766 URLs)

Recipe slugs are derived from `r.name.en || r.name.ro` via the local `slug()` helper. If you rename a recipe's English name, every language's URL for that recipe changes — update internal links and check 301s.

Per-language URL prefixes for recipes and pricing are hard-coded in the `RECIPE_LANG` and `PRICING_SLUGS` tables inside `generate-content.mjs`. Adding a language means editing both tables plus `i18n.js`.

### Frontend JS layout

- `public/js/app.js` — main planner UI, served unbundled. Statically imports only `recipe-labels.js`, `i18n.js`, `shopping-list.js`, `plan-meals.generated.js`, `meal-category.js`. Recipe data is lazy-loaded: the active locale's pack `recipe-packs/<lc>.js` (`ensureMainRecipes()`, merged in place on an in-page language switch) and `recipes-budget.js` (`ensureBudgetRecipes()`). **Never import `recipes.js` or `recipes-meta.js` from `app.js` or anything it imports**: `recipes.js` is ~33 MB, and `recipes-meta.js` statically imports it.
- `public/js/recipe-packs/<lc>.js` — **auto-generated** by `scripts/build-recipe-packs.mjs` (part of `npm run build`; committed, since Vercel serves `public/` as-is). Each pack holds only what `app.js` reads: per-locale fields as `{ <lc>, en, ro }` (`name` keeps all 14), `originText`/`howIsMade` cut to the first sentence, no `featureCards`/`pairings`, and `time`/`costRon`/`tags`/`desc` pre-merged from `recipes-meta.js`. If `app.js` starts reading a new recipe field, add it there.
- `public/js/recipe-labels.js` — `TAG_LABELS` + `READY_IN` (re-exported by `recipes-meta.js` for the Node scripts).
- `public/js/recipes.js` — 701 main recipes, one object per recipe with multilingual `name`, `origin`, `featureCards`, `ingredients`, `howIsMade`, plus `nutrition`, `tipType`, `pairingsType`. This is the canonical content source; the HTML generator reads it directly.
- `public/js/meal-category.js` — shared lunch/dinner predicate (`isMainMealCandidate`, `filterMainMeals`) used by `app.js` and `scripts/plan-picker.mjs`. Never re-add a hard-coded category list; add a reviewed `NON_MAIN_OVERRIDES` entry instead. Tests: `node --test tests/meal-category.test.mjs` (PL-001, see `docs/ai/PL-001_MEAL_CATEGORY_GUARD.md`).
- `public/js/recipes-meta.js` — per-recipe `time`, `costRon`, `tags`, optional `desc`, plus auto-filled defaults for recipes without an entry. Node-only now: consumed by the build scripts, and baked into the recipe packs for the browser.
- `public/js/recipes-budget.js` — secondary recipe set (35 recipes), only loaded when the budget toggle is on.
- `public/js/i18n.js` — all UI translations, language names, SEO paragraph templates, PDF messages.
- `public/js/checkout.js` / `portal.js` — Stripe Checkout + Customer Portal launch buttons. Bundled separately.
- `public/js/recipe-images.js` — **auto-generated** (`// DO NOT edit manually`). Maps recipe ID → image URL (Spoonacular + Wikipedia). Regenerated by a separate tooling script.
- `public/js/content.js`, `public/js/find-duplicates.js`, `public/js/ai-recipes.js` — utility/debug files, not loaded by the planner UI; ignore unless explicitly working on them.

### Payments + premium gating

The whole monetization model lives in the Supabase `tokens` table. Each row = one purchase, columns include `email` and `expires_at` (ms or seconds — both are tolerated; values < 1e12 are treated as seconds and multiplied by 1000). `null` expires_at means lifetime.

A user may have **multiple rows** (e.g. renewed subscription). Therefore:

- **Never use `.single()` when querying `tokens`** — it errors with PGRST116 and incorrectly blocks valid users. Always `.select(...).eq('email', email).order('expires_at', { ascending: false })` and reduce.
- `api/_lib/requirePremium.js` is the canonical "is this email premium right now" check for API handlers. Re-use it; don't reimplement.
- `api/check-access.js` is the equivalent read-only endpoint for the frontend (returns `{ active, found, until }`).
- `api/stripe-webhook.js` is what writes new rows into `tokens` after Checkout completes; treat it as the source of truth for subscription state.

The Supabase anon key in client JS is intentionally public. The `SUPABASE_SERVICE_ROLE_KEY` must only ever appear in `process.env.*` references inside `api/`. The CI secret-leak step enforces this.

### AI endpoints

None in production. `api/chat.js` and `api/coach.js` (OpenAI, premium-gated, no UI ever called them) were removed by PR-002; restore them with `git show 31dde5c:api/chat.js` / `git show 31dde5c:api/coach.js` if a Pro/AI feature is approved (SB-11). `api/_lib/rateLimiter.js` (per-key, in-memory, lives only as long as the Vercel function instance) and `api/_lib/requirePremium.js` stay: other handlers still use them.

### Deployment

Vercel hosts the production site at `meal-planner.ro` (CNAME). GitHub Pages serves the demo at the GitHub URL in the README. The Vercel build runs the same `npm run build` pipeline. Pushing to `main` triggers both the GitHub Actions build-check and the Vercel deploy.

## Per-recipe `fix_*.py` scripts

The repo root has many `fix_<recipe-id>.py` files (and `audit_*.py`, `fix_tier_c_*.py`, etc.). These are one-shot Python scripts used to rewrite specific recipes in `public/js/recipes.js` — they parse the JS as text, splice in new content for one or more recipe IDs, and write the file back. They are throwaway tooling, not a library. Run them with `python3 fix_<id>.py` from repo root, then run `npm run content` to regenerate HTML. Don't try to import or generalize them.

The matching `audit_*.py` scripts at repo root (`audit_quality.py`, `audit_recipes.py`, `audit_uniqueness.py`) are read-only checks over `recipes.js` and the generated HTML — run before/after batch fixes to spot regressions.

## Multi-agent context (from AGENTS.md)

This codebase has a documented multi-AI workflow: Claude Code is the Lead Developer / Architect, with Cursor handling rapid UI edits, ChatGPT doing QA/SEO review, Codex on CI/CD, Windsurf on batch refactors. Zone ownership is enforced informally — see `AGENTS.md` for the full table. When working in `public/css/`, `public/js/app.js`, or HTML pages without touching payment/Supabase/API/build config, you're in the "Frontend Builder" zone; everything else is the Lead Developer's.

`docs/ai/` contains per-initiative planning docs (PRODUCT_SPEC, SAAS_PLAN, SEO_PLAN, QA_CHECKLIST, plus audit/phase reports). Skim the most relevant one before starting a non-trivial change in that area.
