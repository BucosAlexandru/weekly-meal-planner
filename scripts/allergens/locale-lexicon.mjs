// SF-009 (review-1 repair) — allergen terms in the 13 non-English locales, for
// the cross-locale consistency check: if a locale names allergen X on an
// ingredient line where the English line has no X signal, an ABSENT decision
// for X is refused until the translation is fixed or the ingredient checked.
// Deliberately broad: a false hit only blocks a verification, a miss could
// let a wrong "absent" through. Matching: whole words with "*" stems; a
// leading "~" matches inside words (German compounds: Schlagsahne, Nudelwasser);
// zh / ja / ko always match inside text; ar allows the clitics و ب ل + ال.
// Untranslated English words left in non-Latin locales (hi "oyster sauce",
// ko "mussels") are caught by also running the English SF-004 rules there.
// `mask` removes phrases that are not the allergen under Annex II (coconut
// milk, nutmeg, pine nuts, rice noodles, ginger paste …).
// Recall and conflict counts on the corpus: tests/allergens/sf009-locale-lexicon.test.mjs.
import { foldFor } from '../audit/diet-vocabulary.mjs';
import { preclassifyAllergens } from '../../public/js/diet-filter.js';

export const SUBSTRING = new Set(['zh', 'ja', 'ko']);
const NON_LATIN = new Set(['ru', 'ar', 'hi', 'zh', 'ja', 'ko']);

