/* ============================================================
   SHOPPING LIST NORMALIZATION ENGINE
   ============================================================
   Takes a list of raw EN ingredient strings (with quantities,
   prep notes, parenthetical asides) and produces a curated,
   grouped, deduplicated shopping list.

   Output structure:
     [
       { category: 'vegetables', items: [{ name, qty }, ...] },
       { category: 'meat',       items: [...] },
       ...
       { category: 'pantry',     items: [{ name }, ...] }
     ]

   Quantities are summed within a canonical name + unit class.
   Pantry items (salt, pepper, oil, etc.) drop their quantity —
   the assumption is the cook already has them.

   Localization: category headers and canonical names ship in EN
   by default with a RO override map; other locales fall back to
   EN (recognisable as cognates in most European languages).
   ============================================================ */

/* Category id → ordered output position. Lower = appears first. */
const CATEGORY_ORDER = [
  'vegetables', 'meat', 'dairy', 'dry', 'sauces', 'bakery', 'misc', 'pantry'
];

const CATEGORY_LABELS = {
  en: {
    vegetables: 'Vegetables & herbs',
    meat: 'Meat & fish',
    dairy: 'Dairy & eggs',
    dry: 'Dry goods',
    sauces: 'Sauces & oils',
    bakery: 'Bakery',
    misc: 'Miscellaneous',
    pantry: 'Pantry staples',
  },
  ro: {
    vegetables: 'Legume și verdețuri',
    meat: 'Carne și pește',
    dairy: 'Lactate și ouă',
    dry: 'Cereale, paste, leguminoase',
    sauces: 'Sosuri și uleiuri',
    bakery: 'Brutărie',
    misc: 'Diverse',
    pantry: 'Cămară (probabil aveți)',
  },
  es: {
    vegetables: 'Verduras y hierbas', meat: 'Carne y pescado',
    dairy: 'Lácteos y huevos', dry: 'Despensa seca',
    sauces: 'Salsas y aceites', bakery: 'Panadería',
    misc: 'Varios', pantry: 'Despensa básica',
  },
  fr: {
    vegetables: 'Légumes & herbes', meat: 'Viandes & poissons',
    dairy: 'Produits laitiers & œufs', dry: 'Épicerie sèche',
    sauces: 'Sauces & huiles', bakery: 'Boulangerie',
    misc: 'Divers', pantry: 'Garde-manger',
  },
  de: {
    vegetables: 'Gemüse & Kräuter', meat: 'Fleisch & Fisch',
    dairy: 'Milchprodukte & Eier', dry: 'Trockenwaren',
    sauces: 'Saucen & Öle', bakery: 'Backwaren',
    misc: 'Sonstiges', pantry: 'Vorratskammer',
  },
  pt: {
    vegetables: 'Vegetais & ervas', meat: 'Carne & peixe',
    dairy: 'Laticínios & ovos', dry: 'Mercearia seca',
    sauces: 'Molhos & óleos', bakery: 'Padaria',
    misc: 'Diversos', pantry: 'Despensa',
  },
  it: {
    vegetables: 'Verdure & erbe', meat: 'Carne & pesce',
    dairy: 'Latticini & uova', dry: 'Dispensa secca',
    sauces: 'Salse & oli', bakery: 'Panetteria',
    misc: 'Varie', pantry: 'Dispensa di base',
  },
  ru: {
    vegetables: 'Овощи и зелень', meat: 'Мясо и рыба',
    dairy: 'Молочные и яйца', dry: 'Крупы и бакалея',
    sauces: 'Соусы и масла', bakery: 'Хлеб и выпечка',
    misc: 'Прочее', pantry: 'Кладовая (обычно есть)',
  },
  ar: {
    vegetables: 'خضروات وأعشاب', meat: 'لحوم وأسماك',
    dairy: 'ألبان وبيض', dry: 'حبوب ومعكرونة',
    sauces: 'صلصات وزيوت', bakery: 'مخبوزات',
    misc: 'متفرقات', pantry: 'مونة المنزل',
  },
  zh: {
    vegetables: '蔬菜与香草', meat: '肉类与海鲜',
    dairy: '乳制品与鸡蛋', dry: '干货与豆类',
    sauces: '酱料与油', bakery: '烘焙',
    misc: '其他', pantry: '常备调料',
  },
  ja: {
    vegetables: '野菜とハーブ', meat: '肉と魚',
    dairy: '乳製品と卵', dry: '乾物と穀物',
    sauces: 'ソースと油', bakery: 'パン類',
    misc: 'その他', pantry: '常備品',
  },
  hi: {
    vegetables: 'सब्ज़ियाँ और हर्ब्स', meat: 'मांस और मछली',
    dairy: 'डेयरी और अंडे', dry: 'अनाज और दालें',
    sauces: 'चटनी और तेल', bakery: 'बेकरी',
    misc: 'विविध', pantry: 'रसोई की बुनियादी सामग्री',
  },
  tr: {
    vegetables: 'Sebze ve otlar', meat: 'Et ve balık',
    dairy: 'Süt ürünleri ve yumurta', dry: 'Kuru gıda',
    sauces: 'Soslar ve yağlar', bakery: 'Fırın ürünleri',
    misc: 'Diğer', pantry: 'Kiler malzemeleri',
  },
  ko: {
    vegetables: '채소와 허브', meat: '육류와 생선',
    dairy: '유제품과 달걀', dry: '건조 식품',
    sauces: '소스와 기름', bakery: '베이커리',
    misc: '기타', pantry: '비축 식품',
  },
};

/* Canonical name → category. Lookup is on the lowercased extracted name.
   Order matters when a name contains multiple keywords — earlier rules win. */
