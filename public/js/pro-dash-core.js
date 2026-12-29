// public/js/pro-dash-core.js — the pure part of the Pro dashboards (plan V3
// phase F, packages F2–F5): the professional's page (/cont/pro/) and the
// client's page (/cont/specialist/). No DOM, no network: tested in Node
// (tests/account/pro-dash-ui.test.mjs) and shared with the API's validation
// (api/_lib/proClients.js).
//
// Nutrition (decision Q4): every value here comes from the recipes' PILOT
// nutrition data, which is not verified. The pages must show each one as
// "≈ … estimated, unverified"; `approx()` is the only way they print a value.
// Targets are for LUNCH + DINNER of one day, as in the /pro/ prototype
// (PR-001): no invented split of a daily total.
import { HARD_DIETS } from './diet-filter.js';
import { proPool, dayError, LIMITS } from './pro.js';
import { isoDate } from './household-core.js';
import { MAX_COMPONENTS, REF_RE } from './pro-catalog-core.js';

export const CATEGORIES = Object.freeze(['targets', 'restrictions', 'training_days', 'feedback', 'adherence']);
/** What an invitation asks by default (the professional may untick any). */
export const REQUEST_DEFAULT = Object.freeze({
  dietitian: Object.freeze(['targets', 'restrictions', 'feedback', 'adherence']),
  nutritionist: Object.freeze(['targets', 'restrictions', 'feedback', 'adherence']),
  trainer: Object.freeze(['targets', 'training_days', 'adherence', 'feedback']),
});
export const TARGET_LIMITS = Object.freeze({ kcal: LIMITS.kcal, protein: LIMITS.protein });
export const DIETS = HARD_DIETS;
export const INVITE_DAYS = 7;
export const SLOTS = Object.freeze([1, 2, 3, 4, 5, 6, 7].flatMap(d => [`d${d}l`, `d${d}c`]));
export const FOLLOW_UP_DAYS = 4;       // trainer: "has not opened the plan for N days"
const SLOT_RE = /^d[1-7][lc]$/;

export const isTrainer = profession => profession === 'trainer';
// V3-P2: what the page shows follows the verified occupations and what they allow
// (`pro.occupations`, `pro.allows` from the server), not one profession. Without
// them (V3-P2 not installed, or a profile from before it) the profession decides.
const MOVEMENT = ['fitness', 'sport', 'wellness', 'rehab'];
const NOT_MOVEMENT = ['health_coach', 'holistic_nutrition_practitioner', 'naturopath'];   // wellness, but clients, not athletes
/** The training view (athletes, training / rest days): every verified occupation is about movement. */
export const trainerView = pro => (Array.isArray(pro?.occupations) && pro.occupations.length
  ? allowsCat(pro, 'training_days') && pro.occupations.every(o => MOVEMENT.includes(o.domain) && !NOT_MOVEMENT.includes(o.occupation)) : isTrainer(pro?.profession));
/** May this professional ask for this category at all (their tier)? */
export const allowsCat = (pro, cat) => !Array.isArray(pro?.allows) || pro.allows.includes(cat);
/** What an invitation asks by default, never more than the tier allows. */
export const requestDefault = pro => (!allowsCat(pro, 'targets') ? CATEGORIES : trainerView(pro) ? REQUEST_DEFAULT.trainer : REQUEST_DEFAULT.dietitian).filter(c => allowsCat(pro, c));
export const proInviteLink = (origin, token, lang) => `${origin}/cont/specialist/?lang=${encodeURIComponent(lang)}#i=${token}`;
/** The finished menu of one week, on screen and as PDF (/cont/plan/, pro-plan-doc.js). */
export const planDocHref = (L, { id, week, pro = false }) => `/cont/plan/?lang=${encodeURIComponent(L)}&id=${encodeURIComponent(id)}&week=${encodeURIComponent(week)}${pro ? '&as=pro' : ''}`;
export const dayOf = slot => Number(slot[1]);
export const mealOf = slot => (slot[2] === 'l' ? 'lunch' : 'dinner');

