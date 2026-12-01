// FD-003 — enrichment overlay contract: schema + corpus validator.
// Fixtures are synthetic (recipe ids 999999/999998, source "fixture",
// verified false); no value is derived from a real recipe.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateShape, checkProvenance, UNITS, ALLERGENS, FORMAT } from '../../scripts/enrichment/schema.mjs';
import { validateOverlay, loadCorpus } from '../../scripts/enrichment/validate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(HERE, 'fixtures');
const CLI = path.resolve(HERE, '../../scripts/enrichment/validate.mjs');
const CORPUS = path.join(FIX, 'corpus.fixture.json');
const read = f => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const cli = (...args) => { const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };

test('vocabulary: EU-14 allergens, explicit unit list, versioned format', () => {
  assert.equal(ALLERGENS.length, 14);
  assert.ok(UNITS.includes('g') && UNITS.includes('ml') && !UNITS.includes('handful'));
  assert.equal(FORMAT, 'meal-planner-enrichment/2');
});

test('provenance: heuristic or fixture data can never pass as verified', () => {
  const at = (p) => { const e = []; checkProvenance(p, 'x', e); return e; };
  assert.deepEqual(at({ value: 1, source: 'fixture', verified: false, updatedAt: '2026-01-01' }), []);
  assert.match(at({ value: 1, source: 'heuristic', verified: true, updatedAt: '2026-01-01', ref: 'r' }).join(), /not allowed for source "heuristic"/);
  assert.match(at({ value: 1, source: 'fixture', verified: true, updatedAt: '2026-01-01', ref: 'r' }).join(), /not allowed for source "fixture"/);
  assert.match(at({ value: 1, source: 'database', verified: true, updatedAt: '2026-01-01' }).join(), /needs a "ref"/);
  assert.deepEqual(at({ value: 1, source: 'database', verified: true, updatedAt: '2026-01-01', ref: 'fdc:123' }), []);
  assert.match(at({ value: 1, source: 'manual', verified: 'yes', updatedAt: '2026-01-01' }).join(), /"verified" must be true or false/);
  assert.match(at({ value: 1, source: 'guess', verified: false, updatedAt: 'yesterday' }).join(), /source must be one of.*updatedAt/s);
});

test('fixtures are synthetic: only ids 999999/999998, source fixture, never verified', () => {
  for (const f of fs.readdirSync(FIX).filter(f => f.endsWith('.overlay.json'))) {
    const o = read(f);
    const walk = (v) => {
      if (v && typeof v === 'object') {
        if ('source' in v && 'verified' in v && f === 'valid.overlay.json') { assert.equal(v.source, 'fixture', f); assert.equal(v.verified, false, f); }
        Object.values(v).forEach(walk);
      }
    };
    walk(o);
    if (f === 'valid.overlay.json') assert.deepEqual(Object.keys(o.recipes), ['999999']);
  }
  assert.deepEqual(read('corpus.fixture.json').recipes.map(r => r.id), [999999, 999998]);
});

test('valid fixture passes shape + fixture corpus', async () => {
  const corpus = await loadCorpus(CORPUS);
  assert.deepEqual(validateOverlay(read('valid.overlay.json'), corpus), []);
  assert.deepEqual(validateShape(read('valid.overlay.json')), []);
});

const EXPECT = {
  'heuristic-as-verified': /nutritionPerServing: verified=true is not allowed for source "fixture"/,
  'heuristic-verified-with-ref': /nutritionPerServing: verified=true is not allowed for source "heuristic"/,
  'unknown-recipe': /unknown recipe id 123456789/,
  'line-out-of-range': /line 7 does not exist in locale\(s\) ro, en, es, fr, de, pt, ru, ar, zh, ja, hi, tr, it, ko/,
  'line-missing-in-one-locale': /recipes\["999998"\]\.ingredients\[0\]\.line: line 2 does not exist in locale\(s\) hi$/m,
  'unknown-canonical': /"unicorn_meat" is not a canonical ingredient id/,
  'bad-unit': /unit: "handful" is not one of/,
  'missing-provenance': /allergens: "updatedAt" must be an ISO date/,
  'bare-value': /allergens: must be a provenance object/,
  'vegan-not-vegetarian': /vegan=true implies vegetarian=true/,
  // FD-004 pilot rules
  'pilot-nutrition': /nutritionPerServing: not allowed in a pilot overlay[\s\S]*allergens: not allowed in a pilot overlay[\s\S]*diet: not allowed in a pilot overlay/,
  'pilot-verified': /verified=true is not allowed in a pilot overlay/,
  // SF-002 allergen-free claims
  'freefrom-unverified': /freeFrom: an allergen-free claim requires a verified review record[\s\S]*freeFrom: allergen-free claims require a verified "allergens" list/,
  'freefrom-overlap': /freeFrom: claims free from milk but "allergens" lists it/,
};

