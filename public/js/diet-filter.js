// public/js/diet-filter.js
// Fail-safe diet constraints, shared by the planner (app.js), the SEO plan
// generator (scripts/generate-content.mjs) and the tests.
//
// A diet constraint is a HARD filter, never a preference:
//   - a recipe qualifies only with an explicit, reviewed label (hand-authored
//     in recipes-meta.js or listed in VERIFIED_DIET there). The absence of an
//     animal ingredient in a regex is never treated as proof — unknown means
//     "not vegetarian";
//   - the constraint is never relaxed to fill a plan: callers leave slots
//     empty (planner) or repeat within the constrained pool (SEO plans).
// Preference chips (cuisine, quick, family …) keep their OR semantics and
// their legacy fallback; diet constraints are applied on top with AND.

export const DIET_CONSTRAINTS = Object.freeze({
  vegetarian: tags => tags.includes('vegetarian') || tags.includes('vegan'),
});

export const isDietConstraint = id => Object.prototype.hasOwnProperty.call(DIET_CONSTRAINTS, id);

export function isVegetarianEligible(tags) {
  return DIET_CONSTRAINTS.vegetarian(Array.isArray(tags) ? tags : []);
}

export function isVeganEligible(tags) {
  return Array.isArray(tags) && tags.includes('vegan');
}

// Keep only recipes that satisfy every active diet constraint.
export function applyDietConstraints(pool, activeIds, tagsOf) {
  const diet = (activeIds || []).filter(isDietConstraint);
  if (!diet.length) return pool;
  return pool.filter(r => diet.every(id => DIET_CONSTRAINTS[id](tagsOf(r) || [])));
}

// Generation pool from the active chips.
//   prefs (non-diet chips): union (OR); if they match < 2 recipes, the
//     preferences are relaxed (legacy behaviour) — but only the preferences;
//   diet chips: intersection (AND), applied before and after any relaxation.
export function buildFilteredPool(base, activeIds, filterDefs, tagsOf) {
  const ids = activeIds || [];
  const prefTests = ids
    .filter(id => !isDietConstraint(id))
    .map(id => (filterDefs || []).find(f => f.id === id))
    .filter(f => f && typeof f.test === 'function')
    .map(f => f.test);
  const constrained = applyDietConstraints(base, ids, tagsOf);
  if (!prefTests.length) return constrained;
  const both = constrained.filter(r => prefTests.some(test => test(r)));
  if (both.length >= 2) return both;
  // Too few matches for the preferences: drop the preferences, keep the diet.
  return constrained;
}

// ── SF-004: hard-constraint engine (diets + EU-14 allergens) ─────────────────
// One fail-safe predicate for every flow that proposes recipes (generate,
// regenerate, reroll, replace recommendations, browse lists, favourites).
//
// Allergen data has two clearly separated layers (owner, 2026-11-28):
//   1. automatic PRE-CLASSIFICATION from the English ingredient text
//      (`preclassifyAllergens`). Per allergen it yields only
//        CONFIRMED — an ingredient that is, or always contains, the allergen
//                    (butter → milk, wheat flour → gluten, tofu → soybeans);
//        POSSIBLE  — a compound/commercial ingredient whose composition varies
//                    (soy sauce → gluten, pesto → milk + tree nuts,
//                    stock cube → celery + gluten, wine → sulphites);
//        UNKNOWN   — no signal in the text. The absence of a word is NOT
//                    evidence of absence: UNKNOWN never means "free from".
//      Pre-classification is an inference: it never produces verified:true;
//   2. a HUMAN, documented verification record (SF-002 contract)
//        { verified: true, ref, list: [allergens present],
//          resolved: { <id>: { ref, note } } }   // reviewed POSSIBLE signals
//      created by the verification process, never by this code.
//
// A recipe is eligible under an allergen restriction only when a verified
// record exists, does not list the allergen, the text is not CONFIRMED for it,
// and any POSSIBLE signal was explicitly resolved in the record. Everything
// else — no record, unverified, no ref, unknown ids, unreadable data, missing
// ingredient lines, a CONFIRMED conflict — excludes the recipe.
// Vegan needs a verified vegan record + the reviewed vegetarian label + no
// CONFIRMED/POSSIBLE animal product. Unknown restriction ids ⇒ nothing is
// eligible. Constraints are never relaxed to fill a plan.
// Eligibility is NOT a safety guarantee (SB-05): processed products vary and
// cross-contamination is outside any recipe record.

