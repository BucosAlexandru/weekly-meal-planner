// scripts/dev/pro-catalog-synthetic.mjs — FICTITIOUS catalogue records for tests
// (V3-CAT1). Not foods: round invented numbers, names that start with "TEST".
// The database refuses them in production (environment <> 'test'), shows them only
// to accounts at reserved addresses (example.*, .test), lets only such accounts
// approve them, and publishes them only between two such accounts.
//   node scripts/dev/pro-catalog-synthetic.mjs > seed.sql     (for Supabase TEST)
import { pathToFileURL } from 'node:url';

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
const sorted = v => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v);
/** The canonical text a record's hash is made from. */
export const canonical = item => JSON.stringify(sorted(item));
export const syntheticSql = o => `select public.pc_cat_import($cat$${JSON.stringify(syntheticItems(o).map(canonical))}$cat$::jsonb);\n`;
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(syntheticSql({ alphaV2: process.argv.includes('--v2') }));
