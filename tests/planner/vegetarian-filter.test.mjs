// SF-003 — fail-safe vegetarian/vegan filter: regression pins for every known
// violation, no inference of diet labels, AND semantics, no silent relaxation,
// the 14-locale rule for accepted optional/alternative cases.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFilteredPool, applyDietConstraints, isVegetarianEligible, isVeganEligible, isDietConstraint } from '../../public/js/diet-filter.js';
import { recipes } from '../../public/js/recipes.js';
import { recipesMeta, VERIFIED_DIET } from '../../public/js/recipes-meta.js';
import budgetRecipes from '../../public/js/recipes-budget.js';
import { classifyIndex, classifyLine, LOCALES } from '../../scripts/audit/diet-vocabulary.mjs';
import { explicitMetaIds } from '../../scripts/audit/diet-tags-audit.mjs';
import { REMOVED, VEGAN_REMOVED, ACCEPTED, LOCALE_MARKERS, METHOD_NOTES, NOT_LABELLED, KEPT_WITH_EVIDENCE, BUTTER_WORDS } from '../../scripts/audit/diet-decisions.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const tagsOf = id => recipesMeta[id]?.tags || [];
const byId = new Map(recipes.map(r => [r.id, r]));
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];

// SF-001 report: recipes with meat/fish that passed the old planner chip (47 high + 1 medium).
const CHIP_LEAKS = [1, 20, 39, 43, 47, 84, 91, 151, 191, 227, 228, 245, 267, 271, 285, 286, 312, 321, 334, 338, 345, 397, 409, 418,
  427, 430, 437, 440, 455, 456, 459, 470, 526, 540, 543, 560, 564, 576, 577, 582, 590, 596, 603, 625, 626, 636, 653, 624];
const WRONG_VEGETARIAN = [43, 91, 211, 267, 285, 392, 418, 427, 459, 470, 543, 560, 564, 603, 607, 626];
const WRONG_VEGAN = [14, 42, 70];

test('the 47 (+1) known filter violations are not eligible in vegetarian mode', () => {
  assert.equal(CHIP_LEAKS.length, 48);
  const leaking = CHIP_LEAKS.filter(id => isVegetarianEligible(tagsOf(id)));
  assert.deepEqual(leaking, []);
});

test('the 16 wrong vegetarian and 3 wrong vegan labels are corrected', () => {
  assert.deepEqual(WRONG_VEGETARIAN.filter(id => isVegetarianEligible(tagsOf(id))), []);
  assert.deepEqual(WRONG_VEGAN.filter(id => isVeganEligible(tagsOf(id))), []);
  for (const id of [...WRONG_VEGETARIAN, 70]) assert.ok(REMOVED[id], `decision recorded for ${id}`);
  for (const id of [14, 42]) assert.ok(REMOVED[id] || VEGAN_REMOVED[id], `vegan decision recorded for ${id}`);
  for (const id of Object.keys(REMOVED).map(Number)) assert.ok(!isVegetarianEligible(tagsOf(id)), `${id} removed`);
  for (const id of Object.keys(VEGAN_REMOVED).map(Number)) assert.ok(!isVeganEligible(tagsOf(id)) && isVegetarianEligible(tagsOf(id)), `${id}: vegetarian, not vegan`);
  assert.ok(NOT_LABELLED[624] && !isVegetarianEligible(tagsOf(624)), '624 Cornbread recorded and unlabelled');
});

test('review round 1 pins: method-text evidence removes or downgrades labels', () => {
  for (const id of [506, 324, 14, 315, 377, 132]) assert.ok(!isVegetarianEligible(tagsOf(id)), `${id} must not be vegetarian`);
  for (const id of [12, 197]) assert.ok(!isVeganEligible(tagsOf(id)), `${id} must not be vegan`);
});

test('review round 2 pins: 611 Mahshi (tr method serves it with "et suyu", meat stock) is neither vegetarian nor vegan', () => {
  assert.ok(!isVegetarianEligible(tagsOf(611)), '611 must not be vegetarian');
  assert.ok(!isVeganEligible(tagsOf(611)), '611 must not be vegan');
  assert.ok(REMOVED[611], '611 decision recorded');
  assert.ok(!VERIFIED_DIET[611], '611 not in VERIFIED_DIET');
  const tr = [recipes.find(r => r.id === 611).howIsMade?.tr].flat().join(' ');
  assert.match(tr, /et suyu gezdirilerek/, 'evidence still present in the tr method (re-review if the translation is fixed)');
});

