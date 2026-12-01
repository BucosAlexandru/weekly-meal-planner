// SF-002 — allergen vocabulary, 14-locale labels and verification states for
// the enrichment contract (owner decision SB-05, 2026-11-22).
//
// Vocabulary: the 14 groups of EU Regulation 1169/2011 Annex II (ids in
// schema.mjs ALLERGENS). Labels: official Annex II wording in the EU languages
// (ro, en, es, fr, de, pt, it), common culinary wording elsewhere.
//
// Verification states of a recipe's allergen record:
//   none        — no allergen data at all (says NOTHING: not "allergen-free");
//   unverified  — machine-derived / not human-reviewed (`verified: false`);
//                 may only be shown as "may contain — not verified";
//   verified    — human-reviewed (`verified: true` + `ref`, source manual|database).
// An allergen-FREE claim (`freeFrom`) exists only with a verified review record;
// the validator (schema.mjs) refuses it otherwise. Unverified ≠ allergen-free.
import { ALLERGENS } from './schema.mjs';

export const LOCALES = Object.freeze(['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko']);

const L = (ro, en, es, fr, de, pt, ru, ar, zh, ja, hi, tr, it, ko) => Object.freeze({ ro, en, es, fr, de, pt, ru, ar, zh, ja, hi, tr, it, ko });

export const ALLERGEN_LABELS = Object.freeze({
  gluten:      L('Cereale care conțin gluten', 'Cereals containing gluten', 'Cereales que contienen gluten', 'Céréales contenant du gluten', 'Glutenhaltiges Getreide', 'Cereais que contêm glúten', 'Злаки, содержащие глютен', 'الحبوب المحتوية على الغلوتين', '含麸质的谷物', 'グルテンを含む穀物', 'ग्लूटेन युक्त अनाज', 'Gluten içeren tahıllar', 'Cereali contenenti glutine', '글루텐 함유 곡물'),
  crustaceans: L('Crustacee', 'Crustaceans', 'Crustáceos', 'Crustacés', 'Krebstiere', 'Crustáceos', 'Ракообразные', 'القشريات', '甲壳类动物', '甲殻類', 'क्रस्टेशियन (झींगा, केकड़ा आदि)', 'Kabuklular', 'Crostacei', '갑각류'),
  eggs:        L('Ouă', 'Eggs', 'Huevos', 'Œufs', 'Eier', 'Ovos', 'Яйца', 'البيض', '蛋类', '卵', 'अंडे', 'Yumurta', 'Uova', '알류'),
  fish:        L('Pește', 'Fish', 'Pescado', 'Poissons', 'Fisch', 'Peixes', 'Рыба', 'الأسماك', '鱼类', '魚', 'मछली', 'Balık', 'Pesce', '생선'),
  peanuts:     L('Arahide', 'Peanuts', 'Cacahuetes', 'Arachides', 'Erdnüsse', 'Amendoins', 'Арахис', 'الفول السوداني', '花生', '落花生', 'मूंगफली', 'Yer fıstığı', 'Arachidi', '땅콩'),
  soybeans:    L('Soia', 'Soybeans', 'Soja', 'Soja', 'Soja', 'Soja', 'Соя', 'فول الصويا', '大豆', '大豆', 'सोयाबीन', 'Soya', 'Soia', '대두'),
  milk:        L('Lapte', 'Milk', 'Leche', 'Lait', 'Milch', 'Leite', 'Молоко', 'الحليب', '乳及乳制品', '乳', 'दूध', 'Süt', 'Latte', '우유'),
  nuts:        L('Fructe cu coajă lemnoasă', 'Tree nuts', 'Frutos de cáscara', 'Fruits à coque', 'Schalenfrüchte', 'Frutos de casca rija', 'Древесные орехи', 'المكسرات الشجرية', '树坚果', '木の実類', 'मेवे (ट्री नट्स)', 'Sert kabuklu yemişler', 'Frutta a guscio', '나무 견과류'),
  celery:      L('Țelină', 'Celery', 'Apio', 'Céleri', 'Sellerie', 'Aipo', 'Сельдерей', 'الكرفس', '芹菜', 'セロリ', 'सेलेरी', 'Kereviz', 'Sedano', '셀러리'),
  mustard:     L('Muștar', 'Mustard', 'Mostaza', 'Moutarde', 'Senf', 'Mostarda', 'Горчица', 'الخردل', '芥菜籽（芥末）', 'からし（マスタード）', 'सरसों', 'Hardal', 'Senape', '겨자'),
  sesame:      L('Semințe de susan', 'Sesame seeds', 'Granos de sésamo', 'Graines de sésame', 'Sesamsamen', 'Sementes de sésamo', 'Кунжут', 'السمسم', '芝麻', 'ごま', 'तिल', 'Susam', 'Semi di sesamo', '참깨'),
  sulphites:   L('Dioxid de sulf și sulfiți', 'Sulphur dioxide and sulphites', 'Dióxido de azufre y sulfitos', 'Anhydride sulfureux et sulfites', 'Schwefeldioxid und Sulfite', 'Dióxido de enxofre e sulfitos', 'Диоксид серы и сульфиты', 'ثاني أكسيد الكبريت والكبريتيتات', '二氧化硫和亚硫酸盐', '二酸化硫黄・亜硫酸塩', 'सल्फर डाइऑक्साइड और सल्फाइट', 'Kükürt dioksit ve sülfitler', 'Anidride solforosa e solfiti', '이산화황 및 아황산염'),
  lupin:       L('Lupin', 'Lupin', 'Altramuces', 'Lupin', 'Lupinen', 'Tremoço', 'Люпин', 'الترمس', '羽扇豆', 'ルピナス', 'ल्यूपिन', 'Acı bakla', 'Lupini', '루핀'),
  molluscs:    L('Moluște', 'Molluscs', 'Moluscos', 'Mollusques', 'Weichtiere', 'Moluscos', 'Моллюски', 'الرخويات', '软体动物', '軟体動物', 'मोलस्क (सीप, घोंघा आदि)', 'Yumuşakçalar', 'Molluschi', '연체동물'),
});

export const VERIFICATION_STATES = Object.freeze(['none', 'unverified', 'verified']);

// The verification state of one recipe's allergen record (see header).
export function allergenVerificationState(rec) {
  const a = rec?.allergens;
  if (!a || typeof a !== 'object') return 'none';
  return a.verified === true ? 'verified' : 'unverified';
}

// Labels for a list of allergen ids in one locale (unknown ids are returned as-is).
export function allergenLabels(ids, lc) {
  return (ids || []).map(id => ALLERGEN_LABELS[id]?.[lc] ?? id);
}

// Self-check used by the tests: every contract id has a label in all 14 locales.
export function missingLabels() {
  const out = [];
  for (const id of ALLERGENS) for (const lc of LOCALES) if (!ALLERGEN_LABELS[id]?.[lc]?.trim()) out.push(`${id}.${lc}`);
  for (const id of Object.keys(ALLERGEN_LABELS)) if (!ALLERGENS.includes(id)) out.push(`${id} (not in schema ALLERGENS)`);
  return out;
}