export const LEXICON = {
  gluten: {
    ro: ['grâu', 'făin*', 'pâin*', 'paste', 'spaghete', 'tăiței', 'cușcuș', 'bulgur', 'griș', 'orz', 'secară', 'ovăz', 'pesmet', 'sos de soia', 'bere', 'aluat*', 'foietaj', 'lasagna', 'tagliatelle', 'macaroane', 'lipi*', 'tortilla*', 'pita'],
    es: ['trigo', 'harina*', 'pan', 'panes', 'pasta', 'espagueti*', 'fideo*', 'cuscús', 'bulgur', 'sémola', 'cebada', 'centeno', 'avena', 'pan rallado', 'salsa de soja', 'cerveza', 'masa', 'tortilla*', 'lasaña', 'macarrones', 'pita'],
    fr: ['blé', 'farine*', 'pain*', 'pâtes', 'spaghetti*', 'nouilles', 'couscous', 'boulgour', 'semoule', 'orge', 'seigle', 'avoine', 'chapelure', 'sauce soja', 'bière', 'pâte*', 'lasagne*', 'tortilla*', 'pita'],
    de: ['~weizen', '~mehl', '~brot', '~nudel', '~teig', '~gerste', '~roggen', '~hafer', '~grieß', '~semmel', '~paniermehl', 'spaghetti', 'couscous', 'bulgur', 'sojasauce', 'sojasoße', 'bier', 'biere', 'biers', '~bierteig', 'lasagne*', 'tortilla*', 'pita*'],
    pt: ['trigo', 'farinha*', 'pão', 'pães', 'massa*', 'esparguete', 'espaguete', 'macarrão', 'cuscuz', 'bulgur', 'sêmola', 'semolina', 'cevada', 'centeio', 'aveia', 'pão ralado', 'molho de soja', 'cerveja', 'lasanha', 'tortilha*', 'pita'],
    it: ['grano', 'frumento', 'farina*', 'pane', 'pasta', 'spaghetti', 'tagliatelle', 'couscous', 'bulgur', 'semola', 'orzo', 'segale', 'avena', 'pangrattato', 'salsa di soia', 'birra', 'lasagne', 'tortilla*', 'pita', 'sfoglia'],
    ru: ['пшениц*', 'мук*', 'хлеб*', 'макарон*', 'спагетти', 'лапш*', 'кускус', 'булгур', 'манк*', 'ячмен*', 'ржан*', 'овс*', 'овсян*', 'сухар*', 'панировоч*', 'соевый соус', 'соевого соуса', 'пив*', 'тест*', 'лаваш*', 'тортиль*', 'пит*', 'лазань*'],
    tr: ['buğday*', 'un', 'unu', 'ekmek*', 'makarna*', 'spagetti', 'erişte*', 'kuskus', 'bulgur', 'irmik', 'arpa', 'çavdar', 'yulaf', 'galeta', 'soya sosu', 'bira', 'hamur*', 'yufka', 'lavaş', 'tortilla*', 'pide', 'lazanya'],
    ar: ['قمح', 'دقيق', 'طحين', 'خبز', 'معكرونة', 'مكرونة', 'باستا', 'سباغيتي', 'سباجيتي', 'نودلز', 'شعيرية', 'كسكس', 'برغل', 'سميد', 'شعير', 'شوفان', 'صلصة الصويا', 'صويا صوص', 'بيرة', 'عجين', 'عجينة', 'لازانيا', 'تورتيلا'],
    hi: ['गेहूं', 'गेहूँ', 'आटा', 'आटे', 'मैदा', 'मैदे', 'ब्रेड', 'रोटी', 'पास्ता', 'नूडल्स', 'नूडल', 'सूजी', 'रवा', 'जौ', 'जई', 'ओट्स', 'सोया सॉस', 'बीयर', 'टॉर्टिला', 'पिटा', 'स्पेगेटी', 'स्पैगेटी', 'पेस्ट्री', 'माल्ट', 'लज़ान्या'],
    zh: ['小麦', '面粉', '麵粉', '面包', '麵包', '面条', '麵條', '意大利面', '意面', '通心粉', '古斯米', '库斯库斯', '粗麦', '大麦', '燕麦', '黑麦', '面包糠', '面包屑', '酱油', '生抽', '老抽', '啤酒', '面皮', '饺子皮', '馄饨皮', '面团', '饼', '卷饼', '千层面', '乌冬'],
    ja: ['小麦', '薄力粉', '強力粉', '中力粉', 'パン', 'パスタ', 'スパゲッティ', 'スパゲティ', 'うどん', 'そば', '麺', 'クスクス', 'ブルグル', 'セモリナ', '大麦', 'オーツ', 'ライ麦', 'パン粉', '醤油', 'しょうゆ', 'しょう油', 'ビール', '生地', 'トルティーヤ', 'ラザニア', 'ピタ'],
    ko: ['밀가루', '통밀', '중력분', '박력분', '강력분', '페이스트리', '몰트', '빵', '파스타', '스파게티', '국수', '라면', '소면', '우동', '쿠스쿠스', '불구르', '세몰리나', '보리', '귀리', '오트', '호밀', '빵가루', '간장', '맥주', '반죽', '토르티야', '라자냐', '피타', '만두피'],
  },
  crustaceans: {
    ro: ['crevet*', 'creveț*', 'creveţ*', 'rac', 'raci', 'homar*', 'langust*', 'crab*'],
    es: ['gamba*', 'camarón*', 'camarones', 'langostino*', 'cangrejo*', 'langosta*', 'cigala*'],
    fr: ['crevette*', 'crabe*', 'homard*', 'langoustine*', 'écrevisse*', 'langouste*'],
    de: ['~garnele', '~krabbe', '~hummer', '~languste', '~krebs', '~shrimp', 'scampi', 'crevette*'],
    pt: ['camarão', 'camarões', 'caranguejo*', 'lagosta*', 'lagostim*', 'gamba*'],
    it: ['gamber*', 'granchi*', 'aragost*', 'astice', 'scampi', 'mazzancoll*'],
    ru: ['кревет*', 'краб*', 'омар*', 'лангуст*', 'рак', 'раки', 'раков'],
    tr: ['karides*', 'yengeç*', 'ıstakoz*', 'kerevit*'],
    ar: ['روبيان', 'جمبري', 'قريدس', 'سلطعون', 'كابوريا', 'سرطان البحر', 'استاكوزا', 'كركند', 'إربيان'],
    hi: ['झींगा', 'झींगे', 'प्रॉन', 'केकड़ा', 'केकड़े', 'लॉब्स्टर', 'श्रिम्प'],
    zh: ['虾', '蝦', '蟹', '龙虾', '小龙虾', '虾米', '虾酱'],
    ja: ['エビ', 'えび', '海老', 'カニ', '蟹', 'ロブスター', 'ザリガニ', 'シュリンプ'],
    ko: ['새우', '꽃게', '대게', '게살', '크랩', '랍스터', '바닷가재', '가재', '새우젓'],
  },
  eggs: {
    ro: ['ou', 'ouă', 'oua', 'gălbenuș*', 'albuș*', 'maionez*'],
    es: ['huevo*', 'yema*', 'clara*', 'mayonesa'],
    fr: ['œuf*', 'oeuf*', "jaune* d'œuf*", "jaune* d'oeuf*", 'mayonnaise'],
    de: ['ei', 'eier', 'eiern', '~eigelb', '~eiweiß', '~eiklar', '~mayonnaise'],
    pt: ['ovo*', 'gema*', 'clara*', 'maionese'],
    it: ['uov*', 'tuorl*', 'albume', 'maionese'],
    ru: ['яйц*', 'яйко', 'яиц', 'желток*', 'желтк*', 'белк*', 'майонез*'],
    tr: ['yumurta*', 'mayonez'],
    ar: ['بيض', 'بيضة', 'بيضات', 'بيضتان', 'بيضتين', 'صفار', 'مايونيز', 'مايونيزا', 'بريوش'],
    hi: ['अंडा', 'अंडे', 'अंडों', 'अण्डा', 'मेयोनेज़', 'मेयोनीज़', 'जर्दी'],
    zh: ['蛋', '美乃滋', '蛋黄酱'],
    ja: ['卵', 'たまご', '玉子', '卵黄', '卵白', 'マヨネーズ'],
    ko: ['달걀', '계란', '노른자', '흰자', '마요네즈'],
  },
  fish: {
    ro: ['pește', 'pești', 'peşte', 'ton', 'somon', 'cod', 'hamsi*', 'sardin*', 'macrou', 'păstrăv', 'icre', 'anșoa', 'merluciu', 'biban', 'crap'],
    es: ['pescado*', 'pez', 'atún', 'salmón', 'bacalao', 'anchoa*', 'boquer*', 'sardina*', 'caballa', 'trucha', 'merluza', 'bonito', 'lubina', 'dorada'],
    fr: ['poisson*', 'nuoc*', 'thon', 'saumon', 'cabillaud', 'morue', 'anchois', 'sardine*', 'maquereau', 'truite', 'colin', 'merlu', 'bonite', 'bar', 'dorade'],
    de: ['~fisch', '~lachs', '~kabeljau', '~dorsch', '~sardell', '~sardine', '~makrele', '~forelle', '~hering', '~seehecht', 'bonito', '~barsch', '~karpfen', '~heilbutt', '~seezunge', '~tilapia', '~schnapper'],
    pt: ['peixe*', 'atum', 'salmão', 'bacalhau', 'anchova*', 'sardinha*', 'cavala', 'truta', 'pescada', 'robalo', 'dourada'],
    it: ['pesce', 'pesci', 'tonno', 'salmone', 'merluzzo', 'baccalà', 'acciug*', 'alic*', 'sardin*', 'sgombro', 'trota', 'colatura', 'branzino', 'orata', 'spigola'],
    ru: ['рыб*', 'тунец*', 'тунц*', 'лосос*', 'сёмг*', 'семг*', 'треск*', 'анчоус*', 'сардин*', 'скумбри*', 'форел*', 'сельдь', 'селёдк*', 'селедк*', 'карп*', 'судак*', 'окун*'],
    tr: ['balık*', 'balığ*', 'ton', 'somon', 'morina', 'hamsi', 'sardalya', 'uskumru', 'alabalık', 'levrek', 'çipura', 'palamut'],
    ar: ['سمك', 'أسماك', 'تونة', 'تونا', 'سلمون', 'سالمون', 'أنشوجة', 'أنشوفة', 'سردين', 'ماكريل', 'صلصة السمك', 'بكلاه', 'قاروص', 'دنيس'],
    hi: ['मछली', 'मछलियों', 'टूना', 'सैल्मन', 'सालमन', 'सामन', 'फिश', 'फ़िश', 'एंचोवी', 'सार्डिन', 'कॉड', 'हैडॉक', 'तिलापिया'],
    zh: ['鱼', '魚', '金枪鱼', '三文鱼', '鲑', '鳕', '凤尾鱼', '沙丁', '鲭', '鳟', '鱼露', '鲣', '木鱼花'],
    ja: ['魚', 'ツナ', 'まぐろ', 'マグロ', 'サーモン', '鮭', 'さけ', 'タラ', '鱈', 'アンチョビ', 'イワシ', 'いわし', 'サバ', 'さば', 'マス', '魚醤', 'ナンプラー', 'かつお', '鰹', '煮干し', 'ちりめん'],
    ko: ['생선', '물고기', '피쉬', '피시', '청어', '참치', '연어', '대구', '멸치', '정어리', '고등어', '송어', '액젓', '가다랑어', '가쓰오', '명태', '황태', '농어'],
  },
  peanuts: {
    ro: ['arahide', 'arahid*', 'alune'], es: ['cacahuete*', 'cacahuate*', 'maní'], fr: ['cacahuète*', 'cacahouète*', 'arachide*'],
    de: ['~erdnuss', '~erdnüss'], pt: ['amendoim*', 'amendoin*'], it: ['arachid*', 'nocciolin*'], ru: ['арахис*'], tr: ['yer fıstığı', 'yerfıstığı', 'fıstık*'],
    ar: ['فول سوداني', 'الفول السوداني', 'فستق العبيد'], hi: ['मूंगफली', 'मूँगफली', 'पीनट'], zh: ['花生'], ja: ['ピーナッツ', '落花生', '南京豆'], ko: ['땅콩', '피넛'],
  },
  soybeans: {
    ro: ['soia', 'tofu', 'edamame', 'miso'], es: ['soja', 'tofu', 'edamame', 'miso'], fr: ['soja', 'tofu', 'edamame', 'miso'],
    de: ['~soja', 'tofu', 'edamame', 'miso'], pt: ['soja', 'tofu', 'edamame', 'missô', 'miso'], it: ['soia', 'tofu', 'edamame', 'miso'],
    ru: ['соев*', 'соя', 'сои', 'тофу', 'эдамам*', 'мисо'], tr: ['soya*', 'tofu', 'edamame', 'miso'],
    ar: ['صويا', 'توفو', 'ميسو', 'إيدامامي'], hi: ['सोया', 'टोफू', 'मिसो', 'एडामामे'],
    zh: ['大豆', '黄豆', '豆腐', '毛豆', '味噌', '酱油', '生抽', '老抽', '豆瓣', '豆浆', '腐竹', '豆豉', '黄豆酱'],
    ja: ['大豆', '豆腐', '枝豆', '味噌', 'みそ', '醤油', 'しょうゆ', 'しょう油', '納豆', '豆乳', '油揚げ', '厚揚げ'],
    ko: ['대두', '콩', '두부', '된장', '간장', '고추장', '청국장', '두유', '에다마메', '쌈장'],
  },
  milk: {
    ro: ['lapte', 'unt', 'brânz*', 'branz*', 'cașcaval', 'caşcaval', 'telemea', 'smântân*', 'frișcă', 'iaurt', 'chefir', 'parmezan', 'mozzarella', 'ricotta', 'mascarpone', 'ghee', 'zer', 'cremă', 'urdă', 'feta', 'halloumi', 'pecorino'],
    es: ['leche', 'mantequilla', 'queso*', 'yogur*', 'nata', 'crema', 'requesón', 'suero', 'parmesano', 'mozzarella', 'ricotta', 'mascarpone', 'feta', 'ghee', 'pecorino'],
    fr: ['lait', 'beurre', 'fromage*', 'yaourt*', 'crème', 'parmesan', 'gruyère', 'mozzarella', 'ricotta', 'mascarpone', 'feta', 'comté', 'emmental', 'ghee', 'babeurre', 'pecorino'],
    de: ['~milch', '~butter', '~käse', '~joghurt', '~sahne', '~quark', '~schmand', '~rahm', '~parmesan', '~parmigiano', '~pecorino', '~grana', '~gorgonzola', 'mozzarella', 'ricotta', 'mascarpone', 'feta', 'ghee', '~molke'],
    pt: ['leite', 'manteiga', 'queijo*', 'iogurte', 'natas', 'nata', 'requeijão', 'creme de leite', 'parmesão', 'mozzarella', 'muçarela', 'ricota', 'mascarpone', 'feta', 'ghee', 'soro de leite', 'pecorino'],
    it: ['latte', 'burro', 'formaggi*', 'parmigiano', 'pecorino', 'mozzarella', 'ricotta', 'panna', 'yogurt', 'mascarpone', 'grana', 'feta', 'ghee', 'besciamella', 'stracchino', 'gorgonzola'],
    ru: ['молок*', 'молоч*', 'сливочн*', 'сыр', 'сыра', 'сыру', 'сыром', 'сыры', 'творог*', 'сметан*', 'сливк*', 'сливок', 'сливками', 'сливкам', 'кефир*', 'йогурт*', 'брынз*', 'пармезан*', 'пекорино', 'пармиджано', 'грана', 'горгонзол*', 'эмментал*', 'грюйер*', 'моцарелл*', 'рикотт*', 'маскарпоне', 'топлён*', 'гхи', 'фет*', 'ряженк*'],
    tr: ['süt', 'sütü', 'tereyağ*', 'peynir*', 'yoğurt*', 'krema*', 'kaymak', 'labne', 'lor', 'parmesan', 'mozzarella', 'kaşar', 'ayran'],
    ar: ['حليب', 'لبن', 'زبدة', 'جبن', 'جبنة', 'قشطة', 'كريمة', 'زبادي', 'سمن', 'لبنة', 'بارميزان', 'موزاريلا', 'ريكوتا', 'حلوم'],
    hi: ['दूध', 'मक्खन', 'पनीर', 'चीज़', 'चीज', 'दही', 'क्रीम', 'मलाई', 'घी', 'खोया', 'छाछ', 'परमेसन', 'मोज़रेला'],
    zh: ['牛奶', '奶', '黄油', '奶油', '奶酪', '芝士', '起司', '酸奶', '炼乳', '酥油', '乳', '马苏里拉', '帕玛森'],
    ja: ['牛乳', 'ミルク', 'バター', 'チーズ', 'ヨーグルト', '生クリーム', 'クリーム', 'ギー', '乳', 'モッツァレラ', 'パルメザン', 'リコッタ', 'マスカルポーネ'],
    ko: ['우유', '버터', '치즈', '요거트', '요구르트', '크림', '연유', '모차렐라', '파르메산', '리코타', '마스카포네'],
  },
  nuts: {
    ro: ['migdal*', 'alun*', 'nuc*', 'caju', 'fistic*', 'pecan', 'macadamia', 'nuci'],
    es: ['almendra*', 'avellana*', 'nuez', 'nueces', 'anacardo*', 'pistacho*', 'pacana*', 'macadamia'],
    fr: ['amande*', 'noisette*', 'noix', 'cajou', 'pistache*', 'pécan*', 'macadamia', 'praliné'],
    de: ['~mandel', '~haselnuss', '~haselnüss', '~walnuss', '~walnüss', '~cashew', '~pistazie', '~pekannuss', '~macadamia', 'nuss', 'nüsse', '~marzipan'],
    pt: ['amêndoa*', 'avelã*', 'noz', 'nozes', 'caju', 'pistáci*', 'pecã', 'macadâmia', 'macadamia'],
    it: ['mandorl*', 'nocciol*', 'noce', 'noci', 'anacard*', 'pistacchi*', 'pecan', 'macadamia', 'marzapane'],
    ru: ['миндал*', 'фундук*', 'орех*', 'кешью', 'фисташ*', 'пекан*', 'макадами*', 'марципан*'],
    tr: ['badem*', 'fındık*', 'ceviz*', 'kaju', 'antep fıstığı', 'şam fıstığı', 'pekan', 'makadamya'],
    ar: ['لوز', 'بندق', 'جوز', 'كاجو', 'فستق', 'بيكان', 'مكاديميا'],
    hi: ['बादाम', 'अखरोट', 'काजू', 'पिस्ता', 'हेज़लनट', 'मेवा', 'मेवे'],
    zh: ['杏仁', '榛子', '核桃', '腰果', '开心果', '碧根果', '夏威夷果', '坚果', '果仁'],
    ja: ['アーモンド', 'ヘーゼルナッツ', 'くるみ', 'クルミ', '胡桃', 'カシューナッツ', 'カシュー', 'ピスタチオ', 'ピーカン', 'ペカン', 'マカダミア', 'ナッツ'],
    ko: ['아몬드', '헤이즐넛', '호두', '캐슈', '피스타치오', '피칸', '마카다미아', '견과'],
  },
  celery: {
    ro: ['țelin*', 'ţelin*', 'telin*'], es: ['apio'], fr: ['céleri*'], de: ['~sellerie'], pt: ['aipo', 'salsão'],
    it: ['sedano'], ru: ['сельдер*'], tr: ['kereviz*'], ar: ['كرفس'], hi: ['सेलेरी', 'सेलरी', 'सेलेरियाक', 'अजवाइन'], zh: ['芹菜', '西芹', '芹菜籽', '块根芹', '根芹'], ja: ['セロリ', 'セルリアック'], ko: ['셀러리', '샐러리'],
  },
  mustard: {
    ro: ['muștar*', 'muştar*', 'mustar*'], es: ['mostaza'], fr: ['moutarde'], de: ['~senf'], pt: ['mostarda'], it: ['senape', 'mostarda'], ru: ['горчиц*', 'горчичн*'],
    tr: ['hardal*'], ar: ['خردل', 'مسطردة', 'مستردة'], hi: ['सरसों', 'राई'], zh: ['芥末', '芥菜', '芥籽'], ja: ['マスタード', 'からし', '辛子', '芥子'], ko: ['머스타드', '겨자', '머스터드'],
  },
  sesame: {
    ro: ['susan', 'tahini'], es: ['sésamo', 'ajonjolí', 'tahini', 'tahín'], fr: ['sésame', 'tahini', 'tahin'], de: ['~sesam', '~tahin'],
    pt: ['gergelim', 'sésamo', 'tahine', 'tahini'], it: ['sesamo', 'tahina', 'tahini'], ru: ['кунжут*', 'тахин*'], tr: ['susam*', 'tahin*'],
    ar: ['سمسم', 'طحينة', 'طحينية'], hi: ['तिल', 'ताहिनी'], zh: ['芝麻', '麻油', '麻酱'], ja: ['ごま', 'ゴマ', '胡麻'], ko: ['참깨', '참기름', '깨소금', '통깨'],
  },
  sulphites: {
    ro: ['vin', 'vinul', 'oțet', 'oţet', 'stafide'], es: ['vino', 'vinagre', 'pasas'], fr: ['vin', 'vinaigre', 'raisins secs'], de: ['~wein', '~essig', '~rosine'],
    pt: ['vinho', 'vinagre', 'passas'], it: ['vino', 'aceto', 'uvetta', 'uva passa'], ru: ['вин*', 'уксус*', 'изюм*', 'херес*'], tr: ['şarap*', 'sirke*', 'kuru üzüm'],
    ar: ['نبيذ', 'خل', 'زبيب'], hi: ['वाइन', 'सिरका', 'किशमिश'], zh: ['葡萄酒', '料酒', '黄酒', '醋', '葡萄干', '绍兴酒', '米酒'],
    ja: ['ワイン', '酢', 'みりん', '日本酒', 'レーズン'], ko: ['와인', '식초', '맛술', '미림', '청주', '건포도'],
  },
  lupin: {
    ro: ['lupin*'], es: ['altramuz*', 'lupino*'], fr: ['lupin*'], de: ['~lupine'], pt: ['tremoço*'], it: ['lupin*'], ru: ['люпин*'], tr: ['acı bakla', 'lüpen'],
    ar: ['ترمس'], hi: ['ल्यूपिन'], zh: ['羽扇豆'], ja: ['ルピナス', 'ルーピン'], ko: ['루핀'],
  },
  molluscs: {
    ro: ['midi*', 'scoic*', 'stridi*', 'calmar*', 'sepi*', 'caracati*', 'melc*'],
    es: ['mejillón*', 'mejillones', 'almeja*', 'ostra*', 'vieira*', 'calamar*', 'sepia', 'pulpo*', 'caracol*'],
    fr: ['moule*', 'palourde*', 'huître*', 'saint-jacques', 'calmar*', 'encornet*', 'seiche*', 'poulpe*', 'escargot*', 'coque*'],
    de: ['~muschel', '~auster', '~tintenfisch', '~kalmar', '~oktopus', '~schnecke'],
    pt: ['mexilh*', 'amêijoa*', 'ostra*', 'vieira*', 'lula*', 'choco*', 'polvo*', 'caracol*'],
    it: ['cozz*', 'vongol*', 'ostric*', 'capesant*', 'calamar*', 'seppi*', 'polp*', 'lumac*', 'moscardin*'],
    ru: ['мид*', 'устриц*', 'устричн*', 'гребеш*', 'кальмар*', 'каракатиц*', 'осьминог*', 'улитк*', 'моллюск*', 'вонгол*'],
    tr: ['midye*', 'istiridye*', 'tarak', 'kalamar*', 'mürekkep balığı', 'ahtapot*', 'salyangoz*'],
    ar: ['بلح البحر', 'محار', 'اسقلوب', 'إسقلوب', 'حبار', 'كاليماري', 'أخطبوط', 'حلزون', 'صدف'],
    hi: ['सीप', 'स्क्विड', 'ऑक्टोपस', 'घोंघा', 'मसल्स', 'कैलामारी', 'क्लैम', 'ऑयस्टर'],
    zh: ['贻贝', '青口', '蛤', '蚝', '牡蛎', '扇贝', '鱿鱼', '墨鱼', '章鱼', '蜗牛', '蚬', '螺'],
    ja: ['ムール貝', '貝', 'あさり', 'アサリ', '牡蠣', 'カキ', 'ホタテ', 'イカ', 'タコ', 'エスカルゴ', 'オイスターソース'],
    ko: ['홍합', '조개', '바지락', '굴', '가리비', '오징어', '문어', '낙지', '달팽이', '굴소스', '쭈꾸미', '주꾸미'],
  },
};

