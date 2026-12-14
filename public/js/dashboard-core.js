// public/js/dashboard-core.js — V3 user dashboard (spec stage 2 C2, plan D4;
// mockup docs/mockups/v3/dashboard-utilizator.html, approved 10.12.2026).
// Pure and DOM-free, so every number the dashboard shows is testable in Node
// (tests/account/dashboard-core.test.mjs). It reads ONLY what the planner
// already keeps in this browser ('mp:plan', 'mp:plan-history', 'mp:ratings',
// 'mp:household'); nothing here is sent anywhere. Sync across devices is a
// later package (D3); until then the page says the data is from this device.
//
// Plan slots: d1l..d7c, day 1 = Monday (planner convention, plan-history.js).
import { findRecipeByStoredRef, displayTags } from './recipe-lookup.js';
import { SLOT_IDS, weekKey, weekRange, filledCount } from './plan-history.js';
import { scaledCost, recipeFactor } from './household.js';

export const RON_PER_EUR = 4.97;   // same rate as the planner (app.js formatCost)
export const RECIPE_SEG = {        // must match generate-content.mjs RECIPE_LANG
  ro: 'retete', en: 'recipes', es: 'recetas', fr: 'recettes', de: 'rezepte',
  pt: 'receitas', ru: 'retsepty', ar: 'wasafat', zh: 'shipu', ja: 'reshipi',
  ko: 'recipes', hi: 'recipes', tr: 'tarifler', it: 'ricette',
};

/** Day of the plan for a date: 1 = Monday … 7 = Sunday (local time). */
export const dayOfWeek = (date = new Date()) => ((date.getDay() + 6) % 7) + 1;

/** 'mp:plan' text → slot map (only valid, non-empty slots); never throws. */
export function parsePlan(text) {
  let data = null;
  try { data = JSON.parse(text || 'null'); } catch (_) { return {}; }
  if (!data || data.v !== 1 || !data.slots || typeof data.slots !== 'object') return {};
  const out = {};
  for (const id of SLOT_IDS) {
    const s = data.slots[id];
    if (s && typeof s === 'object' && (s.en || s.raw || s.recipeId != null)) out[id] = s;
  }
  return out;
}

/** Recipe name in the page language (same fallback as the planner). */
export const recipeName = (r, lang) => (r && r.name && (r.name[lang] || r.name.en || r.name.ro)) || '';

/** Same slug rule as scripts/generate-content.mjs (recipe pages). */
export const slugOf = name => String(name || '').toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');

/** Static recipe page of a main recipe, or null (budget recipes have no page). */
export function recipeHref(r, lang) {
  if (!r || typeof r.id !== 'number') return null;
  const base = r.name?.en || r.name?.ro;
  if (!base) return null;
  return `/${lang}/${RECIPE_SEG[lang] || 'recipes'}/${slugOf(base)}/`;
}

/** Cost of one recipe for this household (RON), as the planner computes it. */
export const recipeCostRon = (r, household) => (r && r.costRon != null ? scaledCost(r.costRon, household, r.servings) : 0);

/** RON → the planner's display: RON for ro, € elsewhere (rounded). */
export function money(ron, lang) {
  return lang === 'ro' ? { amount: Math.round(ron), cur: 'RON' } : { amount: Math.round(ron / RON_PER_EUR), cur: 'EUR' };
}

/** Resolve every slot to { id, day, meal, slot, recipe|null, text }. */
export function resolveWeek(slots, corpus, lang) {
  return SLOT_IDS.map(id => {
    const s = slots[id] || null;
    const recipe = s ? findRecipeByStoredRef(s, corpus, { strictId: true }) : null;
    const text = recipe ? recipeName(recipe, lang) : (s && typeof s.raw === 'string' ? s.raw.trim() : '');
    return { id, day: Number(id[1]), meal: id[2] === 'l' ? 'lunch' : 'dinner', slot: s, recipe, text };
  });
}

/**
 * Week numbers for the four KPI tiles.
 * - planned: filled slots of 14;
 * - avgTime: mean minutes over recipes that have a time (null when none);
 * - costRon: sum of known recipe costs for the household (estimate);
 * - unpriced: filled slots without a known cost (the total is then a floor).
 */
export function weekStats(week, household) {
  const filled = week.filter(w => w.slot);
  const timed = filled.filter(w => w.recipe && Number.isFinite(w.recipe.time) && w.recipe.time > 0);
  const priced = filled.filter(w => w.recipe && w.recipe.costRon != null);
  return {
    planned: filled.length,
    total: SLOT_IDS.length,
    avgTime: timed.length ? Math.round(timed.reduce((a, w) => a + w.recipe.time, 0) / timed.length) : null,
    costRon: priced.reduce((a, w) => a + recipeCostRon(w.recipe, household), 0),
    unpriced: filled.length - priced.length,
  };
}

/**
 * Budget comparison, only when it is honest: the profile has a weekly budget
 * in the same currency the dashboard shows, every planned meal has a cost
 * and at least one meal is planned. Otherwise null (no bar, no claim).
 */
