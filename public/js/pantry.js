// PS-002 (owner approval 2026-12-01, SB-07): "Am deja acasă" — staples the
// user already has. Stored only in this browser; in the PDF shopping list the
// ticked items move to a separate "check if you still have" group (never
// silently dropped). Keys are the shopping-list engine's canonical names.
// Pure and DOM-free so it is testable in Node.

export const PANTRY_KEY = 'mp:pantry';

// canonical name → label in the 14 languages
export const STAPLES = Object.freeze({
  'salt':          { ro: 'Sare', en: 'Salt', es: 'Sal', fr: 'Sel', de: 'Salz', pt: 'Sal', ru: 'Соль', ar: 'ملح', zh: '盐', ja: '塩', hi: 'नमक', tr: 'Tuz', it: 'Sale', ko: '소금' },
  'black pepper':  { ro: 'Piper negru', en: 'Black pepper', es: 'Pimienta negra', fr: 'Poivre noir', de: 'Schwarzer Pfeffer', pt: 'Pimenta-preta', ru: 'Чёрный перец', ar: 'فلفل أسود', zh: '黑胡椒', ja: '黒こしょう', hi: 'काली मिर्च', tr: 'Karabiber', it: 'Pepe nero', ko: '후추' },
  'olive oil':     { ro: 'Ulei de măsline', en: 'Olive oil', es: 'Aceite de oliva', fr: 'Huile d’olive', de: 'Olivenöl', pt: 'Azeite', ru: 'Оливковое масло', ar: 'زيت زيتون', zh: '橄榄油', ja: 'オリーブオイル', hi: 'जैतून का तेल', tr: 'Zeytinyağı', it: 'Olio d’oliva', ko: '올리브유' },
  'neutral oil':   { ro: 'Ulei vegetal', en: 'Vegetable oil', es: 'Aceite vegetal', fr: 'Huile végétale', de: 'Pflanzenöl', pt: 'Óleo vegetal', ru: 'Растительное масло', ar: 'زيت نباتي', zh: '植物油', ja: 'サラダ油', hi: 'वनस्पति तेल', tr: 'Sıvı yağ', it: 'Olio di semi', ko: '식용유' },
  'flour':         { ro: 'Făină', en: 'Flour', es: 'Harina', fr: 'Farine', de: 'Mehl', pt: 'Farinha', ru: 'Мука', ar: 'دقيق', zh: '面粉', ja: '小麦粉', hi: 'आटा', tr: 'Un', it: 'Farina', ko: '밀가루' },
  'sugar':         { ro: 'Zahăr', en: 'Sugar', es: 'Azúcar', fr: 'Sucre', de: 'Zucker', pt: 'Açúcar', ru: 'Сахар', ar: 'سكر', zh: '糖', ja: '砂糖', hi: 'चीनी', tr: 'Şeker', it: 'Zucchero', ko: '설탕' },
  'butter':        { ro: 'Unt', en: 'Butter', es: 'Mantequilla', fr: 'Beurre', de: 'Butter', pt: 'Manteiga', ru: 'Сливочное масло', ar: 'زبدة', zh: '黄油', ja: 'バター', hi: 'मक्खन', tr: 'Tereyağı', it: 'Burro', ko: '버터' },
  'vinegar':       { ro: 'Oțet', en: 'Vinegar', es: 'Vinagre', fr: 'Vinaigre', de: 'Essig', pt: 'Vinagre', ru: 'Уксус', ar: 'خل', zh: '醋', ja: '酢', hi: 'सिरका', tr: 'Sirke', it: 'Aceto', ko: '식초' },
  'soy sauce':     { ro: 'Sos de soia', en: 'Soy sauce', es: 'Salsa de soja', fr: 'Sauce soja', de: 'Sojasauce', pt: 'Molho de soja', ru: 'Соевый соус', ar: 'صلصة الصويا', zh: '酱油', ja: '醤油', hi: 'सोया सॉस', tr: 'Soya sosu', it: 'Salsa di soia', ko: '간장' },
  'paprika':       { ro: 'Boia', en: 'Paprika', es: 'Pimentón', fr: 'Paprika', de: 'Paprikapulver', pt: 'Colorau', ru: 'Паприка', ar: 'بابريكا', zh: '红椒粉', ja: 'パプリカ', hi: 'पपरिका', tr: 'Toz kırmızı biber', it: 'Paprika', ko: '파프리카 가루' },
  'cumin':         { ro: 'Chimion', en: 'Cumin', es: 'Comino', fr: 'Cumin', de: 'Kreuzkümmel', pt: 'Cominho', ru: 'Зира', ar: 'كمون', zh: '孜然', ja: 'クミン', hi: 'जीरा', tr: 'Kimyon', it: 'Cumino', ko: '커민' },
  'dried oregano': { ro: 'Oregano uscat', en: 'Dried oregano', es: 'Orégano seco', fr: 'Origan séché', de: 'Getrockneter Oregano', pt: 'Orégão seco', ru: 'Сушёный орегано', ar: 'زعتر بري مجفف', zh: '干牛至', ja: '乾燥オレガノ', hi: 'सूखा अजवायन पत्ता', tr: 'Kuru kekik', it: 'Origano secco', ko: '말린 오레가노' },
  'cinnamon':      { ro: 'Scorțișoară', en: 'Cinnamon', es: 'Canela', fr: 'Cannelle', de: 'Zimt', pt: 'Canela', ru: 'Корица', ar: 'قرفة', zh: '肉桂', ja: 'シナモン', hi: 'दालचीनी', tr: 'Tarçın', it: 'Cannella', ko: '계피' },
  'bay leaves':    { ro: 'Foi de dafin', en: 'Bay leaves', es: 'Hojas de laurel', fr: 'Feuilles de laurier', de: 'Lorbeerblätter', pt: 'Folhas de louro', ru: 'Лавровый лист', ar: 'ورق الغار', zh: '月桂叶', ja: 'ローリエ', hi: 'तेज पत्ता', tr: 'Defne yaprağı', it: 'Foglie di alloro', ko: '월계수 잎' },
  'honey':         { ro: 'Miere', en: 'Honey', es: 'Miel', fr: 'Miel', de: 'Honig', pt: 'Mel', ru: 'Мёд', ar: 'عسل', zh: '蜂蜜', ja: 'はちみつ', hi: 'शहद', tr: 'Bal', it: 'Miele', ko: '꿀' },
  'rice':          { ro: 'Orez', en: 'Rice', es: 'Arroz', fr: 'Riz', de: 'Reis', pt: 'Arroz', ru: 'Рис', ar: 'أرز', zh: '大米', ja: '米', hi: 'चावल', tr: 'Pirinç', it: 'Riso', ko: '쌀' },
  'baking powder': { ro: 'Praf de copt', en: 'Baking powder', es: 'Levadura química', fr: 'Levure chimique', de: 'Backpulver', pt: 'Fermento em pó', ru: 'Разрыхлитель', ar: 'بيكنج باودر', zh: '泡打粉', ja: 'ベーキングパウダー', hi: 'बेकिंग पाउडर', tr: 'Kabartma tozu', it: 'Lievito per dolci', ko: '베이킹파우더' },
  'tomato paste':  { ro: 'Pastă de tomate', en: 'Tomato paste', es: 'Concentrado de tomate', fr: 'Concentré de tomate', de: 'Tomatenmark', pt: 'Concentrado de tomate', ru: 'Томатная паста', ar: 'معجون طماطم', zh: '番茄酱', ja: 'トマトペースト', hi: 'टमाटर पेस्ट', tr: 'Domates salçası', it: 'Concentrato di pomodoro', ko: '토마토 페이스트' },
  'mustard':       { ro: 'Muștar', en: 'Mustard', es: 'Mostaza', fr: 'Moutarde', de: 'Senf', pt: 'Mostarda', ru: 'Горчица', ar: 'خردل', zh: '芥末酱', ja: 'マスタード', hi: 'सरसों', tr: 'Hardal', it: 'Senape', ko: '머스터드' },
  'chilli flakes': { ro: 'Fulgi de chili', en: 'Chilli flakes', es: 'Copos de chile', fr: 'Piment en flocons', de: 'Chiliflocken', pt: 'Flocos de malagueta', ru: 'Хлопья чили', ar: 'رقائق الفلفل الحار', zh: '辣椒碎', ja: '一味唐辛子', hi: 'चिली फ्लेक्स', tr: 'Pul biber', it: 'Peperoncino in fiocchi', ko: '고춧가루' },
});

// Storage text → Set of known staple keys (unknown or malformed data ignored).
export function parsePantry(text) {
  let arr = null;
  try { arr = typeof text === 'string' ? JSON.parse(text) : null; } catch (_) { return new Set(); }
  if (!Array.isArray(arr)) return new Set();
  return new Set(arr.filter(k => typeof k === 'string' && Object.prototype.hasOwnProperty.call(STAPLES, k)));
}

export const serializePantry = set => JSON.stringify([...(set || [])].filter(k => Object.prototype.hasOwnProperty.call(STAPLES, k)).sort());

export function stapleLabel(key, lang) {
  const row = STAPLES[key];
  return row ? (row[lang] || row.en) : key;
}
