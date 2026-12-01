#!/usr/bin/env node
// FD-003 — validate an enrichment overlay against the schema AND the corpus.
//
//   node scripts/enrichment/validate.mjs <overlay.json>                 # real corpus (public/js/recipes.js)
//   node scripts/enrichment/validate.mjs <overlay.json> --corpus <c.json> # a fixture corpus (tests)
//
// Corpus checks: every recipe id exists; every ingredient `line` exists in
// ingredients[<lc>] of ALL 14 locales; every canonical id exists in
// scripts/taxonomy/ingredients.mjs. Units/allergens/etc. come from schema.mjs.
// Exit 0 = valid, 1 = invalid (one readable error per line), 2 = usage/IO error.
// Read-only: never writes anything.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateShape } from './schema.mjs';
import { INGREDIENT_IDS } from '../taxonomy/ingredients.mjs';

export const LOCALES = Object.freeze(['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko']);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// corpus = { recipes: [{ id, ingredients: { <lc>: string[] } }], ingredientIds: Set<string> }
export async function loadCorpus(corpusFile = null) {
  if (corpusFile) {
    const c = JSON.parse(fs.readFileSync(corpusFile, 'utf8'));
    return { recipes: c.recipes, ingredientIds: new Set(c.ingredientIds || INGREDIENT_IDS) };
  }
  const { recipes } = await import(pathToFileURL(path.join(ROOT, 'public/js/recipes.js')).href);
  return { recipes: recipes.map(r => ({ id: r.id, ingredients: r.ingredients })), ingredientIds: new Set(INGREDIENT_IDS) };
}

export function validateOverlay(overlay, corpus) {
  const errors = validateShape(overlay);
  if (!overlay || typeof overlay !== 'object' || !overlay.recipes || typeof overlay.recipes !== 'object') return errors;
  const byId = new Map(corpus.recipes.map(r => [String(r.id), r]));
  for (const [id, rec] of Object.entries(overlay.recipes)) {
    const at = `recipes["${id}"]`;
    const r = byId.get(id);
    if (!r) { errors.push(`${at}: unknown recipe id ${id} (not in the corpus)`); continue; }
    for (const [i, ing] of (Array.isArray(rec?.ingredients) ? rec.ingredients : []).entries()) {
      const w = `${at}.ingredients[${i}]`;
      if (Number.isInteger(ing?.line) && ing.line >= 0) {
        const short = LOCALES.filter(lc => !Array.isArray(r.ingredients?.[lc]) || ing.line >= r.ingredients[lc].length);
        if (short.length) errors.push(`${w}.line: line ${ing.line} does not exist in locale(s) ${short.join(', ')}`);
      }
      const cid = ing?.canonical?.value;
      if (typeof cid === 'string' && cid && !corpus.ingredientIds.has(cid)) errors.push(`${w}.canonical.value: "${cid}" is not a canonical ingredient id (scripts/taxonomy/ingredients.mjs)`);
    }
  }
  return errors;
}

async function main(argv) {
  const args = [...argv];
  const ci = args.indexOf('--corpus');
  const corpusFile = ci >= 0 ? args.splice(ci, 2)[1] : null;
  const file = args[0];
  if (!file || (ci >= 0 && !corpusFile)) { console.error('usage: validate.mjs <overlay.json> [--corpus <corpus.json>]'); return 2; }
  let overlay;
  try { overlay = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { console.error(`cannot read ${file}: ${e.message}`); return 2; }
  let corpus;
  try { corpus = await loadCorpus(corpusFile); } catch (e) { console.error(`cannot load corpus: ${e.message}`); return 2; }
  const errors = validateOverlay(overlay, corpus);
  if (errors.length) {
    console.error(`INVALID ${file} — ${errors.length} error(s):`);
    for (const e of errors) console.error(`  - ${e}`);
    return 1;
  }
  console.log(`VALID ${file} (${Object.keys(overlay.recipes).length} recipe(s))`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(code => process.exit(code));
}