// Regulation (EU) No 1169/2011 Annex II — same ids as
// scripts/enrichment/schema.mjs ALLERGENS (pinned by tests/planner/sf004-*).
export const EU14_ALLERGENS = Object.freeze([
  'gluten', 'crustaceans', 'eggs', 'fish', 'peanuts', 'soybeans', 'milk',
  'nuts', 'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs',
]);

export const HARD_DIETS = Object.freeze(['vegetarian', 'vegan']);

export const ALLERGEN_STATES = Object.freeze({ CONFIRMED: 'CONFIRMED', POSSIBLE: 'POSSIBLE', UNKNOWN: 'UNKNOWN' });

// Rules version, recorded with every pre-classification so a later review can
// tell which rules produced a suggestion.
// rules-2 (SF-010, 2026-11-29): English gaps found by SF-009's cross-locale check,
// plus the owner's spec correction: dish / product names that usually contain
// wheat but have gluten-free versions are POSSIBLE (only the cereal itself or a
// direct derivative is CONFIRMED); documented false-positive corrections
// (bean curd ≠ dairy curd); lactose-free milk is milk (milk protein).
export const PRECLASSIFY_RULES_VERSION = 'sf004-text-rules-2';

// Per allergen: `confirmed` / `possible` terms (whole words, English lines),
// `mask` phrases removed before matching (they look like the allergen but are
// not it under Annex II: pine nuts, coconut milk, oyster mushrooms …), and
// `qualifiers` that turn a CONFIRMED hit on the same line into POSSIBLE
// ("gluten-free pasta" — composition must then be verified, not assumed).
export const ALLERGEN_RULES = Object.freeze({
  gluten: {
    // Annex II: wheat (incl. spelt, khorasan), rye, barley, oats + hybrids.
    // CONFIRMED = the cereal itself, a flour named as wheat flour, or a direct
    // derivative (semolina, bulgur, seitan, malt …).
    confirmed: ['gluten', 'wheat', 'wheat flour', 'plain flour', 'all-purpose flour', 'bread flour',
      'self-raising flour', 'self-rising flour', 'cake flour', 'barley', 'rye', 'oat', 'oats', 'oatmeal',
      'spelt', 'kamut', 'khorasan', 'einkorn', 'emmer', 'triticale', 'semolina', 'durum',
      'bulgur', 'bulghur', 'farro', 'freekeh', 'seitan', 'malt'],
    // POSSIBLE = flour of unnamed grain, compound products, and (SF-010 owner
    // spec correction) dish / product names that usually contain wheat but have
    // gluten-free versions: the actual ingredients must be checked.
    possible: ['flour', 'noodle', 'noodles', 'ramen', 'soba', 'tortilla', 'tortillas', 'wonton',
      'dumpling', 'dumplings', 'gnocchi', 'bun', 'buns', 'roll', 'rolls', 'cake', 'roux', 'beer', 'ale',
      'soy sauce', 'shoyu', 'tamari', 'teriyaki', 'hoisin', 'gochujang', 'miso', 'worcestershire',
      'stock cube', 'bouillon', 'seasoning cube', 'curry paste', 'baking powder',
      // rules-1 CONFIRMED → POSSIBLE (dish / product names; gluten-free versions exist)
      'couscous', 'breadcrumb', 'breadcrumbs', 'panko', 'crouton', 'croutons', 'bread', 'pasta', 'spaghetti',
      'macaroni', 'penne', 'fusilli', 'linguine', 'tagliatelle', 'fettuccine', 'lasagna', 'lasagne', 'orzo',
      'udon', 'pita', 'pitta', 'naan', 'pastry', 'phyllo', 'filo', 'puff pastry', 'biscuit', 'biscuits',
      'cracker', 'crackers', 'bran', 'matzo',
      // SF-010: breads, doughs and baked goods the cross-locale check found missing
      'breads', 'flatbread', 'flatbreads', 'baguette', 'baguettes', 'ciabatta', 'focaccia', 'lavash',
      'pide', 'somun', 'khubz', 'chapati', 'chapatis', 'paratha', 'parathas', 'roti', 'brioche',
      'croissant', 'croissants', 'bagel', 'bagels', 'pretzel', 'pretzels', 'sourdough', 'pizza dough',
      'gingerbread', 'lebkuchen', 'youtiao', 'cruller', 'crullers',
      'dough', 'doughs', 'batter', 'cornbread', 'pizza', 'pancake', 'pancakes', 'crepe', 'crepes',
      'crêpe', 'crêpes', 'muffin', 'muffins', 'scone', 'scones', 'cookie', 'cookies', 'pie crust', 'pizza crust'],
    mask: ['rice flour', 'corn flour', 'cornflour', 'maize flour', 'chickpea flour', 'gram flour',
      'besan', 'almond flour', 'coconut flour', 'buckwheat flour', 'tapioca flour', 'potato flour',
      'cassava flour', 'rice noodle', 'rice noodles', 'glass noodles', 'cellophane noodles',
      'rice paper', 'corn tortilla', 'corn tortillas', 'buckwheat'],
    qualifiers: ['gluten-free', 'gluten free'],
  },
  crustaceans: {
    confirmed: ['crustacean', 'crustaceans', 'shrimp', 'shrimps', 'prawn', 'prawns', 'crab', 'crabs',
      'lobster', 'crayfish', 'crawfish', 'langoustine', 'langoustines', 'scampi', 'krill', 'shrimp paste',
      'dried shrimp', 'belacan', 'kapi'],
    possible: ['seafood', 'kimchi', 'xo sauce', 'bouillabaisse', 'fish stock', 'shellfish'],
    mask: [],
    qualifiers: [],
  },
  eggs: {
    confirmed: ['egg', 'eggs', 'yolk', 'yolks', 'egg white', 'egg whites', 'albumen', 'meringue',
      'hollandaise', 'bearnaise', 'béarnaise', 'custard', 'brioche', 'egg noodles', 'eggnog', 'mayonnaise', 'mayo'],
    possible: ['aioli', 'fresh pasta', 'egg pasta', 'tartare sauce', 'tartar sauce', 'remoulade', 'caesar dressing'],
    mask: [],
    qualifiers: ['egg-free', 'eggless', 'vegan'],
  },
  fish: {
    confirmed: ['fish', 'anchovy', 'anchovies', 'tuna', 'salmon', 'cod', 'haddock', 'hake', 'sardine',
      'sardines', 'mackerel', 'trout', 'tilapia', 'bonito', 'katsuobushi', 'fish sauce', 'nam pla',
      'nuoc mam', 'bottarga', 'roe', 'caviar', 'herring', 'halibut', 'sea bass', 'snapper', 'pollock',
      'swordfish', 'eel', 'carp', 'catfish', 'sprat', 'sprats', 'whitebait', 'surimi', 'fish stock',
      // SF-010: species the cross-locale check found missing
      'rockfish', 'rascasse', 'weever', 'wrasse', 'monkfish', 'bream', 'sea bream', 'turbot', 'plaice',
      'pollack', 'whiting', 'grouper', 'barramundi', 'mullet', 'red mullet', 'pike', 'perch', 'sole',
      'mahi-mahi', 'mahi mahi', 'kingfish', 'shad', 'john dory', 'skate', 'sturgeon', 'zander'],
    possible: ['dashi', 'worcestershire', 'caesar dressing', 'kimchi', 'seafood', 'xo sauce', 'curry paste'],
    mask: [],
    qualifiers: ['vegan', 'fish-free'],
  },
  peanuts: {
    confirmed: ['peanut', 'peanuts', 'peanut butter', 'groundnut', 'groundnuts', 'arachis', 'monkey nut', 'monkey nuts'],
    possible: ['satay', 'gado-gado', 'gado gado', 'mole', 'praline'],
    mask: [],
    qualifiers: [],
  },
  soybeans: {
    confirmed: ['soy', 'soya', 'soybean', 'soybeans', 'soy sauce', 'shoyu', 'tamari', 'tofu', 'tempeh',
      'edamame', 'miso', 'natto', 'doenjang', 'yuba', 'okara', 'soy milk',
      'bean curd', 'beancurd', 'fermented bean curd', 'soybean paste'], // SF-010
    possible: ['teriyaki', 'hoisin', 'gochujang', 'lecithin', 'black bean sauce', 'stock cube',
      'bouillon', 'vegetarian mince', 'meat substitute', 'worcestershire'],
    mask: [],
    qualifiers: [],
  },
  milk: {
    confirmed: ['milk', 'butter', 'buttermilk', 'cream', 'cheese', 'yogurt', 'yoghurt', 'ghee', 'whey',
      'casein', 'lactose', 'kefir', 'paneer', 'ricotta', 'mozzarella', 'parmesan', 'parmigiano', 'pecorino',
      'feta', 'mascarpone', 'creme fraiche', 'crème fraîche', 'sour cream', 'custard', 'bechamel',
      'béchamel', 'curd', 'curds', 'labneh', 'quark', 'smetana', 'halloumi', 'gruyere', 'gruyère',
      'cheddar', 'brie', 'gorgonzola', 'burrata', 'kashkaval', 'telemea', 'condensed milk', 'evaporated milk',
      // SF-010: cheeses and dairy words the cross-locale check found missing
      'emmental', 'emmentaler', 'comte', 'comté', 'manchego', 'provolone', 'gouda', 'edam', 'camembert',
      'roquefort', 'stilton', 'taleggio', 'fontina', 'asiago', 'raclette', 'reblochon', 'queso',
      'queso fresco', 'crema', 'cotija', 'skyr', 'dulce de leche', 'buttered', 'yogurts', 'yoghurts'],
    possible: ['pesto', 'naan', 'brioche', 'milk chocolate', 'chocolate', 'margarine', 'gnocchi',
      'mashed potatoes', 'cream sauce'],
    mask: ['coconut milk', 'coconut cream', 'almond milk', 'oat milk', 'soy milk', 'soya milk',
      'rice milk', 'cashew milk', 'peanut butter', 'almond butter', 'cashew butter', 'nut butter',
      'cocoa butter', 'shea butter', 'apple butter', 'cream of tartar', 'butter beans', 'butternut',
      // SF-010 documented false-positive correction (owner spec): "bean curd" is
      // tofu, not dairy curd. Only the phrase is masked, so any other dairy word
      // on the same line or in the same recipe still makes milk CONFIRMED.
      'bean curd', 'beancurd'],
    // "lactose-free" is NOT a qualifier: lactose-free milk still contains milk
    // protein, the Annex II allergen (SF-010 owner spec correction).
    qualifiers: ['dairy-free', 'dairy free', 'vegan', 'plant-based'],
  },
  nuts: {
    // Annex II tree nuts: almonds, hazelnuts, walnuts, cashews, pecans,
    // Brazil nuts, pistachios, macadamia/Queensland nuts. Pine nuts, coconut,
    // chestnuts and tiger nuts are NOT in that list.
    confirmed: ['almond', 'almonds', 'hazelnut', 'hazelnuts', 'walnut', 'walnuts', 'cashew', 'cashews',
      'pecan', 'pecans', 'pistachio', 'pistachios', 'macadamia', 'brazil nut', 'brazil nuts',
      'queensland nut', 'marzipan', 'frangipane', 'gianduja', 'nutella', 'almond flour', 'almond milk',
      'almond butter', 'cashew butter'],
    possible: ['nut', 'nuts', 'mixed nuts', 'nut butter', 'pesto', 'praline', 'nougat', 'amaretti',
      'amaretto', 'baklava', 'dukkah', 'muesli', 'granola', 'romesco'],
    mask: ['pine nut', 'pine nuts', 'pine kernels', 'pinoli', 'tiger nut', 'tiger nuts', 'nutmeg',
      'coconut', 'chestnut', 'chestnuts', 'water chestnut', 'water chestnuts', 'butternut', 'peanut',
      'peanuts', 'peanut butter', 'groundnut', 'monkey nut', 'monkey nuts'],
    qualifiers: ['nut-free'],
  },
  celery: {
    confirmed: ['celery', 'celeriac', 'celery salt', 'celery seed', 'celery seeds', 'celery root'],
    possible: ['stock cube', 'bouillon', 'seasoning cube', 'vegetable stock', 'chicken stock', 'beef stock',
      'mirepoix', 'soffritto', 'curry powder', 'vegeta'],
    mask: [],
    qualifiers: [],
  },
  mustard: {
    confirmed: ['mustard', 'dijon', 'mustard seed', 'mustard seeds', 'mustard greens', 'mustard oil'],
    possible: ['mayonnaise', 'mayo', 'curry powder', 'vinaigrette', 'remoulade', 'piccalilli', 'ketchup'],
    mask: [],
    qualifiers: [],
  },
  sesame: {
    confirmed: ['sesame', 'sesame oil', 'sesame seeds', 'tahini', 'tahina', 'gomasio'],
    possible: ['hummus', 'houmous', 'halva', 'halwa', 'zaatar', 'za\'atar', 'furikake', 'dukkah',
      'baba ganoush', 'shichimi', 'gochujang'],
    mask: [],
    qualifiers: [],
  },
  sulphites: {
    // Annex II: sulphur dioxide/sulphites only above 10 mg/kg or 10 mg/l, so
    // text can confirm only an explicit sulphite; the rest depends on product.
    confirmed: ['sulphite', 'sulphites', 'sulfite', 'sulfites', 'sulphur dioxide', 'sulfur dioxide',
      'metabisulphite', 'metabisulfite'],
    possible: ['wine', 'white wine', 'red wine', 'sherry', 'vermouth', 'port wine', 'cider', 'vinegar',
      'raisin', 'raisins', 'sultana', 'sultanas', 'dried apricot', 'dried apricots', 'dried fruit',
      'prunes', 'molasses', 'mirin', 'sake', 'shaoxing', 'beer', 'ale', 'pickled', 'sauerkraut',
      'lemon juice concentrate', 'balsamic'],
    mask: [],
    qualifiers: [],
  },
  lupin: {
    confirmed: ['lupin', 'lupine', 'lupini', 'lupin flour'],
    possible: [],
    mask: [],
    qualifiers: [],
  },
  molluscs: {
    confirmed: ['mollusc', 'molluscs', 'mollusk', 'mollusks', 'mussel', 'mussels', 'clam', 'clams',
      'oyster', 'oysters', 'scallop', 'scallops', 'squid', 'calamari', 'octopus', 'cuttlefish', 'snail',
      'snails', 'escargot', 'abalone', 'whelk', 'whelks', 'cockle', 'cockles', 'oyster sauce'],
    possible: ['seafood', 'shellfish', 'xo sauce', 'paella'],
    mask: ['oyster mushroom', 'oyster mushrooms'],
    qualifiers: [],
  },
});

