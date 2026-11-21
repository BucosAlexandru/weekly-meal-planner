// SF-001: diet vocabulary + audit — fixtures, false-positive traps, homographs
// found in this corpus, live-source extraction, and regression pins from the
// first independent review (EN-only detection missed real conflicts).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { classifyLine, classifyIndex, normalizeLine, ALTERNATIVE_RE } from '../../scripts/audit/diet-vocabulary.mjs';
import { explicitMetaIds, plannerVegRegex, plannerVegMode, defaultTagRegexes, auditRecipes, renderReport } from '../../scripts/audit/diet-tags-audit.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = path.join(ROOT, 'scripts/audit/diet-tags-audit.mjs');
const src = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const flesh = (line, lc = 'en') => classifyLine(line, lc).flesh;
const animal = (line, lc = 'en') => classifyLine(line, lc).animalProduct;

test('flesh, animal products and ambiguous stock (EN)', () => {
  assert.equal(flesh('200g guanciale, cubed'), 'guanciale');
  assert.equal(flesh('2 tbsp Thai fish sauce'), 'fish sauce');
  assert.equal(flesh('7g powdered gelatin'), 'gelatin');
  assert.equal(flesh('1 tsp Worcestershire sauce'), 'worcestershire');
  assert.equal(flesh('4 sirloin steaks'), 'steaks');
  assert.equal(flesh('1.2 kg cleaned cow foot'), 'cow foot');
  assert.equal(animal('2 eggs, beaten'), 'eggs');
  assert.equal(animal('1 tbsp honey'), 'honey');
  assert.equal(classifyLine('500 ml stock').ambiguous, 'stock');
  assert.equal(classifyLine('500 ml chicken stock').ambiguous, null, 'meat stock is flesh, not ambiguous');
});

test('review pins: vocabulary gaps that hid real conflicts', () => {
  assert.equal(flesh('1 whole cleaned guinea pig (cuy)'), 'guinea pig');
  assert.equal(flesh('4 barramundi fillets, skin on'), 'barramundi');
  assert.equal(flesh('2 tins (125g each) Swedish sprat fillets, with their brine'), 'sprat');
  assert.equal(flesh('24 Burgundy snails (cleaned shells)'), 'snails');
  assert.equal(flesh('80g jamón ibérico, diced, for garnish'), 'jamon', 'diacritics folded');
  assert.equal(flesh('4 slices of jambon de Paris'), 'jambon');
  assert.equal(flesh('2 whole sea bream'), 'sea bream');
  assert.equal(animal('400 g Gruyère, coarsely grated'), 'gruyere');
  assert.equal(animal('200 g Emmental'), 'emmental');
});

test('false-positive traps and rewrites', () => {
  for (const line of ['2 eggplants, diced', '400 ml coconut milk', '1 l vegetable stock', '2 tbsp peanut butter', '1 butternut squash',
    '1 tsp cream of tartar', 'egg-free noodles', 'butter beans, drained', '200 g oyster mushrooms', '2 beef tomatoes', "a handful of lamb's lettuce"]) {
    const c = classifyLine(line);
    assert.equal(c.flesh, null, `${line} → flesh ${c.flesh}`);
    assert.equal(c.ambiguous, null, `${line} → ambiguous ${c.ambiguous}`);
  }
  assert.equal(animal('400 ml coconut milk'), null);
  assert.equal(animal('2 tbsp peanut butter'), null);
  // goat cheese / duck eggs: vegetarian, but the dairy/egg evidence must survive for the vegan check
  assert.deepEqual(classifyLine('100 g goat cheese'), { flesh: null, animalProduct: 'cheese', ambiguous: null });
  assert.deepEqual(classifyLine('4 salted duck egg yolks'), { flesh: null, animalProduct: 'egg', ambiguous: null });
  assert.equal(flesh('champagne vinegar'), null, 'whole words only');
  assert.match(normalizeLine('Eggplant and coconut milk'), /^\s*and\s*$/);
});

