// SF-004 — hard-constraint enforcement (diets + EU-14 allergens).
// Owner conditions (chat 2026-11-28): strict exclusion; unknown, incomplete or
// unverified data ⇒ ineligible; compound ingredients, derivatives and
// alternative names; same rules in every recommending flow; tell the user when
// too few recipes fit instead of relaxing; tests over every allergen category
// and combinations; never claim "guaranteed safe".
// Corrections (owner, 2026-11-28): CONFIRMED / POSSIBLE / UNKNOWN states from
// text pre-classification (soy sauce ≠ always gluten; pesto ≠ automatically
// EU tree nuts; pine nuts are not an Annex II nut); inferences never become
// verified:true; an explicit pick over active restrictions needs a warning +
// confirmation (diet) and is blocked for allergens (no bypass).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  EU14_ALLERGENS, HARD_DIETS, ALLERGEN_RULES, ALLERGEN_STATES, PRECLASSIFY_RULES_VERSION,
  preclassifyAllergen, preclassifyAllergens, explicitPickPolicy, hardConstraintViolations, isHardEligible,
  applyHardConstraints, hasHardConstraints, normalizeHardConstraints, buildFilteredPool,
  isVegetarianEligible,
} from '../../public/js/diet-filter.js';
import { ALLERGENS } from '../../scripts/enrichment/schema.mjs';
import { FILTER_DEFS, smartPickWeek, fillWeekSlots } from '../../public/js/planner-core.js';
import { filterMainMeals } from '../../public/js/meal-category.js';
import { recipes as packEn } from '../../public/js/recipe-packs/en.js';

const APP = fs.readFileSync(new URL('../../public/js/app.js', import.meta.url), 'utf8');

