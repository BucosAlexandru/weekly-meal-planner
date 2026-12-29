// scripts/dev/pro-catalog-synthetic.mjs — FICTITIOUS catalogue records for tests
// (V3-CAT1). Not foods: round invented numbers, names that start with "TEST".
// The database refuses them in production (environment <> 'test'), shows them only
// to accounts at reserved addresses (example.*, .test), lets only such accounts
// approve them, and publishes them only between two such accounts.
//   node scripts/dev/pro-catalog-synthetic.mjs > seed.sql     (for Supabase TEST)
//   node scripts/dev/pro-catalog-synthetic.mjs --pantry   the wider fictitious pantry (V3-CAT2)
import { pathToFileURL } from 'node:url';
import { CAT_STRINGS } from '../../public/js/pro-catalog-strings.js';

const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const FOOD = ['aliment fictiv', 'fictitious food', 'alimento ficticio', 'aliment fictif', 'fiktives Lebensmittel', 'alimento fictício', 'вымышленный продукт', 'طعام وهمي', '虚构食物', '架空の食品', 'काल्पनिक खाद्य', 'kurgusal besin', 'alimento fittizio', '가상 식품'];
const DISH = ['rețetă fictivă', 'fictitious recipe', 'receta ficticia', 'recette fictive', 'fiktives Rezept', 'receita fictícia', 'вымышленный рецепт', 'وصفة وهمية', '虚构食谱', '架空のレシピ', 'काल्पनिक रेसिपी', 'kurgusal tarif', 'ricetta fittizia', '가상 레시피'];
const STEP = ['Pas fictiv, numai pentru test.', 'Fictitious step, for testing only.', 'Paso ficticio, solo para pruebas.', 'Étape fictive, pour test uniquement.', 'Fiktiver Schritt, nur zum Testen.', 'Passo fictício, só para teste.', 'Вымышленный шаг, только для теста.', 'خطوة وهمية للاختبار فقط.', '虚构步骤，仅供测试。', '架空の手順、テスト専用。', 'काल्पनिक चरण, केवल परीक्षण के लिए।', 'Kurgusal adım, yalnızca test için.', 'Passaggio fittizio, solo per prova.', '가상 단계, 테스트 전용.'];
const all = (list, tail = '') => Object.fromEntries(LANGS.map((l, i) => [l, `${list === STEP ? '' : 'TEST · '}${list[i]}${tail}`]));

const DEC = { energy_kcal: 0, energy_kj: 0, sodium_mg: 0 };
const known = (k, v) => ({ v, lo: v, hi: v, why: null, unit: k.slice(k.lastIndexOf('_') + 1), pub: v.toFixed(DEC[k] ?? 1), lt: null, conf: 'high', type: 'fictitious', code: null, method: null, derived: false });
const unknown = (k, why, hi = null) => ({ v: null, lo: hi === null ? null : 0, hi, why, unit: k.slice(k.lastIndexOf('_') + 1), pub: hi === null ? null : `< ${hi}`, lt: hi, conf: 'unknown', type: 'fictitious', code: null, method: null, derived: false });
const facts = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? known(k, v) : unknown(k, v.why, v.hi)]));
const source = { id: 'TEST', record: 'TEST-0', version: 'TEST', url: null, accessed: '2026-12-28', region: 'TEST', line: 'TEST · fictitious record, not a source' };
const base = (id, version, names) => ({ id, version, synthetic: true, data_state: 'DATA_VALIDATED', category: null, names, name_status: 'ai_checked', langs: LANGS,
  search: Object.values(names).join(' ').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), sources: [source], notes: { ro: ['Fișă fictivă, numai pentru teste. Nu descrie un aliment real.'] } });
const allergens = (contains = [], to_confirm = []) => ({ contains, to_confirm, may_contain: [], traces_unknown: true });

