// SF-003 review round 2: the diet vocabulary claimed "every locale" while the
// vegan list had no ru/tr entries and the stock list covered 6 locales. This
// test replaces the claim with measurements: per-locale recall against the EN
// line on the same index, plus probes for every confirmed gap and every false
// positive found while extending the vocabulary.
import test from 'node:test';
import assert from 'node:assert/strict';
import { recipes } from '../../public/js/recipes.js';
import { FLESH, ANIMAL_PRODUCT, AMBIGUOUS, classifyLine } from '../../scripts/audit/diet-vocabulary.mjs';
import { LOCALES_14, KINDS, RECALL_FLOOR, measureCoverage } from '../../scripts/audit/diet-vocabulary-coverage.mjs';

test('every one of the 14 locales has flesh, animal-product and unspecified-stock vocabulary', () => {
  for (const lc of LOCALES_14) {
    assert.ok(FLESH[lc]?.length, `${lc}: no flesh vocabulary`);
    assert.ok(ANIMAL_PRODUCT[lc]?.length, `${lc}: no animal-product vocabulary`);
    assert.ok(AMBIGUOUS[lc]?.length, `${lc}: no unspecified-stock vocabulary`);
  }
});

test('measured recall against the EN line on the same index meets the floor in every locale', () => {
  const cov = measureCoverage(recipes);
  const below = [];
  for (const lc of LOCALES_14) for (const k of KINDS) {
    const c = cov[lc][k];
    assert.ok(c.reference > 0, `${lc}/${k}: no reference lines`);
    if (c.recall < RECALL_FLOOR[k]) {
      below.push(`${lc}/${k} ${(100 * c.recall).toFixed(1)}% < ${100 * RECALL_FLOOR[k]}% — e.g. ${c.misses.slice(0, 3).map(m => `${m.id} [${m.term}] ${m.line}`).join(' | ')}`);
    }
  }
  assert.deepEqual(below, []);
});

