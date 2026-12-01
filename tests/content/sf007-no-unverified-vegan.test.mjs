// SF-007 (owner 2026-11-23 / 2026-11-25): no unverified "vegan" label on the
// generated static site or in the shipped search indexes. The vegetarian
// label stays. Run: node --test tests/content/sf007-no-unverified-vegan.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DATA = path.join(ROOT, 'public/data');
const LOCALES = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];

const readIndex = lc => JSON.parse(fs.readFileSync(path.join(DATA, `recipe-search-index.${lc}.json`), 'utf8'));
const jsonLdKeywords = html => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
  .flatMap(m => { try { const j = JSON.parse(m[1]); return [].concat(j['@graph'] || j); } catch { return []; } })
  .filter(n => n && n['@type'] === 'Recipe').map(n => String(n.keywords || ''));

test('shipped search indexes: no "vegan" tag in any of the 14 locales; vegetarian kept', () => {
  for (const lc of LOCALES) {
    const { recipes } = readIndex(lc);
    assert.ok(recipes.length >= 700, `${lc}: index has ${recipes.length} recipes`);
    const vegan = recipes.filter(r => (r.tags || []).includes('vegan')).map(r => r.id);
    assert.deepEqual(vegan, [], `${lc}: vegan tag still on ${vegan.slice(0, 5)}`);
    const veg = recipes.filter(r => (r.tags || []).includes('vegetarian')).length;
    assert.ok(veg >= 200, `${lc}: vegetarian tag kept (${veg})`);
  }
});

test('Hummus (id 24, tagged vegan in recipes-meta) keeps vegetarian but not vegan, in index and page JSON-LD', () => {
  const h = readIndex('en').recipes.find(r => r.id === 24);
  assert.equal(h.name, 'Hummus');
  assert.ok(h.tags.includes('vegetarian'));
  assert.ok(!h.tags.includes('vegan'));
  const html = fs.readFileSync(path.join(ROOT, 'public/en/recipes/hummus/index.html'), 'utf8');
  const kw = jsonLdKeywords(html);
  assert.ok(kw.length >= 1, 'Recipe JSON-LD present');
  assert.ok(kw.every(k => /Vegetarian/.test(k) && !/Vegan/.test(k)), `keywords: ${kw}`);
});

test('cuisine hub tiles: /en/recipes/spain/ shows no Vegan tile tag', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public/en/recipes/spain/index.html'), 'utf8');
  assert.ok(!/>Vegan</.test(html), 'a tile still prints the Vegan label');
});

test('all three builders route tags through the shared displayTags rule', () => {
  for (const f of ['scripts/generate-content.mjs', 'scripts/build-search-index.mjs', 'scripts/build-full-index.mjs']) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.match(s, /import \{ displayTags \}\s+from '\.\.\/public\/js\/recipe-lookup\.js'/, `${f} imports displayTags`);
    assert.match(s, /displayTags\(/, `${f} calls displayTags`);
  }
});