// deterministic PRNG (mulberry32)
const rng = seed => () => {
  seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const verified = (list, extra = {}) => ({ allergens: { verified: true, ref: 'synthetic-review-001', list }, ...extra });
const acc = rec => ({ tagsOf: r => r.tags, verifiedOf: () => rec });
const recipe = (lines, tags = ['vegetarian']) => ({ id: 1, tags, ingredients: { en: lines } });
const CLEAN = ['200 g rice', '1 onion', '2 carrots', '1 tbsp olive oil', 'salt', 'black pepper'];

test('EU-14 vocabulary is exactly the enrichment contract list (SF-002)', () => {
  assert.deepEqual([...EU14_ALLERGENS].sort(), [...ALLERGENS].sort());
  for (const id of EU14_ALLERGENS) {
    const r = ALLERGEN_RULES[id];
    assert.ok(r && r.confirmed.length && Array.isArray(r.possible) && Array.isArray(r.mask) && Array.isArray(r.qualifiers), `rules for ${id}`);
  }
  assert.deepEqual(Object.keys(ALLERGEN_RULES).sort(), [...EU14_ALLERGENS].sort());
  assert.deepEqual(Object.values(ALLERGEN_STATES), ['CONFIRMED', 'POSSIBLE', 'UNKNOWN']);
  assert.deepEqual([...HARD_DIETS], ['vegetarian', 'vegan']);
});

test('every allergen: no record, unverified record, record without ref or with unknown ids ⇒ ineligible', () => {
  const r = recipe(CLEAN);
  for (const id of EU14_ALLERGENS) {
    const c = { allergens: [id] };
    assert.ok(!isHardEligible(r, c, acc(null)), `${id}: no record`);
    assert.ok(!isHardEligible(r, c, acc({ allergens: { verified: false, ref: 'x', list: [] } })), `${id}: unverified`);
    assert.ok(!isHardEligible(r, c, acc({ allergens: { verified: true, ref: '', list: [] } })), `${id}: no ref`);
    assert.ok(!isHardEligible(r, c, acc({ allergens: { verified: true, ref: 'x' } })), `${id}: no list`);
    assert.ok(!isHardEligible(r, c, acc(verified(['gluten', 'made-up']))), `${id}: unknown id in list`);
    assert.ok(!isHardEligible(r, c, { tagsOf: x => x.tags, verifiedOf: () => { throw new Error('boom'); } }), `${id}: unreadable`);
  }
});

test('every allergen: a verified record that lists it ⇒ ineligible; verified clean record + clean text ⇒ eligible', () => {
  const r = recipe(CLEAN);
  for (const id of EU14_ALLERGENS) {
    assert.ok(!isHardEligible(r, { allergens: [id] }, acc(verified([id]))), `${id}: present`);
    assert.ok(isHardEligible(r, { allergens: [id] }, acc(verified([]))), `${id}: clean`);
  }
});

test('missing ingredient lines ⇒ ineligible under any allergen or vegan restriction', () => {
  const r = { id: 2, tags: ['vegetarian'], ingredients: {} };
  for (const id of EU14_ALLERGENS) assert.ok(!isHardEligible(r, { allergens: [id] }, acc(verified([]))), id);
  assert.ok(!isHardEligible(r, { diets: ['vegan'] }, acc({ vegan: { verified: true, ref: 'x' } })));
});

// Derivatives, alternative names and compound ingredients — at least one per
// allergen; each line alone must exclude the recipe even when the (wrong)
// verified record claims the allergen is absent.
const DERIVATIVES = {
  gluten: ['2 tbsp soy sauce', '100 g couscous', '1 cup panko', '50 g semolina', '1 tbsp malt vinegar', 'seitan strips', '2 pita breads', 'lupin flour'],
  crustaceans: ['1 tsp shrimp paste', '200 g prawns', 'langoustines'],
  eggs: ['2 tbsp mayonnaise', '1 egg yolk', 'aioli', 'hollandaise sauce'],
  fish: ['1 tbsp fish sauce', '2 anchovies', 'dashi stock', '1 tsp Worcestershire sauce', 'katsuobushi flakes'],
  peanuts: ['satay sauce', '2 tbsp peanut butter', 'groundnut oil'],
  soybeans: ['2 tbsp miso', '200 g tofu', 'tamari', 'soy lecithin', 'gochujang'],
  milk: ['50 g butter', '100 ml cream', 'ghee', 'whey powder', 'paneer', 'Parmigiano Reggiano', 'béchamel'],
  nuts: ['3 tbsp pesto', 'marzipan', '50 g almonds', 'praline', 'frangipane'],
  celery: ['1 celeriac', 'celery salt', '2 sticks celery'],
  mustard: ['1 tsp Dijon', 'mustard seeds'],
  sesame: ['2 tbsp tahini', 'sesame oil', 'gomasio', 'za\'atar'],
  sulphites: ['100 ml white wine', '50 g raisins', 'dried apricots', 'red wine vinegar', 'mirin'],
  lupin: ['lupin flour', 'lupini beans'],
  molluscs: ['2 tbsp oyster sauce', '500 g mussels', 'squid rings', 'calamari'],
};

test('every allergen: derivatives / compound ingredients exclude even a (wrong) clean verified record', () => {
  for (const id of EU14_ALLERGENS) {
    assert.ok(DERIVATIVES[id]?.length, `probes for ${id}`);
    for (const line of DERIVATIVES[id]) {
      const r = recipe([...CLEAN, line]);
      const v = hardConstraintViolations(r, { allergens: [id] }, acc(verified([])));
      assert.ok(v.some(x => x.startsWith(`allergen:${id}:CONFIRMED:`) || x.startsWith(`allergen:${id}:POSSIBLE:`)),
        `${id} ← "${line}" → ${JSON.stringify(v)}`);
    }
  }
});

test('whole-word matching: no false hits inside other words', () => {
  const c = { allergens: ['eggs', 'nuts', 'fish', 'sulphites'] };
  const r = recipe([...CLEAN, '1 eggplant', 'pinch of nutmeg', 'grated coconut', '1 butternut squash', 'portobello mushrooms']);
  assert.deepEqual(hardConstraintViolations(r, c, acc(verified([]))), []);
  // …while the real word next to punctuation is still caught
  assert.ok(!isHardEligible(recipe([...CLEAN, '30 g (roasted) cashews,']), { allergens: ['nuts'] }, acc(verified([]))));
});

test('vegetarian: only the reviewed label qualifies; vegan: needs a verified record, the label and no animal product', () => {
  assert.ok(isHardEligible(recipe(CLEAN), { diets: ['vegetarian'] }, acc(null)));
  assert.ok(!isHardEligible(recipe(CLEAN, []), { diets: ['vegetarian'] }, acc(null)), 'unlabelled');
  assert.ok(!isHardEligible(recipe(CLEAN, ['vegetarian', 'vegan']), { diets: ['vegan'] }, acc(null)), 'corpus vegan tag alone is unverified (SF-006)');
  const okVegan = { vegan: { verified: true, ref: 'synthetic-review-002' } };
  assert.ok(isHardEligible(recipe(CLEAN, ['vegetarian', 'vegan']), { diets: ['vegan'] }, acc(okVegan)));
  assert.ok(!isHardEligible(recipe(CLEAN, []), { diets: ['vegan'] }, acc(okVegan)), 'vegan also needs the vegetarian label');
  for (const line of ['1 tbsp honey', '50 g butter', '1 egg', '2 tsp gelatine', 'fish sauce', 'lard']) {
    assert.ok(!isHardEligible(recipe([...CLEAN, line], ['vegetarian', 'vegan']), { diets: ['vegan'] }, acc(okVegan)), line);
  }
});

test('unknown restriction ids cannot be checked ⇒ nothing is eligible', () => {
  const r = recipe(CLEAN);
  assert.ok(!isHardEligible(r, { allergens: ['kiwi'] }, acc(verified([]))));
  assert.ok(!isHardEligible(r, { diets: ['keto'] }, acc(verified([]))));
  assert.deepEqual(normalizeHardConstraints({ diets: ['vegan', 'x'], allergens: ['milk', 'milk'] }),
    { diets: ['vegan'], allergens: ['milk'], unknown: ['x'] });
  assert.ok(hasHardConstraints({ allergens: ['kiwi'] }));
  assert.ok(!hasHardConstraints({}));
});

// Synthetic corpus: random verified/unverified records and random lines.
function syntheticCorpus(seed, n = 300) {
  const rand = rng(seed);
  const pick = arr => arr[Math.floor(rand() * arr.length)];
  const allLines = Object.values(DERIVATIVES).flat();
  return Array.from({ length: n }, (_, i) => {
    const lines = [...CLEAN.slice(0, 3 + Math.floor(rand() * 3))];
    if (rand() < 0.5) lines.push(pick(allLines));
    const tags = rand() < 0.5 ? ['vegetarian'] : [];
    if (rand() < 0.3) tags.push('vegan');
    const recState = rand();
    const rec = recState < 0.15 ? null
      : recState < 0.25 ? { allergens: { verified: false, ref: 'x', list: [] } }
      : verified(EU14_ALLERGENS.filter(() => rand() < 0.1), rand() < 0.4 ? { vegan: { verified: true, ref: 'r' } } : {});
    return { id: i, tags, ingredients: { en: lines }, _rec: rec };
  });
}
const synthAcc = { tagsOf: r => r.tags, verifiedOf: r => r._rec };

// Independent oracle, written from the owner's rules (not from the engine).
function oracle(r, c) {
  const lines = r.ingredients.en.join('\n').toLowerCase();
  const rec = r._rec;
  if ((c.diets || []).length && !r.tags.includes('vegetarian') && !r.tags.includes('vegan')) return false;
  if ((c.diets || []).includes('vegan')) {
    if (!(rec?.vegan?.verified === true && rec.vegan.ref)) return false;
    const animal = [...DERIVATIVES.milk, ...DERIVATIVES.eggs, ...DERIVATIVES.fish, ...DERIVATIVES.crustaceans, ...DERIVATIVES.molluscs];
    if (animal.some(l => lines.includes(l.toLowerCase()))) return false;
  }
  for (const id of c.allergens || []) {
    if (!(rec?.allergens?.verified === true && rec.allergens.ref && Array.isArray(rec.allergens.list))) return false;
    if (rec.allergens.list.includes(id)) return false;
    if (DERIVATIVES[id].some(l => lines.includes(l.toLowerCase()))) return false;
  }
  return true;
}

test('property: all pairs of allergens, each diet, many seeds — kept ⇔ oracle allows, never a violation kept', () => {
  const combos = [];
  for (let i = 0; i < EU14_ALLERGENS.length; i++) {
    combos.push({ allergens: [EU14_ALLERGENS[i]] });
    for (let j = i + 1; j < EU14_ALLERGENS.length; j++) combos.push({ allergens: [EU14_ALLERGENS[i], EU14_ALLERGENS[j]] });
  }
  for (const d of HARD_DIETS) { combos.push({ diets: [d] }); combos.push({ diets: [d], allergens: ['milk', 'nuts', 'gluten'] }); }
  combos.push({ allergens: [...EU14_ALLERGENS] });
  combos.push({ diets: ['vegan'], allergens: [...EU14_ALLERGENS] });
  assert.equal(combos.length, 14 + 91 + 4 + 2);
  let kept = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const corpus = syntheticCorpus(seed);
    for (const c of combos) {
      const out = applyHardConstraints(corpus, c, synthAcc);
      for (const r of out) assert.ok(oracle(r, c), `seed ${seed} ${JSON.stringify(c)} kept #${r.id}`);
      kept += out.length;
      // and a generated week from that pool only ever contains kept recipes
      const ids = new Set(out.map(r => r.id));
      const week = smartPickWeek(out, 14, null, rng(seed * 7919));
      assert.ok(week.every(r => !r || ids.has(r.id)));
    }
  }
  assert.ok(kept > 0, 'the property test must keep something (not vacuous)');
});

