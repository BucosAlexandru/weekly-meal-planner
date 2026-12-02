// PL-017 (owner approval 2026-12-02, mockup B1): after 🎲 the change toast
// offers "⏱ mai rapidă · 💰 mai ieftină · 🌍 altă bucătărie"; each one is
// another reroll of the same slot within the already hard-filtered pool.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CRITERIA, filterByCriterion, availableCriteria } from '../../public/js/reroll-criteria.js';
import { i18n } from '../../public/js/i18n.js';

const read = p => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8').split('\r\n').join('\n');
const APP = read('public/js/app.js');
const CSS = read('public/css/style.css');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const R = (id, time, costRon, origin) => ({ id, time, costRon, origin: origin ? { en: origin } : undefined });

test('criteria: three, and never "same protein" (no data behind it)', () => {
  assert.deepEqual(CRITERIA, ['faster', 'cheaper', 'otherCuisine']);
  assert.doesNotMatch(read('public/js/reroll-criteria.js'), /protein['"]?\s*[:,]|case 'protein'/);
});

test('each criterion narrows strictly and excludes the current meal', () => {
  const cur = R(1, 40, 20, 'Italy');
  const pool = [cur, R(2, 30, 25, 'Italy'), R(3, 40, 15, 'Mexico'), R(4, 50, 30, 'Japan'), R(5, null, null, null)];
  assert.deepEqual(filterByCriterion(pool, cur, 'faster').map(r => r.id), [2]);
  assert.deepEqual(filterByCriterion(pool, cur, 'cheaper').map(r => r.id), [3]);
  assert.deepEqual(filterByCriterion(pool, cur, 'otherCuisine').map(r => r.id), [3, 4]);
  assert.deepEqual(filterByCriterion(pool, cur, 'protein'), [], 'unknown criterion → nothing');
  assert.deepEqual(filterByCriterion(pool, R(9, null, null, null), 'faster'), [], 'missing data → nothing, never a guess');
  assert.deepEqual(filterByCriterion(null, cur, 'faster'), []);
});

test('only criteria that can succeed are offered', () => {
  const cur = R(1, 10, 5, 'Italy');
  assert.deepEqual(availableCriteria([cur, R(2, 30, 25, 'Italy')], cur), [], 'nothing quicker, cheaper or foreign');
  assert.deepEqual(availableCriteria([cur, R(2, 30, 25, 'Peru')], cur), ['otherCuisine']);
  assert.deepEqual(availableCriteria([cur, R(2, 5, 4, 'Peru')], cur), ['faster', 'cheaper', 'otherCuisine']);
});

test('app: criterion reroll stays inside the hard-filtered pool; toast shows options; nothing found → message, no change', () => {
  const rr = APP.slice(APP.indexOf('async function rerollMeal('), APP.indexOf('function removeMealSlot('));
  assert.match(rr, /async function rerollMeal\(inputId, btn\) \{\n\s*const criterion = arguments\[2\] \|\| null;/, 'signature unchanged (smoke-analytics pins it)');
  assert.match(rr, /const pool = await getGenerationPool\(\);[\s\S]*const valid = pool\.filter\(r => !used\.has\(r\.id\)\);[\s\S]*filterByCriterion\(valid, current, criterion\)/, 'criterion applied after every hard constraint and the no-duplicate rule');
  assert.match(rr, /if \(!from\.length\) \{ showInfoToast\(/);
  assert.ok(rr.indexOf('showInfoToast(') < rr.indexOf('setSlotValue('), 'message before any write');
  assert.match(rr, /\}, \{ inputId, crits: availableCriteria\(valid\.filter\(r => r\.id !== pick\.id\), pick\) \}\);/, 'options passed as the 2nd argument (the PL-004 signature check stays untouched)');
  const toast = APP.slice(APP.indexOf('function ensurePwToast('), APP.indexOf('// ── Day 3: recipe picker'));
  assert.match(toast, /rerollMeal\(el\.dataset\.optInput, null, b\.dataset\.crit\)/);
  assert.match(toast, /<button type="button" class="pw-toast-opt" data-crit="\$\{c\}">\$\{pwEsc\(t\('rc\.' \+ c\)\)\}<\/button>/);
  assert.match(toast, /function showInfoToast\(text\)[\s\S]*\.pw-toast-undo'\)\.hidden = true/, 'info message has no undo (nothing changed)');
  assert.match(toast, /pushUndoStep\(/, 'each criterion reroll is one undo step (PL-004)');
});

test('CSS: options wrap under the text, 44px touch targets, logical properties', () => {
  const block = CSS.slice(CSS.indexOf('/* PL-017'), CSS.indexOf('/* HH-002: "Gătesc pentru'));
  assert.match(block, /\.pw-toast-opts\[hidden\] \{ display: none; \}/);
  assert.match(block, /@media \(pointer: coarse\) \{ \.pw-toast-opt \{ min-height: 44px; \} \}/);
  assert.doesNotMatch(block, /margin-left|margin-right|padding-left|padding-right|\bleft:|\bright:/);
  assert.ok(read('public/css/style.min.css').includes('.pw-toast-opt'), 'min.css rebuilt');
});

test('strings in 14 languages', () => {
  for (const l of LANGS) for (const k of ['rc.ask', 'rc.faster', 'rc.cheaper', 'rc.otherCuisine', 'rc.noneFaster', 'rc.noneCheaper', 'rc.noneOtherCuisine']) {
    assert.ok(typeof i18n[l]?.[k] === 'string' && i18n[l][k].trim(), `${k}.${l}`);
  }
});