test('every invalid fixture fails with a readable, specific error', async () => {
  const corpus = await loadCorpus(CORPUS);
  const files = fs.readdirSync(FIX).filter(f => f.startsWith('invalid-'));
  assert.equal(files.length, Object.keys(EXPECT).length, 'one expectation per invalid fixture');
  for (const f of files) {
    const key = f.replace(/^invalid-|\.overlay\.json$/g, '');
    const errs = validateOverlay(read(f), corpus);
    assert.ok(errs.length > 0, `${f} must be rejected`);
    assert.match(errs.join('\n'), EXPECT[key], `${f}: ${errs.join(' | ')}`);
  }
});

test('CLI: exit 0 on valid, 1 with readable errors on invalid, 2 on usage/IO errors', () => {
  const ok = cli(path.join(FIX, 'valid.overlay.json'), '--corpus', CORPUS);
  assert.equal(ok.code, 0, ok.out); assert.match(ok.out, /^VALID .*\(1 recipe\(s\)\)/m);
  const bad = cli(path.join(FIX, 'invalid-bad-unit.overlay.json'), '--corpus', CORPUS);
  assert.equal(bad.code, 1); assert.match(bad.out, /INVALID .* 1 error\(s\):\n {2}- recipes\["999999"\]\.ingredients\[0\]\.quantity\.value\.unit/);
  assert.equal(cli().code, 2);
  assert.equal(cli(path.join(FIX, 'does-not-exist.json')).code, 2);
});

test('CLI against the REAL corpus: synthetic id 999999 is rejected, a real id/line/canonical is accepted', async () => {
  const real = await loadCorpus();
  assert.ok(real.recipes.length >= 700, 'recipes.js loaded');
  const r = cli(path.join(FIX, 'valid.overlay.json'));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /unknown recipe id 999999 \(not in the corpus\)/);
  // structural check against a real recipe WITHOUT real values: provenance
  // "fixture", no nutrition numbers — only a line index and a canonical id.
  const first = real.recipes[0];
  const probe = { format: FORMAT, recipes: { [first.id]: { ingredients: [{ line: 0, canonical: { value: 'egg', source: 'fixture', verified: false, updatedAt: '2026-01-01' } }] } } };
  assert.deepEqual(validateOverlay(probe, real), []);
  probe.recipes[first.id].ingredients[0].line = 10_000;
  assert.match(validateOverlay(probe, real).join(), /line 10000 does not exist/);
});

test('read-only: the validator never writes (no public/ or recipe data change)', () => {
  const before = fs.statSync(path.resolve(HERE, '../../public/js/recipes.js')).mtimeMs;
  cli(path.join(FIX, 'valid.overlay.json'), '--corpus', CORPUS);
  assert.equal(fs.statSync(path.resolve(HERE, '../../public/js/recipes.js')).mtimeMs, before);
});

// ── FD-004: the pilot overlay (data/enrichment/pilot.overlay.json) ───────────
import { PILOT } from '../../scripts/taxonomy/pilot.mjs';
import { buildPilotOverlay, parseEnQuantity, OUT_REL } from '../../scripts/enrichment/build-pilot.mjs';
const PILOT_FILE = path.resolve(HERE, '../..', OUT_REL);
const pilotOverlay = () => JSON.parse(fs.readFileSync(PILOT_FILE, 'utf8'));