// Animal products beyond the EU-14 groups that a vegan record must not
// contradict (meat is excluded by the reviewed vegetarian label it requires).
export const VEGAN_EXTRA_TERMS = Object.freeze(['honey', 'gelatin', 'gelatine', 'lard', 'tallow', 'suet',
  'dripping', 'carmine', 'isinglass', 'shellac', 'bone broth']);
const VEGAN_ANIMAL_ALLERGENS = Object.freeze(['milk', 'eggs', 'fish', 'crustaceans', 'molluscs']);

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Whole words (letters of any script count as word characters), so "egg"
// never matches "eggplant" nor "nut" "nutmeg". Longest phrases first.
const termRe = terms => (terms.length
  ? new RegExp(`(^|[^\\p{L}])(${[...terms].sort((a, b) => b.length - a.length).map(escapeRe).join('|')})(?=$|[^\\p{L}])`, 'giu')
  : null);
const COMPILED = Object.freeze(Object.fromEntries(Object.entries(ALLERGEN_RULES).map(([id, r]) => [id, {
  confirmed: termRe(r.confirmed), possible: termRe(r.possible), mask: termRe(r.mask), qualifiers: termRe(r.qualifiers),
}])));
const VEGAN_EXTRA_RE = termRe(VEGAN_EXTRA_TERMS);

