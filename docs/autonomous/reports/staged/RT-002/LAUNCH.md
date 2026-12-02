# RT-002 — Recipe ratings: UI built, launch checklist (NOT activated)

Supersedes the launch order in `../RT-001/SPEC.md` (decisions there still apply).

## Built (inert)

- `public/js/recipe-rating-widget.js` — recipe-page block (average "★ 4,6 (23)" from 5 ratings, otherwise "Fii printre primii care notează această rețetă."; 1–5 stars only with a verified session, otherwise a "Confirmă-ți e-mailul ca să notezi" button) and the planner's read-only meta chip. Escaped HTML, one delegated click listener, `loadRatings()` makes **no request** while `RATINGS_PUBLIC = false`.
- `rt.*` strings in all 14 languages (`public/js/i18n.js`).
- RT-001 review follow-ups: numeric recipe ids must be safe integers; a **dedicated salt** `RATINGS_HASH_SALT` (ratings not linkable to analytics hashes); `eraseRatingsFor(email)` for the deletion flow.
- Nothing imports the widget; no `ratings.json` is published; no route; app.js and the generator unchanged.

## ⚠️ Decision needed before launch (conflict with D1)

The owner chose "any verified account may rate" (2026-12-01). Today AC-003 sends a one-time code **only to buyers** (`api/verify-access.js` step `request`), and D1 (2026-11-28) said "Free stays account-less". Letting free users rate needs one of:

- **A.** extend the one-time-code flow to any email for the rating purpose only (creates Supabase Auth users for free users; uses email quota; the privacy text must cover it), or
- **B.** Premium-only ratings at launch (no change to D1; slower to reach 5 ratings), or
- **C.** postpone ratings until full accounts exist.

There is also no client-side verification screen yet (AC-003 built the API only); A or B needs one (enter email → code → session kept in the browser).

## Launch steps (owner-only, in order)

1. Decide A/B/C above.
2. Privacy text (GDPR-003, lawyer): ratings storage (HMAC of email with its own salt, recipe, stars, date), purpose, erasure.
3. Apply `../RT-001/migration.sql` in Supabase.
4. Set a new secret `RATINGS_HASH_SALT` in Vercel (random, ≥ 32 chars). The handler answers 503 without it.
5. Route `api/recipe-ratings.js`: `handleRating(req, { identity: requestIdentity, db: <recipe_ratings client>, salt: process.env.RATINGS_HASH_SALT, now: () => new Date().toISOString() })` + add it to the `node --check` list in `.github/workflows/build-check.yml`.
6. In `api/delete-my-data.js`, after a verified deletion: `await eraseRatingsFor(email, { db, salt: process.env.RATINGS_HASH_SALT })`.
7. Scheduled job: `recipe_rating_totals` → `ratingsFileFromRows` → `public/data/ratings.json` (one ~10 KB file; never regenerate the 9,800 pages per vote).
8. Wiring: recipe pages mount `ratingBlockHtml` + `bindRatingBlock` and the generator adds `aggregateRatingLd` to the JSON-LD (≥ 5 only); app.js appends `ratingChipHtml` to `.pw-meta` (no new row).
9. Measure first (council): an anonymous count of rating actions for a few weeks.
10. Set `RATINGS_PUBLIC = true`.