/** The plan payload the API and the database accept (same rules as pc_valid_meals). */
export function mealsPayloadValid(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return false;
  const keys = Object.keys(m);
  if (keys.length > SLOTS.length) return false;
  for (const k of keys) {
    const v = m[k];
    if (!SLOT_RE.test(k) || !v || typeof v !== 'object' || Array.isArray(v)) return false;
    if (Object.keys(v).some(x => !['ref', 'label', 'kcal', 'protein', 'items'].includes(x))) return false;
    if (typeof v.ref !== 'string' || v.ref.length < 1 || v.ref.length > 64) return false;
    if (typeof v.label !== 'string' || v.label.length < 1 || v.label.length > 120 || /[<>]/.test(v.label)) return false;
    // V3-CAT1: a catalogue meal lists its parts; a plain meal can never pass for one
    if (v.items !== undefined) {
      if (!Array.isArray(v.items) || !v.items.length || v.items.length > MAX_COMPONENTS) return false;
      if (v.items.some(x => !x || typeof x !== 'object' || Object.keys(x).some(y => y !== 'ref' && y !== 'qty') || typeof x.ref !== 'string' || !REF_RE.test(x.ref) || typeof x.qty !== 'number' || !(x.qty >= 0.1 && x.qty <= 2000))) return false;
    } else if (/^cat:|@v\d+$/.test(v.ref)) return false;
    for (const [f, max] of [['kcal', 3000], ['protein', 300]]) {
      if (v[f] === undefined || v[f] === null) continue;
      if (!Number.isInteger(v[f]) || v[f] < 0 || v[f] > max) return false;
    }
  }
  return true;
}

// ── nutrition (always estimated) ────────────────────────────────────────────
const nut = r => (r && r.nutrition) || {};
/** One plan meal from a recipe: id, name in the page language, estimated values per serving. */
export function mealFromRecipe(r, nameOf) {
  const n = nut(r);
  return {
    ref: String(r.id),
    label: String(nameOf(r) || r.id).replace(/[<>]/g, '').slice(0, 120),
    kcal: Number.isFinite(n.cal) ? Math.max(0, Math.min(3000, Math.round(n.cal))) : null,
    protein: Number.isFinite(n.prot) ? Math.max(0, Math.min(300, Math.round(n.prot))) : null,
  };
}

/** Totals of one day of a plan; `unknown` counts meals with no value. */
export function dayTotals(meals, day) {
  const ms = ['l', 'c'].map(x => meals?.[`d${day}${x}`]).filter(Boolean);
  return {
    count: ms.length,
    kcal: ms.reduce((s, m) => s + (Number.isFinite(m.kcal) ? m.kcal : 0), 0),
    protein: ms.reduce((s, m) => s + (Number.isFinite(m.protein) ? m.protein : 0), 0),
    unknown: ms.filter(m => !Number.isFinite(m.kcal) || !Number.isFinite(m.protein)).length,
  };
}
/** Signed percent difference, rounded; null when there is nothing to compare. */
export function deviation(actual, target) {
  if (!Number.isFinite(actual) || !Number.isFinite(target) || target <= 0) return null;
  return Math.round(((actual - target) / target) * 100);
}
/** "≈ 1 764": the ONLY way a page prints a nutrition value (Q4). */
export function approx(n, locale) {
  if (!Number.isFinite(n)) return '≈ —';
  let s;
  try { s = Math.round(n).toLocaleString(locale); } catch (_) { s = String(Math.round(n)); }
  return `≈ ${s}`;
}
export const signedPct = d => (d === null ? '—' : `≈ ${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d)}%`);