// Real corpus, mirroring app.js getGenerationPool(): preference chips + diet
// chips → buildFilteredPool → filterMainMeals (with its fallback) → hard filter.
const tagsOf = r => r.tags || [];
function realPool(chips, c) {
  const p = buildFilteredPool(packEn, chips, FILTER_DEFS, tagsOf);
  return applyHardConstraints(filterMainMeals(p, { allowSalad: false }), c, { tagsOf, verifiedOf: () => null });
}

test('real corpus, 500 random generated weeks with the vegetarian chip: no non-vegetarian recipe, gaps stay empty', () => {
  const prefs = FILTER_DEFS.map(f => f.id).filter(id => !['all', 'budget', 'vegetarian'].includes(id));
  for (let seed = 1; seed <= 500; seed++) {
    const rand = rng(seed);
    const chips = ['vegetarian', ...prefs.filter(() => rand() < 0.3).slice(0, 3)];
    const pool = realPool(chips, { diets: ['vegetarian'] });
    assert.ok(pool.every(r => isVegetarianEligible(r.tags)), `seed ${seed}`);
    const slots = Array.from({ length: 14 }, (_, i) => ({ value: `Beef Stew ${i}` }));
    const picks = smartPickWeek(pool, 14, null, rand);
    fillWeekSlots(slots, picks, r => r.name.en);
    const ok = new Set(pool.map(r => r.name.en));
    assert.ok(slots.every(s => s.value === '' || ok.has(s.value)), `seed ${seed}: foreign recipe in week`);
    // reroll / replace draw from the same pool minus the plan
    const used = new Set(picks.filter(Boolean).map(r => r.id));
    assert.ok(pool.filter(r => !used.has(r.id)).every(r => isVegetarianEligible(r.tags)));
  }
});

