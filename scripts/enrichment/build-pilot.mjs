#!/usr/bin/env node
// FD-004 — build the pilot overlay (data/enrichment/pilot.overlay.json) for the
// 20 recipes hand-curated in scripts/taxonomy/pilot.mjs.
//
//   node scripts/enrichment/build-pilot.mjs           # print summary, write nothing
//   node scripts/enrichment/build-pilot.mjs --write   # (re)write the overlay
//
// Deterministic and machine-derived ONLY — every value is source "heuristic",
// verified false. Per ingredient line (index-aligned across the 14 locales):
//   • canonical: the line's concept from the existing suggester
//     (scripts/migrate/lib.mjs), accepted only if it is one of the 69 taxonomy
//     ids (scripts/taxonomy/ingredients.mjs) AND in the recipe's hand-curated
//     pilot list (scripts/taxonomy/pilot.mjs) — the human cross-check;
//   • quantity: parsed from the EN line ({amount, unit} with the contract's
//     unit list) and accepted only if the same number leads the line in at
//     least two of de/ro/fr/es — otherwise not guessed;
//   • anything not resolved is listed in `unresolved` with the reason.
// No nutrition, allergen or diet value is ever produced (owner condition
// 2026-10-14); the overlay is marked stage "pilot", which the validator uses to
// reject such values. The file lives outside public/ and is read by nothing
// that builds pages, search indexes, JSON-LD or PDFs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recipes } from '../../public/js/recipes.js';
import { PILOT } from '../taxonomy/pilot.mjs';
import { INGREDIENT_IDS, INGREDIENTS } from '../taxonomy/ingredients.mjs';
import { buildKnown, suggestLine } from '../migrate/lib.mjs';
import { FORMAT } from './schema.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_REL = 'data/enrichment/pilot.overlay.json';
export const UPDATED_AT = '2026-11-22';
const CROSS_LOCALES = ['de', 'ro', 'fr', 'es'];
const FRACTIONS = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
const UNIT_MAP = {
  g: 'g', gram: 'g', grams: 'g', kg: 'kg', kilogram: 'kg', kilograms: 'kg',
  ml: 'ml', millilitre: 'ml', millilitres: 'ml', milliliter: 'ml', milliliters: 'ml',
  l: 'l', litre: 'l', litres: 'l', liter: 'l', liters: 'l',
  tbsp: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp', tsp: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp',
  cup: 'cup', cups: 'cup', clove: 'clove', cloves: 'clove', slice: 'slice', slices: 'slice',
  can: 'can', cans: 'can', tin: 'can', tins: 'can', bunch: 'bunch', bunches: 'bunch',
};
// Count units that may stand after the noun ("2 garlic cloves", "3 slices bread").
const COUNT_UNITS = new Set(['clove', 'slice', 'can', 'bunch']);
// Measures that make the amount imprecise ("2 heaped tbsp") — never normalized.
const IMPRECISE = new Set(['heaped', 'heaping', 'level', 'rounded', 'scant', 'generous']);
// Unit-like words outside the contract's list — never mapped.
const OTHER_UNITS = new Set(['pinch', 'pinches', 'dash', 'dashes', 'handful', 'handfuls', 'knob', 'sprig', 'sprigs', 'stalk', 'stalks',
  'piece', 'pieces', 'cm', 'mm', 'inch', 'inches', 'oz', 'lb', 'lbs', 'ear', 'ears', 'stick', 'sticks', 'leaf', 'leaves',
  'head', 'heads', 'sheet', 'sheets', 'packet', 'packets', 'pack', 'packs', 'bag', 'bags', 'jar', 'jars', 'bottle', 'bottles',
  'drop', 'drops', 'cube', 'cubes', 'fillet', 'fillets', 'wedge', 'wedges', 'rasher', 'rashers']);
// Size/quality words that may precede a counted noun ("2 large onions").
const SIZE_ADJ = new Set(['large', 'small', 'medium', 'big', 'whole', 'ripe', 'fresh', 'firm', 'very', 'extra', 'extra-large',
  'free-range', 'organic', 'hass', 'red', 'white', 'yellow', 'green', 'brown', 'spring']);
// Lines where a taxonomy word names a DIFFERENT ingredient.
const DISTINCT = [
  { id: 'lime', re: /\b(kaffir|makrut)\b|\blime\s+leaf|\blime\s+leaves/i },
  { id: 'potato', re: /\bsweet\s+potato/i },
  { id: 'egg', re: /\begg\s+noodles?\b|\begg\s+wash\b/i },
];
const stem = t => t.toLowerCase().replace(/(oes|es|s)$/, m => (m === 'oes' ? 'o' : ''));

const P = value => ({ value, source: 'heuristic', verified: false, updatedAt: UPDATED_AT });
const round = n => Math.round(n * 1000) / 1000;

