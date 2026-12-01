# FD-003 — Enrichment data contract v2 (design note)

Code: `scripts/enrichment/schema.mjs` (shape + vocabulary), `scripts/enrichment/validate.mjs` (schema + corpus validator, CLI), tests and synthetic fixtures in `tests/enrichment/`. No recipe data and nothing under `public/` is changed; no real values are filled in.

## Why an overlay

MASTER_SPEC §3.1 / roadmap Faza 2 asks for the pipeline *recipe id → canonical ingredient ids → normalized quantity/unit → nutrition → allergens → dietary classification → equipment/method*, without migrating `public/js/recipes.js` (701 recipes, 14 locales, ~33 MB, hand-maintained). The contract is therefore an **overlay**: a separate JSON document keyed by recipe id that layers structured data over the existing free-text recipe. The site keeps working unchanged whether an overlay exists or not, and an overlay can be built for a pilot of 10–20 recipes first.

## Overlay shape

```json
{
  "format": "meal-planner-enrichment/2",
  "recipes": {
    "<recipe id>": {
      "ingredients": [{ "line": 0, "canonical": P<id>, "quantity": P<{ "amount": 2, "unit": "piece" }> }],
      "nutritionPerServing": P<{ "kcal", "protein_g", "carbs_g", "fat_g", "fiber_g?", "sugar_g?", "salt_g?" }>,
      "allergens": P<["eggs", "milk"]>,
      "diet": P<{ "vegetarian": true, "vegan": false, "glutenFree?": false, "lactoseFree?": false }>,
      "equipment": P<["oven"]>,
      "method": P<["bake"]>
    }
  }
}
```

- **Key** = the `id` of the recipe in `recipes.js`. The validator rejects ids that do not exist.
- **`ingredients[].line`** points at the ingredient line by index. Ingredient lists are index-aligned across the 14 locales, so one index enriches the line in every language; the validator rejects an index that is missing in **any** locale (it names the locales).
- **`canonical`** must be one of the 69 ids in `scripts/taxonomy/ingredients.mjs` (`INGREDIENT_IDS`), the same taxonomy the search and the planner filters use.
- **Units** are an explicit list (`g, kg, ml, l, piece, tsp, tbsp, cup, clove, slice, can, bunch`). Lines like "salt to taste" get no `quantity`.
- **Allergens** use the 14 EU groups (Regulation 1169/2011 Annex II) as the vocabulary only; whether that is the list the product promises is SB-05.
- Every field is optional per recipe, so partial enrichment is valid; unknown fields are rejected (typos cannot slip through).

## Provenance

Every value is wrapped: `{ "value", "source", "verified", "updatedAt", "ref"? }` with `source ∈ heuristic | fixture | manual | database`.

- `verified: true` is accepted **only** for `manual` or `database` sources **and** only with a non-empty `ref` (database record id, or reviewer + date). `heuristic` or `fixture` data marked verified is a validation error — heuristic data can never pass as verified (AC1).
- This lets one overlay carry today's regex-derived estimates (`source: heuristic`, `verified: false`) next to reviewed values, and lets every consumer decide what it shows: e.g. B2C pages may show only `verified` allergens, a Pro export may show estimates with a label.
- `updatedAt` makes stale data visible; `ref` makes a verified value auditable.

## How the overlay serves B2C and a future Pro generator (roadmap §2 test)

The roadmap's test for Faza 2 data (ROADMAP_RECONCILIATION row "Faza 2 data foundation must also serve future Pro") is that the same data must serve **both** the consumer site and a future professional tool without rework.

| Consumer | Uses | Does not need |
|---|---|---|
| B2C filters (vegetarian/vegan, allergen-free, equipment, method) | `diet`, `allergens`, `equipment`, `method` — only values with `verified: true` for safety-relevant filters | nutrition numbers (roadmap §2: no kcal/macros in the B2C UI) |
| SEO / JSON-LD | `diet` → `suitableForDiet`; nutrition only if SB-01 allows and only verified | heuristic numbers (today's JSON-LD `calories` from the regex heuristic is the FD-001 risk) |
| Shopping list / scaling | `ingredients[].canonical` + `quantity` (normalized units sum correctly across recipes) | — |
| Future Pro generator (MASTER_SPEC §3.10, Faza 7) | `nutritionPerServing` (with provenance), `quantity` per line for exact scaling, `allergens`/`diet` as hard constraints | — |

The contract passes the test: one overlay, one validator; each consumer filters by provenance instead of needing its own data set.

## Open fields

These fields are defined (shape + validation) but **must stay empty** — or `source: heuristic`, `verified: false` — until the owner decides:

| Field | Waits on | Why |
|---|---|---|
| `nutritionPerServing` (real values, any `verified: true`) | **SB-02** (nutrition source and method: manual vs computed from which database/licence, rounding, who verifies) and **SB-01** (whether heuristic numbers may appear on pages/JSON-LD) | Source and licence decide accuracy claims; showing them is a separate decision |
| `allergens` (any `verified: true`) | **SB-05** (allergen list, verification standard, liability wording) | Wrong allergen data is a safety risk; EU-14 is only the vocabulary |
| `diet.glutenFree`, `diet.lactoseFree` | **SB-05** | They are allergen claims in disguise |
| `ingredients[].quantity` at scale | none (can start), but needs a pilot method | Free-text parsing must be reviewed; FD-007 covers concept-extraction misses |

`diet.vegetarian` / `diet.vegan`, `equipment`, `method` and `canonical` can be filled by a pilot now (the vegetarian/vegan labels were already corrected and made fail-safe earlier in V2).

## Using the validator

```
node scripts/enrichment/validate.mjs overlay.json                     # against public/js/recipes.js
node scripts/enrichment/validate.mjs overlay.json --corpus corpus.json # against a fixture corpus
```

Exit 0 = valid, 1 = invalid (one readable error per line, with the JSON path), 2 = usage/IO error. Fixtures use recipe ids 999999/999998 (never real), `source: "fixture"`, `verified: false`, obviously synthetic numbers (111 kcal, 11 g …); the real-corpus test only checks that 999999 is rejected and that a real line index + canonical id are accepted, without attaching any value to a real recipe.
