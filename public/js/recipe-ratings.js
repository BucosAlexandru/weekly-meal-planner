// RT-001 (owner decision 2026-12-01): Google-style public recipe ratings —
// ★1–5 per recipe, one rating per verified account (editable), stars only, no
// text reviews. The page shows "★ 4,6 (23)" only from MIN_RATINGS ratings.
//
// Pure module (no DOM, no network): shared by the browser widget, the planner
// chip, the static-page generator and the API. NOT ACTIVATED: RATINGS_PUBLIC
// stays false until the owner completes the launch steps in
// docs/autonomous/reports/staged/RT-001/SPEC.md.

export const RATINGS_PUBLIC = false;
export const MIN_RATINGS = 5;
export const RATINGS_FILE_VERSION = 1;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export const validStars = v => Number.isInteger(v) && v >= 1 && v <= 5;
// RT-002: numeric ids must be safe integers (1e21 → "1e+21" would fail the SQL id check → 500)
export const validRecipeId = id => (typeof id === 'number' && Number.isSafeInteger(id) && id >= 0) || (typeof id === 'string' && ID_RE.test(id));

/** rows: [{ recipe_id, stars }] (one per account and recipe) → { id: { count, avg } } */
export function aggregate(rows) {
  const acc = new Map();
  for (const r of rows || []) {
    if (!r || !validRecipeId(r.recipe_id) || !validStars(r.stars)) continue;
    const id = String(r.recipe_id);
    const a = acc.get(id) || { count: 0, sum: 0 };
    a.count += 1; a.sum += r.stars;
    acc.set(id, a);
  }
  const out = {};
  for (const id of [...acc.keys()].sort()) {
    const { count, sum } = acc.get(id);
    out[id] = { count, avg: Math.round((sum / count) * 10) / 10 };
  }
  return out;
}

/** The single static file pages fetch: { version, generatedAt, minRatings, items: { id: [count, avg] } } */
export function buildRatingsFile(agg, generatedAt) {
  const items = {};
  for (const [id, { count, avg }] of Object.entries(agg || {})) items[id] = [count, avg];
  return { version: RATINGS_FILE_VERSION, generatedAt: String(generatedAt), minRatings: MIN_RATINGS, items };
}

/** Malformed input → {} (never throws). */
export function parseRatingsFile(text) {
  let j;
  try { j = typeof text === 'string' ? JSON.parse(text) : text; } catch (_) { return {}; }
  if (!j || j.version !== RATINGS_FILE_VERSION || typeof j.items !== 'object' || Array.isArray(j.items)) return {};
  const out = {};
  for (const [id, v] of Object.entries(j.items)) {
    if (!ID_RE.test(id) || !Array.isArray(v)) continue;
    const [count, avg] = v;
    if (Number.isInteger(count) && count > 0 && typeof avg === 'number' && avg >= 1 && avg <= 5) out[id] = { count, avg };
  }
  return out;
}

/** What may be shown for one recipe: null below the threshold (the page invites the first ratings). */
export function displayFor(map, id) {
  const e = map && map[String(id)];
  return e && e.count >= MIN_RATINGS ? e : null;
}

/** "★ 4,6 (23)" with the locale's own digits and decimal mark. */
export function formatChip(entry, lang) {
  if (!entry) return '';
  const avg = new Intl.NumberFormat(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(entry.avg);
  const count = new Intl.NumberFormat(lang).format(entry.count);
  return `★ ${avg} (${count})`;
}

/** Screen-reader text from a localized template, e.g. "{avg} din 5, {count} evaluări". */
export function ariaLabel(entry, lang, template) {
  if (!entry || typeof template !== 'string') return '';
  const avg = new Intl.NumberFormat(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(entry.avg);
  const count = new Intl.NumberFormat(lang).format(entry.count);
  return template.replace('{avg}', avg).replace('{count}', count);
}

/** schema.org AggregateRating for the recipe JSON-LD — only for real ratings at/above the threshold. */
export function aggregateRatingLd(entry) {
  if (!entry || entry.count < MIN_RATINGS) return null;
  return { '@type': 'AggregateRating', ratingValue: entry.avg, ratingCount: entry.count, bestRating: 5, worstRating: 1 };
}
