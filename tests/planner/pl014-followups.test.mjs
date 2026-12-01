// PL-014 (owner 2026-12-01: "repară și follow-up-urile mici"): small fixes
// from the independent reviews of PL-002…PL-013.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildShoppingFromRawIngredients } from '../../public/js/shopping-list.js';
import { recipeFactor } from '../../public/js/household.js';
import { i18n } from '../../public/js/i18n.js';

const APP = fs.readFileSync(new URL('../../public/js/app.js', import.meta.url), 'utf8');
const CSS = fs.readFileSync(new URL('../../public/css/style.css', import.meta.url), 'utf8');
const MIN = fs.readFileSync(new URL('../../public/css/style.min.css', import.meta.url), 'utf8');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const flat = groups => Object.fromEntries(groups.flatMap(g => g.items.map(it => [it.name, it.qty || ''])));

test('AC1: no stale "persons under the cost" comment; dead .pw-ov-card-cost CSS removed', () => {
  assert.doesNotMatch(APP, /persons under the cost/);
  assert.doesNotMatch(CSS, /pw-ov-card-cost/);
  assert.doesNotMatch(MIN, /pw-ov-card-cost/);
});

test('AC2: the undo toast takes its content width (not half the phone width)', () => {
  const i = CSS.indexOf('\n.pw-toast {');
  const rule = CSS.slice(i, CSS.indexOf('}', i));
  assert.match(rule, /width: max-content;/);
  assert.match(rule, /max-width: min\(92vw, 480px\);/);
  // the back-to-top arrow lifts above the toast while it shows
  assert.match(CSS, /body:has\(\.pw-toast-show\) \.mp-back-to-top \{ bottom: calc\(150px \+ env\(safe-area-inset-bottom\)\); \}/);
});

test('AC3: the PDF dock re-evaluates on crossing 700 px', () => {
  const dock = APP.slice(APP.indexOf('function ensurePwDock()'), APP.indexOf('function syncPwDock('));
  assert.match(dock, /window\.matchMedia\('\(max-width: 699px\)'\)/);
  // review-1: re-run the full state (not syncPwDock with a possibly stale _pwReady)
  assert.match(dock, /mq\.addEventListener\('change', \(\) => updatePlanState\(\)\)/);
});

test('AC4: the "skipped" message also covers recipes no longer available, in 14 languages', () => {
  for (const l of LANGS) {
    const v = i18n[l]?.['pw.historySkipped'];
    assert.ok(typeof v === 'string' && v.includes('{n}'), `${l}: ${v}`);
  }
  assert.match(i18n.ro['pw.historySkipped'], /indisponibile/);
  assert.match(i18n.en['pw.historySkipped'], /no longer available/);
});

test('AC5: leaving week mode cancels a pending swap', () => {
  const render = APP.slice(APP.indexOf('function renderTable()'), APP.indexOf('function ensurePlanCardsContainer()'));
  assert.match(render, /if \(mode !== 'week'\) cancelPwSwap\(false\);/);
});

test('AC6: counted ingredients without a unit get their count, summed and scaled (rounded up)', () => {
  const pairs = f => ['3 eggs', '2 carrots', '1 lemon', '4 eggs'].map(en => ({ en, loc: en, factor: f }));
  const base = flat(buildShoppingFromRawIngredients(pairs(1), 'en'));
  const half = flat(buildShoppingFromRawIngredients(pairs(recipeFactor(2, 4)), 'en'));
  const key = k => Object.keys(base).find(n => n.toLowerCase().includes(k));
  assert.equal(base[key('egg')], '7', '3 + 4 eggs');
  assert.equal(base[key('carrot')], '2');
  assert.equal(base[key('lemon')], '1');
  assert.equal(half[key('egg')], '4', '3.5 → 4, never half an egg');
  assert.equal(half[key('lemon')], '1', '0.5 → 1');
  // review-1: an unscaled fractional unit-less count never shows "0" — you buy one whole item
  const frac = flat(buildShoppingFromRawIngredients([{ en: '1/4 white cabbage', loc: '1/4 white cabbage' }], 'en'));
  assert.equal(frac[Object.keys(frac).find(n => /cabbage/i.test(n))], '1');
  const halves = flat(buildShoppingFromRawIngredients([{ en: '1/2 onion', loc: '1/2 onion' }, { en: '1/2 onion', loc: '1/2 onion' }], 'en'));
  assert.equal(halves[Object.keys(halves).find(n => /onion/i.test(n))], '1');
  // counts with a unit keep their historical rounding
  const cloves = flat(buildShoppingFromRawIngredients([{ en: '3 cloves garlic', loc: '3 cloves garlic' }], 'en'));
  assert.equal(cloves[Object.keys(cloves).find(n => /garlic/i.test(n))], '3');
  // a mass still wins over a stray count for the same item (existing rule)
  const mixed = flat(buildShoppingFromRawIngredients([{ en: '200 g carrots', loc: '200 g carrots' }, { en: '2 carrots', loc: '2 carrots' }], 'en'));
  assert.equal(mixed[Object.keys(mixed).find(n => /carrot/i.test(n))], '200 g');
});
