// SF-011 — locale lexicon: documented false-positive corrections (phrase masks).
// Rule (owner, 2026-11-29): no regression that lets a confirmed allergen pass;
// corrections are allowed when documented and tested.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { recipes } from '../../public/js/recipes.js';
import { preclassifyAllergens, EU14_ALLERGENS } from '../../public/js/diet-filter.js';
import { LEXICON, MASK, SF011_MASKS, SF011_TERMS, localeHit, localeHits } from '../../scripts/allergens/locale-lexicon.mjs';

const OLD = JSON.parse(fs.readFileSync(new URL('./fixtures/locale-lexicon-sf009.json', import.meta.url), 'utf8'));
const RECALL_0 = JSON.parse(fs.readFileSync(new URL('./fixtures/locale-recall-2026-11-29.json', import.meta.url), 'utf8')).recall;

test('no lexicon term removed, no SF-009 mask removed; new masks are exactly the documented SF011_MASKS', () => {
  for (const [id, byLc] of Object.entries(OLD.lexicon)) {
    for (const [lc, terms] of Object.entries(byLc)) for (const t of terms) assert.ok(LEXICON[id][lc].includes(t), `${id}.${lc}: term "${t}" removed`);
  }
  for (const [id, byLc] of Object.entries(OLD.mask)) {
    for (const [lc, phrases] of Object.entries(byLc)) for (const p of phrases) assert.ok(MASK[id][lc].includes(p), `${id}.${lc}: mask "${p}" removed`);
  }
  for (const [id, byLc] of Object.entries(MASK)) {
    for (const [lc, phrases] of Object.entries(byLc)) {
      const added = phrases.filter(p => !(OLD.mask[id]?.[lc] || []).includes(p));
      assert.deepEqual(added.sort(), [...(SF011_MASKS[id]?.[lc] || [])].sort(), `${id}.${lc}: undocumented mask`);
    }
  }
  // review-3: terms may only be added, and only the documented SF011_TERMS
  for (const [id, byLc] of Object.entries(LEXICON)) {
    for (const [lc, terms] of Object.entries(byLc)) {
      const added = terms.filter(t => !(OLD.lexicon[id]?.[lc] || []).includes(t));
      assert.deepEqual(added.sort(), [...(SF011_TERMS[id]?.[lc] || [])].sort(), `${id}.${lc}: undocumented term`);
    }
  }
});

// review-3: every SF-011 mask phrase is exercised — on its own it must yield
// no hit for its allergen in its locale, so deleting any mask phrase whose
// words are allergen terms makes this test fail (the inventory test alone
// would not notice, because it compares MASK with SF011_MASKS).
test('every SF-011 mask phrase, on its own, produces no hit for its allergen (a deleted mask fails here)', () => {
  // "*" stands for the rest of a word: fill it with a plausible ending
  const sample = p => p.replace(/^~/, '').replace(/\*/g, /[а-яё]/i.test(p) ? 'ой' : 'a');
  let checked = 0;
  for (const [id, byLc] of Object.entries(SF011_MASKS)) {
    for (const [lc, phrases] of Object.entries(byLc)) {
      for (const p of phrases) {
        const line = `100 g ${sample(p)}`;
        assert.equal(localeHit(id, lc, line), null, `${id}/${lc}: "${line}" still hits (${localeHit(id, lc, line)})`);
        checked++;
      }
    }
  }
  assert.ok(checked > 200, `only ${checked} phrases checked`);
});

