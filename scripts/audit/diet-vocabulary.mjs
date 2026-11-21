// SF-001 — diet vocabulary and matcher used by diet-tags-audit.mjs.
//
// Matching is per locale on the SAME ingredient line index (all 14 locale
// arrays are index-aligned): a line is "animal flesh" if ANY locale with a
// vocabulary matches it. Text is folded (lowercase, diacritics removed) on
// both sides, so "Gruyère" = "gruyere" and "jamón" = "jamon".
//
// Term syntax: a word or phrase = whole-word match (EN also accepts a plural
// -s/-es); "*" = any letters at that point, used where inflection or
// compounding makes whole words impractical: "stem*" (ru, tr inflection),
// "*wurst*" (German compounds), "кокосов* молок*" (inflected phrases).
//
// All 14 locales have a flesh, an animal-product and an unspecified-stock
// vocabulary. Coverage is not claimed, it is measured: tests/audit/
// diet-vocabulary-coverage.test.mjs checks, on every index-aligned ingredient
// line of the corpus, that each locale finds what the EN line finds (recall
// floor per locale and category) and pins per-locale probes and traps.
// zh / ja / ko are matched as substrings (no spaces between words, or attached
// particles); ar uses word boundaries with its article/prefix variants listed
// (substring matching found لحم inside الحمص "the chickpeas"); hi / ja / ko /
// ro / zh keep their combining marks. Combining marks count as word letters.

export const fold = s => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
// Romanian keeps its diacritics — stripping them creates homographs in this
// corpus ("pește" fish → "peste" over, as in "peste noapte"; "vită" beef →
// "viță" vine leaves). Only the legacy cedilla forms are unified (ş→ș, ţ→ț).
// hi / ja / ko keep their marks too: stripping Devanagari vowel signs, Japanese
// dakuten or decomposing Hangul would merge unrelated words.
const KEEP_MARKS = new Set(['ro', 'hi', 'ja', 'ko', 'zh']);
export const SUBSTRING_LOCALES = new Set(['zh', 'ja', 'ko']);
export function foldFor(lc, s) {
  if (!KEEP_MARKS.has(lc)) return fold(s);
  return String(s ?? '').normalize('NFC').toLowerCase().replace(/ş/g, 'ș').replace(/ţ/g, 'ț');
}