/** The target of one day: training-day targets on 'T', rest-day targets on 'R' (when set). */
export function targetFor(targets, dayType) {
  if (!targets || !Number.isFinite(targets.kcal) || !Number.isFinite(targets.protein)) return null;
  if (dayType === 'R' && Number.isFinite(targets.rest_kcal) && Number.isFinite(targets.rest_protein)) {
    return { kcal: targets.rest_kcal, protein: targets.rest_protein };
  }
  return { kcal: targets.kcal, protein: targets.protein };
}
/** 'TRTRTRR' from training days [1, 3, 5]; null when none are known. */
export function dayTypesFrom(days) {
  if (!Array.isArray(days) || !days.length) return null;
  return [1, 2, 3, 4, 5, 6, 7].map(d => (days.includes(d) ? 'T' : 'R')).join('');
}
/** The mean deviation of the planned days from their targets (kcal), or null. */
export function meanDeviation(meals, targets, dayTypes) {
  const ds = [];
  for (let d = 1; d <= 7; d++) {
    const t = dayTotals(meals, d);
    const tg = targetFor(targets, dayTypes ? dayTypes[d - 1] : 'T');
    if (t.count && !t.unknown && tg) ds.push(deviation(t.kcal, tg.kcal));
  }
  return ds.length ? Math.round(ds.reduce((a, b) => a + b, 0) / ds.length) : null;
}

// ── the plan generator: /pro/ PR-001, with a target per day (CA-4.7) ─────────
const byId = (a, b) => String(a.id).localeCompare(String(b.id), 'en', { numeric: true });
function bestFor(pool, used, target, fixed) {
  let best = null, bestErr = Infinity;
  for (const r of pool) {
    if (used.has(String(r.id))) continue;
    const err = fixed
      ? dayError(nut(fixed).cal + nut(r).cal, nut(fixed).prot + nut(r).prot, target)
      : dayError(nut(r).cal * 2, nut(r).prot * 2, target);
    if (err < bestErr - 1e-9) { best = r; bestErr = err; }
  }
  return best;
}
/**
 * V3-P2, tier "general": no targets exist, so none are used or guessed. 14 recipes
 * spread over the whole pool, two of one day never from the same country when
 * possible; another week starts elsewhere. Deterministic; nothing repeats.
 */
function freePlan(pool, week, nameOf) {
  const meals = {};
  const used = new Set();
  const n = pool.length;
  const start = n ? [...String(week)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 7) % n : 0;
  const step = Math.max(1, Math.floor(n / SLOTS.length));
  SLOTS.forEach((slot, i) => {
    const other = slot[2] === 'c' ? pool.find(r => String(r.id) === meals[`d${slot[1]}l`]?.ref) : null;
    const order = pool.map((_, k) => pool[(start + i * step + k) % n]).filter(r => !used.has(String(r.id)));
    const r = order.find(x => !other || String(x.origin?.en || x.origin || '') !== String(other.origin?.en || other.origin || '')) || order[0];
    if (!r) return;
    used.add(String(r.id)); meals[slot] = mealFromRecipe(r, nameOf);
  });
  return { meals, empty: SLOTS.length - used.size, pool: n, noTargets: false };
}
/**
 * 7 days × lunch + dinner from the recipes that pass the client's restrictions
 * (never relaxed: too few recipes ⇒ empty meals, said out loud). Each day aims
 * at its own target (training / rest). Deterministic; every recipe once a week.
 */
