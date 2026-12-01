/* recipe-lookup.js — PL-006 (owner 2026-11-23). Tiny, dependency-free helpers
 * used by app.js; importable in Node for tests.
 *
 * 1. findRecipeByStoredRef(): resolve a stored favourite / plan slot / cart
 *    entry to ONE recipe using stable identity first. Legacy storage keeps the
 *    EN name; matching that name against every locale is ambiguous for a few
 *    recipes — "Mercimek Çorbası" (329) is also the Turkish name of
 *    "Lentil Soup" (95), so an any-locale scan restored 329 as 95
 *    (AW-001 report, live bug). Order: recipeId → exact EN → EN (case-
 *    insensitive) → any locale (old entries holding a localized name).
 *
 * 2. displayTags(): tags safe to SHOW. "vegan" is a claim that needs a
 *    verified record (SF-006 contract, owner 2026-11-22/23); no recipe has
 *    one yet, so the label is never displayed. The tag itself stays in the
 *    data: diet-filter.js still counts it as vegetarian.
 */

const lc = s => (typeof s === 'string' ? s.toLowerCase() : '');

// options.strictId: when the entry carries a recipeId that is NOT in `corpus`
// (e.g. a budget recipe before recipes-budget.js is loaded), return null
// instead of guessing by name — the caller keeps the saved text and identity
// (PL-006 review-1: a stored budget_007 was otherwise restored as 231).
export function findRecipeByStoredRef(ref, corpus, { strictId = false } = {}) {
  if (!ref || !Array.isArray(corpus) || !corpus.length) return null;
  const entry = typeof ref === 'string' ? { en: ref } : ref;
  const id = entry.recipeId ?? entry.id;
  if (id != null && id !== '') {
    const byId = corpus.find(r => r && String(r.id) === String(id));
    if (byId) return byId;
    if (strictId) return null;
  }
  const name = typeof entry.en === 'string' ? entry.en.trim() : '';
  if (!name) return null;
  const key = name.toLowerCase();
  return corpus.find(r => r?.name?.en === name)
    || corpus.find(r => lc(r?.name?.en) === key)
    || corpus.find(r => Object.values(r?.name || {}).some(n => lc(n) === key))
    || null;
}

// Tags that must not be displayed without a verified record.
export const UNVERIFIED_HIDDEN_TAGS = Object.freeze(['vegan']);

export function displayTags(tags) {
  return (Array.isArray(tags) ? tags : []).filter(t => !UNVERIFIED_HIDDEN_TAGS.includes(t));
}