export function budgetUse(stats, profile, lang) {
  const budget = Number(profile?.weekly_budget);
  if (!Number.isFinite(budget) || budget <= 0 || !stats.planned || stats.unpriced) return null;
  const shown = money(stats.costRon, lang);
  if (String(profile.budget_currency || '').toUpperCase() !== shown.cur) return null;
  return { spent: shown.amount, budget, cur: shown.cur, pct: Math.min(100, Math.round((shown.amount / budget) * 100)), over: shown.amount > budget };
}

/**
 * Past recipes of this week (days before today) not yet rated and not marked
 * "I didn't cook it", unique, oldest first.
 */
export function toRate(week, today, ratings, skipped = new Set()) {
  const seen = new Set();
  const out = [];
  for (const w of week) {
    if (w.day >= today || !w.recipe) continue;
    const key = String(w.recipe.id);
    if (seen.has(key)) continue;
    seen.add(key);
    if ((!ratings || !ratings[key]) && !skipped.has(key)) out.push(w.recipe);
  }
  return out;
}

// "I didn't cook it" (mockup: „N-am gătit-o”): kept in this browser for the
// current week only, so the same recipe can be rated in another week.
export const SKIP_KEY = 'mp:dash-skip';
const SKIP_MAX = 50;
/** Recipe ids skipped in `weekKeyStr` (other weeks are ignored). */
export function parseSkips(text, weekKeyStr) {
  let o = null;
  try { o = JSON.parse(text || 'null'); } catch (_) { return new Set(); }
  if (!o || o.week !== weekKeyStr || !Array.isArray(o.ids)) return new Set();
  return new Set(o.ids.filter(x => typeof x === 'string' && x.length > 0 && x.length <= 64).slice(0, SKIP_MAX));
}
/** Storage text after skipping `id` in `weekKeyStr` (a new week starts empty). */
export function addSkip(text, weekKeyStr, id) {
  const ids = [...parseSkips(text, weekKeyStr)];
  const k = String(id);
  if (k && k.length <= 64 && !ids.includes(k)) ids.push(k);
  return JSON.stringify({ week: weekKeyStr, ids: ids.slice(-SKIP_MAX) });
}

/** Tags safe to show (no unverified claims), at most `max`. */
export const safeTags = (r, max = 2) => displayTags((r && r.tags) || []).slice(0, max);

/**
 * Past weeks from 'mp:plan-history' for "Ultimele meniuri": not the current
 * week, newest first, with meal count and the mean of the user's own stars
 * over rated recipes of that week (null when none rated).
 */
export function recentWeeks(history, corpus, ratings, now = new Date(), max = 3) {
  const current = weekKey(now);
  return (history || []).filter(w => w && w.week !== current).slice(0, max).map(w => {
    const stars = [];
    for (const id of SLOT_IDS) {
      const s = w.slots && w.slots[id];
      if (!s) continue;
      const r = findRecipeByStoredRef(s, corpus, { strictId: true });
      const v = r && ratings ? Number(ratings[String(r.id)]) : 0;
      if (v >= 1 && v <= 5) stars.push(v);
    }
    const range = weekRange(w.week);
    return { week: w.week, from: range.start, to: range.end, meals: filledCount(w.slots), stars: stars.length ? Math.round((stars.reduce((a, b) => a + b, 0) / stars.length) * 10) / 10 : null };
  });
}

/** Distinct recipes of the week (for the shopping-list card), in plan order. */
export function weekRecipes(week) {
  const seen = new Set();
  return week.filter(w => w.recipe && !seen.has(String(w.recipe.id)) && seen.add(String(w.recipe.id))).map(w => w.recipe);
}

/**
 * Ingredient pairs for the shopping-list engine, built exactly like the
 * planner (app.js, Hybrid-B): one entry per ingredient line of every planned
 * meal (a recipe planned twice counts twice), EN drives the math, the page
 * language supplies the label, the household factor scales quantities.
 */
export function shoppingPairs(week, lang, household) {
  const out = [];
  for (const w of week) {
    const r = w.recipe;
    if (!r) continue;
    const en = r.ingredients?.en || r.ingredients?.ro || [];
    const loc = r.ingredients?.[lang] || en;
    const factor = recipeFactor(household, r.servings);
    en.forEach((line, i) => out.push({ en: line, loc: loc[i] != null ? loc[i] : line, factor }));
  }
  return out;
}

/** Budget recipes carry no meta: same defaults as the planner (app.js ensureBudgetRecipes). */
export function withBudgetDefaults(r) {
  if (!r || typeof r !== 'object') return r;
  if (!r.time) r.time = Math.max(20, Math.min(40, (r.ingredients?.ro?.length || 5) * 4));
  if (!r.costRon) r.costRon = 12;
  if (!r.tags) r.tags = ['budget'];
  else if (!r.tags.includes('budget')) r.tags.push('budget');
  return r;
}

/** True when any slot points to a budget recipe (recipes-budget.js must be loaded). */
export const needsBudget = slots => Object.values(slots || {}).some(s => /^budget_/.test(String(s?.recipeId ?? '')));

/** Monday..Sunday dates of the week that contains `date` (local). */
export function weekDates(date = new Date()) {
  const r = weekRange(weekKey(date));
  return Array.from({ length: 7 }, (_, i) => new Date(r.start.getFullYear(), r.start.getMonth(), r.start.getDate() + i));
}
