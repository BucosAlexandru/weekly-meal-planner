// SF-003 review round 1: a week generated from a constrained pool smaller than
// 14 must CLEAR the slots it cannot fill — never keep the previous plan's
// recipes (which could be meat under the vegetarian chip). Behavioural test on
// the real planner code (public/js/planner-core.js) and real data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FILTER_DEFS, smartPickWeek, fillWeekSlots } from '../../public/js/planner-core.js';
import { buildFilteredPool, applyDietConstraints, isVegetarianEligible } from '../../public/js/diet-filter.js';
import budgetRecipes from '../../public/js/recipes-budget.js';
import { recipes } from '../../public/js/recipes.js';
import { recipesMeta } from '../../public/js/recipes-meta.js';

const withMeta = recipes.map(r => ({ ...r, tags: recipesMeta[r.id]?.tags || [], time: recipesMeta[r.id]?.time }));
const NON_MAIN = new Set(['Dessert', 'Snack', 'Salad', 'Breakfast', 'Appetizer', 'Side dish']);
const pool = ids => {
  let p = buildFilteredPool(withMeta, ids, FILTER_DEFS, r => r.tags);
  const main = p.filter(r => !NON_MAIN.has(r.category?.en || ''));
  return main.length >= 2 ? main : p;
};

test('vegetarian + quick: small pool, unfilled slots are cleared, nothing non-vegetarian remains', () => {
  const p = pool(['vegetarian', 'quick']);
  assert.ok(p.length > 0 && p.length < 14, `expected a short pool, got ${p.length}`);
  assert.ok(p.every(r => isVegetarianEligible(r.tags)));
  const stale = Array.from({ length: 14 }, (_, i) => ({ value: `Swedish Meatballs ${i}` }));
  const picks = smartPickWeek(p, 14, null);
  assert.equal(picks.filter(Boolean).length, p.length);
  fillWeekSlots(stale, picks, r => r.name.en);
  const names = new Set(p.map(r => r.name.en));
  assert.equal(stale.filter(s => s.value === '').length, 14 - p.length, 'unfilled slots emptied');
  assert.ok(stale.every(s => s.value === '' || names.has(s.value)), 'no stale or foreign recipe left');
});

test('vegetarian alone fills a full week from eligible recipes only', () => {
  const p = pool(['vegetarian']);
  const slots = Array.from({ length: 14 }, () => ({ value: 'Pho' }));
  fillWeekSlots(slots, smartPickWeek(p, 14, null), r => r.name.en);
  const ok = new Set(p.map(r => r.name.en));
  assert.ok(slots.every(s => ok.has(s.value)));
});

test('smartPickWeek is deterministic with a seeded rand and keeps distinct picks', () => {
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const p = pool(['vegetarian']);
  const a = smartPickWeek(p, 14, null, rand).map(r => r.id);
  seed = 7;
  const b = smartPickWeek(p, 14, null, rand).map(r => r.id);
  assert.deepEqual(a, b);
  assert.equal(new Set(a).size, 14);
});

// ── Owner checks after the scope widening (2026-10-15): combined chips, budget
// mode, unfilled slots and the regular generator, all on the real code. ──
const seeded = s => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
// Same weekday ceiling as app.js week mode (days 1-5: 75 min; weekend: none).
const MAX_TIMES = Array.from({ length: 14 }, (_, k) => (Math.floor(k / 2) + 1 >= 6 ? Infinity : 75));
const PREFS = FILTER_DEFS.map(f => f.id).filter(id => !['all', 'budget', 'vegetarian'].includes(id));
const runWeek = (p, seed) => {
  const slots = Array.from({ length: 14 }, (_, i) => ({ value: `Beef Stroganoff ${i}` }));
  fillWeekSlots(slots, smartPickWeek(p, 14, MAX_TIMES, seeded(seed)), r => r.name.en);
  return slots;
};