test('real corpus: today no recipe carries verified allergen or vegan data ⇒ any such restriction empties the pool (never relaxed)', () => {
  for (const id of EU14_ALLERGENS) assert.equal(realPool(['all'], { allergens: [id] }).length, 0, id);
  assert.equal(realPool(['vegetarian'], { diets: ['vegan'] }).length, 0);
  const slots = Array.from({ length: 14 }, () => ({ value: 'Pho' }));
  fillWeekSlots(slots, smartPickWeek([], 14, null), r => r.name.en);
  assert.ok(slots.every(s => s.value === ''), 'an empty constrained pool clears the week');
});

test('app.js: every recommending flow goes through the hard filter', () => {
  // generation pool (generate, regenerate, day/meal modes, reroll, replace
  // recommendations, "all recipes" browse list) — applied last, after fallbacks
  assert.match(APP, /return hardFilter\(filterMainMeals\(pool, \{ allowSalad: false \}\)\);/);
  for (const fn of ['rerollMeal', 'pwRecommendations', 'generateRandomMenu']) {
    const body = APP.slice(APP.indexOf(`function ${fn}(`), APP.indexOf(`function ${fn}(`) + 2500);
    assert.match(body, /await getGenerationPool\(\)/, `${fn} draws from the constrained pool`);
  }
  // favourites offered next to the recommendations
  assert.match(APP, /if \(rec && passesHardConstraints\(rec\)\) favRecs\.push\(rec\);/);
  // the constraint description comes from the diet chips; no allergen UI yet
  assert.match(APP, /diets: getActiveFilterIds\(\)\.filter\(isDietConstraint\), allergens: \[\]/);
  assert.match(APP, /verifiedOf: \(\) => null/);
});