test('pilot overlay: exactly the 20 pilot recipe ids, every ingredient line, valid against the real corpus', async () => {
  const o = pilotOverlay();
  assert.equal(o.stage, 'pilot');
  assert.deepEqual(Object.keys(o.recipes).sort((a, b) => a - b), Object.keys(PILOT).sort((a, b) => a - b));
  const real = await loadCorpus();
  assert.deepEqual(validateOverlay(o, real), []);
  const byId = new Map(real.recipes.map(r => [String(r.id), r]));
  for (const [id, rec] of Object.entries(o.recipes)) {
    assert.deepEqual(rec.ingredients.map(e => e.line), byId.get(id).ingredients.en.map((_, i) => i), `${id}: one entry per EN line`);
  }
});

test('pilot overlay: no nutrition/allergen/diet at all, every value heuristic and unverified, gaps say why', () => {
  const o = pilotOverlay();
  for (const [id, rec] of Object.entries(o.recipes)) {
    assert.deepEqual(Object.keys(rec), ['ingredients'], `${id}: ingredients only`);
    for (const e of rec.ingredients) {
      for (const k of ['canonical', 'quantity']) if (e[k]) { assert.equal(e[k].source, 'heuristic'); assert.equal(e[k].verified, false); }
      if (!e.canonical || !e.quantity) assert.ok(e.unresolved && e.unresolved.trim(), `${id} line ${e.line}: gap without reason`);
      if (e.canonical) assert.ok(PILOT[id].ingredientIds.includes(e.canonical.value), `${id} line ${e.line}: canonical outside the curated list`);
    }
  }
  assert.doesNotMatch(JSON.stringify(o), /"(nutritionPerServing|allergens|diet|kcal|protein_g)"/);
});

test('pilot overlay is exactly what scripts/enrichment/build-pilot.mjs produces (no hand edits)', () => {
  assert.deepEqual(pilotOverlay(), buildPilotOverlay().overlay);
});