// FLESH — makes a dish non-vegetarian (meat, poultry, game, fish, seafood, snails,
// and direct derivatives such as gelatin, lard, fish sauce, meat stock).
// Removed or narrowed on purpose (homographs seen in this corpus): fr "moule(s)"
// (baking moulds), fr "bar", pt "vaca" (queijo de vaca), pt "peru" (the
// country), es "manteca" (butter in the River Plate), de "rind*" (Rinde),
// ru "икр*" (кабачковая икра), ru "сельд*" (сельдерей = celery), tr "salam*"
// (salamura = brine), tr "etli" (etli domates = fleshy tomatoes), es/pt
// "dorada/dourada" (= golden, browned), tr "et/eti" (also "do!" as in
// "servis et", and the flesh of a fruit). Trapped: "daun salam", "мясник",
// "Schmalzgebäck", "Käsetuch", "papel manteiga", "haricots beurre" …
export const FLESH = {
  en: ['meat', 'beef', 'steak', 'veal', 'pork', 'lamb', 'mutton', 'goat', 'venison', 'rabbit', 'hare', 'chicken', 'turkey', 'duck', 'goose',
    'quail', 'pheasant', 'partridge', 'pigeon', 'squab', 'boar', 'bison', 'kangaroo', 'guinea pig', 'cuy', 'frog', 'snail', 'escargot',
    'bacon', 'ham', 'jamon', 'jambon', 'sausage', 'salami', 'pepperoni', 'prosciutto', 'chorizo', 'pancetta', 'guanciale', 'lardon', 'mortadella',
    'bresaola', 'speck', 'soppressata', 'nduja', 'kielbasa', 'bratwurst', 'frankfurter', 'hot dog', 'merguez', 'black pudding', 'blood sausage',
    'haggis', 'foie gras', 'meatball', 'minced meat', 'liver', 'tripe', 'offal', 'oxtail', 'brisket', 'spare rib', 'short rib', 'shank', 'hock',
    'trotter', 'cow foot', 'cow feet', 'cow heel', 'pig feet', "pig's feet", 'pigs feet', 'sweetbread', 'gizzard', 'chitterling', 'suet', 'lard', 'lardo', 'tallow', 'schmaltz', 'gelatin', 'gelatine', 'aspic',
    'isinglass', 'bone marrow', 'marrow bone', 'bone broth', 'crackling', 'chicharron',
    'fish', 'salmon', 'tuna', 'cod', 'haddock', 'hake', 'pollock', 'whiting', 'anchovy', 'anchovies', 'sardine', 'sprat', 'mackerel', 'herring',
    'trout', 'carp', 'pike', 'zander', 'perch', 'sea bass', 'bream', 'sea bream', 'snapper', 'grouper', 'barramundi', 'tilapia', 'catfish',
    'monkfish', 'swordfish', 'halibut', 'turbot', 'plaice', 'flounder', 'mahi mahi', 'eel', 'unagi', 'whitebait', 'smelt', 'bonito',
    'katsuobushi', 'dashi', 'shrimp', 'prawn', 'crab', 'lobster', 'langoustine', 'crayfish', 'crawfish', 'squid', 'calamari', 'cuttlefish',
    'octopus', 'mussel', 'clam', 'oyster', 'scallop', 'cockle', 'sea urchin', 'abalone', 'conch', 'roe', 'caviar', 'fish sauce',
    'oyster sauce', 'shrimp paste', 'belacan', 'worcestershire'],
  ro: ['carne', 'vită', 'vițel', 'porc', 'miel', 'oaie', 'capră', 'pui', 'curcan', 'rață', 'gâscă', 'iepure', 'slănină', 'bacon', 'șuncă',
    'cârnați', 'cârnat', 'salam', 'ficat', 'untură', 'gelatină', 'pește', 'somon', 'ton', 'cod', 'hering', 'sardine', 'macrou', 'păstrăv',
    'crap', 'anșoa', 'creveți', 'crab', 'homar', 'calamar', 'calamari', 'caracatiță', 'midii', 'scoici', 'stridii', 'icre', 'melci', 'jamón'],
  es: ['carne', 'ternera', 'res', 'cerdo', 'cordero', 'cabra', 'pollo', 'pavo', 'pato', 'conejo', 'cuy', 'tocino', 'beicon', 'jamón', 'chorizo',
    'salchicha', 'salchichas', 'morcilla', 'hígado', 'gelatina', 'pescado', 'salmón', 'atún', 'bacalao', 'anchoa', 'anchoas', 'sardina',
    'sardinas', 'caballa', 'trucha', 'lubina', 'merluza', 'gamba', 'gambas', 'camarón', 'camarones', 'langostino', 'langostinos',
    'cangrejo', 'langosta', 'calamar', 'calamares', 'pulpo', 'mejillón', 'mejillones', 'almeja', 'almejas', 'ostra', 'ostras', 'caracoles'],
  fr: ['viande', 'bœuf', 'boeuf', 'veau', 'porc', 'agneau', 'mouton', 'poulet', 'dinde', 'canard', 'lapin', 'lard', 'lardons', 'bacon',
    'jambon', 'saucisse', 'saucisses', 'boudin noir', 'chorizo', 'foie', 'saindoux', 'gélatine', 'poisson', 'saumon', 'thon', 'cabillaud', 'morue',
    'anchois', 'sardine', 'sardines', 'sprats', 'maquereau', 'truite', 'dorade', 'crevette', 'crevettes', 'crabe', 'homard', 'calmar',
    'calmars', 'poulpe', 'moules marinières', 'palourde', 'palourdes', 'huître', 'huîtres', 'escargots', 'cochon d’inde', "cochon d'inde"],
  de: ['fleisch*', 'rind', 'rindfleisch', 'rinder*', 'kalb*', 'schwein*', 'lamm*', 'hähnchen*', 'huhn', 'hühnchen*', 'hühner*', 'pute', 'puten*',
    'ente', 'enten*', 'kaninchen*', 'speck*', 'schinken*', 'wurst*', 'würstchen*', 'leber*', 'schmalz*', 'gelatine*', 'hackfleisch*', 'fisch*',
    'lachs*', 'thunfisch*', 'kabeljau*', 'sardelle*', 'sardine*', 'sprotte*', 'makrele*', 'forelle*', 'hering*', 'garnele*', 'krabbe*',
    'hummer*', 'tintenfisch*', 'oktopus*', 'muschel*', 'auster*', 'schnecken', 'meerschweinchen*'],
  it: ['carne', 'manzo', 'vitello', 'maiale', 'agnello', 'capra', 'pollo', 'tacchino', 'anatra', 'coniglio', 'pancetta', 'guanciale',
    'prosciutto', 'salsiccia', 'salsicce', 'salame', 'fegato', 'strutto', 'lardo', 'gelatina', 'pesce', 'salmone', 'tonno', 'merluzzo',
    'baccalà', 'acciuga', 'acciughe', 'alici', 'sardine', 'sgombro', 'trota', 'orata', 'branzino', 'spigola', 'gamberi', 'gamberetti',
    'granchio', 'aragosta', 'calamari', 'polpo', 'cozze', 'vongole', 'ostriche', 'lumache', 'porcellino d’india', "porcellino d'india"],
  pt: ['carne', 'bife', 'vitela', 'porco', 'cordeiro', 'cabra', 'frango', 'galinha', 'pato', 'coelho', 'bacon', 'toucinho', 'presunto',
    'fiambre', 'linguiça', 'chouriço', 'salsicha', 'salsichas', 'fígado', 'banha', 'gelatina', 'peixe', 'salmão', 'atum', 'bacalhau', 'anchova',
    'anchovas', 'sardinha', 'sardinhas', 'cavala', 'truta', 'robalo', 'camarão', 'camarões', 'caranguejo', 'lagosta', 'lula',
    'lulas', 'polvo', 'mexilhão', 'mexilhões', 'amêijoa', 'amêijoas', 'ostra', 'ostras', 'caracóis', 'porquinho-da-índia'],
  ru: ['мясо', 'мяса', 'мясом', 'мясн*', 'говядин*', 'телятин*', 'свинин*', 'баранин*', 'ягнятин*', 'курин*', 'куриц*', 'цыплен*', 'индейк*',
    'утк*', 'утин*', 'гусь', 'гуся', 'гусин*', 'кролик*', 'ветчин*', 'бекон*', 'колбас*', 'сосис*', 'сардельк*', 'салями', 'фарш', 'фарша', 'фаршем', 'печень',
    'печени', 'печенк*', 'сало', 'сала', 'шпик*', 'желатин*', 'рыб*', 'лосос*', 'семг*', 'форел*', 'тунец', 'тунц*', 'треска', 'трески',
    'треску', 'сельдь', 'сельди', 'сельдью', 'селедк*', 'скумбри*', 'анчоус*', 'килька', 'кильки', 'шпрот*', 'карп*', 'щук*', 'судак*', 'окунь', 'окуня', 'палтус*',
    'угорь', 'угря', 'кревет*', 'краб*', 'омар*', 'лобстер*', 'кальмар*', 'осьминог*', 'каракатиц*', 'мидии', 'мидий', 'устриц*', 'улитк*'],
  tr: ['et suyu*', 'kıyma*', 'dana*', 'sığır*', 'kuzu*', 'koyun eti', 'keçi eti', 'tavu*', 'hindi eti', 'ördek*', 'kaz', 'tavşan*',
    'domuz*', 'jambon*', 'pastırma*', 'sucuk*', 'sosis*', 'salam', 'salamı', 'ciğer*', 'işkembe*', 'jelatin*', 'balık*', 'balığ*', 'somon*', 'ton balığ*',
    'hamsi*', 'sardalya*', 'uskumru*', 'levrek*', 'çipura*', 'alabalık*', 'sazan*', 'palamut*', 'karides*', 'yengeç*', 'ıstakoz*', 'kalamar*',
    'ahtapot*', 'midye*', 'istiridye*', 'havyar*', 'salyangoz*'],
  // substring locales: entries are plain substrings
  zh: ['牛肉', '猪肉', '羊肉', '鸡肉', '鸡胸', '鸡腿', '鸡翅', '鸡汤', '鸡精', '鸡', '鸭', '鹅', '火腿', '培根', '香肠', '腊肠', '肉末', '肉馅',
    '肉丸', '肉松', '鱼', '虾', '蟹', '鱿', '章鱼', '墨鱼', '贝', '蚝', '蛤', '鳗', '鳕', '三文鱼', '金枪鱼', '凤尾鱼', '鲣', '明胶', '吉利丁', '猪油', '骨汤'],
  ja: ['牛肉', '豚肉', '鶏肉', '鶏', '鴨', '合いびき', 'ひき肉', '挽き肉', 'ハム', 'ベーコン', 'ソーセージ', 'サラミ', 'チョリソ', '魚', '鮭', 'サーモン',
    'マグロ', 'ツナ', 'タラ', '鯛', '鰹', 'かつお', '出汁', 'だし汁', 'いりこ', '煮干し', 'アンチョビ', 'エビ', '海老', 'えび', 'カニ', '蟹', 'イカ',
    'タコ', '貝', '牡蠣', 'オイスターソース', 'ゼラチン', 'ラード', 'ナンプラー', '魚醤', 'うなぎ', '鰻', 'キャビア'],
  ko: ['고기', '소고기', '쇠고기', '돼지', '닭', '오리고기', '양고기', '햄', '베이컨', '소시지', '살라미', '초리조', '생선', '연어', '참치', '멸치',
    '새우', '꽃게', '게살', '대게', '오징어', '문어', '조개', '굴소스', '홍합', '젤라틴', '라드', '피시 소스', '액젓', '젓갈', '가쓰오', '장어', '캐비어'],
  // no bare "سمك" (unvocalised also "thickness": بسمك 3 سم) and no "حلزون"
  // (methods use it for a spiral / snail-shell shape); EN covers both.
  ar: ['لحم', 'اللحم', 'باللحم', 'واللحم', 'ولحم', 'بلحم', 'لحمة', 'لحوم', 'اللحوم', 'لحم مفروم', 'دجاج', 'الدجاج', 'بالدجاج', 'والدجاج',
    'ودجاج', 'بطة', 'البط', 'سمكة', 'أسماك', 'الأسماك', 'صلصة السمك', 'فيليه السمك', 'روبيان', 'الروبيان', 'جمبري', 'الجمبري', 'قريدس',
    'سلطعون', 'كابوريا', 'حبار', 'الحبار', 'كاليماري', 'أخطبوط', 'الأخطبوط', 'محار', 'المحار', 'بلح البحر', 'جيلاتين', 'الجيلاتين', 'شحم',
    'تونة', 'التونة', 'سلمون', 'السلمون', 'سردين', 'السردين', 'أنشوجة', 'سجق', 'السجق', 'نقانق', 'بيكون', 'كافيار',
    'مرق الدجاج', 'مرقة الدجاج', 'مرق اللحم', 'لحم بقري', 'لحم خنزير', 'لحم الضأن'],
  hi: ['मांस', 'गोमांस', 'बीफ़', 'बीफ', 'सूअर*', 'पोर्क', 'चिकन', 'मुर्ग*', 'मटन', 'बत्तख', 'मछल*', 'झींग*', 'केकड़*', 'जिलेटिन', 'चर्बी', 'हैम',
    'बेकन', 'सॉसेज', 'टूना', 'सैल्मन', 'सालमन', 'एंकोवी', 'फिश सॉस', 'कैवियार'],
};

