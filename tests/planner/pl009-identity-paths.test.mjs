// PL-009: the PDF payload and the shopping list resolve each meal through the
// slot identity (data-recipe-id, PL-006), not by display name alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const APP = fs.readFileSync(new URL('../../public/js/app.js', import.meta.url), 'utf8');

test('collectMeals hands back the slot elements', () => {
  assert.match(APP, /lunchEl, dinnerEl,/);
});

test('PDF payload: every recipe lookup passes the slot element', () => {
  assert.match(APP, /function findRecipe\(mealText, slotEl\) \{\s*if \(!mealText\) return null;\s*return getRecipeByInput\(mealText, slotEl\);/);
  assert.match(APP, /lunch: mealPayload\(m\.lunch, m\.lunchEl\),\s*dinner: mealPayload\(m\.dinner, m\.dinnerEl\),/);
  assert.match(APP, /costRonOf\(m\.lunch, m\.lunchEl\) \+ costRonOf\(m\.dinner, m\.dinnerEl\)/);
  const calls = APP.match(/findRecipe\([^)]*\)/g) || [];
  assert.deepEqual(calls.filter(c => !/slotEl/.test(c)), [], 'findRecipe calls without the slot element');
});

test('shopping list: lookup through the slot element; no name-only scan left', () => {
  assert.match(APP, /\[\[m\.lunch, m\.lunchEl\], \[m\.dinner, m\.dinnerEl\]\]\.forEach\(\(\[mealText, slotEl\]\) => \{\s*if \(!mealText\) return;\s*const rec = getRecipeByInput\(mealText, slotEl\);/);
  // the only remaining recipeNameMatches scan is the legacy fallback inside getRecipeByInput
  assert.equal((APP.match(/\.find\(r => recipeNameMatches\(r, lang/g) || []).length, 1);
});