/** `alphaV2`: also a second version of the first food (what a correction looks like). */
export function syntheticItems({ alphaV2 = false } = {}) {
  const alpha = (v, protein) => ({ ...base('test-food-alpha', v, all(FOOD, ' Alfa')), kind: 'food', category: 'vegetables', per: { amount: 100, unit: 'g' }, form: 'raw', diets: ['vegan', 'vegetarian'], allergens: allergens(),
    facts: facts({ energy_kcal: 100, energy_kj: 420, protein_g: protein, carbs_available_g: 10, sugars_g: 5, fat_g: 2, saturated_fat_g: 1, fiber_g: 3, salt_g: 0.5, sodium_mg: 200 }) });
  return [
    alpha(1, 10),
    ...(alphaV2 ? [alpha(2, 12)] : []),
    { ...base('test-food-beta', 1, all(FOOD, ' Beta')), kind: 'food', category: 'dairy', per: { amount: 100, unit: 'g' }, form: 'raw', diets: ['vegetarian'], allergens: allergens(['milk']),
      facts: facts({ energy_kcal: 200, energy_kj: 840, protein_g: { why: 'not_published' }, carbs_available_g: 20, sugars_g: { why: 'below_limit', hi: 0.5 }, fat_g: 8, saturated_fat_g: 5, fiber_g: { why: 'traces' }, salt_g: 1, sodium_mg: 400 }) },
    { ...base('test-food-delta', 1, all(FOOD, ' Delta')), kind: 'food', category: 'fruits', per: { amount: 100, unit: 'g' }, form: 'raw', diets: ['vegan', 'vegetarian'], allergens: allergens([], ['nuts']),
      facts: facts({ energy_kcal: 50, energy_kj: 210, protein_g: 1, carbs_available_g: 11, sugars_g: 9, fat_g: 0, saturated_fat_g: 0, fiber_g: 2, salt_g: 0, sodium_mg: 0 }) },
    { ...base('test-food-omega', 1, all(FOOD, ' Omega')), kind: 'food', data_state: 'IMPORTED', category: 'legumes', per: { amount: 100, unit: 'g' }, form: 'raw', diets: [], allergens: allergens([], ['soybeans']),
      facts: facts({ energy_kcal: 300, energy_kj: 1260, protein_g: 20, carbs_available_g: 40, sugars_g: 2, fat_g: 3, saturated_fat_g: 1, fiber_g: 10, salt_g: 0, sodium_mg: 10 }) },
    { ...base('test-recipe-gamma', 1, all(DISH, ' Gamma')), kind: 'recipe', per: { amount: 1, unit: 'serving' }, form: 'cooked', servings: 2, meal_slots: ['lunch', 'dinner'], time: { prep: 10, cook: 20 }, diets: ['vegan', 'vegetarian'], allergens: allergens(['celery']),
      ingredients: [{ ref: 'test-food-alpha', grams: 400, names: all(FOOD, ' Alfa'), prep: null }], steps: [all(STEP)], assumptions: [], cooked: true,
      facts: facts({ energy_kcal: 200, energy_kj: 840, protein_g: 20, carbs_available_g: 20, sugars_g: 10, fat_g: 4, saturated_fat_g: 2, fiber_g: 6, salt_g: 1, sodium_mg: 400 }) },
  ];
}
/**
 * A fictitious pantry for trying the meal builder: one record or two per category,
 * with states, household measures, allergens and gaps. Round invented numbers, never
 * those of a real food; the names say so ("TEST · Legume A").
 */
