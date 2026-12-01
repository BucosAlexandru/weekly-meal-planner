// FD-003 — Enrichment data contract v2: the overlay shape.
//
// An overlay LAYERS OVER public/js/recipes.js; it never migrates or edits it.
// It is a JSON document:
//
//   {
//     "format": "meal-planner-enrichment/2",
//     "stage": "pilot",                        // optional (FD-004): see PILOT RULES below
//     "recipes": {
//       "<recipe id>": {                       // key = recipes.js `id` (as a string)
//         "ingredients": [                     // optional; one entry per enriched ingredient LINE
//           {
//             "line": 0,                       // index into ingredients[<lc>] — must exist in all 14 locales
//             "canonical": P<string>,          // id from scripts/taxonomy/ingredients.mjs (INGREDIENT_IDS)
//             "quantity": P<{ amount: number > 0, unit: UNIT }>,
//             "unresolved": "reason"           // optional (FD-004): why canonical and/or quantity
//                                              // are absent — never guessed
//           }
//         ],
//         "nutritionPerServing": P<{ kcal, protein_g, carbs_g, fat_g, fiber_g?, sugar_g?, salt_g? }>,
//         "allergens":  P<ALLERGEN[]>,         // EU Regulation 1169/2011 Annex II, 14 groups — CONTAINS
//         "freeFrom":   P<ALLERGEN[]>,         // SF-002: allergen-FREE claims; only with a verified
//                                              // review record (verified: true + ref) AND a verified
//                                              // `allergens` list; never overlapping it (allergens.mjs)
//         "diet":       P<{ vegetarian: boolean, vegan: boolean, glutenFree?: boolean, lactoseFree?: boolean }>,
//                                              // SF-006: vegan=true is a claim too — verified diet record + verified
//                                              // allergens list free of milk/eggs/fish/crustaceans/molluscs
//         "equipment":  P<EQUIPMENT[]>,
//         "method":     P<METHOD[]>
//       }
//     }
//   }
//
// P<T> ("provenanced") wraps EVERY value:
//   { "value": T, "source": SOURCE, "verified": boolean, "updatedAt": "YYYY-MM-DD[THH:MM:SSZ]", "ref"?: string }
//
// Provenance rule (the point of the contract): heuristic or fixture data can
// never pass as verified. `verified: true` is only accepted for a source in
// VERIFIABLE_SOURCES and only with a non-empty `ref` (the database record id
// or the reviewer + date). The validator rejects anything else.
//
// PILOT RULES (FD-004, owner condition 2026-10-14 — no unverified nutrition
// may be published or exposed): an overlay with "stage": "pilot" may carry NO
// nutritionPerServing, allergens or diet at all, and no value may be
// verified: true. The validator rejects such a pilot overlay.
//
// This file holds the vocabulary and the shape check only. Corpus checks
// (recipe ids, line indexes, canonical ids) live in validate.mjs.

export const FORMAT = 'meal-planner-enrichment/2';

export const SOURCES = Object.freeze(['heuristic', 'fixture', 'manual', 'database']);
export const VERIFIABLE_SOURCES = Object.freeze(['manual', 'database']);

// Normalized units only. Free-text units ("a pinch", "to taste") are not
// quantities: leave `quantity` out for those lines.
export const UNITS = Object.freeze(['g', 'kg', 'ml', 'l', 'piece', 'tsp', 'tbsp', 'cup', 'clove', 'slice', 'can', 'bunch']);

export const ALLERGENS = Object.freeze([
  'gluten', 'crustaceans', 'eggs', 'fish', 'peanuts', 'soybeans', 'milk',
  'nuts', 'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs',
]);

// SF-006: allergen groups that are animal-derived — a vegan claim excludes all of them.
export const ANIMAL_ALLERGENS = Object.freeze(['milk', 'eggs', 'fish', 'crustaceans', 'molluscs']);

export const EQUIPMENT = Object.freeze(['oven', 'stovetop', 'grill', 'microwave', 'slow-cooker', 'pressure-cooker', 'air-fryer', 'blender', 'food-processor', 'wok', 'none']);
export const METHODS = Object.freeze(['bake', 'roast', 'boil', 'simmer', 'steam', 'fry', 'deep-fry', 'saute', 'grill', 'braise', 'stew', 'raw', 'no-cook']);

export const NUTRITION_REQUIRED = Object.freeze(['kcal', 'protein_g', 'carbs_g', 'fat_g']);
export const NUTRITION_OPTIONAL = Object.freeze(['fiber_g', 'sugar_g', 'salt_g']);
export const DIET_REQUIRED = Object.freeze(['vegetarian', 'vegan']);
export const DIET_OPTIONAL = Object.freeze(['glutenFree', 'lactoseFree']);