test('SF-005: 161 Fasolada keeps its vegetarian label — tr "et suyu" only describes the pot liquid', () => {
  const k = KEPT_WITH_EVIDENCE[161];
  const r = byId.get(161);
  assert.ok(isVegetarianEligible(tagsOf(161)), '161 is vegetarian');
  assert.ok(METHOD_NOTES[161], 'method note recorded');
  assert.ok(r.ingredients.tr.some(l => k.evidence.trIngredient.test(l)), 'tr ingredient line still says "su (veya sebze suyu)" — re-review if it changed');
  const tr = [r.howIsMade?.tr].flat().join(' ');
  for (const re of k.evidence.trMethodDescriptive) assert.match(tr, re, 'descriptive "et suyu" sentence still present — re-review if the translation changed');
  assert.equal((tr.match(/et suy/gi) || []).length, k.evidence.trMethodDescriptive.length, 'no other "et suyu" mention in the tr method');
  assert.doesNotMatch(tr, k.evidence.trMethodNoInstruction, 'no instruction to add meat stock');
});

test('SF-005: es "manteca" in 561 / 563 is butter in every other locale — labels kept, word not in the vocabulary', () => {
  for (const id of [561, 563]) {
    const k = KEPT_WITH_EVIDENCE[id];
    const r = byId.get(id);
    assert.ok(isVegetarianEligible(tagsOf(id)), `${id} is vegetarian`);
    const i = r.ingredients.es.findIndex(l => k.evidence.esLine.test(l));
    assert.ok(i >= 0, `${id}: es manteca line present`);
    assert.match(r.ingredients.en[i], k.evidence.enLine, `${id}: EN says butter`);
    for (const [lc, re] of Object.entries(BUTTER_WORDS)) assert.match(r.ingredients[lc][i], re, `${id} ${lc}: butter word on the same line`);
    assert.equal(r.origin?.en, 'Argentina', `${id}: River Plate usage applies`);
  }
  assert.equal(classifyLine('2 cdas de manteca', 'es').flesh, null, 'manteca is not a flesh term');
  assert.equal(classifyLine('2 cdas de manteca', 'es').animalProduct, null, 'manteca is not in any list (regional meaning)');
});

test('review round 2: removing a diet label never leaves a recipe without tags (similar-dishes strip needs one)', () => {
  const touched = [...Object.keys(REMOVED), ...Object.keys(VEGAN_REMOVED)].map(Number);
  const empty = touched.filter(id => !tagsOf(id).length);
  assert.deepEqual(empty, [], 'recipes left with no tag after an SF-003 label removal');
  assert.deepEqual(tagsOf(315), ['one-pot', 'family', 'budget']);
  assert.deepEqual(tagsOf(365), ['budget']);
});

