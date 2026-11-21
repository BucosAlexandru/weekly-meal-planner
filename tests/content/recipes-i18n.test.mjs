// CLAUDE.md invariant 3 as a ratchet: every multilingual recipe field must carry
// all 14 language codes, non-empty, with per-locale arrays index-aligned.
// Known violations live in i18n-baseline.json; the test fails on any NEW
// violation and on any baseline entry that has been fixed but not removed,
// so the baseline can only shrink.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { recipes } from '../../public/js/recipes.js';
import budgetRecipes from '../../public/js/recipes-budget.js';
import { i18nViolations, isMultilingual, LANGS } from './i18n-check.mjs';

const baseline = new Set(JSON.parse(fs.readFileSync(new URL('./i18n-baseline.json', import.meta.url), 'utf8')).violations);
const current = [...i18nViolations('main', recipes), ...i18nViolations('budget', budgetRecipes)];

test('no new 14-language violations in recipes.js / recipes-budget.js', () => {
  const fresh = current.filter(v => !baseline.has(v));
  assert.deepEqual(fresh, [], `new violations (fix them — do not add them to the baseline):\n${fresh.join('\n')}`);
});

test('baseline only lists violations that still exist', () => {
  const now = new Set(current);
  const fixed = [...baseline].filter(v => !now.has(v));
  assert.deepEqual(fixed, [], `fixed — remove from tests/content/i18n-baseline.json:\n${fixed.join('\n')}`);
});

test('both corpora are actually inspected', () => {
  const fields = c => new Set(c.flatMap(r => Object.entries(r).filter(([, v]) => isMultilingual(v)).map(([k]) => k)));
  for (const f of ['name', 'origin', 'category', 'ingredients', 'howIsMade']) {
    assert.ok(fields(recipes).has(f), `main corpus field ${f} detected`);
    assert.ok(fields(budgetRecipes).has(f), `budget corpus field ${f} detected`);
  }
  assert.ok(recipes.length > 700 && budgetRecipes.length >= 35);
});

test('checker catches missing, empty and misaligned locales', () => {
  const full = Object.fromEntries(LANGS.map(l => [l, ['a', 'b']]));
  const sample = [{
    id: 'x',
    name: Object.fromEntries(LANGS.filter(l => l !== 'hi').map(l => [l, 'n'])),
    origin: { ...Object.fromEntries(LANGS.map(l => [l, 'o'])), ko: ' ' },
    ingredients: { ...full, ja: ['a'] },
    servings: 4,
  }];
  assert.deepEqual(i18nViolations('t', sample), ['t:x:ingredients:length-mismatch', 't:x:name:missing:hi', 't:x:origin:empty:ko']);
});
