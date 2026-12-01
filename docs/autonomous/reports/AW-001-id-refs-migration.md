# AW-001 — Favorites / plan / cart storage by recipe id (migration design)

Design only: **no live code changes** (`public/js/app.js`, `plan-cart.js`, `recipe-explorer.js` untouched). The migration is proven on fixtures built from the real corpus in `tests/planner/recipe-ref-migration.test.mjs` (9 tests), which exercises `public/js/recipe-ref.js` as it is today.

**Correction to the task premise:** `public/js/recipe-ref.js` is *not* unused. `public/js/recipe-explorer.js:15` imports `normalizeRef` and `dedupeRefs`, and the Explorer already writes the new shape `{ recipeId, en, display }` (`recipe-explorer.js:71`, `makeRefFor`). The store is therefore **already mixed** in browsers that used the Explorer.

## Inventory

All writers and readers of the three keys (`*.min.js` are build outputs of the same sources).

| Key | Writer (file:line) | Reader (file:line) | Stored shape | How it resolves to a recipe |
|---|---|---|---|---|
| `mp:plan-cart` | `plan-cart.js:50-54` `writeCart` (called `:155`, `:161` on add/remove and `:256-261` from the panel's ✕ button — each writes back the `en`-filtered `readCart()` list), cap 14; `recipe-explorer.js:68` `write` via `toggleCart` `:73-80`, cap 14; `app.js:6159-6160` (leftovers after pouring) | `plan-cart.js:41-49` `readCart` (initial render `:292`); `recipe-explorer.js:67,69-70` `read`/`refId` (its writes go through `dedupeRefs`, which drops structurally unusable entries); `app.js:6124` `consumePlanCart` | `plan-cart.js`: `[{en, display}]`; Explorer: `[{recipeId, en, display}]` | `app.js:6137-6140` `findByName`: case-insensitive match of `en` against **every** name locale; Explorer: `recipeId` first, else `en` → id via the index (`recipe-explorer.js:55,69`) |
| `mp:favorites` | `plan-cart.js:93-97` `writeFavs` (called `:118`), no cap; `recipe-explorer.js:68` via `toggleFav` `:82-87` | `plan-cart.js:84-92` `readFavs`; `recipe-explorer.js:113,163,217` (`idSet`); `app.js:1143-1145` planner picker | same as cart | `app.js:1165-1166`: any-locale name match; Explorer: id-aware |
| `mp:plan` | `app.js:2313-2347` `savePlanToStorage` → `setItem` `:2343`, `removeItem` `:2341` | `app.js:2352-2395` `restorePlanFromStorage` (`getItem` `:2359`) | `{ v: 1, savedAt, slots: { d1l: { en, raw } … } }` | `app.js:2375-2380` `findByName`: any-locale name match; `raw` as fallback text |

**Hazards found:**

1. **Entries without `en` are silently dropped by the legacy readers.** `plan-cart.js` `readCart`/`readFavs` filter `x.en` and then write back the filtered list; `app.js:6151` keeps a leftover only `if (item && item.en)`; the picker filters `f.en`. An id-only entry would be erased the next time a recipe page touches the cart.
2. **Legacy name resolution is ambiguous** (test "HAZARD (pinned)"). Matching a name against *all 14 locales* is not unique for 4 EN names:

| Stored EN name | Correct id | Resolves today to | Why |
|---|---|---|---|
| `Mercimek Çorbası` | 329 | **95** (Lentil Soup) | 95's localized name is "mercimek çorbası" and 95 comes first |
| `Polenta with cheese & sour cream` | budget_007 | **231** | case-insensitive match with main recipe 231 |
| `Menemen` | 170 | 170 (correct by array order) | also a localized name of another recipe |
| `Polenta with Cheese & Sour Cream` | 231 | 231 (correct by array order) | collides with budget_007 |

   `upgradeRef` on a stored "Mercimek Çorbası" favorite today returns `{ en: "Lentil Soup", recipeId: 95 }`: a migration built naively on `resolveRef` would **permanently rewrite the user's entry to the wrong recipe**. The same ambiguity already affects the live planner today. A saved plan slot holding 329 restores as 95 (`app.js:2375-2380`), and the favorites picker shows 95. This is a live bug, recorded as a follow-up: AW-001 may not change `app.js`.
3. **Mixed shapes defeat dedupe.** `dedupeRefs` keys id entries as `id:N` and legacy ones as `en:…`, so a legacy entry and an Explorer entry of the same recipe both survive (test "dedupeRefs … KNOWN GAP").

## Migration

Backward compatible, in-place, lazy. Nothing is ever deleted that cannot be resolved.

1. **Shape.** Target entry = `{ recipeId, en, display }`. **`en` is mandatory in every written entry, forever** (hazard 1: older code paths and older open tabs keep reading `en`). `makeRef` already guarantees it for all 736 recipes (test "makeRef … STILL carries en").
2. **Resolution order.** `recipeId` exact → **exact EN name** (case-sensitive, then case-insensitive) → any-locale scan only as the last fallback. This removes hazard 2: the spec resolver maps every recipe's own EN name to itself across main + budget (test "spec resolver (exact EN first) …"). `recipe-ref.js` `resolveRef` must adopt this order **before** any reader starts upgrading entries.
3. **Upgrade, then dedupe.** On read, map each entry through `upgradeRef` (with the fixed resolver), *then* `dedupeRefs` (hazard 3).
4. **Unknown entries are kept.** An entry that resolves to nothing (deleted recipe, unloaded budget pack, unknown name) is written back with its identity intact (`upgradeRef` returns `normalizeRef(entry)`; tests "unknown / junk entries" and "renamed recipe"). Note: `normalizeRef` keeps only `recipeId`, `en` and a string `display`, so any *other* field an entry might carry is dropped; none is written today, but a future field must be added to `normalizeRef` before it is stored. Only structurally unusable values (`null`, strings, objects with neither `recipeId` nor `en`) are skipped, and they are not identities.
5. **Writers.**
   - `plan-cart.js`: emit `recipeId` once `generate-content.mjs` puts `data-recipe-id` on the add/❤️ buttons (it does not today: `plan-cart-config` at `generate-content.mjs:2531` carries no id). Its readers must stop filtering on `en` *alone* and accept `recipeId` too; until then they must preserve entries they do not understand instead of dropping them.
   - `app.js` `savePlanToStorage`: add `recipeId` to each slot (`{ recipeId, en, raw }`), keep `en` + `raw`; `restorePlanFromStorage` / `consumePlanCart` / the picker resolve by `recipeId` first, then the order in step 2.
6. **Order of rollout.** (a) fix `resolveRef` order; (b) make every reader id-aware and non-destructive; (c) only then let writers add `recipeId`. Each step is safe on its own because every stored entry keeps `en`.
7. **Budget recipes.** Ids are strings (`budget_001` …) and resolve only when `recipes-budget.js` is loaded; until then the entry stays as is (step 4) and the `raw`/`display` text is shown.

Proven end to end in the test "a full legacy store migrates without losing any entry": 7 legacy entries, including the two ambiguous ones and an unknown name, migrate to 6 correct ids plus the untouched unknown entry, and every result keeps `en`.

## Rollback

- **Data:** the migration only *adds* `recipeId` and refreshes `display`; `en` is kept. Rolling the code back to the current release leaves stores fully readable by today's `plan-cart.js` and `app.js` (they read `en` and ignore extra fields). No storage version bump or rewrite is needed. `mp:plan` keeps `v: 1`; the extra `recipeId` per slot is ignored by today's restore.
- **Partial rollout:** because of rollout order (step 6), any intermediate state is readable by both the old and the new code.
- **What cannot be rolled back:** an entry already rewritten by a *naive* (any-locale-first) upgrade has lost its original `en` (hazard 2). That is why step 2 is a precondition, not an optimisation.
- **Kill switch:** readers can skip the upgrade step (read-only resolution) without touching stored data.

## Follow-ups (outside this task's scope)

1. Live bug: the any-locale lookups in `app.js:1165-1166`, `:2375-2380` and `:6137-6140` can pick the wrong recipe for the 4 names above, for example restoring "Mercimek Çorbası" as Lentil Soup. The fix is exact-EN-first resolution; it is a separate task touching `app.js`.
2. `recipe-ref.js` `resolveRef`: exact-EN-first order (step 2).
3. `generate-content.mjs`: `data-recipe-id` on cart/❤️ buttons.