// ANIMAL PRODUCTS — additionally excluded for vegan.
export const ANIMAL_PRODUCT = {
  en: ['milk', 'cream', 'butter', 'buttermilk', 'cheese', 'parmesan', 'parmigiano', 'grana padano', 'pecorino', 'mozzarella', 'burrata', 'feta',
    'ricotta', 'mascarpone', 'gruyere', 'emmental', 'emmentaler', 'comte', 'raclette', 'reblochon', 'manchego', 'provolone', 'gouda', 'edam',
    'brie', 'camembert', 'gorgonzola', 'roquefort', 'stilton', 'taleggio', 'fontina', 'asiago', 'halloumi', 'paneer', 'queso', 'quesillo',
    'cotija', 'labneh', 'skyr', 'quark', 'kefir', 'yogurt', 'yoghurt', 'ghee', 'whey', 'curd', 'sour cream', 'creme fraiche', 'custard',
    'meringue', 'egg', 'eggs', 'yolk', 'yolks', 'egg white', 'mayonnaise', 'honey', 'kashkaval', 'telemea', 'bryndza', 'dulce de leche'],
  ro: ['lapte', 'unt', 'brânză', 'cașcaval', 'telemea', 'ricotta', 'mascarpone', 'mozzarella', 'parmezan', 'smântână', 'frișcă', 'iaurt', 'chefir', 'ou', 'ouă', 'gălbenuș', 'gălbenușuri', 'albuș',
    'miere', 'maioneză'],
  es: ['leche', 'mantequilla', 'queso', 'yogur', 'nata', 'huevo', 'huevos', 'yema', 'yemas', 'miel', 'mayonesa'],
  fr: ['lait', 'beurre', 'fromage', 'yaourt', 'crème fraîche', 'œuf', 'œufs', 'oeuf', 'oeufs', 'miel', 'mayonnaise'],
  de: ['milch', 'butter', 'käse*', 'joghurt', 'sahne', 'ei', 'eier', 'eigelb', 'honig', 'mayonnaise', 'quark'],
  it: ['latte', 'burro', 'formaggio', 'yogurt', 'panna', 'uovo', 'uova', 'tuorlo', 'tuorli', 'miele', 'maionese'],
  pt: ['leite', 'manteiga', 'queijo', 'iogurte', 'natas', 'ovo', 'ovos', 'gema', 'gemas', 'mel', 'maionese'],
  zh: ['牛奶', '奶油', '黄油', '奶酪', '芝士', '酸奶', '鸡蛋', '蛋黄', '蛋清', '蛋', '蜂蜜', '炼乳', '酥油'],
  ja: ['牛乳', 'ミルク', '生クリーム', 'クリーム', 'バター', 'チーズ', 'ヨーグルト', '卵', 'たまご', '玉子', 'はちみつ', '蜂蜜', 'マヨネーズ', 'ギー'],
  ko: ['우유', '버터', '치즈', '요거트', '요구르트', '크림', '달걀', '계란', '꿀', '마요네즈', '기(ghee)'],
  ar: ['حليب', 'الحليب', 'بالحليب', 'لبن', 'اللبن', 'زبدة', 'الزبدة', 'بالزبدة', 'جبن', 'الجبن', 'جبنة', 'الجبنة', 'قشطة', 'كريمة', 'الكريمة',
    'زبادي', 'الزبادي', 'بيض', 'البيض', 'بيضة', 'عسل', 'العسل', 'بالعسل', 'مايونيز', 'سمن', 'السمن'],
  hi: ['दूध', 'मक्खन', 'पनीर', 'चीज़', 'दही', 'क्रीम', 'मलाई', 'अंड*', 'शहद', 'घी', 'मेयोनेज़'],
};

// Unspecified stock — vegetarian only if a vegetable stock is meant. ro has no
// entry: "bulion" is tomato paste and "supă" is soup.
export const AMBIGUOUS = {
  en: ['stock', 'broth', 'bouillon', 'stock cube'],
  es: ['caldo'], fr: ['bouillon'], de: ['brühe'], it: ['brodo'], pt: ['caldo'],
};

// Phrases deleted before matching (false-positive traps).
export const TRAPS = {
  en: ['eggplant', 'eggplants', 'egg-free', 'egg free', 'egg replacer', 'coconut milk', 'coconut cream', 'cream of coconut', 'coconut yogurt',
    'coconut butter', 'almond milk', 'soy milk', 'soya milk', 'oat milk', 'rice milk', 'nut milk', 'cashew milk', 'hazelnut milk', 'plant milk',
    'plant-based milk', 'soy cream', 'oat cream', 'vegan cream', 'peanut butter', 'almond butter', 'cashew butter', 'cocoa butter',
    'shea butter', 'apple butter', 'butternut', 'butter beans', 'butter bean', 'butter lettuce', 'vegetable stock', 'vegetable broth',
    'vegetable bouillon', 'vegetable stock cube', 'veggie stock', 'veggie broth', 'mushroom stock', 'mushroom broth', 'mushroom bouillon',
    'vegan butter', 'vegan cheese', 'vegan cream cheese', 'vegan mayonnaise', 'vegan yogurt', 'soy yogurt', 'cream of tartar', 'honeydew',
    'chicken of the woods', 'cream crackers', 'beef tomato', 'beef tomatoes', "lamb's lettuce", 'lambs lettuce', 'oyster mushroom',
    'oyster mushrooms', 'fish mint', 'vegan fish sauce', 'vegetarian fish sauce', 'vegan sausage', 'vegan sausages', 'vegetarian sausage',
    'vegetarian sausages', 'plant-based', 'crab apple', 'crab apples', 'oyster crackers', 'oyster or button mushrooms', 'daun salam',
    'snail shell', 'like a snail'],
  ro: ['lapte de cocos', 'lapte de soia', 'lapte de migdale', 'lapte de ovăz', 'unt de arahide', 'unt de cacao', 'unt vegetal',
    'smântână vegetală', 'iaurt vegetal', 'brânză vegană', 'carne vegetală', 'lapte de nucă de cocos', 'smântână de cocos', 'daun salam'],
  es: ['leche de coco', 'leche de soja', 'leche de almendras', 'leche de avena', 'leche de tigre', 'mantequilla de cacahuete',
    'mantequilla de maní', 'manteca de cacao', 'nata vegetal', 'yogur vegetal', 'queso vegano', 'mantequilla vegana', 'caldo de verduras',
    'caldo vegetal', 'setas de ostra', 'carne de membrillo', 'carne vegetal', 'carne vegana', 'frijoles mantequilla', 'judías mantequilla'],
  fr: ['lait de coco', 'crème de coco', 'lait de soja', 'lait d’amande', "lait d'amande", 'beurre de cacahuète', 'beurre de cacahuètes',
    'beurre de cacao', 'beurre végétal', 'fromage végétal', 'bouillon de légumes', 'bouillon végétal', 'haricots beurre'],
  de: ['vegane butter', 'vegane sahne', 'austernpilz*', 'fleischig*', 'fleischtomate*', 'käsetuch*', 'schmalzgebäck*', 'fleischwolf*'],
  it: ['latte di cocco', 'latte di soia', 'latte di mandorla', 'burro di arachidi', 'burro di cacao', 'panna vegetale', 'burro vegetale',
    'brodo vegetale', 'brodo di verdure', 'carne vegetale', "burro d'arachidi", 'burro d’arachidi', 'fagioli burro'],
  pt: ['leite de coco', 'leite de soja', 'leite de amêndoa', 'manteiga de amendoim', 'manteiga de cacau', 'natas vegetais', 'manteiga vegetal',
    'caldo de legumes', 'caldo de vegetais', 'caldo vegetal', 'cogumelos ostra', 'carne vegetal', 'natas de coco', 'papel manteiga', 'feijão-manteiga'],
  tr: ['etli domates', 'etli domatesler', 'daun salam', 'kıyma makine*', 'salyangoz kabuğu*'],
  zh: ['鸭梨', '鱼香', '贝果', '贝壳', '椰奶', '椰浆', '花生酱', '素鸡', '素肉', '蔬菜高汤', '蔬菜汤', '虾夷葱', '打蛋器', '奶油状', '奇贝', '贝贝尔'],
  ja: ['スイカ', 'タコス', 'タラゴン', '貝割れ', 'ココナッツミルク', 'ココナッツクリーム', 'ピーナッツバター', '野菜だし', '昆布だし', 'コラード', 'グラハム'],
  ko: ['코코넛 밀크', '코코넛밀크', '코코넛 크림', '땅콩버터', '땅콩 버터', '채소 육수', '콜라드', '우라드'],
  ar: ['حليب جوز الهند', 'كريمة جوز الهند', 'زبدة الفول السوداني', 'سمن نباتي', 'مرق الخضار', 'مرق خضار'],
  hi: ['नारियल का दूध', 'नारियल दूध', 'नारियल क्रीम', 'मूंगफली का मक्खन', 'सब्ज़ी का शोरबा'],
  ru: ['мясник*', 'как улитк*', 'ракушку улитки', 'колбаску финиковой'],
};

