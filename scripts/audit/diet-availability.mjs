#!/usr/bin/env node
// SF-003 — availability and diversity of vegetarian/vegan plans (read-only).
//
//   node scripts/audit/diet-availability.mjs [--json] [--seeds 200] [--weeks 12]
//
// 1. Pool sizes under the fail-safe rule (public/js/diet-filter.js), using the
//    planner's main-meal guard (app.js NON_MAIN_MEAL) and the SEO generator's
//    guard (generate-content.mjs NON_MEAL_CATEGORIES).
// 2. Planner week generation with the vegetarian chip over N seeds — the real
//    smartPickWeek() (public/js/planner-core.js) with the 75-min weekday
//    ceiling and a seeded rand. Reports slot fill rate, distinct recipes and
//    countries per week; plus vegetarian combined with every other chip.
// 3. The REAL SEO plan generator over W consecutive MENU_WEEKs via
//    `PLAN_MEALS_ONLY=1 node scripts/generate-content.mjs` (writes nothing):
//    every vegetarian plan must be 14 distinct recipes, all eligible.
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { recipes } from '../../public/js/recipes.js';
import { recipesMeta } from '../../public/js/recipes-meta.js';
import { buildFilteredPool, isVegetarianEligible, isVeganEligible } from '../../public/js/diet-filter.js';
import { FILTER_DEFS, smartPickWeek } from '../../public/js/planner-core.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const APP_NON_MAIN = new Set(['Dessert', 'Snack', 'Salad', 'Breakfast', 'Appetizer', 'Side dish']);
export const GEN_NON_MAIN = new Set(['Dessert', 'Breakfast', 'Snack', 'Appetizer', 'Side dish']);
// Reporting only (PL-001 territory): free-text categories of newer recipes that
// the exact-match guards above do not recognise as non-main.
export const DESSERTLIKE_RE = /dessert|cake|pie|tart|bun|pudding|drink|cookie|biscuit|doughnut|pastry|sweet|custard|bread|pancake|snack|fritter|salad/i;

const MAIN_CATS = ['Main course', 'Main Course', 'Lunch', 'Dinner', 'Soup', 'Curry', 'Pasta', 'Pizza', 'Stew'];
export const isDessertLike = r => !MAIN_CATS.includes(r.category?.en) && DESSERTLIKE_RE.test(r.category?.en || '');
const tagsOf = r => recipesMeta[r.id]?.tags || [];
const withMeta = recipes.map(r => ({ ...r, tags: tagsOf(r), time: recipesMeta[r.id]?.time }));

function mulberry32(seed) {
  return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// The REAL planner picker (public/js/planner-core.js), driven by a seeded rand.
export const pickWeek = (pool, count, maxTimes, rand) => smartPickWeek(pool, count, maxTimes, rand);

// Planner pool for the given chips: diet constraint + app main-meal guard (as getGenerationPool()).
export function plannerPool(activeIds) {
  let pool = buildFilteredPool(withMeta, activeIds, FILTER_DEFS, r => r.tags);
  const mainOnly = pool.filter(r => !APP_NON_MAIN.has(r.category?.en || ''));
  if (mainOnly.length >= 2) pool = mainOnly;
  return pool;
}

const count = (arr, key) => arr.reduce((m, r) => { const k = key(r); m[k] = (m[k] || 0) + 1; return m; }, {});
const top = (m, n = 12) => Object.entries(m).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);

export function poolStats() {
  const veg = withMeta.filter(r => isVegetarianEligible(r.tags));
  const vegan = withMeta.filter(r => isVeganEligible(r.tags));
  const vegMainApp = veg.filter(r => !APP_NON_MAIN.has(r.category?.en || ''));
  const vegMainGen = veg.filter(r => !GEN_NON_MAIN.has(r.category?.en || ''));
  const dessertLikeInGen = vegMainGen.filter(isDessertLike);
  return {
    vegetarian: veg.length, vegan: vegan.length,
    vegetarianMainPlanner: vegMainApp.length, vegetarianMainSeo: vegMainGen.length,
    veganMainPlanner: vegan.filter(r => !APP_NON_MAIN.has(r.category?.en || '')).length,
    byCategory: top(count(veg, r => r.category?.en || '—'), 15),
    byCuisine: top(count(veg, r => r.origin?.en || '—'), 15),
    distinctCuisines: new Set(veg.map(r => r.origin?.en)).size,
    seoPoolDessertLike: dessertLikeInGen.map(r => `${r.id} ${r.name.en} (${r.category.en})`),
  };
}

