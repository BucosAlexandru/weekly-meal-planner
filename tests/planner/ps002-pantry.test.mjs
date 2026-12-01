// PS-002 (owner approval 2026-12-01, SB-07): "Am deja acasă" — a local list
// of staples; in the PDF shopping list ticked items move to a separate
// "check if you still have" group, never silently dropped.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PANTRY_KEY, STAPLES, parsePantry, serializePantry, stapleLabel } from '../../public/js/pantry.js';
import { buildShoppingFromRawIngredients } from '../../public/js/shopping-list.js';
import { recipes } from '../../public/js/recipes.js';
import { i18n } from '../../public/js/i18n.js';

const APP = fs.readFileSync(new URL('../../public/js/app.js', import.meta.url), 'utf8');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const pairs = lines => lines.map(en => ({ en, loc: en }));

test('AC1: staples with 14-language labels; local key; malformed data ignored', () => {
  assert.equal(PANTRY_KEY, 'mp:pantry');
  assert.ok(Object.keys(STAPLES).length >= 15);
  for (const [k, row] of Object.entries(STAPLES)) for (const l of LANGS) assert.ok(row[l] && row[l].trim(), `${k}.${l}`);
  assert.deepEqual([...parsePantry('["salt","sugar","not-a-staple",5]')].sort(), ['salt', 'sugar']);
  for (const bad of [null, '', 'x', '{}', '"salt"']) assert.equal(parsePantry(bad).size, 0, String(bad));
  assert.equal(serializePantry(new Set(['sugar', 'salt', 'bogus'])), '["salt","sugar"]');
  assert.equal(stapleLabel('salt', 'ro'), 'Sare');
  assert.equal(stapleLabel('salt', 'xx'), 'Salt');
});

test('AC1: every staple key is a real canonical name of the shopping-list engine', () => {
  // one line per staple; each must land as its own item (moved into "have")
  const lines = { 'salt': '1 tsp salt', 'black pepper': 'black pepper', 'olive oil': '2 tbsp olive oil', 'neutral oil': '1 tbsp vegetable oil',
    'flour': '200 g flour', 'sugar': '1 tbsp sugar', 'butter': '50 g butter', 'vinegar': '1 tbsp vinegar', 'soy sauce': '2 tbsp soy sauce',
    'paprika': '1 tsp paprika', 'cumin': '1 tsp ground cumin', 'dried oregano': '1 tsp dried oregano', 'cinnamon': '1 tsp cinnamon',
    'bay leaves': '2 bay leaves', 'honey': '1 tbsp honey', 'rice': '200 g rice', 'baking powder': '1 tsp baking powder',
    'tomato paste': '2 tbsp tomato paste', 'mustard': '1 tsp mustard', 'chilli flakes': '1 tsp chilli flakes' };
  assert.deepEqual(Object.keys(lines).sort(), Object.keys(STAPLES).sort());
  for (const [k, line] of Object.entries(lines)) {
    const g = buildShoppingFromRawIngredients(pairs([line]), 'en', { pantry: new Set([k]) });
    assert.equal(g.length, 1, `${k}: only the have group`);
    assert.equal(g[0].id, 'have', k);
  }
});

test('AC3: ticked items move to a separate group (with quantities); nothing ticked = exactly today', () => {
  const week = recipes.slice(0, 14).flatMap(r => (r.ingredients.en || []).map((en, i) => ({ en, loc: r.ingredients.ro?.[i] ?? en })));
  const today = buildShoppingFromRawIngredients(week, 'ro');
  assert.deepEqual(buildShoppingFromRawIngredients(week, 'ro', { pantry: new Set() }), today);
  assert.deepEqual(buildShoppingFromRawIngredients(week, 'ro', undefined), today);
  const withPantry = buildShoppingFromRawIngredients(pairs(['200 g flour', '2 tbsp olive oil', '500 g potatoes']), 'en', { pantry: new Set(['flour', 'olive oil']) });
  const have = withPantry.find(g => g.id === 'have');
  assert.ok(have, 'have group');
  assert.equal(withPantry[withPantry.length - 1].id, 'have', 'last group');
  assert.equal(have.label, 'Check if you still have');
  assert.ok(have.items.some(i => /flour/i.test(i.name) && i.qty === '200 g'), 'quantity kept');
  assert.ok(have.items.some(i => /olive oil/i.test(i.name)));
  assert.ok(!withPantry.filter(g => g.id !== 'have').some(g => g.items.some(i => /flour|olive oil/i.test(i.name))), 'not duplicated elsewhere');
  assert.ok(withPantry.some(g => g.items.some(i => /potato/i.test(i.name))), 'other items stay');
  // localized group label
  assert.equal(buildShoppingFromRawIngredients(pairs(['1 tsp salt']), 'ro', { pantry: new Set(['salt']) })[0].label, 'Verifică dacă mai ai');
});

test('AC2/AC3: app — button + checklist (text nodes, local storage); the PDF list passes the pantry', () => {
  assert.match(APP, /id="pw-pantry-btn" class="pw-pantry-btn"[^>]*aria-controls="pw-pantry-panel"/);
  // the planner registers the pantry with the engine (its list/PDF calls stay
  // unchanged); registered at load and on every tick change
  assert.match(APP, /import \{ buildShoppingFromRawIngredients, parseIngredient, setShoppingPantry \} from '\.\/shopping-list\.js';/);
  assert.equal(APP.split('setShoppingPantry(_pantry);').length - 1, 2, 'at load + on change');
  // Node scripts (generated pages) never register a pantry
  for (const f of ['scripts/generate-content.mjs']) {
    const src = fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /setShoppingPantry/, f);
  }
  const open = APP.slice(APP.indexOf('function openPwPantry()'), APP.indexOf('function closePwPantry('));
  assert.doesNotMatch(open, /innerHTML/);
  assert.match(open, /localStorage\.setItem\(PANTRY_KEY, serializePantry\(_pantry\)\)/);
  assert.match(APP, /try \{ _pantry = parsePantry\(localStorage\.getItem\(PANTRY_KEY\)\); \}/);
});

test('AC4: new strings in 14 languages', () => {
  for (const k of ['pw.pantry', 'pw.pantryTitle']) for (const l of LANGS) assert.ok(typeof i18n[l]?.[k] === 'string' && i18n[l][k].trim(), `${k}.${l}`);
});