// 'pilot' (FD-004): ingredient lines only, no nutrition/allergen/diet values.
// 'nutrition-draft' (FD-005, SB-02): nutritionPerServing ONLY, source "database"
// with a `ref` naming the FDC records, and verified:false — a draft for human
// verification, never a verified value.
export const STAGES = Object.freeze(['pilot', 'nutrition-draft']);
export const PILOT_FORBIDDEN_FIELDS = Object.freeze(['nutritionPerServing', 'allergens', 'freeFrom', 'diet']);

export const RECIPE_FIELDS = Object.freeze(['ingredients', 'nutritionPerServing', 'allergens', 'freeFrom', 'diet', 'equipment', 'method']);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z)?$/;
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = v => typeof v === 'number' && Number.isFinite(v);

function unknownKeys(obj, allowed, where, errors) {
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) errors.push(`${where}: unknown field "${k}"`);
}

// Checks a P<T> wrapper; returns true when the wrapper itself is sound so the
// caller can go on to check `value`.
export function checkProvenance(p, where, errors) {
  if (!isObj(p)) { errors.push(`${where}: must be a provenance object { value, source, verified, updatedAt }`); return false; }
  unknownKeys(p, ['value', 'source', 'verified', 'updatedAt', 'ref'], where, errors);
  let ok = true;
  if (!('value' in p)) { errors.push(`${where}: missing "value"`); ok = false; }
  if (!SOURCES.includes(p.source)) { errors.push(`${where}: source must be one of ${SOURCES.join('|')} (got ${JSON.stringify(p.source)})`); ok = false; }
  if (typeof p.verified !== 'boolean') { errors.push(`${where}: "verified" must be true or false`); ok = false; }
  if (typeof p.updatedAt !== 'string' || !ISO_DATE.test(p.updatedAt) || Number.isNaN(Date.parse(p.updatedAt))) { errors.push(`${where}: "updatedAt" must be an ISO date`); ok = false; }
  if ('ref' in p && (typeof p.ref !== 'string' || !p.ref.trim())) { errors.push(`${where}: "ref" must be a non-empty string`); ok = false; }
  if (p.verified === true) {
    if (!VERIFIABLE_SOURCES.includes(p.source)) { errors.push(`${where}: verified=true is not allowed for source "${p.source}" (only ${VERIFIABLE_SOURCES.join('|')})`); ok = false; }
    if (typeof p.ref !== 'string' || !p.ref.trim()) { errors.push(`${where}: verified=true needs a "ref" (record id or reviewer + date)`); ok = false; }
  }
  return ok;
}

function checkEnumList(v, allowed, where, errors) {
  if (!Array.isArray(v)) { errors.push(`${where}: must be an array`); return; }
  for (const x of v) if (!allowed.includes(x)) errors.push(`${where}: "${x}" is not one of ${allowed.join('|')}`);
  if (new Set(v).size !== v.length) errors.push(`${where}: duplicate entries`);
}

function checkNumbers(v, required, optional, where, errors) {
  if (!isObj(v)) { errors.push(`${where}: must be an object`); return; }
  unknownKeys(v, [...required, ...optional], where, errors);
  for (const k of required) if (!(k in v)) errors.push(`${where}: missing "${k}"`);
  for (const [k, n] of Object.entries(v)) if ([...required, ...optional].includes(k) && (!isNum(n) || n < 0)) errors.push(`${where}.${k}: must be a number ≥ 0`);
}

