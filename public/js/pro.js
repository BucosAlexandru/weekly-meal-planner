// PR-001 (owner approval 2026-12-01, SB-11): planning core of the unlisted
// /pro/ prototype — client → targets → 7 days (lunch + dinner) → swap → PDF.
// Pure and DOM-free. Client data lives only in this browser (mp:pro-clients).
// Targets are what the professional enters for LUNCH + DINNER of one day
// (no invented split of a daily total). Nutrition values are per serving, as
// published on the recipe pages ("per serving (~400 ml)").
// Hard constraints reuse the SF-004 engine (diet-filter.js): never relaxed —
// too few eligible recipes ⇒ empty slots, said out loud, never a violation.
import { applyHardConstraints, HARD_DIETS } from './diet-filter.js';
import { filterMainMeals } from './meal-category.js';

export const PRO_KEY = 'mp:pro-clients';
export const LIMITS = Object.freeze({ kcal: [300, 4000], protein: [5, 300], name: 60, clients: 50 });
// Same accessors as the planner: reviewed tags; no verified records exist in
// the browser, so verifiedOf returns nothing ⇒ fail-safe (vegan finds nothing).
export const ACCESSORS = Object.freeze({ tagsOf: r => (r && r.tags) || [], verifiedOf: () => null });

const int = v => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : NaN);
const inRange = (v, [lo, hi]) => Number.isInteger(v) && v >= lo && v <= hi;

// A clean client or null (invalid input is never stored).
export function normalizeClient(c) {
  if (!c || typeof c !== 'object') return null;
  const name = typeof c.name === 'string' ? c.name.trim().slice(0, LIMITS.name) : '';
  const kcal = int(c.kcal), protein = int(c.protein);
  if (!name || !inRange(kcal, LIMITS.kcal) || !inRange(protein, LIMITS.protein)) return null;
  const diets = [...new Set((Array.isArray(c.diets) ? c.diets : []).filter(d => HARD_DIETS.includes(d)))];
  const id = typeof c.id === 'string' && /^[a-z0-9-]{1,40}$/.test(c.id) ? c.id : null;
  return { id, name, kcal, protein, diets };
}

export function parseClients(text) {
  let a = null;
  try { a = typeof text === 'string' ? JSON.parse(text) : null; } catch (_) { a = null; }
  if (!Array.isArray(a)) return [];
  return a.map(normalizeClient).filter(c => c && c.id).slice(0, LIMITS.clients);
}

export const serializeClients = list => JSON.stringify((list || []).map(normalizeClient).filter(c => c && c.id).slice(0, LIMITS.clients));

const nut = r => (r && r.nutrition) || {};
const hasNutrition = r => Number.isFinite(nut(r).cal) && nut(r).cal > 0 && Number.isFinite(nut(r).prot);

// Eligible recipes: main meals with nutrition, passing every hard constraint.
export function proPool(recipes, client) {
  const withNut = (recipes || []).filter(hasNutrition);
  const mains = filterMainMeals(withNut, { allowSalad: false }).filter(hasNutrition);
  return applyHardConstraints(mains, { diets: (client && client.diets) || [] }, ACCESSORS);
}

// Relative distance of a day (lunch + dinner) from the targets; 0 = exact.
export function dayError(kcal, protein, client) {
  return Math.abs(kcal - client.kcal) / client.kcal + Math.abs(protein - client.protein) / client.protein;
}

export function dayTotals(day) {
  const meals = [day && day.lunch, day && day.dinner].filter(Boolean);
  return {
    kcal: meals.reduce((s, r) => s + (nut(r).cal || 0), 0),
    protein: meals.reduce((s, r) => s + (nut(r).prot || 0), 0),
  };
}

const byId = (a, b) => String(a.id).localeCompare(String(b.id), 'en', { numeric: true });

// Best partner for `fixed` (or the best single meal at half the target when
// nothing is fixed) among recipes not in `used`. Deterministic: ties by id.
function bestFor(pool, used, client, fixed) {
  let best = null, bestErr = Infinity;
  for (const r of pool.slice().sort(byId)) {
    if (used.has(String(r.id))) continue;
    const err = fixed
      ? dayError(nut(fixed).cal + nut(r).cal, nut(fixed).prot + nut(r).prot, client)
      : dayError(nut(r).cal * 2, nut(r).prot * 2, client);
    if (err < bestErr - 1e-9) { best = r; bestErr = err; }
  }
  return best;
}

// 7 days × { lunch, dinner }; every recipe at most once a week. Lunch = the
// recipe closest to half the targets, dinner = the one that brings the day
// closest to the targets. Empty slots when the pool runs out (never relaxed).
export function planWeek(pool, client, days = 7) {
  const used = new Set();
  const week = [];
  for (let d = 0; d < days; d++) {
    const lunch = bestFor(pool, used, client, null);
    if (lunch) used.add(String(lunch.id));
    const dinner = lunch ? bestFor(pool, used, client, lunch) : null;
    if (dinner) used.add(String(dinner.id));
    week.push({ lunch: lunch || null, dinner: dinner || null });
  }
  return week;
}

// Alternatives for one slot, best fit for that day first, none already in the week.
export function swapOptions(pool, week, dayIdx, slot, client, n = 5) {
  const used = new Set(week.flatMap(d => [d.lunch, d.dinner]).filter(Boolean).map(r => String(r.id)));
  const other = week[dayIdx] && week[dayIdx][slot === 'lunch' ? 'dinner' : 'lunch'];
  return pool.filter(r => !used.has(String(r.id)))
    .map(r => ({ r, err: other ? dayError(nut(other).cal + nut(r).cal, nut(other).prot + nut(r).prot, client) : dayError(nut(r).cal * 2, nut(r).prot * 2, client) }))
    .sort((a, b) => (a.err - b.err) || byId(a.r, b.r))
    .slice(0, n)
    .map(x => x.r);
}

export function swapMeal(week, dayIdx, slot, recipe) {
  return week.map((d, i) => (i === dayIdx ? { ...d, [slot]: recipe } : d));
}

// "−12%" style difference vs target, rounded; 0 target never happens (validated).
export const pctDiff = (actual, target) => Math.round(((actual - target) / target) * 100);