test('method texts of every eligible recipe mention no animal flesh (vegan: no animal product), except reviewed notes', () => {
  const steps = v => (Array.isArray(v) ? v : [v]).flatMap(x => String(x ?? '').split(/(?<=[.!?。])\s*/)).filter(Boolean);
  const bad = [];
  for (const r of recipes) {
    const tags = tagsOf(r.id);
    if (!isVegetarianEligible(tags)) continue;
    const vegan = isVeganEligible(tags);
    for (const lc of LOCALES) for (const st of steps(r.howIsMade?.[lc])) {
      const c = classifyLine(st, lc);
      const term = c.flesh || (vegan ? c.animalProduct : null);
      if (!term) continue;
      const note = METHOD_NOTES[r.id];
      if (note && note.allow.test(term)) continue;
      bad.push(`${r.id} ${lc} "${term}": ${st.slice(0, 120)}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('every eligible recipe is free of animal flesh in all audited locales (accepted options excepted)', () => {
  const bad = [];
  for (const r of [...recipes, ...budgetRecipes]) {
    const tags = byId.has(r.id) ? tagsOf(r.id) : (r.tags || []);
    const veg = isVegetarianEligible(tags), vegan = isVeganEligible(tags);
    if (!veg) continue;
    const n = Math.max(...LOCALES.map(lc => (r.ingredients?.[lc] || []).length));
    for (let i = 0; i < n; i++) {
      const c = classifyIndex(r, i);
      const acc = ACCEPTED[r.id];
      const accepted = acc && acc.en.test(r.ingredients.en[i] || '');
      if (Object.keys(c.flesh).length && !accepted) bad.push(`${r.id} flesh: ${r.ingredients.en[i]}`);
      if (vegan && Object.keys(c.animalProduct).length && !accepted) bad.push(`${r.id} vegan but: ${r.ingredients.en[i]}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('accepted optional/alternative cases: the option is explicit in all 14 locales', () => {
  for (const [id, acc] of Object.entries(ACCEPTED)) {
    const r = byId.get(Number(id));
    const i = r.ingredients.en.findIndex(l => acc.en.test(l));
    assert.ok(i >= 0, `${id}: accepted line not found`);
    const markers = LOCALE_MARKERS[acc.rule];
    for (const lc of LANGS) assert.match(r.ingredients[lc][i], markers[lc], `${id} ${lc}: "${r.ingredients[lc][i]}" lacks the ${acc.rule} marker`);
    assert.ok(acc.label === 'vegan' ? isVeganEligible(tagsOf(Number(id))) : isVegetarianEligible(tagsOf(Number(id))));
  }
});

test('no inference: a recipe without a hand-authored or reviewed label is never vegetarian', () => {
  const explicit = explicitMetaIds(src('public/js/recipes-meta.js'));
  const unreviewed = recipes.filter(r => !explicit.has(r.id) && !VERIFIED_DIET[r.id]);
  assert.ok(unreviewed.length > 300, 'there are unreviewed recipes to check');
  assert.deepEqual(unreviewed.filter(r => isVegetarianEligible(tagsOf(r.id))).map(r => r.id), []);
  const meta = src('public/js/recipes-meta.js');
  assert.ok(!/tags\.push\('vegetarian'\)/.test(meta) && !/MEAT_FISH_RE/.test(meta), 'fillDefaults must not derive diet labels');
  assert.equal(isVegetarianEligible(undefined), false);
  assert.equal(isVegetarianEligible([]), false);
});

test('pool semantics: diet is AND, preferences are OR, the diet is never relaxed', () => {
  const R = [
    { id: 1, tags: ['vegetarian', 'quick'] }, { id: 2, tags: ['quick'] }, { id: 3, tags: ['vegan', 'vegetarian'] }, { id: 4, tags: [] },
  ];
  const defs = [{ id: 'quick', test: r => r.tags.includes('quick') }, { id: 'nothing', test: () => false }];
  const t = r => r.tags;
  const ids = p => p.map(r => r.id);
  assert.ok(isDietConstraint('vegetarian') && !isDietConstraint('quick'));
  assert.deepEqual(ids(buildFilteredPool(R, ['vegetarian'], defs, t)), [1, 3]);
  assert.deepEqual(ids(buildFilteredPool(R, ['vegetarian', 'quick'], defs, t)), [1, 3], 'quick < 2 within veg ⇒ drop quick, keep veg');
  assert.deepEqual(ids(buildFilteredPool([...R, { id: 5, tags: ['vegetarian', 'quick'] }], ['vegetarian', 'quick'], defs, t)), [1, 5], 'vegetarian AND quick');
  assert.deepEqual(ids(buildFilteredPool(R, ['quick'], defs, t)), [1, 2], 'no diet: OR as before');
  assert.deepEqual(ids(buildFilteredPool(R, ['nothing'], defs, t)), [1, 2, 3, 4], 'no diet: legacy fallback to base');
  assert.deepEqual(ids(buildFilteredPool([{ id: 9, tags: [] }], ['vegetarian'], defs, t)), [], 'empty, never widened');
  assert.deepEqual(ids(applyDietConstraints(R, ['vegetarian', 'budget'], t)), [1, 3]);
});

test('app.js and the SEO generator use the shared rule and have no silent fallback', () => {
  const app = src('public/js/app.js');
  const core = src('public/js/planner-core.js');
  assert.match(app, /import \{[^}]*buildFilteredPool[^}]*\} from '\.\/diet-filter\.js'/);
  assert.match(app, /import \{ FILTER_DEFS, smartPickWeek, fillWeekSlots \} from '\.\/planner-core\.js'/);
  assert.match(core, /id: 'vegetarian',labelKey: 'filter\.veg',\s+emoji: '🌱',\s+test: r => isVegetarianEligible\(r\.tags\)/);
  assert.ok(!/const FILTER_DEFS = \[/.test(app) && !/function smartPickWeek/.test(app), 'single source in planner-core.js');
  assert.match(app, /fillWeekSlots\(emptySlots, picks, r => getRecipeText\(r, lang\)\)/, 'week mode clears unfilled slots');
  assert.ok(!app.includes('pool = recipesMain; // fallback'), 'whole-corpus fallback removed');
  assert.match(app, /pool = applyDietConstraints\(recipesBudget, activeIds, tagsOf\)/, 'budget mode honours the diet chip');
  // Since PL-001 (main bbc067f) the plan picker lives in scripts/plan-picker.mjs;
  // generate-content.mjs must use it, so the rule below is what the build runs.
  assert.match(src('scripts/generate-content.mjs'), /import \{ autoPlanMeals \} from '\.\/plan-picker\.mjs'/);
  const gen = src('scripts/plan-picker.mjs');
  assert.match(gen, /vegetarian:\s+\{ diet: 'vegetarian' \}/);
  assert.match(gen, /if \(pool\.length < 14 && !sel\?\.diet\)/, 'no top-up for diet plans');
  assert.match(gen, /refusing to fill the plan with recipes outside the constraint/);
});

test('budget corpus: meat recipe not eligible, labelled ones clean', () => {
  const wings = budgetRecipes.find(r => r.id === 'budget_032');
  assert.ok(wings && !isVegetarianEligible(wings.tags));
  for (const r of budgetRecipes.filter(x => isVegetarianEligible(x.tags))) {
    for (let i = 0; i < r.ingredients.en.length; i++) assert.deepEqual(Object.keys(classifyIndex(r, i).flesh), [], `${r.id}: ${r.ingredients.en[i]}`);
  }
});