// review-3: one probe pair per flour group the reviewer found untested
test('flour groups: chickpea / gram, cornmeal / polenta, cassava / farofa, tapioca are masked; a real wheat word still hits', () => {
  const pairs = [
    ['fr', '100 g de farine de pois chiche', '100 g de farine de pois chiche et 50 g de farine de blé'],
    ['es', '100 g de harina de garbanzo', '100 g de harina de garbanzo y 50 g de harina de trigo'],
    ['hi', '100 ग्राम चने का आटा', '100 ग्राम चने का आटा और 50 ग्राम मैदा'],
    ['ar', '100 غ دقيق حمص', '100 غ دقيق حمص و 50 غ دقيق القمح'],
    ['fr', '250 g de semoule de maïs', '250 g de semoule de maïs et 100 g de farine'],
    ['de', '250 g Maisgrieß', '250 g Maisgrieß und 100 g Weizenmehl'],
    ['es', '250g de harina blanca de maíz', '250g de harina blanca de maíz y 100 g de pan rallado'],
    ['pt', 'farinha de mandioca torrada', 'farinha de mandioca torrada e 100 g de farinha de trigo'],
    ['fr', '500 g de farine de manioc', '500 g de farine de manioc et 100 g de farine de blé'],
    ['ar', 'فاروفا (دقيق الكسافا المحمّص)', 'فاروفا (دقيق الكسافا المحمّص) و 2 رغيف خبز'],
    ['ru', 'фарофа (обжаренная мука маниоки)', 'фарофа (обжаренная мука маниоки) и 100 г пшеничной муки'],
    ['tr', 'farofa (kavrulmuş manyok unu)', 'farofa (kavrulmuş manyok unu) ve 100 g buğday unu'],
    ['es', '2 cdas de harina de tapioca', '2 cdas de harina de tapioca y 100 g de harina de trigo'],
    ['fr', '2 c. à soupe de farine de tapioca', '2 c. à soupe de farine de tapioca et 100 g de farine de blé'],
    ['pt', '2 colheres de farinha de tapioca', '2 colheres de farinha de tapioca e 100 g de farinha de trigo'],
    ['it', '2 cucchiai di farina di tapioca', '2 cucchiai di farina di tapioca e 100 g di farina 00'],
    ['de', '2 EL Tapiokamehl', '2 EL Tapiokamehl und 100 g Weizenmehl'],
  ];
  for (const [lc, masked, withReal] of pairs) {
    assert.equal(localeHit('gluten', lc, masked), null, `${lc} masked: ${masked} → ${localeHit('gluten', lc, masked)}`);
    assert.ok(localeHit('gluten', lc, withReal), `${lc} real word hidden: ${withReal}`);
  }
});

