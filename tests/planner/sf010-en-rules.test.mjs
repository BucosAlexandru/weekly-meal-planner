// SF-010 — English allergen rules (owner spec correction, 2026-11-29):
//   1. no regression that lets a recipe with a confirmed allergen pass;
//   2. documented, tested false-positive corrections are allowed;
//   3. a correction must not hide other ingredients of the same allergen;
//   4. ambiguous ingredients are POSSIBLE / UNKNOWN, never CONFIRMED without evidence;
//   5. distinct milk tests (bean curd, tofu, soy / coconut / dairy / lactose-free milk, tofu + dairy);
//   6. a dish name that usually contains wheat is not gluten CONFIRMED by itself.
//
// Why the rule-level invariant below is enough for (1): a recipe × allergen
// state can only go DOWN if a term is removed, a term is downgraded, a mask is
// added or a qualifier is added. Removals and new qualifiers are forbidden;
// downgrades and masks are allowed only from the documented lists here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { preclassifyAllergens, ALLERGEN_RULES, VEGAN_EXTRA_TERMS, PRECLASSIFY_RULES_VERSION } from '../../public/js/diet-filter.js';

const RULES_1 = JSON.parse(fs.readFileSync(new URL('./fixtures/sf004-rules-1.json', import.meta.url), 'utf8'));
const stateOf = (lines, id) => preclassifyAllergens({ ingredients: { en: [].concat(lines) } }).allergens[id].state;

// (4)/(6) Documented ambiguity downgrades: rules-1 CONFIRMED → POSSIBLE.
const DOWNGRADES = {
  gluten: ['couscous', 'breadcrumb', 'breadcrumbs', 'panko', 'crouton', 'croutons', 'bread', 'pasta', 'spaghetti', 'macaroni', 'penne',
    'fusilli', 'linguine', 'tagliatelle', 'fettuccine', 'lasagna', 'lasagne', 'orzo', 'udon', 'pita', 'pitta', 'naan', 'pastry', 'phyllo',
    'filo', 'puff pastry', 'biscuit', 'biscuits', 'cracker', 'crackers', 'bran', 'matzo'],
};
// (2) Documented false-positive corrections (new masks).
const MASK_CORRECTIONS = { milk: ['bean curd', 'beancurd'] };
// Qualifiers removed (makes rules stricter): lactose-free milk is milk.
const QUALIFIERS_REMOVED = { milk: ['lactose-free'] };

// Terms SF-010 adds, with their level.
const ADDED = {
  gluten: {
    possible: ['breads', 'flatbread', 'flatbreads', 'baguette', 'baguettes', 'ciabatta', 'focaccia', 'lavash', 'pide', 'somun', 'khubz',
      'chapati', 'chapatis', 'paratha', 'parathas', 'roti', 'brioche', 'croissant', 'croissants', 'bagel', 'bagels', 'pretzel', 'pretzels',
      'sourdough', 'pizza dough', 'gingerbread', 'lebkuchen', 'youtiao', 'cruller', 'crullers',
      'dough', 'doughs', 'batter', 'cornbread', 'pizza', 'pancake', 'pancakes', 'crepe', 'crepes', 'crêpe', 'crêpes', 'muffin',
      'muffins', 'scone', 'scones', 'cookie', 'cookies', 'pie crust', 'pizza crust'],
  },
  fish: {
    confirmed: ['rockfish', 'rascasse', 'weever', 'wrasse', 'monkfish', 'bream', 'sea bream', 'turbot', 'plaice', 'pollack', 'whiting',
      'grouper', 'barramundi', 'mullet', 'red mullet', 'pike', 'perch', 'sole', 'mahi-mahi', 'mahi mahi', 'kingfish', 'shad', 'john dory',
      'skate', 'sturgeon', 'zander'],
  },
  soybeans: { confirmed: ['bean curd', 'beancurd', 'fermented bean curd', 'soybean paste'] },
  milk: {
    confirmed: ['emmental', 'emmentaler', 'comte', 'comté', 'manchego', 'provolone', 'gouda', 'edam', 'camembert', 'roquefort', 'stilton',
      'taleggio', 'fontina', 'asiago', 'raclette', 'reblochon', 'queso', 'queso fresco', 'crema', 'cotija', 'skyr', 'dulce de leche',
      'buttered', 'yogurts', 'yoghurts'],
  },
};

