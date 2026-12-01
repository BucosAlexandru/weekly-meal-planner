// TC-002 — equipment vocabulary with 14-locale labels for the enrichment
// contract (owner decision SB-08, equipment part, 2026-11-22): the vocabulary
// is the EQUIPMENT list of the FD-003 contract (schema.mjs), validated there as
// `equipment: P<EQUIPMENT[]>`. This file adds the user-facing labels. Leftovers
// and non-RO costs are deferred (TC-003).
import { EQUIPMENT } from './schema.mjs';

export const LOCALES = Object.freeze(['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko']);

const L = (ro, en, es, fr, de, pt, ru, ar, zh, ja, hi, tr, it, ko) => Object.freeze({ ro, en, es, fr, de, pt, ru, ar, zh, ja, hi, tr, it, ko });

export const EQUIPMENT_LABELS = Object.freeze({
  'oven':            L('Cuptor', 'Oven', 'Horno', 'Four', 'Backofen', 'Forno', 'Духовка', 'فرن', '烤箱', 'オーブン', 'ओवन', 'Fırın', 'Forno', '오븐'),
  'stovetop':        L('Plită', 'Stovetop', 'Placa de cocina', 'Plaque de cuisson', 'Herd', 'Fogão', 'Плита', 'موقد', '灶台', 'コンロ', 'चूल्हा', 'Ocak', 'Piano cottura', '가스레인지'),
  'grill':           L('Grătar', 'Grill', 'Parrilla', 'Gril', 'Grill', 'Grelhador', 'Гриль', 'شواية', '烤架', 'グリル', 'ग्रिल', 'Izgara', 'Griglia', '그릴'),
  'microwave':       L('Cuptor cu microunde', 'Microwave', 'Microondas', 'Micro-ondes', 'Mikrowelle', 'Micro-ondas', 'Микроволновая печь', 'ميكروويف', '微波炉', '電子レンジ', 'माइक्रोवेव', 'Mikrodalga fırın', 'Microonde', '전자레인지'),
  'slow-cooker':     L('Slow cooker', 'Slow cooker', 'Olla de cocción lenta', 'Mijoteuse', 'Schongarer', 'Panela de cozimento lento', 'Медленноварка', 'قدر الطهي البطيء', '慢炖锅', 'スロークッカー', 'स्लो कुकर', 'Yavaş pişirici', 'Slow cooker', '슬로우 쿠커'),
  'pressure-cooker': L('Oală sub presiune', 'Pressure cooker', 'Olla a presión', 'Autocuiseur', 'Schnellkochtopf', 'Panela de pressão', 'Скороварка', 'قدر الضغط', '高压锅', '圧力鍋', 'प्रेशर कुकर', 'Düdüklü tencere', 'Pentola a pressione', '압력솥'),
  'air-fryer':       L('Air fryer', 'Air fryer', 'Freidora de aire', 'Friteuse à air', 'Heißluftfritteuse', 'Fritadeira sem óleo', 'Аэрофритюрница', 'قلاية هوائية', '空气炸锅', 'エアフライヤー', 'एयर फ्रायर', 'Hava fritözü', 'Friggitrice ad aria', '에어프라이어'),
  'blender':         L('Blender', 'Blender', 'Batidora de vaso', 'Blender', 'Standmixer', 'Liquidificador', 'Блендер', 'خلاط', '搅拌机', 'ミキサー', 'ब्लेंडर', 'Blender', 'Frullatore', '블렌더'),
  'food-processor':  L('Robot de bucătărie', 'Food processor', 'Procesador de alimentos', 'Robot culinaire', 'Küchenmaschine', 'Processador de alimentos', 'Кухонный комбайн', 'محضرة طعام', '食物料理机', 'フードプロセッサー', 'फ़ूड प्रोसेसर', 'Mutfak robotu', 'Robot da cucina', '푸드 프로세서'),
  'wok':             L('Wok', 'Wok', 'Wok', 'Wok', 'Wok', 'Wok', 'Вок', 'ووك', '炒锅', '中華鍋', 'वोक', 'Wok', 'Wok', '웍'),
  'none':            L('Fără echipament special', 'No special equipment', 'Sin equipo especial', 'Sans équipement spécial', 'Keine besondere Ausstattung', 'Sem equipamento especial', 'Без специального оборудования', 'بدون معدات خاصة', '无需特殊设备', '特別な調理器具なし', 'कोई विशेष उपकरण नहीं', 'Özel ekipman gerekmez', 'Nessuna attrezzatura speciale', '특별한 도구 필요 없음'),
});

export function equipmentLabels(ids, lc) {
  return (ids || []).map(id => EQUIPMENT_LABELS[id]?.[lc] ?? id);
}

// Self-check used by the tests: every contract id has a label in all 14 locales.
export function missingEquipmentLabels() {
  const out = [];
  for (const id of EQUIPMENT) for (const lc of LOCALES) if (!EQUIPMENT_LABELS[id]?.[lc]?.trim()) out.push(`${id}.${lc}`);
  for (const id of Object.keys(EQUIPMENT_LABELS)) if (!EQUIPMENT.includes(id)) out.push(`${id} (not in schema EQUIPMENT)`);
  return out;
}