// [allergen, locale, masked line (no hit), same line with a real allergen word (hit)]
const GROUPS = [
  ['gluten', 'ro', '200g făină de orez', '200g făină de orez și 100 g făină de grâu'],
  ['gluten', 'ro', '1 kg cartofi făinoși', '1 kg cartofi făinoși și 2 linguri făină'],
  ['gluten', 'es', '250 g de harina de arroz', '250 g de harina de arroz y 100 g de harina de trigo'],
  ['gluten', 'es', '500g de masa harina (harina de maíz nixtamalizado)', '500g de masa harina y 200 g de pan rallado'],
  ['gluten', 'fr', '250 g de farine de riz', '250 g de farine de riz et 100 g de farine de blé'],
  ['gluten', 'fr', '50 g de sucre semoule', '50 g de sucre semoule et 100 g de semoule fine'],
  ['gluten', 'de', '250 g Reismehl', '250 g Reismehl und 100 g Weizenmehl'],
  ['gluten', 'de', '150 g Buchweizenmehl', '150 g Buchweizenmehl und 50 g Weizenmehl'],
  ['gluten', 'pt', '250 g de farinha de arroz', '250 g de farinha de arroz e 100 g de farinha de trigo'],
  ['gluten', 'it', '250 g di farina di riso', '250 g di farina di riso e 100 g di farina 00'],
  ['gluten', 'ru', '200г муки из клейкого риса', '200г муки из клейкого риса и 100 г пшеничной муки'],
  ['gluten', 'tr', '150 g karabuğday unu', '150 g karabuğday unu ve 100 g buğday unu'],
  ['gluten', 'ar', '250 غ من دقيق الأرز', '250 غ من دقيق الأرز و 100 غ دقيق القمح'],
  ['gluten', 'ar', '1 ملعقة صغيرة صودا الخبز', '1 ملعقة صغيرة صودا الخبز و 4 شرائح خبز'],
  ['gluten', 'hi', '250 ग्राम चावल का आटा', '250 ग्राम चावल का आटा और 100 ग्राम मैदा'],
  ['gluten', 'zh', '500克玉米面粉', '500克玉米面粉和100克小麦面粉'],
  ['gluten', 'ja', '米麺300g', '米麺300gと小麦粉50g'],
  ['gluten', 'ko', '쌀가루 200g', '쌀가루 200g과 밀가루 100g'],
  ['sulphites', 'de', '300g Schweinehackfleisch', '300g Schweinehackfleisch und 200 ml Weißwein'],
  ['milk', 'de', 'Granatapfelkerne, zum Garnieren', 'Granatapfelkerne und 50 g Parmesan'],
  ['milk', 'ja', '紅腐乳1かけ', '紅腐乳1かけとバター10g'],
  ['milk', 'zh', '红腐乳1块', '红腐乳1块和牛奶100毫升'],
  ['eggs', 'es', '2 cucharadas de salsa de soja clara', '2 cucharadas de salsa de soja clara y 2 claras de huevo'],
  ['molluscs', 'fr', '40g de beurre pour le moule', '40g de beurre pour le moule et 500 g de moules'],
  ['molluscs', 'pt', '200g de chocolate negro', '200g de chocolate negro e 300 g de chocos'],
  ['molluscs', 'it', '2 frutti della passione, polpa', '2 frutti della passione, polpa e 300 g di polpo'],
  ['fish', 'zh', '新鲜鱿鱼500克', '新鲜鱿鱼500克和三文鱼200克'],
  ['nuts', 'ro', 'un sfert de nucușoară rasă', 'un sfert de nucușoară rasă și 50 g nuci'],
  // review-1 repair groups
  ['nuts', 'es', '4 nueces kemiri (candlenut)', '4 nueces kemiri y 50 g de nueces'],
  ['nuts', 'ja', 'ケミリナッツ4個', 'ケミリナッツ4個とアーモンド20g'],
  ['nuts', 'fr', '50 g de beurre fondu jusqu\'à coloration noisette (beurre noisette)', '50 g de beurre noisette et 30 g de noisettes'],
  ['nuts', 'zh', '无盐黄油50克，融化至呈榛子色', '无盐黄油50克，融化至呈榛子色，加入榛子'],
  ['eggs', 'fr', 'œufs de saumon, pour la garniture', 'œufs de saumon et 2 œufs durs'],
  ['eggs', 'ja', 'サーモンの卵（飾り用）', 'サーモンの卵と卵2個'],
  ['milk', 'fr', '1/2 c. à café de crème de tartre', '1/2 c. à café de crème de tartre et 100 ml de crème'],
  ['milk', 'ko', '크림 오브 타르타르 1/2작은술', '크림 오브 타르타르 1/2작은술과 우유 100ml'],
  ['milk', 'it', '200 g di fagioli di burro secchi', '200 g di fagioli di burro secchi e 30 g di burro'],
  ['milk', 'zh', '奶油南瓜300克', '奶油南瓜300克和黄油20克'],
  ['milk', 'ro', '200 ml smântână de cocos', '200 ml smântână de cocos și 50 ml smântână'],
  ['milk', 'ar', '400 مل حليب جوز هند سميك', '400 مل حليب جوز هند و 100 مل حليب'],
  ['sulphites', 'ru', '1/2 ч. л. винного камня', '1/2 ч. л. винного камня и 100 мл вина'],
  ['fish', 'ja', 'キャッサバ600g', 'キャッサバ600gとサバ2尾'],
  ['gluten', 'fr', '2 c. à soupe de pâte gingembre-ail', '2 c. à soupe de pâte gingembre-ail et 100 g de farine'],
  ['gluten', 'es', '2 cdas de pasta tom yum', '2 cdas de pasta tom yum y 200 g de espaguetis'],
  ['gluten', 'ar', '200غ دقيق أرز', '200غ دقيق أرز و 100غ دقيق القمح'],
  ['gluten', 'ar', '4 فصوص ثوم، مهروسة إلى عجينة', '4 فصوص ثوم، مهروسة إلى عجينة و 2 رغيف خبز'],
  ['gluten', 'ro', '100g tăiței de sticlă', '100g tăiței de sticlă și 100 g paste'],
  ['gluten', 'hi', '100 ग्राम ग्लास नूडल्स', '100 ग्राम ग्लास नूडल्स और 50 ग्राम मैदा'],
  ['gluten', 'it', '100g di spaghetti di soia', '100g di spaghetti di soia e 200 g di spaghetti'],
  // review-2 repair groups (exhaustive scan)
  ['gluten', 'pt', '150 g de farinha de trigo-sarraceno', '150 g de farinha de trigo-sarraceno e 50 g de farinha de trigo'],
  ['gluten', 'ar', '150 غ دقيق حنطة سوداء', '150 غ دقيق حنطة سوداء و 50 غ دقيق القمح'],
  ['gluten', 'ar', '400 غ دقيق ماسا هارينا', '400 غ دقيق ماسا هارينا و 4 أرغفة خبز'],
  ['gluten', 'ro', '12 tortilla de porumb', '12 tortilla de porumb și 4 lipii de grâu'],
  ['gluten', 'hi', '12 मक्के की टॉर्टिला', '12 मक्के की टॉर्टिला और 100 ग्राम मैदा'],
  ['nuts', 'ja', 'ケミリナッツ（キャンドルナッツ）4個', 'ケミリナッツ（キャンドルナッツ）4個とクルミ20g'],
  ['milk', 'ja', 'バターナッツスカッシュ500g', 'バターナッツスカッシュ500gとバター20g'],
  ['milk', 'it', '500g di riso a grana lunga', '500g di riso a grana lunga e 50 g di Grana Padano'],
  ['fish', 'es', 'cortada por la mitad y dorada en sartén seca', 'dorada en sartén seca y 200 g de atún'],
  ['mustard', 'de', 'Kichererbsen — Hülsenfrüchte', 'Hülsenfrüchte und 1 EL Senf'],
  ['soybeans', 'ru', 'карри-пасты для кхао сой', 'карри-пасты для кхао сой и 2 ст. л. соевого соуса'],
];

