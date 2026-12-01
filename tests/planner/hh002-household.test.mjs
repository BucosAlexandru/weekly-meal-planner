// HH-002 (owner decisions D3 + 2026-11-30): household size 1..8 only, free
// for everyone, default "as in the recipe" (nothing changes until chosen).
// Pure logic in household.js; quantity scaling in shopping-list.js tested on
// the real engine and real recipes; app.js wiring checked structurally.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { HOUSEHOLD_KEY, HOUSEHOLD_MIN, HOUSEHOLD_MAX, HOUSEHOLD_START, parseHousehold, stepHousehold, canStep,
  recipeFactor, scaledCost } from '../../public/js/household.js';
import { buildShoppingFromRawIngredients } from '../../public/js/shopping-list.js';
import { recipes } from '../../public/js/recipes.js';
import { BUDGET_RECIPES } from '../../public/js/recipes-budget.js';
import { i18n } from '../../public/js/i18n.js';

const APP = fs.readFileSync(new URL('../../public/js/app.js', import.meta.url), 'utf8');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const flat = groups => Object.fromEntries(groups.flatMap(g => g.items.map(it => [it.name, it.qty || ''])));

test('stored value: 1..8 or "as in the recipe" (null)', () => {
  assert.equal(HOUSEHOLD_KEY, 'mp:household');
  assert.deepEqual([HOUSEHOLD_MIN, HOUSEHOLD_MAX, HOUSEHOLD_START], [1, 8, 4]);
  for (const n of [1, 4, 8]) assert.equal(parseHousehold(String(n)), n);
  for (const bad of [null, undefined, '', '0', '9', '-2', '2.5', 'abc', '4x']) assert.equal(parseHousehold(bad), null, String(bad));
});

test('stepper: from "as in the recipe" only + acts (→ 4); limits 1 and 8', () => {
  assert.equal(stepHousehold(null, 1), 4);
  assert.equal(stepHousehold(null, -1), null);
  assert.equal(canStep(null, -1), false);
  assert.equal(canStep(null, 1), true);
  assert.equal(stepHousehold(4, 1), 5);
  assert.equal(stepHousehold(2, -1), 1);
  assert.equal(stepHousehold(1, -1), 1);
  assert.equal(stepHousehold(8, 1), 8);
  assert.equal(canStep(1, -1), false);
  assert.equal(canStep(8, 1), false);
  assert.equal(canStep(5, 1) && canStep(5, -1), true);
});

test('factor = people / that recipe\'s servings; 1 while no size is chosen', () => {
  assert.equal(recipeFactor(null, 4), 1);
  assert.equal(recipeFactor(null, 12), 1);
  assert.equal(recipeFactor(2, 4), 0.5);
  assert.equal(recipeFactor(4, 2), 2);
  assert.equal(recipeFactor(6, 12), 0.5);
  assert.equal(recipeFactor(4, undefined), 1, 'missing servings → 4');
  assert.equal(recipeFactor(4, 0), 1);
  assert.equal(scaledCost(20, null, 4), 20);
  assert.equal(scaledCost(20, 8, 4), 40);
  assert.equal(scaledCost(15, 1, 4), 4); // rounded RON
  assert.equal(scaledCost(0, 8, 4), 0);
  assert.equal(scaledCost(undefined, 8, 4), 0);
});

test('shopping list: no factor (or 1) gives exactly today\'s list, for a whole real week', () => {
  const week = recipes.slice(0, 14);
  const pairs = week.flatMap(r => (r.ingredients.en || []).map((en, i) => ({ en, loc: r.ingredients.ro?.[i] ?? en })));
  const today = buildShoppingFromRawIngredients(pairs, 'ro');
  assert.deepEqual(buildShoppingFromRawIngredients(pairs.map(p => ({ ...p, factor: 1 })), 'ro'), today);
  assert.deepEqual(buildShoppingFromRawIngredients(pairs.map(p => ({ ...p, factor: recipeFactor(null, 4) })), 'ro'), today);
  assert.deepEqual(buildShoppingFromRawIngredients(pairs.map(p => ({ ...p, factor: 'x' })), 'ro'), today, 'junk factor ignored');
});

test('shopping list scales masses and volumes, and rounds counted items UP to whole units', () => {
  // loc = en so the labels are the English names (the label comes from loc)
  const pairs = f => ['600 g chicken breast', '500 ml milk', '5 cloves garlic', '3 large tomatoes']
    .map(en => ({ en, loc: en, factor: f }));
  const base = flat(buildShoppingFromRawIngredients(pairs(1), 'en'));
  const x2 = flat(buildShoppingFromRawIngredients(pairs(2), 'en'));
  const half = flat(buildShoppingFromRawIngredients(pairs(0.5), 'en'));
  const key = k => Object.keys(base).find(n => n.toLowerCase().includes(k));
  assert.equal(base[key('chicken')], '600 g');
  assert.equal(x2[key('chicken')], '1.2 kg');
  assert.equal(half[key('chicken')], '300 g');
  assert.equal(x2[key('milk')], '1 L');
  assert.equal(half[key('milk')], '250 ml');
  assert.equal(base[key('garlic')], '5');
  assert.equal(x2[key('garlic')], '10');
  assert.equal(half[key('garlic')], '3', '2.5 cloves → 3, never half a unit');
  assert.equal(base[key('tomato')], '3 large');
  assert.equal(half[key('tomato')], '2 large', '1.5 large → 2 large');
});