test('app.js: the user is told when restrictions leave meals unfilled (never relaxed)', () => {
  assert.match(APP, /renderConstraintNote\(filledCount < wantedCount \? \{ filled: filledCount, total: wantedCount \} : null\)/);
  assert.match(APP, /renderConstraintNote\(\{ filled: 0, total: slotsWanted \}\)/);
  assert.match(APP, /renderConstraintNote\(\{ none: true \}\)/);
});

// ── Owner corrections 2026-11-28 ────────────────────────────────────────────
const states = line => Object.fromEntries(Object.entries(preclassifyAllergens({ ingredients: { en: [line] } }).allergens)
  .filter(([, v]) => v.state !== 'UNKNOWN').map(([k, v]) => [k, v.state]));

test('soy sauce: soybeans CONFIRMED, gluten only POSSIBLE (composition differs; tamari too)', () => {
  assert.deepEqual(states('2 tbsp soy sauce'), { gluten: 'POSSIBLE', soybeans: 'CONFIRMED' });
  assert.deepEqual(states('1 tbsp tamari'), { gluten: 'POSSIBLE', soybeans: 'CONFIRMED' });
  assert.deepEqual(states('200 g wheat flour'), { gluten: 'CONFIRMED' });
});

test('pesto: EU tree nuts and milk only POSSIBLE; pine nuts are not an Annex II nut; cashews are', () => {
  assert.deepEqual(states('3 tbsp pesto'), { milk: 'POSSIBLE', nuts: 'POSSIBLE' });
  assert.deepEqual(states('50 g pine nuts'), {});
  assert.deepEqual(states('2 tbsp pine kernels, toasted'), {});
  assert.deepEqual(states('30 g cashews'), { nuts: 'CONFIRMED' });
  assert.deepEqual(states('pesto made with pine nuts and basil'), { milk: 'POSSIBLE', nuts: 'POSSIBLE' });
});

test('masks and qualifiers: look-alikes are not the allergen; "X-free" turns CONFIRMED into POSSIBLE (to verify, not assume)', () => {
  for (const line of ['400 ml coconut milk', '2 tbsp peanut butter', 'oyster mushrooms', '1 tsp nutmeg',
    '100 g rice noodles', '2 tbsp cornflour', '1 butternut squash', 'water chestnuts', 'cream of tartar']) {
    const s = states(line);
    assert.ok(!s.milk && !s.nuts && !s.molluscs && !s.gluten, `${line} → ${JSON.stringify(s)}`);
  }
  assert.deepEqual(states('300 g gluten-free pasta'), { gluten: 'POSSIBLE' });
  assert.deepEqual(states('50 g vegan butter'), { milk: 'POSSIBLE' });
  assert.deepEqual(states('100 ml white wine'), { sulphites: 'POSSIBLE' }, 'sulphites depend on the >10 mg/kg threshold');
});