// Phrases rewritten before matching, keeping the dairy/egg evidence but
// dropping the animal name ("goat cheese" is vegetarian, not vegan).
export const REWRITES = {
  en: { "goat's milk": 'milk', 'goat milk': 'milk', "goat's cheese": 'cheese', 'goat cheese': 'cheese', "sheep's milk": 'milk',
    'sheep milk': 'milk', "sheep's cheese": 'cheese', 'sheep cheese': 'cheese', 'duck egg': 'egg', 'duck eggs': 'eggs', 'quail egg': 'egg',
    'quail eggs': 'eggs', 'chicken egg': 'egg', 'chicken eggs': 'eggs' },
  ro: { 'brânză de oaie': 'brânză', 'lapte de oaie': 'lapte', 'brânză de capră': 'brânză', 'lapte de capră': 'lapte', 'telemea de oaie': 'telemea',
    'telemea de capră': 'telemea', 'ricotta de oaie': 'ricotta', 'iaurt de oaie': 'iaurt', 'cașcaval de oaie': 'cașcaval',
    'ouă de prepeliță': 'ouă', 'ouă de rață': 'ouă', 'gălbenușuri de rață': 'gălbenușuri', 'gălbenuș de rață': 'gălbenuș',
    'de vacă sau de capră': ' ', 'de vacă sau de oaie': ' ' },
  es: { 'queso de cabra': 'queso', 'leche de cabra': 'leche', 'queso de oveja': 'queso', 'leche de oveja': 'leche', 'huevos de codorniz': 'huevos', 'huevo de pato': 'huevo', 'huevos de pato': 'huevos', 'de vaca o de cabra': ' ' },
  de: { 'entenei*': 'ei', 'wachtelei*': 'ei' },
  ru: { 'утиных яиц': 'яиц', 'утиные яйца': 'яйца', 'утиного яйца': 'яйца', 'перепелиных яиц': 'яиц', 'перепелиные яйца': 'яйца' },
  fr: { 'fromage de chèvre': 'fromage', 'lait de chèvre': 'lait', 'œufs de caille': 'œufs', 'oeufs de caille': 'oeufs' },
  it: { 'formaggio di capra': 'formaggio', 'latte di capra': 'latte', 'formaggio di pecora': 'formaggio', 'uova di quaglia': 'uova',
    "tuorli d'anatra": 'tuorli', "tuorlo d'anatra": 'tuorlo', "uova d'anatra": 'uova', 'tuorli d’anatra': 'tuorli' },
  pt: { 'queijo de cabra': 'queijo', 'leite de cabra': 'leite', 'queijo de ovelha': 'queijo', 'ovos de codorna': 'ovos', 'ovos de pato': 'ovos', 'de vaca ou de cabra': ' ' },
  tr: { 'koyun peyniri': 'peynir', 'keçi peyniri': 'peynir', 'koyun sütü': 'süt', 'keçi sütü': 'süt', 'ördek yumurta*': 'yumurta' },
  zh: { '鸡蛋': '蛋', '鸭蛋': '蛋', '咸鸭蛋': '蛋', '鹌鹑蛋': '蛋', '山羊奶': '奶', '羊奶': '奶', '山羊奶酪': '奶酪', '羊奶酪': '奶酪' },
  ja: { '鶏卵': '卵', '鴨の卵': '卵', 'アヒルの卵': '卵', 'うずらの卵': '卵', '山羊のチーズ': 'チーズ', 'ヤギ': '' },
  ko: { '오리알': '달걀', '메추리알': '달걀', '염소 치즈': '치즈', '염소젖': '우유' },
  ar: { 'بيض الدجاج': 'بيض', 'بيض البط': 'بيض', 'بيض السمان': 'بيض', 'حليب الماعز': 'حليب', 'جبن الماعز': 'جبن' },
  hi: { 'मुर्गी के अंडे': 'अंडे', 'बत्तख के अंडे': 'अंडे', 'बत्तख के अंडों': 'अंडों', 'बकरी का दूध': 'दूध', 'बकरी के दूध': 'दूध' },
};

// An offending ingredient the recipe itself marks optional or offers an
// alternative for ("beef or vegetable broth", "ghee (or vegetable oil)").
export const ALTERNATIVE_RE = /\boptional\b|\bor (?:vegetable|veggie|mushroom) (?:stock|broth)\b|\bor (?:vegetable |neutral |olive )?oil\b|\bor water\b/i;

