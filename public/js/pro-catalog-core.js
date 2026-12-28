// public/js/pro-catalog-core.js — the pure part of the professional catalogue
// (V3-CAT1): shared by the pages, the API and the tests. No DOM, no network.
//
// Rules kept here and in the database (pc_cat_compose), pinned to each other by
// tests/account/pro-catalog-db.test.mjs:
//  * a value the source does not give is null and stays null: a total with one
//    unknown part is unknown, never "at least" and never zero;
//  * quantities: grams of a food (1–2000, one decimal), servings of a recipe
//    (0.25–10, quarter steps).

export const NUTRIENTS = Object.freeze(['energy_kcal', 'energy_kj', 'protein_g', 'carbs_available_g', 'sugars_g', 'fat_g', 'saturated_fat_g', 'fiber_g', 'salt_g', 'sodium_mg']);
export const FILTER_NUTRIENTS = Object.freeze(NUTRIENTS.filter(k => k !== 'energy_kj'));
export const KINDS = Object.freeze(['food', 'recipe']);
export const STATUSES = Object.freeze(['approved', 'requested', 'unreviewed', 'changes', 'rejected', 'withdrawn']);
export const DECISION_KINDS = Object.freeze(['text_reading', 'kitchen_report', 'approval']);
export const OUTCOMES = Object.freeze(['approved', 'changes_requested', 'rejected']);
export const ROLE_OF = Object.freeze({ text_reading: 'reader', kitchen_report: 'tester', approval: 'professional' });
/** What a person confirms, point by point, before saying yes. */
export const CHECKS = Object.freeze({
  text_reading: Object.freeze(['names_ok', 'meaning_ok', 'no_claims']),
  kitchen_report: Object.freeze(['cooked_by_me', 'steps_ok', 'safe_ok']),
  approval: Object.freeze(['identity_ok', 'values_ok', 'sources_ok', 'allergens_ok', 'no_conflict']),
});
export const REVOKE_REASONS = Object.freeze(['error', 'content_changed', 'conflict_of_interest', 'licence_expired', 'identity_doubt', 'left_the_project', 'not_a_person', 'resolved']);
export const MAX_COMPONENTS = 10;
export const REF_RE = /^[a-z0-9][a-z0-9:._-]{2,50}@v[1-9][0-9]{0,4}$/;
export const ID_RE = /^[a-z0-9][a-z0-9:._-]{2,50}$/;

/** Search form of a text: no capitals, no accents, words separated by one space. */
export const norm = s => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export const defaultQty = kind => (kind === 'recipe' ? 1 : 100);
export function qtyValid(kind, q) {
  if (typeof q !== 'number' || !Number.isFinite(q)) return false;
  if (kind === 'recipe') return q >= 0.25 && q <= 10 && Number.isInteger(q * 4);
  return q >= 1 && q <= 2000 && Math.abs(q * 10 - Math.round(q * 10)) < 1e-9;
}

const clean = x => Number(x.toPrecision(10));
/**
 * Totals of [{ item: { id, per, facts }, qty }]: per nutrient { lo, hi, unknown }.
 * A known value counts as itself; an unknown one only through its bounds (never as
 * zero), and without an upper bound the total has none (hi null).
 */
export function totals(parts) {
  const out = {};
  for (const k of NUTRIENTS) {
    let lo = 0, hi = 0;
    const unknown = [];
    for (const { item, qty } of parts) {
      const f = item.facts?.[k], x = qty / item.per.amount, known = f && f.v !== null && f.v !== undefined;
      if (!known) unknown.push(item.id);
      lo += (known ? f.v : f?.lo ?? 0) * x;
      const h = known ? f.v : f?.hi ?? null;
      hi = hi === null || h === null ? null : hi + h * x;
    }
    out[k] = { lo: clean(lo), hi: hi === null ? null : clean(hi), unknown };
  }
  return out;
}
/** The whole number a plan stores: only when both ends of the interval round to it (pc_cat_figure). */
export const planFigure = t => (t.hi !== null && Math.round(t.lo) === Math.round(t.hi) ? Math.round(t.lo) : null);
/** Union of what the records say. `traces` is true: no record of this base knows about traces, and silence is not "free from". */
export function allergensOf(items) {
  const u = k => [...new Set(items.flatMap(i => i.allergens?.[k] || []))].sort();
  return { contains: u('contains'), to_confirm: u('to_confirm').filter(a => !u('contains').includes(a)), may_contain: u('may_contain'), traces_unknown: items.some(i => i.allergens?.traces_unknown !== false) };
}

/** A name in the page language; { text, lang, fallback } so that the page can say it is not translated. */
export function nameIn(names, L) {
  for (const l of [L, 'en', 'ro']) if (names?.[l]) return { text: names[l], lang: l, fallback: l !== L };
  const l = Object.keys(names || {}).find(x => names[x]);
  return l ? { text: names[l], lang: l, fallback: true } : { text: '', lang: L, fallback: true };
}

const DIGITS = { energy_kcal: 0, energy_kj: 0, sodium_mg: 0, salt_g: 2 };
/** A figure for people: rounded for reading only, never used for calculating. */
export function show(key, v, locale) {
  const max = DIGITS[key] ?? 1;
  const digits = v !== 0 && Math.abs(v) < 10 ** -max ? 3 : max;   // a small value is not shown as 0
  try { return v.toLocaleString(locale, { maximumFractionDigits: digits }); } catch (_) { return String(v); }
}
export const unitOf = key => key.slice(key.lastIndexOf('_') + 1).replace('kj', 'kJ');

/** The label a plan stores: names of the parts, at most 120 characters, no angle brackets. */
export function mealLabel(names) {
  const s = names.join(' + ').replace(/[<>]/g, '');
  return s.length <= 120 ? s : `${s.slice(0, 119)}…`;
}