test('quantity parsing never guesses: ranges, compounds, "to taste", unknown units → unresolved', () => {
  assert.deepEqual(parseEnQuantity('400g spaghetti'), { amount: 400, unit: 'g' });
  assert.deepEqual(parseEnQuantity('½ tsp turmeric'), { amount: 0.5, unit: 'tsp' });
  // a bare count becomes "piece" only when the counted noun IS the confirmed ingredient
  assert.deepEqual(parseEnQuantity('2 large onions', 'onion'), { amount: 2, unit: 'piece' });
  assert.match(parseEnQuantity('2 large onions').reason, /no confirmed ingredient — not guessed/);
  assert.match(parseEnQuantity('6 kaffir lime leaves', 'lime').reason, /"leaves"/);
  assert.match(parseEnQuantity('3-4 Thai chillies').reason, /range/);
  assert.match(parseEnQuantity('4 large egg yolks + 1 whole egg').reason, /compound/);
  assert.match(parseEnQuantity('2 tbsp honey plus 1 tbsp lemon juice').reason, /compound/);
  assert.match(parseEnQuantity('1 tsp fine sea salt and a small pinch of sugar').reason, /compound/);
  assert.match(parseEnQuantity('Salt to taste').reason, /no leading quantity/);
  assert.match(parseEnQuantity('1 pinch saffron').reason, /not in the contract's unit list/);
});

test('review-1 regressions: "2½", "N x", count units after the noun, imprecise measures, spelled-out units', () => {
  assert.deepEqual(parseEnQuantity('2½ cups water'), { amount: 2.5, unit: 'cup' });
  assert.match(parseEnQuantity('2 x 400 g cans crushed tomatoes', 'tomato').reason, /multiplied/);
  assert.deepEqual(parseEnQuantity('2 garlic cloves, grated', 'garlic'), { amount: 2, unit: 'clove' });
  assert.deepEqual(parseEnQuantity('3 cloves garlic, minced', 'garlic'), { amount: 3, unit: 'clove' });
  assert.deepEqual(parseEnQuantity('200 grams flour', 'flour'), { amount: 200, unit: 'g' });
  assert.match(parseEnQuantity('2 heaped tbsp flour', 'flour').reason, /imprecise/);
});

test('review-1 regressions: line-level canonical precision in the real overlay', () => {
  const e = (id, i) => pilotOverlay().recipes[id].ingredients[i];
  assert.equal(e(202, 8).canonical, undefined, '"Pinch of salt for the egg whites" is not egg');
  assert.equal(e(112, 4).canonical, undefined, '"kaffir lime leaves" is not lime');
  for (const [id, i] of [[187, 5], [199, 0], [199, 1], [5, 10], [187, 4]]) {
    assert.equal(e(id, i).canonical, undefined, `${id}[${i}] lists several ingredients`);
    assert.match(e(id, i).unresolved, /several ingredients/);
  }
  assert.deepEqual(e(5, 1).quantity.value, { amount: 2.5, unit: 'cup' });
  assert.equal(e(44, 8).quantity, undefined);
  for (const [id, i] of [[24, 3], [30, 2], [44, 3], [65, 4]]) assert.equal(e(id, i).quantity.value.unit, 'clove', `${id}[${i}]`);
  // nothing defaults to "piece": every piece quantity has a confirmed canonical
  for (const rec of Object.values(pilotOverlay().recipes)) for (const x of rec.ingredients) if (x.quantity?.value.unit === 'piece') assert.ok(x.canonical, 'piece without canonical');
});

test('validator: a pilot overlay may carry "unresolved" lines; a non-pilot stage value is rejected', async () => {
  const corpus = await loadCorpus(CORPUS);
  const o = { format: FORMAT, stage: 'pilot', recipes: { 999999: { ingredients: [{ line: 1, unresolved: 'no leading quantity' }, { line: 0, canonical: { value: 'egg', source: 'heuristic', verified: false, updatedAt: '2026-11-22' }, unresolved: 'quantity not confirmed' }] } } };
  assert.deepEqual(validateOverlay(o, corpus), []);
  o.recipes['999999'].ingredients.push({ line: 2, canonical: { value: 'butter', source: 'heuristic', verified: false, updatedAt: '2026-11-22' } });
  assert.match(validateOverlay(o, corpus).join(), /pilot line without canonical or quantity must say why/);
  assert.match(validateShape({ format: FORMAT, stage: 'final', recipes: {} }).join(), /overlay.stage: must be one of pilot/);
});

// ── SF-002: allergen labels, verification states, allergen-free claims ──────
import { ALLERGEN_LABELS, VERIFICATION_STATES, allergenVerificationState, allergenLabels, missingLabels, LOCALES as A_LOCALES } from '../../scripts/enrichment/allergens.mjs';

test('allergen labels: every EU-14 id has a non-empty label in all 14 locales, nothing extra', () => {
  assert.deepEqual(missingLabels(), []);
  assert.equal(Object.keys(ALLERGEN_LABELS).length, 14);
  assert.deepEqual(Object.keys(ALLERGEN_LABELS).sort(), [...ALLERGENS].sort());
  for (const id of ALLERGENS) assert.equal(Object.keys(ALLERGEN_LABELS[id]).length, A_LOCALES.length, id);
  assert.deepEqual(allergenLabels(['milk', 'eggs'], 'de'), ['Milch', 'Eier']);
});

test('verification states: none / unverified / verified (unverified ≠ allergen-free)', () => {
  assert.deepEqual(VERIFICATION_STATES, ['none', 'unverified', 'verified']);
  assert.equal(allergenVerificationState({}), 'none');
  assert.equal(allergenVerificationState({ allergens: { value: [], source: 'heuristic', verified: false, updatedAt: '2026-11-22' } }), 'unverified');
  assert.equal(allergenVerificationState({ allergens: { value: [], source: 'manual', verified: true, updatedAt: '2026-11-22', ref: 'r' } }), 'verified');
});

test('allergen-free claims: accepted only with a verified review record and a verified, non-overlapping allergens list', async () => {
  const corpus = await loadCorpus(CORPUS);
  const V = (value) => ({ value, source: 'manual', verified: true, updatedAt: '2026-11-22', ref: 'reviewer X 2026-11-22' });
  const ok = { format: FORMAT, recipes: { 999999: { allergens: V(['eggs']), freeFrom: V(['peanuts', 'nuts']) } } };
  assert.deepEqual(validateOverlay(ok, corpus), []);
  // heuristic source can never carry verified=true (FD-003 provenance rule still applies)
  const heur = JSON.parse(JSON.stringify(ok)); Object.assign(heur.recipes['999999'].freeFrom, { source: 'heuristic' });
  assert.match(validateOverlay(heur, corpus).join(), /verified=true is not allowed for source "heuristic"/);
  // verified without a ref is refused
  const noRef = JSON.parse(JSON.stringify(ok)); delete noRef.recipes['999999'].freeFrom.ref;
  assert.match(validateOverlay(noRef, corpus).join(), /needs a "ref"/);
  // an unverified allergens list cannot back a free-from claim
  const unv = JSON.parse(JSON.stringify(ok)); Object.assign(unv.recipes['999999'].allergens, { source: 'heuristic', verified: false }); delete unv.recipes['999999'].allergens.ref;
  assert.match(validateOverlay(unv, corpus).join(), /require a verified "allergens" list/);
  // a pilot overlay carries no allergen-free claims at all
  assert.match(validateShape({ format: FORMAT, stage: 'pilot', recipes: { 999999: { freeFrom: V(['peanuts']) } } }).join(), /freeFrom: not allowed in a pilot overlay/);
});

test('review-1 regression: diet.glutenFree / lactoseFree are allergen-free claims and need the same verified review', async () => {
  const corpus = await loadCorpus(CORPUS);
  const V = (value) => ({ value, source: 'manual', verified: true, updatedAt: '2026-11-22', ref: 'reviewer X 2026-11-22' });
  const H = (value) => ({ value, source: 'heuristic', verified: false, updatedAt: '2026-11-22' });
  const mk = (diet, allergens) => ({ format: FORMAT, recipes: { 999999: { diet, ...(allergens ? { allergens } : {}) } } });
  assert.match(validateOverlay(mk(H({ vegetarian: true, vegan: false, glutenFree: true })), corpus).join(), /glutenFree: an allergen-free claim requires a verified review record/);
  assert.match(validateOverlay(mk(H({ vegetarian: true, vegan: false, lactoseFree: true })), corpus).join(), /lactoseFree: an allergen-free claim requires a verified review record/);
  assert.match(validateOverlay(mk(V({ vegetarian: true, vegan: false, glutenFree: true })), corpus).join(), /glutenFree: requires a verified "allergens" list/);
  assert.match(validateOverlay(mk(V({ vegetarian: true, vegan: false, glutenFree: true }), V(['gluten'])), corpus).join(), /claims glutenFree but "allergens" lists gluten/);
  assert.deepEqual(validateOverlay(mk(V({ vegetarian: true, vegan: false, glutenFree: true, lactoseFree: true }), V(['eggs'])), corpus), []);
  // false / absent flags are not claims
  assert.deepEqual(validateOverlay(mk(H({ vegetarian: true, vegan: false, glutenFree: false })), corpus), []);
});

test('review-1 regression: labels do not widen or narrow the EU group', () => {
  const nuts = ALLERGEN_LABELS.nuts;
  assert.equal(nuts.ru, 'Древесные орехи'); assert.equal(nuts.ar, 'المكسرات الشجرية'); assert.equal(nuts.zh, '树坚果'); assert.equal(nuts.ko, '나무 견과류');
  assert.equal(ALLERGEN_LABELS.crustaceans.tr, 'Kabuklular');
  assert.equal(ALLERGEN_LABELS.eggs.ko, '알류');
  assert.notEqual(ALLERGEN_LABELS.mustard.zh, '芥末');
});

// ── TC-002: equipment vocabulary (SB-08) with 14-locale labels ───────────────
import { EQUIPMENT_LABELS, equipmentLabels, missingEquipmentLabels, LOCALES as E_LOCALES } from '../../scripts/enrichment/equipment.mjs';
import { EQUIPMENT } from '../../scripts/enrichment/schema.mjs';

test('equipment labels: every contract id has a non-empty label in all 14 locales, nothing extra', () => {
  assert.deepEqual(missingEquipmentLabels(), []);
  assert.deepEqual(Object.keys(EQUIPMENT_LABELS).sort(), [...EQUIPMENT].sort());
  for (const id of EQUIPMENT) assert.equal(Object.keys(EQUIPMENT_LABELS[id]).length, E_LOCALES.length, id);
  assert.deepEqual(equipmentLabels(['oven', 'air-fryer'], 'de'), ['Backofen', 'Heißluftfritteuse']);
});

test('equipment validation: known ids only, no duplicates, "none" exclusive, empty list refused', async () => {
  const corpus = await loadCorpus(CORPUS);
  const H = (value) => ({ format: FORMAT, recipes: { 999999: { equipment: { value, source: 'heuristic', verified: false, updatedAt: '2026-11-22' } } } });
  assert.deepEqual(validateOverlay(H(['oven', 'stovetop']), corpus), []);
  assert.deepEqual(validateOverlay(H(['none']), corpus), []);
  assert.match(validateOverlay(H(['none', 'oven']), corpus).join(), /"none" cannot be combined/);
  assert.match(validateOverlay(H([]), corpus).join(), /empty — use \["none"\]/);
  assert.match(validateOverlay(H(['thermomix']), corpus).join(), /"thermomix" is not one of/);
  assert.match(validateOverlay(H(['oven', 'oven']), corpus).join(), /duplicate entries/);
});

test('SF-006: diet.vegan=true is a claim — verified diet record + verified allergens free of animal groups', async () => {
  const corpus = await loadCorpus(CORPUS);
  const V = (value) => ({ value, source: 'manual', verified: true, updatedAt: '2026-11-22', ref: 'reviewer X 2026-11-22' });
  const H = (value) => ({ value, source: 'heuristic', verified: false, updatedAt: '2026-11-22' });
  const mk = (diet, allergens) => ({ format: FORMAT, recipes: { 999999: { diet, ...(allergens ? { allergens } : {}) } } });
  const VEG = { vegetarian: true, vegan: true };
  const err = (o) => validateOverlay(o, corpus).join('\n');
  // unverified diet record (heuristic / fixture) → refused, even with a clean verified allergens list
  assert.match(err(mk(H(VEG), V(['gluten']))), /vegan: a vegan claim requires a verified review record/);
  assert.match(err(mk({ ...H(VEG), source: 'fixture' }, V([]))), /vegan: a vegan claim requires a verified review record/);
  // verified:true without a ref → refused (provenance rule)
  const noRef = V(VEG); delete noRef.ref;
  assert.match(err(mk(noRef, V([]))), /verified=true needs a "ref"/);
  // verified diet but no / unverified allergens list → refused
  assert.match(err(mk(V(VEG))), /vegan: requires a verified "allergens" list/);
  assert.match(err(mk(V(VEG), H([]))), /vegan: requires a verified "allergens" list/);
  // every animal-derived allergen group is refused, alone and together
  for (const a of ['milk', 'eggs', 'fish', 'crustaceans', 'molluscs']) {
    assert.match(err(mk(V(VEG), V([a]))), new RegExp(`claims vegan but "allergens" lists ${a}`), a);
  }
  assert.match(err(mk(V(VEG), V(['milk', 'gluten', 'eggs']))), /claims vegan but "allergens" lists milk, eggs/);
  // accepted: verified record + verified list with only plant allergens (or none)
  assert.deepEqual(validateOverlay(mk(V(VEG), V(['gluten', 'soybeans', 'sesame', 'nuts'])), corpus), []);
  assert.deepEqual(validateOverlay(mk(V(VEG), V([])), corpus), []);
  // vegan=false is not a claim; vegetarian alone is unaffected by SF-006
  assert.deepEqual(validateOverlay(mk(H({ vegetarian: true, vegan: false })), corpus), []);
  // a pilot overlay still carries no diet at all
  assert.match(validateShape({ format: FORMAT, stage: 'pilot', recipes: { 999999: { diet: V(VEG) } } }).join(), /diet: not allowed in a pilot overlay/);
});