function allHits(re, text) {
  if (!re) return [];
  re.lastIndex = 0;
  const out = [];
  for (let m = re.exec(text); m; m = re.exec(text)) out.push(m[2].toLowerCase());
  return out;
}

// English ingredient lines of a recipe ([] when unreadable).
export function ingredientLinesEn(recipe) {
  const ing = recipe && recipe.ingredients;
  const en = ing && !Array.isArray(ing) ? ing.en : ing;
  if (Array.isArray(en)) return en.filter(l => typeof l === 'string');
  if (typeof en === 'string') return en.split(/\n|;/);
  return [];
}

// Pre-classification of ONE allergen from ingredient lines.
// → { state, hits: [{ line, term, level }] }  (state never means "absent")
export function preclassifyAllergen(id, lines) {
  const c = COMPILED[id];
  if (!c) return { state: ALLERGEN_STATES.UNKNOWN, hits: [], error: `unknown allergen ${id}` };
  const hits = [];
  for (const raw of lines || []) {
    const line = String(raw);
    let text = line;
    if (c.mask) { c.mask.lastIndex = 0; text = text.replace(c.mask, (m, pre) => `${pre}${' '.repeat(m.length - pre.length)}`); }
    const qualified = allHits(c.qualifiers, text).length > 0;
    for (const term of allHits(c.confirmed, text)) hits.push({ line, term, level: qualified ? 'POSSIBLE' : 'CONFIRMED' });
    for (const term of allHits(c.possible, text)) hits.push({ line, term, level: 'POSSIBLE' });
  }
  const state = hits.some(h => h.level === 'CONFIRMED') ? ALLERGEN_STATES.CONFIRMED
    : hits.length ? ALLERGEN_STATES.POSSIBLE : ALLERGEN_STATES.UNKNOWN;
  return { state, hits };
}