// ── Additions after SF-003 review round 2 (2026-10-15), driven by the
// per-locale recall measurement (misses listed by the coverage test). ──
const extend = (obj, add) => { for (const [lc, t] of Object.entries(add)) obj[lc] = [...(obj[lc] || []), ...t]; };
extend(FLESH, {
  en: ['pastrami', 'andouille', 'kabanos', 'krakowska', 'cotechino', 'zampone', 'morcilla', 'morcela', 'alheira', 'chourico', 'jerky',
    'nuoc mam', 'nuoc-mam', 'nuoc cham', 'nam pla', 'kamaboko', 'narutomaki', 'eomuk', 'surimi', 'bottarga', 'mojama', 'cecina',
    'pig blood', "pig's blood", 'duck blood', 'natural casing', 'sausage casing', 'hog casing'],
  ro: ['pastramă', 'costiță', 'jumări', 'tobă', 'caltaboș', 'lebăr', 'piftie', 'mititei', 'cârnăciori', 'parizer', 'kaizer', 'afumătură',
    'afumături', 'ciolan', 'cotlet', 'cotlete', 'antricot', 'fleică', 'tochitură', 'drob', 'pipote', 'momițe', 'fructe de mare', 'sepie',
    'raci', 'langustine', 'hamsii', 'șprot', 'scrumbie', 'stavrid', 'șalău', 'știucă', 'biban', 'calcan', 'nisetru', 'morun', 'anghilă',
    'osânză', 'seu', 'vânat', 'căprioară', 'mistreț', 'fazan', 'prepeliță', 'maț', 'mațe', 'carnea', 'cărnii', 'carnei', 'puiul', 'puiului',
    'puii', 'pește*', 'porcul', 'porcului', 'crevete', 'crabi', 'gelatina', 'supa de vita', 'chorizo', 'pancetta', 'guanciale', 'prosciutto',
    'salami', 'pepperoni', 'eglefin', 'dashi', 'bonito', 'katsuobushi', 'worcestershire', 'măduvă'],
  es: ['panceta', 'lardones', 'mariscos', 'marisco', 'chistorra', 'sobrasada', 'lomo', 'chicharrón', 'chicharrones', 'carnitas', 'costilla',
    'costillas', 'salami', 'mortadela', 'longaniza', 'butifarra', 'pechuga', 'pechugas', 'muslo', 'muslos', 'chuleta', 'chuletas', 'callos',
    'mondongo', 'sepia', 'vieira', 'vieiras', 'berberechos', 'navajas', 'percebes', 'boquerones', 'cecina', 'vacuno', 'vaca', 'buey',
    'entrecot', 'solomillo', 'jarrete', 'tuétano', 'arenque', 'eglefino', 'embutido', 'embutidos', 'copos de bonito', 'katsuobushi', 'dashi',
    'worcestershire', 'codorniz', 'perdiz', 'faisán', 'jabalí', 'venado', 'ciervo', 'liebre', 'pichón', 'chipirones', 'cigalas', 'bogavante',
    'centollo', 'erizo de mar', 'anguila', 'angulas', 'mojama', 'surimi', 'nuoc mam', 'cabrito', 'cochinillo', 'lechón', 'tripa natural',
    'chorizos', 'morcillas', 'pancetta', 'guanciale', 'speck', 'prosciutto'],
  fr: ['saucisson', 'saucissons', 'volaille', 'volailles', 'nuoc-mâm', 'nuoc mam', 'nuoc-mam', 'surimi', 'eomuk', 'narutomaki', 'kamaboko',
    'bonite', 'katsuobushi', 'dashi', 'worcestershire', 'faux-filet', 'contre-filet', 'bavette', 'flanchet', 'rumsteck', 'entrecôte',
    'onglet', 'paleron', 'jarret', 'carpe', 'écrevisse', 'écrevisses', 'hareng', 'harengs', 'aiglefin', 'églefin', 'haddock', 'moelle',
    'boyau', 'boyaux', 'andouille', 'andouillette', 'rillettes', 'merguez', 'magret', 'gésiers', 'grenouille', 'grenouilles', 'pintade', 'faisan', 'chevreuil', 'sanglier', 'lièvre', 'gibier', 'oie', 'crustacés', 'fruits de mer', 'langoustine',
    'langoustines', 'saint-jacques', 'seiche', 'seiches', 'encornet', 'encornets', 'bulots', 'oursin', 'oursins', 'anguille', 'lotte',
    'merlu', 'loup de mer', 'rouget', 'rougets', 'chair à saucisse', 'chorizos', 'escargot', 'gambas', 'pancetta', 'guanciale',
    'prosciutto', 'salami', 'pepperoni', 'mortadelle', 'lardon'],
  de: ['*fisch*', '*wurst*', '*würst*', '*schinken*', '*speck*', '*muschel*', '*garnele*', '*krebs*', '*schwein*', '*hähnchen*', '*huhn*',
    '*hühner*', 'salami*', 'mortadella*', 'bündnerfleisch*', 'suppenfleisch*', 'geflügel*', 'rinds*', 'steak*', '*steak', 'naturdarm*',
    'chorizo*', 'chouriço*', 'kielbasa*', 'morcilla*', 'morcela*', 'karpfen*', 'wolfsbarsch*', 'seezunge*', 'heilbutt*', '*barsch*',
    'zander*', 'hecht*', 'dorsch*', 'seelachs*', 'räucherlachs*', 'matjes*', 'rollmops*', 'anchovis*', 'bonito*', 'katsuobushi*', 'dashi*',
    'worcestershire*', 'kalmar*', 'calamar*', 'krake*', 'languste*', 'scampi*', 'shrimps', 'prosciutto*', 'pancetta*', 'guanciale*',
    'hackmasse*', 'knochen*', 'markknochen*', 'kutteln*', 'pansen*', 'innereien*', 'ochsen*', 'beinscheibe*', 'haxe*', 'eisbein*',
    'kotelett*', 'frikadelle*', 'bulette*', 'hirsch*', 'gans', 'gänse*', 'wachtel*', 'fasan*', 'frosch*'],
  it: ['mortadella', 'salami', 'bresaola', 'speck', 'nduja', 'cotechino', 'zampone', 'frutti di mare', 'gamberoni', 'scampi', 'seppia',
    'seppie', 'totani', 'moscardini', 'capesante', 'trippa', 'ossobuco', 'cotoletta', 'cotolette', 'bistecca', 'entrecôte', 'controfiletto',
    'cappello del prete', 'anguilla', 'stoccafisso', 'aringa', 'aringhe', 'sarde', 'colatura', 'bottarga', 'cinghiale', 'cervo', 'quaglia',
    'quaglie', 'faraona', 'piccione', 'oca', 'rane', 'sanguinaccio', 'sanguinacci', 'budello', 'budella', 'midollo', 'chorizo', 'chorizos',
    'morcilla', 'morcillas', 'morcela', 'kielbasa', 'eglefino', 'nasello', 'granchi', 'vongola', 'cozza', 'calamaro', 'polipo', 'polpi',
    'gambero', 'mazzancolle', 'astice', 'ricci di mare', 'pecora', 'kurdyuk', 'katsuobushi', 'dashi', 'bonito', 'worcestershire',
    'nuoc mam', 'capretto', 'montone', 'vitella', 'lonza', 'ciccioli', 'cotiche', 'cotenna'],
  pt: ['boi', 'vaca', 'borrego', 'carneiro', 'cabrito', 'leitão', 'entrecosto', 'lombo', 'bifes', 'picanha', 'fraldinha', 'alcatra', 'acém',
    'jarrete', 'medula', 'tripa', 'tripas', 'bucho', 'mocotó', 'chispe', 'enchido', 'enchidos', 'morcela', 'alheira', 'alheiras',
    'farinheira', 'paio', 'salame', 'salami', 'mortadela', 'chouriços', 'linguiças', 'arenque', 'arinca', 'pescada', 'carapau', 'enguia',
    'lagostins', 'lagostim', 'vieiras', 'berbigão', 'lapas', 'mariscos', 'marisco', 'frutos do mar', 'caranguejos', 'siri', 'flocos de bonito',
    'katsuobushi', 'dashi', 'worcestershire', 'molho inglês', 'nuoc mam', 'perdiz', 'codorniz', 'codorna', 'pombo', 'javali', 'veado',
    'lebre', 'guanciale', 'pancetta', 'prosciutto', 'speck', 'torresmo', 'torresmos', 'morcilla', 'chorizo', 'chorizos',
    'kielbasa', 'andouille'],
  ru: ['мяс*', 'говяж*', 'свин*', 'барань*', 'телячь*', 'козлятин*', 'оленин*', 'зайчатин*', 'дичь', 'индюш*', 'кроличь*', 'перепел*',
    'фазан*', 'смалец', 'смальц*', 'грудинк*', 'рубец', 'рубц*', 'требух*', 'потрох*', 'субпродукт*', 'бычь*', 'бычий', 'голяшк*', 'вырезк*',
    'пашин*', 'стейк*', 'бифштекс*', 'антрекот*', 'рибай', 'шницел*', 'фрикадел*', 'тефтел*', 'шашлык*', 'карбонад*', 'буженин*',
    'окорок*', 'окорочк*', 'рульк*', 'холодец', 'студень', 'хамон*', 'чоризо', 'панчетт*', 'гуанчале', 'прошутто', 'пепперони', 'кильбас*',
    'краковск*', 'моллюск*', 'морепродукт*', 'раки', 'раков', 'раками', 'устричн*', 'вустершир*', 'вустерск*', 'даши', 'даси', 'бонито',
    'кацуобуси', 'пикш*', 'хек', 'хека', 'хеком', 'минта*', 'камбал*', 'дорад*', 'сибас*', 'тилапи*', 'барамунди', 'сардин*', 'осетр*',
    'икр*', 'кост*', 'кровян*', 'кровь', 'крови', 'курятин*', 'цыпл*', 'грудк*', 'бедрыш*', 'крылышк*', 'куй', 'гуся', 'лангуст*', 'гребешк*',
    'кишк*', 'ракообразн*'],
  ar: ['خنزير', 'الخنزير', 'بقري', 'بقرية', 'البقر', 'بقر', 'ثور', 'الثور', 'عجل', 'العجل', 'خروف', 'الخروف', 'ضأن', 'الضأن', 'غنم', 'الغنم',
    'دجاجة', 'الدجاجة', 'فراخ', 'كبد', 'الكبد', 'كبدة', 'كرشة', 'ممبار', 'كوارع', 'نخاع', 'عظام', 'العظام', 'عظمة', 'عظم',
    'مرق سمك', 'مرق السمك', 'صلصة سمك', 'شرائح سمك', 'فيليه سمك', 'سمك أبيض', 'سمك قد', 'سمك مملح', 'سمك مدخن', 'سمك السلمون', 'سمك التونة',
    'سمك الماكريل', 'سمك القاروص', 'سمك الدنيس', 'سمك الشبوط', 'سمك مقلي', 'سمك مشوي', 'سمك طازج', 'مكعب مرق سمك', 'أسماك', 'اسماك',
    'هادوك', 'رنجة', 'الرنجة', 'بلح بحر', 'سرطان بحر', 'سرطان البحر', 'كركند', 'جراد البحر', 'استاكوزا', 'إستاكوزا', 'مأكولات بحرية',
    'المأكولات البحرية', 'ثمار البحر', 'بط', 'إوز', 'أوز', 'ديك رومي', 'الديك الرومي', 'حبش', 'أرنب', 'الأرنب', 'أرانب', 'قواقع', 'كفتة',
    'شاورما', 'بسطرمة', 'مرتديلا', 'سلامي', 'بيبروني', 'تشوريزو', 'شوريزو', 'بانشيتا', 'غوانشالي', 'غوانتشاله', 'بروشوتو', 'ستيك', 'الستيك',
    'وورشيستر', 'ورسيستر', 'ورشستر', 'وورسيستر', 'وورشستر', 'داشي', 'بونيتو', 'كاتسوبوشي', 'أنشوفة', 'الأنشوفة', 'الأنشوجة', 'الشحم'],
  zh: ['猪', '牛肚', '牛腩', '牛腱', '牛排', '牛尾', '牛胸', '牛骨', '牛肋', '小牛', '肥牛', '牛舌', '牛里脊', '羊肩', '羊排', '羊腿', '羊颈',
    '羊杂', '小羊', '羔羊', '肉', '肠', '骨', '血', '伍斯特', '日式高汤', '海鲜', '海参', '海胆', '蚌', '蜗牛', '牛蛙', '兔肉', '鹿肉', '耗油',
    '萨拉米', '培根', '午餐肉', '鳀', '沙丁', '鲭', '鲱', '鲑', '鳟', '鲈', '鲷', '鲨', 'chorizo', 'morcilla', 'morcela', 'kielbasa', 'chicharr'],
  ja: ['牛', '豚', '羊', '肉', 'チキン', 'ビーフ', 'ポーク', 'マトン', 'ミンチ', 'ホルモン', 'ステーキ', 'ウスター', 'フィッシュ', 'かまぼこ',
    '蒲鉾', 'エオムク', 'オムク', 'アサリ', 'あさり', 'ハマグリ', 'ホタテ', '帆立', 'カープ', 'スズキ', '鱸', '塩ダラ', 'バカリャウ',
    'ニシン', '鰊', 'マロウボーン', '骨髄', 'ハドック', '腸', 'クラブ', 'チチャロン', 'キルバサ', 'グアンチャーレ', 'グァンチャーレ',
    'パンチェッタ', 'プロシュート', 'ペパロニ', 'モルシージャ', 'モルセラ', 'シーフード', '海鮮', 'ウニ', 'イクラ', 'たらこ', '明太子',
    '鯖', 'イワシ', '鰯', '鰤', 'カツオ', 'しらす', 'カサゴ', 'ヒラメ', 'カレイ', 'マダイ', 'アンコウ', 'ウナギ',
    'ティラピア', 'シーバス', 'バラマンディ', 'スナッパー', 'ロブスター', 'ザリガニ', 'アワビ', '鮑', 'サザエ', 'エスカルゴ', 'カエル',
    '七面鳥', 'ターキー', 'うずら', 'ウズラ', 'うさぎ', 'ウサギ', 'ジビエ', '鹿', 'フォアグラ', 'コンビーフ', 'ウインナー', 'ウィンナー',
    'サルシッチャ', 'モルタデッラ', 'ブレザオラ', 'ヌクマム', 'ニョクマム', '骨', '血'],
  ko: ['소뼈', '소꼬리', '곱창', '양지', '차돌박이', '사태', '우둔', '등심', '갈비', '송아지', '스테이크', '피쉬', '피시', '치킨', '우스터', '어묵',
    '가마보코', '나루토', '다시 육수', '다시 가루', '혼다시', '통오리', '오리 콩피', '오리 다리', '오리 가슴', '굴 소스', '대구', '해덕', '안초비',
    '초리소', '정강이', '순대', '가재', '관찰레', '판체타', '잉어', '농어', '청어', '골수', '삼겹살', '목살', '어깨살', '다리살', '가슴살',
    '양 어깨', '양 갈비', '양갈비', '어린 양', '칠면조', '토끼', '달팽이', '개구리', '페퍼로니', '프로슈토', '고등어', '꽁치', '삼치', '명태',
    '황태', '북어', '낙지', '주꾸미', '쭈꾸미', '랍스터', '바닷가재', '가리비', '전복', '바지락', '해산물', '해물', '까나리', '사골', '모르시야',
    '육포', '족발', '수육', '돈가스', '돈까스', '탕수육', '육즙', '뼈', '피순대', '선지'],
  hi: ['लार्ड', 'मेमने', 'मेमना', 'मेमनों', 'लैंब', 'लैम्ब', 'ऑयस्टर सॉस', 'वॉर्सेस्टर*', 'वोर्सेस्टर*', 'दाशी', 'वील', 'फिश', 'फ़िश', 'इओमुक',
    'ऑक्टोपस', 'स्टेक', 'चोरिज़ो', 'चोरिजो', 'सीप', 'बोनिटो', 'काट्सुओबुशी', 'कात्सुओबुशी', 'सुअर*', 'गाय', 'बछड़े', 'बछड़ा', 'हड्ड*',
    'गोश्त', 'मीट', 'खरगोश', 'टर्की', 'प्रॉन*', 'श्रिम्प', 'लॉबस्टर', 'स्क्विड', 'कैलामारी', 'सार्डिन', 'मैकेरल', 'ट्राउट', 'कॉड',
    'हेरिंग', 'खून', 'पेपरोनी', 'प्रोशुतो', 'यखनी', 'बतख', 'oyster sauce', 'mussels', 'cod', 'haddock', 'guanciale', 'pancetta', 'clams',
    'quahog', 'littleneck', 'chorizo', 'bacon', 'prosciutto', 'anchovy', 'anchovies', 'shrimp', 'prawns'],
  tr: ['iç yağ*', 'kuyruk yağ*', 'sigir*', 'balik*', 'balig*', 'worcestershire', 'dashi', 'bonfile*', 'biftek*', 'antrikot*', 'pirzola*',
    'kaburga*', 'piliç*', 'hindi', 'hindiyi', 'hindinin', 'bıldırcın*', 'keklik*', 'sülün*', 'geyik*', 'kurbağa*',
    'morina*', 'mezgit*', 'haddock', 'ançüez*', 'ançuez*', 'kerevit*', 'istakoz*', 'deniz ürün*', 'deniz mahsul*', 'deniz tarağ*',
    'ilik kemiğ*', 'ilik kemig*', 'kemik*', 'bağırsa*', 'chorizo*', 'guanciale', 'pancetta*', 'bacon*', 'kokoreç*', 'paça*', 'bonito',
    'katsuobushi', 'tavuğ*'],
});
extend(ANIMAL_PRODUCT, {
  en: ['cheddar', 'mayo', 'crema'],
  ru: ['панир', 'панира', 'паниром', 'сливок', 'сливочн*', 'топлен* масл*', 'гхи', 'ги', 'молок*', 'молочн*', 'сливк*', 'сыр', 'сыра', 'сыру', 'сыре', 'сыры', 'сыров',
    'сырам', 'сырами', 'сырах', 'сырн*', 'творог*', 'творож*', 'брынз*', 'фета', 'феты', 'фете', 'фету', 'фетой', 'моцарелл*', 'пармезан*',
    'пармиджан*', 'пекорино', 'грюйер*', 'рикотт*', 'маскарпоне', 'сулугуни', 'адыгейск*', 'халлуми', 'сметан*', 'йогурт*',
    'кефир*', 'ряженк*', 'простокваш*', 'пахт*', 'сгущ*', 'яйц*', 'яиц', 'яичн*', 'желтк*', 'желток', 'мед', 'меда', 'медом', 'меду',
    'медов*', 'майонез*', 'сыворотк*', 'заварн* крем*', 'безе', 'каймак*', 'кашкавал*', 'эмментал*', 'чеддер*', 'горгонзол*', 'бри',
    'камамбер*', 'гауд*', 'дор блю'],
  tr: ['süt*', 'sut', 'sutu', 'tereyağ*', 'tereyag*', 'sade yağ*', 'sade yag*', 'ghee', 'kaymak', 'kaymağ*', 'kaymakl*', 'krema*',
    'krem şanti', 'krem santi', 'krem peynir*', 'peynir*', 'lor', 'kaşar*', 'kasar*', 'hellim*', 'mozzarella*', 'mozarella*', 'parmesan*',
    'parmigiano*', 'pecorino*', 'gruyère*', 'ricotta*', 'mascarpone*', 'feta*', 'labne*', 'çökelek*', 'yoğurt*', 'yogurt*', 'yoğurd*',
    'ayran*', 'kefir*', 'yumurta*', 'bal', 'balı', 'ballı', 'mayonez*', 'muhallebi*', 'beze', 'paneer', 'panir*', 'emmental*', 'cheddar*'],
  ar: ['بيضات', 'بيضتان', 'بيضتين', 'البيضات', 'قشدة', 'القشدة', 'كريم فريش', 'كاسترد', 'كفير', 'بانير', 'دولسي دي ليتشي', 'بارميجيانو',
    'بارميزان', 'بارميزانو', 'موزاريلا', 'موتزاريلا', 'بيكورينو', 'ماسكاربوني', 'مسكربوني', 'ريكوتا', 'فيتا', 'الفيتا', 'غرويير', 'جرويير',
    'حلوم', 'لبنة', 'سمنة', 'ميرينغ', 'بينير'],
  de: ['*milch*', '*sahne*', 'sauerrahm*', 'rahm', 'schmand*', 'crème fraîche', 'ghee', 'gruyère*', 'parmigiano*', 'parmesan*', 'pecorino*',
    '*mozzarella*', 'feta*', 'ricotta*', 'mascarpone*', 'kefalotyri*', '*käse*', '*joghurt*', 'eier*', 'eiweiß*', 'eiweiss*', 'eigelb*',
    'kefir*', 'paneer*', '*butter*', 'honig*', 'mayonnaise*', 'baiser*', 'dulce de leche', 'queso*', 'beyaz peynir*', 'brânză*'],
  es: ['crema agria', 'crema de leche', 'crema espesa', 'crema batida', 'crema para batir', 'crema fresca', 'crema doble', 'requesón', 'ghee',
    'parmigiano', 'parmesano', 'mozzarella', 'pecorino', 'gruyère', 'kéfir', 'kefir', 'feta', 'paneer', 'crème fraîche', 'kajmak',
    'dulce de leche', 'ricotta', 'mascarpone', 'burrata', 'manchego', 'yogures', 'yogurt', 'merengue', 'cajeta', 'manjar',
    'kefalotyri', 'beyaz peynir'],
  fr: ['crème', 'creme', 'ghee', 'parmigiano', 'parmesan', 'gruyère', 'pecorino', 'mozzarella', 'feta', 'kéfir', 'paneer', 'ricotta',
    'mascarpone', 'comté', 'emmental', 'reblochon', 'raclette', 'queso', 'dulce de leche', 'meringue', 'babeurre', 'yogourt', 'faisselle',
    'kefalotyri', 'beyaz peynir', 'smetana', 'kajmak'],
  ja: ['モッツァレラ', 'モッツァレッラ', 'リコッタ', 'マスカルポーネ', 'パルミジャーノ', 'パルメザン', 'ペコリーノ', 'フェタ', 'グリュイエール',
    'パニール', 'ケフィア', '練乳', 'カスタード', 'メレンゲ'],
  ko: ['모차렐라', '모짜렐라', '리코타', '마스카포네', '파르미지아노', '파마산', '페코리노', '페타', '그뤼에르', '파니르', '케피르', '커스터드', '머랭', '연유'],
  zh: ['马苏里拉', '莫扎里拉', '里科塔', '乳清干酪', '马斯卡彭', '帕玛森', '帕尔马干酪', '佩科里诺', '菲达', '格鲁耶尔', '印度奶酪', '开菲尔', '卡仕达', '蛋白霜'],
  pt: ['nata', 'creme de leite', 'requeijão', 'parmesão', 'parmesao', 'mussarela', 'mozzarella', 'ghee', 'doce de leite',
    'dulce de leche', 'ricota', 'ricotta', 'mascarpone', 'pecorino', 'gruyère', 'feta', 'kefir', 'paneer', 'creme fraiche', 'natas',
    'merengue', 'parmigiano', 'kefalotyri'],
  it: ['grana padano', 'mascarpone', 'ricotta', 'mozzarella', 'parmigiano', 'pecorino', 'gorgonzola', 'burrata', 'stracchino', 'scamorza', 'provola',
    'fontina', 'taleggio', 'asiago', 'ghee', 'albume', 'albumi', 'latticello', 'crème fraîche', 'gruviera', 'gruyère', 'emmental', 'feta',
    'kefir', 'paneer', 'meringa', 'meringhe', 'dulce de leche', 'kefalotyri', 'panna acida'],
  ro: ['ghee', 'urdă', 'caș', 'albușuri', 'zer', 'kefir', 'gruyère', 'emmental', 'feta', 'pecorino', 'parmigiano', 'paneer', 'bezea',
    'dulce de leche', 'smântână*', 'lapte*', 'brânz*', 'ouăle', 'oului', 'mierea', 'untul', 'kefalotyri'],
});
// Unspecified stock in the locales that had no list (ro "bulion" is both a
// tomato paste and, in this corpus, the broth — reviewed per recipe).
extend(AMBIGUOUS, {
  ro: ['bulion', 'cub de supă', 'cuburi de supă', 'supă de bază', 'fond'],
  ru: ['бульон*'],
  tr: ['bulyon*', 'çorba suyu*', 'stok'],
  ar: ['مرق', 'المرق', 'للمرق', 'بالمرق', 'مرقة', 'المرقة', 'مكعب مرق'],
  zh: ['高汤', '汤底', '汤料', '清汤', '炖汤'],
  ja: ['ブイヨン', 'コンソメ', 'ストック', 'ブロス'],
  ko: ['육수', '스톡', '브로스', '부용', '콘소메'],
  hi: ['शोरबा', 'शोरबे', 'शोरबों', 'स्टॉक', 'ब्रोथ'],
  de: ['*brühe*', 'brühwürfel*', 'suppenwürfel*', 'bouillon*', 'fond'],
  it: ['dado da brodo', 'dado per brodo'],
});
extend(TRAPS, {
  en: ['blood orange', 'blood oranges'],
  // oyster crackers / cream of tartar / butter beans … in every locale
  es: ['de su caldo', 'su caldo', 'de carne firme', 'carne firme', 'galletas de ostras', 'tipo arroz con leche', 'miel de palma', 'miel de caña', 'miel de agave',
    'crema de verduras', 'crema de calabaza'],
  ro: ['bulion (pastă de roșii)', 'biscuiți pentru stridii', 'supă de legume', 'supa de legume', 'supă de zarzavat', 'bulion de legume', 'fond de legume', 'pastă de roșii', 'bulion de roșii',
    'ciuperci porcini', 'lapte de orez', 'lapte vegetal', 'lapte de caju', 'brânză vegetală', 'fond de tartă'],
  ru: ['косточ*', 'устричн* крекер*', 'мясист*', 'мясорубк*', 'косточк*', 'кабачков* икр*', 'баклажанн* икр*', 'овощн* икр*', 'грибн* икр*', 'икр* из баклажан*',
    'икр* из кабачк*', 'устричн* гриб*', 'вешенк*', 'кокосов* молок*', 'кокосов* молочк*', 'кокосов* сливк*', 'миндальн* молок*',
    'соев* молок*', 'овсян* молок*', 'рисов* молок*', 'растительн* молок*', 'растительн* сливк*', 'соев* йогурт*', 'кокосов* йогурт*',
    'веган* сыр*', 'медов* дын*', 'овощн* бульон*', 'грибн* бульон*', 'бульон* из овощ*', 'бульон* из гриб*', 'овощн* бульонн*',
    'сливочн* тыкв*', 'костр*'],
  tr: ['istiridye mantar*', 'istiridye veya kültür mantar*', 'istiridye kraker*', 'sütlaç pirinc*', 'tereyağı marul*',
    'tereyağı fasulye*', 'tereyağı kabağ*', 'kremams*', 'hindistan cevizi süt*', 'hindistancevizi süt*', 'hindistan cevizi krema*', 'badem süt*', 'soya süt*', 'yulaf süt*',
    'pirinç süt*', 'bitkisel süt*', 'bitkisel krema*', 'vegan peynir*', 'bal kabağ*', 'balkabağ*', 'bal kabag*', 'balkabag*',
    'sebze suyu*', 'sebze bulyon*', 'mantar suyu*'],
  ar: ['بسكويت المحار', 'زبدة فول سوداني', 'خس الزبدة', 'فاصوليا الزبدة', 'حليب جوز هند', 'كريمة الطرطر', 'ليمون كفير',
    'زبدة الكاكاو', 'زبدة كاكاو', 'فطر محار', 'فطر المحار', 'مرق الخضروات', 'مرق خضروات', 'مرق نباتي', 'مرق الفطر', 'مرقة الخضار', 'مرقة خضار'],
  zh: ['绞肉机', '蜗牛壳', '茄肉', '海鲜饭', '奶油南瓜', '奶油生菜', '黄油豆', '蛋白质', '天贝', '贝夏梅', '伯贝雷', '尼特尔基贝', '贝莱特特', '鳄鱼胡椒', '蚝菇', '海鲜酱', '肉桂', '肉豆蔻', '果肉', '椰肉', '肉质', '瓜肉',
    '肉厚', '牛油果', '牛至', '牛蒡', '牛肝菌', '羊肚菌', '羊栖菜', '植物肉', '菌菇高汤', '素高汤', '蔬菜汤底', '蘑菇高汤', '香菇高汤',
    '血橙', '骨瓷'],
  ja: ['ベジブロス', 'バターナット', 'ビーフン', 'バターナッツ', 'クリームピーナッツバター', 'ベルギー', 'マギー', 'バタービーンズ', 'チーズクロス', 'クリームオブタルタル',
    'カカオバター', 'メイラード', '羊羹', '牛蒡', '果肉', '肉厚', '肉桂', '肉質', '野菜ブイヨン', '野菜ブロス', '野菜ストック', 'ベジタブルブイヨン',
    'ベジタブルストック', 'ベジタブルブロス', '野菜コンソメ', '野菜のブイヨン', '野菜のストック', '野菜のブロス', 'ブラッドオレンジ'],
  ko: ['뼈대', '달팽이 껍질', '돈가스 소스', '돈까스 소스', '버터넛', '버터 헤드', '버터빈', '치즈클로스', '크림 오브 타르타르', '코코아 버터', '채소육수', '야채 육수', '야채육수', '버섯 육수', '채수', '채소 스톡', '야채 스톡', '베지터블 스톡', '채소 브로스'],
  hi: ['मीट ग्राइंडर', 'मीट मिंसर', 'सब्ज़ी शोरबा', 'सब्जी शोरबा', 'अंडाकार', 'नारियल के दूध', 'क्रीम ऑफ टार्टर', 'सब्जी का शोरबा', 'सब्ज़ियों का शोरबा', 'सब्जियों का शोरबा', 'वेजिटेबल स्टॉक', 'सब्ज़ी स्टॉक', 'सब्जी स्टॉक', 'सब्ज़ी का स्टॉक',
    'सब्जी का स्टॉक', 'वेज स्टॉक', 'मशरूम स्टॉक', 'सब्ज़ी के शोरबे', 'सब्जी के शोरबे'],
  de: ['*spezifisch*', '*pazifisch*', 'palatschinke*', 'austernkeks*', 'milchreis', 'buttersalat*', 'butternuss*', 'eiweißgehalt*',
    'muschelnudel*', 'kokosmilch*', 'mandelmilch*', 'sojamilch*', 'hafermilch*', 'reismilch*', 'pflanzenmilch*', 'kokossahne*',
    'sojasahne*', 'hafersahne*', 'erdnussbutter*', 'kakaobutter*', 'sheabutter*', 'mandelbutter*', 'butterbohne*', 'butternut*',
    'honigmelone*', 'eierschwammerl*', 'gemüsebrühe*', 'pilzbrühe*', 'gemüsefond*', 'blumenkohlsteak*', 'selleriesteak*', 'tofusteak*',
    'pilzsteak*', 'kohlrabisteak*', 'veganer käse*', 'vegane butter'],
  fr: ["coquille d'escargot", 'coquille d’escargot', 'type riz au lait', 'laitue beurre', 'crème de tartre', 'croix de saint-jacques', 'biscuits à huîtres', 'crème de cassis', 'crème de marrons', 'crème de marron', 'crème de soja', 'crème végétale', 'crème d’avoine', "crème d'avoine",
    'crème de riz'],
  pt: ['bolachas de ostra', 'alface manteiga', 'feijão manteiga', 'nata vegetal', 'creme de leite de coco', 'leite de aveia', 'leite vegetal'],
  it: ['fagioli di burro', 'latte di riso', "latte d'avena", 'latte vegetale', 'brodo vegetale', 'dado vegetale'],
});
// ── SF-005 (2026-11-21): residual findings of SF-003 review round 3. ──
// ja だし is the generic Japanese word for stock (鶏だし chicken stock, 牛だし
// beef stock, 野菜だし vegetable stock — all in this corpus). So: fish/bonito
// dashi forms are flesh, explicitly vegetable/kombu/shiitake dashi is clean
// (traps), and a bare だし is an unspecified stock. Words that merely contain
// the syllables are trapped: ただし ("however"), 取り出し/引き出し ("take
// out"/"drawer"), 出だし ("the start"). The hiragana とりだし is NOT trapped:
// it is also 鶏だし (chicken stock) — a missed method-text match is safer than
// a missed meat stock (SF-005 review round 1).
// tr "et bulyon" (meat bouillon) and ro "supă de oase" (bone broth) are flesh.
// en "dripping(s)" (beef/pork dripping as a fat; pan drippings of a roast) is
// flesh; corpus check (2026-11-21) found one verb use, "the whey is dripping
// freely" (558), which the traps keep clean.
extend(FLESH, {
  ja: ['だしの素', 'だしパック', 'かつおだし', '鰹だし', 'いりこだし', 'あごだし', '魚だし', '煮干しだし'],
  tr: ['et bulyon*'],
  ro: ['supă de oase', 'supa de oase'],
  en: ['dripping'],
});
extend(AMBIGUOUS, { ja: ['だし'] });
extend(TRAPS, {
  ja: ['しいたけだし', '椎茸だし', '干し椎茸だし', 'ただし', '取り出', '取りだ', '引き出', 'ひきだし', '出だし'],
  en: ['is dripping', 'are dripping', 'dripping freely', 'dripping wet', 'stop dripping', 'stops dripping', 'stopped dripping'],
});
extend(REWRITES, {});
Object.assign(REWRITES.es, { 'leche de vaca': 'leche', 'queso de vaca': 'queso', 'mantequilla de vaca': 'mantequilla' });
Object.assign(REWRITES.pt, { 'queijo de vaca': 'queijo', 'leite de vaca': 'leite', 'manteiga de vaca': 'manteiga' });
Object.assign(REWRITES.it, { 'latte di pecora': 'latte', 'formaggio di vacca': 'formaggio', 'latte vaccino': 'latte' });
REWRITES.ja = { ...REWRITES.ja, '牛乳': 'ミルク', '生乳': 'ミルク', '山羊乳': 'ミルク', '羊乳': 'ミルク', '水牛': '' };
REWRITES.ar = { ...REWRITES.ar, 'جبن غنم': 'جبن', 'جبن الغنم': 'جبن', 'ريكوتا الغنم': 'ريكوتا', 'حليب الغنم': 'حليب', 'حليب البقر': 'حليب',
  'حليب بقري': 'حليب', 'بقري أو ماعزي': ' ', 'بيض بط': 'بيض' };