const CATEGORY_RULES = [
  // PRIORITY OVERRIDES — must come first to win over broader rules below.
  // Stocks / broths / bouillons route to SAUCES, not MEAT (the broad meat rule
  // would otherwise capture "chicken stock" via \bchicken\b).
  [/^(chicken|beef|vegetable|fish|lamb|pork|veal|dashi|miso|clam(?:\s+juice)?|seafood|shellfish)\s+(stock|broth|bouillon)$/, 'sauces'],
  // Fresh herbs route to VEGETABLES, not the dried-herb PANTRY rule below.
  [/^fresh\s+(dill|thyme|oregano|rosemary|sage|chives?|basil|mint|parsley|coriander|cilantro|tarragon)$/, 'vegetables'],
  // Spirits used as flavouring shop with treats/baking, NOT cooking oils/sauces.
  // Must precede the broad alcohol→sauces rule below ("rum" lives there too).
  [/^(dark\s+|white\s+|spiced\s+|golden\s+|aged\s+)?rum$/, 'misc'],

  // PANTRY — match first so they don't fall into other categories
  [/^(salt|sea salt|kosher salt|fine sea salt|coarse salt|black pepper|white pepper|pepper)$/, 'pantry'],
  [/^(olive oil|extra-virgin olive oil|vegetable oil|cooking oil|neutral oil|sunflower oil|canola oil|sesame oil|oil)$/, 'pantry'],
  [/^(sugar|brown sugar|caster sugar|icing sugar|powdered sugar|honey)$/, 'pantry'],
  [/^(all-purpose flour|plain flour|flour|bread flour|cornstarch|corn starch|baking powder|baking soda|yeast|instant yeast|active dry yeast)$/, 'pantry'],
  [/^(butter|unsalted butter|ghee|niter kibbeh)$/, 'pantry'],
  [/^(water|ice|ice cubes|hot water|cold water)$/, 'pantry'],
  [/^(bay leaf|bay leaves)$/, 'pantry'],
  [/^(white wine vinegar|red wine vinegar|rice vinegar|apple cider vinegar|balsamic vinegar|vinegar)$/, 'pantry'],
  [/^(soy sauce|fish sauce|worcestershire sauce|tabasco|hot sauce)$/, 'pantry'],

  // SPICES (kept in pantry — supermarket-flow logic: spices live in the same shelf area as pantry)
  // Spices, dried herbs, seeds — anywhere in the name as a whole word,
  // so "ground cumin", "dried oregano", "kashmiri chilli powder" all hit.
  [/\b(garam masala|cumin|turmeric|paprika|cayenne|cinnamon|nutmeg|cloves?|cardamom|allspice|saffron|fenugreek|sumac|za'atar|berbere|ras el hanout|herbes de provence|italian seasoning|five[- ]spice|star anise|oregano|thyme|rosemary|basil|tarragon|dill|kasuri methi|peppercorns?|caraway|mustard seeds?|fennel seeds?)\b/, 'pantry'],
  [/\b(chill?i (powder|flakes)|kashmiri chilli)\b/, 'pantry'],
  [/\bbouquet garni/, 'pantry'],

  // MEAT & FISH — word-boundary short tokens to avoid substring false hits
  // ("ham" inside "bechamel", "cod" inside "coconut", "lamb" inside "lambic").
  // Trailing s? on short tokens so plurals ("prawns", "mussels") match.
  [/\b(beef|chuck|brisket|veal|lamb|pork|chicken|turkey|duck|guanciale|pancetta|prosciutto|bacon|sausages?|chorizo|salami|ham|hams|mince|mortadella|lardons?)\b/, 'meat'],
  [/short rib|ground beef|ground pork|ground lamb/, 'meat'],
  [/\b(salmon|trout|cod|tuna|haddock|sea bass|sole|mackerel|sardines?|anchov\w*|prawns?|shrimps?|mussels?|clams?|squid|calamari|octopus|crabs?|lobsters?|stockfish|crayfish|imitation crab)\b/, 'meat'],
  [/fish fillet|smoked fish/, 'meat'],
  // Blood-based charcuterie (not "blood orange", which the citrus rule owns).
  [/\bpig'?s blood\b|^blood$|\bblood (sausage|pudding)\b|black pudding/, 'meat'],
  // Processed fish / seafood products that otherwise fall through to misc.
  [/\b(fish ?cakes?|fishcakes?|narutomaki|kamaboko|surimi|eomuk|odeng|imitation crab|crab sticks?)\b/, 'meat'],
  [/\b(ikan bilis|dried anchov\w*|niboshi|oxtail|ox tail)\b/, 'meat'],

  // DAIRY & EGGS
  [/(\b|^)(milk|whole milk|skimmed milk|cream|double cream|heavy cream|sour cream|yoghurt|yogurt|greek yoghurt|labneh|crème fraîche|creme fraiche|buttermilk|kefir|condensed milk|evaporated milk|béchamel|bechamel)/, 'dairy'],
  // Vegetable additions that the broad regex missed
  [/\b(bean sprouts?|beansprouts?|sprouts?|edamame|water spinach|morning glory|bok choy|pak choi|napa|chinese cabbage|enoki|daikon|burdock|yuca|jicama|chayote|tomatillo|prickly pear|nopales|plantain|okra|chayote|kohlrabi|fiddleheads?|ramps?)\b/, 'vegetables'],
  // Nuts / dried fruit — keep in misc (treats / pantry-adjacent), but at least categorise
  [/\b(walnuts?|almonds?|pistachios?|cashews?|peanuts?|hazelnuts?|pecans?|pine nuts?|sesame seeds?|sunflower seeds?|pumpkin seeds?|raisins?|currants?|sultanas?|dates?|prunes?|dried apricots?|dried figs?|dried cranberries|cocoa powder|chocolate|coconut milk|coconut cream)\b/, 'misc'],
  [/(\b|^)(egg|eggs|egg yolks?|egg whites?)\b/, 'dairy'],
  [/(parmesan|parmigiano|pecorino|mozzarella|feta|ricotta|halloumi|kefalotyri|cheddar|gruyere|gruyère|emmental|gorgonzola|brie|camembert|manchego|paneer|cottage cheese|cream cheese|mascarpone|burrata|gouda|comté|comte|provolone|caciocavallo|cheese)/, 'dairy'],

  // DRY GOODS — pasta / rice / legumes / grains
  [/(spaghetti|penne|rigatoni|fusilli|tagliatelle|linguine|fettuccine|ditalini|tubetti|orecchiette|farfalle|pappardelle|orzo|macaroni|maccheroni|pasta|noodles?|udon|soba|ramen noodles?|rice noodles?|vermicelli|glass noodles?)/, 'dry'],
  [/(basmati|jasmine rice|long-grain rice|short-grain rice|arborio|carnaroli|bomba rice|sticky rice|sushi rice|brown rice|wild rice|rice\b)/, 'dry'],
  [/(lentils?|red lentils?|green lentils?|brown lentils?|du puy lentils?|chickpeas?|garbanzos?|kidney beans?|black beans?|white beans?|cannellini|navy beans?|borlotti|butter beans?|gigantes|edamame|split peas?|black-eyed peas?|fava beans?|broad beans?|mung beans?|adzuki|rajma|toor dal|chana dal|moong dal|urad dal)/, 'dry'],
  [/(quinoa|bulgur|couscous|polenta|cornmeal|semolina|oats|oat flakes|rolled oats|barley|millet|farro|spelt|buckwheat|hominy|tapioca)/, 'dry'],

  // SAUCES & OILS — non-pantry
  [/(tomato paste|tomato passata|tomato puree|crushed tomatoes|chopped tomatoes|canned tomatoes|tinned tomatoes|tomato sauce|marinara|salsa|ketchup|mayonnaise|dijon mustard|mustard|wholegrain mustard|aioli|harissa|sambal|gochujang|gochugaru|miso|miso paste|tamari|hoisin|oyster sauce|tahini|sesame paste|sriracha|chimichurri|pesto|piri[ -]?piri)/, 'sauces'],
  [/(red wine|white wine|dry white wine|dry red wine|burgundy|sherry|port|mirin|sake|cooking wine|stock|broth|chicken stock|beef stock|vegetable stock|fish stock|bouillon|dashi|chicken bouillon|beef bouillon|cognac|brandy|rum|lager|pale ale)/, 'sauces'],

  // BAKERY
  [/(bread|baguette|ciabatta|focaccia|pita|naan|tortilla|tortillas|sourdough|brioche|loaf|crouton|breadcrumbs|panko|phyllo|filo|puff pastry|shortcrust pastry|pizza dough|pie crust|crackers|grissini)/, 'bakery'],

  // VEGETABLES & HERBS — broad catch
  [/(onion|onions|shallot|leek|leeks|spring onion|scallion|chive|garlic|garlic cloves?)/, 'vegetables'],
  [/(tomato|tomatoes|cherry tomato|plum tomato|sun-dried tomato)/, 'vegetables'],
  [/(potato|potatoes|sweet potato|yam|cassava|taro)/, 'vegetables'],
  [/(carrot|carrots|parsnip|celeriac|celery|celery stalks?|fennel|fennel bulb)/, 'vegetables'],
  [/(bell pepper|red pepper|green pepper|yellow pepper|orange pepper|pepper\b|capsicum|jalape[nñ]o|serrano|habanero|chipotle|poblano|ancho|guajillo|pasilla|bird'?s eye chilli|chilli\b|chili\b|red chilli|green chilli|fresh chilli)/, 'vegetables'],
  [/(cucumber|courgette|courgettes|zucchini|aubergine|eggplant|squash|butternut squash|pumpkin|kabocha|acorn squash)/, 'vegetables'],
  [/(broccoli|cauliflower|cabbage|napa cabbage|red cabbage|savoy cabbage|kohlrabi|brussels sprouts?|kale|swiss chard|spinach|baby spinach|rocket|arugula|watercress|lettuce|romaine|iceberg|gem|endive|chicory|radicchio)/, 'vegetables'],
  [/(mushroom|mushrooms|button mushrooms?|cremini|portobello|shiitake|oyster mushrooms?|chestnut mushrooms?|porcini|wild mushrooms?)/, 'vegetables'],
  [/(ginger|fresh ginger|root ginger|galangal|lemongrass|kaffir lime leaves?|curry leaves?|fresh herbs?|parsley|flat-leaf parsley|cilantro|coriander leaves?|fresh coriander|basil|fresh basil|thai basil|holy basil|mint leaves?|fresh mint|dill|fresh dill|chervil|tarragon|fresh thyme|fresh rosemary|fresh oregano|sage|fresh sage|chives?|fresh chives?)/, 'vegetables'],
  [/(lemon|lime|orange|grapefruit|lemons?|limes?|oranges?|lemon zest|lime zest|orange zest|lemon juice|lime juice|orange juice)/, 'vegetables'],
  [/(corn|sweetcorn|sweet corn|baby corn|green peas|peas|frozen peas|snap peas|snow peas|mange-?tout|green beans|french beans|haricots verts|asparagus|artichoke|okra|bamboo shoots?|water chestnuts?)/, 'vegetables'],
  [/(avocado|olives?|black olives?|green olives?|kalamata olives?|capers|sun-dried tomatoes?|pickled vegetables|kimchi|sauerkraut)/, 'vegetables'],

  // MISC fallback — fruits, nuts, dried fruit, sweets
  [/(walnut|walnuts|almond|almonds|pistachio|pistachios|cashew|cashews|peanut|peanuts|hazelnut|hazelnuts|pecan|pecans|pine nuts?|sesame seeds?|sunflower seeds?|pumpkin seeds?|flaxseeds?|chia seeds?|poppy seeds?)/, 'misc'],
  [/(raisin|raisins|currants?|sultanas?|dates?|prunes?|dried apricots?|dried figs?|dried cranberries|chocolate|dark chocolate|cocoa|cocoa powder|vanilla|vanilla extract|vanilla pod|chocolate chips?)/, 'misc'],
  [/(apple|pear|banana|peach|plum|cherry|cherries|berry|berries|strawberry|blueberry|raspberry|blackberry|grape|kiwi|mango|pineapple|coconut|coconut milk|coconut cream|figs?|pomegranate|date paste)/, 'misc'],
  [/(tofu|tempeh|seitan)/, 'dry'],
];

/* Canonical name normalization. Maps the messy extracted name to a single
   clean shopping label. Lookup is case-insensitive on the lowercased input. */
const CANON_RULES = [
  // ── User-reported leakage normalisations (round 4) ──────────────────────
  // Patterns where the raw recipe phrasing wasn't being canonicalised, so
  // non-EN PDFs surfaced English strings in the shopping list. Each rule
  // here removes a specific leak observed in production:
  //   * 'Flat-leaf parsley leaves' → 'fresh parsley' (variant phrasing)
  //   * 'Blanched/Sliced/Chopped almonds' → 'almonds' (prep adjective)
  //   * 'Walnut halves' / 'Chopped walnuts' → 'walnuts'
  //   * 'Seeds of 1 pomegranate' / 'Pomegranate seeds' → 'pomegranate'
  //   * 'Pork' → bare cut alone needs a canonical too (added to ITEM_LABELS)
  //   * 'Cream cheese' → existed in CATEGORY_RULES, now also canonical
  //   * 'Lasagna sheets' / 'Lasagne sheets' → 'lasagna sheets' (new canon)
  //   * 'Peach(es)' → 'peach' (new canon)
  //   * 'Tomato sauce' → 'tomato sauce' (new canon, kept distinct from passata)
  [/^flat[- ]?leaf parsley(\s+leaves)?$/, 'fresh parsley'],
  [/^(italian\s+)?parsley\s+leaves$/, 'fresh parsley'],
  [/^(blanched|sliced|chopped|flaked|whole|raw|skin-?on)\s+almonds?$/, 'almonds'],
  [/^almonds?\s+(blanched|sliced|chopped|flaked|whole|skin[- ]?on)$/, 'almonds'],
  [/^walnut\s+(halves|pieces|kernels)$/, 'walnuts'],
  [/^(chopped|crushed|toasted|whole)\s+walnuts?$/, 'walnuts'],
  [/^(seeds?\s+of\s+\d+\s+|seeds?\s+of\s+)?pomegranate(s)?$/, 'pomegranate'],
  [/^pomegranate\s+(seeds?|arils?)$/, 'pomegranate'],
  [/^lasagn[ae]\s+sheets$/, 'lasagna sheets'],
  [/^peach(es)?$/, 'peach'],
  [/^(ripe\s+)?peach(es)?$/, 'peach'],
  [/^pork$/, 'pork'],
  [/^cream\s+cheese$/, 'cream cheese'],
  [/^tomato\s+sauce$/, 'tomato sauce'],
  // ── PDF-audit artifact fixes (2026-07) ──────────────────────────────────
  // "500g mixed ground pork and beef" → parse rewrites to "pork and beef
  // mince"; both orders land on one canonical so quantities merge.
  [/^(?:pork and beef|beef and pork)\s+mince$/, 'beef & pork mince'],
  // Clam varieties ("littleneck or quahog clams…" left-splits to the bare
  // variety word) — all shop as clams.
  [/^(?:littleneck|quahog|manila|razor)s?(?:\s+clams?)?$/, 'clams'],
  // Clam juice ≈ fish stock for shopping purposes (the recipes themselves
  // offer them as alternatives) — merges + localizes + categorizes as stock.
  [/^clam juice(?:\s+stock)?$/, 'fish stock'],
  // ── Ticket #6 (pass 2): dedup obvious variants + citrus juice/zest ─────────
  // Paprika family → one canonical (sweet / hot / smoked / Hungarian all shop
  // as paprika; localized label resolves via ITEM_LABELS, e.g. ro "Boia").
  [/^(sweet\s+|hot\s+|smoked\s+|mild\s+|noble\s+sweet\s+|spanish\s+|hungarian\s+|sweet\s+hungarian\s+)?paprika$/, 'paprika'],
  // Yeast family → "instant yeast".
  [/^(sachet\s+(of\s+)?)?(instant\s+|active\s+|fast[- ]?action\s+|fresh\s+|dried\s+)?(dry\s+)?yeast$/, 'instant yeast'],
  // Cornflour (UK) == cornstarch (US).
  [/^corn\s?(flour|starch)$/, 'cornstarch'],
  // Bread-flour variants (same product) — kept DISTINCT from plain / 00 flour.
  // NOTE: plain / all-purpose / bare "flour" are already normalised to the
  // localised 'flour' canonical further down (do NOT add a 'plain flour' rule
  // here — it would shadow that and de-localise the label, e.g. ro "Făină").
  [/^(strong\s+)?(white\s+|wholemeal\s+|whole\s?wheat\s+)?bread\s+flour$/, 'bread flour'],
  // Lard variants (rendered pork fat) — safe merges only; "pork fat" left as-is.
  [/^(pork\s+lard|lard\s+oil|rendered\s+lard)$/, 'lard'],
  // Citrus juice / zest, however the recipe phrases the quantity.
  [/^juice of\b.*\blemons?$/, 'lemon juice'],
  [/^juice of\b.*\blimes?$/, 'lime juice'],
  [/^juice of\b.*\boranges?$/, 'orange juice'],
  [/^zest of\b.*\blemons?$/, 'lemon zest'],
  [/^zest of\b.*\blimes?$/, 'lime zest'],
  [/^zest of\b.*\boranges?$/, 'orange zest'],
  [/^.*\blemon zest$/, 'lemon zest'],
  [/^.*\blime zest$/, 'lime zest'],
  [/^.*\borange zest$/, 'orange zest'],
  // Compound recipe-ingredient phrases ("Coriander and flat-leaf parsley",
  // "Grated parmigiano and extra-virgin olive oil") that recipe authors
  // write as a single string but should canonicalize to a translatable
  // basic ingredient. Match FIRST so they don't fall through as raw EN.
  [/^coriander and (flat[- ]?leaf )?parsley$/, 'fresh herbs'],
  [/^parsley and (lemon wedges?|fresh herbs?).*$/, 'fresh parsley'],
  [/^cucumber slices? and fried shallots.*$/, 'cucumber'],
  [/^coriander leaves? and lemon wedges?.*$/, 'fresh coriander'],
  [/^coriander and (lemon wedges?|lime wedges?).*$/, 'fresh coriander'],
  [/^coriander and thai basil.*$/, 'fresh coriander'],
  [/^wasabi and pickled ginger.*$/, 'wasabi'],
  [/^hoisin sauce and sriracha.*$/, 'hoisin sauce'],
  [/^salt and (freshly ground )?(black )?pepper.*$/, 'salt'],
  [/^lime juice and zest.*$/, 'lime juice'],
  [/^lemon juice and zest.*$/, 'lemon juice'],
  // Recipe authors sometimes pack two finishing ingredients into one line
  // ("grated parmigiano and extra-virgin olive oil, to serve"). Canonicalize
  // to plain parmesan so it MERGES with the main parmesan entry; the olive
  // oil component is already covered elsewhere in the recipe.
  [/^grated parmigiano and extra[- ]virgin olive oil.*$/, 'parmesan'],
  [/^smoked lardons?$/, 'bacon'],
  [/^streaky bacon$/, 'bacon'],
  [/^(extra[- ]?)?virgin olive oil$/, 'olive oil'],
  [/^grated nutmeg$/, 'nutmeg'],
  // "Bouquet garni: 3 thyme sprigs + 2 bay leaves + ..." — recipes occasionally
  // write the components inline with a colon. Strip everything after the canonical.
  [/^bouquet garni\b.*$/, 'bouquet garni'],
  // Saffron threads / strands / pistils — all the same shopping item.
  [/^saffron (threads?|strands?|pistils?|filaments?)$/, 'saffron'],
  // "Full-bodied Burgundy red wine — do not use cheap wine" etc. — strip
  // editorial wording, keep just "red wine" so it merges with other red wine.
  [/^(full[- ]?bodied|dry|robust|fruity|medium[- ]?bodied)?\s*(burgundy|bordeaux|chianti|merlot|cabernet|pinot noir|rioja)?\s*red wine\b.*$/, 'red wine'],
  [/^(full[- ]?bodied|dry|crisp|fruity)?\s*(burgundy|chardonnay|riesling|sauvignon blanc|pinot grigio)?\s*white wine\b.*$/, 'white wine'],
  // "Grated parmesan", "Grated kefalotyri", "Grated gruyère" — drop the prep
  // adjective so they merge with their ungrated counterparts at the canonical
  // step. Returns the inner thing for further canonicalization.
  [/^(grated|shredded|crumbled)\s+(.+)$/, (m) => m[2]],
  [/^(oregano|dried oregano|greek oregano|dried greek oregano|mexican oregano)$/, 'dried oregano'],
  [/^(dry\s+)?white wine$/, 'white wine'],
  [/^(dry\s+)?red wine$/, 'red wine'],
  [/^(canned\s+)?cannellini$|^canned cannellini.*$/, 'white beans'],
  [/^(red|green|yellow)\s+bell peppers?$|^bell peppers?$/, 'bell peppers'],

  // Onions
  [/^(yellow|brown|white|spanish|sweet)\s+onion(s)?$/, 'onion'],
  [/^(\d+\s+)?(large|medium|small|big|whole)?\s*onion(s)?$/, 'onion'],
  [/^red onion(s)?$/, 'red onion'],
  [/^spring onion(s)?$|^green onion(s)?$|^scallion(s)?$|^spring onion stalks?$|^scallion stalks?$/, 'spring onions'],
  [/^shallot(s)?$/, 'shallot'],

  // Garlic
  [/^garlic\s*(cloves?|head)?(\s+.*)?$/, 'garlic'],
  [/^(\d+\s+)?(cloves?\s+)?garlic.*$/, 'garlic'],
  [/^(fresh\s+)?ginger.*$/, 'ginger'],

  // Tomatoes
  [/^(plum|roma|cherry|baby|vine|san marzano|ripe)\s+tomato(es)?$/, 'tomatoes'],
  [/^tomato(es)?$/, 'tomatoes'],
  [/^(crushed|chopped|tinned|canned|peeled)\s+tomato(es)?.*$/, 'canned tomatoes'],
  [/^tomato paste.*$/, 'tomato paste'],
  [/^tomato (passata|puree|purée).*$/, 'tomato passata'],

  // Potatoes
  [/^(maris piper|king edward|russet|yukon gold|new|baby|waxy|floury|starchy)?\s*potato(es)?$/, 'potatoes'],
  [/^sweet potato(es)?$/, 'sweet potato'],

  // Carrots / celery
  [/^(\d+\s+)?(large|medium|small)?\s*carrot(s)?$/, 'carrots'],
  [/^celery\s+(stalk|stick|rib)s?(\s+.*)?$/, 'celery'],
  [/^(\d+\s+)?(large|medium)?\s*celery (stalk|stick|rib)s?$/, 'celery'],
  [/^celery(\s+.*)?$/, 'celery'],
  [/^celeriac$/, 'celeriac'],
  [/^parsnip(s)?$/, 'parsnip'],
  [/^fennel( bulb)?$/, 'fennel'],

  // Peppers
  [/^(red|green|yellow|orange)\s+bell pepper(s)?$/, 'bell peppers'],
  [/^bell pepper(s)?$/, 'bell peppers'],
  [/^capsicum(s)?$/, 'bell peppers'],
  [/^(fresh\s+)?(red|green)\s+chilli(es)?$|^(red|green)\s+chili(es)?$/, 'fresh chillies'],
  [/^(jalapeño|jalapeno|serrano|bird'?s eye|thai)\s+chill?i(es)?$/, 'fresh chillies'],

  // Cucumber / courgette / aubergine
  [/^(english|persian)?\s*cucumber(s)?$/, 'cucumber'],
  [/^(courgette|zucchini)(s)?$/, 'courgette'],
  [/^(aubergine|eggplant)(s)?$/, 'aubergine'],
  [/^pumpkin$|^butternut squash$/, 'squash'],

  // Greens
  [/^(baby\s+)?spinach$/, 'spinach'],
  [/^(rocket|arugula)$/, 'rocket'],
  [/^(romaine|baby gem|iceberg)?\s*lettuce$/, 'lettuce'],
  [/^(savoy|napa|white|red)?\s*cabbage$/, 'cabbage'],
  [/^kale$/, 'kale'],
  [/^swiss chard$/, 'swiss chard'],
  [/^broccoli$/, 'broccoli'],
  [/^cauliflower$/, 'cauliflower'],

  // Mushrooms
  [/^(button|chestnut|cremini|brown)\s+mushroom(s)?$/, 'mushrooms'],
  [/^(button|chestnut|cremini|brown)$/, 'mushrooms'],
  [/^(shiitake|oyster|portobello|porcini|porcini dried|trumpet|enoki)\s+mushroom(s)?$/, 'specialty mushrooms'],
  [/^(shiitake|oyster|portobello|porcini)$/, 'specialty mushrooms'],
  [/^mushroom(s)?$/, 'mushrooms'],

  // Herbs
  [/^(fresh\s+)?(flat-leaf\s+|italian\s+|curly\s+)?parsley$/, 'fresh parsley'],
  [/^(fresh\s+)?coriander(\s+leaves?)?$|^(fresh\s+)?cilantro$/, 'fresh coriander'],
  [/^(fresh\s+)?basil(\s+leaves?)?$/, 'fresh basil'],
  [/^(fresh\s+)?mint(\s+leaves?)?$/, 'fresh mint'],
  [/^(fresh\s+)?dill$/, 'fresh dill'],
  [/^(fresh\s+)?thyme$/, 'fresh thyme'],
  [/^(fresh\s+)?rosemary$/, 'fresh rosemary'],
  [/^(fresh\s+)?sage$/, 'fresh sage'],
  [/^(fresh\s+)?chives?$/, 'fresh chives'],
  [/^lemongrass( stalks?)?$/, 'lemongrass'],
  [/^kaffir lime leaves?$/, 'kaffir lime leaves'],

  // Citrus
  [/^lemon(s)?$/, 'lemons'],
  [/^lime(s)?$/, 'limes'],
  [/^orange(s)?$/, 'oranges'],

  // Meat
  [/^(beef\s+)?chuck(\s+steak)?$|^stewing beef$|^braising steak$/, 'beef chuck'],
  [/^beef (sirloin|tenderloin|fillet|topside|brisket|shin|short rib)$/, 'beef cut'],
  [/^(minced beef|ground beef|beef mince)$/, 'beef mince'],
  [/^(minced lamb|ground lamb|lamb mince)$/, 'lamb mince'],
  [/^(minced pork|ground pork|pork mince)$/, 'pork mince'],
  [/^(boneless\s+|skinless\s+|skin-on\s+|bone-in\s+)*chicken\s+(thighs?|breasts?|wings?|drumsticks?|legs?)(\s+.*)?$/, m => `chicken ${m[2]}`],
  [/^chicken$|^whole chicken$/, 'whole chicken'],
  [/^pork\s+(shoulder|belly|loin|fillet|chop|ribs|neck)(\s+.*)?$/, m => `pork ${m[1]}`],
  [/^lamb\s+(shoulder|leg|chop|neck)(\s+.*)?$/, m => `lamb ${m[1]}`],
  [/^bone-in\s+lamb\s+(shoulder|leg|neck)$/, m => `lamb ${m[1]}`],
  [/^bacon$|^(streaky|smoked) bacon$|^lardons?$/, 'bacon'],
  [/^guanciale$/, 'guanciale'],
  [/^pancetta$/, 'pancetta'],
  [/^prosciutto$/, 'prosciutto'],
  [/^(chorizo|spanish chorizo)$/, 'chorizo'],
  [/^sausages?$|^(italian|toulouse|cumberland|merguez)\s+sausages?$/, 'sausages'],

  // Fish & seafood
  [/^salmon( fillets?)?$/, 'salmon'],
  [/^cod( fillets?)?$/, 'cod'],
  [/^tuna( steaks?)?$/, 'tuna'],
  [/^(king\s+|tiger\s+|jumbo\s+)?prawn(s)?$|^shrimp(s)?$/, 'prawns'],
  [/^mussel(s)?$/, 'mussels'],
  [/^clam(s)?$/, 'clams'],
  [/^anchov(y|ies)$|^anchovy fillets?$/, 'anchovies'],
  [/^sardines?$/, 'sardines'],

  // Dairy & eggs
  [/^(\d+\s+)?(large|medium|small|extra-large)?\s*eggs?$/, 'eggs'],
  [/^egg yolks?$/, 'egg yolks'],
  [/^egg whites?$/, 'egg whites'],
  [/^(whole|skimmed|semi-skimmed|full-fat)?\s*milk$/, 'milk'],
  [/^(double|single|heavy|whipping|sour)?\s*cream$/, 'cream'],
  [/^(greek|natural|plain)?\s*yo?ghurt$/, 'yoghurt'],
  [/^parmesan( cheese)?$|^parmigiano([- ]reggiano)?$/, 'parmesan'],
  [/^pecorino( romano)?$/, 'pecorino'],
  [/^(fresh\s+)?mozzarella( cheese)?$/, 'mozzarella'],
  [/^feta( cheese)?$/, 'feta'],
  [/^ricotta( cheese)?$/, 'ricotta'],
  [/^ricotta salata$/, 'ricotta salata'],
  [/^cheddar( cheese)?$/, 'cheddar'],
  [/^(gruyere|gruyère)( cheese)?$/, 'gruyère'],
  [/^kefalotyri( cheese)?$/, 'kefalotyri'],

  // Dry / pasta / rice
  [/^spaghetti$/, 'spaghetti'],
  [/^penne( rigate)?$/, 'penne'],
  [/^rigatoni$/, 'rigatoni'],
  [/^pasta$|^(short|long|tube)\s+pasta$/, 'pasta'],
  [/^(basmati|jasmine|long-grain|short-grain)\s+rice$/, m => `${m[1]} rice`],
  [/^(arborio|carnaroli|bomba)\s+rice$/, m => `${m[1]} rice`],
  [/^rice$/, 'rice'],
  [/^chickpeas?$|^garbanzos?$|^canned chickpeas?$/, 'chickpeas'],
  [/^(red|green|brown|du puy)\s+lentils?$/, m => `${m[1]} lentils`],
  [/^lentils?$/, 'lentils'],
  [/^kidney beans?$|^canned kidney beans?$|^red kidney beans?$/, 'kidney beans'],
  [/^black beans?$|^canned black beans?$/, 'black beans'],
  [/^(white beans?|cannellini|navy beans?|borlotti)$|^canned (cannellini|borlotti|white beans?|navy beans?)$/, 'white beans'],
  [/^(pearl|baby)\s+onions?$/, 'pearl onions'],
  [/^minced (beef|lamb|pork|veal)$/, m => `${m[1]} mince`],
  [/^minced meat$/, 'beef mince'],
  [/^bechamel( sauce)?$|^béchamel( sauce)?$/, 'béchamel'],
  [/^(warm|hot|cold|ice[- ]?cold|chilled)\s+(chicken|beef|vegetable|fish)\s+stock$/, m => `${m[2]} stock`],
  [/^(chicken|beef|vegetable|fish|lamb)\s+(stock|broth|bouillon)$/, m => `${m[1]} stock`],
  [/^(extra[- ]virgin\s+)?olive oil\b.*$/, 'olive oil'],

  // Pantry — accept any "salt" / "pepper" / "butter" / "oil" string regardless of qualifier or trailing "for X" use case
  [/(^|\b)(sea|kosher|fine|coarse|table)\s+salt(\s+|$)/, 'salt'],
  [/^salt(\s+.*)?$/, 'salt'],
  [/^(\w+\s+)*salt\s+(for|to\s+).*$/, 'salt'],
  [/^(sea\s+|kosher\s+|fine\s+|coarse\s+|table\s+)?salt(\s+to taste)?$/, 'salt'],
  [/^(black\s+|white\s+|freshly ground\s+)?(pepper|peppercorns)$/, 'black pepper'],
  [/^(extra-virgin\s+)?olive oil$/, 'olive oil'],
  [/^(vegetable|sunflower|canola|neutral|cooking)\s+oil$/, 'neutral oil'],
  [/^sesame oil$/, 'sesame oil'],
  [/^oil$/, 'olive oil'],
  [/^sugar$|^(caster|granulated|white)\s+sugar$/, 'sugar'],
  [/^brown sugar$/, 'brown sugar'],
  [/^honey$/, 'honey'],
  [/^(all-purpose|plain)\s+flour$|^flour$/, 'flour'],
  [/^(extra\s+|unsalted\s+|salted\s+|cold\s+|softened\s+|melted\s+|clarified\s+)*butter(\s+.*)?$/, 'butter'],
  [/^water(\s+.*)?$/, 'water'],
  [/^(hot|cold|ice|warm|boiling|fresh)\s+water(\s+.*)?$/, 'water'],
  [/^bay leaf$|^bay leaves$/, 'bay leaves'],
  [/^(red\s+wine|white\s+wine|rice|apple cider|balsamic)\s+vinegar$/, m => `${m[1]} vinegar`],
  [/^vinegar$/, 'vinegar'],
  [/^soy sauce$/, 'soy sauce'],
  [/^fish sauce$/, 'fish sauce'],
];

/* Localized item labels. Falls back to the canonical name (English) when missing. */
const ITEM_LABELS = {
  ro: {
    'onion': 'Ceapă', 'red onion': 'Ceapă roșie', 'spring onions': 'Ceapă verde', 'shallot': 'Șalotă',
    'garlic': 'Usturoi', 'ginger': 'Ghimbir',
    'tomatoes': 'Roșii', 'canned tomatoes': 'Roșii conservă', 'tomato paste': 'Pastă de tomate', 'tomato passata': 'Bulion',
    'potatoes': 'Cartofi', 'sweet potato': 'Cartof dulce',
    'carrots': 'Morcovi', 'celery': 'Țelină (codiță)', 'celeriac': 'Țelină (rădăcină)', 'parsnip': 'Păstârnac', 'fennel': 'Fenicul',
    'bell peppers': 'Ardei gras', 'fresh chillies': 'Ardei iute',
    'cucumber': 'Castravete', 'courgette': 'Dovlecel', 'aubergine': 'Vinete', 'squash': 'Dovleac',
    'spinach': 'Spanac', 'rocket': 'Rucola', 'lettuce': 'Salată verde', 'cabbage': 'Varză', 'kale': 'Varză kale', 'swiss chard': 'Mangold',
    'broccoli': 'Broccoli', 'cauliflower': 'Conopidă',
    'mushrooms': 'Ciuperci', 'specialty mushrooms': 'Ciuperci specialitate',
    'fresh parsley': 'Pătrunjel', 'fresh coriander': 'Coriandru', 'fresh basil': 'Busuioc',
    'fresh mint': 'Mentă', 'fresh dill': 'Mărar', 'fresh thyme': 'Cimbru', 'fresh rosemary': 'Rozmarin', 'fresh sage': 'Salvie', 'fresh chives': 'Arpagic',
    'lemongrass': 'Lemongrass', 'kaffir lime leaves': 'Frunze de lime kaffir',
    'lemons': 'Lămâi', 'limes': 'Lime', 'oranges': 'Portocale',
    'beef chuck': 'Vită (pulpă/coastă)', 'beef cut': 'Vită', 'beef mince': 'Vită tocată',
    'lamb mince': 'Miel tocat', 'pork mince': 'Porc tocat', 'beef & pork mince': 'Carne tocată mixtă (vită și porc)',
    'whole chicken': 'Pui întreg', 'bacon': 'Bacon', 'guanciale': 'Guanciale', 'pancetta': 'Pancetta', 'prosciutto': 'Prosciutto',
    'chorizo': 'Chorizo', 'sausages': 'Cârnați',
    'salmon': 'Somon', 'cod': 'Cod', 'tuna': 'Ton', 'prawns': 'Creveți', 'mussels': 'Midii', 'clams': 'Scoici', 'anchovies': 'Anșoa', 'sardines': 'Sardine',
    'eggs': 'Ouă', 'egg yolks': 'Gălbenușuri', 'egg whites': 'Albușuri',
    'milk': 'Lapte', 'cream': 'Smântână', 'yoghurt': 'Iaurt',
    'parmesan': 'Parmezan', 'pecorino': 'Pecorino', 'mozzarella': 'Mozzarella', 'feta': 'Feta', 'ricotta': 'Ricotta', 'cheddar': 'Cheddar', 'gruyère': 'Gruyère', 'kefalotyri': 'Kefalotyri',
    'spaghetti': 'Spaghete', 'penne': 'Penne', 'rigatoni': 'Rigatoni', 'pasta': 'Paste',
    'rice': 'Orez',
    'chickpeas': 'Năut', 'lentils': 'Linte', 'kidney beans': 'Fasole roșie', 'black beans': 'Fasole neagră', 'white beans': 'Fasole albă',
    'salt': 'Sare', 'black pepper': 'Piper negru',
    'olive oil': 'Ulei de măsline', 'neutral oil': 'Ulei neutru', 'sesame oil': 'Ulei de susan',
    'sugar': 'Zahăr', 'brown sugar': 'Zahăr brun', 'honey': 'Miere',
    'flour': 'Făină', 'butter': 'Unt', 'water': 'Apă', 'bay leaves': 'Frunze de dafin',
    'vinegar': 'Oțet', 'soy sauce': 'Sos de soia', 'fish sauce': 'Sos de pește',
    // Stocks / broths / pastes — frequently leaked into RO PDFs
    'chicken stock': 'Bulion de pui', 'beef stock': 'Bulion de vită',
    'vegetable stock': 'Bulion de legume', 'fish stock': 'Fond de pește',
    'lamb stock': 'Bulion de miel',
    'coconut milk': 'Lapte de cocos', 'coconut cream': 'Smântână de cocos',
    'dashi': 'Bulion dashi', 'dashi stock': 'Bulion dashi',
    'béchamel': 'Sos béchamel',
    // Chicken cuts: canonical names are "chicken thighs", "chicken breasts", etc.
    'chicken thighs': 'Pulpe de pui (dezosate)',
    'chicken breasts': 'Piept de pui',
    'chicken wings': 'Aripi de pui',
    'chicken drumsticks': 'Pulpe inferioare de pui',
    'chicken legs': 'Pulpe de pui întregi',
    'pearl onions': 'Ceapă perlată',
    'preserved lemon': 'Lămâie murată',
    'red kidney beans': 'Fasole roșie', 'borlotti': 'Fasole borlotti',
    'arborio': 'Orez Arborio', 'bomba rice': 'Orez Bomba',
    'basmati rice': 'Orez basmati', 'jasmine rice': 'Orez jasmine',
    'phyllo pastry': 'Foi de plăcintă (filo)', 'shortcrust pastry': 'Aluat fraged',
    'day-old white bread': 'Pâine albă veche', 'breadcrumbs': 'Pesmet',
    // Meat extras
    'lardons': 'Lardons',
    'pork shoulder': 'Spată de porc', 'pork belly': 'Piept de porc',
    'lamb shoulder': 'Spată de miel',
    // Cheese variants that often leak as "grated parmesan"
    'grated parmesan': 'Parmezan ras', 'grated kefalotyri': 'Kefalotyri ras',
    'grated pecorino': 'Pecorino ras',
    // Spices used as canonical pantry labels but missing RO
    'smoked paprika': 'Boia afumată', 'paprika': 'Boia',
    'cumin': 'Chimion', 'ground cumin': 'Chimion măcinat',
    'cinnamon': 'Scorțișoară', 'ground cinnamon': 'Scorțișoară măcinată',
    'coriander': 'Coriandru (semințe)', 'ground coriander': 'Coriandru măcinat',
    'turmeric': 'Turmeric', 'ground turmeric': 'Turmeric măcinat',
    'garam masala': 'Garam masala', 'kashmiri chilli': 'Ardei iute Kashmiri',
    'chilli flakes': 'Fulgi de ardei iute', 'chili flakes': 'Fulgi de ardei iute',
    'saffron': 'Șofran', 'saffron threads': 'Fire de șofran',
    'nutmeg': 'Nucșoară', 'allspice': 'Ienibahar',
    'cloves': 'Cuișoare', 'cardamom': 'Cardamom',
    'mustard seeds': 'Semințe de muștar',
    'ras el hanout': 'Ras el hanout',
    'dried thyme': 'Cimbru uscat', 'dried oregano': 'Oregano uscat',
    'dried greek oregano': 'Oregano grecesc uscat',
    'dried herbes de provence': 'Ierburi de Provence uscate',
    'red wine vinegar': 'Oțet de vin roșu',
    'bouquet garni': 'Buchet aromatic',
    // Misc that often shows in plans
    'almonds': 'Migdale', 'walnuts': 'Nuci', 'pistachios': 'Fistic',
    'dried apricots': 'Caise uscate', 'raisins': 'Stafide',
    'dark chocolate': 'Ciocolată neagră', 'cocoa powder': 'Pudră de cacao',
    'aonori': 'Aonori', 'katsuobushi': 'Katsuobushi', 'nori': 'Nori', 'kecap manis': 'Kecap manis',
    'fresh herbs': 'Verdețuri proaspete',
    // Wines + remaining user-reported leaks
    'white wine': 'Vin alb', 'red wine': 'Vin roșu', 'cognac': 'Coniac',
    'dry white wine': 'Vin alb sec', 'dry red wine': 'Vin roșu sec',
    // Long-tail items added round 4 — pork/cream cheese/peach/pomegranate/
    // lasagna sheets/tomato sauce/lime juice/lemon juice — were leaking as
    // English in non-EN PDFs because they had no canonical entry.
    'pork':'Porc', 'cream cheese':'Brânză cremă', 'peach':'Piersică', 'pomegranate':'Rodie', 'lasagna sheets':'Foi de lasagna', 'tomato sauce':'Sos de roșii', 'lime juice':'Suc de lime', 'lemon juice':'Suc de lămâie',
  },
  fr: {
    // Vegetables
    'onion': 'Oignon', 'red onion': 'Oignon rouge', 'spring onions': 'Oignons verts',
    'shallot': 'Échalote', 'garlic': 'Ail', 'ginger': 'Gingembre',
    'tomatoes': 'Tomates', 'canned tomatoes': 'Tomates en conserve',
    'tomato paste': 'Concentré de tomates', 'tomato passata': 'Coulis de tomates',
    'potatoes': 'Pommes de terre', 'sweet potato': 'Patate douce',
    'carrots': 'Carottes', 'celery': 'Céleri-branche', 'celeriac': 'Céleri-rave',
    'parsnip': 'Panais', 'fennel': 'Fenouil',
    'bell peppers': 'Poivrons', 'fresh chillies': 'Piments frais',
    'cucumber': 'Concombre', 'courgette': 'Courgette', 'aubergine': 'Aubergine',
    'squash': 'Courge', 'spinach': 'Épinards', 'rocket': 'Roquette',
    'lettuce': 'Laitue', 'cabbage': 'Chou', 'kale': 'Chou kale', 'swiss chard': 'Blettes',
    'broccoli': 'Brocoli', 'cauliflower': 'Chou-fleur',
    'mushrooms': 'Champignons', 'specialty mushrooms': 'Champignons spéciaux',
    'fresh parsley': 'Persil frais', 'fresh coriander': 'Coriandre fraîche',
    'fresh basil': 'Basilic frais', 'fresh mint': 'Menthe fraîche',
    'fresh dill': 'Aneth frais', 'fresh thyme': 'Thym frais',
    'fresh rosemary': 'Romarin frais', 'fresh sage': 'Sauge fraîche',
    'fresh chives': 'Ciboulette', 'fresh herbs': 'Herbes fraîches',
    'lemongrass': 'Citronnelle', 'kaffir lime leaves': 'Feuilles de combava',
    'lemons': 'Citrons', 'limes': 'Citrons verts', 'oranges': 'Oranges',
    'pearl onions': 'Petits oignons grelots', 'preserved lemon': 'Citron confit',
    // Meat & fish
    'beef chuck': 'Paleron de bœuf', 'beef cut': 'Bœuf', 'beef mince': 'Bœuf haché',
    'lamb mince': 'Agneau haché', 'pork mince': 'Porc haché', 'beef & pork mince': 'Hachis mélangé bœuf-porc',
    'whole chicken': 'Poulet entier',
    'chicken thighs': 'Hauts de cuisse de poulet', 'chicken breasts': 'Blancs de poulet',
    'chicken wings': 'Ailes de poulet', 'chicken drumsticks': 'Pilons de poulet',
    'pork shoulder': 'Épaule de porc', 'pork belly': 'Poitrine de porc',
    'lamb shoulder': 'Épaule d\'agneau',
    'bacon': 'Lardons fumés', 'guanciale': 'Guanciale', 'pancetta': 'Pancetta',
    'prosciutto': 'Prosciutto', 'chorizo': 'Chorizo', 'sausages': 'Saucisses',
    'salmon': 'Saumon', 'cod': 'Cabillaud', 'tuna': 'Thon',
    'prawns': 'Crevettes', 'mussels': 'Moules', 'clams': 'Palourdes',
    'anchovies': 'Anchois', 'sardines': 'Sardines',
    // Dairy & eggs
    'eggs': 'Œufs', 'egg yolks': 'Jaunes d\'œuf', 'egg whites': 'Blancs d\'œuf',
    'milk': 'Lait', 'cream': 'Crème', 'yoghurt': 'Yaourt',
    'parmesan': 'Parmesan', 'pecorino': 'Pecorino', 'mozzarella': 'Mozzarella',
    'feta': 'Feta', 'ricotta': 'Ricotta', 'cheddar': 'Cheddar',
    'gruyère': 'Gruyère', 'kefalotyri': 'Kéfalotyri',
    'grated parmesan': 'Parmesan râpé', 'grated kefalotyri': 'Kéfalotyri râpé',
    'grated pecorino': 'Pecorino râpé', 'béchamel': 'Béchamel',
    // Dry / pasta / rice / legumes
    'spaghetti': 'Spaghetti', 'penne': 'Penne', 'rigatoni': 'Rigatoni',
    'pasta': 'Pâtes', 'rice': 'Riz', 'arborio': 'Riz Arborio',
    'bomba rice': 'Riz Bomba', 'basmati rice': 'Riz basmati', 'jasmine rice': 'Riz jasmin',
    'chickpeas': 'Pois chiches', 'lentils': 'Lentilles',
    'kidney beans': 'Haricots rouges', 'black beans': 'Haricots noirs',
    'white beans': 'Haricots blancs',
    // Sauces & wines
    'white wine': 'Vin blanc', 'red wine': 'Vin rouge',
    'dry white wine': 'Vin blanc sec', 'dry red wine': 'Vin rouge sec',
    'cognac': 'Cognac',
    // Bakery
    'phyllo pastry': 'Pâte filo', 'shortcrust pastry': 'Pâte brisée',
    'day-old white bread': 'Pain blanc rassis', 'breadcrumbs': 'Chapelure',
    // Pantry
    'salt': 'Sel', 'black pepper': 'Poivre noir',
    'olive oil': 'Huile d\'olive', 'neutral oil': 'Huile neutre',
    'sesame oil': 'Huile de sésame',
    'sugar': 'Sucre', 'brown sugar': 'Sucre roux', 'honey': 'Miel',
    'flour': 'Farine', 'butter': 'Beurre', 'water': 'Eau',
    'bay leaves': 'Feuilles de laurier',
    'vinegar': 'Vinaigre', 'red wine vinegar': 'Vinaigre de vin rouge',
    'soy sauce': 'Sauce soja', 'fish sauce': 'Nuoc-mâm',
    // Spices
    'paprika': 'Paprika', 'smoked paprika': 'Paprika fumé',
    'cumin': 'Cumin', 'ground cumin': 'Cumin moulu',
    'cinnamon': 'Cannelle', 'ground cinnamon': 'Cannelle moulue',
    'coriander': 'Coriandre (graines)', 'ground coriander': 'Coriandre moulue',
    'turmeric': 'Curcuma', 'ground turmeric': 'Curcuma moulu',
    'garam masala': 'Garam masala', 'kashmiri chilli': 'Piment de Cachemire',
    'chilli flakes': 'Flocons de piment',
    'saffron': 'Safran', 'saffron threads': 'Pistils de safran',
    'nutmeg': 'Muscade', 'allspice': 'Quatre-épices',
    'cloves': 'Clous de girofle', 'cardamom': 'Cardamome',
    'mustard seeds': 'Graines de moutarde', 'ras el hanout': 'Ras el-hanout',
    'dried thyme': 'Thym séché', 'dried oregano': 'Origan séché',
    'bouquet garni': 'Bouquet garni',
    // Stocks
    'chicken stock': 'Bouillon de volaille', 'beef stock': 'Bouillon de bœuf',
    'vegetable stock': 'Bouillon de légumes', 'fish stock': 'Fumet de poisson',
    'lamb stock': 'Bouillon d\'agneau',
    'coconut milk': 'Lait de coco', 'coconut cream': 'Crème de coco',
    'dashi': 'Dashi', 'dashi stock': 'Dashi',
    // Misc
    'almonds': 'Amandes', 'walnuts': 'Noix', 'pistachios': 'Pistaches',
    'dried apricots': 'Abricots secs', 'raisins': 'Raisins secs',
    'dark chocolate': 'Chocolat noir', 'cocoa powder': 'Cacao en poudre',
    'aonori': 'Aonori', 'katsuobushi': 'Katsuobushi', 'nori': 'Nori',
    'kecap manis': 'Kecap manis',
    // Long-tail items added round 4 — pork/cream cheese/peach/pomegranate/
    // lasagna sheets/tomato sauce/lime juice/lemon juice — were leaking as
    // English in non-EN PDFs because they had no canonical entry.
    'pork':'Porc', 'cream cheese':'Fromage à la crème', 'peach':'Pêche', 'pomegranate':'Grenade', 'lasagna sheets':'Pâtes à lasagne', 'tomato sauce':'Sauce tomate', 'lime juice':'Jus de citron vert', 'lemon juice':'Jus de citron',
  },
  /* German / Deutsch — covers the top ~80 most-frequent shopping items. */
  de: {
    'onion':'Zwiebel','red onion':'Rote Zwiebel','spring onions':'Frühlingszwiebeln','shallot':'Schalotte',
    'garlic':'Knoblauch','ginger':'Ingwer',
    'tomatoes':'Tomaten','canned tomatoes':'Dosentomaten','tomato paste':'Tomatenmark','tomato passata':'Passierte Tomaten',
    'potatoes':'Kartoffeln','sweet potato':'Süßkartoffel',
    'carrots':'Karotten','celery':'Stangensellerie','celeriac':'Knollensellerie','parsnip':'Pastinake','fennel':'Fenchel',
    'bell peppers':'Paprika','fresh chillies':'Frische Chilischoten',
    'cucumber':'Gurke','courgette':'Zucchini','aubergine':'Aubergine','squash':'Kürbis',
    'spinach':'Spinat','rocket':'Rucola','lettuce':'Kopfsalat','cabbage':'Kohl','kale':'Grünkohl','swiss chard':'Mangold',
    'broccoli':'Brokkoli','cauliflower':'Blumenkohl',
    'mushrooms':'Champignons','specialty mushrooms':'Spezialpilze',
    'fresh parsley':'Petersilie','fresh coriander':'Koriandergrün','fresh basil':'Basilikum','fresh mint':'Minze',
    'fresh dill':'Dill','fresh thyme':'Thymian','fresh rosemary':'Rosmarin','fresh sage':'Salbei','fresh chives':'Schnittlauch',
    'lemongrass':'Zitronengras','kaffir lime leaves':'Kaffir-Limettenblätter',
    'lemons':'Zitronen','limes':'Limetten','oranges':'Orangen',
    'beef chuck':'Rinderschulter','beef cut':'Rindfleisch','beef':'Rindfleisch','beef mince':'Rinderhackfleisch',
    'lamb mince':'Lammhackfleisch','pork mince':'Schweinehackfleisch','beef & pork mince':'Gemischtes Hackfleisch (Rind & Schwein)','whole chicken':'Ganzes Hähnchen',
    'chicken thighs':'Hähnchenschenkel','chicken breasts':'Hähnchenbrust','chicken wings':'Hähnchenflügel','chicken drumsticks':'Hähnchen-Unterschenkel',
    'pork shoulder':'Schweineschulter','pork belly':'Schweinebauch','lamb shoulder':'Lammschulter',
    'bacon':'Speck','guanciale':'Guanciale','pancetta':'Pancetta','prosciutto':'Prosciutto','chorizo':'Chorizo','sausages':'Bratwurst',
    'salmon':'Lachs','cod':'Kabeljau','tuna':'Thunfisch','prawns':'Garnelen','mussels':'Muscheln','clams':'Venusmuscheln','anchovies':'Sardellen','sardines':'Sardinen',
    'eggs':'Eier','egg yolks':'Eigelb','egg whites':'Eiweiß',
    'milk':'Milch','cream':'Sahne','yoghurt':'Joghurt',
    'parmesan':'Parmesan','pecorino':'Pecorino','mozzarella':'Mozzarella','feta':'Feta','ricotta':'Ricotta',
    'cheddar':'Cheddar','gruyère':'Gruyère','kefalotyri':'Kefalotyri',
    'grated parmesan':'Geriebener Parmesan','grated kefalotyri':'Geriebener Kefalotyri','grated pecorino':'Geriebener Pecorino','béchamel':'Béchamel',
    'spaghetti':'Spaghetti','penne':'Penne','rigatoni':'Rigatoni','pasta':'Nudeln','rice':'Reis',
    'arborio':'Arborio-Reis','bomba rice':'Bomba-Reis','basmati rice':'Basmati-Reis','jasmine rice':'Jasmin-Reis',
    'chickpeas':'Kichererbsen','lentils':'Linsen','kidney beans':'Kidneybohnen','black beans':'Schwarze Bohnen','white beans':'Weiße Bohnen',
    'white wine':'Weißwein','red wine':'Rotwein','dry white wine':'Trockener Weißwein','dry red wine':'Trockener Rotwein','cognac':'Cognac',
    'phyllo pastry':'Filoteig','shortcrust pastry':'Mürbeteig','day-old white bread':'Altbackenes Weißbrot','breadcrumbs':'Semmelbrösel',
    'salt':'Salz','black pepper':'Schwarzer Pfeffer',
    'olive oil':'Olivenöl','neutral oil':'Neutrales Öl','sesame oil':'Sesamöl',
    'sugar':'Zucker','brown sugar':'Brauner Zucker','honey':'Honig',
    'flour':'Mehl','butter':'Butter','water':'Wasser','bay leaves':'Lorbeerblätter',
    'vinegar':'Essig','red wine vinegar':'Rotweinessig','soy sauce':'Sojasauce','fish sauce':'Fischsauce','oyster sauce':'Austernsauce',
    'paprika':'Paprika','smoked paprika':'Geräucherter Paprika','sweet paprika':'Edelsüßer Paprika',
    'cumin':'Kreuzkümmel','ground cumin':'Gemahlener Kreuzkümmel',
    'cinnamon':'Zimt','ground cinnamon':'Gemahlener Zimt',
    'coriander':'Koriander (Samen)','ground coriander':'Gemahlener Koriander',
    'turmeric':'Kurkuma','ground turmeric':'Gemahlene Kurkuma',
    'garam masala':'Garam Masala','kashmiri chilli':'Kaschmir-Chili','chilli flakes':'Chiliflocken','baking powder':'Backpulver',
    'saffron':'Safran','saffron threads':'Safranfäden','nutmeg':'Muskatnuss','allspice':'Piment',
    'cloves':'Gewürznelken','cardamom':'Kardamom','mustard seeds':'Senfsamen','ras el hanout':'Ras el Hanout','ghee':'Ghee',
    'dried thyme':'Getrockneter Thymian','dried oregano':'Getrockneter Oregano','bouquet garni':'Bouquet garni',
    'chicken stock':'Hühnerbrühe','beef stock':'Rinderbrühe','vegetable stock':'Gemüsebrühe','fish stock':'Fischfond','lamb stock':'Lammbrühe',
    'coconut milk':'Kokosmilch','coconut cream':'Kokoscreme','dashi':'Dashi','dashi stock':'Dashi-Brühe',
    'almonds':'Mandeln','walnuts':'Walnüsse','pistachios':'Pistazien','dried apricots':'Getrocknete Aprikosen','raisins':'Rosinen',
    'dark chocolate':'Zartbitterschokolade','cocoa powder':'Kakaopulver',
    'aonori':'Aonori','katsuobushi':'Katsuobushi','nori':'Nori','kecap manis':'Kecap manis',
    'pearl onions':'Perlzwiebeln','preserved lemon':'Salzzitrone','fresh herbs':'Frische Kräuter',
    // Long-tail items added round 4 — pork/cream cheese/peach/pomegranate/
    // lasagna sheets/tomato sauce/lime juice/lemon juice — were leaking as
    // English in non-EN PDFs because they had no canonical entry.
    'pork':'Schweinefleisch', 'cream cheese':'Frischkäse', 'peach':'Pfirsich', 'pomegranate':'Granatapfel', 'lasagna sheets':'Lasagneplatten', 'tomato sauce':'Tomatensoße', 'lime juice':'Limettensaft', 'lemon juice':'Zitronensaft',
  },
  /* Spanish / Español */
  es: {
    'onion':'Cebolla','red onion':'Cebolla morada','spring onions':'Cebolleta','shallot':'Chalota',
    'garlic':'Ajo','ginger':'Jengibre',
    'tomatoes':'Tomates','canned tomatoes':'Tomates en lata','tomato paste':'Concentrado de tomate','tomato passata':'Tomate triturado',
    'potatoes':'Patatas','sweet potato':'Boniato',
    'carrots':'Zanahorias','celery':'Apio','celeriac':'Apio nabo','parsnip':'Chirivía','fennel':'Hinojo',
    'bell peppers':'Pimientos','fresh chillies':'Guindillas frescas',
    'cucumber':'Pepino','courgette':'Calabacín','aubergine':'Berenjena','squash':'Calabaza',
    'spinach':'Espinacas','rocket':'Rúcula','lettuce':'Lechuga','cabbage':'Repollo','kale':'Col rizada','swiss chard':'Acelgas',
    'broccoli':'Brócoli','cauliflower':'Coliflor',
    'mushrooms':'Champiñones','specialty mushrooms':'Setas variadas',
    'fresh parsley':'Perejil','fresh coriander':'Cilantro','fresh basil':'Albahaca','fresh mint':'Menta',
    'fresh dill':'Eneldo','fresh thyme':'Tomillo','fresh rosemary':'Romero','fresh sage':'Salvia','fresh chives':'Cebollino',
    'lemongrass':'Hierba limón','kaffir lime leaves':'Hojas de lima kaffir',
    'lemons':'Limones','limes':'Limas','oranges':'Naranjas',
    'beef chuck':'Aguja de ternera','beef cut':'Ternera','beef':'Ternera','beef mince':'Carne picada de ternera',
    'lamb mince':'Cordero picado','pork mince':'Carne picada de cerdo','beef & pork mince':'Carne picada mixta (ternera y cerdo)','whole chicken':'Pollo entero',
    'chicken thighs':'Muslos de pollo','chicken breasts':'Pechugas de pollo','chicken wings':'Alitas de pollo','chicken drumsticks':'Jamoncitos de pollo',
    'pork shoulder':'Paletilla de cerdo','pork belly':'Panceta de cerdo','lamb shoulder':'Paletilla de cordero',
    'bacon':'Bacon','guanciale':'Guanciale','pancetta':'Panceta italiana','prosciutto':'Jamón serrano','chorizo':'Chorizo','sausages':'Salchichas',
    'salmon':'Salmón','cod':'Bacalao','tuna':'Atún','prawns':'Gambas','mussels':'Mejillones','clams':'Almejas','anchovies':'Anchoas','sardines':'Sardinas',
    'eggs':'Huevos','egg yolks':'Yemas','egg whites':'Claras','milk':'Leche','cream':'Nata','yoghurt':'Yogur',
    'parmesan':'Parmesano','pecorino':'Pecorino','mozzarella':'Mozzarella','feta':'Feta','ricotta':'Ricotta',
    'cheddar':'Cheddar','gruyère':'Gruyère','kefalotyri':'Kefalotyri',
    'grated parmesan':'Parmesano rallado','grated kefalotyri':'Kefalotyri rallado','grated pecorino':'Pecorino rallado','béchamel':'Bechamel',
    'spaghetti':'Espaguetis','penne':'Penne','rigatoni':'Rigatoni','pasta':'Pasta','rice':'Arroz',
    'arborio':'Arroz Arborio','bomba rice':'Arroz Bomba','basmati rice':'Arroz basmati','jasmine rice':'Arroz jazmín',
    'chickpeas':'Garbanzos','lentils':'Lentejas','kidney beans':'Alubias rojas','black beans':'Frijoles negros','white beans':'Alubias blancas',
    'white wine':'Vino blanco','red wine':'Vino tinto','dry white wine':'Vino blanco seco','dry red wine':'Vino tinto seco','cognac':'Coñac',
    'phyllo pastry':'Masa filo','shortcrust pastry':'Masa quebrada','day-old white bread':'Pan blanco del día anterior','breadcrumbs':'Pan rallado',
    'salt':'Sal','black pepper':'Pimienta negra','olive oil':'Aceite de oliva','neutral oil':'Aceite neutro','sesame oil':'Aceite de sésamo',
    'sugar':'Azúcar','brown sugar':'Azúcar moreno','honey':'Miel','flour':'Harina','butter':'Mantequilla','water':'Agua','bay leaves':'Hojas de laurel',
    'vinegar':'Vinagre','red wine vinegar':'Vinagre de vino tinto','soy sauce':'Salsa de soja','fish sauce':'Salsa de pescado','oyster sauce':'Salsa de ostras',
    'paprika':'Pimentón','smoked paprika':'Pimentón ahumado','sweet paprika':'Pimentón dulce',
    'cumin':'Comino','ground cumin':'Comino molido',
    'cinnamon':'Canela','ground cinnamon':'Canela molida','coriander':'Coriandro (semillas)','ground coriander':'Coriandro molido',
    'turmeric':'Cúrcuma','ground turmeric':'Cúrcuma molida',
    'garam masala':'Garam masala','kashmiri chilli':'Chile de Cachemira','chilli flakes':'Copos de chile','baking powder':'Levadura química',
    'saffron':'Azafrán','saffron threads':'Hebras de azafrán','nutmeg':'Nuez moscada','allspice':'Pimienta de Jamaica',
    'cloves':'Clavos','cardamom':'Cardamomo','mustard seeds':'Semillas de mostaza','ras el hanout':'Ras el hanout','ghee':'Ghee',
    'dried thyme':'Tomillo seco','dried oregano':'Orégano seco','bouquet garni':'Bouquet garni',
    'chicken stock':'Caldo de pollo','beef stock':'Caldo de ternera','vegetable stock':'Caldo de verduras','fish stock':'Caldo de pescado','lamb stock':'Caldo de cordero',
    'coconut milk':'Leche de coco','coconut cream':'Crema de coco','dashi':'Dashi','dashi stock':'Caldo dashi',
    'almonds':'Almendras','walnuts':'Nueces','pistachios':'Pistachos','dried apricots':'Orejones de albaricoque','raisins':'Pasas',
    'dark chocolate':'Chocolate negro','cocoa powder':'Cacao en polvo',
    'aonori':'Aonori','katsuobushi':'Katsuobushi','nori':'Nori','kecap manis':'Kecap manis',
    'pearl onions':'Cebollitas francesas','preserved lemon':'Limón encurtido','fresh herbs':'Hierbas frescas',
    // Long-tail items added round 4 — pork/cream cheese/peach/pomegranate/
    // lasagna sheets/tomato sauce/lime juice/lemon juice — were leaking as
    // English in non-EN PDFs because they had no canonical entry.
    'pork':'Cerdo', 'cream cheese':'Queso crema', 'peach':'Melocotón', 'pomegranate':'Granada', 'lasagna sheets':'Láminas de lasaña', 'tomato sauce':'Salsa de tomate', 'lime juice':'Zumo de lima', 'lemon juice':'Zumo de limón',
  },
  /* Italian / Italiano */
  it: {
    'onion':'Cipolla','red onion':'Cipolla rossa','spring onions':'Cipollotti','shallot':'Scalogno',
    'garlic':'Aglio','ginger':'Zenzero',
    'tomatoes':'Pomodori','canned tomatoes':'Pomodori pelati','tomato paste':'Concentrato di pomodoro','tomato passata':'Passata di pomodoro',
    'potatoes':'Patate','sweet potato':'Patata dolce',
    'carrots':'Carote','celery':'Sedano','celeriac':'Sedano rapa','parsnip':'Pastinaca','fennel':'Finocchio',
    'bell peppers':'Peperoni','fresh chillies':'Peperoncini freschi',
    'cucumber':'Cetriolo','courgette':'Zucchine','aubergine':'Melanzane','squash':'Zucca',
    'spinach':'Spinaci','rocket':'Rucola','lettuce':'Lattuga','cabbage':'Cavolo','kale':'Cavolo riccio','swiss chard':'Bietola',
    'broccoli':'Broccoli','cauliflower':'Cavolfiore',
    'mushrooms':'Funghi','specialty mushrooms':'Funghi pregiati',
    'fresh parsley':'Prezzemolo','fresh coriander':'Coriandolo fresco','fresh basil':'Basilico','fresh mint':'Menta',
    'fresh dill':'Aneto','fresh thyme':'Timo','fresh rosemary':'Rosmarino','fresh sage':'Salvia','fresh chives':'Erba cipollina',
    'lemongrass':'Citronella','kaffir lime leaves':'Foglie di lime kaffir',
    'lemons':'Limoni','limes':'Lime','oranges':'Arance',
    'beef chuck':'Cappello del prete','beef cut':'Manzo','beef':'Manzo','beef mince':'Macinato di manzo',
    'lamb mince':'Macinato di agnello','pork mince':'Macinato di maiale','beef & pork mince':'Macinato misto (manzo e maiale)','whole chicken':'Pollo intero',
    'chicken thighs':'Cosce di pollo','chicken breasts':'Petti di pollo','chicken wings':'Alette di pollo','chicken drumsticks':'Fusi di pollo',
    'pork shoulder':'Spalla di maiale','pork belly':'Pancia di maiale','lamb shoulder':'Spalla di agnello',
    'bacon':'Pancetta affumicata','guanciale':'Guanciale','pancetta':'Pancetta','prosciutto':'Prosciutto','chorizo':'Chorizo','sausages':'Salsicce',
    'salmon':'Salmone','cod':'Merluzzo','tuna':'Tonno','prawns':'Gamberi','mussels':'Cozze','clams':'Vongole','anchovies':'Acciughe','sardines':'Sardine',
    'eggs':'Uova','egg yolks':'Tuorli','egg whites':'Albumi','milk':'Latte','cream':'Panna','yoghurt':'Yogurt',
    'parmesan':'Parmigiano','pecorino':'Pecorino','mozzarella':'Mozzarella','feta':'Feta','ricotta':'Ricotta',
    'cheddar':'Cheddar','gruyère':'Gruyère','kefalotyri':'Kefalotyri',
    'grated parmesan':'Parmigiano grattugiato','grated kefalotyri':'Kefalotyri grattugiato','grated pecorino':'Pecorino grattugiato','béchamel':'Besciamella',
    'spaghetti':'Spaghetti','penne':'Penne','rigatoni':'Rigatoni','pasta':'Pasta','rice':'Riso',
    'arborio':'Riso Arborio','bomba rice':'Riso Bomba','basmati rice':'Riso basmati','jasmine rice':'Riso jasmine',
    'chickpeas':'Ceci','lentils':'Lenticchie','kidney beans':'Fagioli rossi','black beans':'Fagioli neri','white beans':'Fagioli bianchi',
    'white wine':'Vino bianco','red wine':'Vino rosso','dry white wine':'Vino bianco secco','dry red wine':'Vino rosso secco','cognac':'Cognac',
    'phyllo pastry':'Pasta fillo','shortcrust pastry':'Pasta brisée','day-old white bread':'Pane bianco raffermo','breadcrumbs':'Pangrattato',
    'salt':'Sale','black pepper':'Pepe nero','olive oil':'Olio d\'oliva','neutral oil':'Olio neutro','sesame oil':'Olio di sesamo',
    'sugar':'Zucchero','brown sugar':'Zucchero di canna','honey':'Miele','flour':'Farina','butter':'Burro','water':'Acqua','bay leaves':'Foglie di alloro',
    'vinegar':'Aceto','red wine vinegar':'Aceto di vino rosso','soy sauce':'Salsa di soia','fish sauce':'Salsa di pesce','oyster sauce':'Salsa di ostriche',
    'paprika':'Paprika','smoked paprika':'Paprika affumicata','sweet paprika':'Paprika dolce',
    'cumin':'Cumino','ground cumin':'Cumino macinato',
    'cinnamon':'Cannella','ground cinnamon':'Cannella macinata','coriander':'Coriandolo (semi)','ground coriander':'Coriandolo macinato',
    'turmeric':'Curcuma','ground turmeric':'Curcuma macinata',
    'garam masala':'Garam masala','kashmiri chilli':'Peperoncino del Kashmir','chilli flakes':'Fiocchi di peperoncino','baking powder':'Lievito chimico',
    'saffron':'Zafferano','saffron threads':'Pistilli di zafferano','nutmeg':'Noce moscata','allspice':'Pimento',
    'cloves':'Chiodi di garofano','cardamom':'Cardamomo','mustard seeds':'Semi di senape','ras el hanout':'Ras el hanout','ghee':'Ghee',
    'dried thyme':'Timo essiccato','dried oregano':'Origano essiccato','bouquet garni':'Bouquet garni',
    'chicken stock':'Brodo di pollo','beef stock':'Brodo di manzo','vegetable stock':'Brodo vegetale','fish stock':'Brodo di pesce','lamb stock':'Brodo di agnello',
    'coconut milk':'Latte di cocco','coconut cream':'Crema di cocco','dashi':'Dashi','dashi stock':'Brodo dashi',
    'almonds':'Mandorle','walnuts':'Noci','pistachios':'Pistacchi','dried apricots':'Albicocche secche','raisins':'Uvetta',
    'dark chocolate':'Cioccolato fondente','cocoa powder':'Cacao in polvere',
    'aonori':'Aonori','katsuobushi':'Katsuobushi','nori':'Nori','kecap manis':'Kecap manis',
    'pearl onions':'Cipolline borettane','preserved lemon':'Limone in salamoia','fresh herbs':'Erbe aromatiche',
    // Long-tail items added round 4 — pork/cream cheese/peach/pomegranate/
    // lasagna sheets/tomato sauce/lime juice/lemon juice — were leaking as
    // English in non-EN PDFs because they had no canonical entry.
    'pork':'Maiale', 'cream cheese':'Formaggio cremoso', 'peach':'Pesca', 'pomegranate':'Melograno', 'lasagna sheets':'Sfoglie di lasagna', 'tomato sauce':'Salsa di pomodoro', 'lime juice':'Succo di lime', 'lemon juice':'Succo di limone',
  },
  /* Portuguese / Português */
  pt: {
    'onion':'Cebola','red onion':'Cebola roxa','spring onions':'Cebolinho','shallot':'Chalota',
    'garlic':'Alho','ginger':'Gengibre',
    'tomatoes':'Tomates','canned tomatoes':'Tomate em lata','tomato paste':'Concentrado de tomate','tomato passata':'Polpa de tomate',
    'potatoes':'Batatas','sweet potato':'Batata-doce',
    'carrots':'Cenouras','celery':'Aipo','celeriac':'Aipo-rábano','parsnip':'Cherovia','fennel':'Funcho',
    'bell peppers':'Pimentos','fresh chillies':'Malaguetas frescas',
    'cucumber':'Pepino','courgette':'Courgette','aubergine':'Beringela','squash':'Abóbora',
    'spinach':'Espinafres','rocket':'Rúcula','lettuce':'Alface','cabbage':'Couve','kale':'Couve-galega','swiss chard':'Acelga',
    'broccoli':'Brócolos','cauliflower':'Couve-flor',
    'mushrooms':'Cogumelos','specialty mushrooms':'Cogumelos selvagens',
    'fresh parsley':'Salsa','fresh coriander':'Coentros','fresh basil':'Manjericão','fresh mint':'Hortelã',
    'fresh dill':'Endro','fresh thyme':'Tomilho','fresh rosemary':'Alecrim','fresh sage':'Salva','fresh chives':'Cebolinho',
    'lemongrass':'Capim-limão','kaffir lime leaves':'Folhas de lima kaffir',
    'lemons':'Limões','limes':'Limas','oranges':'Laranjas',
    'beef chuck':'Acém de vaca','beef cut':'Vaca','beef':'Vaca','beef mince':'Carne picada de vaca',
    'lamb mince':'Carne picada de borrego','pork mince':'Carne picada de porco','beef & pork mince':'Carne picada mista (vaca e porco)','whole chicken':'Frango inteiro',
    'chicken thighs':'Coxas de frango','chicken breasts':'Peitos de frango','chicken wings':'Asas de frango','chicken drumsticks':'Pernas de frango',
    'pork shoulder':'Pá de porco','pork belly':'Barriga de porco','lamb shoulder':'Pá de borrego',
    'bacon':'Bacon','guanciale':'Guanciale','pancetta':'Pancetta','prosciutto':'Presunto','chorizo':'Chouriço','sausages':'Salsichas',
    'salmon':'Salmão','cod':'Bacalhau','tuna':'Atum','prawns':'Camarão','mussels':'Mexilhões','clams':'Amêijoas','anchovies':'Anchovas','sardines':'Sardinhas',
    'eggs':'Ovos','egg yolks':'Gemas','egg whites':'Claras','milk':'Leite','cream':'Natas','yoghurt':'Iogurte',
    'parmesan':'Parmesão','pecorino':'Pecorino','mozzarella':'Mozzarella','feta':'Feta','ricotta':'Ricotta',
    'cheddar':'Cheddar','gruyère':'Gruyère','kefalotyri':'Kefalotyri',
    'grated parmesan':'Parmesão ralado','grated kefalotyri':'Kefalotyri ralado','grated pecorino':'Pecorino ralado','béchamel':'Béchamel',
    'spaghetti':'Esparguete','penne':'Penne','rigatoni':'Rigatoni','pasta':'Massa','rice':'Arroz',
    'arborio':'Arroz Arborio','bomba rice':'Arroz Bomba','basmati rice':'Arroz basmati','jasmine rice':'Arroz jasmim',
    'chickpeas':'Grão-de-bico','lentils':'Lentilhas','kidney beans':'Feijão encarnado','black beans':'Feijão preto','white beans':'Feijão branco',
    'white wine':'Vinho branco','red wine':'Vinho tinto','dry white wine':'Vinho branco seco','dry red wine':'Vinho tinto seco','cognac':'Cognac',
    'phyllo pastry':'Massa filo','shortcrust pastry':'Massa quebrada','day-old white bread':'Pão branco do dia anterior','breadcrumbs':'Pão ralado',
    'salt':'Sal','black pepper':'Pimenta-preta','olive oil':'Azeite','neutral oil':'Óleo neutro','sesame oil':'Óleo de sésamo',
    'sugar':'Açúcar','brown sugar':'Açúcar mascavado','honey':'Mel','flour':'Farinha','butter':'Manteiga','water':'Água','bay leaves':'Folhas de louro',
    'vinegar':'Vinagre','red wine vinegar':'Vinagre de vinho tinto','soy sauce':'Molho de soja','fish sauce':'Molho de peixe','oyster sauce':'Molho de ostra',
    'paprika':'Paprica','smoked paprika':'Paprica fumada','sweet paprika':'Paprica doce',
    'cumin':'Cominhos','ground cumin':'Cominhos moídos',
    'cinnamon':'Canela','ground cinnamon':'Canela moída','coriander':'Coentros (sementes)','ground coriander':'Coentros moídos',
    'turmeric':'Curcuma','ground turmeric':'Curcuma moída',
    'garam masala':'Garam masala','kashmiri chilli':'Pimenta da Caxemira','chilli flakes':'Flocos de pimenta','baking powder':'Fermento em pó',
    'saffron':'Açafrão','saffron threads':'Estigmas de açafrão','nutmeg':'Noz-moscada','allspice':'Pimenta-da-jamaica',
    'cloves':'Cravinho','cardamom':'Cardamomo','mustard seeds':'Sementes de mostarda','ras el hanout':'Ras el hanout','ghee':'Ghee',
    'dried thyme':'Tomilho seco','dried oregano':'Orégãos secos','bouquet garni':'Bouquet garni',
    'chicken stock':'Caldo de galinha','beef stock':'Caldo de carne','vegetable stock':'Caldo de legumes','fish stock':'Caldo de peixe','lamb stock':'Caldo de borrego',
    'coconut milk':'Leite de coco','coconut cream':'Creme de coco','dashi':'Dashi','dashi stock':'Caldo dashi',
    'almonds':'Amêndoas','walnuts':'Nozes','pistachios':'Pistácios','dried apricots':'Damascos secos','raisins':'Passas',
    'dark chocolate':'Chocolate negro','cocoa powder':'Cacau em pó',
    'aonori':'Aonori','katsuobushi':'Katsuobushi','nori':'Nori','kecap manis':'Kecap manis',
    'pearl onions':'Cebolinhas pérola','preserved lemon':'Limão em conserva','fresh herbs':'Ervas aromáticas',
    // Long-tail items added round 4 — pork/cream cheese/peach/pomegranate/
    // lasagna sheets/tomato sauce/lime juice/lemon juice — were leaking as
    // English in non-EN PDFs because they had no canonical entry.
    'pork':'Porco', 'cream cheese':'Cream cheese', 'peach':'Pêssego', 'pomegranate':'Romã', 'lasagna sheets':'Folhas de lasanha', 'tomato sauce':'Molho de tomate', 'lime juice':'Suco de lima', 'lemon juice':'Suco de limão',
  },
  /* Russian / Русский */
  ru: {
    "onion":"Лук","red onion":"Красный лук","spring onions":"Зелёный лук","shallot":"Лук-шалот",
    "garlic":"Чеснок","ginger":"Имбирь",
    "tomatoes":"Помидоры","canned tomatoes":"Консервированные помидоры","tomato paste":"Томатная паста","tomato passata":"Томатное пюре пассата",
    "potatoes":"Картофель","sweet potato":"Батат",
    "carrots":"Морковь","celery":"Сельдерей","celeriac":"Корневой сельдерей","parsnip":"Пастернак","fennel":"Фенхель",
    "bell peppers":"Болгарский перец","fresh chillies":"Свежий перец чили",
    "cucumber":"Огурец","courgette":"Кабачок цукини","aubergine":"Баклажан","squash":"Тыква",
    "spinach":"Шпинат","rocket":"Руккола","lettuce":"Салат-латук","cabbage":"Капуста","kale":"Капуста кале","swiss chard":"Мангольд",
    "broccoli":"Брокколи","cauliflower":"Цветная капуста",
    "mushrooms":"Шампиньоны","specialty mushrooms":"Лесные грибы",
    "fresh parsley":"Петрушка","fresh coriander":"Кинза","fresh basil":"Базилик","fresh mint":"Мята",
    "fresh dill":"Укроп","fresh thyme":"Свежий тимьян","fresh rosemary":"Свежий розмарин","fresh sage":"Свежий шалфей","fresh chives":"Шнитт-лук",
    "lemongrass":"Лемонграсс","kaffir lime leaves":"Листья кафрского лайма",
    "lemons":"Лимоны","limes":"Лаймы","oranges":"Апельсины",
    "beef chuck":"Говяжья лопатка","beef cut":"Говядина","beef":"Говядина","beef mince":"Говяжий фарш",
    "lamb mince":"Фарш из баранины","pork mince":"Свиной фарш","beef & pork mince":"Смешанный фарш (говядина и свинина)","whole chicken":"Целая курица",
    "chicken thighs":"Куриные бёдра","chicken breasts":"Куриная грудка","chicken wings":"Куриные крылышки","chicken drumsticks":"Куриные голени",
    "pork shoulder":"Свиная лопатка","pork belly":"Свиная грудинка","lamb shoulder":"Бараньи лопатки",
    "bacon":"Бекон","guanciale":"Гуанчале","pancetta":"Панчетта","prosciutto":"Прошутто","chorizo":"Чоризо","sausages":"Сосиски",
    "salmon":"Лосось","cod":"Треска","tuna":"Тунец","prawns":"Креветки","mussels":"Мидии","clams":"Моллюски","anchovies":"Анчоусы","sardines":"Сардины",
    "eggs":"Яйца","egg yolks":"Яичные желтки","egg whites":"Яичные белки",
    "milk":"Молоко","cream":"Сливки","yoghurt":"Йогурт",
    "parmesan":"Пармезан","pecorino":"Пекорино","mozzarella":"Моцарелла","feta":"Фета","ricotta":"Рикотта",
    "cheddar":"Чеддер","gruyère":"Грюйер","kefalotyri":"Кефалотири",
    "grated parmesan":"Тёртый пармезан","grated kefalotyri":"Тёртый кефалотири","grated pecorino":"Тёртый пекорино","béchamel":"Соус бешамель",
    "spaghetti":"Спагетти","penne":"Пенне","rigatoni":"Ригатони","pasta":"Паста","rice":"Рис",
    "arborio":"Рис арборио","bomba rice":"Рис бомба","basmati rice":"Рис басмати","jasmine rice":"Жасминовый рис",
    "chickpeas":"Нут","lentils":"Чечевица","kidney beans":"Красная фасоль","black beans":"Чёрная фасоль","white beans":"Белая фасоль",
    "white wine":"Белое вино","red wine":"Красное вино","dry white wine":"Сухое белое вино","dry red wine":"Сухое красное вино","cognac":"Коньяк",
    "phyllo pastry":"Тесто фило","shortcrust pastry":"Песочное тесто","day-old white bread":"Чёрствый белый хлеб","breadcrumbs":"Панировочные сухари",
    "salt":"Соль","black pepper":"Чёрный перец",
    "olive oil":"Оливковое масло","neutral oil":"Растительное масло","sesame oil":"Кунжутное масло",
    "sugar":"Сахар","brown sugar":"Коричневый сахар","honey":"Мёд",
    "flour":"Мука","butter":"Сливочное масло","water":"Вода","bay leaves":"Лавровый лист",
    "vinegar":"Уксус","red wine vinegar":"Красный винный уксус","soy sauce":"Соевый соус","fish sauce":"Рыбный соус","oyster sauce":"Устричный соус",
    "paprika":"Паприка","smoked paprika":"Копчёная паприка","sweet paprika":"Сладкая паприка",
    "cumin":"Зира","ground cumin":"Молотая зира",
    "cinnamon":"Корица","ground cinnamon":"Молотая корица",
    "coriander":"Кориандр (семена)","ground coriander":"Молотый кориандр",
    "turmeric":"Куркума","ground turmeric":"Молотая куркума",
    "garam masala":"Гарам масала","kashmiri chilli":"Кашмирский чили","chilli flakes":"Хлопья чили","baking powder":"Разрыхлитель",
    "saffron":"Шафран","saffron threads":"Нити шафрана","nutmeg":"Мускатный орех","allspice":"Душистый перец",
    "cloves":"Гвоздика","cardamom":"Кардамон","mustard seeds":"Семена горчицы","ras el hanout":"Рас-эль-ханут","ghee":"Топлёное масло гхи",
    "dried thyme":"Сушёный тимьян","dried oregano":"Сушёный орегано","bouquet garni":"Букет гарни",
    "chicken stock":"Куриный бульон","beef stock":"Говяжий бульон","vegetable stock":"Овощной бульон","fish stock":"Рыбный бульон","lamb stock":"Бульон из баранины",
    "coconut milk":"Кокосовое молоко","coconut cream":"Кокосовые сливки","dashi":"Даси","dashi stock":"Бульон даси",
    "almonds":"Миндаль","walnuts":"Грецкие орехи","pistachios":"Фисташки","dried apricots":"Курага","raisins":"Изюм",
    "dark chocolate":"Тёмный шоколад","cocoa powder":"Какао-порошок",
    "aonori":"Аонори","katsuobushi":"Кацуобуси","nori":"Нори","kecap manis":"Кечап манис",
    "pearl onions":"Лук-севок","preserved lemon":"Солёный лимон","fresh herbs":"Свежая зелень",
    // Long-tail items added round 4 — pork/cream cheese/peach/pomegranate/
    // lasagna sheets/tomato sauce/lime juice/lemon juice — were leaking as
    // English in non-EN PDFs because they had no canonical entry.
    "pork":"Свинина", "cream cheese":"Сливочный сыр", "peach":"Персик", "pomegranate":"Гранат", "lasagna sheets":"Листы лазаньи", "tomato sauce":"Томатный соус", "lime juice":"Сок лайма", "lemon juice":"Лимонный сок",
  },
  /* Arabic / العربية */
  ar: {
    "onion":"بصل","red onion":"بصل أحمر","spring onions":"بصل أخضر","shallot":"كراث",
    "garlic":"ثوم","ginger":"زنجبيل",
    "tomatoes":"طماطم","canned tomatoes":"طماطم معلبة","tomato paste":"صلصة طماطم مركزة","tomato passata":"عصير طماطم مصفى",
    "potatoes":"بطاطس","sweet potato":"بطاطا حلوة",
    "carrots":"جزر","celery":"كرفس","celeriac":"جذر الكرفس","parsnip":"جزر أبيض","fennel":"شمر",
    "bell peppers":"فلفل رومي","fresh chillies":"فلفل حار طازج",
    "cucumber":"خيار","courgette":"كوسة","aubergine":"باذنجان","squash":"قرع",
    "spinach":"سبانخ","rocket":"جرجير","lettuce":"خس","cabbage":"ملفوف","kale":"كرنب لاسيناتو","swiss chard":"سلق",
    "broccoli":"بروكلي","cauliflower":"قرنبيط",
    "mushrooms":"فطر","specialty mushrooms":"فطر بري",
    "fresh parsley":"بقدونس طازج","fresh coriander":"كزبرة طازجة","fresh basil":"ريحان طازج","fresh mint":"نعناع طازج",
    "fresh dill":"شبت طازج","fresh thyme":"زعتر طازج","fresh rosemary":"إكليل الجبل طازج","fresh sage":"ميرمية طازجة","fresh chives":"ثوم معمر طازج",
    "lemongrass":"حشيشة الليمون","kaffir lime leaves":"أوراق ليمون الكافير",
    "lemons":"ليمون","limes":"ليمون أخضر","oranges":"برتقال",
    "beef chuck":"كتف بقري","beef cut":"لحم بقري","beef":"لحم بقري","beef mince":"لحم بقري مفروم",
    "lamb mince":"لحم ضأن مفروم","pork mince":"لحم خنزير مفروم","beef & pork mince":"لحم مفروم مشكل (بقر وخنزير)","whole chicken":"دجاجة كاملة",
    "chicken thighs":"أفخاذ دجاج","chicken breasts":"صدور دجاج","chicken wings":"أجنحة دجاج","chicken drumsticks":"أوراك دجاج",
    "pork shoulder":"كتف خنزير","pork belly":"بطن خنزير","lamb shoulder":"كتف ضأن",
    "bacon":"لحم مقدد","guanciale":"غوانتشاله","pancetta":"بانشيتا","prosciutto":"بروشوتو","chorizo":"تشوريزو","sausages":"نقانق",
    "salmon":"سلمون","cod":"سمك القد","tuna":"تونة","prawns":"جمبري","mussels":"بلح البحر","clams":"محار","anchovies":"أنشوجة","sardines":"سردين",
    "eggs":"بيض","egg yolks":"صفار البيض","egg whites":"بياض البيض",
    "milk":"حليب","cream":"كريمة","yoghurt":"زبادي",
    "parmesan":"بارميزان","pecorino":"بيكورينو","mozzarella":"موزاريلا","feta":"فيتا","ricotta":"ريكوتا",
    "cheddar":"شيدر","gruyère":"غرويير","kefalotyri":"كفالوتيري",
    "grated parmesan":"بارميزان مبشور","grated kefalotyri":"كفالوتيري مبشور","grated pecorino":"بيكورينو مبشور","béchamel":"صلصة البشاميل",
    "spaghetti":"سباغيتي","penne":"بيني","rigatoni":"ريغاتوني","pasta":"معكرونة","rice":"أرز",
    "arborio":"أرز أربوريو","bomba rice":"أرز بومبا","basmati rice":"أرز بسمتي","jasmine rice":"أرز الياسمين",
    "chickpeas":"حمص","lentils":"عدس","kidney beans":"فاصولياء حمراء","black beans":"فاصولياء سوداء","white beans":"فاصولياء بيضاء",
    "white wine":"نبيذ أبيض","red wine":"نبيذ أحمر","dry white wine":"نبيذ أبيض جاف","dry red wine":"نبيذ أحمر جاف","cognac":"كونياك",
    "phyllo pastry":"عجينة الفيلو","shortcrust pastry":"عجينة هشة","day-old white bread":"خبز أبيض يابس","breadcrumbs":"بقسماط",
    "salt":"ملح","black pepper":"فلفل أسود",
    "olive oil":"زيت زيتون","neutral oil":"زيت نباتي","sesame oil":"زيت السمسم",
    "sugar":"سكر","brown sugar":"سكر بني","honey":"عسل",
    "flour":"دقيق","butter":"زبدة","water":"ماء","bay leaves":"ورق الغار",
    "vinegar":"خل","red wine vinegar":"خل النبيذ الأحمر","soy sauce":"صلصة الصويا","fish sauce":"صلصة السمك","oyster sauce":"صلصة المحار",
    "paprika":"بابريكا","smoked paprika":"بابريكا مدخنة","sweet paprika":"بابريكا حلوة",
    "cumin":"كمون","ground cumin":"كمون مطحون",
    "cinnamon":"قرفة","ground cinnamon":"قرفة مطحونة",
    "coriander":"كزبرة (بذور)","ground coriander":"كزبرة مطحونة",
    "turmeric":"كركم","ground turmeric":"كركم مطحون",
    "garam masala":"غارام ماسالا","kashmiri chilli":"فلفل كشميري","chilli flakes":"رقائق الفلفل الحار","baking powder":"بيكنغ باودر",
    "saffron":"زعفران","saffron threads":"خيوط الزعفران","nutmeg":"جوزة الطيب","allspice":"بهار حلو",
    "cloves":"قرنفل","cardamom":"هيل","mustard seeds":"بذور الخردل","ras el hanout":"رأس الحانوت","ghee":"سمن",
    "dried thyme":"زعتر مجفف","dried oregano":"أوريغانو مجفف","bouquet garni":"باقة أعشاب",
    "chicken stock":"مرق دجاج","beef stock":"مرق لحم","vegetable stock":"مرق خضار","fish stock":"مرق سمك","lamb stock":"مرق ضأن",
    "coconut milk":"حليب جوز الهند","coconut cream":"كريمة جوز الهند","dashi":"داشي","dashi stock":"مرق داشي",
    "almonds":"لوز","walnuts":"جوز","pistachios":"فستق","dried apricots":"مشمش مجفف","raisins":"زبيب",
    "dark chocolate":"شوكولاتة داكنة","cocoa powder":"مسحوق كاكاو",
    "aonori":"أونوري","katsuobushi":"كاتسوبوشي","nori":"نوري","kecap manis":"كيكاب مانيس",
    "pearl onions":"بصل لؤلؤي","preserved lemon":"ليمون مخلل","fresh herbs":"أعشاب طازجة",
    // Long-tail items added round 4 — pork/cream cheese/peach/pomegranate/
    // lasagna sheets/tomato sauce/lime juice/lemon juice — were leaking as
    // English in non-EN PDFs because they had no canonical entry.
    "pork":"لحم خنزير", "cream cheese":"جبنة كريمية", "peach":"خوخ", "pomegranate":"رمان", "lasagna sheets":"شرائح اللازانيا", "tomato sauce":"صلصة الطماطم", "lime juice":"عصير ليمون أخضر", "lemon juice":"عصير الليمون",
  },
  /* Turkish / Türkçe */
  tr: {
    "onion":"Soğan","red onion":"Kırmızı soğan","spring onions":"Taze soğan","shallot":"Arpacık soğanı",
    "garlic":"Sarımsak","ginger":"Zencefil",
    "tomatoes":"Domates","canned tomatoes":"Konserve domates","tomato paste":"Domates salçası","tomato passata":"Domates püresi (passata)",
    "potatoes":"Patates","sweet potato":"Tatlı patates",
    "carrots":"Havuç","celery":"Sap kerevizi","celeriac":"Kök kereviz","parsnip":"Yaban havucu","fennel":"Rezene",
    "bell peppers":"Dolmalık biber","fresh chillies":"Taze acı biber",
    "cucumber":"Salatalık","courgette":"Kabak","aubergine":"Patlıcan","squash":"Bal kabağı",
    "spinach":"Ispanak","rocket":"Roka","lettuce":"Marul","cabbage":"Lahana","kale":"Karalahana","swiss chard":"Pazı",
    "broccoli":"Brokoli","cauliflower":"Karnabahar",
    "mushrooms":"Mantar","specialty mushrooms":"Özel mantar çeşitleri",
    "fresh parsley":"Maydanoz","fresh coriander":"Taze kişniş","fresh basil":"Taze fesleğen","fresh mint":"Taze nane",
    "fresh dill":"Taze dereotu","fresh thyme":"Taze kekik","fresh rosemary":"Taze biberiye","fresh sage":"Taze adaçayı","fresh chives":"Frenk soğanı",
    "lemongrass":"Limon otu","kaffir lime leaves":"Kaffir misket limonu yaprağı",
    "lemons":"Limon","limes":"Misket limonu","oranges":"Portakal",
    "beef chuck":"Dana kürek","beef cut":"Dana eti","beef":"Dana eti","beef mince":"Dana kıyma",
    "lamb mince":"Kuzu kıyma","pork mince":"Domuz kıyma","beef & pork mince":"Karışık kıyma (dana-domuz)","whole chicken":"Bütün tavuk",
    "chicken thighs":"Tavuk but","chicken breasts":"Tavuk göğsü","chicken wings":"Tavuk kanat","chicken drumsticks":"Tavuk baget",
    "pork shoulder":"Domuz kürek","pork belly":"Domuz pastırması (göbek)","lamb shoulder":"Kuzu kürek",
    "bacon":"Beykın","guanciale":"Guanciale","pancetta":"Pancetta","prosciutto":"Prosciutto","chorizo":"Chorizo","sausages":"Sosis",
    "salmon":"Somon","cod":"Morina","tuna":"Ton balığı","prawns":"Karides","mussels":"Midye","clams":"Deniz tarağı","anchovies":"Hamsi","sardines":"Sardalye",
    "eggs":"Yumurta","egg yolks":"Yumurta sarısı","egg whites":"Yumurta akı",
    "milk":"Süt","cream":"Krema","yoghurt":"Yoğurt",
    "parmesan":"Parmesan","pecorino":"Pecorino","mozzarella":"Mozzarella","feta":"Beyaz peynir (feta)","ricotta":"Ricotta",
    "cheddar":"Çedar","gruyère":"Gruyère","kefalotyri":"Kefalotyri",
    "grated parmesan":"Rendelenmiş Parmesan","grated kefalotyri":"Rendelenmiş Kefalotyri","grated pecorino":"Rendelenmiş Pecorino","béchamel":"Beşamel sos",
    "spaghetti":"Spagetti","penne":"Penne","rigatoni":"Rigatoni","pasta":"Makarna","rice":"Pirinç",
    "arborio":"Arborio pirinci","bomba rice":"Bomba pirinci","basmati rice":"Basmati pirinci","jasmine rice":"Yasemin pirinci",
    "chickpeas":"Nohut","lentils":"Mercimek","kidney beans":"Barbunya","black beans":"Siyah fasulye","white beans":"Kuru fasulye",
    "white wine":"Beyaz şarap","red wine":"Kırmızı şarap","dry white wine":"Sek beyaz şarap","dry red wine":"Sek kırmızı şarap","cognac":"Konyak",
    "phyllo pastry":"Yufka","shortcrust pastry":"Kıyır hamur","day-old white bread":"Bayat beyaz ekmek","breadcrumbs":"Galeta unu",
    "salt":"Tuz","black pepper":"Karabiber",
    "olive oil":"Zeytinyağı","neutral oil":"Nötr sıvı yağ","sesame oil":"Susam yağı",
    "sugar":"Şeker","brown sugar":"Esmer şeker","honey":"Bal",
    "flour":"Un","butter":"Tereyağı","water":"Su","bay leaves":"Defne yaprağı",
    "vinegar":"Sirke","red wine vinegar":"Kırmızı şarap sirkesi","soy sauce":"Soya sosu","fish sauce":"Balık sosu","oyster sauce":"İstiridye sosu",
    "paprika":"Tatlı toz biber","smoked paprika":"Tütsülenmiş kırmızı toz biber","sweet paprika":"Tatlı kırmızı toz biber",
    "cumin":"Kimyon","ground cumin":"Toz kimyon",
    "cinnamon":"Tarçın","ground cinnamon":"Toz tarçın",
    "coriander":"Kişniş (tohum)","ground coriander":"Toz kişniş",
    "turmeric":"Zerdeçal","ground turmeric":"Toz zerdeçal",
    "garam masala":"Garam masala","kashmiri chilli":"Keşmir biberi","chilli flakes":"Pul biber","baking powder":"Kabartma tozu",
    "saffron":"Safran","saffron threads":"Safran telleri","nutmeg":"Hindistan cevizi (muskat)","allspice":"Yenibahar",
    "cloves":"Karanfil","cardamom":"Kakule","mustard seeds":"Hardal tohumu","ras el hanout":"Ras el hanout","ghee":"Sade yağ (ghee)",
    "dried thyme":"Kuru kekik","dried oregano":"Kuru kekik (oregano)","bouquet garni":"Bouquet garni",
    "chicken stock":"Tavuk suyu","beef stock":"Et suyu","vegetable stock":"Sebze suyu","fish stock":"Balık suyu","lamb stock":"Kuzu eti suyu",
    "coconut milk":"Hindistan cevizi sütü","coconut cream":"Hindistan cevizi kreması","dashi":"Dashi","dashi stock":"Dashi suyu",
    "almonds":"Badem","walnuts":"Ceviz","pistachios":"Antep fıstığı","dried apricots":"Kuru kayısı","raisins":"Kuru üzüm",
    "dark chocolate":"Bitter çikolata","cocoa powder":"Kakao",
    "aonori":"Aonori","katsuobushi":"Katsuobushi","nori":"Nori","kecap manis":"Kecap manis",
    "pearl onions":"Arpacık soğanı (inci)","preserved lemon":"Tuzlanmış limon","fresh herbs":"Taze otlar",
    // Long-tail items added round 4 — pork/cream cheese/peach/pomegranate/
    // lasagna sheets/tomato sauce/lime juice/lemon juice — were leaking as
    // English in non-EN PDFs because they had no canonical entry.
    "pork":"Domuz eti", "cream cheese":"Krem peynir", "peach":"Şeftali", "pomegranate":"Nar", "lasagna sheets":"Lazanya yufkası", "tomato sauce":"Domates sosu", "lime juice":"Lime suyu", "lemon juice":"Limon suyu",
  },
  /* Chinese Simplified / zh */
  zh: {
    "onion": "洋葱",
    "red onion": "紫洋葱",
    "spring onions": "葱",
    "shallot": "小葱头",
    "garlic": "大蒜",
    "ginger": "生姜",
    "tomatoes": "番茄",
    "canned tomatoes": "番茄罐头",
    "tomato paste": "番茄膏",
    "tomato passata": "番茄泥",
    "potatoes": "土豆",
    "sweet potato": "红薯",
    "carrots": "胡萝卜",
    "celery": "西芹",
    "celeriac": "根芹",
    "parsnip": "欧防风",
    "fennel": "茴香",
    "bell peppers": "甜椒",
    "fresh chillies": "新鲜辣椒",
    "cucumber": "黄瓜",
    "courgette": "西葫芦",
    "aubergine": "茄子",
    "squash": "南瓜",
    "spinach": "菠菜",
    "rocket": "芝麻菜",
    "lettuce": "生菜",
    "cabbage": "卷心菜",
    "kale": "羽衣甘蓝",
    "swiss chard": "瑞士甜菜",
    "broccoli": "西兰花",
    "cauliflower": "花椰菜",
    "mushrooms": "蘑菇",
    "specialty mushrooms": "特色菌菇",
    "fresh parsley": "新鲜欧芹",
    "fresh coriander": "新鲜香菜",
    "fresh basil": "新鲜罗勒",
    "fresh mint": "新鲜薄荷",
    "fresh dill": "新鲜莳萝",
    "fresh thyme": "新鲜百里香",
    "fresh rosemary": "新鲜迷迭香",
    "fresh sage": "新鲜鼠尾草",
    "fresh chives": "新鲜细香葱",
    "lemongrass": "香茅",
    "kaffir lime leaves": "泰国青柠叶",
    "lemons": "柠檬",
    "limes": "青柠",
    "oranges": "橙子",
    "beef chuck": "牛肩肉",
    "beef cut": "牛肉块",
    "beef": "牛肉",
    "beef mince": "牛肉末",
    "lamb mince": "羊肉末",
    "pork mince": "猪肉末",
    "beef & pork mince": "牛猪混合肉馅",
    "whole chicken": "整鸡",
    "chicken thighs": "鸡腿肉",
    "chicken breasts": "鸡胸肉",
    "chicken wings": "鸡翅",
    "chicken drumsticks": "鸡小腿",
    "pork shoulder": "猪肩肉",
    "pork belly": "五花肉",
    "lamb shoulder": "羊肩肉",
    "bacon": "培根",
    "guanciale": "Guanciale",
    "pancetta": "Pancetta",
    "prosciutto": "Prosciutto",
    "chorizo": "西班牙香肠",
    "sausages": "香肠",
    "salmon": "三文鱼",
    "cod": "鳕鱼",
    "tuna": "金枪鱼",
    "prawns": "大虾",
    "mussels": "贻贝",
    "clams": "蛤蜊",
    "anchovies": "凤尾鱼",
    "sardines": "沙丁鱼",
    "eggs": "鸡蛋",
    "egg yolks": "蛋黄",
    "egg whites": "蛋白",
    "milk": "牛奶",
    "cream": "奶油",
    "yoghurt": "酸奶",
    "parmesan": "帕玛森奶酪",
    "pecorino": "佩克利诺奶酪",
    "mozzarella": "马苏里拉奶酪",
    "feta": "菲达奶酪",
    "ricotta": "里科塔奶酪",
    "cheddar": "切达奶酪",
    "gruyère": "格鲁耶尔奶酪",
    "kefalotyri": "Kefalotyri",
    "grated parmesan": "帕玛森碎",
    "grated kefalotyri": "Kefalotyri 碎",
    "grated pecorino": "佩克利诺碎",
    "béchamel": "白酱",
    "spaghetti": "意大利面",
    "penne": "通心粉",
    "rigatoni": "粗管面",
    "pasta": "意面",
    "rice": "米",
    "arborio": "阿尔博里奥米",
    "bomba rice": "Bomba 米",
    "basmati rice": "印度香米",
    "jasmine rice": "茉莉香米",
    "chickpeas": "鹰嘴豆",
    "lentils": "扁豆",
    "kidney beans": "红芸豆",
    "black beans": "黑豆",
    "white beans": "白芸豆",
    "white wine": "白葡萄酒",
    "red wine": "红葡萄酒",
    "dry white wine": "干白葡萄酒",
    "dry red wine": "干红葡萄酒",
    "cognac": "干邑白兰地",
    "phyllo pastry": "酥皮",
    "shortcrust pastry": "酥皮面团",
    "day-old white bread": "隔夜白面包",
    "breadcrumbs": "面包屑",
    "salt": "盐",
    "black pepper": "黑胡椒",
    "olive oil": "橄榄油",
    "neutral oil": "中性油",
    "sesame oil": "麻油",
    "sugar": "糖",
    "brown sugar": "红糖",
    "honey": "蜂蜜",
    "flour": "面粉",
    "butter": "黄油",
    "water": "水",
    "bay leaves": "月桂叶",
    "vinegar": "醋",
    "red wine vinegar": "红酒醋",
    "soy sauce": "酱油",
    "fish sauce": "鱼露",
    "oyster sauce": "蚝油",
    "paprika": "甜椒粉",
    "smoked paprika": "烟熏甜椒粉",
    "sweet paprika": "甜椒粉",
    "cumin": "孜然",
    "ground cumin": "孜然粉",
    "cinnamon": "肉桂",
    "ground cinnamon": "肉桂粉",
    "coriander": "芫荽籽",
    "ground coriander": "芫荽粉",
    "turmeric": "姜黄",
    "ground turmeric": "姜黄粉",
    "garam masala": "Garam masala",
    "kashmiri chilli": "克什米尔辣椒",
    "chilli flakes": "辣椒碎",
    "baking powder": "泡打粉",
    "saffron": "藏红花",
    "saffron threads": "藏红花丝",
    "nutmeg": "肉豆蔻",
    "allspice": "多香果",
    "cloves": "丁香",
    "cardamom": "豆蔻",
    "mustard seeds": "芥末籽",
    "ras el hanout": "Ras el hanout",
    "ghee": "酥油",
    "dried thyme": "干百里香",
    "dried oregano": "干牛至",
    "bouquet garni": "香草束",
    "chicken stock": "鸡高汤",
    "beef stock": "牛肉高汤",
    "vegetable stock": "蔬菜高汤",
    "fish stock": "鱼高汤",
    "lamb stock": "羊肉高汤",
    "coconut milk": "椰奶",
    "coconut cream": "椰浆",
    "dashi": "出汁",
    "dashi stock": "出汁高汤",
    "almonds": "杏仁",
    "walnuts": "核桃",
    "pistachios": "开心果",
    "dried apricots": "杏干",
    "raisins": "葡萄干",
    "dark chocolate": "黑巧克力",
    "cocoa powder": "可可粉",
    "aonori": "青海苔",
    "katsuobushi": "鲣鱼花",
    "nori": "海苔",
    "kecap manis": "甜酱油",
    "pearl onions": "珍珠洋葱",
    "preserved lemon": "腌柠檬",
    "fresh herbs": "新鲜香草",
    // Long-tail items added round 4 — pork/cream cheese/peach/pomegranate/
    // lasagna sheets/tomato sauce/lime juice/lemon juice — were leaking as
    // English in non-EN PDFs because they had no canonical entry.
    "pork":"猪肉", "cream cheese":"奶油芝士", "peach":"桃子", "pomegranate":"石榴", "lasagna sheets":"千层面皮", "tomato sauce":"番茄酱", "lime juice":"青柠汁", "lemon juice":"柠檬汁",
  },
  /* Japanese / ja */
  ja: {
    "onion": "玉ねぎ",
    "red onion": "赤玉ねぎ",
    "spring onions": "万能ねぎ",
    "shallot": "エシャロット",
    "garlic": "にんにく",
    "ginger": "しょうが",
    "tomatoes": "トマト",
    "canned tomatoes": "ホールトマト缶",
    "tomato paste": "トマトペースト",
    "tomato passata": "トマトピューレ",
    "potatoes": "じゃがいも",
    "sweet potato": "さつまいも",
    "carrots": "にんじん",
    "celery": "セロリ",
    "celeriac": "根セロリ",
    "parsnip": "パースニップ",
    "fennel": "フェンネル",
    "bell peppers": "パプリカ",
    "fresh chillies": "生唐辛子",
    "cucumber": "きゅうり",
    "courgette": "ズッキーニ",
    "aubergine": "なす",
    "squash": "かぼちゃ",
    "spinach": "ほうれん草",
    "rocket": "ルッコラ",
    "lettuce": "レタス",
    "cabbage": "キャベツ",
    "kale": "ケール",
    "swiss chard": "スイスチャード",
    "broccoli": "ブロッコリー",
    "cauliflower": "カリフラワー",
    "mushrooms": "マッシュルーム",
    "specialty mushrooms": "特殊きのこ",
    "fresh parsley": "パセリ",
    "fresh coriander": "パクチー",
    "fresh basil": "バジル",
    "fresh mint": "ミント",
    "fresh dill": "ディル",
    "fresh thyme": "タイム",
    "fresh rosemary": "ローズマリー",
    "fresh sage": "セージ",
    "fresh chives": "チャイブ",
    "lemongrass": "レモングラス",
    "kaffir lime leaves": "こぶみかんの葉",
    "lemons": "レモン",
    "limes": "ライム",
    "oranges": "オレンジ",
    "beef chuck": "牛肩肉",
    "beef cut": "牛肉",
    "beef": "牛肉",
    "beef mince": "牛ひき肉",
    "lamb mince": "ラムひき肉",
    "pork mince": "豚ひき肉",
    "beef & pork mince": "合いびき肉（牛豚）",
    "whole chicken": "丸鶏",
    "chicken thighs": "鶏もも肉",
    "chicken breasts": "鶏むね肉",
    "chicken wings": "手羽先",
    "chicken drumsticks": "鶏ドラムスティック",
    "pork shoulder": "豚肩肉",
    "pork belly": "豚バラ肉",
    "lamb shoulder": "ラム肩肉",
    "bacon": "ベーコン",
    "guanciale": "グアンチャーレ",
    "pancetta": "パンチェッタ",
    "prosciutto": "プロシュート",
    "chorizo": "チョリソ",
    "sausages": "ソーセージ",
    "salmon": "サーモン",
    "cod": "タラ",
    "tuna": "マグロ",
    "prawns": "海老",
    "mussels": "ムール貝",
    "clams": "あさり",
    "anchovies": "アンチョビ",
    "sardines": "イワシ",
    "eggs": "卵",
    "egg yolks": "卵黄",
    "egg whites": "卵白",
    "milk": "牛乳",
    "cream": "生クリーム",
    "yoghurt": "ヨーグルト",
    "parmesan": "パルメザン",
    "pecorino": "ペコリーノ",
    "mozzarella": "モッツァレラ",
    "feta": "フェタ",
    "ricotta": "リコッタ",
    "cheddar": "チェダー",
    "gruyère": "グリュイエール",
    "kefalotyri": "ケファロティリ",
    "grated parmesan": "粉チーズ（パルメザン）",
    "grated kefalotyri": "ケファロティリ（すりおろし）",
    "grated pecorino": "ペコリーノ（すりおろし）",
    "béchamel": "ベシャメルソース",
    "spaghetti": "スパゲッティ",
    "penne": "ペンネ",
    "rigatoni": "リガトーニ",
    "pasta": "パスタ",
    "rice": "米",
    "arborio": "アルボリオ米",
    "bomba rice": "ボンバ米",
    "basmati rice": "バスマティライス",
    "jasmine rice": "ジャスミンライス",
    "chickpeas": "ひよこ豆",
    "lentils": "レンズ豆",
    "kidney beans": "金時豆",
    "black beans": "黒豆",
    "white beans": "白いんげん豆",
    "white wine": "白ワイン",
    "red wine": "赤ワイン",
    "dry white wine": "辛口白ワイン",
    "dry red wine": "辛口赤ワイン",
    "cognac": "コニャック",
    "phyllo pastry": "フィロ生地",
    "shortcrust pastry": "ショートクラスト生地",
    "day-old white bread": "古い食パン",
    "breadcrumbs": "パン粉",
    "salt": "塩",
    "black pepper": "黒こしょう",
    "olive oil": "オリーブオイル",
    "neutral oil": "サラダ油",
    "sesame oil": "ごま油",
    "sugar": "砂糖",
    "brown sugar": "ブラウンシュガー",
    "honey": "はちみつ",
    "flour": "小麦粉",
    "butter": "バター",
    "water": "水",
    "bay leaves": "ローリエ",
    "vinegar": "酢",
    "red wine vinegar": "赤ワインビネガー",
    "soy sauce": "醤油",
    "fish sauce": "ナンプラー",
    "oyster sauce": "オイスターソース",
    "paprika": "パプリカパウダー",
    "smoked paprika": "スモークパプリカ",
    "sweet paprika": "甘口パプリカ",
    "cumin": "クミン",
    "ground cumin": "クミンパウダー",
    "cinnamon": "シナモン",
    "ground cinnamon": "シナモンパウダー",
    "coriander": "コリアンダーシード",
    "ground coriander": "コリアンダーパウダー",
    "turmeric": "ターメリック",
    "ground turmeric": "ターメリックパウダー",
    "garam masala": "ガラムマサラ",
    "kashmiri chilli": "カシミールチリ",
    "chilli flakes": "唐辛子フレーク",
    "baking powder": "ベーキングパウダー",
    "saffron": "サフラン",
    "saffron threads": "サフランの糸",
    "nutmeg": "ナツメグ",
    "allspice": "オールスパイス",
    "cloves": "クローブ",
    "cardamom": "カルダモン",
    "mustard seeds": "マスタードシード",
    "ras el hanout": "ラス・エル・ハヌート",
    "ghee": "ギー",
    "dried thyme": "ドライタイム",
    "dried oregano": "ドライオレガノ",
    "bouquet garni": "ブーケガルニ",
    "chicken stock": "チキンストック",
    "beef stock": "ビーフストック",
    "vegetable stock": "野菜ストック",
    "fish stock": "フィッシュストック",
    "lamb stock": "ラムストック",
    "coconut milk": "ココナッツミルク",
    "coconut cream": "ココナッツクリーム",
    "dashi": "だし",
    "dashi stock": "だし汁",
    "almonds": "アーモンド",
    "walnuts": "くるみ",
    "pistachios": "ピスタチオ",
    "dried apricots": "ドライアプリコット",
    "raisins": "レーズン",
    "dark chocolate": "ダークチョコレート",
    "cocoa powder": "ココアパウダー",
    "aonori": "青のり",
    "katsuobushi": "鰹節",
    "nori": "のり",
    "kecap manis": "ケチャップマニス",
    "pearl onions": "ペコロス",
    "preserved lemon": "塩漬けレモン",
    "fresh herbs": "生ハーブ",
    // Long-tail items added round 4 — pork/cream cheese/peach/pomegranate/
    // lasagna sheets/tomato sauce/lime juice/lemon juice — were leaking as
    // English in non-EN PDFs because they had no canonical entry.
    "pork":"豚肉", "cream cheese":"クリームチーズ", "peach":"桃", "pomegranate":"ザクロ", "lasagna sheets":"ラザニアシート", "tomato sauce":"トマトソース", "lime juice":"ライムジュース", "lemon juice":"レモン汁",
  },
  /* Hindi / hi */
  hi: {
    "onion": "प्याज़",
    "red onion": "लाल प्याज़",
    "spring onions": "हरी प्याज़",
    "shallot": "छोटा प्याज़",
    "garlic": "लहसुन",
    "ginger": "अदरक",
    "tomatoes": "टमाटर",
    "canned tomatoes": "डिब्बाबंद टमाटर",
    "tomato paste": "टमाटर पेस्ट",
    "tomato passata": "टमाटर पसाटा",
    "potatoes": "आलू",
    "sweet potato": "शकरकंद",
    "carrots": "गाजर",
    "celery": "अजवाइन डंठल",
    "celeriac": "जड़ अजवाइन",
    "parsnip": "पार्सनिप",
    "fennel": "सौंफ",
    "bell peppers": "शिमला मिर्च",
    "fresh chillies": "ताज़ी हरी मिर्च",
    "cucumber": "खीरा",
    "courgette": "तोरी",
    "aubergine": "बैंगन",
    "squash": "कद्दू",
    "spinach": "पालक",
    "rocket": "रॉकेट",
    "lettuce": "सलाद पत्ता",
    "cabbage": "पत्ता गोभी",
    "kale": "केल",
    "swiss chard": "स्विस चार्ड",
    "broccoli": "ब्रोकोली",
    "cauliflower": "फूलगोभी",
    "mushrooms": "मशरूम",
    "specialty mushrooms": "विशेष मशरूम",
    "fresh parsley": "ताज़ा अजमोद",
    "fresh coriander": "ताज़ा धनिया",
    "fresh basil": "ताज़ी तुलसी",
    "fresh mint": "ताज़ा पुदीना",
    "fresh dill": "ताज़ा सोआ",
    "fresh thyme": "ताज़ा थाइम",
    "fresh rosemary": "ताज़ा रोज़मेरी",
    "fresh sage": "ताज़ा सेज",
    "fresh chives": "ताज़े चाइव्स",
    "lemongrass": "लेमनग्रास",
    "kaffir lime leaves": "कैफिर लाइम के पत्ते",
    "lemons": "नींबू",
    "limes": "हरा नींबू",
    "oranges": "संतरे",
    "beef chuck": "बीफ़ चक",
    "beef cut": "बीफ़",
    "beef": "बीफ़",
    "beef mince": "बीफ़ कीमा",
    "lamb mince": "मटन कीमा",
    "pork mince": "पोर्क कीमा",
    "beef & pork mince": "मिश्रित कीमा (बीफ़-पोर्क)",
    "whole chicken": "पूरा चिकन",
    "chicken thighs": "चिकन जांघ",
    "chicken breasts": "चिकन ब्रेस्ट",
    "chicken wings": "चिकन विंग्स",
    "chicken drumsticks": "चिकन ड्रमस्टिक",
    "pork shoulder": "पोर्क कंधा",
    "pork belly": "पोर्क बेली",
    "lamb shoulder": "मटन कंधा",
    "bacon": "बेकन",
    "guanciale": "Guanciale",
    "pancetta": "Pancetta",
    "prosciutto": "Prosciutto",
    "chorizo": "Chorizo",
    "sausages": "सॉसेज",
    "salmon": "सैल्मन",
    "cod": "कॉड मछली",
    "tuna": "टूना",
    "prawns": "झींगा",
    "mussels": "मसल्स",
    "clams": "क्लैम्स",
    "anchovies": "एंकोवी",
    "sardines": "सार्डिन",
    "eggs": "अंडे",
    "egg yolks": "अंडे की जर्दी",
    "egg whites": "अंडे की सफेदी",
    "milk": "दूध",
    "cream": "क्रीम",
    "yoghurt": "दही",
    "parmesan": "Parmesan",
    "pecorino": "Pecorino",
    "mozzarella": "Mozzarella",
    "feta": "Feta",
    "ricotta": "Ricotta",
    "cheddar": "चेडर",
    "gruyère": "Gruyère",
    "kefalotyri": "Kefalotyri",
    "grated parmesan": "कद्दूकस Parmesan",
    "grated kefalotyri": "कद्दूकस Kefalotyri",
    "grated pecorino": "कद्दूकस Pecorino",
    "béchamel": "बेशामेल सॉस",
    "spaghetti": "स्पैगेटी",
    "penne": "पेने",
    "rigatoni": "रिगाटोनी",
    "pasta": "पास्ता",
    "rice": "चावल",
    "arborio": "Arborio चावल",
    "bomba rice": "Bomba चावल",
    "basmati rice": "बासमती चावल",
    "jasmine rice": "जैस्मिन चावल",
    "chickpeas": "चना",
    "lentils": "मसूर दाल",
    "kidney beans": "राजमा",
    "black beans": "काले बीन्स",
    "white beans": "सफेद बीन्स",
    "white wine": "सफेद वाइन",
    "red wine": "रेड वाइन",
    "dry white wine": "ड्राई व्हाइट वाइन",
    "dry red wine": "ड्राई रेड वाइन",
    "cognac": "कॉन्यैक",
    "phyllo pastry": "फिलो पेस्ट्री",
    "shortcrust pastry": "शॉर्टक्रस्ट पेस्ट्री",
    "day-old white bread": "बासी सफेद ब्रेड",
    "breadcrumbs": "ब्रेडक्रम्ब्स",
    "salt": "नमक",
    "black pepper": "काली मिर्च",
    "olive oil": "जैतून का तेल",
    "neutral oil": "साधारण तेल",
    "sesame oil": "तिल का तेल",
    "sugar": "चीनी",
    "brown sugar": "ब्राउन शुगर",
    "honey": "शहद",
    "flour": "मैदा",
    "butter": "मक्खन",
    "water": "पानी",
    "bay leaves": "तेज पत्ता",
    "vinegar": "सिरका",
    "red wine vinegar": "रेड वाइन सिरका",
    "soy sauce": "सोया सॉस",
    "fish sauce": "फिश सॉस",
    "oyster sauce": "ऑयस्टर सॉस",
    "paprika": "पपरिका",
    "smoked paprika": "स्मोक्ड पपरिका",
    "sweet paprika": "मीठी पपरिका",
    "cumin": "जीरा",
    "ground cumin": "पिसा जीरा",
    "cinnamon": "दालचीनी",
    "ground cinnamon": "पिसी दालचीनी",
    "coriander": "साबुत धनिया",
    "ground coriander": "पिसा धनिया",
    "turmeric": "हल्दी",
    "ground turmeric": "पिसी हल्दी",
    "garam masala": "गरम मसाला",
    "kashmiri chilli": "कश्मीरी मिर्च",
    "chilli flakes": "मिर्च के फ्लेक्स",
    "baking powder": "बेकिंग पाउडर",
    "saffron": "केसर",
    "saffron threads": "केसर के धागे",
    "nutmeg": "जायफल",
    "allspice": "ऑलस्पाइस",
    "cloves": "लौंग",
    "cardamom": "इलायची",
    "mustard seeds": "सरसों के बीज",
    "ras el hanout": "Ras el hanout",
    "ghee": "घी",
    "dried thyme": "सूखा थाइम",
    "dried oregano": "सूखा ऑरिगैनो",
    "bouquet garni": "बूके गार्नी",
    "chicken stock": "चिकन स्टॉक",
    "beef stock": "बीफ़ स्टॉक",
    "vegetable stock": "सब्जी स्टॉक",
    "fish stock": "मछली स्टॉक",
    "lamb stock": "मटन स्टॉक",
    "coconut milk": "नारियल का दूध",
    "coconut cream": "नारियल क्रीम",
    "dashi": "दाशी",
    "dashi stock": "दाशी स्टॉक",
    "almonds": "बादाम",
    "walnuts": "अखरोट",
    "pistachios": "पिस्ता",
    "dried apricots": "सूखे खुबानी",
    "raisins": "किशमिश",
    "dark chocolate": "डार्क चॉकलेट",
    "cocoa powder": "कोको पाउडर",
    "aonori": "Aonori",
    "katsuobushi": "Katsuobushi",
    "nori": "Nori",
    "kecap manis": "Kecap manis",
    "pearl onions": "मोती प्याज़",
    "preserved lemon": "परिरक्षित नींबू",
    "fresh herbs": "ताज़ी जड़ी-बूटियाँ",
    // Long-tail items added round 4 — pork/cream cheese/peach/pomegranate/
    // lasagna sheets/tomato sauce/lime juice/lemon juice — were leaking as
    // English in non-EN PDFs because they had no canonical entry.
    "pork":"पोर्क", "cream cheese":"क्रीम चीज़", "peach":"आड़ू", "pomegranate":"अनार", "lasagna sheets":"लज़ान्या शीट", "tomato sauce":"टमाटर सॉस", "lime juice":"नींबू का रस", "lemon juice":"नींबू का रस",
  },
  /* Korean / ko */
  ko: {
    "onion": "양파",
    "red onion": "적양파",
    "spring onions": "쪽파",
    "shallot": "샬롯",
    "garlic": "마늘",
    "ginger": "생강",
    "tomatoes": "토마토",
    "canned tomatoes": "토마토 통조림",
    "tomato paste": "토마토 페이스트",
    "tomato passata": "토마토 퓨레",
    "potatoes": "감자",
    "sweet potato": "고구마",
    "carrots": "당근",
    "celery": "셀러리",
    "celeriac": "셀러리악",
    "parsnip": "파스닙",
    "fennel": "펜넬",
    "bell peppers": "파프리카",
    "fresh chillies": "생고추",
    "cucumber": "오이",
    "courgette": "주키니",
    "aubergine": "가지",
    "squash": "호박",
    "spinach": "시금치",
    "rocket": "루꼴라",
    "lettuce": "양상추",
    "cabbage": "양배추",
    "kale": "케일",
    "swiss chard": "근대",
    "broccoli": "브로콜리",
    "cauliflower": "콜리플라워",
    "mushrooms": "양송이버섯",
    "specialty mushrooms": "특수 버섯",
    "fresh parsley": "신선한 파슬리",
    "fresh coriander": "신선한 고수",
    "fresh basil": "신선한 바질",
    "fresh mint": "신선한 민트",
    "fresh dill": "신선한 딜",
    "fresh thyme": "신선한 타임",
    "fresh rosemary": "신선한 로즈마리",
    "fresh sage": "신선한 세이지",
    "fresh chives": "신선한 차이브",
    "lemongrass": "레몬그라스",
    "kaffir lime leaves": "카피르 라임 잎",
    "lemons": "레몬",
    "limes": "라임",
    "oranges": "오렌지",
    "beef chuck": "소 목심",
    "beef cut": "쇠고기",
    "beef": "쇠고기",
    "beef mince": "다진 쇠고기",
    "lamb mince": "다진 양고기",
    "pork mince": "다진 돼지고기",
    "beef & pork mince": "소·돼지 혼합 다짐육",
    "whole chicken": "통닭",
    "chicken thighs": "닭다리살",
    "chicken breasts": "닭가슴살",
    "chicken wings": "닭날개",
    "chicken drumsticks": "닭북채",
    "pork shoulder": "돼지 목살",
    "pork belly": "삼겹살",
    "lamb shoulder": "양 어깨살",
    "bacon": "베이컨",
    "guanciale": "관찰레",
    "pancetta": "판체타",
    "prosciutto": "프로슈토",
    "chorizo": "초리조",
    "sausages": "소시지",
    "salmon": "연어",
    "cod": "대구",
    "tuna": "참치",
    "prawns": "새우",
    "mussels": "홍합",
    "clams": "조개",
    "anchovies": "안초비",
    "sardines": "정어리",
    "eggs": "달걀",
    "egg yolks": "노른자",
    "egg whites": "흰자",
    "milk": "우유",
    "cream": "생크림",
    "yoghurt": "요거트",
    "parmesan": "파르메산",
    "pecorino": "페코리노",
    "mozzarella": "모차렐라",
    "feta": "페타",
    "ricotta": "리코타",
    "cheddar": "체다",
    "gruyère": "그뤼에르",
    "kefalotyri": "케팔로티리",
    "grated parmesan": "파르메산 가루",
    "grated kefalotyri": "케팔로티리 가루",
    "grated pecorino": "페코리노 가루",
    "béchamel": "베샤멜 소스",
    "spaghetti": "스파게티",
    "penne": "펜네",
    "rigatoni": "리가토니",
    "pasta": "파스타",
    "rice": "쌀",
    "arborio": "아르보리오 쌀",
    "bomba rice": "봄바 쌀",
    "basmati rice": "바스마티 쌀",
    "jasmine rice": "재스민 쌀",
    "chickpeas": "병아리콩",
    "lentils": "렌틸콩",
    "kidney beans": "강낭콩",
    "black beans": "검은콩",
    "white beans": "흰콩",
    "white wine": "화이트 와인",
    "red wine": "레드 와인",
    "dry white wine": "드라이 화이트 와인",
    "dry red wine": "드라이 레드 와인",
    "cognac": "코냑",
    "phyllo pastry": "필로 페이스트리",
    "shortcrust pastry": "쇼트크러스트 페이스트리",
    "day-old white bread": "묵은 식빵",
    "breadcrumbs": "빵가루",
    "salt": "소금",
    "black pepper": "후추",
    "olive oil": "올리브 오일",
    "neutral oil": "식용유",
    "sesame oil": "참기름",
    "sugar": "설탕",
    "brown sugar": "흑설탕",
    "honey": "꿀",
    "flour": "밀가루",
    "butter": "버터",
    "water": "물",
    "bay leaves": "월계수 잎",
    "vinegar": "식초",
    "red wine vinegar": "레드 와인 식초",
    "soy sauce": "간장",
    "fish sauce": "피쉬 소스",
    "oyster sauce": "굴소스",
    "paprika": "파프리카 가루",
    "smoked paprika": "훈제 파프리카",
    "sweet paprika": "단맛 파프리카",
    "cumin": "쿠민",
    "ground cumin": "쿠민 가루",
    "cinnamon": "계피",
    "ground cinnamon": "계피 가루",
    "coriander": "고수씨",
    "ground coriander": "고수 가루",
    "turmeric": "강황",
    "ground turmeric": "강황 가루",
    "garam masala": "가람 마살라",
    "kashmiri chilli": "카슈미르 고추",
    "chilli flakes": "고추 플레이크",
    "baking powder": "베이킹 파우더",
    "saffron": "사프란",
    "saffron threads": "사프란 실",
    "nutmeg": "넛맥",
    "allspice": "올스파이스",
    "cloves": "정향",
    "cardamom": "카르다몸",
    "mustard seeds": "겨자씨",
    "ras el hanout": "라스 엘 하누트",
    "ghee": "기 버터",
    "dried thyme": "건조 타임",
    "dried oregano": "건조 오레가노",
    "bouquet garni": "부케 가르니",
    "chicken stock": "치킨 스톡",
    "beef stock": "비프 스톡",
    "vegetable stock": "야채 스톡",
    "fish stock": "생선 스톡",
    "lamb stock": "양고기 스톡",
    "coconut milk": "코코넛 밀크",
    "coconut cream": "코코넛 크림",
    "dashi": "다시",
    "dashi stock": "다시 육수",
    "almonds": "아몬드",
    "walnuts": "호두",
    "pistachios": "피스타치오",
    "dried apricots": "건살구",
    "raisins": "건포도",
    "dark chocolate": "다크 초콜릿",
    "cocoa powder": "코코아 파우더",
    "aonori": "아오노리",
    "katsuobushi": "가쓰오부시",
    "nori": "김",
    "kecap manis": "케찹 마니스",
    "pearl onions": "펄 양파",
    "preserved lemon": "절인 레몬",
    "fresh herbs": "신선한 허브",
    // Long-tail items added round 4 — pork/cream cheese/peach/pomegranate/
    // lasagna sheets/tomato sauce/lime juice/lemon juice — were leaking as
    // English in non-EN PDFs because they had no canonical entry.
    "pork":"돼지고기", "cream cheese":"크림 치즈", "peach":"복숭아", "pomegranate":"석류", "lasagna sheets":"라자냐 시트", "tomato sauce":"토마토 소스", "lime juice":"라임 즙", "lemon juice":"레몬 즙",
  },
};

/* ============================================================
   PARSER — extract qty, unit, name from a raw EN ingredient
   ============================================================ */

const UNIT_PATTERN = /\b(kg|kilograms?|g|grams?|gramme[s]?|mg|milligrams?|l|liters?|litres?|ml|milliliters?|millilitres?|tsp|teaspoons?|tbsp|tablespoons?|cup|cups|pint|pints|quart|quarts|oz|ounces?|lb|pounds?|cloves?|sprigs?|stalks?|sheets?|cans?|tins?|packs?|packets?|bunch|bunches|head|heads|piece|pieces|slices?|stick|sticks|leaves|leaf)\b/i;

const FRACTIONS = { '½': 0.5, '⅓': 0.333, '⅔': 0.667, '¼': 0.25, '¾': 0.75, '⅕': 0.2, '⅖': 0.4, '⅗': 0.6, '⅘': 0.8, '⅙': 0.167, '⅚': 0.833, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875 };

function parseQty(s) {
  s = s.trim();
  // Unicode fractions
  if (FRACTIONS[s]) return FRACTIONS[s];
  // "1/2", "3/4"
  const frac = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac) return parseInt(frac[1]) / parseInt(frac[2]);
  // "1 1/2"
  const mixed = s.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixed) return parseInt(mixed[1]) + parseInt(mixed[2]) / parseInt(mixed[3]);
  // Plain decimal/integer
  const n = parseFloat(s.replace(',', '.'));
  return isFinite(n) ? n : null;
}

// Exported for clients that need to display a clean noun phrase per
// ingredient (e.g. the pdfv2 per-meal ingredient summary). Returns
// { qty, unit, name, raw } or null. The `name` field is the lower-cased
// noun extracted from the raw recipe string (no quantities, no parens,
// no prep notes).
export function parseIngredient(raw) {
  if (!raw) return null;
  let s = String(raw).trim();
  // Strip leading bullet/dash
  s = s.replace(/^[-•*●]\s*/, '');
  // Strip parenthetical asides BEFORE extracting qty (parens may contain "(~200g)")
  // but capture the FIRST one if it looks like a weight ("(about 250 g)")
  let parenWeight = null;
  const weightInParen = s.match(/\(\s*(?:about\s+|approx\.?\s+|~)?(\d+(?:[.,]\d+)?)\s*(g|kg|ml|l)\b[^)]*\)/i);
  if (weightInParen) parenWeight = { qty: parseQty(weightInParen[1]), unit: weightInParen[2].toLowerCase() };
  s = s.replace(/\s*\([^)]*\)/g, '');

  // Strip em-dash / en-dash inline editorial comments. The dash MUST have
  // spaces around it — that's the editorial pattern. Plain hyphens
  // ("extra-virgin") and ranges ("8-10") stay intact.
  //   "Full-bodied Burgundy red wine — do not use cheap wine" -> "Full-bodied Burgundy red wine"
  //   "Lemongrass — outer leaves removed" -> "Lemongrass"
  s = s.split(/\s+[—–]\s+/)[0].trim();

  // Strip recipe-section prefixes that bloat the shopping label:
  //   "For sautéed sauerkraut: 400 g drained sauerkraut" -> "400 g drained sauerkraut"
  //   "Marinade: 1 tbsp soy sauce" -> "1 tbsp soy sauce"
  //   "Garnish: 2 spring onions" -> "2 spring onions"
  //   "To serve: 320 g cooked jasmine rice" -> "320 g cooked jasmine rice"
  s = s.replace(/^(for\s+[^:]+|marinade|garnish|topping|sauce|filling|dressing|paste|stock|broth|dough|batter|crust|to\s+serve|to\s+finish|to\s+garnish|to\s+top|to\s+drizzle|optional):\s*/i, '').trim();

  // If a colon survives further in the string (e.g. "Spring onions: the white
  // parts finely chopped"), it's typically a sub-clause that bloats the
  // shopping label. Keep only the part before the colon.
  const _colonIdx = s.indexOf(': ');
  if (_colonIdx > 0 && _colonIdx < s.length - 2) s = s.slice(0, _colonIdx).trim();
  // Quantifier phrases "hand of X" / "knob of X" / "pinch of X" / "splash of X"
  // become bare "X". Also accept "plenty of X", a leading number, and an
  // optional size modifier ("a small handful of X" / "1 big pinch of salt"):
  //   "1 hand of fresh galangal"   → "fresh galangal"
  //   "A small handful of fresh basil" → "fresh basil"
  //   "A small handful of" (truncated) → "" (parseIngredient returns null)
  s = s.replace(/^(\d+\s+)?(a\s+)?(small\s+|tiny\s+|big\s+|large\s+|good\s+|generous\s+|extra\s+|tiny\s+)?(hand|handful|knob|pinch|splash|dash|drizzle|squeeze|sprinkle|few|couple|plenty|loads|tons|piles?|bunch|bunches)\s+of(\s+|$)/i, '').trim();

  // "A small piece of X" / "a thin slice of Y" → "X" / "Y". Article-led ONLY
  // ("a"/"an"/"one"), so digit-led quantities ("2 slices of bread") keep their
  // qty/unit parse via the number+unit extraction below. Without this,
  // "A small piece of fresh ginger, julienned" surfaced the quantifier phrase
  // itself as a shopping item ("A small piece of…") instead of the noun.
  s = s.replace(/^(?:a|an|one)\s+(?:small\s+|little\s+|tiny\s+|big\s+|large\s+|thin\s+|thick\s+)?(?:pieces?|slices?|chunks?|slivers?|wedges?|knobs?)\s+of\s+/i, '').trim();

  // Strip prep suffix after first comma (", finely diced", ", chopped", etc.)
  s = s.split(',')[0].trim();

  // Strip trailing "for X" / "to X" / "if X" use-case notes that bloat the
  // shopping label without changing the ingredient identity.
  //   "Extra-virgin olive oil for shallow-frying the aubergine" -> "Extra-virgin olive oil"
  //   "Wasabi and pickled ginger to serve" -> "Wasabi and pickled ginger"
  //   "Coriander leaves to finish" -> "Coriander leaves"
  s = s.replace(/\s+(for|to|if|when|while)\s+.*$/i, '').trim();

  // Strip "or alternative" sections.
  // Special case: when recipe authors share a tail noun between two
  // alternatives ("warm chicken OR vegetable stock"), naive left-split
  // leaves us with "warm chicken" — which canonicalizes wrong ("whole
  // chicken"). Detect when the RIGHT alternative is a COMPOUND noun phrase
  // (multi-word, ending in stock/broth/wine/oil/sauce/mince/paste) and the
  // LEFT half is missing that tail noun — then graft the tail onto the
  // left so it canonicalizes as the intended compound.
  // Skip single-word right halves ("chicken stock or water") — those are
  // genuine alternatives, not shared-tail constructions.
  {
    const orParts = s.split(/\s+\bor\b\s+/i);
    if (orParts.length >= 2) {
      const left = orParts[0].trim();
      const right = orParts[1].trim();
      const rightWords = right.split(/\s+/);
      const COMPOUND_TAILS = /^(stock|broth|bouillon|wine|oil|sauce|mince|paste|rice|noodles?|pasta|beans?|lentils?|peas|peppers?|chillies|chilis|chilies)$/i;
      if (rightWords.length >= 2 && COMPOUND_TAILS.test(rightWords[rightWords.length - 1])) {
        const tail = rightWords[rightWords.length - 1];
        const hasTail = new RegExp('\\b' + tail + '\\b', 'i').test(left);
        s = hasTail ? left : `${left} ${tail}`;
      } else {
        s = left;
      }
    } else {
      s = orParts[0].trim();
    }
  }
  // Strip "+ also" tails: "+ 1 whole egg" / "plus 150 ml warm water"
  // We won't fully handle the "+", just keep the leading item
  s = s.split(/\s+(?:\+|plus)\s+/i)[0].trim();

  // Extract qty + unit prefix
  // Patterns:
  //   "400g spaghetti" -> 400, g, spaghetti
  //   "400 g spaghetti" -> 400, g, spaghetti
  //   "1 large onion" -> 1, large, onion
  //   "2 tbsp olive oil" -> 2, tbsp, olive oil
  //   "Salt" -> null, null, salt
  //   "1/2 tsp salt" -> 0.5, tsp, salt
  let qty = null, unit = null, name = s;

  // Number prefix. Order matters: try fraction "1/2" before plain "1" so the
  // denominator isn't left as "/2 ..." in the remaining name.
  const numMatch = s.match(/^([0-9]+\s+[0-9]+\s*\/\s*[0-9]+|[0-9]+\s*\/\s*[0-9]+|[0-9]+(?:[.,][0-9]+)?(?:\s*[-–—]\s*[0-9]+(?:[.,][0-9]+)?)?|[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])\s*/);
  if (numMatch) {
    // For ranges "1-2", take the higher value (more conservative for shopping)
    const numStr = numMatch[1];
    const rangeMatch = numStr.match(/^(\d+(?:[.,]\d+)?)\s*[-–—]\s*(\d+(?:[.,]\d+)?)$/);
    if (rangeMatch) qty = parseQty(rangeMatch[2]); // upper bound
    else qty = parseQty(numStr);
    s = s.slice(numMatch[0].length).trim();
    name = s;
  }

  // Unit (with or without space after number)
  // Handle "400g" — number+unit no space — already stripped numbers above
  // Look for inline unit at start of remaining string
  // Unicode-aware boundary: a unit letter must NOT be followed by another
  // letter/number. ASCII-`\b` wrongly treated a following non-ASCII letter
  // (e.g. RO "gălbenușuri", "lămâie") as a word boundary and ate the unit
  // letter. For pure-EN input this behaves identically to `\b`.
  // PS-001: long unit words ("litres", "tablespoons", "grams"…) are folded to
  // the short keys UNIT_GROUPS sums ("l", "tbsp", "g"…). Before this, 164 EN
  // lines kept e.g. unit "litres", which unitGroup() did not know: the volume
  // was dropped and "1.5 litres stock" summed as a bare count "2" — and the
  // CJK label stripper then left the local unit ("升") fused to the noun.
  const unitMatch = s.match(/^(kg|kilograms?|g|grams?|ml|milliliters?|millilitres?|l|L|liters?|litres?|tsp|teaspoons?|tbsp|tablespoons?|cup|cups|oz|lb|cloves?|sprigs?|stalks?|sheets?|cans?|tins?|jars?|packs?|packets?|bunch|bunches|head|piece|pieces|slices?|stick|sticks|leaves|leaf)(?![\p{L}\p{N}])\.?\s*(of\s+)?/iu);
  if (unitMatch) {
    unit = _normUnit(unitMatch[1]);
    s = s.slice(unitMatch[0].length).trim();
    name = s;
  } else if (numMatch && !unit) {
    // No unit but had a number — strip an "of" or "x" connector
    const hadX = /^x\s+/i.test(s);
    s = s.replace(/^(of\s+|x\s+)/i, '').trim();
    name = s;
    // "2 x 400 g cans tomatoes" pattern: after stripping "2 " + "x ", the
    // remaining "400 g cans tomatoes" still has a number+unit at the start
    // that the single-pass parser missed. Re-run extraction on the tail.
    if (hadX) {
      const num2 = s.match(/^([0-9]+(?:[.,][0-9]+)?)\s*/);
      if (num2) {
        const tail = s.slice(num2[0].length);
        const u2 = tail.match(/^(kg|kilograms?|g|grams?|ml|milliliters?|millilitres?|l|L|liters?|litres?|tsp|teaspoons?|tbsp|tablespoons?|cup|cups|oz|lb)(?![\p{L}\p{N}])\.?\s*/iu);
        if (u2) {
          qty = qty * parseFloat(num2[1].replace(',', '.'));
          unit = _normUnit(u2[1]);
          s = tail.slice(u2[0].length).trim();
          name = s;
        }
      }
    }
  }

  // After unit extraction, strip redundant leading container nouns:
  //   "400 g cans canned tomatoes" → unit="g", then "cans canned tomatoes" → "canned tomatoes"
  name = name.replace(/^(cans?|tins?|jars?|packs?|packets?|sheets?|bunches?|heads?)\s+/i, '');

  // Strip leading size adjectives if present (large, medium, small) but keep them as unit fallback
  const sizeMatch = name.match(/^(extra-large|large|medium|small|big|whole)\s+/i);
  if (sizeMatch && !unit) {
    unit = sizeMatch[1].toLowerCase();
    name = name.slice(sizeMatch[0].length).trim();
  }

  // Strip "X mixed/combined/blended/whisked with Y…" — keep just X
  name = name.split(/\s+(?:mixed|combined|blended|whisked|whipped|stirred|beaten|tossed)\s+with\s+/i)[0];

  // "Mixed ground pork and beef (50/50)" — the TRAILING prep-verb strip below
  // would eat " ground pork and beef" (the "ground" keyword matches mid-phrase
  // with .*$) and leave the bare adjective "mixed" as the shopping item.
  // Rewrite to a noun-preserving compound FIRST: "pork and beef mince", which
  // then canonicalizes to 'beef & pork mince'.
  name = name.replace(/^mixed\s+(?:ground|minced)\s+(pork|beef|veal|lamb)\s+and\s+(pork|beef|veal|lamb)\b.*$/i, '$1 and $2 mince');

  // Strip leading state adjectives that don't change the ingredient identity
  // for shopping purposes: "raw prawns" → "prawns", "hot chicken stock" →
  // "chicken stock", "warm milk" → "milk", "freshly cracked pepper" → "pepper".
  // Temperature epithets ("ice-cold lager", "ice-cold beef stock") don't
  // belong on a shopping list either.
  name = name.replace(/^(raw|cooked|fresh|freshly|hot|warm|cold|ice[- ]?cold|chilled|frozen|dry|dried|toasted|leftover|day-?old|ripe|softened|melted|extra)\s+/i, '');
  // Butchery prefixes: the cut noun must survive ("Bone-in chicken thighs" →
  // "chicken thighs", "boneless skinless chicken breasts" → "chicken breasts").
  // Repeatable — these prefixes often stack.
  name = name.replace(/^((?:bone[- ]?in|boneless|skin[- ]?on|skinless)\s+)+/i, '');
  // Leading prep participles. Without this, "Thinly sliced pork belly" hits
  // the TRAILING strip mid-phrase (" sliced pork belly" matches) and orphans
  // the adverb ("Thinly"); "Sliced onion" forked a duplicate item next to
  // "Onion". Adverb-led combos strip fully; bare "sliced/shredded/julienned"
  // strip alone. Deliberately NOT stripping bare "chopped/crushed/canned" —
  // those are load-bearing for the canned-tomatoes canonical.
  name = name.replace(/^(?:very\s+)?(?:thinly|thickly|finely|coarsely|roughly)\s+(?:sliced|chopped|diced|shredded|julienned|grated|cut|minced)\s+/i, '');
  name = name.replace(/^(?:sliced|shredded|julienned)\s+/i, '');
  // After dropping a leading "ground" / "cracked" verb, what's left is the spice itself
  name = name.replace(/^(ground|cracked|crushed|whole)\s+/i, '');
  // Strip trailing prep verbs / state — also catch leading intensifiers
  // ("very", "really", "extremely") that often precede prep adverbs:
  //   "yellow onions very finely sliced" → after strip "finely sliced.*" → "yellow onions very"
  //   Add a second pass to clean up that trailing "very" / "extremely".
  name = name.replace(/\s+(diced|chopped|sliced|minced|crushed|grated|peeled|deseeded|cubed|julienned|halved|quartered|cooked|raw|fresh|dried|toasted|ground|whole|finely|coarsely|roughly|thinly|thickly|generously|lightly|gently|barely|softly|smoothly|evenly).*$/i, '');
  name = name.replace(/\s+(very|extremely|really|super|quite|fairly|relatively|pretty|so)\s*$/i, '');
  // Drop a dangling trailing conjunction left when a compound phrase was only
  // partially reduced ("ice cubes and …for serving" → "ice cubes and"). Removes
  // the "and" (plus a trailing article) so the head noun stands alone, or — if
  // nothing meaningful remains — the leftover is dropped by the ORPHAN filter.
  name = name.replace(/\s+and(\s+(?:a|the|some|more|extra))?\s*$/i, '');
  name = name.trim().toLowerCase();

  if (!name) return null;

  // If we found a paren weight (~250g) prefer that over the leading qty (which might be "1 large")
  if (parenWeight && (!unit || ['large','medium','small','big','whole','extra-large'].includes(unit))) {
    qty = parenWeight.qty;
    unit = parenWeight.unit;
  }

  return { qty, unit, name, raw };
}

/* ============================================================
   CANONICALIZATION + CATEGORIZATION
   ============================================================ */

function canonicalName(name, depth = 0) {
  if (!name) return null;
  // Cap recursion to prevent any pathological rule pair from looping.
  if (depth > 2) return name.toLowerCase().trim();
  const n = name.toLowerCase().trim();
  for (const [pattern, replacement] of CANON_RULES) {
    const m = n.match(pattern);
    if (m) {
      const isFn = typeof replacement === 'function';
      const result = isFn ? replacement(m) : replacement;
      // Function-rules typically extract a substring (e.g. "grated parmesan"
      // → "parmesan"); the result itself may still need canonicalization
      // (e.g. parmesan → parmesan, parmigiano → parmesan). Re-run to apply
      // the downstream rule. Static-string rules already produce the final
      // canonical, so we return them as-is.
      if (isFn && result && result !== n) return canonicalName(result, depth + 1);
      return result;
    }
  }
  return n;
}

function categoryFor(canonicalName) {
  if (!canonicalName) return 'misc';
  for (const [pattern, cat] of CATEGORY_RULES) {
    if (pattern.test(canonicalName)) return cat;
  }
  return 'misc';
}

/* ============================================================
   QUANTITY SUMMATION
   ============================================================ */

const UNIT_ALIASES = {
  kilogram: 'kg', kilograms: 'kg', gram: 'g', grams: 'g', gramme: 'g', grammes: 'g',
  milliliter: 'ml', milliliters: 'ml', millilitre: 'ml', millilitres: 'ml',
  liter: 'l', liters: 'l', litre: 'l', litres: 'l',
  teaspoon: 'tsp', teaspoons: 'tsp', tablespoon: 'tbsp', tablespoons: 'tbsp', cups: 'cup',
};
function _normUnit(u) {
  const k = String(u).toLowerCase();
  return UNIT_ALIASES[k] || k;
}

const UNIT_GROUPS = {
  mass: { g: 1, kg: 1000, mg: 0.001, oz: 28.35, lb: 453.6 },
  volume: { ml: 1, l: 1000, tsp: 5, tbsp: 15, cup: 240, oz_fl: 30, pint: 473, quart: 946 },
};

function unitGroup(u) {
  if (!u) return null;
  u = u.toLowerCase();
  if (UNIT_GROUPS.mass[u] != null) return 'mass';
  if (UNIT_GROUPS.volume[u] != null) return 'volume';
  return null;
}

// Trim trailing ".0" so "2.0 kg" reads as "2 kg".
function trimZero(s) { return s.replace(/\.0(\s)/, '$1'); }

function formatQty(grams) {
  if (grams <= 0) return '';
  if (grams >= 1000) return trimZero(`${(grams / 1000).toFixed(grams >= 5000 ? 0 : 1)} kg`);
  if (grams >= 100) return `${Math.round(grams / 50) * 50} g`;
  if (grams >= 25) return `${Math.round(grams / 25) * 25} g`;
  return `${Math.round(grams)} g`;
}

function formatVolume(ml) {
  if (ml <= 0) return '';
  if (ml >= 1000) return trimZero(`${(ml / 1000).toFixed(ml >= 5000 ? 0 : 1)} L`);
  if (ml < 25) return '';  // tsp-scale residue, suppress
  return `${Math.round(ml / 25) * 25} ml`;
}

// Fresh leafy herbs are bought by the bunch, never measured by volume on a
// shopping list. A recipe's "2 tbsp chopped parsley" is a valid cooking
// measure, but must NOT surface in the aggregated list as "50 ml parsley" —
// suppress the volume for these canonicals entirely so only the name (or a
// mass, if the recipe gave one) shows. Dried oregano/thyme/etc. route to the
// PANTRY category, which never calls combineItems, so matching them here only
// affects their FRESH (vegetables-category) uses.
const FRESH_HERB = /^(fresh\s+)?(flat[- ]?leaf\s+|italian\s+|curly\s+|thai\s+)?(parsley|coriander|cilantro|basil|mint|dill|chives?|tarragon|chervil|marjoram|lovage|oregano|thyme|rosemary|sage|herbs?)$/i;

function combineItems(items, canonical) {
  // items: [{ qty, unit, name, raw }, ...] — already filtered by same canonical
  let totalGrams = 0, totalMl = 0;
  let countPieces = 0;
  let loose = false; // PL-014: some pieces came from a unit-less count
  let sizeCount = { large: 0, medium: 0, small: 0 };
  let hasUntyped = false;
  const isHerb = !!(canonical && FRESH_HERB.test(canonical));
  // HH-002: a scaled count is rounded UP to whole units (3 eggs, not 2.5);
  // unscaled sums keep the historical rounding.
  const scaled = items.some(it => it.scaled);
  const whole = n => (scaled ? Math.ceil(n - 1e-9) : n);

  for (const it of items) {
    if (!it.qty) { hasUntyped = true; continue; }
    // PL-014: a counted item without a unit ("3 eggs", "2 carrots") is a piece
    // count — it used to be dropped, so the list showed no quantity at all
    if (!it.unit) { countPieces += it.qty; loose = true; continue; }
    const u = it.unit.toLowerCase();
    if (UNIT_GROUPS.mass[u] != null) totalGrams += it.qty * UNIT_GROUPS.mass[u];
    else if (UNIT_GROUPS.volume[u] != null) totalMl += it.qty * UNIT_GROUPS.volume[u];
    else if (sizeCount[u] != null) { sizeCount[u] += it.qty; countPieces += it.qty; }
    else countPieces += it.qty;
  }

  // Show a volume only when it's meaningful: never for a fresh herb, and not as
  // a tbsp-scale residue (< 50 ml) tacked onto a bulk mass — that turned
  // "1.3 kg tomato passata" into the confusing "1.3 kg · 25 ml".
  const showMl = totalMl > 0 && !isHerb && !(totalGrams > 0 && totalMl < 50);

  const parts = [];
  if (totalGrams > 0) parts.push(formatQty(totalGrams));
  if (showMl)         parts.push(formatVolume(totalMl));
  // If we already have a mass or volume, residual size-pieces ("1 large") are
  // usually redundant (the recipe gave both forms) — suppress them. Only show
  // size pieces when mass/volume is absent.
  if (countPieces > 0 && totalGrams === 0 && !showMl) {
    if (sizeCount.large > 0 || sizeCount.medium > 0 || sizeCount.small > 0) {
      const sizes = ['large', 'medium', 'small']
        .filter(s => sizeCount[s] > 0)
        .map(s => `${whole(sizeCount[s])} ${s}`).join(' + ');
      if (sizes) parts.push(sizes);
    } else {
      // PL-014 review-1: unit-less counts are things you buy whole ("1/4 white
      // cabbage" → 1 cabbage, never "0"), so they always round up
      parts.push(`${scaled || loose ? Math.ceil(countPieces - 1e-9) : Math.round(countPieces)}`);
    }
  }
  return parts.join(' · ');
}

/* ============================================================
   LOCALIZED LABEL HELPERS (hybrid-B)
   ============================================================ */

/* ── Per-locale quantity vocabulary for the Hybrid-B label path ──
   parseIngredient strips the ENGLISH quantity grammar (numbers + tbsp/tsp/
   cloves/…). The recipe's own translation, however, carries the LOCAL measure
   words ("2 EL", "c.à.s. de", "ст.л.", "大さじ2") that the English parser
   leaves attached to the noun. These tables let _localizedLabelFrom trim them
   so the displayed label is the clean localized noun instead of an English
   fallback. Deliberately generous: an over-strip is safer than leaking English.
   RO keeps its own dedicated block below (already tuned) and is not routed here. */
const L10N_UNITS = {
  de: 'el|essl(?:öffel)?|tl|teel(?:öffel)?|msp|messerspitze[n]?|prise[n]?|dose[n]?|glas|gläser|becher|bund|bündel|zehe[n]?|stück[e]?|stk|scheibe[n]?|blatt|blätter|tasse[n]?|handvoll|päckchen|packung(?:en)?|kugel[n]?|stange[n]?|knolle[n]?|tropfen|spritzer|schuss|kopf|köpfe|dl',
  fr: 'c\\.?\\s?à\\.?\\s?soupe|c\\.?\\s?à\\.?\\s?caf[ée]|cuill[eè]re?s?\\s?à\\s?(?:soupe|caf[ée]|th[ée])|à\\s?(?:soupe|caf[ée])|c\\.?\\s?à\\.?\\s?s\\.?|c\\.?\\s?à\\.?\\s?c\\.?|cuill[eè]r?e?e?s?|gousse[s]?|pinc[ée]e[s]?|botte[s]?|brin[s]?|tranche[s]?|feuille[s]?|tasse[s]?|bo[iî]te[s]?|sachet[s]?|pot[s]?|verre[s]?|tige[s]?|poign[ée]e[s]?|noix|filet[s]?|t[êe]te[s]?|branche[s]?|goutte[s]?|trait|bouquet[s]?',
  es: 'cda[s]?|cdta[s]?|cucharad(?:it)?a[s]?|diente[s]?|pizca[s]?|manojo[s]?|rama[s]?|ramita[s]?|rebanada[s]?|hoja[s]?|taza[s]?|lata[s]?|sobre[s]?|frasco[s]?|vaso[s]?|pu[ñn]ado[s]?|rodaja[s]?|cabeza[s]?|chorrito[s]?|gota[s]?|tallo[s]?|ramillete[s]?',
  it: 'cucchia(?:i|io|ino|ini)|spicch[io]+|pizzich[io]+|pizzico|mazz[io]|ramett[io]|fett[ae]|foglia|foglie|tazz[ae]|lattin[ae]|bustin[ae]|barattol[io]|bicchier[io]|manciat[ae]|gamb[io]|test[ae]|cespi|ciuff[io]|gocc[ie]|filo|noce|rondelle',
  pt: 'colher(?:es)?|c\\.?\\s?de\\s?sopa|c\\.?\\s?de\\s?ch[áa]|dente[s]?|pitada[s]?|ramo[s]?|raminho[s]?|fatia[s]?|folha[s]?|x[íi]cara[s]?|lata[s]?|saquinho[s]?|pote[s]?|copo[s]?|punhado[s]?|ma[çc]o[s]?|talo[s]?|cabe[çc]a[s]?|fio[s]?|gota[s]?',
  tr: 'yemek\\s?ka[şs][ıi][ğg][ıi]|tatl[ıi]\\s?ka[şs][ıi][ğg][ıi]|[çc]ay\\s?ka[şs][ıi][ğg][ıi]|su\\s?barda[ğg][ıi]|bardak|di[şs]|tutam|demet|dilim|yaprak|paket|kutu|kase|avu[çc]|ba[şs]|salk[ıi]m|damla|fincan|tutam',
  ru: 'г|гр|кг|мл|л|ст\\.?\\s?л\\.?|ч\\.?\\s?л\\.?|столов\\w*\\s?ложк\\w*|чайн\\w*\\s?ложк\\w*|зубчик\\w*|пучок|пучк\\w+|щепотк\\w*|стакан\\w*|банк\\w*|пакет\\w*|веточк\\w*|долек|долька|долькам?и?|горст\\w*|ломтик\\w*|голов(?:ка|ки|ок)|кочан\\w*|капл\\w+|пласт\\w*|стеб\\w+|лист(?:ик|а|ьев)?|штук\\w*|шт',
  ar: 'غ|جم|كغ|كجم|مل|ل|ملعقة\\s?كبيرة|ملعقة\\s?صغيرة|ملاعق|ملعقة|فص|فصوص|رشة|رشات|حزمة|حزم|شريحة|شرائح|ورقة|أوراق|كوب|أكواب|علبة|علب|حفنة|عود|أعواد|رأس|رؤوس|قطرة|قطرات|كأس|حبة|حبات',
  hi: 'ग्राम|किलो(?:ग्राम)?|किग्रा|मिली(?:लीटर)?|लीटर|सेमी|सेंटीमीटर|मिमी|बड़[ेाी]?\\s?चम्मच|छोट[ेाी]?\\s?चम्मच|चम्मच|कली|कलियाँ|कलियां|चुटकी|गुच्छा|गुच्छे|टुकड़े?|पत्ते?|पत्ता|कप|डिब्बा|डिब्बे|मुट्ठी|सिर|बूँदें?|बूंदे?|डंठल',
};
const L10N_CONN = {
  fr: "d['’]|de|des|du", es: 'de|del', it: "d['’]|di|del|della|dello|dei|degli|delle|dell['’]",
  pt: 'de|do|da|dos|das', ar: 'من', de: 'von', hi: 'का|के|की',
};
const L10N_OR = {
  de: 'oder', fr: 'ou', es: 'o|u', it: 'o|oppure', pt: 'ou', tr: 'veya|ya\\s?da',
  ru: 'или', ar: 'أو', hi: 'या',
};
/* CJK (ja/zh/ko): the quantity trails the noun with no separating space
   ("卵2個", "鱼露2大勺", "オイスターソース大さじ1"). Strip parentheticals + a
   trailing comma clause, then peel trailing number/unit runs (either order)
   until stable. */
function _stripCjkQty(s) {
  s = String(s)
    .replace(/[（(][^）)]*[）)]?/g, '')                 // parentheticals
    .replace(/[、，,].*$/, '')                          // trailing clause after a CJK/ASCII comma
    .split(/または|もしくは|あるいは|或者|或|또는|아니면/)[0]  // "or" → first alternative
    .replace(/^.{1,12}?用[：:]/, '')                     // "…用：" purpose label prefix
    // PS-001: serving instructions ("上桌：…", "搭配：…", "…用于搭配") are
    // not part of the product name; "用来…" is a trailing purpose clause.
    .replace(/^(?:搭配上桌|上桌配|上桌时|上桌|搭配|装盘|佐餐)[：:]\s*/, '')
    .replace(/^上桌时(?:撒|挤入|淋上|淋|配|加|放)?\s*/, '')     // "上桌时撒…" (at the table, sprinkle…)
    .replace(/^(?:一小撮|一撮|少许|一些|一点)/, '')             // vague amount words
    .replace(/\s*用来.*$/, '')
    .replace(/(?:上桌时?用|用于搭配|搭配用|装饰用|佐餐用)$/, '');
  const U = '個|个|克|千克|公斤|公升|升|ｇ|kg|cm|mm|厘米|公分|センチメートル|センチ|ml|ｍｌ|リットル|大さじ|小さじ|カップ|本|枚|かけ|かけら|片|束|つまみ|缶|杯|丁|株|節|房|玉|袋|パック|少々|適量|毫升|公克|大勺|小勺|大匙|茶匙|汤匙|湯匙|瓣|粒|颗|顆|根|把|撮|罐|张|張|滴|棵|块|塊|匹|尾|羽|頭|头|봉지|큰술|작은술|컵|톨|줌|장|쪽|알|마리|그램|밀리리터|리터|숟가락|줄기|대';
  // Arabic/fullwidth digits only — CJK numerals (五香粉, 十三香) are never
  // quantities in this data, so leaving them protects real ingredient names.
  const NUM = '(?:[0-9０-９]+(?:[.．/／][0-9０-９]+)?(?:\\s*[–—~〜～-]\\s*[0-9０-９]+)?|[½¼¾⅓⅔⅕⅖⅗⅘])';
  // Peel every "number(+unit)" and "unit+number" run anywhere in the string —
  // the qty sits before OR after the noun depending on the recipe.
  s = s.replace(new RegExp(NUM + '\\s*(?:' + U + ')?', 'g'), '')
       .replace(new RegExp('(?:' + U + ')\\s*' + NUM, 'g'), '')
       .replace(new RegExp('(?:' + U + ')+$'), '')
       .replace(/[gG]$/, '')
       .replace(/^[\s・·、。,和と＋+]+|[\s・·、。,和と＋+]+$/g, '');
  return s.trim();
}
/* Non-RO Latin/Cyrillic/Arabic/Devanagari pre-strip: protect decimal commas,
   drop parentheticals, and cut at the first "or"-style alternative. */
function _preStripLocalized(s, lang) {
  s = s.replace(/(\d),(\d)/g, '$1.$2')                 // protect decimal commas
       .replace(/[،؛]/g, ',').replace(/।/g, ',')       // Arabic / Hindi punctuation → ASCII comma
       .replace(/\s*\([^)]*\)/g, '').replace(/\s*\([^)]*$/, '');
  const or = L10N_OR[lang];
  if (or) s = s.split(new RegExp('\\s+(?:' + or + ')\\s+', 'i'))[0];
  if (lang === 'hi') {
    // PS-001: a second ingredient joined by "और"/"+" with its own quantity
    // ("1 बड़ा अंडा और 150 मिली गर्म पानी") — the EN line drives one row, so
    // keep the first noun only.
    // Only when the second part carries a METRIC quantity or is a serving
    // clause: "1 लाल और 1 हरी शिमला मिर्च" (one red + one green pepper) must
    // keep both colours.
    s = s.split(/\s+(?:और|तथा|\+)\s+(?=\d+(?:[.,]\d+)?\s*(?:ग्राम|किलो|किलोग्राम|किग्रा|मिली|मिलीलीटर|लीटर)(?:\s|$)|परोसने)/)[0];
    // Serving / garnish phrases are instructions, not product names:
    // "परोसने के लिए: …", "सजावट के लिए तिल", "… परोसने के लिए".
    // A serving phrase is never part of a product name, wherever it sits
    // ("साथ में परोसने के लिए iceberg लेट्यूस", "एवोकाडो परोसने के लिए कटा हुआ").
    s = s.replace(/\s*(?:साथ में\s+)?(?:परोसने|सजाने|सजावट|गार्निश करने|गार्निश) के लिए\s*[:：]?\s*/g, ' ').trim()
         // Any other purpose clause only when a quantity follows it
         // ("तलने के लिए 80 ग्राम लार्ड"); without one the clause may carry
         // the noun itself, so it is left alone.
         .replace(/^(?:[^\s:,]+\s+){1,4}के लिए\s*[:：]?\s+(?=[\d½¼¾⅓⅔])/, '');
  }
  return s;
}
/* Peel leading fraction / number / local measure word / connector particle
   left behind after parseIngredient's English-only extraction. */
function _postStripLocalized(n, lang) {
  const unit = L10N_UNITS[lang];
  const conn = L10N_CONN[lang];
  let prev;
  do {
    prev = n;
    // Leading fraction / number / local unit / connector particle
    n = n.replace(/^[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]\s*/, '')
         .replace(/^\d+([.,]\d+)?\s*/, '');
    // "cm/mm" residue in any script left after the number is stripped
    // ("2 cm Ingwer" → "cm ingwer", "3سم" → "سم"): drop it leading or trailing.
    n = n.replace(/^(?:cm|mm|см|мм|سم|مم|सेमी|मिमी)\.?(?=\s|$)\s*/i, '')
         .replace(/\s*\d*\s*(?:cm|mm|см|мм|سم|مم|सेमी|मिमी)\.?$/i, '');
    // Romance elisions attach directly to the noun with no space (d'ail,
    // l'huile, dell'olio) so the connector rule below (which needs a space)
    // misses them.
    n = n.replace(/^(?:d|l|dell|nell|dall|all|un)['’]\s*/i, '');
    if (unit) n = n.replace(new RegExp('^(?:' + unit + ')\\.?(?=\\s|$)\\s*', 'i'), '');
    if (conn) n = n.replace(new RegExp('^(?:' + conn + ')(?=\\s)\\s*', 'i'), '');
    // Trailing "number (+ unit)" — some locales place the qty after the noun
    // ("आलू 100 ग्राम", "بصل 3سم"), plus dimension tails ("× 5 سم").
    if (unit) n = n.replace(new RegExp('\\s*\\d+([.,]\\d+)?\\s*(?:' + unit + ')\\.?$', 'i'), '');
    n = n.replace(/\s*[×xX*]\s*\d+([.,]\d+)?\s*$/, '')                  // trailing dimension tail
         .replace(/\s+\d+([.,]\d+)?(\s*[–—~-]\s*\d+)?\s*$/, '');        // trailing bare count ("बैंगन 4")
    if (lang === 'hi' && unit) {
      // PS-001: "2 × 400 ग्राम …" leaves "× 400 ग्राम …"; quantities also sit
      // mid-phrase ("कुछ चर्बी सहित 600 ग्राम मेमने का कंधा"). Drop them.
      n = n.replace(/^[×xX*]\s*/, '')
           .replace(new RegExp('\\s*\\d+([.,]\\d+)?\\s*(?:' + unit + ')(?=\\s|$)', 'g'), ' ')
           .replace(/(^|\s)लगभग(?=\s|$)/g, ' ')
           .replace(/\s{2,}/g, ' ').trim();
    }
  } while (n !== prev);
  return n.trim();
}

/* Derive a clean, title-cased display label from a recipe's localized
   ingredient string. Reuses parseIngredient's language-neutral stripping
   (parentheses, comma clauses, leading qty/unit, " — " editorial notes) to
   reach the core noun. Returns null when nothing usable remains, so the
   caller can fall back to ITEM_LABELS. */
function _localizedLabelFrom(raw, langCode) {
  if (!raw) return null;
  // Normalize CJK/fullwidth punctuation to ASCII so parseIngredient's
  // existing parenthetical / comma stripping also trims Japanese & Chinese
  // asides ("（厚めにスライス）" → dropped, "完熟トマト、スライス" → "完熟トマト").
  let norm = String(raw)
    .replace(/[（｟［【〔]/g, '(')
    .replace(/[）｠］】〕]/g, ')')
    .replace(/[，、]/g, ',');
  // CJK: the quantity trails the noun with no separating space, so the
  // English parser can't find the boundary — peel it here and return the
  // localized noun directly.
  if (langCode === 'ja' || langCode === 'zh' || langCode === 'ko') {
    const c = _stripCjkQty(norm);
    return c ? c.charAt(0).toUpperCase() + c.slice(1) : null;
  }
  // Minimal RO clause stripper. parseIngredient's clause/prep stripping is
  // English-only; these mirror its EN rules for the Romanian markers observed
  // in production labels. Gated to RO so no other locale's text is touched —
  // including the decimal-comma protection: un-truncating "1,5 л бульона"
  // for locales without their own measure-word strip would surface orphaned
  // unit words instead of the curated ITEM_LABELS fallback.
  if (langCode === 'ro') {
    // Protect decimal commas ("3,2% grăsime", "1,5 kg") before
    // parseIngredient's first-comma split, which would truncate to "… 3".
    norm = norm.replace(/(\d),(\d)/g, '$1.$2');
    // Remove parentheticals FIRST — the "sau"/"pentru" splits below must not
    // cut inside "(sau șuncă fiartă)"-style asides and leave an unbalanced
    // paren in the label. Also drop an unclosed trailing "(…" remnant.
    norm = norm.replace(/\s*\([^)]*\)/g, '').replace(/\s*\([^)]*$/, '');
    // "Pentru varza murată: 400 g …" / "Umplutură: …" → keep what follows.
    // (pentru\s+[^\s:][^:]* — single deterministic parse, no nested
    // whitespace quantifiers: a malformed "pentru    …"-with-no-colon line
    // must not send the regex engine superlinear.)
    norm = norm.replace(/^(pentru\s+[^\s:][^:]*|sos|umplutură|umplutura|marinad[ăa]|garnitur[ăa]|aluat|glazur[ăa]|decor):\s*/i, '');
    // "X sau Y" → first alternative (mirrors the EN "or" split).
    norm = norm.split(/\s+sau\s+/i)[0];
    // Trailing PURPOSE clauses only — whitelisted heads. A blanket
    // "pentru …" strip would also eat product-defining compounds where RO
    // uses "pentru" as the noun-noun connector: "smântână pentru frișcă"
    // (whipping cream) is a different product from "smântână", and "făină
    // pentru pâine" (bread flour) from "făină". Those must survive.
    norm = norm.replace(/\s+pentru\s+(servire|servit|masă|decor|ornat|garnisit|pr[ăa]jit|pr[ăa]jire|g[ăa]tit|fr[ăa]m[âa]ntare|uns|pres[ăa]rat|stropit|umplutur[ăa]|aluat|sos|marinad[ăa]|glazur[ăa]|topping)\b.*$/i, '')
               .replace(/\s+(la\s+servire|de\s+servit)\s*$/i, '');
    // Fat/percentage residue: "chefir simplu 3.2% grăsime, bine răcit" →
    // "chefir simplu, bine răcit" (NOT end-anchored — a ", clause" may follow;
    // parseIngredient's comma split then trims the rest).
    norm = norm.replace(/\s+\d+(?:\.\d+)?\s*%(\s+gr[ăa]sime)?/gi, '');
  } else {
    norm = _preStripLocalized(norm, langCode);
  }
  const p = parseIngredient(norm);
  if (!p || !p.name) return null;
  let n = p.name.trim();
  // RO measure words that survive parseIngredient's EN-only unit extraction
  // ("1 linguriță zahăr" → qty=1, name="linguriță zahăr"). Drop the measure
  // word (and its "de" connector) so the noun stands alone. "praf" is NOT in
  // the list — "praf de copt" (baking powder) is a real ingredient name.
  if (langCode === 'ro') {
    n = n.replace(/^[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]\s*/, '')
         .replace(/^(linguri[țt][ăae]?|lingur[ăai]|c[ăa]n[ăai]|ce[șs]ti|cea[șs]c[ăa]|c[ăa][țt]e[il]|felii?|felie|buc[ăa][țt][iă]|bucat[ăa]|crengu[țt][ăae]|fire?|leg[ăa]tur[ăai]|plicuri?|plic|borcane?|conserve?|cutii?|cutie|pachete?|litri|litru|grame?|gram|kilograme?|kilogram|mililitri|mililitru)\s+((?:mic[ăi]?|mici|mare|mari|mijlocie|mijlocii|mijlociu|gros|groase|sub[țt]iri|sub[țt]ire)\s+)?(de\s+)?/i, '').trim();
  } else {
    n = _postStripLocalized(n, langCode);
  }
  if (!n) return null;
  // Capitalize first letter only; preserve internal accents / scripts
  // (CJK is unaffected by toUpperCase()).
  return n.charAt(0).toUpperCase() + n.slice(1);
}

/* Pick the representative label for a merged row: the most frequent localized
   label, tie-broken by the shortest string. Keeps the displayed name stable
   and clean when several recipes phrase the same canonical ingredient
   differently ("Ceapă galbenă" / "Ceapă roșie" / "Ceapă" → "Ceapă"). Returns
   null for an empty list. */
function _pickRepresentative(labels) {
  if (!labels || !labels.length) return null;
  const freq = new Map();
  for (const l of labels) freq.set(l, (freq.get(l) || 0) + 1);
  let best = null, bestCount = -1;
  for (const [l, c] of freq) {
    if (c > bestCount || (c === bestCount && best != null && l.length < best.length)) {
      best = l; bestCount = c;
    }
  }
  return best;
}

/* ============================================================
   MAIN ENTRY POINT
   ============================================================ */

/* Browser-runtime entry point. Accepts EITHER an array of raw EN ingredient
   strings (legacy callers) OR an array of aligned { en, loc } pairs
   (hybrid-B path). In both cases the EN side drives aggregation, categorization
   and quantity math; the loc side, when present, supplies the localized
   display label. Returns the same grouped output as buildShoppingListV2. */
// opts.pantry (PS-002): a Set of canonical names the user already has; those
// items move to a final "check if you still have" group instead of being
// dropped. Without it the output is exactly as before.
export function buildShoppingFromRawIngredients(rawIngredients, langCode, opts) {
  return _groupAndRender(rawIngredients || [], langCode, opts);
}

// PS-002: the planner (browser) registers the user's ticked staples here, so
// its existing list/PDF calls need no new argument. Node scripts never call
// it, so generated pages are unaffected.
let _defaultPantry = null;
export function setShoppingPantry(set) {
  _defaultPantry = set instanceof Set && set.size ? new Set(set) : null;
}

const HAVE_LABEL = {
  ro: 'Verifică dacă mai ai', en: 'Check if you still have', es: 'Comprueba si aún tienes', fr: 'Vérifiez s’il vous en reste',
  de: 'Prüfe, ob du noch hast', pt: 'Verifica se ainda tens', ru: 'Проверьте, есть ли дома', ar: 'تحقق مما إذا كان لا يزال لديك',
  zh: '看看家里是否还有', ja: '家にまだあるか確認', hi: 'देखें कि घर में अभी है या नहीं', tr: 'Evde hâlâ var mı kontrol et',
  it: 'Controlla se ne hai ancora', ko: '집에 아직 있는지 확인',
};

/** Aisle (category) label in a language, for lists stored by category id
 *  (the shared household list keeps 'cat:<id>' so each member reads it in
 *  their own language). Unknown ids → null. */
export function shoppingCategoryLabel(id, langCode) {
  if (id === 'have') return HAVE_LABEL[langCode] || HAVE_LABEL.en;
  const labels = CATEGORY_LABELS[langCode] || CATEGORY_LABELS.en;
  return labels[id] || CATEGORY_LABELS.en[id] || null;
}

export function buildShoppingListV2(plan, langCode, allRecipes, budgetRecipes) {
  const src = plan.isBudget ? budgetRecipes : allRecipes;
  const all = [...plan.lunches, ...plan.dinners];
  const recipesUsed = [];
  for (const name of all) {
    const r = src.find(re => re.name?.[langCode] === name || re.name?.ro === name || re.name?.en === name);
    if (r) recipesUsed.push(r);
  }

  // 1. Collect EN ingredient strings — EN always drives parsing, canonical,
  //    category and quantity math. Hybrid-B (same scheme the planner PDF
  //    already uses in app.js): when the target locale's array is reliably
  //    index-aligned with EN (same length), pair each EN string with its
  //    localized sibling so the DISPLAY LABEL can come from the recipe's own
  //    translation. A misaligned or missing locale array falls back to the
  //    plain-EN path for that whole recipe — labels then resolve via
  //    ITEM_LABELS exactly as before.
  //
  //    ALL LOCALES: _localizedLabelFrom now carries per-language quantity
  //    grammar — RO keeps its dedicated block; the Latin/Cyrillic/Arabic/
  //    Devanagari locales run through _pre/_postStripLocalized (measure words,
  //    connectors, cm tails); CJK runs through _stripCjkQty (qty peels off the
  //    noun with no space). Anything the strippers can't reduce still falls
  //    back to ITEM_LABELS → English title-case. Verified with _i18n_harness:
  //    every locale now leaks only true loanwords (Mozzarella, Sake, Tahini…),
  //    the same floor as RO.
  const HYBRID_B_LOCALES = new Set(['ro','en','de','fr','es','it','pt','ru','ja','zh','ar','hi','tr','ko']);
  const allIngr = [];
  for (const r of recipesUsed) {
    const en = r.ingredients?.en || r.ingredients?.ro || [];
    const loc = HYBRID_B_LOCALES.has(langCode) ? r.ingredients?.[langCode] : null;
    const aligned = !!(loc && loc.length === en.length);
    for (let i = 0; i < en.length; i++) {
      allIngr.push(aligned ? { en: en[i], loc: loc[i] } : en[i]);
    }
  }
  return _groupAndRender(allIngr, langCode);
}

function _groupAndRender(allIngr, langCode, opts) {
  const pantry = opts && opts.pantry instanceof Set ? (opts.pantry.size ? opts.pantry : null) : _defaultPantry; // PS-002

  // 2. Parse + canonicalize.
  // Each entry is either a raw EN string (legacy callers) or an aligned
  // { en, loc } pair (hybrid-B path). The EN string ALWAYS drives parsing,
  // canonicalization, categorization and quantity math — that machinery is
  // English-only by design. The localized string, when present, only
  // supplies the human-facing display label (resolved in step 4).
  const parsed = [];
  for (const entry of allIngr) {
    const enRaw  = typeof entry === 'string' ? entry : (entry && entry.en);
    const locRaw = typeof entry === 'string' ? null  : (entry && entry.loc);
    const p = parseIngredient(enRaw);
    if (!p) continue;
    // HH-002: optional per-entry household factor (people / recipe servings).
    // Absent or 1 → the quantity stays exactly as parsed (default unchanged).
    const factor = typeof entry === 'object' && entry && Number.isFinite(entry.factor) && entry.factor > 0 ? entry.factor : 1;
    if (factor !== 1 && p.qty) { p.qty *= factor; p.scaled = true; }
    p.canonical = canonicalName(p.name);
    p.category = categoryFor(p.canonical);
    // Aligned localized label, derived from the recipe's own localized
    // ingredient string. Null when no alignment was supplied (legacy path)
    // or the localized string parsed to nothing → falls back to ITEM_LABELS.
    p.locLabel = locRaw ? _localizedLabelFrom(locRaw, langCode) : null;
    parsed.push(p);
  }

  // 3. Group by canonical name within each category
  const byCanon = {};
  for (const p of parsed) {
    const key = p.canonical;
    (byCanon[key] || (byCanon[key] = [])).push(p);
  }

  // 4. Build output items per category
  const categoryItems = {};
  for (const cat of CATEGORY_ORDER) categoryItems[cat] = [];
  categoryItems.have = []; // PS-002: items the user already has

  // Names that are obviously orphans of bad parsing — they're a unit, an
  // adjective or fragment with no real noun. Filter them out entirely.
  // Also filters cooking equipment that occasionally leaks into ingredient
  // lists (bamboo rolling mat, wooden skewers, parchment paper).
  const ORPHAN = /^(canned|tinned|fresh|dried|raw|whole|warm|hot|cold|chilled|frozen|bunch|bunches|sprig|sprigs|stalk|stalks|head|piece|pieces|slice|slices|sheet|sheets|optional|to taste|to garnish|to serve|to finish|to top|to drizzle|extra|more|some|big|wooden|red|green|yellow|orange|white|brown|black|good|nice|generous|small|medium|large|litres?|liters?|cups?|tsp|tbsp|pinch|pieces?|day-?old|water|ice|ice cubes|cans?|tins?|jars?|packs?|packets?|portions?|servings?|hand of|handful of|knob of|plenty of|loads of|pile of|piles of|coarsely|finely|roughly|thinly|thickly|generously|lightly|gently|barely|softly|smoothly|evenly|chopped|sliced|diced|minced|crushed|grated|peeled|deseeded|cubed|julienned|halved|quartered|toasted|softened|melted|crumbled|shaved|trimmed|smoked|cracked|ground|preserved|pickled|simmered|reduced|drained|rinsed|boiled|steamed|baked|fried|grilled|roasted|sautéed|sauteed|braised|poached|cooked|undercooked|overcooked)$/i;
  // Recipe-instruction artifacts that leak into the canonical name when the
  // raw string is essentially a sentence ("Cornstarch mixed with 3 tbsp cold
  // water"). Filter the whole canonical out.
  const RECIPE_INSTRUCTION = /\b(mixed|combined|blended|whisked|whipped|stirred|beaten|tossed|tied|soaked|drained|reduced|simmered|cooked|infused|steeped)\s+(with|in|for|until|to|and)\b/i;
  const NON_FOOD = /\b(bamboo (rolling )?mat|wooden skewers?|metal skewers?|bamboo skewers?|parchment paper|cling film|aluminium foil|aluminum foil|cheesecloth|kitchen string|kitchen twine|toothpicks?|cocktail sticks?)\b/i;
  // Standalone adjective / structural fragments that survive parsing as a whole
  // "ingredient" but carry no food noun ("Boneless", "Bone-in", "Fine",
  // "Handful", "A few", "Filling option 2", "Juice of half a"). Dropped entirely.
  const FRAGMENT = /^(boneless|bone[- ]?in|skin[- ]?on|skinless|fine|coarse|mixed|ice[- ]?cold|thinly|thickly|handful|a few|few|a couple( of)?|couple( of)?|(a |an |one )?(small |little |tiny |big |large |thin |thick )?(pieces?|slices?|chunks?|slivers?|wedges?|knobs?)( of)?|(filling )?options?\s*\d*|juice of (a |half ?a? ?|the )?|zest of (a |half ?a? ?|the )?)$/i;

  for (const [canonical, items] of Object.entries(byCanon)) {
    if (ORPHAN.test(canonical) || NON_FOOD.test(canonical) || RECIPE_INSTRUCTION.test(canonical) || FRAGMENT.test(canonical) || canonical.length < 3) continue;
    const cat = items[0].category;
    const labelMap = ITEM_LABELS[langCode] || {};
    // Sentence-case the canonical name: capitalize first letter only,
    // preserve any internal accent / case (Gruyère, jalapeño).
    const titleCase = canonical.charAt(0).toUpperCase() + canonical.slice(1);
    // Hybrid-B label resolution. Primary source is the aligned localized
    // recipe label (most-frequent across merged sources, shortest tie-break).
    // ITEM_LABELS and the English title-case are fallbacks only.
    const localized = _pickRepresentative(items.map(it => it.locLabel).filter(Boolean));
    if (cat === 'pantry') {
      // Pantry staples ("salt", "olive oil"…) often carry long trailing
      // clauses in the recipe text ("Fine sea salt for the pasta water")
      // that the EN-only stripper can't trim in other languages, so the
      // curated ITEM_LABELS entry is preferred here; localized recipe text
      // and the English title-case back it up.
      const label = labelMap[canonical] || localized || titleCase;
      if (pantry && pantry.has(canonical)) categoryItems.have.push({ name: label, qty: combineItems(items, canonical) }); // with its quantity
      else categoryItems.pantry.push({ name: label });
    } else {
      // Everything else prefers the recipe's own localized wording so the
      // shopping list scales with content (no per-ingredient dictionary
      // upkeep). ITEM_LABELS / title-case only cover the no-alignment path.
      const label = localized || labelMap[canonical] || titleCase;
      categoryItems[pantry && pantry.has(canonical) ? 'have' : cat].push({ name: label, qty: combineItems(items, canonical) });
    }
  }

  // 5. Sort items alphabetically within each category
  for (const cat of [...CATEGORY_ORDER, 'have']) {
    categoryItems[cat].sort((a, b) => a.name.localeCompare(b.name));
  }

  // 6. Filter empty categories, return in CATEGORY_ORDER
  const labels = CATEGORY_LABELS[langCode] || CATEGORY_LABELS.en;
  return [...CATEGORY_ORDER, 'have']
    .filter(cat => categoryItems[cat].length > 0)
    .map(cat => ({
      id: cat,
      label: cat === 'have' ? (HAVE_LABEL[langCode] || HAVE_LABEL.en) : (labels[cat] || CATEGORY_LABELS.en[cat]),
      items: categoryItems[cat],
    }));
}
