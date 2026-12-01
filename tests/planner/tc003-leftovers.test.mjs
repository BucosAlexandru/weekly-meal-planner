// TC-003 (owner approval 2026-12-01, SB-08): "Gătesc dublu" on a dinner makes
// the next day's lunch leftovers of the same recipe; undoable; the shopping
// list and costs count the recipe at double portion.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LEFTOVERS_KEY, leftoverLunchFor, parseLeftovers, serializeLeftovers, validPairs, prunePairs } from '../../public/js/leftovers.js';
import { buildShoppingFromRawIngredients } from '../../public/js/shopping-list.js';
import { recipes } from '../../public/js/recipes.js';
import { i18n } from '../../public/js/i18n.js';

const APP = fs.readFileSync(new URL('../../public/js/app.js', import.meta.url), 'utf8');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];

test('AC1: dinner d → lunch d+1; Sunday dinner has no pair; storage parsing', () => {
  assert.equal(LEFTOVERS_KEY, 'mp:leftovers');
  assert.equal(leftoverLunchFor('d1c'), 'd2l');
  assert.equal(leftoverLunchFor('d6c'), 'd7l');
  assert.equal(leftoverLunchFor('d7c'), null);
  for (const bad of ['d1l', 'd8c', 'x', '', null]) assert.equal(leftoverLunchFor(bad), null, String(bad));
  assert.deepEqual(parseLeftovers('["d3c","d1c","d3c","d7c","d2l",5]'), ['d1c', 'd3c']);
  for (const bad of [null, '', 'x', '{}']) assert.deepEqual(parseLeftovers(bad), []);
  assert.equal(serializeLeftovers(['d4c', 'bogus', 'd2c']), '["d2c","d4c"]');
});

test('AC2: a pair is valid only while the next lunch holds the same recipe', () => {
  const st = { d3c: '12', d4l: '12', d5c: '7', d6l: '9', d1c: null, d2l: null };
  assert.deepEqual(validPairs(['d3c', 'd5c', 'd1c'], st), ['d3c']);
  assert.deepEqual(validPairs(['d3c'], { d3c: '12', d4l: null }), [], 'lunch cleared → link dropped');
  assert.deepEqual(validPairs(['d3c'], { d3c: '12', d4l: '13' }), [], 'lunch replaced → link dropped');
});

test('AC3: counting a recipe twice = once at double portion (shopping list and cost)', () => {
  const r = recipes.find(x => x.servings === 4 && (x.ingredients.en || []).length >= 6);
  const twice = [...r.ingredients.en, ...r.ingredients.en].map(en => ({ en, loc: en }));
  const doubled = r.ingredients.en.map(en => ({ en, loc: en, factor: 2 }));
  assert.deepEqual(buildShoppingFromRawIngredients(twice, 'en'), buildShoppingFromRawIngredients(doubled, 'en'));
});

test('AC2: app — button on Mon–Sat dinners, badge on lunches, one undo step, marks refreshed on every change', () => {
  assert.match(APP, /pwMode === 'week' && kind === 'dinner' && idx < 6 \? `<button type="button" class="pw-double" data-act="double"/);
  assert.match(APP, /pwMode === 'week' && kind === 'lunch' && idx > 0 \? `<span class="pw-leftover-badge">/);
  const cd = APP.slice(APP.indexOf('function cookDouble('), APP.indexOf('// ── PL-011: the planner by state'));
  assert.match(cd, /const rec = getRecipeByInput\(dn\.value, dn\);/);
  assert.match(cd, /setSlotValue\(lu, getRecipeText\(rec, lang\), rec\);/, 'copies the dinner\'s own recipe (SF-004 inventory +1)');
  assert.equal((cd.match(/setSlotValue\(/g) || []).length, 1);
  assert.doesNotMatch(cd, /getGenerationPool|smartPick|findRecipeByStoredRef/, 'no new recipe is picked');
  assert.match(cd, /showChangeToast\(\{ bulk: changed, label: t\('tc\.double'\)/);
  assert.match(APP, /updateLeftoverMarks\(\); \/\/ TC-003/);
  assert.match(APP, /try \{ _leftovers = parseLeftovers\(localStorage\.getItem\(LEFTOVERS_KEY\)\); \}/);
});

test('AC4: new strings in 14 languages', () => {
  for (const k of ['tc.double', 'tc.doubleOn', 'tc.leftover', 'tc.doubled']) for (const l of LANGS) assert.ok(typeof i18n[l]?.[k] === 'string' && i18n[l][k].trim(), `${k}.${l}`);
  for (const l of LANGS) assert.ok(i18n[l]['tc.doubled'].includes('{name}'), l);
});

test('review-1: stored pairs survive an empty or unsettled grid; forgotten only once settled and broken', () => {
  const empty = {}; for (let d = 1; d <= 7; d++) { empty['d' + d + 'l'] = null; empty['d' + d + 'c'] = null; }
  assert.deepEqual(prunePairs(['d3c'], empty), ['d3c'], 'fresh render before restore: keep');
  assert.deepEqual(prunePairs(['d3c'], { ...empty, d3c: undefined, d4l: '7' }), ['d3c'], 'text not resolvable yet: keep');
  assert.deepEqual(prunePairs(['d3c'], { ...empty, d3c: '7', d4l: '7' }), ['d3c'], 'still a pair: keep');
  assert.deepEqual(prunePairs(['d3c'], { ...empty, d3c: '7', d4l: '8' }), [], 'lunch replaced: drop');
  assert.deepEqual(prunePairs(['d3c'], { ...empty, d3c: '7', d4l: null }), [], 'lunch cleared: drop');
  assert.deepEqual(prunePairs(['d3c', 'd7c'], null), ['d3c'], 'Sunday dinner never stored');
});

test('review-1: app keeps links during restore and the button toggles', () => {
  const ul = APP.slice(APP.indexOf('function updateLeftoverMarks('), APP.indexOf('function cookDouble('));
  assert.ok(ul.includes('const kept = window._pwRestorePending ? _leftovers : prunePairs(_leftovers, st);'));
  assert.ok(ul.includes('const valid = validPairs(kept, st);'));
  const ls = APP.slice(APP.indexOf('function leftoverSlotState('), APP.indexOf('function updateLeftoverMarks('));
  assert.ok(ls.includes('rec ? String(rec.id) : (filled ? undefined : null)'));
  const cd = APP.slice(APP.indexOf('function cookDouble('), APP.indexOf('// ── PL-011: the planner by state'));
  assert.match(cd, /if \(validPairs\(_leftovers, leftoverSlotState\(\)\)\.includes\(dinnerId\)\) \{\s*_leftovers = _leftovers\.filter\(id => id !== dinnerId\);/);
});