// Leading number of a line: "400g", "1.5 kg", "1/2 tsp", "½ tsp", "1 ½ cups".
export function leadingNumber(line) {
  const s = String(line || '').trim();
  let m = /^(\d+)\s*([½¼¾⅓⅔⅛])/.exec(s); // "1 ½" and "2½"
  if (m) return { n: round(+m[1] + FRACTIONS[m[2]]), rest: s.slice(m[0].length) };
  m = /^([½¼¾⅓⅔⅛])/.exec(s);
  if (m) return { n: round(FRACTIONS[m[1]]), rest: s.slice(1) };
  m = /^(\d+)\s*\/\s*(\d+)/.exec(s);
  if (m) return { n: round(+m[1] / +m[2]), rest: s.slice(m[0].length) };
  m = /^(\d+(?:[.,]\d+)?)/.exec(s);
  if (m) return { n: round(parseFloat(m[1].replace(',', '.'))), rest: s.slice(m[0].length) };
  return null;
}

// EN quantity → { amount, unit } or { reason } when it must not be guessed.
// A unit is taken only when it is written: directly after the number ("400g",
// "2½ cups"), or a count unit after the noun ("2 garlic cloves"). A bare count
// ("2 large onions") becomes `piece` ONLY when the counted noun is the line's
// confirmed canonical ingredient itself (pass its id); anything else is
// unresolved — nothing defaults to `piece`.
export function parseEnQuantity(line, canonicalId = null) {
  const s = String(line || '').trim();
  if (/^\d+(?:[.,]\d+)?\s*[-–]\s*\d/.test(s)) return { reason: 'quantity is a range' };
  const lead = leadingNumber(s);
  if (!lead) return { reason: 'no leading quantity (e.g. "to taste" / garnish)' };
  if (/\+\s*\d|\bplus\s+\d|;\s*\d|\band\s+\d|\band\s+an?\s/i.test(s)) return { reason: 'compound quantity (several items on one line)' };
  if (/^[^:]{1,40}:/.test(s) && (s.match(/,/g) || []).length >= 2) return { reason: 'compound quantity (labelled list of items)' };
  if (!(lead.n > 0)) return { reason: 'non-positive quantity' };
  if (/^\s*[x×]\s*\d/i.test(lead.rest)) return { reason: 'multiplied quantity ("N x …") — not normalized' };
  const head = lead.rest.toLowerCase().replace(/\([^)]*\)/g, ' ').split(/[,;]/)[0];
  const toks = head.match(/[a-zà-ÿ][a-zà-ÿ-]*/g) || [];
  if (!toks.length) return { reason: 'no unit or noun after the quantity' };
  const t0 = toks[0];
  if (IMPRECISE.has(t0)) return { reason: `imprecise measure "${t0}"` };
  if (UNIT_MAP[t0]) return { amount: lead.n, unit: UNIT_MAP[t0] };
  if (OTHER_UNITS.has(t0)) return { reason: `unit "${t0}" is not in the contract's unit list` };
  const cu = toks.find(t => UNIT_MAP[t] && COUNT_UNITS.has(UNIT_MAP[t]));
  if (cu) return { amount: lead.n, unit: UNIT_MAP[cu] };
  const other = toks.find(t => UNIT_MAP[t] || OTHER_UNITS.has(t) || IMPRECISE.has(t));
  if (other) return { reason: `unit word "${other}" is not directly after the quantity — not normalized` };
  if (!canonicalId) return { reason: 'count without a unit and no confirmed ingredient — not guessed' };
  const noun = toks.find(t => !SIZE_ADJ.has(t));
  const aliasWords = new Set((INGREDIENTS[canonicalId]?.en || []).flatMap(a => a.split(/\s+/)).map(stem));
  if (noun && aliasWords.has(stem(noun))) return { amount: lead.n, unit: 'piece' };
  return { reason: `counted noun "${noun || '?'}" is not the ingredient "${canonicalId}" itself — not guessed` };
}