test('rules version bumped for SF-010', () => {
  assert.equal(RULES_1.version, 'sf004-text-rules-1');
  assert.equal(PRECLASSIFY_RULES_VERSION, 'sf004-text-rules-2');
});

test('(1) no regression vs rules-1: no term removed; every downgrade, new mask or qualifier change is documented', () => {
  for (const [id, old] of Object.entries(RULES_1.rules)) {
    const now = ALLERGEN_RULES[id];
    const all = new Set([...now.confirmed, ...now.possible]);
    for (const t of [...old.confirmed, ...old.possible]) assert.ok(all.has(t), `${id}: term "${t}" removed`);
    const down = old.confirmed.filter(t => !now.confirmed.includes(t));
    assert.deepEqual(down.sort(), [...(DOWNGRADES[id] || [])].sort(), `${id}: undocumented CONFIRMED→POSSIBLE`);
    const newMasks = now.mask.filter(m => !old.mask.includes(m));
    assert.deepEqual(newMasks.sort(), [...(MASK_CORRECTIONS[id] || [])].sort(), `${id}: undocumented new mask`);
    for (const m of old.mask) assert.ok(now.mask.includes(m), `${id}: mask "${m}" removed`);
    assert.deepEqual(now.qualifiers.filter(q => !old.qualifiers.includes(q)), [], `${id}: new qualifier would weaken a rule`);
    assert.deepEqual(old.qualifiers.filter(q => !now.qualifiers.includes(q)).sort(), [...(QUALIFIERS_REMOVED[id] || [])].sort(), `${id}: qualifier removal`);
  }
  for (const t of RULES_1.veganExtraTerms) assert.ok(VEGAN_EXTRA_TERMS.includes(t), `vegan extra "${t}" lost`);
});

test('every added term is in the rules at its level, and nothing else was added', () => {
  for (const [id, levels] of Object.entries(ADDED)) {
    for (const [lvl, terms] of Object.entries(levels)) for (const t of terms) assert.ok(ALLERGEN_RULES[id][lvl].includes(t), `${id}.${lvl}: "${t}"`);
  }
  for (const [id, now] of Object.entries(ALLERGEN_RULES)) {
    const old = RULES_1.rules[id];
    const oldAll = new Set([...old.confirmed, ...old.possible]);
    for (const lvl of ['confirmed', 'possible']) {
      const added = now[lvl].filter(t => !oldAll.has(t));
      assert.deepEqual(added.sort(), [...(ADDED[id]?.[lvl] || [])].sort(), `${id}.${lvl}: undocumented addition`);
    }
  }
});

test('every added term is detected on an ingredient line at its level', () => {
  for (const [id, levels] of Object.entries(ADDED)) {
    for (const [lvl, terms] of Object.entries(levels)) {
      for (const t of terms) assert.equal(stateOf(`1 portion ${t}, to serve`, id), lvl.toUpperCase(), `${id}: ${t}`);
    }
  }
});

test('(6) gluten: dish names are POSSIBLE; the cereal or a line naming it is CONFIRMED; gluten-free stays POSSIBLE', () => {
  for (const l of ['400g spaghetti', '4 slices bread', '1 baguette', 'lavash or another flatbread, to serve', '200g puff pastry',
    '1 sheet filo pastry', '200 g couscous', '50 g panko', '4 pittas or 4 naan', '1 brioche bun', '500g pizza dough'])
    assert.equal(stateOf(l, 'gluten'), 'POSSIBLE', l);
  for (const l of ['200 g wheat flour', '4 slices rye bread', '1 spelt loaf', '100 g bulgur', '200 g semolina', '50 g seitan',
    '1 tbsp malt vinegar', '100 g rolled oats', '8 wheat tortillas'])
    assert.equal(stateOf(l, 'gluten'), 'CONFIRMED', l);
  for (const l of ['300 g gluten-free pasta', '4 slices gluten-free bread'])
    assert.equal(stateOf(l, 'gluten'), 'POSSIBLE', l);
});

