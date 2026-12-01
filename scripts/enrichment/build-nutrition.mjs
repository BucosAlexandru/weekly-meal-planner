#!/usr/bin/env node
// FD-005 — pilot nutrition per serving from USDA FoodData Central (owner
// decision SB-02, 2026-11-22: computed at ingredient level, every value
// unverified until a human verifies it).
//
//   node scripts/enrichment/build-nutrition.mjs          # report, write nothing
//   node scripts/enrichment/build-nutrition.mjs --write  # (re)write the draft overlay
//
// Inputs: data/enrichment/pilot.overlay.json (quantities, FD-004),
// data/enrichment/fdc-line-map.json (line → FDC food, hand-curated),
// data/enrichment/fdc-subset.json (FDC values per 100 g + portions).
// Output: data/enrichment/pilot-nutrition.overlay.json, stage "nutrition-draft":
// nutritionPerServing only, source "database", verified false, ref = FDC ids.
//
// Method (all rules explicit, no hidden defaults):
//   grams per line = weight stated in the recipe text (map "grams") if present;
//     else g/kg directly; ml/l via the FDC cup weight (g per 236.588 ml);
//     tbsp/tsp/cup via the matching FDC household portion, or derived from
//     another FDC spoon/cup portion (1 cup = 16 tbsp = 48 tsp); clove via the
//     FDC clove portion; piece via the FDC portion named by the line's size
//     word (large/medium/small/extra large), else FDC "medium" (assumption,
//     flagged in the report).
//   nutrients = grams / 100 × FDC per-100 g values; summed per recipe; divided
//   by recipes.js `servings`; salt_g = sodium_mg × 2.5 / 1000.
//   Lines listed under "excluded" in the map are left out (reason recorded).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recipes } from '../../public/js/recipes.js';
import { FORMAT } from './schema.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_REL = 'data/enrichment/pilot-nutrition.overlay.json';
export const UPDATED_AT = '2026-11-22';
const ML_PER_CUP = 236.588;
const read = rel => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

const SPOON = { tbsp: /^(tbsp|tablespoon)/i, tsp: /^(tsp|teaspoon)/i, cup: /^cup\b(?!\s*(chopped|sliced|slices|cherry|sprigs|,))/i };
function portionGrams(food, unit) {
  const p = food.portions.find(x => SPOON[unit]?.test(x.modifier.trim()));
  return p ? p.grams / p.amount : null;
}
function spoonGrams(food, unit) {
  const direct = portionGrams(food, unit);
  if (direct) return { g: direct, how: `FDC ${unit} portion` };
  const tbsp = portionGrams(food, 'tbsp'), tsp = portionGrams(food, 'tsp'), cup = portionGrams(food, 'cup');
  const factor = { tbsp: { tsp: 3, cup: 1 / 16 }, tsp: { tbsp: 1 / 3, cup: 1 / 48 }, cup: { tbsp: 16, tsp: 48 } }[unit];
  for (const [from, f] of Object.entries(factor)) {
    const base = { tbsp, tsp, cup }[from];
    if (base) return { g: base * f, how: `derived from FDC ${from} portion` };
  }
  return null;
}

export function lineGrams(food, q, lineText, override) {
  if (override?.grams) return { grams: override.grams, how: override.gramsFrom || 'stated in recipe' };
  const { amount, unit } = q;
  if (unit === 'g') return { grams: amount, how: 'g' };
  if (unit === 'kg') return { grams: amount * 1000, how: 'kg' };
  if (unit === 'ml' || unit === 'l') {
    const cup = portionGrams(food, 'cup');
    if (!cup) return { error: 'no FDC cup portion to convert ml' };
    const ml = unit === 'l' ? amount * 1000 : amount;
    return { grams: ml * cup / ML_PER_CUP, how: 'ml via FDC cup weight' };
  }
  if (['tbsp', 'tsp', 'cup'].includes(unit)) {
    const s = spoonGrams(food, unit);
    return s ? { grams: amount * s.g, how: s.how } : { error: `no FDC portion for ${unit}` };
  }
  if (unit === 'clove') {
    const p = food.portions.find(x => /^clove/i.test(x.modifier.trim()));
    return p ? { grams: amount * p.grams / p.amount, how: 'FDC clove portion' } : { error: 'no FDC clove portion' };
  }
  if (unit === 'piece') {
    const size = /\b(extra large|large|medium|small)\b/i.exec(lineText)?.[1]?.toLowerCase();
    const want = size || 'medium';
    const p = food.portions.find(x => x.modifier.trim().toLowerCase().startsWith(want));
    if (!p) return { error: `no FDC "${want}" portion` };
    return { grams: amount * p.grams / p.amount, how: size ? `FDC "${size}" portion` : 'FDC "medium" portion (unsized count — assumption)' };
  }
  return { error: `unit ${unit} not convertible` };
}