export function simulatePlanner(seeds = 200) {
  const pool = plannerPool(['vegetarian']);
  const maxTimes = Array.from({ length: 14 }, (_, k) => (Math.floor(k / 2) + 1 >= 6 ? Infinity : 75));
  let filled = 0, slots = 0; const distinct = [], countries = [], dessertLike = [];
  let nonEligible = 0;
  for (let s = 1; s <= seeds; s++) {
    const week = pickWeek(pool, 14, maxTimes, mulberry32(s));
    slots += 14; filled += week.filter(Boolean).length;
    for (const r of week) if (r && !isVegetarianEligible(r.tags)) nonEligible++;
    distinct.push(new Set(week.filter(Boolean).map(r => r.id)).size);
    countries.push(new Set(week.filter(Boolean).map(r => r.origin?.en)).size);
    dessertLike.push(week.filter(r => r && isDessertLike(r)).length);
  }
  const avg = a => +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2);
  return { seeds, poolSize: pool.length, fillRate: +(filled / slots).toFixed(4), nonEligiblePicks: nonEligible,
    distinctPerWeek: { min: Math.min(...distinct), avg: avg(distinct) }, countriesPerWeek: { min: Math.min(...countries), avg: avg(countries) },
    dessertLikePerWeek: { avg: avg(dessertLike), max: Math.max(...dessertLike) } };
}

// Vegetarian combined with each other chip: how many recipes remain and how
// many of 14 slots a week can fill (the rest stay EMPTY — never relaxed).
export function combinedChips() {
  return FILTER_DEFS.filter(f => !['all', 'vegetarian', 'budget'].includes(f.id)).map(f => {
    const size = plannerPool(['vegetarian', f.id]).length;
    const prefOnly = withMeta.filter(r => f.test(r)).length;
    const both = withMeta.filter(r => f.test(r) && isVegetarianEligible(r.tags)).length;
    return { chip: f.id, poolSize: size, preferenceDropped: both < 2, slotsFilled: Math.min(14, size), emptySlots: Math.max(0, 14 - size), chipAlone: prefOnly };
  });
}

export function seoPlanForWeek(week) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/generate-content.mjs')], {
    cwd: ROOT, encoding: 'utf8', env: { ...process.env, MENU_WEEK: String(week), PLAN_MEALS_ONLY: '1' }, maxBuffer: 16 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`generator failed for week ${week}: ${(r.stderr || '').slice(-400)}`);
  const line = (r.stdout || '').split('\n').find(l => l.startsWith('PLAN_MEALS_JSON '));
  return JSON.parse(line.slice('PLAN_MEALS_JSON '.length));
}

export function simulateSeo(startWeek, weeks = 12) {
  const byId = new Map(withMeta.map(r => [r.id, r]));
  const rows = [];
  const all = new Set();
  for (let w = startWeek; w < startWeek + weeks; w++) {
    const v = seoPlanForWeek(w).vegetarian;
    const ids = [...v.lunchIds, ...v.dinnerIds];
    ids.forEach(id => all.add(id));
    rows.push({ week: w, slots: ids.length, distinct: new Set(ids).size,
      nonEligible: ids.filter(id => !isVegetarianEligible(byId.get(id)?.tags)).length,
      dessertLike: ids.filter(id => byId.get(id) && isDessertLike(byId.get(id))).length });
  }
  return { weeks: rows, distinctAcrossWeeks: all.size };
}

export function currentMenuWeek() {
  const s = new Date(Date.now() + 6 * 3600 * 1000);
  return Math.floor((Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate()) - Date.UTC(2024, 0, 1)) / (7 * 86400000));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? Number(args[i + 1]) : d; };
  const out = { pools: poolStats(), planner: simulatePlanner(opt('seeds', 200)), combined: combinedChips(), seo: simulateSeo(opt('start', currentMenuWeek()), opt('weeks', 12)) };
  if (args.includes('--json')) console.log(JSON.stringify(out, null, 2));
  else {
    console.log(`vegetarian ${out.pools.vegetarian} (planner mains ${out.pools.vegetarianMainPlanner}, SEO mains ${out.pools.vegetarianMainSeo}) · vegan ${out.pools.vegan}`);
    console.log(`planner: fill ${out.planner.fillRate * 100}% over ${out.planner.seeds} seeds, non-eligible picks ${out.planner.nonEligiblePicks}, distinct/week min ${out.planner.distinctPerWeek.min}, countries/week avg ${out.planner.countriesPerWeek.avg}`);
    console.log(`SEO vegetarian plan over ${out.seo.weeks.length} weeks: non-eligible ${out.seo.weeks.reduce((a, w) => a + w.nonEligible, 0)}, min distinct ${Math.min(...out.seo.weeks.map(w => w.distinct))}, dessert-like slots avg ${(out.seo.weeks.reduce((a, w) => a + w.dessertLike, 0) / out.seo.weeks.length).toFixed(1)}/14`);
  }
}