// [locale, line, expected] — expected: 'flesh' | 'animal' | 'stock' | null (nothing)
const PROBES = [
  // review round 2, defect 2: ru / tr animal products and stock
  ['ru', '200 г сливочного масла', 'animal'], ['ru', '2 яйца', 'animal'], ['ru', '3 яичных желтка', 'animal'], ['ru', '240 мл цельного молока', 'animal'],
  ['ru', '150 мл жирных сливок', 'animal'], ['ru', '200 г сыра фета', 'animal'], ['ru', '300 мл сметаны', 'animal'], ['ru', '2 ст. л. мёда', 'animal'],
  ['ru', '4 ст. л. майонеза', 'animal'], ['ru', '4 ст. л. гхи', 'animal'], ['ru', '1 л бульона', 'stock'],
  ['tr', '2 yumurta', 'animal'], ['tr', '50 g tereyağı', 'animal'], ['tr', 'beyaz peynir', 'animal'], ['tr', '240 ml tam yağlı süt', 'animal'],
  ['tr', '300 ml krema', 'animal'], ['tr', '200 ml yoğurt', 'animal'], ['tr', '2 yemek kaşığı bal', 'animal'], ['tr', 'sade yağ (ghee)', 'animal'],
  ['tr', '1 tablet bulyon', 'stock'],
  // review round 2, low: flesh gaps
  ['de', '2 Bratwürste', 'flesh'], ['de', '100 g Salami', 'flesh'], ['fr', 'saucisson sec', 'flesh'], ['fr', 'fond de volaille', 'flesh'],
  ['es', 'panceta ahumada', 'flesh'], ['es', 'mariscos variados', 'flesh'], ['it', 'mortadella a dadini', 'flesh'], ['ro', 'pastramă de oaie', 'flesh'],
  ['ro', 'costiță afumată', 'flesh'], ['tr', '100 g kuyruk yağı', 'flesh'],
  // measured gaps closed in this repair (one per locale at least)
  ['ru', '800 г говяжьей грудинки', 'flesh'], ['ru', '700 г свиной лопатки', 'flesh'], ['ar', '700 غرام كتف خنزير', 'flesh'], ['ar', '1 لتر مرق سمك', 'flesh'],
  ['zh', '700克猪肩肉', 'flesh'], ['zh', '牛腩500克', 'flesh'], ['ja', '豚肩肉700g', 'flesh'], ['ja', 'リブアイステーキ400g', 'flesh'],
  ['ko', '삼겹살 400g', 'flesh'], ['ko', '피쉬 소스 2큰술', 'flesh'], ['hi', '100 ग्राम लार्ड', 'flesh'], ['pt', '800 g de bucho de boi', 'flesh'],
  ['de', '600 g Weißfischfilets', 'flesh'], ['es', '1 kg de costillas de vaca', 'flesh'],
  // unspecified stock now listed in every locale
  ['ro', '1 l bulion', 'stock'], ['ar', '1 لتر مرق', 'stock'], ['zh', '600毫升高汤', 'stock'], ['ja', 'コンソメキューブ2個', 'stock'], ['ko', '육수 1L', 'stock'],
  ['hi', '1 लीटर शोरबा', 'stock'], ['de', '1 L Brühe', 'stock'], ['it', '1 dado da brodo', 'stock'],
  // false positives found while extending — must stay clean
  ['de', 'die spezifische Gewürzmischung', null], ['de', '8 dünne Palatschinken', null], ['de', 'Rezeptspezifisches Detail', null], ['de', '1 L Gemüsebrühe', null],
  ['ru', '80 г маслин без косточек', null], ['ru', 'обваляйте в сыром кунжуте', null], ['ru', 'кабачковая икра', null], ['ru', '150 г панировочных сухарей', null],
  ['ru', '400 мл кокосового молока', null], ['ru', '1 л овощного бульона', null],
  ['tr', 'hindistan cevizi sütü', null], ['tr', 'bal kabağı', null], ['tr', 'kremamsı çorba', null], ['tr', 'tereyağı kuşbaşı kesilmiş', 'animal'],
  ['tr', 'jasmin pirinci, kavurmak için', null], ['tr', 'istiridye mantarı', null],
  ['hi', '4 लहसुन की कलियाँ, कीमा की हुई', null], ['hi', '1.5 l सब्ज़ी शोरबा', null], ['hi', 'अंडाकार चावल केक', null],
  ['pt', '1,5 colher de chá de ras el hanout', null], ['pt', 'A tira é dobrada sobre o recheio', null], ['pt', 'cerveja clara', null],
  ['es', 'salsa de soja clara', null], ['es', 'patatas de carne firme', null], ['es', 'frijoles con 60 ml de su caldo', null],
  ['it', 'riso a grana lunga', null], ['fr', 'comme une coquille d’escargot', null], ['fr', 'la crème de tartre', null],
  ['ja', 'サンマルツァーノトマト缶', null], ['ja', 'キャッサバ1kg', null], ['ja', 'ブリオッシュバンズ', null], ['ja', '細いビーフン100g', null],
  ['ja', 'ベルギー産パールシュガー', null], ['ja', 'マギーのキューブ', null], ['ja', 'メイラード反応', null], ['ja', '水またはベジブロス', null],
  ['zh', '用绞肉机绞过', null], ['zh', '茄肉压成泥', null], ['zh', '高筋面粉（蛋白质含量12-13%）', null], ['zh', '伯贝雷香料', null],
  ['zh', '150克天贝', null], ['zh', '贝夏梅酱', null], ['zh', '鳄鱼胡椒', null], ['zh', '海鲜饭米', null], ['zh', '肉桂粉', null],
  ['ko', '맛의 뼈대입니다', null], ['ko', '달팽이 껍질처럼', null], ['ko', '버터넛 호박', null],
  ['ar', 'فطر محار', null], ['ar', 'زبدة فول سوداني', null], ['ar', 'حليب جوز هند', null],
  ['en', 'blood orange segments', null],
  // dairy qualifiers are dairy, not meat
  ['ja', '水牛のモッツァレラ', 'animal'], ['ja', '羊乳リコッタ', 'animal'], ['ar', 'جبن غنم مبشور', 'animal'], ['es', 'queso fresco de vaca', 'animal'],
  ['hi', 'सादा दही (गाय या बकरी का दूध)', 'animal'], ['it', 'ricotta di pecora', 'animal'],
  // SF-005 (review round 3 residuals)
  // ja だし: fish/bonito dashi = flesh; vegetable/kombu/shiitake dashi = clean; bare だし = unspecified stock;
  // words that only contain the syllables stay clean.
  ['ja', 'かつおだし500ml', 'flesh'], ['ja', '鰹だし 400ml', 'flesh'], ['ja', '煮干しだし500ml', 'flesh'], ['ja', 'だしの素 小さじ1', 'flesh'],
  ['ja', 'だしパック1袋', 'flesh'], ['ja', 'だし汁600ml', 'flesh'],
  ['ja', '野菜だし1.5L', null], ['ja', '昆布だし500ml', null], ['ja', 'しいたけだし300ml', null], ['ja', '干し椎茸だし200ml', null],
  ['ja', 'だし500ml', 'stock'], ['ja', '温かいだし 1リットル', 'stock'],
  ['ja', 'ただし、辛さはお好みで調整', null], ['ja', '鍋から取り出して休ませる', null], ['ja', '引き出しから型を出す', null], ['ja', '出だしは強火で', null],
  ['ja', 'とりだし 500ml', 'stock'], // hiragana 鶏だし (chicken stock) must not be trapped as "take out" (review round 1)
  // tr "et bulyon" = meat bouillon (flesh); bare "bulyon" stays unspecified
  ['tr', '1 L et bulyonu', 'flesh'], ['tr', '2 adet et bulyon tableti', 'flesh'], ['tr', '1 tablet bulyon', 'stock'],
  // ro "supă de oase" = bone broth (flesh)
  ['ro', '1,5 L supă de oase de pui', 'flesh'], ['ro', '100ml supa de oase rece', 'flesh'],
  // en "dripping": the fat / pan juices are flesh; the verb is not (corpus: 558 "the whey is dripping freely")
  ['en', '2 tbsp beef dripping', 'flesh'], ['en', '50 g dripping or lard', 'flesh'], ['en', 'keeping the pan drippings in place', 'flesh'],
  ['en', 'until the cloth stops dripping', null], ['en', 'the cheesecloth is dripping freely', null],
];

test('per-locale probes: confirmed gaps are detected, found false positives stay clean', () => {
  const wrong = [];
  for (const [lc, line, expected] of PROBES) {
    const c = classifyLine(line, lc);
    const got = c.flesh ? 'flesh' : c.animalProduct ? 'animal' : c.ambiguous ? 'stock' : null;
    if (got !== expected) wrong.push(`${lc} "${line}": expected ${expected}, got ${got} ${JSON.stringify(c)}`);
  }
  assert.deepEqual(wrong, []);
});