test('pre-classification is an inference: never verified, never "absent", rules version recorded, hits traceable', () => {
  const r = { ingredients: { en: ['200 g rice', '2 tbsp soy sauce'] } };
  const p = preclassifyAllergens(r);
  assert.equal(p.verified, false);
  assert.equal(p.rules, PRECLASSIFY_RULES_VERSION);
  assert.deepEqual(Object.keys(p.allergens).sort(), [...EU14_ALLERGENS].sort());
  for (const v of Object.values(p.allergens)) assert.ok(['CONFIRMED', 'POSSIBLE', 'UNKNOWN'].includes(v.state));
  assert.equal(p.allergens.milk.state, 'UNKNOWN', 'no signal = UNKNOWN, not absent');
  assert.deepEqual(p.allergens.gluten.hits, [{ line: '2 tbsp soy sauce', term: 'soy sauce', level: 'POSSIBLE' }]);
  assert.ok(Object.values(preclassifyAllergens({}).allergens).every(v => v.state === 'UNKNOWN'));
  assert.equal(preclassifyAllergen('kiwi', ['kiwi']).state, 'UNKNOWN');
  // a pre-classification result fed back as a "record" is not a verified record
  assert.ok(!isHardEligible(recipe(CLEAN), { allergens: ['milk'] }, acc({ allergens: preclassifyAllergens(recipe(CLEAN)) })));
});

test('POSSIBLE is eligible only after a documented human resolution; CONFIRMED never', () => {
  const r = recipe([...CLEAN, '2 tbsp soy sauce']);
  assert.ok(!isHardEligible(r, { allergens: ['gluten'] }, acc(verified([]))), 'unresolved POSSIBLE excludes');
  assert.ok(!isHardEligible(r, { allergens: ['gluten'] }, acc({ allergens: { verified: true, ref: 'rev-1', list: [], resolved: { gluten: { note: 'no ref' } } } })), 'resolution needs a ref');
  assert.ok(isHardEligible(r, { allergens: ['gluten'] }, acc({ allergens: { verified: true, ref: 'rev-1', list: [], resolved: { gluten: { ref: 'label-photo-123', note: 'certified GF tamari' } } } })));
  assert.ok(!isHardEligible(r, { allergens: ['soybeans'] }, acc({ allergens: { verified: true, ref: 'rev-1', list: [], resolved: { soybeans: { ref: 'x' } } } })), 'CONFIRMED cannot be resolved away');
  assert.ok(!isHardEligible(r, { allergens: ['gluten'] }, acc({ allergens: { verified: false, ref: 'rev-1', list: [], resolved: { gluten: { ref: 'x' } } } })), 'resolution inside an unverified record does nothing');
});

test('explicit pick: diet ⇒ confirm, allergen or unknown restriction ⇒ block (no bypass), compliant ⇒ allow', () => {
  const meat = recipe(['500 g beef', '1 onion'], []);
  assert.equal(explicitPickPolicy(meat, { diets: ['vegetarian'] }, acc(null)).action, 'confirm');
  assert.equal(explicitPickPolicy(recipe(CLEAN), { diets: ['vegetarian'] }, acc(null)).action, 'allow');
  assert.equal(explicitPickPolicy(recipe(CLEAN), { allergens: ['milk'] }, acc(null)).action, 'block', 'unverified allergen data');
  assert.equal(explicitPickPolicy(meat, { diets: ['vegetarian'], allergens: ['milk'] }, acc(verified([]))).action, 'confirm',
    'allergen satisfied by a verified record, only the diet is broken');
  assert.equal(explicitPickPolicy(recipe(['500 g beef', '50 g butter'], []), { diets: ['vegetarian'], allergens: ['milk'] },
    acc(verified([]))).action, 'block', 'diet + allergen broken: the allergen wins');
  assert.equal(explicitPickPolicy(recipe([...CLEAN, '50 g butter']), { allergens: ['milk'] }, acc(verified([]))).action, 'block');
  assert.equal(explicitPickPolicy(recipe(CLEAN), { allergens: ['kiwi'] }, acc(verified([]))).action, 'block');
  assert.equal(explicitPickPolicy(recipe(CLEAN), {}, acc(null)).action, 'allow');
});

const between = (start, len) => { const i = APP.indexOf(start); assert.ok(i >= 0, `missing: ${start}`); return APP.slice(i, i + len); };

