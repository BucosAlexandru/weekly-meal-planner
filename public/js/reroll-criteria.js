// PL-017 (owner approval 2026-12-02, mockup B1): 🎲 with a criterion, offered
// in the change toast right after a reroll. Pure: works on a pool that already
// passed every hard constraint (diet, 👎, max time, no duplicates), so a
// criterion can only narrow it, never relax it. "Same protein" is NOT offered:
// canonical ingredients exist for 20 pilot recipes only (BRAIN §9 — no label
// we cannot back with data).

export const CRITERIA = ['faster', 'cheaper', 'otherCuisine'];

const cuisineOf = r => (r && (r.origin?.en || r.origin?.ro)) || null;

/** Candidates for one criterion relative to the current meal ([] when the data is missing). */
export function filterByCriterion(pool, current, criterion) {
  if (!current || !Array.isArray(pool)) return [];
  const others = pool.filter(r => r && r.id !== current.id);
  switch (criterion) {
    case 'faster':
      return current.time == null ? [] : others.filter(r => r.time != null && r.time < current.time);
    case 'cheaper':
      return current.costRon == null ? [] : others.filter(r => r.costRon != null && r.costRon < current.costRon);
    case 'otherCuisine': {
      const c = cuisineOf(current);
      return c == null ? [] : others.filter(r => cuisineOf(r) && cuisineOf(r) !== c);
    }
    default:
      return [];
  }
}

/** Only the criteria that can actually find something right now (no dead buttons). */
export function availableCriteria(pool, current) {
  return CRITERIA.filter(c => filterByCriterion(pool, current, c).length > 0);
}