test('homographs found in this corpus do not count as flesh', () => {
  assert.equal(flesh('500g năut uscat, înmuiat peste noapte', 'ro'), null, 'ro "peste" (over) ≠ "pește" (fish)');
  assert.equal(flesh('40 foi de viță murate', 'ro'), null, 'ro "viță" (vine) ≠ "vită" (beef)');
  assert.equal(flesh('1 kg pește alb', 'ro'), 'pește');
  assert.equal(flesh('picior de vită', 'ro'), 'vită');
  assert.equal(flesh('beurre, pour graisser les moules', 'fr'), null, 'fr moules = moulds');
  assert.equal(flesh('500g de queijo fresco de vaca', 'pt'), null);
  assert.equal(flesh('2 стебля сельдерея', 'ru'), null, 'ru сельдерей = celery');
  assert.equal(flesh('500 g reife, fleischige Tomaten', 'de'), null);
  assert.equal(flesh('Salamura jalapeño', 'tr'), null, 'tr salamura = brine');
  assert.equal(flesh('500 g olgun, etli domates', 'tr'), null);
  assert.equal(flesh('ricotta de oaie', 'ro'), null);
  assert.equal(animal('ricotta de oaie', 'ro'), 'ricotta');
  assert.equal(flesh('4 gălbenușuri de rață sărate', 'ro'), null);
  assert.equal(flesh('4 yemas de huevo de pato saladas', 'es'), null);
  assert.equal(flesh('4 gesalzene Entenei-Eigelbe', 'de'), null);
  assert.equal(flesh("4 tuorli d'anatra salati", 'it'), null);
  assert.equal(flesh('4 солёных желтка утиных яиц', 'ru'), null);
  assert.equal(flesh('1 kg iaurt gras natural (de vacă sau de capră)', 'ro'), null);
});

test('detection runs in every locale with a vocabulary, not only EN', () => {
  const r = { ingredients: { en: ['80 g ibérico, diced'], es: ['80 g de jamón ibérico'], fr: ['80 g de légumes'], ro: ['80 g mazăre'] } };
  const c = classifyIndex(r, 0);
  assert.deepEqual(Object.keys(c.flesh), ['es']);
  const a = auditRecipes([{ id: 9, name: { en: 'X' }, ...r }], { 9: { tags: ['vegetarian'] } }, new Set(), null, {});
  const f = a.findings.find(x => x.kind === 'veg-tag-with-animal-flesh');
  assert.ok(f && f.severity === 'high');
  assert.equal(f.evidence[0].enMatch, false);
  assert.match(f.evidence[0].line, /⟨es: 80 g de jamón ibérico⟩/);
});

test('optional / alternative ingredients', () => {
  assert.ok(ALTERNATIVE_RE.test('1.5 litres beef or vegetable broth'));
  assert.ok(ALTERNATIVE_RE.test('2 tbsp ghee (or vegetable oil)'));
  assert.ok(ALTERNATIVE_RE.test('canned tuna, for serving (optional)'));
  assert.ok(!ALTERNATIVE_RE.test('7g powdered gelatin (or 4 sheets)'), 'an alternative quantity is not an alternative ingredient');
});

test('live sources: explicit meta ids; chip is label-based; no regex default tagging (SF-003)', () => {
  const ids = explicitMetaIds(src('public/js/recipes-meta.js'));
  assert.ok(ids.size >= 200 && ids.has(1), `explicit ids: ${ids.size}`);
  const planner = src('public/js/app.js') + '\n' + src('public/js/planner-core.js');
  assert.equal(plannerVegMode(planner), 'label');
  assert.equal(plannerVegRegex(planner), null, 'legacy negative regex removed');
  const { meatFish, dairyEgg } = defaultTagRegexes(src('public/js/recipes-meta.js'));
  assert.equal(meatFish, null, 'fillDefaults no longer infers diet labels from a meat regex');
  assert.equal(dairyEgg, null);
  // the legacy extraction still works on legacy-shaped source
  const legacy = "{ id: 'vegetarian', test: r => { const ingr = ''; return !/(pui|porc)/.test(ingr); } }";
  assert.ok(plannerVegRegex(legacy).test('pui'));
});

