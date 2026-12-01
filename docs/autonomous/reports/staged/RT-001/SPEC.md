# RT-001 — Public recipe ratings (Google-style) — spec, built but NOT activated

Owner decision 2026-12-01 (chat + AskUserQuestion; council consulted incl. a devil's-advocate round):

| Question | Decision |
|---|---|
| What | ★1–5 per recipe; the page shows the **average and the number of ratings** ("★ 4,6 (23)"), like Google reviews for businesses. **Stars only, no text reviews** (text needs moderation + GDPR work in 14 languages). |
| Where you rate | **Only on the recipe page.** |
| Planner | Read-only average as a subtle chip in the existing meta line of a generated meal (no new row). The planner card keeps only the local 👎 "nu mi-o mai propune" and 🍲 (UI-001). |
| Who rates | **Any verified account** (AC-003 verified email; free or Premium), **one rating per recipe, editable**, deletable. |
| Threshold | The average appears only from **5 ratings**; below that the recipe page invites the first ratings ("Fii printre primii care notează"). |
| Timing | Built now, **not in production** (owner: "o să implementăm dar nu o să le punem acum în main"). |

## What exists after RT-001 (inert)

- `public/js/recipe-ratings.js` — pure logic: validation, aggregation, the static file format, threshold, chip text with localized digits, screen-reader label, schema.org `AggregateRating` (only ≥ 5). `RATINGS_PUBLIC = false`.
- `api/_lib/recipeRatings.js` — request logic (verified account only, HMAC user key, upsert/delete, 401/400/405/503), the nightly file builder. Not a route.
- `docs/autonomous/reports/staged/RT-001/migration.sql` — table + RLS (service role only) + totals view. **Not applied.**
- Tests: `tests/ratings/rt001-ratings.test.mjs` (offline, fake identity + fake DB).
- Nothing in `public/js/app.js`, the page generator, `api/*.js` routes, `vercel.json` or Supabase changes.

## Data contract — `ratings.json` (one CDN file, ~10 KB for 701 recipes)

```json
{ "version": 1, "generatedAt": "2026-12-01T03:00:00Z", "minRatings": 5,
  "items": { "123": [23, 4.6], "456": [3, 4.0] } }
```
`items` holds every rated recipe (count, avg 1 decimal); clients show only entries with count ≥ `minRatings`. Never regenerate the ~9,800 pages per vote: a scheduled job rewrites this one file; the daily build bakes the same numbers into the JSON-LD (≥ 5 only).

## Launch steps (owner-only, in this order)

1. Privacy: rating storage added to the privacy text (GDPR-003, lawyer) — what is stored (HMAC of email, recipe, stars, date), why, how to delete.
2. Apply `migration.sql` in Supabase (owner).
3. Confirm `ANALYTICS_HASH_SALT` is set in Vercel (already used by analytics); the handler refuses (503) without it.
4. Add the thin route `api/recipe-ratings.js` (wires `handleRating` to `requestIdentity` + a Supabase table client) **and add it to the `node --check` list in `.github/workflows/build-check.yml`** (CLAUDE.md invariant 6).
5. Add the scheduled job that writes `ratings.json` from `recipe_rating_totals`.
6. Recipe page widget + planner chip + JSON-LD in the generator (separate task, uses this module; strings in 14 languages).
7. Flip `RATINGS_PUBLIC` to `true`.

## Open risks (from the council)

- Low counts look fake → threshold 5 and JSON-LD only ≥ 5 (Google penalises sparse/self-serving review markup).
- Drive-by ratings by people who never cooked it → verified account; optional later: only recipes that were in the account's plan.
- Demand unknown → measure first (anonymous count of rating actions) before step 6.
