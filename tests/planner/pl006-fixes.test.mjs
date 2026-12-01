// PL-006 (owner 2026-11-23): stable recipe identity on restore and no
// unverified vegan label in the planner. Uses the REAL corpus.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { recipes } from '../../public/js/recipes.js';
import { BUDGET_RECIPES } from '../../public/js/recipes-budget.js';
import { findRecipeByStoredRef, displayTags, UNVERIFIED_HIDDEN_TAGS } from '../../public/js/recipe-lookup.js';
import { DIET_CONSTRAINTS } from '../../public/js/diet-filter.js';

const ALL = [...recipes, ...BUDGET_RECIPES]; // the planner's order (main, then budget)
const byId = id => ALL.find(r => String(r.id) === String(id));
const APP = fs.readFileSync(new URL('../../public/js/app.js', import.meta.url), 'utf8');

// the old app.js resolver, kept here to prove the bug and the fix
const legacy = name => ALL.find(r => Object.values(r.name || {}).some(n => typeof n === 'string' && n.toLowerCase() === String(name).toLowerCase()));

test('the 4 ambiguous stored names (AW-001) resolve to the right recipe', () => {
  const cases = [
    ['Mercimek Çorbası', 329],
    ['Polenta with cheese & sour cream', 'budget_007'],
    ['Menemen', 170],
    ['Polenta with Cheese & Sour Cream', 231],
  ];
  for (const [en, id] of cases) {
    assert.ok(byId(id), `fixture: recipe ${id} exists`);
    assert.equal(byId(id).name.en, en, `fixture: ${id} is "${en}"`);
    assert.equal(String(findRecipeByStoredRef({ en }, ALL)?.id), String(id), en);
    assert.equal(String(findRecipeByStoredRef(en, ALL)?.id), String(id), `${en} (plain string, ?meal=)`);
  }
  // the bug this fixes: the old any-locale scan restored 329 as Lentil Soup (95)
  assert.equal(legacy('Mercimek Çorbası').id, 95);
  assert.equal(String(legacy('Polenta with cheese & sour cream').id), '231');
});

test('recipeId wins over the name; unknown ids fall back to the name', () => {
  assert.equal(findRecipeByStoredRef({ recipeId: 329, en: 'Lentil Soup' }, ALL).id, 329);
  assert.equal(findRecipeByStoredRef({ recipeId: '329' }, ALL).id, 329);
  assert.equal(findRecipeByStoredRef({ recipeId: 999999, en: 'Mercimek Çorbası' }, ALL).id, 329);
});

test('unambiguous names keep resolving, including old entries holding a localized name', () => {
  const sample = recipes.filter((r, i) => i % 37 === 0).slice(0, 15);
  for (const r of sample) {
    assert.equal(findRecipeByStoredRef({ en: r.name.en }, ALL).id, r.id, r.name.en);
    assert.equal(findRecipeByStoredRef({ en: r.name.en.toUpperCase() }, ALL).id, r.id, `${r.name.en} (case)`);
    for (const lc of ['ro', 'de', 'ja']) {
      const n = r.name[lc];
      if (!n || ALL.filter(x => Object.values(x.name || {}).some(v => typeof v === 'string' && v.toLowerCase() === n.toLowerCase())).length !== 1) continue;
      assert.equal(findRecipeByStoredRef({ en: n }, ALL).id, r.id, `${lc} "${n}"`);
    }
  }
  assert.equal(findRecipeByStoredRef({ en: 'No such recipe xyz' }, ALL), null);
  assert.equal(findRecipeByStoredRef({}, ALL), null);
  assert.equal(findRecipeByStoredRef(null, ALL), null);
});