Object.assign(REWRITES.es, { 'queso fresco de vaca': 'queso fresco' });
Object.assign(REWRITES.pt, { 'queijo fresco de vaca': 'queijo fresco' });
Object.assign(REWRITES.it, { 'ricotta di pecora': 'ricotta' });
REWRITES.hi = { ...REWRITES.hi, 'गाय या': ' ', 'गाय का पनीर': 'पनीर', 'गाय या बकरी का दूध': 'दूध', 'गाय या बकरी के दूध': 'दूध', 'गाय का दूध': 'दूध', 'गाय के दूध': 'दूध', 'गाय का घी': 'घी', 'गाय के घी': 'घी' };
REWRITES.tr = { ...REWRITES.tr, 'bıldırcın yumurta*': 'yumurta', 'inek sütü': 'süt', 'inek peyniri': 'peynir' };
REWRITES.ru = { ...REWRITES.ru, 'коровьего молока': 'молока', 'коровье молоко': 'молоко', 'козьего молока': 'молока', 'козий сыр': 'сыр', 'козьего сыра': 'сыра', 'овечьего сыра': 'сыра', 'овечий сыр': 'сыр' };

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const alt = (t, plural, lc) => {
  const f = foldFor(lc, t);
  return f.includes('*') ? esc(f).replace(/\\\*/g, '[\\p{L}\\p{M}]*') : esc(f) + (plural ? '(?:s|es)?' : '');
};
// Unicode-aware whole-word matching (JS \b is ASCII-only and fails on "vită").
export function wordRe(terms, plural = false, lc = 'en') {
  const alts = [...terms].sort((a, b) => b.length - a.length).map(t => alt(t, plural, lc));
  if (SUBSTRING_LOCALES.has(lc)) return new RegExp(`(${alts.join('|')})`, 'iu');
  return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(${alts.join('|')})(?![\\p{L}\\p{M}\\p{N}])`, 'iu');
}

export const LOCALES = [...new Set([...Object.keys(FLESH), ...Object.keys(ANIMAL_PRODUCT), ...Object.keys(AMBIGUOUS)])];
const RE = { flesh: {}, animalProduct: {}, ambiguous: {}, trap: {}, rewrite: {} };
for (const [lc, t] of Object.entries(FLESH)) RE.flesh[lc] = wordRe(t, lc === 'en', lc);
for (const [lc, t] of Object.entries(ANIMAL_PRODUCT)) RE.animalProduct[lc] = wordRe(t, lc === 'en', lc);
for (const [lc, t] of Object.entries(AMBIGUOUS)) RE.ambiguous[lc] = wordRe(t, lc === 'en', lc);
for (const [lc, t] of Object.entries(TRAPS)) RE.trap[lc] = wordRe(t, false, lc);
for (const [lc, m] of Object.entries(REWRITES)) RE.rewrite[lc] = Object.entries(m).map(([from, to]) => [wordRe([from], false, lc), foldFor(lc, to)]);

// Fold, apply rewrites, delete traps.
export function normalizeLine(line, lc = 'en') {
  let s = foldFor(lc, line);
  for (const [re, to] of RE.rewrite[lc] || []) s = s.replace(new RegExp(re.source, 'giu'), to);
  const trap = RE.trap[lc];
  if (trap) { const g = new RegExp(trap.source, 'giu'); let prev; do { prev = s; s = s.replace(g, ' '); } while (s !== prev); }
  return s;
}

// One line in one locale → { flesh, animalProduct, ambiguous } (matched term or null).
export function classifyLine(line, lc = 'en') {
  const s = normalizeLine(line, lc);
  const m = re => (re ? (re.exec(s) || [])[1] : null) || null;
  const flesh = m(RE.flesh[lc]);
  return { flesh, animalProduct: m(RE.animalProduct[lc]), ambiguous: flesh ? null : m(RE.ambiguous[lc]) };
}

// Same ingredient index across every locale with a vocabulary → { flesh:{lc:term}, animalProduct:{…}, ambiguous:{…} }.
export function classifyIndex(recipe, i) {
  const out = { flesh: {}, animalProduct: {}, ambiguous: {} };
  for (const lc of LOCALES) {
    const line = recipe.ingredients?.[lc]?.[i];
    if (line == null) continue;
    const c = classifyLine(line, lc);
    for (const k of Object.keys(out)) if (c[k]) out[k][lc] = c[k];
  }
  if (Object.keys(out.flesh).length) out.ambiguous = {};
  return out;
}