const r1 = n => Math.round(n * 10) / 10;

export function buildNutrition() {
  const pilot = read('data/enrichment/pilot.overlay.json');
  const map = read('data/enrichment/fdc-line-map.json');
  const subset = read('data/enrichment/fdc-subset.json');
  const out = { format: FORMAT, stage: 'nutrition-draft', recipes: {} };
  const report = [];
  for (const [id, m] of Object.entries(map.recipes)) {
    const r = recipes.find(x => String(x.id) === id);
    const rows = []; const tot = { kcal: 0, protein_g: 0, fat_g: 0, carbs_g: 0, fiber_g: 0, sugar_g: 0, sodium_mg: 0 };
    let error = null;
    for (const e of pilot.recipes[id].ingredients) {
      const lineText = r.ingredients.en[e.line];
      if (m.excluded[e.line] !== undefined) { rows.push({ line: e.line, text: lineText, excluded: m.excluded[e.line] }); continue; }
      const mp = m.lines[e.line];
      if (!mp) { error = `line ${e.line} is neither mapped nor excluded`; break; }
      if (!e.quantity && !mp.grams) { error = `line ${e.line} has no resolved quantity`; break; }
      const food = subset.foods[mp.fdcId];
      if (!food) { error = `fdcId ${mp.fdcId} missing from fdc-subset.json`; break; }
      const g = lineGrams(food, e.quantity?.value || {}, lineText, mp);
      if (g.error) { error = `line ${e.line}: ${g.error}`; break; }
      const contrib = {};
      for (const k of Object.keys(tot)) { contrib[k] = (food.per100g[k] || 0) * g.grams / 100; tot[k] += contrib[k]; }
      rows.push({ line: e.line, text: lineText, fdcId: mp.fdcId, food: food.description, grams: r1(g.grams), how: g.how, kcal: r1(contrib.kcal) });
    }
    if (error) { report.push({ id: +id, name: r.name.en, error }); continue; }
    const s = r.servings || 4;
    const per = Object.fromEntries(Object.entries(tot).map(([k, v]) => [k, v / s]));
    const value = { kcal: Math.round(per.kcal), protein_g: r1(per.protein_g), carbs_g: r1(per.carbs_g), fat_g: r1(per.fat_g), fiber_g: r1(per.fiber_g), sugar_g: r1(per.sugar_g), salt_g: r1(per.sodium_mg * 2.5 / 1000) };
    const atwater = 4 * per.protein_g + 4 * per.carbs_g + 9 * per.fat_g;
    const ids = [...new Set(rows.filter(x => x.fdcId).map(x => x.fdcId))];
    out.recipes[id] = { nutritionPerServing: { value, source: 'database', verified: false, updatedAt: UPDATED_AT, ref: `USDA FoodData Central SR Legacy 2018-04, fdcId ${ids.join(', ')}; method: scripts/enrichment/build-nutrition.mjs` } };
    report.push({ id: +id, name: r.name.en, servings: s, value, atwaterKcal: Math.round(atwater), atwaterDiffPct: r1(Math.abs(per.kcal - atwater) / per.kcal * 100), current: r.nutrition || null, rows });
  }
  return { overlay: out, report, notComputed: map.notComputed };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { overlay, report, notComputed } = buildNutrition();
  for (const x of report) {
    if (x.error) { console.log(`${x.id} ${x.name}: NOT COMPUTED — ${x.error}`); continue; }
    console.log(`${x.id} ${x.name} (÷${x.servings}): ${JSON.stringify(x.value)} | Atwater ${x.atwaterKcal} kcal (Δ ${x.atwaterDiffPct}%) | recipes.js: ${JSON.stringify(x.current)}`);
    for (const r of x.rows) console.log(`   [${r.line}] ${r.excluded ? `EXCLUDED — ${r.excluded}` : `${r.grams} g ${r.food} (${r.how}) = ${r.kcal} kcal`}`);
  }
  for (const [k, v] of Object.entries(notComputed)) console.log(`not computed ${k}: ${v}`);
  if (process.argv.includes('--write')) {
    fs.writeFileSync(path.join(ROOT, OUT_REL), JSON.stringify(overlay, null, 2) + '\n');
    console.log(`wrote ${OUT_REL}`);
  }
}
