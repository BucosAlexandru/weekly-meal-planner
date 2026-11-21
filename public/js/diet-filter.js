// public/js/diet-filter.js
// Fail-safe diet constraints, shared by the planner (app.js), the SEO plan
// generator (scripts/generate-content.mjs) and the tests.
//
// A diet constraint is a HARD filter, never a preference:
//   - a recipe qualifies only with an explicit, reviewed label (hand-authored
//     in recipes-meta.js or listed in VERIFIED_DIET there). The absence of an
//     animal ingredient in a regex is never treated as proof — unknown means
//     "not vegetarian";
//   - the constraint is never relaxed to fill a plan: callers leave slots
//     empty (planner) or repeat within the constrained pool (SEO plans).
// Preference chips (cuisine, quick, family …) keep their OR semantics and
// their legacy fallback; diet constraints are applied on top with AND.

export const DIET_CONSTRAINTS = Object.freeze({
  vegetarian: tags => tags.includes('vegetarian') || tags.includes('vegan'),
});

export const isDietConstraint = id => Object.prototype.hasOwnProperty.call(DIET_CONSTRAINTS, id);

export function isVegetarianEligible(tags) {
  return DIET_CONSTRAINTS.vegetarian(Array.isArray(tags) ? tags : []);
}

export function isVeganEligible(tags) {
  return Array.isArray(tags) && tags.includes('vegan');
}

// Keep only recipes that satisfy every active diet constraint.
export function applyDietConstraints(pool, activeIds, tagsOf) {
  const diet = (activeIds || []).filter(isDietConstraint);
  if (!diet.length) return pool;
  return pool.filter(r => diet.every(id => DIET_CONSTRAINTS[id](tagsOf(r) || [])));
}

// Generation pool from the active chips.
//   prefs (non-diet chips): union (OR); if they match < 2 recipes, the
//     preferences are relaxed (legacy behaviour) — but only the preferences;
//   diet chips: intersection (AND), applied before and after any relaxation.
export function buildFilteredPool(base, activeIds, filterDefs, tagsOf) {
  const ids = activeIds || [];
  const prefTests = ids
    .filter(id => !isDietConstraint(id))
    .map(id => (filterDefs || []).find(f => f.id === id))
    .filter(f => f && typeof f.test === 'function')
    .map(f => f.test);
  const constrained = applyDietConstraints(base, ids, tagsOf);
  if (!prefTests.length) return constrained;
  const both = constrained.filter(r => prefTests.some(test => test(r)));
  if (both.length >= 2) return both;
  // Too few matches for the preferences: drop the preferences, keep the diet.
  return constrained;
}