test('(5) milk: bean curd, tofu, soy / coconut / dairy / lactose-free milk, and tofu combined with dairy', () => {
  assert.equal(stateOf('1 cube red fermented bean curd, mashed', 'milk'), 'UNKNOWN', 'bean curd is tofu, not dairy');
  assert.equal(stateOf('1 cube red fermented bean curd, mashed', 'soybeans'), 'CONFIRMED');
  assert.equal(stateOf('200 g firm tofu', 'milk'), 'UNKNOWN');
  assert.equal(stateOf('200 g firm tofu', 'soybeans'), 'CONFIRMED');
  assert.equal(stateOf('250 ml soy milk', 'milk'), 'UNKNOWN');
  assert.equal(stateOf('250 ml soy milk', 'soybeans'), 'CONFIRMED');
  assert.equal(stateOf('400 ml coconut milk', 'milk'), 'UNKNOWN');
  assert.equal(stateOf('250 ml whole milk', 'milk'), 'CONFIRMED');
  assert.equal(stateOf('250 ml lactose-free milk', 'milk'), 'CONFIRMED', 'lactose-free milk still contains milk protein');
  assert.equal(stateOf('100 g lactose-free yogurt', 'milk'), 'CONFIRMED');
  assert.equal(stateOf('250 ml dairy-free milk', 'milk'), 'POSSIBLE', 'dairy-free: to verify, not assumed absent');
  // (3) the correction must not hide other dairy, on the same line or in the same recipe
  assert.equal(stateOf(['200 g firm tofu', '50 g butter'], 'milk'), 'CONFIRMED');
  assert.equal(stateOf(['1 cube fermented bean curd', '100 ml double cream'], 'milk'), 'CONFIRMED');
  assert.equal(stateOf('fermented bean curd with a little cream', 'milk'), 'CONFIRMED');
  assert.equal(stateOf('fermented bean curd and fresh curd cheese', 'milk'), 'CONFIRMED');
  assert.equal(stateOf('200 g fresh curd (dahi)', 'milk'), 'CONFIRMED', 'dairy curd still caught');
});

test('corpus lines that motivated SF-010 are detected', () => {
  const cases = [
    ['3 flat Egyptian breads', 'gluten', 'POSSIBLE'], ['4 slices gingerbread (Lebkuchen), crumbled', 'gluten', 'POSSIBLE'],
    ['youtiao (Chinese crullers) for serving', 'gluten', 'POSSIBLE'], ['For the dough:', 'gluten', 'POSSIBLE'],
    ['200 g Emmental, coarsely grated', 'milk', 'CONFIRMED'], ['1/2 cup Mexican crema', 'milk', 'CONFIRMED'],
    ['boiled new potatoes or buttered egg noodles to serve', 'milk', 'CONFIRMED'],
    ['800 g small Mediterranean rockfish (rascasse, weever, wrasse — for the broth), gutted', 'fish', 'CONFIRMED'],
  ];
  for (const [l, id, st] of cases) assert.equal(stateOf(l, id), st, `${id}: ${l}`);
});

test('documented locale false hits stay UNKNOWN in English (and whole-word guards hold)', () => {
  const unknown = [
    ['200g glutinous rice flour (mochiko/shiratamako)', 'gluten'], ['150 g buckwheat flour', 'gluten'], ['250 g rice flour', 'gluten'],
    ['100 g chickpea flour', 'gluten'], ['500g masa harina (nixtamalized corn flour)', 'gluten'], ['3 tbsp cornmeal', 'gluten'],
    ['farofa (toasted cassava flour), for serving', 'gluten'], ['1 corn tortilla, torn into pieces (for thickening)', 'gluten'],
    ['100g glass noodles', 'gluten'], ['4 garlic cloves, crushed with 0.5 tsp salt to a fine paste', 'gluten'], ['wrap in foil and bake', 'gluten'],
    ['4 candlenuts', 'nuts'], ['50 g unsalted butter, melted until it browns to beurre noisette', 'nuts'], ['a pinch of nutmeg', 'nuts'],
    ['200 ml coconut cream', 'milk'], ['1/2 tsp cream of tartar', 'milk'], ['200 g dried butter beans (lima beans) or chickpeas', 'milk'],
    ['500 g pumpkin or butternut squash', 'milk'], ['salmon roe or Kalix roe, for garnish', 'eggs'], ['2 eggplants, diced', 'eggs'],
  ];
  for (const [l, id] of unknown) assert.equal(stateOf(l, id), 'UNKNOWN', `${id}: ${l}`);
});