// The line's canonical id, or a reason. Precision rules (review 1):
//   • purpose clauses are cut before matching ("Pinch of salt for the egg whites"
//     is salt, not egg);
//   • a line listing several ingredients/alternatives gets no single id;
//   • a taxonomy word naming a different ingredient ("kaffir lime leaves") is rejected;
//   • the id must be one of the 69 taxonomy ids AND in the recipe's curated list.
function canonicalFor(id, line, known) {
  if (/;\s*\d/.test(line)) return { reason: 'several ingredients on one line (";"-separated) — no single canonical id' };
  if (/^[^:]{1,40}:/.test(line) && (line.match(/,/g) || []).length >= 2) return { reason: 'several ingredients on one line (labelled list "…: a, b, c") — no single canonical id' };
  const core = line.replace(/\([^)]*\)/g, ' ').split(/\s(?:for|to serve|to finish|to garnish|to taste)\b/i)[0];
  // Ingredient lists live in the head (before the first comma: "X and Y",
  // "X or Y") or as numbered comma items ("1 cinnamon stick, 2 cloves, …");
  // text after a comma is otherwise preparation ("julienned", "drained").
  const segs = core.split(',');
  const isPrep = p => /^(plus|to|for|with|about|in|on|at|until|cut|optional|finely|thinly|roughly|well)\b/i.test(p)
    || /(ed|only)$/i.test(p.trim().split(/\s+/).pop() || '');
  const adjOnly = p => (p.toLowerCase().match(/[a-zà-ÿ-]+/g) || []).every(w => SIZE_ADJ.has(w));
  const parts = [...segs[0].split(/\band\b|&|\bor\b/i), ...segs.slice(1).filter(p => /^\s*\d/.test(p))]
    .map(p => p.trim()).filter(Boolean).filter(p => !isPrep(p) && !adjOnly(p));
  const named = parts.map(p => suggestLine(+id, p, known)).filter(sg => ['matched', 'new_concept', 'ambiguous'].includes(sg.status));
  const distinctIds = new Set(named.flatMap(sg => (sg.suggestedIds.length ? sg.suggestedIds : [sg.normalized])));
  if (distinctIds.size >= 2) return { reason: `several ingredients or alternatives on one line (${[...distinctIds].slice(0, 4).join(', ')}) — no single canonical id` };
  const sug = suggestLine(+id, core, known);
  const ids = sug.suggestedIds.filter(x => INGREDIENT_IDS.has(x));
  if (sug.status !== 'matched') return { reason: `no single concept (${sug.status}${sug.note ? `: ${sug.note}` : ''})` };
  if (ids.length !== 1) return { reason: `concept "${sug.suggestedIds.join(',')}" is not one of the 69 taxonomy ids` };
  const d = DISTINCT.find(x => x.id === ids[0] && x.re.test(line));
  if (d) return { reason: `"${ids[0]}" word names a different ingredient here — needs review` };
  if (!PILOT[id].ingredientIds.includes(ids[0])) return { reason: `concept "${ids[0]}" is not in this recipe's curated pilot list (needs review)` };
  return { id: ids[0] };
}

export function buildPilotOverlay() {
  const known = buildKnown();
  const byId = new Map(recipes.map(r => [String(r.id), r]));
  const out = { format: FORMAT, stage: 'pilot', recipes: {} };
  const coverage = [];
  for (const id of Object.keys(PILOT).sort((a, b) => a - b)) {
    const r = byId.get(id);
    const ingredients = [];
    let both = 0, partial = 0, none = 0;
    r.ingredients.en.forEach((line, i) => {
      const entry = { line: i };
      const reasons = [];
      const can = canonicalFor(id, line, known);
      if (can.id) entry.canonical = P(can.id); else reasons.push(can.reason);
      let q = parseEnQuantity(line, can.id || null);
      // a quantity on a multi-item line ("2 tsp caraway seeds, salt and pepper")
      // is kept only if the line's ingredient is confirmed — otherwise it is
      // unclear which item it belongs to
      if (!q.reason && !can.id && /,.*\b(and|or)\b/i.test(line)) q = { reason: 'quantity on a multi-item line without a confirmed ingredient — not attributed' };
      if (q.reason) reasons.push(q.reason);
      else {
        // Cross-check: the same number must lead the line in ≥ 2 other locales.
        // (Same number parser, but it is exercised by the leadingNumber tests
        // incl. "2½"; the unit is decided from the EN text only.)
        const agree = CROSS_LOCALES.filter(lc => leadingNumber(r.ingredients[lc]?.[i])?.n === q.amount);
        if (agree.length >= 2) entry.quantity = P({ amount: q.amount, unit: q.unit });
        else reasons.push(`quantity ${q.amount} not confirmed by two of ${CROSS_LOCALES.join('/')} (agree: ${agree.join(',') || 'none'})`);
      }
      if (reasons.length) entry.unresolved = reasons.join('; ');
      const c = !!entry.canonical, qq = !!entry.quantity;
      if (c && qq) both++; else if (c || qq) partial++; else none++;
      ingredients.push(entry);
    });
    out.recipes[id] = { ingredients };
    coverage.push({ id: +id, name: r.name.en, lines: ingredients.length, resolved: both, partial, unresolved: none });
  }
  return { overlay: out, coverage };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { overlay, coverage } = buildPilotOverlay();
  for (const c of coverage) console.log(`${String(c.id).padStart(4)} ${c.name.padEnd(36)} lines ${String(c.lines).padStart(2)}  resolved ${String(c.resolved).padStart(2)}  partial ${String(c.partial).padStart(2)}  unresolved ${String(c.unresolved).padStart(2)}`);
  const t = coverage.reduce((a, c) => ({ lines: a.lines + c.lines, resolved: a.resolved + c.resolved, partial: a.partial + c.partial, unresolved: a.unresolved + c.unresolved }), { lines: 0, resolved: 0, partial: 0, unresolved: 0 });
  console.log(`TOTAL lines ${t.lines}  fully resolved ${t.resolved}  partial ${t.partial}  unresolved ${t.unresolved}`);
  if (process.argv.includes('--write')) {
    const file = path.join(ROOT, OUT_REL);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(overlay, null, 2) + '\n');
    console.log(`wrote ${OUT_REL}`);
  }
}