test('app.js: one explicit-pick gate — block (allergen) before confirm (diet), nothing inserted on "no"', () => {
  const gate = between('function confirmExplicitPick(rec) {', 600);
  const iPolicy = gate.indexOf('explicitPickPolicy(rec, activeHardConstraints(), HARD_ACCESSORS)');
  const iBlock = gate.indexOf("if (policy.action === 'block') { window.alert(constraintText().pickBlocked); return false; }");
  const iConfirm = gate.indexOf("if (policy.action === 'confirm' && !window.confirm(constraintText().pickConfirm)) return false;");
  assert.ok(iPolicy > 0 && iBlock > iPolicy && iConfirm > iBlock, 'policy → block → confirm');
  assert.match(APP, /window\.mpConfirmExplicitPick = confirmExplicitPick;/);
  assert.match(APP, /window\.mpPassesHardConstraints = passesHardConstraints;/);
});

test('app.js: the picker gates BEFORE writing the slot, and marks restricted search results', () => {
  const body = between('function pwPickItem(', 1200);
  const iGate = body.indexOf('if (!confirmExplicitPick(rec)) return;');
  const iWrite = body.indexOf('setSlotValue(input, newText, rec)');
  assert.ok(iGate > 0 && iWrite > iGate, 'gate → write');
  assert.match(APP, /const breaks = !passesHardConstraints\(r\) \? `⚠️ \$\{constraintText\(\)\.pickHint\}` : '';/);
});

test('app.js: homepage featured recipe ("Add it to your week") goes through the gate; a missing gate means no insert (review-1)', () => {
  const body = between("document.querySelector('.hp-featured-cta-link')", 1800);
  const iGate = body.indexOf("if (typeof gate !== 'function' || !gate(recipe)) return;");
  const iWrite = body.indexOf('markSlotRecipe(inp, recipe)');
  assert.ok(body.includes('const gate = window.mpConfirmExplicitPick;'));
  assert.ok(iGate > 0 && iWrite > iGate, 'gate → write');
});

test('app.js: the plan-cart pour skips (keeps in the cart) any recipe that breaks an active restriction', () => {
  const body = between('(function consumePlanCart() {', 3000);
  const iCheck = body.indexOf("if (typeof passes !== 'function' || !passes(rec)) { leftover.push(item); continue; }");
  const iWrite = body.indexOf('setSlotValue(slot, getRecipeText(rec, lang), rec)');
  assert.ok(iCheck > 0 && iWrite > iCheck, 'check → write');
});