test('owner rule 3: generic phrasings that can mean real pasta / pastry / dough are NOT masked', () => {
  for (const [lc, line] of [
    ['fr', '4 croûtes vol-au-vent en pâte feuilletée'], ['it', 'avvolto in pasta sfoglia'], ['it', 'avvolto in pasta frolla'], ['it', 'avvolgere in una pasta brisée'],
    ['es', 'cocinar la pasta 10 minutos'], ['it', 'fino a formare una pasta frolla'], ['es', 'hasta formar una pasta quebrada'],
    ['fr', 'étaler en pâte fine feuilletée'], ['ar', 'اعجن الدقيق والماء إلى عجينة طرية'], ['fr', 'mélanger pour former une pâte à crêpes'],
  ]) assert.ok(localeHit('gluten', lc, line), `${lc}: real pastry / dough hidden: ${line}`);
});

test('each documented false-hit group is masked, and a real allergen word on the same line still hits', () => {
  for (const [id, lc, masked, withReal] of GROUPS) {
    assert.equal(localeHit(id, lc, masked), null, `${id}/${lc} masked: ${masked} → ${localeHit(id, lc, masked)}`);
    assert.ok(localeHit(id, lc, withReal), `${id}/${lc} real word hidden by the mask: ${withReal}`);
  }
});

test('ambiguous cases deliberately left as conflicts (documented, not masked)', () => {
  assert.ok(localeHit('mustard', 'hi', '150 ग्राम राई का आटा'), 'hi "राई" = mustard seed, used by the translation for rye');
  assert.ok(localeHit('soybeans', 'ko', '콩나물 100g'), 'ko 콩나물 = soybean sprouts (EN "bean sprouts" is ambiguous)');
  assert.ok(localeHit('nuts', 'ro', '3 linguri alune prăjite'), 'ro "alune" = hazelnuts / peanuts (colloquial)');
});

test('recall: floors hold and no pair drops more than 2 points versus the 2026-11-29 baseline', () => {
  const hit = {};
  for (const r of recipes) {
    const en = r.ingredients.en;
    for (let i = 0; i < en.length; i++) {
      const s = preclassifyAllergens({ ingredients: { en: [en[i]] } }).allergens;
      for (const lc of ['ro', 'es', 'fr', 'de', 'pt', 'it', 'ru', 'tr', 'ar', 'hi', 'zh', 'ja', 'ko']) {
        const line = r.ingredients[lc]?.[i];
        if (line == null) continue;
        const h = localeHits(lc, line);
        for (const id of EU14_ALLERGENS) {
          if (s[id].state !== 'CONFIRMED') continue;
          const k = `${id}|${lc}`;
          hit[k] = hit[k] || [0, 0];
          hit[k][1]++;
          if (h[id]) hit[k][0]++;
        }
      }
    }
  }
  const drops = [];
  for (const [k, [a, b]] of Object.entries(hit)) {
    const now = (100 * a) / b;
    if (RECALL_0[k] != null && now < RECALL_0[k] - 2) drops.push(`${k} ${RECALL_0[k]} → ${now.toFixed(1)}`);
  }
  assert.deepEqual(drops, []);
});
