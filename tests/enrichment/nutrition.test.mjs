// FD-005 — pilot nutrition drafts from USDA FoodData Central (SB-02).
// Runs on the small extracted subset (data/enrichment/fdc-subset.json); the
// 54 MB FDC dataset is not needed to reproduce the values.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildNutrition, lineGrams, OUT_REL } from '../../scripts/enrichment/build-nutrition.mjs';
import { validateShape, FORMAT } from '../../scripts/enrichment/schema.mjs';
import { validateOverlay, loadCorpus } from '../../scripts/enrichment/validate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = rel => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const draft = () => read(OUT_REL);
const subset = () => read('data/enrichment/fdc-subset.json');

test('the draft overlay is exactly what build-nutrition.mjs produces from the committed inputs', () => {
  assert.deepEqual(draft(), buildNutrition().overlay);
});

test('draft overlay: valid against the real corpus, nutrition-draft stage, verified:false, database source with FDC refs', async () => {
  const o = draft();
  assert.equal(o.stage, 'nutrition-draft');
  assert.deepEqual(validateOverlay(o, await loadCorpus()), []);
  for (const [id, rec] of Object.entries(o.recipes)) {
    assert.deepEqual(Object.keys(rec), ['nutritionPerServing'], id);
    const n = rec.nutritionPerServing;
    assert.equal(n.verified, false); assert.equal(n.source, 'database');
    assert.match(n.ref, /^USDA FoodData Central SR Legacy 2018-04, fdcId \d+/);
  }
  assert.deepEqual(Object.keys(o.recipes).sort(), ['15', '25', '30']);
});

test('Atwater consistency within 15 % for every computed recipe (AC2)', () => {
  const { report } = buildNutrition();
  for (const r of report.filter(x => !x.error)) assert.ok(r.atwaterDiffPct <= 15, `${r.id} ${r.name}: ${r.atwaterDiffPct}%`);
});

test('not-computed recipes are explained, never estimated (AC2 "or explained")', () => {
  const { notComputed, overlay } = buildNutrition();
  assert.match(notComputed['9'], /bone-in/); assert.match(notComputed['202'], /mascarpone/);
  assert.equal(overlay.recipes['9'], undefined); assert.equal(overlay.recipes['202'], undefined);
});

test('FDC subset: every mapped food present, values per 100 g (sanity anchors)', () => {
  const s = subset(); const map = read('data/enrichment/fdc-line-map.json');
  for (const r of Object.values(map.recipes)) for (const l of Object.values(r.lines)) assert.ok(s.foods[l.fdcId], `fdcId ${l.fdcId}`);
  assert.equal(s.foods['169655'].per100g.kcal, 387); // granulated sugar
  assert.equal(s.foods['171413'].per100g.fat_g, 100); // olive oil
  assert.match(s.source, /CC0 1\.0/);
});

test('unit conversion rules: g, ml via cup weight, derived spoons, sized and unsized pieces, stated grams win', () => {
  const s = subset().foods;
  assert.deepEqual(lineGrams(s['168894'], { amount: 200, unit: 'g' }, '200g plain flour'), { grams: 200, how: 'g' });
  assert.ok(Math.abs(lineGrams(s['171265'], { amount: 240, unit: 'ml' }, '240ml whole milk').grams - 240 * 244 / 236.588) < 1e-9);
  assert.equal(lineGrams(s['169655'], { amount: 1, unit: 'tbsp' }, '1 tbsp sugar').how, 'derived from FDC tsp portion');
  assert.equal(lineGrams(s['171287'], { amount: 2, unit: 'piece' }, '2 large eggs').grams, 100);
  assert.match(lineGrams(s['170005'], { amount: 4, unit: 'piece' }, '4 spring onions').how, /unsized count — assumption/);
  assert.equal(lineGrams(s['170457'], { amount: 3, unit: 'piece' }, 'x', { grams: 300, gramsFrom: 'recipe' }).grams, 300);
  // Greek yogurt has no household portions in SR Legacy → a spoon amount is refused, not guessed
  assert.match(lineGrams(s['171304'], { amount: 1, unit: 'tbsp' }, '1 tbsp Greek yogurt').error, /no FDC portion/);
});

test('schema: nutrition-draft stage refuses verified values, other fields, non-database sources, missing ref', () => {
  const ok = { value: { kcal: 100, protein_g: 1, carbs_g: 1, fat_g: 1 }, source: 'database', verified: false, updatedAt: '2026-11-22', ref: 'fdc 1' };
  const mk = rec => validateShape({ format: FORMAT, stage: 'nutrition-draft', recipes: { 999999: rec } }).join(' | ');
  assert.equal(mk({ nutritionPerServing: ok }), '');
  assert.match(mk({ nutritionPerServing: { ...ok, verified: true, ref: 'x', source: 'database' } }), /must be verified:false/);
  assert.match(mk({ nutritionPerServing: { ...ok, source: 'heuristic' } }), /must cite source "database"/);
  const { ref, ...noRef } = ok;
  assert.match(mk({ nutritionPerServing: noRef }), /needs a "ref"/);
  assert.match(mk({ nutritionPerServing: ok, diet: { value: { vegetarian: true, vegan: false }, source: 'heuristic', verified: false, updatedAt: '2026-11-22' } }), /carries nutritionPerServing only/);
});