// Pre-classification of a recipe for all 14 allergens. An inference only:
// `verified` is always false and must never be copied into a verified record.
export function preclassifyAllergens(recipe) {
  const lines = ingredientLinesEn(recipe);
  const allergens = {};
  for (const id of EU14_ALLERGENS) allergens[id] = lines.length ? preclassifyAllergen(id, lines)
    : { state: ALLERGEN_STATES.UNKNOWN, hits: [], note: 'no English ingredient lines' };
  return { rules: PRECLASSIFY_RULES_VERSION, verified: false, allergens };
}

// { diets, allergens, unknown } from a loose description.
export function normalizeHardConstraints(c) {
  const diets = [];
  const allergens = [];
  const unknown = [];
  for (const id of (c && c.diets) || []) (HARD_DIETS.includes(id) ? diets : unknown).push(id);
  for (const id of (c && c.allergens) || []) (EU14_ALLERGENS.includes(id) ? allergens : unknown).push(id);
  return { diets: [...new Set(diets)], allergens: [...new Set(allergens)], unknown };
}

export function hasHardConstraints(c) {
  const n = normalizeHardConstraints(c);
  return n.diets.length + n.allergens.length + n.unknown.length > 0;
}

const okRecord = rec => !!rec && rec.verified === true && typeof rec.ref === 'string' && rec.ref.trim() !== '';
const okResolution = r => !!r && typeof r.ref === 'string' && r.ref.trim() !== '';

