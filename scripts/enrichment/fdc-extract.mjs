#!/usr/bin/env node
// FD-005 — extract the USDA FoodData Central SR Legacy rows the pilot nutrition
// needs into a small, reviewable file (data/enrichment/fdc-subset.json), so the
// build is reproducible without the 54 MB dataset.
//
//   node scripts/enrichment/fdc-extract.mjs <dir with SR Legacy CSVs>
//
// Input: FoodData_Central_sr_legacy_food_csv_2018-04 (food.csv, nutrient.csv,
// food_nutrient.csv, food_portion.csv, measure_unit.csv). Source: U.S.
// Department of Agriculture, Agricultural Research Service. FoodData Central,
// SR Legacy (April 2018), fdc.nal.usda.gov — CC0 1.0. SR Legacy nutrient
// amounts are per 100 g of food.
// Only the fdcIds referenced by data/enrichment/fdc-line-map.json are kept.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const MAP_REL = 'data/enrichment/fdc-line-map.json';
export const SUBSET_REL = 'data/enrichment/fdc-subset.json';
// FDC nutrient ids → contract keys (SR Legacy units: kcal, g, g, g, g, g, mg)
export const NUTRIENTS = Object.freeze({ 1008: 'kcal', 1003: 'protein_g', 1004: 'fat_g', 1005: 'carbs_g', 1079: 'fiber_g', 2000: 'sugar_g', 1093: 'sodium_mg' });

function parseCsv(file) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
  const split = l => { const o = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { o.push(cur); cur = ''; } else cur += ch; } o.push(cur); return o; };
  const head = split(lines.shift());
  return lines.map(l => { const r = split(l); return Object.fromEntries(head.map((k, i) => [k, r[i]])); });
}

export function extract(csvDir, wanted) {
  const want = new Set(wanted.map(String));
  const food = parseCsv(path.join(csvDir, 'food.csv')).filter(f => want.has(f.fdc_id));
  const units = Object.fromEntries(parseCsv(path.join(csvDir, 'measure_unit.csv')).map(u => [u.id, u.name]));
  const portions = parseCsv(path.join(csvDir, 'food_portion.csv')).filter(p => want.has(p.fdc_id));
  const out = {};
  for (const f of food) out[f.fdc_id] = { description: f.description, dataType: f.data_type, per100g: {}, portions: [] };
  // food_nutrient.csv is large: stream it line by line
  const fn = fs.readFileSync(path.join(csvDir, 'food_nutrient.csv'), 'utf8');
  let start = 0; let head = null;
  while (start < fn.length) {
    let end = fn.indexOf('\n', start); if (end < 0) end = fn.length;
    const line = fn.slice(start, end).replace(/\r$/, ''); start = end + 1;
    if (!line) continue;
    const cells = line.split(',').map(c => c.replace(/^"|"$/g, ''));
    if (!head) { head = cells; continue; }
    const row = Object.fromEntries(head.map((k, i) => [k, cells[i]]));
    if (!want.has(row.fdc_id)) continue;
    const key = NUTRIENTS[row.nutrient_id];
    if (key && out[row.fdc_id]) out[row.fdc_id].per100g[key] = Number(row.amount);
  }
  for (const p of portions) out[p.fdc_id]?.portions.push({ amount: Number(p.amount), unit: units[p.measure_unit_id] || '', modifier: p.modifier || p.portion_description || '', grams: Number(p.gram_weight) });
  const missing = [...want].filter(id => !out[id]);
  return { foods: out, missing };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir) { console.error('usage: fdc-extract.mjs <SR Legacy CSV dir>'); process.exit(2); }
  const map = JSON.parse(fs.readFileSync(path.join(ROOT, MAP_REL), 'utf8'));
  const ids = [...new Set(Object.values(map.recipes).flatMap(r => Object.values(r.lines).map(l => l.fdcId)))];
  const { foods, missing } = extract(dir, ids);
  if (missing.length) { console.error(`fdcIds not found: ${missing.join(', ')}`); process.exit(1); }
  const doc = { source: map.source, basis: 'per 100 g (SR Legacy)', nutrients: NUTRIENTS, foods };
  fs.writeFileSync(path.join(ROOT, SUBSET_REL), JSON.stringify(doc, null, 2) + '\n');
  console.log(`wrote ${SUBSET_REL}: ${Object.keys(foods).length} foods`);
}
