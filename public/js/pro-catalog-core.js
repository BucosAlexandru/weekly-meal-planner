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
export const MAX_COMPONENTS = 20;           // V3-CAT2; a database with only V3-CAT1 takes 10
export const MIN_GRAMS = 0.1;               // V3-CAT2: salt and spices; V3-CAT1 takes 1
export const GROUPS = Object.freeze(['ingredient', 'product']);
export const FORMS = Object.freeze(['raw', 'cooked', 'dried', 'frozen', 'canned_drained', 'canned_with_liquid', 'processed', 'as_sold']);
export const ALLERGENS = Object.freeze(['gluten', 'crustaceans', 'eggs', 'fish', 'peanuts', 'soybeans', 'milk', 'nuts', 'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs']);
export const SOURCE_TYPES = Object.freeze(['label', 'manufacturer', 'composition_table', 'laboratory']);
export const MEASURES = Object.freeze(['piece', 'slice', 'cup', 'tbsp', 'tsp', 'portion']);
export const KITCHEN_KINDS = Object.freeze(['meal', 'template', 'recipe']);
/** What a professional may set a daily limit for here; energy and protein have their own targets in the plan. */
export const GOAL_NUTRIENTS = Object.freeze(['carbs_available_g', 'sugars_g', 'fat_g', 'saturated_fat_g', 'fiber_g', 'salt_g', 'sodium_mg']);
export const REF_RE = /^[a-z0-9][a-z0-9:._-]{2,50}@v[1-9][0-9]{0,4}$/;
export const ID_RE = /^[a-z0-9][a-z0-9:._-]{2,50}$/;

/** Search form of a text: no capitals, no accents, words separated by one space. */
export const norm = s => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export const defaultQty = kind => (kind === 'recipe' ? 1 : 100);
export function qtyValid(kind, q, min = 1) {
  if (typeof q !== 'number' || !Number.isFinite(q)) return false;
  if (kind === 'recipe') return q >= 0.25 && q <= 10 && Number.isInteger(q * 4);
  return q >= min && q <= 2000 && Math.abs(q * 10 - Math.round(q * 10)) < 1e-9;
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

// ── a day and a week of a plan (V3-CAT2) ────────────────────────────────────
const DAY_KEYS = NUTRIENTS.filter(k => k !== 'energy_kj');
/**
 * Lunch and dinner of one day: { count, est, n: { nutrient: { lo, hi, unknown: [names] } } }.
 * A meal that is not from the catalogue has only its estimated energy and protein; the
 * rest of it is unknown, and so is the total. `nameOf(item)` gives a part's name.
 */
export function dayNutrition(meals, info, day, nameOf = i => i.id) {
  const ms = ['l', 'c'].map(x => meals?.[`d${day}${x}`]).filter(Boolean), n = {};
  for (const k of DAY_KEYS) n[k] = { lo: 0, hi: 0, unknown: [] };
  const add = (k, lo, hi, name) => { const t = n[k]; t.lo = clean(t.lo + lo); t.hi = t.hi === null || hi === null ? null : clean(t.hi + hi); if (name !== null) t.unknown.push(name); };
  let est = false;
  for (const m of ms) {
    const parts = m.items?.map(x => ({ item: info?.[x.ref]?.item, qty: x.qty }));
    if (parts?.length && parts.every(p => p.item?.facts && p.item.per)) {
      for (const p of parts) { const t = totals([p]); for (const k of DAY_KEYS) add(k, t[k].lo, t[k].hi, t[k].unknown.length ? nameOf(p.item) : null); }
      continue;
    }
    if (!m.items) est = true;
    for (const k of DAY_KEYS) { const v = k === 'energy_kcal' ? m.kcal : k === 'protein_g' ? m.protein : null; if (Number.isFinite(v)) add(k, v, v, null); else add(k, 0, null, m.label); }
  }
  return { count: ms.length, est, n };
}
/** Seven days, their sum and the average of the days that have at least one meal. */
export function weekNutrition(meals, info, nameOf) {
  const days = [1, 2, 3, 4, 5, 6, 7].map(d => dayNutrition(meals, info, d, nameOf)), used = days.filter(d => d.count), sum = {}, avg = {};
  for (const k of DAY_KEYS) {
    const xs = used.map(d => d.n[k]), hi = xs.some(x => x.hi === null) ? null : clean(xs.reduce((s, x) => s + x.hi, 0));
    sum[k] = { lo: clean(xs.reduce((s, x) => s + x.lo, 0)), hi, unknown: [...new Set(xs.flatMap(x => x.unknown))] };
    avg[k] = { lo: clean(sum[k].lo / (used.length || 1)), hi: hi === null ? null : clean(hi / (used.length || 1)), unknown: sum[k].unknown };
  }
  return { days, planned: used.length, est: days.some(d => d.est), sum, avg };
}
/**
 * A day against a limit the professional set: 'ok' | 'above' | 'below' | 'unsure' | null.
 * Said only when it is certain: with an unknown part the known bounds decide, or 'unsure'.
 * "Below" waits until both meals of the day are planned (null until then).
 */
export function goalState(f, goal, full) {
  if (!goal || (goal.min === undefined && goal.max === undefined)) return null;
  const { min = null, max = null } = goal;
  if (max !== null && f.lo > max + 1e-9) return 'above';
  if (min !== null && f.lo < min - 1e-9) {
    if (!full) return null;
    if (f.hi !== null && f.hi < min - 1e-9) return 'below';
    return 'unsure';
  }
  return max !== null && (f.hi === null || f.hi > max + 1e-9) ? 'unsure' : 'ok';
}
/** Allergens to avoid against what is known of some records: found for sure, or not confirmed. */
export function avoidCheck(items, avoid = []) {
  const a = allergensOf(items);
  return { hit: avoid.filter(x => a.contains.includes(x)), maybe: avoid.filter(x => !a.contains.includes(x) && (a.to_confirm.includes(x) || a.may_contain.includes(x))) };
}