test('vegetarian combined with every other chip (and triples): 50 seeded weeks, only eligible picks, unfilled slots cleared', () => {
  const combos = [...PREFS.map(p => [p]), ['quick', 'asian'], ['pasta', 'med'], ['family', 'quick', 'med']];
  for (const prefs of combos) {
    const p = pool(['vegetarian', ...prefs]);
    assert.ok(p.length > 0, `vegetarian + ${prefs}: empty pool`);
    assert.ok(p.every(r => isVegetarianEligible(r.tags)), `vegetarian + ${prefs}: ineligible recipe in pool`);
    const ok = new Set(p.map(r => r.name.en));
    for (let seed = 1; seed <= 50; seed++) {
      const slots = runWeek(p, seed);
      assert.ok(slots.every(s => s.value === '' || ok.has(s.value)), `vegetarian + ${prefs}, seed ${seed}: foreign or stale recipe`);
      assert.equal(slots.filter(s => s.value === '').length, Math.max(0, 14 - p.length), `vegetarian + ${prefs}, seed ${seed}: unfilled count`);
    }
  }
});

test('meat-only preference with vegetarian: the preference is dropped, never the diet', () => {
  for (const pref of ['chicken', 'meat']) {
    const p = buildFilteredPool(withMeta, ['vegetarian', pref], FILTER_DEFS, r => r.tags);
    assert.deepEqual(p.map(r => r.id), withMeta.filter(r => isVegetarianEligible(r.tags)).map(r => r.id));
  }
});

test('budget mode + vegetarian: only labelled budget recipes, full distinct weeks', () => {
  const tagsOf = r => r.tags || [];
  const p = applyDietConstraints(budgetRecipes, ['vegetarian'], tagsOf);
  assert.ok(p.length >= 14, `budget vegetarian pool ${p.length}`);
  assert.ok(budgetRecipes.some(r => !isVegetarianEligible(tagsOf(r))), 'fixture: budget corpus has a non-vegetarian recipe');
  assert.ok(p.every(r => isVegetarianEligible(tagsOf(r))));
  for (let seed = 1; seed <= 50; seed++) {
    const picks = smartPickWeek(p, 14, MAX_TIMES, seeded(seed));
    assert.equal(new Set(picks.filter(Boolean).map(r => r.id)).size, 14, `seed ${seed}`);
    assert.ok(picks.every(r => r && isVegetarianEligible(tagsOf(r))), `seed ${seed}`);
  }
  // Without a diet chip the budget corpus is untouched (preference ids are ignored).
  assert.equal(applyDietConstraints(budgetRecipes, [], tagsOf).length, budgetRecipes.length);
  assert.equal(applyDietConstraints(budgetRecipes, ['quick'], tagsOf).length, budgetRecipes.length);
});

test('regular generator (no chips): full distinct weeks, weekday time ceiling, country cap, mixed diet', () => {
  const p = pool([]);
  assert.equal(buildFilteredPool(withMeta, [], FILTER_DEFS, r => r.tags).length, withMeta.length);
  let nonVeg = 0;
  for (let seed = 1; seed <= 50; seed++) {
    const picks = smartPickWeek(p, 14, MAX_TIMES, seeded(seed));
    assert.equal(new Set(picks.map(r => r?.id)).size, 14, `seed ${seed}: 14 distinct`);
    picks.forEach((r, k) => assert.ok(!(MAX_TIMES[k] !== Infinity && r.time > MAX_TIMES[k]), `seed ${seed}: slot ${k} over 75 min`));
    const perCountry = {};
    for (const r of picks) perCountry[r.origin?.en] = (perCountry[r.origin?.en] || 0) + 1;
    assert.ok(Object.values(perCountry).every(n => n <= 2), `seed ${seed}: country cap`);
    nonVeg += picks.filter(r => !isVegetarianEligible(r.tags)).length;
  }
  assert.ok(nonVeg > 0, 'the unconstrained generator still offers non-vegetarian recipes');
});

test('preference chips alone keep the legacy semantics (OR; fall back to the full corpus under 2 matches)', () => {
  for (const id of PREFS) {
    const def = FILTER_DEFS.find(f => f.id === id);
    const legacy = withMeta.filter(def.test);
    const expected = legacy.length >= 2 ? legacy : withMeta;
    assert.deepEqual(buildFilteredPool(withMeta, [id], FILTER_DEFS, r => r.tags).map(r => r.id), expected.map(r => r.id), id);
  }
  const union = withMeta.filter(r => ['quick', 'asian'].some(id => FILTER_DEFS.find(f => f.id === id).test(r)));
  assert.deepEqual(buildFilteredPool(withMeta, ['quick', 'asian'], FILTER_DEFS, r => r.tags).map(r => r.id), union.map(r => r.id));
});