test('auditRecipes: severity, source, alternative downgrade, regex gaps, per-recipe listing', () => {
  const list = [
    { id: 1, name: { en: 'Wrong veg' }, ingredients: { en: ['1 whole carp'], ro: ['1 crap întreg'] } },
    { id: 2, name: { en: 'Alt only' }, ingredients: { en: ['1 l beef or vegetable broth'], ro: ['1 l supă'] } },
    { id: 3, name: { en: 'Fine veg' }, ingredients: { en: ['2 eggplants'], ro: ['2 vinete'] } },
    { id: 4, name: { en: 'Untagged veg' }, ingredients: { en: ['3 carrots'], ro: ['3 morcovi'] } },
  ];
  const meta = { 1: { tags: ['vegetarian'] }, 2: { tags: ['vegetarian'] }, 3: { tags: ['vegetarian', 'vegan'] }, 4: { tags: [] } };
  const a = auditRecipes(list, meta, new Set([2]), /(pui|carne)/, { meatFish: /\b(fish|beef)/i, dairyEgg: /\b(milk)\b/i });
  const by = id => a.findings.filter(f => f.id === id);
  assert.equal(by(1).find(f => f.kind === 'veg-tag-with-animal-flesh').severity, 'high');
  assert.deepEqual(by(1).find(f => f.kind === 'veg-tag-with-animal-flesh').defaultRegexMisses, ['carp']);
  assert.ok(by(1).some(f => f.kind === 'planner-veg-chip-passes-animal-flesh'));
  assert.equal(by(2).find(f => f.kind === 'veg-tag-with-animal-flesh').severity, 'medium');
  assert.equal(by(2)[0].source, 'explicit');
  assert.equal(by(3).length, 0);
  assert.equal(by(4)[0].kind, 'untagged-looks-vegetarian');
  assert.equal(a.perRecipe.length, 4);
  assert.deepEqual(a.perRecipe[0], { id: 1, name: 'Wrong veg', vegetarian: true, vegan: false, tagSource: 'default', plannerChipVegetarian: true, fleshTerms: ['carp'], animalProductTerms: [] });
  const md = renderReport(a);
  assert.match(md, /Root-cause hints/);
  assert.match(md, /Appendix — effective diet labels per recipe \(4\)/);
});

test('real corpus after SF-003: no high/medium conflict, review pins hold (exit 0, JSON)', () => {
  const r = spawnSync(process.execPath, [SCRIPT, '--json'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  assert.equal(r.status, 0, r.stderr);
  const a = JSON.parse(r.stdout);
  assert.ok(a.counts.recipes >= 700 && a.plannerChipRegexFound);
  assert.equal(a.perRecipe.length, a.counts.recipes, 'every recipe listed with its effective labels');
  assert.equal(a.plannerChipMode, 'label');
  const serious = a.findings.filter(f => f.severity === 'high' || f.severity === 'medium');
  assert.deepEqual(serious.map(f => `${f.id} ${f.kind} ${f.severity}`), [], 'no high or medium finding remains');
  const labels = new Map(a.perRecipe.map(p => [p.id, p]));
  for (const id of [418, 427, 459, 543, 603]) assert.ok(!labels.get(id).vegetarian && !labels.get(id).vegan, `recipe ${id} must carry no diet label`);
  assert.ok(!labels.get(42).vegan && labels.get(42).vegetarian, '42 Fondue: vegetarian, not vegan');
  const low = new Set(a.findings.filter(f => f.kind === 'untagged-looks-vegetarian').map(f => f.id));
  for (const id of [191, 227]) assert.ok(!low.has(id), `recipe ${id} (ham / fish) must not look vegetarian`);
  const fleshIds = new Set(a.perRecipe.filter(p => p.fleshTerms.length).map(p => p.id));
  for (const id of [479, 558]) assert.ok(!fleshIds.has(id), `recipe ${id} (duck-egg yolks / goat's-milk yogurt) has no animal flesh`);
});