export function generatePlan(recipes, { targets, diets = [], dayTypes = null, free = false, week = '' }, nameOf) {
  const pool = proPool(recipes, { diets }).slice().sort(byId);
  if (free) return freePlan(pool, week, nameOf);
  const used = new Set();
  const meals = {};
  let empty = 0;
  for (let d = 1; d <= 7; d++) {
    const target = targetFor(targets, dayTypes ? dayTypes[d - 1] : 'T');
    if (!target) return { meals: {}, empty: 14, pool: pool.length, noTargets: true };
    const lunch = bestFor(pool, used, target, null);
    if (lunch) used.add(String(lunch.id));
    const dinner = lunch ? bestFor(pool, used, target, lunch) : null;
    if (dinner) used.add(String(dinner.id));
    if (lunch) meals[`d${d}l`] = mealFromRecipe(lunch, nameOf); else empty++;
    if (dinner) meals[`d${d}c`] = mealFromRecipe(dinner, nameOf); else empty++;
  }
  return { meals, empty, pool: pool.length, noTargets: false };
}
/** Alternatives for one meal: best fit for that day first, none already in the week. */
export function swapChoices(recipes, { targets, diets = [], dayTypes = null }, meals, slot, n = 5) {
  const pool = proPool(recipes, { diets });
  const used = new Set(Object.values(meals || {}).map(m => m.ref));
  const d = dayOf(slot);
  const target = targetFor(targets, dayTypes ? dayTypes[d - 1] : 'T');
  const other = meals?.[`d${d}${slot[2] === 'l' ? 'c' : 'l'}`];
  const fit = r => {
    const ok = other && Number.isFinite(other.kcal) && Number.isFinite(other.protein);
    return ok ? dayError(other.kcal + nut(r).cal, other.protein + nut(r).prot, target) : dayError(nut(r).cal * 2, nut(r).prot * 2, target);
  };
  if (!target) { // no target to fit: a different part of the list for each meal
    const free = pool.filter(r => !used.has(String(r.id))).sort(byId);
    const step = Math.max(1, Math.floor(free.length / n));
    return Array.from({ length: Math.min(n, free.length) }, (_, i) => free[(SLOTS.indexOf(slot) + i * step) % free.length]);
  }
  return pool.filter(r => !used.has(String(r.id))).map(r => ({ r, e: fit(r) }))
    .sort((a, b) => (a.e - b.e) || byId(a.r, b.r)).slice(0, n).map(x => x.r);
}

// ── adherence and the dashboard figures ─────────────────────────────────────
export const adherencePct = a => (a && a.planned > 0 ? Math.round((a.cooked / a.planned) * 100) : null);
const isoDow = now => ((now.getDay() + 6) % 7) + 1;
const daysSince = (iso, now) => (iso ? Math.floor((now.getTime() - Date.parse(iso)) / 86400000) : null);

/** Is a plan waiting for the professional: a draft never published, or changed since publishing. */
export const needsReview = c => !!(c.plan && c.plan.has_draft && (!c.plan.published_at || c.plan.changed));

/** The figures at the top of the professional's dashboard (pure; tested). */
export function homeStats(home, now = new Date()) {
  const clients = home?.clients || [];
  const invites = (home?.invites || []).filter(i => !i.expired);
  const lastWeek = clients.map(c => (c.adherence ? c.adherence[0] : null)).filter(a => a && a.planned > 0);
  const planned = lastWeek.reduce((s, a) => s + a.planned, 0);
  const cooked = lastWeek.reduce((s, a) => s + a.cooked, 0);
  const today = isoDow(now);
  const followUp = clients.filter(c => c.adherence && c.plan?.published_at && (() => {
    const n = daysSince(c.seen_at, now);
    return n === null || n >= FOLLOW_UP_DAYS;
  })()).map(c => ({ id: c.id, label: c.label, days: daysSince(c.seen_at, now) }));
  return {
    active: clients.length,
    pending: invites.length,
    review: clients.filter(needsReview).map(c => c.label),
    feedbackNew: clients.reduce((s, c) => s + (c.feedback_new || 0), 0),
    feedbackFrom: clients.filter(c => c.feedback_new > 0).length,
    cookedPct: planned ? Math.round((cooked / planned) * 100) : null,
    sharing: lastWeek.length,
    trainingToday: clients.filter(c => Array.isArray(c.training_days) && c.training_days.includes(today)).length,
    withTraining: clients.filter(c => Array.isArray(c.training_days)).length,
    followUp,
  };
}

/** The Monday-to-Sunday dates of a week, for the day headings. */
export function weekDays(mondayIso) {
  const [y, m, d] = mondayIso.split('-').map(Number);
  return [0, 1, 2, 3, 4, 5, 6].map(i => isoDate(new Date(y, m - 1, d + i)));
}
/** Can the client mark this meal yet (its day has come, local date)? */
export const markable = (mondayIso, slot, now = new Date()) => weekDays(mondayIso)[dayOf(slot) - 1] <= isoDate(now);
