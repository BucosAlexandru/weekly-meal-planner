// TC-003 (owner approval 2026-12-01, SB-08): "Gătesc dublu" — cook a dinner
// twice the amount and eat the rest at the next day's lunch. Pure and
// DOM-free so it is testable in Node; app.js reads/writes the slots.
// A pair is stored by its dinner slot id ("d3c" → lunch "d4l"). A pair is
// only valid while the lunch still holds the same recipe as the dinner, so
// clearing or replacing either slot drops the link by itself.

export const LEFTOVERS_KEY = 'mp:leftovers';

// dinner d (1..6) → lunch d+1; Sunday dinner and any non-dinner → null
export function leftoverLunchFor(dinnerId) {
  const m = /^d([1-7])c$/.exec(String(dinnerId || ''));
  if (!m) return null;
  const d = Number(m[1]);
  return d < 7 ? `d${d + 1}l` : null;
}

export function parseLeftovers(text) {
  let arr = null;
  try { arr = typeof text === 'string' ? JSON.parse(text) : null; } catch (_) { return []; }
  if (!Array.isArray(arr)) return [];
  return [...new Set(arr.filter(id => leftoverLunchFor(id)))].sort();
}

export const serializeLeftovers = ids => JSON.stringify(parseLeftovers(JSON.stringify(ids || [])));

// state: slotId → recipe id (string) or null. Keeps only pairs whose lunch
// still holds the dinner's recipe.
export function validPairs(ids, state) {
  return parseLeftovers(JSON.stringify(ids || [])).filter(dn => {
    const lu = leftoverLunchFor(dn);
    const a = state && state[dn], b = state && state[lu];
    return a != null && a !== '' && String(a) === String(b);
  });
}

// TC-003 review-1: decide which STORED pairs to forget. A slot state is null
// (empty), undefined (has text but the recipe is not resolvable yet, e.g.
// packs still loading) or a recipe id. A pair is only forgotten once both of
// its slots are settled (no undefined) and at least one holds a meal — an
// all-empty grid (a fresh render before the saved plan is restored) keeps it.
export function prunePairs(ids, state) {
  return parseLeftovers(JSON.stringify(ids || [])).filter(dn => {
    const lu = leftoverLunchFor(dn);
    const a = state ? state[dn] : undefined, b = state ? state[lu] : undefined;
    if (a === undefined || b === undefined) return true;   // not settled → keep
    if (a == null && b == null) return true;               // empty grid → keep
    return a != null && String(a) === String(b);           // settled: keep only if still a pair
  });
}