// Shape check only (no corpus). Returns an array of readable errors.
export function validateShape(overlay) {
  const errors = [];
  if (!isObj(overlay)) return ['overlay: must be a JSON object'];
  unknownKeys(overlay, ['format', 'stage', 'recipes'], 'overlay', errors);
  if (overlay.format !== FORMAT) errors.push(`overlay.format: must be "${FORMAT}"`);
  if ('stage' in overlay && !STAGES.includes(overlay.stage)) errors.push(`overlay.stage: must be one of ${STAGES.join('|')}`);
  const pilot = overlay.stage === 'pilot';
  if (overlay.stage === 'nutrition-draft' && isObj(overlay.recipes)) {
    for (const [id, rec] of Object.entries(overlay.recipes)) {
      if (!isObj(rec)) continue;
      for (const k of Object.keys(rec)) if (k !== 'nutritionPerServing') errors.push(`recipes["${id}"].${k}: a nutrition-draft overlay carries nutritionPerServing only`);
      const n = rec.nutritionPerServing;
      if (!isObj(n)) { errors.push(`recipes["${id}"]: nutrition-draft entry without nutritionPerServing`); continue; }
      if (n.verified !== false) errors.push(`recipes["${id}"].nutritionPerServing: a nutrition draft must be verified:false (human verification comes later)`);
      if (n.source !== 'database') errors.push(`recipes["${id}"].nutritionPerServing: a nutrition draft must cite source "database"`);
      if (typeof n.ref !== 'string' || !n.ref.trim()) errors.push(`recipes["${id}"].nutritionPerServing: a nutrition draft needs a "ref" naming its database records`);
    }
  }
  if (pilot && isObj(overlay.recipes)) {
    for (const [id, rec] of Object.entries(overlay.recipes)) {
      if (!isObj(rec)) continue;
      for (const k of PILOT_FORBIDDEN_FIELDS) if (k in rec) errors.push(`recipes["${id}"].${k}: not allowed in a pilot overlay (no nutrition, allergen or diet values — owner condition 2026-10-14)`);
    }
    const walk = (v, at) => {
      if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${at}[${i}]`));
      if (!isObj(v)) return;
      if (v.verified === true) errors.push(`${at}: verified=true is not allowed in a pilot overlay (machine-derived values only)`);
      for (const [k, x] of Object.entries(v)) walk(x, `${at}.${k}`);
    };
    walk(overlay.recipes, 'recipes');
  }
  if (!isObj(overlay.recipes)) { errors.push('overlay.recipes: must be an object keyed by recipe id'); return errors; }
  for (const [id, rec] of Object.entries(overlay.recipes)) {
    const at = `recipes["${id}"]`;
    if (!/^\d+$/.test(id)) errors.push(`${at}: key must be a numeric recipe id`);
    if (!isObj(rec)) { errors.push(`${at}: must be an object`); continue; }
    unknownKeys(rec, RECIPE_FIELDS, at, errors);
    if ('ingredients' in rec) {
      if (!Array.isArray(rec.ingredients)) errors.push(`${at}.ingredients: must be an array`);
      else {
        const seen = new Set();
        rec.ingredients.forEach((ing, i) => {
          const w = `${at}.ingredients[${i}]`;
          if (!isObj(ing)) { errors.push(`${w}: must be an object`); return; }
          unknownKeys(ing, ['line', 'canonical', 'quantity', 'unresolved'], w, errors);
          if ('unresolved' in ing && (typeof ing.unresolved !== 'string' || !ing.unresolved.trim() || ing.unresolved.length > 500)) errors.push(`${w}.unresolved: must be a non-empty reason (≤ 500 chars)`);
          if (!Number.isInteger(ing.line) || ing.line < 0) errors.push(`${w}.line: must be an integer ≥ 0`);
          else if (seen.has(ing.line)) errors.push(`${w}.line: line ${ing.line} enriched twice`);
          else seen.add(ing.line);
          if (!('canonical' in ing) && !('quantity' in ing) && !('unresolved' in ing)) errors.push(`${w}: needs "canonical" and/or "quantity", or an "unresolved" reason`);
          if ((!('canonical' in ing) || !('quantity' in ing)) && !('unresolved' in ing) && pilot) errors.push(`${w}: a pilot line without canonical or quantity must say why ("unresolved")`);
          if ('canonical' in ing && checkProvenance(ing.canonical, `${w}.canonical`, errors) && (typeof ing.canonical.value !== 'string' || !ing.canonical.value)) errors.push(`${w}.canonical.value: must be an ingredient id string`);
          if ('quantity' in ing && checkProvenance(ing.quantity, `${w}.quantity`, errors)) {
            const q = ing.quantity.value;
            if (!isObj(q)) errors.push(`${w}.quantity.value: must be { amount, unit }`);
            else {
              unknownKeys(q, ['amount', 'unit'], `${w}.quantity.value`, errors);
              if (!isNum(q.amount) || q.amount <= 0) errors.push(`${w}.quantity.value.amount: must be a number > 0`);
              if (!UNITS.includes(q.unit)) errors.push(`${w}.quantity.value.unit: "${q.unit}" is not one of ${UNITS.join('|')}`);
            }
          }
        });
      }
    }
    if ('nutritionPerServing' in rec && checkProvenance(rec.nutritionPerServing, `${at}.nutritionPerServing`, errors)) checkNumbers(rec.nutritionPerServing.value, NUTRITION_REQUIRED, NUTRITION_OPTIONAL, `${at}.nutritionPerServing.value`, errors);
    if ('allergens' in rec && checkProvenance(rec.allergens, `${at}.allergens`, errors)) checkEnumList(rec.allergens.value, ALLERGENS, `${at}.allergens.value`, errors);
    // SF-002 / SB-05: an allergen-free claim needs a verified review record.
    // Unverified (or absent) allergen data is never "allergen-free".
    if ('freeFrom' in rec) {
      const okP = checkProvenance(rec.freeFrom, `${at}.freeFrom`, errors);
      if (okP) checkEnumList(rec.freeFrom.value, ALLERGENS, `${at}.freeFrom.value`, errors);
      if (isObj(rec.freeFrom) && rec.freeFrom.verified !== true) errors.push(`${at}.freeFrom: an allergen-free claim requires a verified review record (verified: true + ref, source manual|database) — unverified ≠ allergen-free`);
      if (!isObj(rec.allergens) || rec.allergens.verified !== true) errors.push(`${at}.freeFrom: allergen-free claims require a verified "allergens" list for the same recipe`);
      if (isObj(rec.allergens) && Array.isArray(rec.allergens.value) && Array.isArray(rec.freeFrom?.value)) {
        const both = rec.freeFrom.value.filter(x => rec.allergens.value.includes(x));
        if (both.length) errors.push(`${at}.freeFrom: claims free from ${both.join(', ')} but "allergens" lists it`);
      }
    }
    if ('equipment' in rec && checkProvenance(rec.equipment, `${at}.equipment`, errors)) {
      checkEnumList(rec.equipment.value, EQUIPMENT, `${at}.equipment.value`, errors);
      // TC-002: "none" (no special equipment) is exclusive; an empty list says nothing — use ["none"]
      if (Array.isArray(rec.equipment.value) && rec.equipment.value.includes('none') && rec.equipment.value.length > 1) errors.push(`${at}.equipment.value: "none" cannot be combined with other equipment`);
      if (Array.isArray(rec.equipment.value) && rec.equipment.value.length === 0) errors.push(`${at}.equipment.value: empty — use ["none"] for "no special equipment"`);
    }
    if ('method' in rec && checkProvenance(rec.method, `${at}.method`, errors)) checkEnumList(rec.method.value, METHODS, `${at}.method.value`, errors);
    if ('diet' in rec && checkProvenance(rec.diet, `${at}.diet`, errors)) {
      const d = rec.diet.value;
      if (!isObj(d)) errors.push(`${at}.diet.value: must be an object`);
      else {
        unknownKeys(d, [...DIET_REQUIRED, ...DIET_OPTIONAL], `${at}.diet.value`, errors);
        for (const k of DIET_REQUIRED) if (!(k in d)) errors.push(`${at}.diet.value: missing "${k}"`);
        for (const [k, b] of Object.entries(d)) if (typeof b !== 'boolean') errors.push(`${at}.diet.value.${k}: must be true or false`);
        if (d.vegan === true && d.vegetarian === false) errors.push(`${at}.diet.value: vegan=true implies vegetarian=true`);
        // SF-002 / SB-05: glutenFree / lactoseFree are allergen-free claims in
        // disguise — same rule as freeFrom: a verified review record, backed by
        // a verified allergens list that does not contain the allergen.
        const FREE_KEYS = { glutenFree: 'gluten', lactoseFree: 'milk' };
        for (const [k, allergen] of Object.entries(FREE_KEYS)) {
          if (d[k] !== true) continue;
          if (rec.diet.verified !== true) errors.push(`${at}.diet.value.${k}: an allergen-free claim requires a verified review record (diet verified: true + ref) — unverified ≠ ${allergen}-free`);
          if (!isObj(rec.allergens) || rec.allergens.verified !== true) errors.push(`${at}.diet.value.${k}: requires a verified "allergens" list for the same recipe`);
          else if (Array.isArray(rec.allergens.value) && rec.allergens.value.includes(allergen)) errors.push(`${at}.diet.value.${k}: claims ${k} but "allergens" lists ${allergen}`);
        }
        // SF-006 (owner 2026-11-22, SB-05 extension): "vegan" is a claim that
        // needs verification — a verified diet record (verified: true + ref,
        // enforced by checkProvenance) AND a verified allergens list free of
        // every animal-derived allergen group.
        if (d.vegan === true) {
          if (rec.diet.verified !== true) errors.push(`${at}.diet.value.vegan: a vegan claim requires a verified review record (diet verified: true + ref) — unverified ≠ vegan`);
          if (!isObj(rec.allergens) || rec.allergens.verified !== true) errors.push(`${at}.diet.value.vegan: requires a verified "allergens" list for the same recipe`);
          else if (Array.isArray(rec.allergens.value)) {
            const animal = rec.allergens.value.filter(a => ANIMAL_ALLERGENS.includes(a));
            if (animal.length) errors.push(`${at}.diet.value.vegan: claims vegan but "allergens" lists ${animal.join(', ')}`);
          }
        }
      }
    }
  }
  return errors;
}