// Phrases removed before matching (not the allergen under Annex II, or the
// same masked ingredient as in the English rules). "*" = rest of a word.
export const MASK = {
  nuts: {
    ro: ['nucă de cocos', 'nuca de cocos', 'nucșoară', 'nucsoara', 'muguri de pin', 'nuci de pin', 'cocos'], es: ['nuez moscada', 'coco', 'piñones', 'piñón'], fr: ['noix de coco', 'noix de muscade', 'muscade', 'pignons', 'pignon'],
    de: ['~kokosnuss', '~muskatnuss', '~pinienkern', '~erdnuss', '~erdnüss'], pt: ['noz-moscada', 'noz moscada', 'coco', 'pinhões', 'pinhão'], it: ['noce moscata', 'noce di cocco', 'pinoli', 'nocciolina', 'noccioline'],
    ru: ['мускатн* орех*', 'кокосов* орех*', 'кедров* орех*', 'земляной орех', 'земляных орехов'], tr: ['hindistan cevizi', 'hindistancevizi', 'muskat', 'çam fıstığı'], ar: ['جوز الهند', 'جوزة الطيب', 'جوز الطيب', 'صنوبر'],
    hi: ['नारियल', 'जायफल', 'चिलगोज़ा'], zh: ['椰', '松子', '花生'], ja: ['ココナッツ', 'ナツメグ', '松の実', 'ピーナッツ'], ko: ['코코넛', '육두구', '잣', '땅콩'],
  },
  milk: {
    ro: ['lapte de cocos', 'unt de arahide', 'lapte de migdale', 'lapte de soia', 'lapte de ovăz', 'unt de cacao'], es: ['leche de coco', 'crema de coco', 'leche de almendras', 'leche de soja', 'mantequilla de cacahuete', 'manteca de cacao'],
    fr: ['lait de coco', 'crème de coco', "lait d'amande", 'lait de soja', 'beurre de cacahuète', 'crème de marrons', 'beurre de cacao'], de: ['~kokosmilch', '~kokoscreme', '~mandelmilch', '~sojamilch', '~erdnussbutter', '~butterbohne', '~kakaobutter', '~butternut'],
    pt: ['leite de coco', 'creme de coco', 'leite de amêndoa', 'leite de soja', 'manteiga de amendoim', 'manteiga de cacau'], it: ['latte di cocco', 'crema di cocco', 'latte di mandorla', 'latte di soia', 'burro di arachidi', 'burro di cacao'],
    ru: ['кокосов* молок*', 'кокосов* сливк*', 'миндальн* молок*', 'соев* молок*', 'арахисов* паст*', 'арахисов* масл*'], tr: ['hindistan cevizi sütü', 'hindistancevizi sütü', 'hindistan cevizi kreması', 'badem sütü', 'soya sütü', 'fıstık ezmesi'],
    ar: ['حليب جوز الهند', 'كريمة جوز الهند', 'حليب اللوز', 'حليب الصويا', 'زبدة الفول السوداني', 'زبدة فول سوداني', 'زبدة الفستق'],
    hi: ['नारियल का दूध', 'नारियल दूध', 'बादाम दूध', 'सोया दूध', 'पीनट बटर'], zh: ['椰奶', '椰浆', '杏仁奶', '豆浆', '花生酱'], ja: ['ココナッツミルク', 'ココナッツクリーム', 'アーモンドミルク', '豆乳', 'ピーナッツバター'],
    ko: ['코코넛 밀크', '코코넛밀크', '아몬드 우유', '두유', '땅콩버터', '땅콩 버터'],
  },
  soybeans: {
    ko: ['강낭콩', '완두콩', '병아리콩', '렌틸콩', '팥', '녹두', '검은 콩', '검은콩', '검정콩', '땅콩', '작두콩', '숙주'],
    es: ['brotes de soja', 'germinados de soja'], fr: ['germes de soja', 'pousses de soja'], it: ['germogli di soia'], pt: ['brotos de soja', 'rebentos de soja'],
    ro: ['muguri de soia', 'germeni de soia'], de: ['~sojasprosse'], ru: ['ростк* сои', 'пророщенн* со*'], tr: ['soya filizi'],
  },
  molluscs: { ja: ['貝割れ', 'かいわれ'], zh: ['螺丝粉'], ru: ['вешенк*'], ko: ['느타리'] },
  fish: { ja: ['マスタード', 'マスール', 'マスカルポーネ', 'クリスマス', 'マッシュ'] },
  mustard: { ja: ['唐辛子', 'とうがらし'], zh: ['芥兰'], hi: ['फ्राई', 'ड्राई'] },
  gluten: {
    es: ['pasta de *', "pasta d'*", 'tortillas de maíz', 'tortilla de maíz', 'fideos de arroz', 'fideos planos de arroz', 'fideos de cristal', 'harinos*'], fr: ['pâte de *', "pâte d'*", 'tortillas de maïs', 'nouilles de riz', 'nouilles plates de riz', 'vermicelles de riz', 'farineu*'],
    it: ['pasta di *', "pasta d'*", 'pasta soda', 'pasta gialla', 'pasta bianca', 'pasta chipotle', 'tortillas di mais', 'spaghetti di riso', 'noodles di riso', 'farinos*'], pt: ['pasta de *', 'macarrão de arroz', 'massa de arroz', 'tortilhas de milho', 'tortilla de milho', 'farinhent*'],
    ro: ['tăiței de orez', 'tăiței lat de orez', 'tăiței lați de orez', 'pastă de *'], de: ['~mehlig', '~reisnudel', '~glasnudel', '~maistortilla'],
    ru: ['рисов* лапш*', 'стеклянн* лапш*', 'кукурузн* тортиль*', 'рисов* мук*', 'кукурузн* мук*', 'нутов* мук*', 'гречнев* мук*'], tr: ['pirinç erişte*', 'mısır tortilla*', 'mısır unu', 'pirinç unu', 'nohut unu'],
    ar: ['طحينة', 'طحينية', 'شعيرية الأرز', 'نودلز الأرز'], hi: ['बेसन', 'राइस नूडल्स', 'कॉर्न टॉर्टिला', 'आटे वाले आलू'], zh: ['米粉', '粉丝', '米饼', '河粉'],
    ja: ['米粉', '春雨', 'ビーフン', 'フライパン', 'パンチェッタ', 'コーントルティーヤ', 'ライスヌードル'], ko: ['쌀국수', '당면', '메밀', '아르보리오', '옥수수 토르티야', '라이스 누들', '밀가루 질감의 감자', '밀가루 감자', '분질 감자'],
  },
};

