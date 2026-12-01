// SF-008 (STAGED — NOT APPLIED; goes to tests/content/ when the task runs).
// No recipe name, in any of the 14 locales, claims "vegan" without a verified
// record (SF-006 contract; today there is none).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = process.env.SF008_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../..');
const VEGAN_WORDS = /\bvegan|\bvegani?\b|\bvegane?\b|végan|vegano|веган|ヴィーガン|ビーガン|비건|纯素|純素|ویگن/i;

test('no vegan claim in recipe names (main + budget, 14 locales)', async () => {
  const { recipes } = await import(pathToFileURL(path.join(ROOT, 'public/js/recipes.js')).href);
  const { recipes: budget } = await import(pathToFileURL(path.join(ROOT, 'public/js/recipes-budget.js')).href);
  const hits = [];
  for (const r of [...recipes, ...budget]) for (const [lc, v] of Object.entries(r.name || {})) if (VEGAN_WORDS.test(v)) hits.push(`${r.id} ${lc}: ${v}`);
  assert.deepEqual(hits, []);
});

test('budget_010 keeps its id, tags and other locales; en/it say lenten', async () => {
  const { recipes: budget } = await import(pathToFileURL(path.join(ROOT, 'public/js/recipes-budget.js')).href);
  const r = budget.find(x => x.id === 'budget_010');
  assert.equal(r.name.en, 'Lenten cabbage rolls (sarmale)');
  assert.equal(r.name.it, 'Involtini di verza di magro (sarmale)');
  assert.equal(r.name.ro, 'Sarmale de post');
  assert.equal(Object.keys(r.name).length, 14);
});
