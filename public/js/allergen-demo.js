// public/js/allergen-demo.js
// PREVIEW-ONLY allergen demo (owner, chat, 2026-12-10: "Alergenii pe Preview",
// then "Demo pe date automate").
//
// The real allergen restriction (diet-filter.js, SF-004) stays strict and
// unchanged: no recipe has a human-verified allergen record yet, so it would
// exclude every recipe. This demo lets the owner SEE allergen chips on the
// Vercel branch preview. A recipe is kept only when the automatic
// pre-classification finds NO signal (neither CONFIRMED nor POSSIBLE) for
// the chosen allergen. That is an inference, never verified data: it is
// never written into a verified record, and a banner says so on screen.
//
// It is active ONLY on the Vercel branch-preview host (`*-git-preview-*.vercel.app`)
// or on localhost with `?allergenDemo=1`. On meal-planner.ro, GitHub Pages or any
// other host, isAllergenDemoHost() is false, so the planner behaves exactly as before.

import { EU14_ALLERGENS, ALLERGEN_STATES, ingredientLinesEn, preclassifyAllergen } from './diet-filter.js';

export function isAllergenDemoHost(loc) {
  const host = String((loc && loc.hostname) || '').toLowerCase();
  // Vercel shortens long branch aliases: the alias of preview/factory-v3-2026-12-01 is exactly this one.
  if (host === 'weekly-meal-planner-git-pre-74fcec-alexandrus-projects-4ba17acc.vercel.app') return true;
  if (/-git-preview-[a-z0-9-]+\.vercel\.app$/.test(host)) return true;
  if (host === 'localhost' || host === '127.0.0.1') {
    try { return new URLSearchParams((loc && loc.search) || '').get('allergenDemo') === '1'; } catch (_) { return false; }
  }
  return false;
}

// Reasons `recipe` is excluded under the demo rule; [] = kept.
export function demoAllergenViolations(recipe, ids) {
  const list = (ids || []).filter(id => EU14_ALLERGENS.includes(id));
  if (!list.length) return [];
  const lines = ingredientLinesEn(recipe);
  if (!lines.length) return ['demo:no-ingredients'];
  const out = [];
  for (const id of list) {
    const p = preclassifyAllergen(id, lines);
    if (p.state !== ALLERGEN_STATES.UNKNOWN) out.push(`demo:${id}:${p.state}`);
  }
  return out;
}

export const DEMO_ALLERGEN_EMOJI = Object.freeze({
  gluten: '🌾', crustaceans: '🦐', eggs: '🥚', fish: '🐟', peanuts: '🥜', soybeans: '🫘', milk: '🥛',
  nuts: '🌰', celery: '🥬', mustard: '🟡', sesame: '⚪', sulphites: '🍷', lupin: '🌼', molluscs: '🦪',
});

const L = (ro, en, es, fr, de, pt, ru, ar, zh, ja, hi, tr, it, ko) => Object.freeze({ ro, en, es, fr, de, pt, ru, ar, zh, ja, hi, tr, it, ko });

// Same labels as scripts/enrichment/allergens.mjs (Regulation (EU) 1169/2011 Annex II).
export const DEMO_ALLERGEN_LABELS = Object.freeze({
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

// heading: label above the chips; banner: always visible while the demo row is shown.
export const DEMO_TEXT = Object.freeze({
  ro: { heading: 'Fără alergeni (DEMO)', banner: 'DEMO doar pe Preview: rețetele sunt excluse pe baza detecției automate din ingrediente, neverificată de un om. Nu folosi acest filtru pentru o alergie reală.' },
  en: { heading: 'Allergen-free (DEMO)', banner: 'Preview-only DEMO: recipes are excluded using automatic detection from the ingredients, not verified by a person. Do not rely on this filter for a real allergy.' },
  es: { heading: 'Sin alérgenos (DEMO)', banner: 'DEMO solo en Preview: las recetas se excluyen mediante una detección automática a partir de los ingredientes, no verificada por una persona. No confíes en este filtro para una alergia real.' },
  fr: { heading: 'Sans allergènes (DÉMO)', banner: 'DÉMO uniquement sur Preview : les recettes sont exclues grâce à une détection automatique à partir des ingrédients, non vérifiée par une personne. Ne vous fiez pas à ce filtre pour une vraie allergie.' },
  de: { heading: 'Ohne Allergene (DEMO)', banner: 'DEMO nur auf Preview: Rezepte werden per automatischer Erkennung aus den Zutaten ausgeschlossen, nicht von einem Menschen geprüft. Verlassen Sie sich bei einer echten Allergie nicht auf diesen Filter.' },
  pt: { heading: 'Sem alergénios (DEMO)', banner: 'DEMO apenas no Preview: as receitas são excluídas com base numa deteção automática a partir dos ingredientes, não verificada por uma pessoa. Não confies neste filtro para uma alergia real.' },
  ru: { heading: 'Без аллергенов (ДЕМО)', banner: 'ДЕМО только в Preview: рецепты исключаются по автоматическому распознаванию ингредиентов, которое не проверено человеком. Не полагайтесь на этот фильтр при настоящей аллергии.' },
  ar: { heading: 'بدون مسببات الحساسية (تجريبي)', banner: 'نسخة تجريبية في Preview فقط: تُستبعد الوصفات بناءً على كشف آلي من المكونات لم يتحقق منه إنسان. لا تعتمد على هذا الفلتر في حالة حساسية حقيقية.' },
  zh: { heading: '不含过敏原（演示）', banner: '仅限 Preview 的演示：食谱根据配料的自动识别进行排除，未经人工核实。如有真实过敏，请勿依赖此筛选。' },
  ja: { heading: 'アレルゲンなし（デモ）', banner: 'Preview 限定のデモ：材料からの自動判定でレシピを除外しており、人による確認は行っていません。実際のアレルギーにはこのフィルターに頼らないでください。' },
  hi: { heading: 'एलर्जेन-मुक्त (डेमो)', banner: 'केवल Preview पर डेमो: रेसिपी सामग्री की स्वचालित पहचान के आधार पर हटाई जाती हैं, जिसकी किसी व्यक्ति ने जाँच नहीं की है। असली एलर्जी के लिए इस फ़िल्टर पर भरोसा न करें।' },
  tr: { heading: 'Alerjensiz (DEMO)', banner: 'Yalnızca Preview için DEMO: tarifler, malzemelerin bir kişi tarafından doğrulanmamış otomatik tespitine göre çıkarılır. Gerçek bir alerji için bu filtreye güvenmeyin.' },
  it: { heading: 'Senza allergeni (DEMO)', banner: 'DEMO solo su Preview: le ricette vengono escluse in base a un rilevamento automatico dagli ingredienti, non verificato da una persona. Non affidarti a questo filtro per un\'allergia reale.' },
  ko: { heading: '알레르기 유발 물질 제외 (데모)', banner: 'Preview 전용 데모: 재료를 자동으로 판별해 레시피를 제외하며, 사람이 확인하지 않았습니다. 실제 알레르기에는 이 필터에 의존하지 마세요.' },
});