// SF-011 — documented false-positive corrections (phrase masks only; no term is
// removed). Each group mirrors an English mask or a non-allergen homograph and
// is pinned in tests/allergens/sf011-locale-masks.test.mjs; a masked phrase
// leaves the rest of the line visible, so a real allergen word on the same
// line still hits.
export const SF011_MASKS = {
  gluten: {
    // gluten-free flours / starches (EN masks: rice, corn, chickpea, buckwheat, cassava … flour)
    ro: ['făină de orez', 'făina de orez', 'făină de porumb', 'făină de năut', 'făină de hrișcă', 'făină de manioc', 'făină de tapioca', 'făină de cartofi', 'făină de migdale', 'făină de cocos', 'amidon de porumb', 'masa harina', 'harina p.a.n.', 'tortilla mici din porumb', 'lipii de porumb', 'tăiței rotunzi de orez', 'cartofi făinoși'],
    es: ['harina de arroz', 'harina de maíz', 'harina de maiz', 'harina de garbanzo', 'harina de trigo sarraceno', 'harina de yuca', 'harina de mandioca', 'harina de tapioca', 'harina de almendra', 'harina de coco', 'harina de masa', 'masa harina', 'harina p.a.n.', 'fideos redondos de arroz'],
    fr: ['farine de riz', 'farine de maïs', 'farine de pois chiches', 'farine de sarrasin', 'farine de manioc', 'farine de tapioca', "farine d'amande", 'farine de coco', 'semoule de maïs', 'sucre semoule', 'masa harina', 'harina p.a.n.', 'tortilla de maïs'],
    de: ['~reismehl', '~maismehl', '~kichererbsenmehl', '~buchweizenmehl', '~buchweizen', '~maniokmehl', '~tapiokamehl', '~mandelmehl', '~kokosmehl', '~klebreismehl', '~maisgrieß', '~mais-tortilla', 'masa harina', 'harina p.a.n.'],
    pt: ['farinha de arroz', 'farinha de milho', 'farinha de grão-de-bico', 'farinha de trigo sarraceno', 'farinha de mandioca', 'farinha de tapioca', 'farinha de amêndoa', 'farinha de coco', 'massa de milho', 'tortilha de milho', 'banana-pão', 'masa harina', 'harina p.a.n.'],
    it: ['farina di riso', 'farina di mais', 'farina di ceci', 'farina di grano saraceno', 'farina di manioca', 'farina di tapioca', 'farina di mandorle', 'farina di cocco', 'tortilla di mais', 'a grano lungo', 'masa harina', 'harina p.a.n.'],
    ru: ['муки из клейкого риса', 'мука из клейкого риса', 'мука маниоки', 'муки маниоки'],
    tr: ['cam erişte*', 'manyok unu', 'karabuğday unu'],
    ar: ['دقيق الأرز', 'دقيق الذرة', 'دقيق ذرة', 'دقيق الحمص', 'شعيرية أرز', 'نودلز أرز', 'خبز تورتيلا صغيرة من الذرة', 'صودا الخبز', 'ورق خبز', 'قبل الخبز'],
    hi: ['चावल का आटा', 'चावल के आटे', 'मक्का आटा', 'मक्के का आटा', 'मक्के की रोटी', 'चावल के नूडल्स', 'कुट्टू का आटा'],
    zh: ['玉米面粉', '碱化玉米面粉', '玉米粉', '面粉质'],
    ja: ['米麺', 'そば粉', 'パンダン', 'ペピタス'],
    ko: ['쌀가루', '옥수수가루'],
  },
  sulphites: { de: ['~schwein', '~weinstein'] },       // Schwein (pork), Weinstein (cream of tartar)
  milk: {
    de: ['~granatapfel'],                              // Granatapfel ≠ Grana cheese
    ja: ['クリームピーナッツバター', '腐乳', 'ベルギー', 'マギー'], // peanut butter; fermented bean curd (SF-010); Belgian; Maggi
    zh: ['腐乳'],
  },
  eggs: { es: ['soja clara', 'salga clara', 'sale clara'] }, // "clara" = light / clear, not egg white
  molluscs: {
    fr: ['pour le moule', 'le moule', 'du moule'],      // baking mould
    pt: ['chocolate'],                                 // "choco*" (cuttlefish) ≠ chocolate
    it: ['polpa', 'polpettine', 'polpette'],           // pulp / meatballs ≠ polpo (octopus)
  },
  fish: { zh: ['鱿鱼', '章鱼', '墨鱼'] },               // squid / octopus / cuttlefish are molluscs, not fish
  nuts: { ro: ['nucușoară', 'nucusoara'] },            // nutmeg (variant spelling)
};
// SF-011 review-1 repair — the remaining documented groups (candlenuts, beurre
// noisette, fish roe, cream of tartar, butter beans, butternut, coconut cream,
// compound pastes, glass / rice noodles, gluten-free flours written without an
// article). Generic phrasings that could also mean real pasta ("cocinar la
// pasta", "fideos finos", fr "en pâte" — pâte feuilletée!, it "in pasta" —
// pasta sfoglia!, ar "إلى عجينة" — into a dough) are deliberately NOT masked
// (owner rule 3); only the specific phrasings found on the corpus are.
const SF011_MASKS_R1 = {
  nuts: {
    es: ['nueces kemiri', 'avellanada'], fr: ['noix kemiri', 'beurre noisette', 'coloration noisette', 'plus noisette'], de: ['~kemiri-nüsse'],
    pt: ['nozes kemiri', 'avelanada'], it: ['noci kemiri', 'nocciolata', 'colore nocciola'], ru: ['орех* кемири', 'орехового цвета', 'более ореховой', 'более орехового'],
    tr: ['fındıksı', 'fındık rengine'], ro: ['alunizat'], zh: ['榛子色'], ja: ['ケミリナッツ', 'バターナッツ'], ar: ['جوز هند'],
  },
  eggs: {
    fr: ['œufs de saumon', 'oeufs de saumon', 'œufs de crabe', 'oeufs de crabe'], it: ['uova di salmone', 'uova di granchio'],
    ar: ['بيض سمك', 'بيض السلطعون', 'بيض كاليكس'], ja: ['サーモンの卵', '魚卵'], tr: ['yengeç yumurtası'], hi: ['केकड़े के अंडे'],
  },
  milk: {
    ro: ['cremă de tartru', 'lapte de nucă de cocos', 'smântână de cocos'], fr: ['crème de tartre', 'haricots beurre'], ar: ['كريمة الطرطر', 'فاصوليا الزبدة', 'حليب جوز هند'],
    hi: ['क्रीम ऑफ टार्टर', 'नारियल क्रीम', 'नारियल के दूध'], ja: ['クリームオブタルタル', 'バタービーンズ', 'バターナット'], ko: ['크림 오브 타르타르', '버터빈', '버터넛', '코코넛 크림'],
    es: ['frijoles mantequilla'], pt: ['feijão manteiga', 'natas de coco'], it: ['fagioli di burro'], tr: ['tereyağı fasulyesi', 'tereyağı kabağı'],
    zh: ['黄油豆', '奶油南瓜'], de: ['~butternuss'], ru: ['кокосов* сливок'],
  },
  sulphites: { ru: ['винного камня', 'винный камень'] },
  fish: { ja: ['キャッサバ'] },                         // cassava; "サバ" (mackerel) inside the word
  soybeans: { it: ['spaghetti di soia'] },               // mung-bean glass noodles
  gluten: {
    es: ['pasta tom yum', 'pasta moambe', 'pasta tailandesa', 'pasta concentrada', 'hasta formar una pasta', 'hasta una pasta', 'rallados en una pasta', 'sal en pasta', 'en polvo o pasta',
      'fideos finos de arroz', 'fideos finos de almidón de arroz', 'harina blanca de maíz'],
    fr: ['pâte gingembre-ail', 'pate gingembre-ail', 'pâte tom yum', 'pâte moambe', 'pâte thaïe', 'en pâte fine', 'écrasées en pâte', 'râpés en pâte', 'broyés en pâte', 'en poudre ou en pâte', 'nouilles de verre', 'farine de pois chiche'],
    it: ['pasta tom yum', 'pasta moambe', 'pasta thailandese', 'sale in una pasta', 'grattugiati in una pasta', 'o in pasta', 'formare una pasta', 'spaghetti di soia'],
    pt: ['massa de tomate', 'prik pao', 'macarrão de vidro', 'farinha branca de milho'],
    ro: ['tăiței de sticlă', 'tăiței subțiri de amidon de orez', 'tăiței subțiri de orez', 'tăiței plați de orez', 'făină albă de porumb', 'lipicios'],
    ar: ['ملح إلى عجينة', 'الملح إلى عجينة', 'ماء إلى عجينة', 'مهروسة إلى عجينة', 'مبشورة في عجينة', 'مطحونة إلى عجين', 'عجينة الأتشيوتي', 'عجينة لوز', 'ماسا هارينا', 'دقيق الكسافا', 'نودلز زجاجية', 'شعيرية زجاجية', 'شعيرية رفيعة من نشا الأرز', 'دقيق أرز', 'دقيق حمص'],
    hi: ['मकई का आटा', 'कसावा आटा', 'ग्लास नूडल्स', 'ग्लास नूडल', 'चावल नूडल्स', 'चने का आटा'],
    ja: ['パンカ'],
  },
};
// SF-011 review-2 repair — residuals found by an exhaustive scan of every
// documented group over all 736 recipes (specific phrasings only).
const SF011_MASKS_R2 = {
  gluten: {
    pt: ['farinha de trigo-sarraceno', 'kra pao'], ar: ['دقيق حنطة سوداء', 'حنطة سوداء', 'دقيق ماسا هارينا', 'خبز تورتيا الذرة', 'خبز ذرة (تورتيا)', 'خبز الذرة (تورتيا)', 'لعجينة الذرة'],
    ro: ['tortilla de porumb'], hi: ['मक्के की टॉर्टिला'], it: ['a grano corto'], ja: ['ポッフェルチェスパン', 'エブルスキバーパン'],
  },
  nuts: { ja: ['キャンドルナッツ'] },
  milk: {
    ja: ['バターナッツ'], it: ['a grana media', 'a grana lunga', 'a grana corta', 'a grana rotonda', "burro d'arachidi"], es: ['mantequilla de maní', 'tipo arroz con leche'],
    fr: ['type riz au lait'], de: ['rundkornreis (milchreis)'],
  },
  fish: { es: ['dorada en sartén'], pt: ['dourada numa frigideira'] }, // "dorada/dourada" = browned, not sea bream
  mustard: { de: ['~hülsenfrücht'] },                                    // Hülsenfrüchte (legumes): "senf" inside the word
  soybeans: { ja: ['えびみそ', '蟹味噌'], ru: ['кхао сой'], ko: ['카나리오콩', '콩용', '콩의 혼합'] }, // shrimp paste, crab innards, khao soi, canary beans, "for the beans"
};
for (const [id, byLc] of Object.entries(SF011_MASKS_R2)) {
  SF011_MASKS[id] = SF011_MASKS[id] || {};
  for (const [lc, phrases] of Object.entries(byLc)) SF011_MASKS[id][lc] = [...(SF011_MASKS[id][lc] || []), ...phrases];
}
for (const [id, byLc] of Object.entries(SF011_MASKS_R1)) {
  SF011_MASKS[id] = SF011_MASKS[id] || {};
  for (const [lc, phrases] of Object.entries(byLc)) SF011_MASKS[id][lc] = [...(SF011_MASKS[id][lc] || []), ...phrases];
}
// SF-011 review-3 — pastry / dough names added as gluten TERMS (additive: no
// term removed). A paste mask such as "formare una pasta" removes only the
// phrase; the dough name that follows ("frolla", "brisée", "feuilletée",
// "quebrada", "sablée") is still detected, so a mask cannot hide real pastry.
export const SF011_TERMS = {
  gluten: {
    it: ['frolla', 'brisée', 'sfogliat*'], fr: ['feuilleté*', 'brisée', 'sablée', 'sablé'], es: ['quebrada', 'hojaldre', 'brisa'],
    pt: ['folhada', 'quebrada'], de: ['~mürbeteig', '~blätterteig'],
  },
};
for (const [id, byLc] of Object.entries(SF011_TERMS)) {
  for (const [lc, terms] of Object.entries(byLc)) LEXICON[id][lc] = [...(LEXICON[id][lc] || []), ...terms];
}
for (const [id, byLc] of Object.entries(SF011_MASKS)) {
  MASK[id] = MASK[id] || {};
  for (const [lc, phrases] of Object.entries(byLc)) MASK[id][lc] = [...(MASK[id][lc] || []), ...phrases];
}

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const fold = (lc, s) => foldFor(lc, s);
const B = '[\\p{L}\\p{M}\\p{N}]';
const pat = (lc, t) => {
  const f = fold(lc, t.replace(/^~/, ''));
  return f.includes('*') ? esc(f).replace(/\\\*/g, "[\\p{L}\\p{M}']*") : esc(f);
};
function compile(lc, terms) {
  if (!terms || !terms.length) return null;
  const sorted = [...terms].sort((a, b) => b.length - a.length);
  const isSub = t => SUBSTRING.has(lc) || t.startsWith('~');
  const sub = sorted.filter(isSub).map(t => pat(lc, t));
  const word = sorted.filter(t => !isSub(t)).map(t => pat(lc, t));
  const pre = lc === 'ar' ? '(?:[وبل]?(?:ال)?)' : '';
  const parts = [];
  if (word.length) parts.push(`(?<!${B})${pre}(?:${word.join('|')})(?!${B})`);
  if (sub.length) parts.push(`(?:${sub.join('|')})`);
  return new RegExp(`(${parts.join('|')})`, 'giu');
}
const CACHE = new Map();
function rx(kind, id, lc) {
  const k = `${kind}|${id}|${lc}`;
  if (!CACHE.has(k)) CACHE.set(k, compile(lc, (kind === 'mask' ? MASK[id] : LEXICON[id])?.[lc]));
  return CACHE.get(k);
}

// All allergens named in one locale line → { <allergenId>: term }.
export function localeHits(lc, line) {
  const base = fold(lc, line);
  const out = {};
  for (const id of Object.keys(LEXICON)) {
    const re = rx('lex', id, lc);
    if (!re) continue;
    let s = base;
    const m = rx('mask', id, lc);
    if (m) { m.lastIndex = 0; s = s.replace(m, ' '); }
    re.lastIndex = 0;
    const hit = re.exec(s);
    if (hit) out[id] = hit[1];
  }
  if (NON_LATIN.has(lc)) {
    const latin = (String(line).match(/[A-Za-z][A-Za-z' -]*[A-Za-z]/g) || []).join('; ');
    if (latin) {
      const en = preclassifyAllergens({ ingredients: { en: [latin] } }).allergens;
      for (const id of Object.keys(en)) if (!out[id] && en[id].state !== 'UNKNOWN') out[id] = `${en[id].hits[0].term} (untranslated)`;
    }
  }
  return out;
}

// One allergen in one locale line, or null.
export function localeHit(id, lc, line) {
  return localeHits(lc, line)[id] || null;
}