test('app.js uses the shared resolver at every stored-name lookup (no any-locale scan left)', () => {
  assert.match(APP, /import \{ findRecipeByStoredRef, displayTags \} from '\.\/recipe-lookup\.js';/);
  assert.equal((APP.match(/findRecipeByStoredRef\(/g) || []).length >= 4, true, 'favourites, plan restore, cart, ?meal=');
  assert.doesNotMatch(APP, /Object\.values\(r\.name \|\| \{\}\)\.some\(n =>\s*(typeof n === 'string' && )?n\.toLowerCase\(\) ===/);
});

test('vegan label is not displayed without verification; vegan still counts as vegetarian', () => {
  assert.deepEqual([...UNVERIFIED_HIDDEN_TAGS], ['vegan']);
  assert.deepEqual(displayTags(['vegetarian', 'vegan', 'healthy']), ['vegetarian', 'healthy']);
  assert.deepEqual(displayTags(['vegan']), []);
  assert.deepEqual(displayTags(undefined), []);
  // both planner render paths go through displayTags
  assert.match(APP, /const tagId = displayTags\(r\.tags\)\[0\];/);
  assert.match(APP, /const shownTags = displayTags\(rec\.tags\);/);
  assert.doesNotMatch(APP, /rec\.tags\.slice\(0, 3\)/);
  // the data and the vegetarian constraint are untouched
  assert.equal(DIET_CONSTRAINTS.vegetarian(['vegan']), true);
});

test('saved plan slots store the stable recipeId (restore prefers it)', () => {
  assert.match(APP, /slots\[id\] = rec \? \{ en: rec\.name\?\.en \|\| rec\.name\?\.ro, recipeId: rec\.id, raw: val \}/);
  assert.match(APP, /: pendingId \? \{/, 'a pending (unloaded) identity is preserved on save');
  assert.match(APP, /s\.recipeId != null/);
});

test('review-1: strictId — a stored id that is not in the loaded corpus is never guessed by name', () => {
  const mainOnly = [...recipes];
  // budget corpus not loaded: budget_007's name would otherwise match 231 case-insensitively
  assert.equal(findRecipeByStoredRef({ recipeId: 'budget_007', en: 'Polenta with cheese & sour cream' }, mainOnly, { strictId: true }), null);
  assert.equal(findRecipeByStoredRef({ recipeId: 'budget_007', en: 'Polenta with cheese & sour cream' }, mainOnly).id, 231, 'non-strict keeps the legacy fallback (documented)');
  assert.equal(findRecipeByStoredRef({ recipeId: 'budget_007' }, ALL, { strictId: true }).id, 'budget_007');
  assert.equal(findRecipeByStoredRef({ en: 'Mercimek Çorbası' }, mainOnly, { strictId: true }).id, 329, 'name-only entries unaffected');
});

test('review-1: slots carry their identity (data-recipe-id) and the save/restore paths use it', () => {
  assert.match(APP, /function markSlotRecipe\(input, recOrId, pendingRaw = null, pendingEn = null\)/);
  assert.match(APP, /function getRecipeByInput\(inputVal, inputEl\)/);
  assert.match(APP, /const rec = getRecipeByInput\(val, el\);/, 'save resolves through the slot element');
  assert.match(APP, /emptySlots\.forEach\(\(inp, i\) => markSlotRecipe\(inp, picks\[i\]\)\)/, 'generator marks identity');
  assert.match(APP, /markSlotRecipe\(inp, rec \|\| slot\.recipeId, rec \? null : value, slot\.en\)/, 'restore keeps a pending identity');
  assert.match(APP, /findRecipeByStoredRef\(slot, allSrc, \{ strictId: true \}\)/);
  assert.match(APP, /const key = f\.recipeId != null \? `id:\$\{f\.recipeId\}` : f\.en\.toLowerCase\(\);/, 'favourites deduped by id');
  // every setSlotValue call that writes a recipe passes its identity
  const calls = APP.match(/setSlotValue\([^;]*\);/g) || [];
  const textWrites = calls.filter(c => /getRecipeText|newText/.test(c));
  assert.ok(textWrites.length >= 3);
  // reroll keeps the literal call (scripts/smoke-analytics.mjs pins it) and sets the identity just before it
  assert.match(APP, /markSlotRecipe\(input, pick\);\s*setSlotValue\(input, getRecipeText\(pick, lang\)\);/);
  assert.deepEqual(textWrites.filter(c => !/,\s*(pick|rec)\)/.test(c) && c !== 'setSlotValue(input, getRecipeText(pick, lang));'), [], 'recipe writes without identity');
});

test('review-2 lows: day-mode lunch identity, undo keeps a pending identity, case-sensitive trust, element-aware display lookups, numeric pending id', () => {
  assert.match(APP, /lunchInput\.value  = picks\[0\] \? getRecipeText\(picks\[0\], lang\) : ''; markSlotRecipe\(lunchInput, picks\[0\]\);/);
  assert.match(APP, /function rememberPrevIdentity\(input\)/);
  assert.match(APP, /setSlotValue\(input, prevValue, prevRecipeId, pendingOf\(prevRecipeRaw, prevRecipeEn\)\)/);
  assert.match(APP, /prevRecipeRaw: input\.dataset\.recipeRaw \?\? null/);
  const stm = APP.slice(APP.indexOf('function slotTextMatches'), APP.indexOf('function slotTextMatches') + 600);
  assert.doesNotMatch(stm, /toLowerCase/, 'identity trust must be case-sensitive');
  assert.equal((APP.match(/getRecipeByInput\(val\)/g) || []).length, 0, 'every slot lookup passes the element');
  assert.ok(APP.includes('recipeId: /^\\d+$/.test(pendingId)'), 'numeric pending id regex uses \\d');
});