// Inventory of every place that writes a recipe into a plan slot. Each one is
// either gated above or runs at page load before any restriction chip can be
// active (saved-plan restore, ?meal= / ?autoplan= deep links) or is not a
// recipe proposal (clear, undo, the setSlotValue helper itself). A NEW write
// path makes this test fail until it is reviewed against SF-004.
test('app.js: inventory of slot-writing call sites is unchanged (new paths must be reviewed for SF-004)', () => {
  const sites = [...APP.matchAll(/(markSlotRecipe|setSlotValue)\(/g)]
    .filter(m => !/function\s+$/.test(APP.slice(Math.max(0, m.index - 10), m.index)))
    .filter(m => !APP.slice(APP.lastIndexOf('\n', m.index) + 1, m.index).trimStart().startsWith('//')); // comments
  const lineOf = i => APP.slice(0, i).split('\n').length;
  const ctx = sites.map(m => APP.slice(m.index, APP.indexOf('\n', m.index)).trim());
  // 20 = helper internals (2) + reroll (2, gated pool) + remove/clear (2) +
  // undo (1) + picker (1, gated) + generate meal/day/week (4, gated pool) +
  // saved-plan restore (1, page load) + featured recipe (1, gated) +
  // ?meal= / ?autoplan= (2, page load) + plan-cart pour (1, gated) +
  // PL-002 history reapply (1, gated: passesHardConstraints, else left empty
  // and counted; owner-approved inventory update 2026-11-30) +
  // PL-003 click-swap (1, not a recipe proposal: it only exchanges the two
  // slots' own meals already in the plan; owner-approved 2026-11-30) +
  // TC-003 leftovers (1, not a recipe proposal: copies the dinner's own recipe,
  // already in the plan, into the next lunch; owner autonomy grant 2026-12-01) +
  // V3-D3 sync remote plan (1, not a recipe proposal: the account's own plan
  // chosen on another device, applied like the saved-plan restore; emptying a
  // slot would delete that meal on every device, so meals breaking a
  // restriction active on this page are counted and the person is warned —
  // see the next test; V3 autonomy grant, flagged to the owner for review)
  assert.equal(sites.length, 21, `slot-write call sites changed (now ${sites.length}):\n${sites.map((m, k) => `${lineOf(m.index)}: ${ctx[k]}`).join('\n')}`);
});

test('V3-D3 remote plan: counts meals breaking an active restriction and the planner warns', () => {
  const body = APP.slice(APP.indexOf('async function applyRemotePlan()'), APP.indexOf('window._mpSyncApply'));
  assert.match(body, /if \(rec \? !passesHardConstraints\(rec\) : \(value && anyHardRestriction\(\)\)\) breaking\+\+;/);
  assert.match(body, /return breaking;/);
  const ui = fs.readFileSync(new URL('../../public/js/sync-ui.js', import.meta.url), 'utf8');
  assert.match(ui, /syncT\(L\(\), 'remoteConstraint', \{ n \}\)/);
});

test('warning text: the owner\'s Romanian text verbatim, 14 locales complete, no positive safety claim', () => {
  const start = APP.indexOf('const CONSTRAINT_NOTE = {');
  const block = APP.slice(start, APP.indexOf('\n  };', start));
  assert.match(APP.slice(start - 600, start), /APPROVED BY THE OWNER, PROVISIONALLY,\n\s*\/\/ WITHOUT LEGAL REVIEW/);
  assert.match(APP.slice(start - 600, start), /not validated by a lawyer/);
  const OWNER_RO = [
    'Informații importante despre alergii și restricții alimentare',
    'Meal Planner filtrează rețetele pe baza informațiilor disponibile despre ingrediente. Rezultatele nu garantează absența alergenilor.',
    'Compoziția ingredientelor procesate și a produselor comerciale poate varia. Verifică întotdeauna etichetele produselor utilizate și ține cont de riscul de contaminare încrucișată.',
    'Dacă ai alergii alimentare severe, nu te baza exclusiv pe filtrele aplicației pentru a decide dacă un preparat este sigur pentru consum.',
  ];
  for (const s of OWNER_RO) assert.ok(block.includes(`'${s}'`), `owner text: ${s.slice(0, 40)}…`);
  const LOCALES = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
  const KEYS = ['title', 'body', 'shortage', 'none', 'pickHint', 'pickConfirm', 'pickBlocked'];
  for (let i = 0; i < LOCALES.length; i++) {
    const lc = LOCALES[i];
    const from = block.indexOf(`\n    ${lc}: { title:`);
    assert.ok(from > 0, `${lc} entry`);
    const to = i + 1 < LOCALES.length ? block.indexOf(`\n    ${LOCALES[i + 1]}: { title:`) : block.length;
    const entry = block.slice(from, to);
    for (const k of KEYS) assert.ok(entry.includes(`${k}: `), `${lc}.${k}`);
    assert.equal((entry.match(/\n\s+body: \[|\n\s+'[^\n]+',?\]?/g) || []).length >= 3, true, `${lc}.body has 3 paragraphs`);
    assert.ok(/\{n\}/.test(entry) && /\{total\}/.test(entry), `${lc} shortage placeholders`);
  }
  const en = block.slice(block.indexOf('\n    en: { title:'), block.indexOf('\n    es: { title:'));
  assert.match(en, /do not guarantee the absence of allergens/);
  assert.match(en, /cross-contamination/);
  assert.match(en, /do not rely solely on the app/);
  // positive claims are forbidden; the approved negations ("do not guarantee") are fine
  assert.doesNotMatch(block, /(?<!not |nu |no )guaranteed safe|is safe for (people with )?allerg|allergen-free|fără alergeni|100 ?% (safe|sigur)/i);
});