export function syntheticPantry() {
  const F = ['energy_kcal', 'energy_kj', 'protein_g', 'carbs_available_g', 'sugars_g', 'fat_g', 'saturated_fat_g', 'fiber_g', 'salt_g', 'sodium_mg'];
  const no = { why: 'not_published' };
  const food = (id, category, letter, form, [p, c, su, f, sf, fi, salt], { contains = [], to_confirm = [], diets = ['vegan', 'vegetarian'], measures = [], product = false, gaps = {} } = {}) => {
    const kcal = Math.round((4 * p + 4 * c + 9 * f + 2 * fi) / 5) * 5, v = [kcal, Math.round(kcal * 4.2), p, c, su, f, sf, fi, salt, Math.round(salt * 400)];
    return { ...base(`test-food-p-${id}`, 1, Object.fromEntries(LANGS.map(l => [l, `TEST · ${CAT_STRINGS[l][`c_${category}`]} ${letter}`]))), kind: 'food', category, per: { amount: 100, unit: 'g' }, form, diets, allergens: allergens(contains, to_confirm),
      measures, ...(product ? { group: 'product', brand: 'TEST Brand' } : {}), facts: facts({ ...Object.fromEntries(F.map((k, i) => [k, v[i]])), ...gaps }) };
  };
  const m = (key, grams) => [{ key, grams }], veg = { diets: ['vegetarian'] }, none = { diets: [] };
  return [
    food('veg-raw', 'vegetables', 'A', 'raw', [1, 4, 3, 0, 0, 2, 0], { measures: m('piece', 120) }),
    food('veg-frozen', 'vegetables', 'B', 'frozen', [3, 6, 2, 0, 0, 4, 0.1]),
    food('fruit', 'fruits', 'A', 'raw', [1, 12, 10, 0, 0, 2, 0], { measures: m('piece', 150) }),
    food('legume-cooked', 'legumes', 'A', 'cooked', [8, 15, 1, 1, 0, 7, 0.1]),
    food('legume-canned', 'legumes', 'B', 'canned_drained', [7, 14, 1, 1, 0, 6, 0.5], { to_confirm: ['soybeans'] }),
    food('grain-raw', 'cereals_grains', 'A', 'raw', [10, 70, 1, 2, 0.5, 5, 0], { contains: ['gluten'] }),
    food('grain-cooked', 'cereals_grains', 'B', 'cooked', [3, 25, 0, 1, 0, 2, 0], { measures: m('cup', 160) }),
    food('nuts', 'nuts_seeds', 'A', 'raw', [20, 10, 4, 50, 5, 10, 0], { contains: ['nuts'], measures: m('tbsp', 10) }),
    food('oil', 'fats_oils', 'A', 'as_sold', [0, 0, 0, 100, 15, 0, 0], { measures: m('tbsp', 13) }),
    food('dairy', 'dairy', 'A', 'as_sold', [15, 3, 3, 15, 10, 0, 1.5], { ...veg, contains: ['milk'] }),
    food('egg', 'eggs', 'A', 'raw', [12, 1, 0, 10, 3, 0, 0.4], { ...veg, contains: ['eggs'], measures: m('piece', 55) }),
    food('fish', 'fish_seafood', 'A', 'raw', [20, 0, 0, 5, 1, 0, 0.2], { ...none, contains: ['fish'], gaps: { fiber_g: no, sugars_g: no } }),
    food('poultry', 'poultry', 'A', 'raw', [23, 0, 0, 2, 0.5, 0, 0.2], none),
    food('meat', 'red_meat', 'A', 'cooked', [26, 0, 0, 10, 4, 0, 0.2], none),
    food('tofu', 'plant_protein', 'A', 'as_sold', [14, 2, 0, 8, 1, 1, 0], { contains: ['soybeans'] }),
    food('herb', 'herbs_spices', 'A', 'dried', [10, 40, 2, 5, 1, 30, 0.2], { measures: m('tsp', 2), gaps: { salt_g: no, sodium_mg: no } }),
    food('salt', 'water_salt', 'A', 'as_sold', [0, 0, 0, 0, 0, 0, 98], { measures: m('tsp', 5) }),
    food('bread', 'bread_bakery', 'A', 'as_sold', [9, 45, 3, 2, 0.5, 6, 1.2], { product: true, contains: ['gluten'], to_confirm: ['sesame'], measures: m('slice', 30) }),
    food('drink', 'plant_dairy_alternative', 'A', 'as_sold', [3, 5, 3, 2, 0.3, 1, 0.1], { product: true, contains: ['soybeans'] }),
    food('ready', 'canned_ready', 'A', 'canned_with_liquid', [5, 12, 3, 4, 1, 3, 1], { product: true, to_confirm: ['celery', 'mustard'], gaps: { saturated_fat_g: no } }),
  ];
}
/** Left without a review on purpose: they show that a client cannot get them. */
export const PANTRY_UNAPPROVED = ['test-food-p-legume-canned', 'test-food-p-ready'];
const sorted = v => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v);
/** The canonical text a record's hash is made from. */
export const canonical = item => JSON.stringify(sorted(item));
export const importSql = items => `select public.pc_cat_import($cat$${JSON.stringify(items.map(canonical))}$cat$::jsonb);\n`;
export const syntheticSql = o => importSql(syntheticItems(o));
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(process.argv.includes('--pantry') ? importSql(syntheticPantry()) : syntheticSql({ alphaV2: process.argv.includes('--v2') }));