test('real recipes: a 4-serving and a 2-serving budget recipe scale to the same household', () => {
  const r4 = recipes.find(r => r.servings === 4 && (r.ingredients.en || []).some(s => /\b\d+\s*g\b/.test(s)));
  const b2 = BUDGET_RECIPES.find(r => r.servings === 2 && (r.ingredients.en || []).some(s => /\b\d+\s*g\b/.test(s)));
  assert.ok(r4 && b2, 'fixtures exist');
  assert.equal(recipeFactor(4, r4.servings), 1);
  assert.equal(recipeFactor(4, b2.servings), 2);
  const pairs = (r, factor) => (r.ingredients.en || []).map(en => ({ en, loc: en, ...(factor == null ? {} : { factor }) }));
  assert.deepEqual(buildShoppingFromRawIngredients(pairs(r4, recipeFactor(4, r4.servings)), 'en'),
    buildShoppingFromRawIngredients(pairs(r4), 'en'), '4 people from a 4-serving recipe = unchanged');
  assert.notDeepEqual(buildShoppingFromRawIngredients(pairs(b2, recipeFactor(4, b2.servings)), 'en'),
    buildShoppingFromRawIngredients(pairs(b2), 'en'), '4 people from a 2-serving recipe = more');
});

test('app.js: list, costs and PDF follow the household; control in the planner bar; local only; no Premium gate', () => {
  assert.match(APP, /from '\.\/household\.js'/);
  assert.match(APP, /const hhCost = rec => \(rec \? scaledCost\(rec\.costRon, _household, rec\.servings\) : 0\);/);
  // on-page list + PDF list carry the factor
  assert.equal((APP.match(/ingredientPairs\.push\(\{ en, loc: locArr\[i\] != null \? locArr\[i\] : en, factor \}\)/g) || []).length, 2);
  assert.doesNotMatch(APP, /ingredientPairs\.push\(\{ en, loc: locArr\[i\] != null \? locArr\[i\] : en \}\)/, 'no unscaled list left');
  // costs: overview/day, shopping total, PDF meal + day cost
  assert.match(APP, /const c = hhCost\(rec\);[^\n]*\n\s*if \(c\) \{ dayCost \+= c; totalCost \+= c; \}/);
  assert.match(APP, /totalCost \+= hhCost\(rec\);/);
  assert.match(APP, /cost: r\?\.costRon \? fmtCost\(hhCost\(r\)\) : null,/);
  assert.match(APP, /return hhCost\(r\); \/\/ HH-002/);
  // PDF title carries the household size (mockup approval)
  assert.match(APP, /title: {5}\(lcStrings\.title \|\| 'Weekly Meal Plan'\) \+ \(_household != null \? ` · \$\{t\('hh\.summary'\)/);
  // control rendered with the planner, in #auto-menu-bar, text nodes only
  const render = APP.slice(APP.indexOf('function renderTable()'), APP.indexOf('function ensurePlanCardsContainer()'));
  assert.match(render, /renderHouseholdControl\(\);/);
  const ctl = APP.slice(APP.indexOf('function renderHouseholdControl()'), APP.indexOf('function setHousehold('));
  assert.match(ctl, /getElementById\('auto-menu-bar'\)/);
  assert.doesNotMatch(ctl, /innerHTML/);
  // stored locally, never sent, never gated
  const set = APP.slice(APP.indexOf('function setHousehold('), APP.indexOf('function setHousehold(') + 600);
  assert.match(set, /localStorage\.setItem\(HOUSEHOLD_KEY, String\(_household\)\)/);
  assert.match(set, /updateShoppingList\(\);/);
  assert.doesNotMatch(ctl + set, /isPremium|hasUnlimited|premium/i, 'free for everyone (owner 2026-11-30)');
  // default: nothing stored → null → factor 1
  assert.match(APP, /let _household = null;\n\s*try \{ _household = parseHousehold\(localStorage\.getItem\(HOUSEHOLD_KEY\)\); \}/);
});

test('new strings exist in all 14 languages, with their placeholders', () => {
  const keys = { 'hh.label': [], 'hh.asRecipe': [], 'hh.more': [], 'hh.less': [], 'hh.reset': [], 'hh.people': ['{n}'], 'hh.summary': ['{n}'] };
  for (const [k, ph] of Object.entries(keys)) for (const l of LANGS) {
    const v = i18n[l]?.[k];
    assert.ok(typeof v === 'string' && v.trim(), `${k}.${l}`);
    for (const p of ph) assert.ok(v.includes(p), `${k}.${l} keeps ${p}`);
  }
});