// Why `recipe` breaks the constraints; [] means eligible.
//   tagsOf(recipe)     → reviewed tags (vegetarian label, SF-003)
//   verifiedOf(recipe) → human records { vegan: { verified, ref },
//                        allergens: { verified, ref, list, resolved } } or nothing
export function hardConstraintViolations(recipe, constraints, { tagsOf = r => r && r.tags, verifiedOf = () => null } = {}) {
  const { diets, allergens, unknown } = normalizeHardConstraints(constraints);
  const out = unknown.map(id => `unknown:${id}`);
  if (!diets.length && !allergens.length) return out;
  let tags = [];
  try { const t = tagsOf(recipe); if (Array.isArray(t)) tags = t; } catch (_) { /* unreadable ⇒ no label */ }
  let v = {};
  try { v = verifiedOf(recipe) || {}; } catch (_) { /* unreadable ⇒ unverified */ }
  const lines = ingredientLinesEn(recipe);

  if (diets.length && !DIET_CONSTRAINTS.vegetarian(tags)) out.push('diet:vegetarian:unlabelled');
  if (diets.includes('vegan')) {
    if (!okRecord(v.vegan)) out.push('diet:vegan:unverified');
    if (!lines.length) out.push('diet:vegan:no-ingredients');
    for (const id of VEGAN_ANIMAL_ALLERGENS) {
      const p = preclassifyAllergen(id, lines);
      if (p.state !== ALLERGEN_STATES.UNKNOWN) out.push(`diet:vegan:${id}:${p.state}:${p.hits[0].term}`);
    }
    const extra = lines.flatMap(l => allHits(VEGAN_EXTRA_RE, String(l)));
    if (extra.length) out.push(`diet:vegan:term:${extra[0]}`);
  }
  if (allergens.length) {
    const rec = v.allergens;
    const list = okRecord(rec) && Array.isArray(rec.list) ? rec.list : null;
    const listOk = !!list && list.every(id => EU14_ALLERGENS.includes(id));
    if (!lines.length) out.push('allergen:no-ingredients');
    for (const id of allergens) {
      if (!listOk) out.push(`allergen:${id}:unverified`);
      else if (list.includes(id)) out.push(`allergen:${id}:present`);
      const p = preclassifyAllergen(id, lines);
      if (p.state === ALLERGEN_STATES.CONFIRMED) out.push(`allergen:${id}:CONFIRMED:${p.hits.find(h => h.level === 'CONFIRMED').term}`);
      else if (p.state === ALLERGEN_STATES.POSSIBLE && !(listOk && okResolution(rec.resolved && rec.resolved[id]))) {
        out.push(`allergen:${id}:POSSIBLE:${p.hits[0].term}`);
      }
    }
  }
  return out;
}

export function isHardEligible(recipe, constraints, accessors) {
  return hardConstraintViolations(recipe, constraints, accessors).length === 0;
}

// Keep only recipes that satisfy every hard constraint (never relaxed).
export function applyHardConstraints(pool, constraints, accessors) {
  const list = Array.isArray(pool) ? pool : [];
  if (!hasHardConstraints(constraints)) return list;
  return list.filter(r => isHardEligible(r, constraints, accessors));
}

// A recipe the user chose EXPLICITLY (search/picker) against active
// restrictions: diet only ⇒ 'confirm' (warn, insert only after an explicit
// yes); any allergen or unknown restriction broken ⇒ 'block' (no bypass —
// the planner has no severity information, so every allergen restriction is
// treated as severe).
export function explicitPickPolicy(recipe, constraints, accessors) {
  const reasons = hardConstraintViolations(recipe, constraints, accessors);
  if (!reasons.length) return { action: 'allow', reasons };
  const severe = reasons.some(r => r.startsWith('allergen:') || r.startsWith('unknown:'));
  return { action: severe ? 'block' : 'confirm', reasons };
}
