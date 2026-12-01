# SF-011 — locale allergen lexicon: documented false-hit corrections (2026-11-29)

Phrase masks added to `scripts/allergens/locale-lexicon.mjs` (`SF011_MASKS`); no lexicon term and no SF-009 mask removed (tested against `tests/allergens/fixtures/locale-lexicon-sf009.json`). Before = outputs after SF-010; after = outputs regenerated with `node scripts/allergens/preclassify.mjs`.

**Terms added (review-3):** `SF011_TERMS` adds gluten pastry / dough names — it frolla, brisée, sfogliat*; fr feuilleté*, brisée, sablée, sablé; es quebrada, hojaldre, brisa; pt folhada, quebrada; de ~mürbeteig, ~blätterteig — so a paste mask can never hide real pastry ("formare una pasta frolla", "hasta formar una pasta quebrada", "en pâte fine feuilletée" stay detected). Adding terms only makes detection stricter; ro "fraged*" and fr "brisé" were tried and dropped because they hit "tender" meat / "riz brisé" (broken rice). Net effect on the corpus: 0 conflicts added.

**Filter safety:** locale conflicts only block an ABSENT decision; they never make a recipe eligible. Removing a false conflict therefore cannot let an allergen through by itself — an ABSENT decision still needs a valid human record (SF-009), the English pre-classification must not be CONFIRMED/POSSIBLE, and every other locale must agree.

## 1. Before / after

Conflict entries (recipe × allergen × locale line): 945 → 239; rows in `locale-conflicts.md`: 503 → 177. Entries removed: 706; entries added: 0.

| allergen | recipes with a conflict | conflict entries |
|---|---|---|
| gluten | 125 → 33 | 412 → 52 |
| crustaceans | 2 → 2 | 2 → 2 |
| eggs | 21 → 7 | 33 → 10 |
| fish | 22 → 11 | 32 → 18 |
| peanuts | 11 → 11 | 11 → 11 |
| soybeans | 49 → 45 | 68 → 58 |
| milk | 50 → 11 | 94 → 16 |
| nuts | 37 → 13 | 63 → 16 |
| celery | 4 → 4 | 4 → 4 |
| mustard | 15 → 14 | 18 → 17 |
| sesame | 4 → 4 | 4 → 4 |
| sulphites | 126 → 9 | 154 → 11 |
| lupin | 0 → 0 | 0 → 0 |
| molluscs | 37 → 13 | 50 → 20 |

| locale | conflict entries |
|---|---|
| ar | 107 → 20 |
| de | 199 → 10 |
| es | 72 → 12 |
| fr | 86 → 19 |
| hi | 61 → 22 |
| it | 72 → 11 |
| ja | 58 → 14 |
| ko | 72 → 59 |
| pt | 66 → 12 |
| ro | 70 → 11 |
| ru | 21 → 8 |
| tr | 21 → 12 |
| zh | 40 → 29 |

Recall of the locale lexicon (aligned EN-CONFIRMED lines detected in the locale line, main recipes; 156 pairs compared with the 2026-11-29 baseline fixture `tests/allergens/fixtures/locale-recall-2026-11-29.json`, test limit: no pair more than 2 points lower):
Pairs whose recall changed: milk|ro 94.8→94.7.

## 2. Removed conflicts, by correction (all classified as false hits)

| allergen | mask (phrase) | entries | why it is not the allergen |
|---|---|---|---|
| sulphites | ~schwein | 141 | Schwein = pork; "Wein" (wine) matched inside the word |
| nuts | جوز هند | 17 | coconut milk / cream — not dairy (and coconut is not an Annex II nut) |
| molluscs | chocolate | 15 | chocolate; "choco" (cuttlefish) stem |
| milk | ~granatapfel | 14 | Granatapfel = pomegranate; "Grana" cheese matched inside the word |
| gluten | cartofi făinoși | 13 | floury potatoes |
| gluten | شعيرية أرز | 12 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| eggs | soja clara | 12 | "clara" = light / clear (light soy sauce, clear water); not egg white |
| gluten | sucre semoule | 11 | caster sugar; "semoule" (semolina) in the name |
| gluten | farina di mais | 9 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | harina de arroz | 9 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | farine de riz | 9 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | ~reismehl | 9 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | farinha de arroz | 9 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | चावल का आटा | 9 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | farina di riso | 9 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | 米麺 | 9 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | harina de maíz | 8 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | ~maismehl | 8 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | făină de orez | 8 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| molluscs | polpa | 7 | polpa = pulp, polpettine = meatballs; not polpo (octopus) |
| gluten | farine de maïs | 7 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | farinha de milho | 7 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| fish | キャッサバ | 7 | cassava; "サバ" (mackerel) inside the word |
| gluten | パンダン | 7 | pandan leaf; "パン" (bread) inside the word |
| gluten | دقيق أرز | 7 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | făină de porumb | 6 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | دقيق ذرة | 6 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | tortilla de porumb | 6 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | pâte gingembre-ail | 5 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | मक्के का आटा | 5 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| milk | حليب جوز هند | 5 | coconut milk / cream — not dairy (and coconut is not an Annex II nut) |
| gluten | चावल के नूडल्स | 5 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | ~mais-tortilla | 4 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| soybeans | 콩용 | 4 | beans in general (canary beans, "for the beans"); not soybeans |
| molluscs | le moule | 4 | le moule = baking mould; not moules (mussels) |
| fish | 章鱼 | 4 | squid / octopus / cuttlefish: molluscs, not fish |
| gluten | harina de garbanzo | 4 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | ~kichererbsenmehl | 4 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | farinha de grão-de-bico | 4 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | farina di ceci | 4 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| molluscs | pour le moule | 3 | le moule = baking mould; not moules (mussels) |
| gluten | دقيق الذرة | 3 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| milk | ベルギー | 3 | Belgian / Maggi; "ギー" (ghee) matched inside the word |
| milk | mantequilla de maní | 3 | peanut butter / rice variety named after milk pudding; no dairy in the ingredient |
| nuts | nucușoară | 3 | nutmeg (variant spelling) |
| milk | smântână de cocos | 3 | coconut milk / cream — not dairy (and coconut is not an Annex II nut) |
| milk | natas de coco | 3 | coconut milk / cream — not dairy (and coconut is not an Annex II nut) |
| milk | кокосов* сливок | 3 | coconut milk / cream — not dairy (and coconut is not an Annex II nut) |
| milk | नारियल क्रीम | 3 | coconut milk / cream — not dairy (and coconut is not an Annex II nut) |
| milk | 코코넛 크림 | 3 | coconut milk / cream — not dairy (and coconut is not an Annex II nut) |
| gluten | lipicios | 3 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | муки из клейкого риса | 3 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | făină de năut | 3 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | farine de pois chiche | 3 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | دقيق حمص | 3 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | نودلز أرز | 2 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| milk | 버터넛 | 2 | butternut squash — not butter / not a nut |
| eggs | salga clara | 2 | "clara" = light / clear (light soy sauce, clear water); not egg white |
| gluten | मक्का आटा | 2 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | pasta tom yum | 2 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | دقيق الأرز | 2 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | pasta moambe | 2 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | ملح إلى عجينة | 2 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | sale in una pasta | 2 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | خبز تورتيا الذرة | 2 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | tortilla di mais | 2 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | massa de milho | 2 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | لعجينة الذرة | 2 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | écrasées en pâte | 2 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | मक्के की रोटी | 2 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | semoule de maïs | 2 | cornmeal (gluten-free) |
| milk | 腐乳 | 2 | fermented bean curd = tofu (SF-010 correction) |
| gluten | tăiței de sticlă | 2 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | cam erişte* | 2 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | ورق خبز | 2 | baking soda / baking paper / before baking ("الخبز" = baking) |
| gluten | massa de tomate | 2 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| milk | a grana media | 2 | rice grain size ("a grana lunga" = long-grain); not Grana cheese / not wheat |
| gluten | चने का आटा | 2 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| milk | a grana lunga | 2 | rice grain size ("a grana lunga" = long-grain); not Grana cheese / not wheat |
| gluten | パンカ | 2 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | صودا الخبز | 2 | baking soda / baking paper / before baking ("الخبز" = baking) |
| gluten | मक्के की टॉर्टिला | 2 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| nuts | nueces kemiri | 2 | candlenut (kemiri) — not an Annex II tree nut (EN rule: UNKNOWN) |
| nuts | noix kemiri | 2 | candlenut (kemiri) — not an Annex II tree nut (EN rule: UNKNOWN) |
| nuts | ~kemiri-nüsse | 2 | candlenut (kemiri) — not an Annex II tree nut (EN rule: UNKNOWN) |
| nuts | nozes kemiri | 2 | candlenut (kemiri) — not an Annex II tree nut (EN rule: UNKNOWN) |
| nuts | орех* кемири | 2 | candlenut (kemiri) — not an Annex II tree nut (EN rule: UNKNOWN) |
| nuts | noci kemiri | 2 | candlenut (kemiri) — not an Annex II tree nut (EN rule: UNKNOWN) |
| gluten | hasta formar una pasta | 2 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | formare una pasta | 2 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | tortilla mici din porumb | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | خبز تورتيلا صغيرة من الذرة | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| milk | lapte de nucă de cocos | 1 | coconut milk / cream — not dairy (and coconut is not an Annex II nut) |
| soybeans | えびみそ | 1 | shrimp paste / crab innards; "味噌" here is not soybean miso |
| milk | 奶油南瓜 | 1 | butternut squash — not butter / not a nut |
| milk | バターナット | 1 | butternut squash — not butter / not a nut |
| fish | 鱿鱼 | 1 | squid / octopus / cuttlefish: molluscs, not fish |
| milk | クリームピーナッツバター | 1 | smooth peanut butter; "cream" in the product name |
| gluten | tăiței rotunzi de orez | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | fideos redondos de arroz | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | 面粉质 | 1 | floury potatoes |
| molluscs | polpettine | 1 | polpa = pulp, polpettine = meatballs; not polpo (octopus) |
| gluten | 玉米面粉 | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | pâte tom yum | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| milk | tipo arroz con leche | 1 | peanut butter / rice variety named after milk pudding; no dairy in the ingredient |
| milk | type riz au lait | 1 | peanut butter / rice variety named after milk pudding; no dairy in the ingredient |
| milk | rundkornreis (milchreis) | 1 | peanut butter / rice variety named after milk pudding; no dairy in the ingredient |
| nuts | avellanada | 1 | beurre noisette / "nutty" — a colour or flavour of browned butter, not hazelnut |
| nuts | plus noisette | 1 | beurre noisette / "nutty" — a colour or flavour of browned butter, not hazelnut |
| nuts | avelanada | 1 | beurre noisette / "nutty" — a colour or flavour of browned butter, not hazelnut |
| nuts | более ореховой | 1 | beurre noisette / "nutty" — a colour or flavour of browned butter, not hazelnut |
| nuts | fındıksı | 1 | beurre noisette / "nutty" — a colour or flavour of browned butter, not hazelnut |
| nuts | nocciolata | 1 | beurre noisette / "nutty" — a colour or flavour of browned butter, not hazelnut |
| gluten | pâte moambe | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | banana-pão | 1 | plantain |
| gluten | hasta una pasta | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | en pâte fine | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | lipii de porumb | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | ペピタス | 1 | pepitas (pumpkin seeds); "ピタ" (pita) inside the word |
| gluten | tortilla de maïs | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | tortilha de milho | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | a grano lungo | 1 | long-grain (rice) |
| milk | マギー | 1 | Belgian / Maggi; "ギー" (ghee) matched inside the word |
| gluten | قبل الخبز | 1 | baking soda / baking paper / before baking ("الخبز" = baking) |
| gluten | sal en pasta | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | ポッフェルチェスパン | 1 | cast-iron pan names; "パン" = pan, not bread |
| gluten | ماء إلى عجينة | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | rallados en una pasta | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | râpés en pâte | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | مبشورة في عجينة | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | grattugiati in una pasta | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | pasta tailandesa | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | pâte thaïe | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | prik pao | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | pasta thailandese | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| milk | frijoles mantequilla | 1 | butter beans (lima beans) — not butter |
| milk | haricots beurre | 1 | butter beans (lima beans) — not butter |
| milk | feijão manteiga | 1 | butter beans (lima beans) — not butter |
| milk | فاصوليا الزبدة | 1 | butter beans (lima beans) — not butter |
| milk | 黄油豆 | 1 | butter beans (lima beans) — not butter |
| milk | バタービーンズ | 1 | butter beans (lima beans) — not butter |
| milk | tereyağı fasulyesi | 1 | butter beans (lima beans) — not butter |
| milk | fagioli di burro | 1 | butter beans (lima beans) — not butter |
| milk | 버터빈 | 1 | butter beans (lima beans) — not butter |
| milk | ~butternuss | 1 | butternut squash — not butter / not a nut |
| milk | バターナッツ | 1 | butternut squash — not butter / not a nut |
| milk | tereyağı kabağı | 1 | butternut squash — not butter / not a nut |
| mustard | ~hülsenfrücht | 1 | Hülsenfrüchte (legumes); "senf" inside the word |
| soybeans | 콩의 혼합 | 1 | beans in general (canary beans, "for the beans"); not soybeans |
| nuts | バターナッツ | 1 | butternut squash — not butter / not a nut |
| gluten | خبز ذرة (تورتيا) | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | خبز الذرة (تورتيا) | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| nuts | alunizat | 1 | beurre noisette / "nutty" — a colour or flavour of browned butter, not hazelnut |
| nuts | beurre noisette | 1 | beurre noisette / "nutty" — a colour or flavour of browned butter, not hazelnut |
| nuts | орехового цвета | 1 | beurre noisette / "nutty" — a colour or flavour of browned butter, not hazelnut |
| nuts | 榛子色 | 1 | beurre noisette / "nutty" — a colour or flavour of browned butter, not hazelnut |
| nuts | fındık rengine | 1 | beurre noisette / "nutty" — a colour or flavour of browned butter, not hazelnut |
| nuts | colore nocciola | 1 | beurre noisette / "nutty" — a colour or flavour of browned butter, not hazelnut |
| gluten | broyés en pâte | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | مطحونة إلى عجين | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| soybeans | кхао сой | 1 | khao soi (Thai dish); "сой" is not soy |
| gluten | nouilles de verre | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | نودلز زجاجية | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | ग्लास नूडल | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| milk | burro d'arachidi | 1 | peanut butter / rice variety named after milk pudding; no dairy in the ingredient |
| gluten | a grano corto | 1 | rice grain size ("a grana lunga" = long-grain); not Grana cheese / not wheat |
| gluten | făină de manioc | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | harina de mandioca | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | farine de manioc | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | ~maniokmehl | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | мука маниоки | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | دقيق الكسافا | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | कसावा आटा | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | manyok unu | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | farina di manioca | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | tăiței subțiri de amidon de orez | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | fideos finos de almidón de arroz | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | شعيرية رفيعة من نشا الأرز | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | دقيق الحمص | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| fish | dorada en sartén | 1 | "dorada / dourada" = browned; not sea bream |
| fish | dourada numa frigideira | 1 | "dorada / dourada" = browned; not sea bream |
| eggs | œufs de saumon | 1 | fish / crab roe — Annex II "eggs" means bird eggs (roe stays fish / crustaceans) |
| eggs | بيض سمك | 1 | fish / crab roe — Annex II "eggs" means bird eggs (roe stays fish / crustaceans) |
| eggs | サーモンの卵 | 1 | fish / crab roe — Annex II "eggs" means bird eggs (roe stays fish / crustaceans) |
| eggs | uova di salmone | 1 | fish / crab roe — Annex II "eggs" means bird eggs (roe stays fish / crustaceans) |
| milk | a grana corta | 1 | rice grain size ("a grana lunga" = long-grain); not Grana cheese / not wheat |
| gluten | pasta concentrada | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | चावल नूडल्स | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | عجينة الأتشيوتي | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| soybeans | spaghetti di soia | 1 | mung-bean glass noodles ("soy spaghetti") — not wheat; soy wording is a translation habit |
| gluten | macarrão de vidro | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | شعيرية زجاجية | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | ग्लास नूडल्स | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | spaghetti di soia | 1 | mung-bean glass noodles ("soy spaghetti") — not wheat; soy wording is a translation habit |
| gluten | kra pao | 1 | kra pao = holy basil; "pão" is not bread |
| nuts | キャンドルナッツ | 1 | candlenut (kemiri) — not an Annex II tree nut (EN rule: UNKNOWN) |
| nuts | ケミリナッツ | 1 | candlenut (kemiri) — not an Annex II tree nut (EN rule: UNKNOWN) |
| eggs | œufs de crabe | 1 | fish / crab roe — Annex II "eggs" means bird eggs (roe stays fish / crustaceans) |
| eggs | بيض السلطعون | 1 | fish / crab roe — Annex II "eggs" means bird eggs (roe stays fish / crustaceans) |
| eggs | केकड़े के अंडे | 1 | fish / crab roe — Annex II "eggs" means bird eggs (roe stays fish / crustaceans) |
| eggs | yengeç yumurtası | 1 | fish / crab roe — Annex II "eggs" means bird eggs (roe stays fish / crustaceans) |
| eggs | uova di granchio | 1 | fish / crab roe — Annex II "eggs" means bird eggs (roe stays fish / crustaceans) |
| soybeans | 蟹味噌 | 1 | shrimp paste / crab innards; "味噌" here is not soybean miso |
| gluten | tăiței subțiri de orez | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | fideos finos de arroz | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| soybeans | 카나리오콩 | 1 | beans in general (canary beans, "for the beans"); not soybeans |
| gluten | مهروسة إلى عجينة | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | en polvo o pasta | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | en poudre ou en pâte | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | o in pasta | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| milk | नारियल के दूध | 1 | coconut milk / cream — not dairy (and coconut is not an Annex II nut) |
| milk | cremă de tartru | 1 | cream of tartar (potassium bitartrate) — not dairy, not wine |
| milk | crème de tartre | 1 | cream of tartar (potassium bitartrate) — not dairy, not wine |
| milk | كريمة الطرطر | 1 | cream of tartar (potassium bitartrate) — not dairy, not wine |
| milk | クリームオブタルタル | 1 | cream of tartar (potassium bitartrate) — not dairy, not wine |
| milk | क्रीम ऑफ टार्टर | 1 | cream of tartar (potassium bitartrate) — not dairy, not wine |
| milk | 크림 오브 타르타르 | 1 | cream of tartar (potassium bitartrate) — not dairy, not wine |
| sulphites | ~weinstein | 1 | Weinstein = cream of tartar |
| sulphites | винного камня | 1 | cream of tartar (potassium bitartrate) — not dairy, not wine |
| milk | a grana rotonda | 1 | rice grain size ("a grana lunga" = long-grain); not Grana cheese / not wheat |
| gluten | मकई का आटा | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | făină de hrișcă | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | harina de trigo sarraceno | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | farine de sarrasin | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | ~buchweizenmehl | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | farinha de trigo-sarraceno | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | دقيق حنطة سوداء | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | そば粉 | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | कुट्टू का आटा | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | karabuğday unu | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | farina di grano saraceno | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | عجينة لوز | 1 | a culinary paste (garlic, ginger, curry, tom yum, achiote, tomato, chilli) — not pasta / dough |
| gluten | farine de pois chiches | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | făină albă de porumb | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | harina blanca de maíz | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | farinha branca de milho | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | tăiței plați de orez | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |
| gluten | ~maisgrieß | 1 | gluten-free flour, starch, noodle or corn product (mirrors the English mask: rice, corn, chickpea, buckwheat, cassava …) |

Check: for every removed entry, after masking the locale line contains no other word of the same allergen (0 of 706 still hit; scratch classification script).

<details><summary>All removed entries (recipe · allergen · locale:line · matched word · mask)</summary>

| recipe | allergen | locale:line | matched | mask |
|---|---|---|---|---|
| budget:budget_007 Polenta with cheese & sour cream | gluten | es:1 | harina | harina de maíz |
| budget:budget_007 Polenta with cheese & sour cream | gluten | fr:1 | semoule | semoule de maïs |
| budget:budget_007 Polenta with cheese & sour cream | gluten | de:1 | grieß | ~maisgrieß |
| budget:budget_007 Polenta with cheese & sour cream | gluten | ar:1 | دقيق | دقيق الذرة |
| budget:budget_007 Polenta with cheese & sour cream | gluten | hi:1 | आटा | मक्के का आटा |
| budget:budget_007 Polenta with cheese & sour cream | gluten | it:1 | farina | farina di mais |
| main:3 Quiche Lorraine | molluscs | fr:8 | moule | pour le moule |
| main:8 Tacos | gluten | ro:2 | tortilla | tortilla mici din porumb |
| main:8 Tacos | gluten | ar:2 | خبز | خبز تورتيلا صغيرة من الذرة |
| main:11 Souvlaki | sulphites | de:1 | wein | ~schwein |
| main:12 Dhal | milk | ro:12 | lapte | lapte de nucă de cocos |
| main:16 Pad Thai | gluten | ar:1 | نودلز | نودلز أرز |
| main:17 Schnitzel | sulphites | de:1 | wein | ~schwein |
| main:18 Feijoada | sulphites | de:2 | wein | ~schwein |
| main:21 Pho | gluten | ar:1 | شعيرية | شعيرية أرز |
| main:27 Swedish Meatballs | sulphites | de:1 | wein | ~schwein |
| main:28 Classic Japanese Ramen | sulphites | de:2 | wein | ~schwein |
| main:28 Classic Japanese Ramen | sulphites | de:5 | wein | ~schwein |
| main:32 Goulash | sulphites | de:8 | wein | ~schwein |
| main:38 Pavlova | molluscs | it:8 | polpa | polpa |
| main:41 Nasi Goreng | soybeans | ja:9 | みそ | えびみそ |
| main:48 Adobo | sulphites | de:1 | wein | ~schwein |
| main:52 Stamppot | gluten | ro:1 | făinoși | cartofi făinoși |
| main:52 Stamppot | sulphites | de:3 | wein | ~schwein |
| main:53 Hangi | milk | zh:5 | 奶油 | 奶油南瓜 |
| main:53 Hangi | milk | ja:5 | バター | バターナット |
| main:53 Hangi | milk | ko:5 | 버터 | 버터넛 |
| main:54 Moules-frites | gluten | ro:2 | făinoși | cartofi făinoși |
| main:59 Crni Rizot | fish | zh:1 | 鱼 | 鱿鱼 |
| main:61 Biryani | gluten | fr:3 | pate | pâte gingembre-ail |
| main:67 Banh Mi | sulphites | de:2 | wein | ~schwein |
| main:68 Satay | milk | ja:10 | クリーム | クリームピーナッツバター |
| main:70 Pupusa | gluten | ro:1 | făină | făină de porumb |
| main:70 Pupusa | gluten | es:1 | harina | harina de maíz |
| main:70 Pupusa | gluten | fr:1 | farine | farine de maïs |
| main:70 Pupusa | gluten | de:1 | mehl | ~maismehl |
| main:70 Pupusa | gluten | pt:1 | farinha | farinha de milho |
| main:70 Pupusa | gluten | ar:1 | دقيق | دقيق الذرة |
| main:70 Pupusa | gluten | it:1 | farina | farina di mais |
| main:73 Momo | sulphites | de:3 | wein | ~schwein |
| main:74 Encebollado | fish | ja:2 | サバ | キャッサバ |
| main:76 Lobio | milk | de:13 | grana | ~granatapfel |
| main:80 Stoofvlees | milk | ja:2 | ギー | ベルギー |
| main:86 Nihari | gluten | fr:5 | pate | pâte gingembre-ail |
| main:87 Bún bò Huế | gluten | ro:4 | tăiței | tăiței rotunzi de orez |
| main:87 Bún bò Huế | gluten | es:4 | fideos | fideos redondos de arroz |
| main:87 Bún bò Huế | gluten | ar:4 | شعيرية | شعيرية أرز |
| main:87 Bún bò Huế | sulphites | de:1 | wein | ~schwein |
| main:91 Cullen Skink | gluten | ro:3 | făinoși | cartofi făinoși |
| main:91 Cullen Skink | gluten | zh:3 | 面粉 | 面粉质 |
| main:92 Gado-Gado | milk | es:10 | mantequilla | mantequilla de maní |
| main:94 Chiles en nogada | milk | de:14 | grana | ~granatapfel |
| main:94 Chiles en nogada | sulphites | de:2 | wein | ~schwein |
| main:95 Lentil Soup | eggs | es:1 | clara | salga clara |
| main:97 Jollof Rice | eggs | es:1 | clara | salga clara |
| main:99 Khorovats | sulphites | de:1 | wein | ~schwein |
| main:100 Verivorst | sulphites | de:1 | wein | ~schwein |
| main:100 Verivorst | sulphites | de:2 | wein | ~schwein |
| main:100 Verivorst | sulphites | de:10 | wein | ~schwein |
| main:102 Tteokbokki | molluscs | it:2 | polpettine | polpettine |
| main:105 Fesenjan | milk | de:3 | grana | ~granatapfel |
| main:105 Fesenjan | milk | de:11 | grana | ~granatapfel |
| main:106 Kare-Kare | milk | es:2 | mantequilla | mantequilla de maní |
| main:109 Arroz Chaufa | sulphites | de:2 | wein | ~schwein |
| main:111 Tamale | gluten | ro:2 | făină | făină de porumb |
| main:111 Tamale | gluten | es:2 | masa | harina de maíz |
| main:111 Tamale | gluten | fr:2 | farine | farine de maïs |
| main:111 Tamale | gluten | de:2 | mehl | ~maismehl |
| main:111 Tamale | gluten | pt:2 | farinha | farinha de milho |
| main:111 Tamale | gluten | ar:2 | دقيق | دقيق ذرة |
| main:111 Tamale | gluten | zh:2 | 面粉 | 玉米面粉 |
| main:111 Tamale | gluten | hi:2 | आटा | मक्का आटा |
| main:111 Tamale | gluten | it:2 | farina | farina di mais |
| main:111 Tamale | sulphites | de:3 | wein | ~schwein |
| main:111 Tamale | sulphites | de:8 | wein | ~schwein |
| main:112 Tom Yum | gluten | es:11 | pasta | pasta tom yum |
| main:112 Tom Yum | gluten | fr:11 | pate | pâte tom yum |
| main:112 Tom Yum | gluten | it:11 | pasta | pasta tom yum |
| main:118 Chicken Tagine | molluscs | it:10 | polpa | polpa |
| main:120 Arepa | gluten | ro:2 | făină | făină de porumb |
| main:120 Arepa | gluten | es:2 | harina | harina de maíz |
| main:120 Arepa | gluten | fr:2 | farine | farine de maïs |
| main:120 Arepa | gluten | de:2 | mehl | ~maismehl |
| main:120 Arepa | gluten | pt:2 | farinha | farinha de milho |
| main:120 Arepa | gluten | ar:2 | دقيق | دقيق ذرة |
| main:120 Arepa | gluten | hi:2 | आटा | मक्के का आटा |
| main:120 Arepa | gluten | it:2 | farina | farina di mais |
| main:121 Karelian Pie | milk | es:8 | leche | tipo arroz con leche |
| main:121 Karelian Pie | milk | fr:8 | lait | type riz au lait |
| main:121 Karelian Pie | milk | de:8 | milch | rundkornreis (milchreis) |
| main:124 Kottu | nuts | ar:14 | جوز | جوز هند |
| main:124 Kottu | nuts | ar:16 | جوز | جوز هند |
| main:125 Piragi | gluten | fr:4 | semoule | sucre semoule |
| main:126 Banh Xeo | gluten | ro:1 | făină | făină de orez |
| main:126 Banh Xeo | gluten | es:1 | harina | harina de arroz |
| main:126 Banh Xeo | gluten | fr:1 | farine | farine de riz |
| main:126 Banh Xeo | gluten | de:1 | mehl | ~reismehl |
| main:126 Banh Xeo | gluten | pt:1 | farinha | farinha de arroz |
| main:126 Banh Xeo | gluten | ar:1 | دقيق | دقيق الأرز |
| main:126 Banh Xeo | gluten | hi:1 | आटा | चावल का आटा |
| main:126 Banh Xeo | gluten | it:1 | farina | farina di riso |
| main:126 Banh Xeo | gluten | fr:5 | semoule | sucre semoule |
| main:126 Banh Xeo | gluten | fr:16 | semoule | sucre semoule |
| main:126 Banh Xeo | sulphites | de:4 | wein | ~schwein |
| main:126 Banh Xeo | sulphites | de:9 | wein | ~schwein |
| main:130 Coconut Rice | gluten | fr:5 | semoule | sucre semoule |
| main:130 Coconut Rice | gluten | ja:6 | パン | パンダン |
| main:131 Nasi lemak | gluten | ja:5 | パン | パンダン |
| main:133 Beans with Sausages | sulphites | de:2 | wein | ~schwein |
| main:135 Pasta alla Norma | gluten | fr:9 | semoule | sucre semoule |
| main:138 Chicken Kiev | nuts | es:14 | avellanada | avellanada |
| main:138 Chicken Kiev | nuts | fr:14 | noisette | plus noisette |
| main:138 Chicken Kiev | nuts | pt:14 | avelanada | avelanada |
| main:138 Chicken Kiev | nuts | ru:14 | ореховои | более ореховой |
| main:138 Chicken Kiev | nuts | tr:14 | fındıksı | fındıksı |
| main:138 Chicken Kiev | nuts | it:14 | nocciolata | nocciolata |
| main:139 Cepelinai | gluten | ro:2 | făinoși | cartofi făinoși |
| main:139 Cepelinai | sulphites | de:6 | wein | ~schwein |
| main:142 Moambe chicken | gluten | es:9 | pasta | pasta moambe |
| main:142 Moambe chicken | gluten | fr:9 | pate | pâte moambe |
| main:142 Moambe chicken | gluten | it:9 | pasta | pasta moambe |
| main:142 Moambe chicken | gluten | pt:15 | pao | banana-pão |
| main:142 Moambe chicken | milk | es:9 | mantequilla | mantequilla de maní |
| main:143 Cassoulet | sulphites | de:3 | wein | ~schwein |
| main:143 Cassoulet | sulphites | de:4 | wein | ~schwein |
| main:143 Cassoulet | sulphites | de:5 | wein | ~schwein |
| main:143 Cassoulet | sulphites | de:10 | wein | ~schwein |
| main:143 Cassoulet | sulphites | de:13 | wein | ~schwein |
| main:144 Pasticada | sulphites | de:2 | wein | ~schwein |
| main:145 Sheftalia | sulphites | de:1 | wein | ~schwein |
| main:145 Sheftalia | sulphites | de:2 | wein | ~schwein |
| main:145 Sheftalia | sulphites | de:3 | wein | ~schwein |
| main:146 Cevapi | gluten | es:3 | pasta | hasta una pasta |
| main:146 Cevapi | gluten | fr:3 | pate | en pâte fine |
| main:146 Cevapi | gluten | ar:3 | عجينة | ملح إلى عجينة |
| main:146 Cevapi | gluten | it:3 | pasta | sale in una pasta |
| main:147 Fufu | fish | ja:1 | サバ | キャッサバ |
| main:148 Khinkali | sulphites | de:7 | wein | ~schwein |
| main:149 Pozole | gluten | ro:17 | lipii | lipii de porumb |
| main:149 Pozole | gluten | ar:17 | خبز | خبز تورتيا الذرة |
| main:149 Pozole | sulphites | de:1 | wein | ~schwein |
| main:149 Pozole | sulphites | de:2 | wein | ~schwein |
| main:150 Pepian | gluten | ja:3 | ピタ | ペピタス |
| main:150 Pepian | gluten | ro:15 | tortilla | tortilla de porumb |
| main:150 Pepian | gluten | fr:15 | tortilla | tortilla de maïs |
| main:150 Pepian | gluten | de:15 | tortilla | ~mais-tortilla |
| main:150 Pepian | gluten | pt:15 | tortilha | tortilha de milho |
| main:150 Pepian | gluten | ar:15 | خبز | خبز تورتيا الذرة |
| main:150 Pepian | gluten | it:15 | tortilla | tortilla di mais |
| main:152 Plov | gluten | it:3 | grano | a grano lungo |
| main:153 Potica | gluten | fr:14 | semoule | sucre semoule |
| main:154 Egusi soup | milk | ja:12 | ギー | マギー |
| main:155 Kotlet schabowy | gluten | ro:11 | făinoși | cartofi făinoși |
| main:155 Kotlet schabowy | sulphites | de:1 | wein | ~schwein |
| main:157 Pastel de Choclo | gluten | pt:13 | massa | massa de milho |
| main:157 Pastel de Choclo | gluten | ar:13 | لعجينة | لعجينة الذرة |
| main:157 Pastel de Choclo | gluten | pt:17 | massa | massa de milho |
| main:157 Pastel de Choclo | gluten | ar:17 | لعجينة | لعجينة الذرة |
| main:157 Pastel de Choclo | gluten | ar:18 | الخبز | قبل الخبز |
| main:158 Pljeskavica | gluten | es:4 | pasta | sal en pasta |
| main:158 Pljeskavica | gluten | fr:4 | pate | écrasées en pâte |
| main:158 Pljeskavica | gluten | ar:4 | عجينة | ملح إلى عجينة |
| main:158 Pljeskavica | gluten | it:4 | pasta | sale in una pasta |
| main:158 Pljeskavica | sulphites | de:2 | wein | ~schwein |
| main:159 Poffertjes | gluten | ja:11 | パン | ポッフェルチェスパン |
| main:162 Tlayudas | soybeans | ko:4 | 콩 | 콩용 |
| main:162 Tlayudas | soybeans | ko:6 | 콩 | 콩용 |
| main:163 Bandeja Paisa | gluten | ro:10 | făină | făină de porumb |
| main:163 Bandeja Paisa | gluten | es:10 | harina | harina de maíz |
| main:163 Bandeja Paisa | gluten | fr:10 | farine | farine de maïs |
| main:163 Bandeja Paisa | gluten | de:10 | mehl | ~maismehl |
| main:163 Bandeja Paisa | gluten | pt:10 | farinha | farinha de milho |
| main:163 Bandeja Paisa | gluten | ar:10 | دقيق | دقيق الذرة |
| main:163 Bandeja Paisa | gluten | hi:10 | आटा | मक्का आटा |
| main:163 Bandeja Paisa | gluten | it:10 | farina | farina di mais |
| main:163 Bandeja Paisa | soybeans | ko:3 | 콩 | 콩용 |
| main:163 Bandeja Paisa | soybeans | ko:4 | 콩 | 콩용 |
| main:163 Bandeja Paisa | sulphites | de:7 | wein | ~schwein |
| main:164 Lángos | gluten | ar:9 | عجينة | ماء إلى عجينة |
| main:165 Rajma | gluten | es:6 | pasta | rallados en una pasta |
| main:165 Rajma | gluten | fr:6 | pate | râpés en pâte |
| main:165 Rajma | gluten | ar:6 | عجينة | مبشورة في عجينة |
| main:165 Rajma | gluten | it:6 | pasta | grattugiati in una pasta |
| main:165 Rajma | molluscs | it:8 | polpa | polpa |
| main:168 Shepherd's Pie | gluten | ro:14 | făinoși | cartofi făinoși |
| main:169 Mapo Tofu | gluten | fr:11 | semoule | sucre semoule |
| main:169 Mapo Tofu | sulphites | de:2 | wein | ~schwein |
| main:170 Menemen | molluscs | it:4 | polpa | polpa |
| main:172 Clam Chowder | gluten | ro:9 | făinoși | cartofi făinoși |
| main:173 Currywurst | sulphites | de:1 | wein | ~schwein |
| main:174 Tom Kha Gai | gluten | es:14 | pasta | pasta tailandesa |
| main:174 Tom Kha Gai | gluten | fr:14 | pate | pâte thaïe |
| main:174 Tom Kha Gai | gluten | pt:14 | pao | prik pao |
| main:174 Tom Kha Gai | gluten | it:14 | pasta | pasta thailandese |
| main:175 Cachupa | milk | es:3 | mantequilla | frijoles mantequilla |
| main:175 Cachupa | milk | fr:3 | beurre | haricots beurre |
| main:175 Cachupa | milk | pt:3 | manteiga | feijão manteiga |
| main:175 Cachupa | milk | ar:3 | الزبدة | فاصوليا الزبدة |
| main:175 Cachupa | milk | zh:3 | 黄油 | 黄油豆 |
| main:175 Cachupa | milk | ja:3 | バター | バタービーンズ |
| main:175 Cachupa | milk | tr:3 | tereyagı | tereyağı fasulyesi |
| main:175 Cachupa | milk | it:3 | burro | fagioli di burro |
| main:175 Cachupa | milk | ko:3 | 버터 | 버터빈 |
| main:175 Cachupa | milk | de:14 | butter | ~butternuss |
| main:175 Cachupa | milk | ja:14 | バター | バターナッツ |
| main:175 Cachupa | milk | tr:14 | tereyagı | tereyağı kabağı |
| main:175 Cachupa | milk | ko:14 | 버터 | 버터넛 |
| main:175 Cachupa | mustard | de:3 | senf | ~hülsenfrücht |
| main:175 Cachupa | nuts | ja:14 | ナッツ | バターナッツ |
| main:175 Cachupa | soybeans | ko:3 | 콩 | 콩의 혼합 |
| main:175 Cachupa | sulphites | de:4 | wein | ~schwein |
| main:175 Cachupa | sulphites | de:5 | wein | ~schwein |
| main:175 Cachupa | sulphites | de:17 | wein | ~schwein |
| main:176 Pav Bhaji | gluten | ro:1 | făinoși | cartofi făinoși |
| main:177 Karelian stew | sulphites | de:2 | wein | ~schwein |
| main:178 Boeuf Bourguignon | sulphites | de:2 | wein | ~schwein |
| main:180 Okonomiyaki | sulphites | de:5 | wein | ~schwein |
| main:181 Tonkotsu Ramen | sulphites | de:1 | wein | ~schwein |
| main:181 Tonkotsu Ramen | sulphites | de:5 | wein | ~schwein |
| main:182 Shoyu Ramen | sulphites | de:5 | wein | ~schwein |
| main:183 Miso Ramen | sulphites | de:1 | wein | ~schwein |
| main:183 Miso Ramen | sulphites | de:4 | wein | ~schwein |
| main:187 Mole Poblano | gluten | ro:7 | tortilla | tortilla de porumb |
| main:187 Mole Poblano | gluten | de:7 | tortillas | ~mais-tortilla |
| main:187 Mole Poblano | gluten | ar:7 | خبز | خبز ذرة (تورتيا) |
| main:187 Mole Poblano | gluten | hi:7 | रोटी | मक्के की रोटी |
| main:187 Mole Poblano | gluten | ro:13 | tortilla | tortilla de porumb |
| main:187 Mole Poblano | gluten | de:13 | tortillas | ~mais-tortilla |
| main:187 Mole Poblano | gluten | hi:13 | रोटी | मक्के की रोटी |
| main:187 Mole Poblano | molluscs | pt:8 | chocolate | chocolate |
| main:187 Mole Poblano | sulphites | de:10 | wein | ~schwein |
| main:188 Chilaquiles | gluten | ro:1 | tortilla | tortilla de porumb |
| main:188 Chilaquiles | gluten | de:1 | tortillas | ~mais-tortilla |
| main:188 Chilaquiles | gluten | ar:1 | خبز | خبز الذرة (تورتيا) |
| main:188 Chilaquiles | gluten | it:1 | tortilla | tortilla di mais |
| main:189 Tres Leches Cake | gluten | fr:2 | semoule | sucre semoule |
| main:191 Croque Monsieur | nuts | ro:7 | nucușoară | nucușoară |
| main:192 Crêpes | gluten | fr:8 | semoule | sucre semoule |
| main:192 Crêpes | nuts | ro:4 | alunizat | alunizat |
| main:192 Crêpes | nuts | fr:4 | noisette | beurre noisette |
| main:192 Crêpes | nuts | ru:4 | орехового | орехового цвета |
| main:192 Crêpes | nuts | zh:4 | 榛子 | 榛子色 |
| main:192 Crêpes | nuts | tr:4 | fındık | fındık rengine |
| main:192 Crêpes | nuts | it:4 | nocciola | colore nocciola |
| main:195 Gyros | sulphites | de:1 | wein | ~schwein |
| main:196 Pastitsio | nuts | ro:10 | nucușoară | nucușoară |
| main:200 Lasagne alla Bolognese | nuts | ro:2 | nucușoară | nucușoară |
| main:202 Tiramisu | gluten | fr:3 | semoule | sucre semoule |
| main:202 Tiramisu | molluscs | pt:8 | chocolate | chocolate |
| main:204 Butter Chicken | gluten | fr:2 | pate | pâte gingembre-ail |
| main:205 Hyderabadi Lamb Biryani | gluten | fr:6 | pate | pâte gingembre-ail |
| main:207 Rogan Josh | gluten | fr:4 | pate | broyés en pâte |
| main:207 Rogan Josh | gluten | ar:4 | عجين | مطحونة إلى عجين |
| main:208 Samosa | gluten | ro:2 | făinoși | cartofi făinoși |
| main:210 Massaman Curry | milk | ro:4 | smântână | smântână de cocos |
| main:210 Massaman Curry | milk | pt:4 | natas | natas de coco |
| main:210 Massaman Curry | milk | ru:4 | сливок | кокосов* сливок |
| main:210 Massaman Curry | milk | hi:4 | क्रीम | नारियल क्रीम |
| main:210 Massaman Curry | milk | ko:4 | 크림 | 코코넛 크림 |
| main:212 Khao Soi | milk | ro:4 | smântână | smântână de cocos |
| main:212 Khao Soi | milk | pt:4 | natas | natas de coco |
| main:212 Khao Soi | milk | ru:4 | сливок | кокосов* сливок |
| main:212 Khao Soi | milk | hi:4 | क्रीम | नारियल क्रीम |
| main:212 Khao Soi | milk | ko:4 | 크림 | 코코넛 크림 |
| main:212 Khao Soi | soybeans | ru:1 | сои | кхао сой |
| main:213 Mango Sticky Rice | gluten | ro:1 | lipicios | lipicios |
| main:213 Mango Sticky Rice | gluten | ja:5 | パン | パンダン |
| main:213 Mango Sticky Rice | gluten | ro:8 | făină | făină de orez |
| main:213 Mango Sticky Rice | gluten | es:8 | harina | harina de arroz |
| main:213 Mango Sticky Rice | gluten | fr:8 | farine | farine de riz |
| main:213 Mango Sticky Rice | gluten | de:8 | mehl | ~reismehl |
| main:213 Mango Sticky Rice | gluten | pt:8 | farinha | farinha de arroz |
| main:213 Mango Sticky Rice | gluten | ar:8 | دقيق | دقيق أرز |
| main:213 Mango Sticky Rice | gluten | hi:8 | आटा | चावल का आटा |
| main:213 Mango Sticky Rice | gluten | it:8 | farina | farina di riso |
| main:223 Bigos | sulphites | de:3 | wein | ~schwein |
| main:226 Vietnamese Spring Rolls | gluten | ar:4 | شعيرية | شعيرية أرز |
| main:226 Vietnamese Spring Rolls | gluten | ja:4 | 麺 | 米麺 |
| main:226 Vietnamese Spring Rolls | sulphites | de:3 | wein | ~schwein |
| main:230 Romanian Cabbage Rolls | sulphites | de:2 | wein | ~schwein |
| main:230 Romanian Cabbage Rolls | sulphites | de:6 | wein | ~schwein |
| main:231 Polenta with Cheese & Sour Cream | gluten | es:1 | harina | harina de maíz |
| main:231 Polenta with Cheese & Sour Cream | gluten | fr:1 | semoule | semoule de maïs |
| main:231 Polenta with Cheese & Sour Cream | gluten | de:1 | mehl | ~maismehl |
| main:231 Polenta with Cheese & Sour Cream | gluten | pt:1 | farinha | farinha de milho |
| main:231 Polenta with Cheese & Sour Cream | gluten | ar:1 | دقيق | دقيق ذرة |
| main:231 Polenta with Cheese & Sour Cream | gluten | hi:1 | आटा | मक्के का आटा |
| main:231 Polenta with Cheese & Sour Cream | gluten | it:1 | farina | farina di mais |
| main:235 Romanian Grilled Minced Meat Rolls | sulphites | de:2 | wein | ~schwein |
| main:238 Roasted Pork Loin | sulphites | de:1 | wein | ~schwein |
| main:239 Yangzhou Fried Rice | eggs | es:10 | clara | soja clara |
| main:239 Yangzhou Fried Rice | sulphites | de:3 | wein | ~schwein |
| main:240 Lo Mein | eggs | es:3 | clara | soja clara |
| main:240 Lo Mein | sulphites | de:2 | wein | ~schwein |
| main:241 Wonton Soup | eggs | es:6 | clara | soja clara |
| main:241 Wonton Soup | sulphites | de:2 | wein | ~schwein |
| main:242 General Tso's Chicken | eggs | es:5 | clara | soja clara |
| main:242 General Tso's Chicken | eggs | es:8 | clara | soja clara |
| main:243 Char Siu | eggs | es:3 | clara | soja clara |
| main:243 Char Siu | milk | zh:11 | 乳 | 腐乳 |
| main:243 Char Siu | milk | ja:11 | 乳 | 腐乳 |
| main:243 Char Siu | sulphites | de:1 | wein | ~schwein |
| main:244 Hot and Sour Soup | eggs | es:8 | clara | soja clara |
| main:244 Hot and Sour Soup | sulphites | de:6 | wein | ~schwein |
| main:245 Cantonese Roast Duck | eggs | es:4 | clara | soja clara |
| main:248 Japchae | gluten | ro:1 | tăiței | tăiței de sticlă |
| main:248 Japchae | gluten | fr:1 | nouilles | nouilles de verre |
| main:248 Japchae | gluten | ar:1 | نودلز | نودلز زجاجية |
| main:248 Japchae | gluten | hi:1 | नूडल | ग्लास नूडल |
| main:248 Japchae | gluten | tr:1 | eristesi | cam erişte* |
| main:249 Kimchi Jjigae | sulphites | de:1 | wein | ~schwein |
| main:257 Mandu | sulphites | de:4 | wein | ~schwein |
| main:260 Gamjatang | sulphites | de:1 | wein | ~schwein |
| main:261 Jeyuk Bokkeum | sulphites | de:1 | wein | ~schwein |
| main:264 Potato Gnocchi | gluten | ro:1 | făinoși | cartofi făinoși |
| main:272 Soufflé au Fromage | molluscs | fr:1 | moule | le moule |
| main:272 Soufflé au Fromage | molluscs | fr:4 | moule | pour le moule |
| main:273 Romanian Pork Aspic | sulphites | de:1 | wein | ~schwein |
| main:274 Romanian Pork Stew | sulphites | de:1 | wein | ~schwein |
| main:276 Romanian Lamb Pâté | gluten | ar:3 | خبز | ورق خبز |
| main:276 Romanian Lamb Pâté | molluscs | fr:10 | moule | le moule |
| main:277 Romanian Potato Moussaka | sulphites | de:2 | wein | ~schwein |
| main:278 Jiaozi | sulphites | de:1 | wein | ~schwein |
| main:279 Xiaolongbao | sulphites | de:1 | wein | ~schwein |
| main:279 Xiaolongbao | sulphites | de:5 | wein | ~schwein |
| main:280 Dan Dan Noodles | milk | it:4 | burro | burro d'arachidi |
| main:280 Dan Dan Noodles | sulphites | de:2 | wein | ~schwein |
| main:283 Tonkatsu | sulphites | de:1 | wein | ~schwein |
| main:286 Takoyaki | fish | zh:5 | 鱼 | 章鱼 |
| main:287 Mochi | gluten | ro:1 | făină | făină de orez |
| main:287 Mochi | gluten | es:1 | harina | harina de arroz |
| main:287 Mochi | gluten | fr:1 | farine | farine de riz |
| main:287 Mochi | gluten | de:1 | mehl | ~reismehl |
| main:287 Mochi | gluten | pt:1 | farinha | farinha de arroz |
| main:287 Mochi | gluten | ru:1 | муки | муки из клейкого риса |
| main:287 Mochi | gluten | ar:1 | دقيق | دقيق أرز |
| main:287 Mochi | gluten | hi:1 | आटा | चावल का आटा |
| main:287 Mochi | gluten | it:1 | farina | farina di riso |
| main:288 Bún Chả | gluten | ar:7 | شعيرية | شعيرية أرز |
| main:288 Bún Chả | gluten | ja:7 | 麺 | 米麺 |
| main:288 Bún Chả | sulphites | de:1 | wein | ~schwein |
| main:288 Bún Chả | sulphites | de:2 | wein | ~schwein |
| main:289 Cơm Tấm | gluten | it:7 | grano | a grano corto |
| main:289 Cơm Tấm | sulphites | de:1 | wein | ~schwein |
| main:290 Bánh Cuốn | gluten | ro:1 | făină | făină de orez |
| main:290 Bánh Cuốn | gluten | es:1 | harina | harina de arroz |
| main:290 Bánh Cuốn | gluten | fr:1 | farine | farine de riz |
| main:290 Bánh Cuốn | gluten | de:1 | mehl | ~reismehl |
| main:290 Bánh Cuốn | gluten | pt:1 | farinha | farinha de arroz |
| main:290 Bánh Cuốn | gluten | ar:1 | دقيق | دقيق أرز |
| main:290 Bánh Cuốn | gluten | hi:1 | आटा | चावल का आटा |
| main:290 Bánh Cuốn | gluten | it:1 | farina | farina di riso |
| main:290 Bánh Cuốn | sulphites | de:6 | wein | ~schwein |
| main:291 Thịt Kho Trứng | sulphites | de:1 | wein | ~schwein |
| main:292 Bò Kho | gluten | pt:8 | massa | massa de tomate |
| main:293 Kharcho | gluten | pt:6 | massa | massa de tomate |
| main:294 Mtsvadi | sulphites | de:1 | wein | ~schwein |
| main:295 Pkhali | milk | de:10 | grana | ~granatapfel |
| main:297 Satsivi | milk | de:13 | grana | ~granatapfel |
| main:297 Satsivi | milk | de:14 | grana | ~granatapfel |
| main:298 Moroccan Couscous | milk | it:1 | grana | a grana media |
| main:303 Brigadeiro | molluscs | pt:4 | chocolate | chocolate |
| main:306 Picanha | fish | ja:4 | サバ | キャッサバ |
| main:306 Picanha | gluten | ro:4 | făină | făină de manioc |
| main:306 Picanha | gluten | es:4 | harina | harina de mandioca |
| main:306 Picanha | gluten | fr:4 | farine | farine de manioc |
| main:306 Picanha | gluten | de:4 | mehl | ~maniokmehl |
| main:306 Picanha | gluten | ru:4 | мука | мука маниоки |
| main:306 Picanha | gluten | ar:4 | دقيق | دقيق الكسافا |
| main:306 Picanha | gluten | hi:4 | आटा | कसावा आटा |
| main:306 Picanha | gluten | tr:4 | unu | manyok unu |
| main:306 Picanha | gluten | it:4 | farina | farina di manioca |
| main:307 Açaí na Tigela | molluscs | it:1 | polpa | polpa |
| main:311 Cuban Sandwich | sulphites | de:5 | wein | ~schwein |
| main:313 Cuban Ajiaco | fish | ja:8 | サバ | キャッサバ |
| main:313 Cuban Ajiaco | sulphites | de:2 | wein | ~schwein |
| main:315 Locro de Papa | gluten | ro:1 | făinoși | cartofi făinoși |
| main:323 Churros con Chocolate | molluscs | pt:8 | chocolate | chocolate |
| main:335 Bifana | sulphites | de:1 | wein | ~schwein |
| main:337 Tripas à Moda do Porto | sulphites | de:1 | wein | ~schwein |
| main:337 Tripas à Moda do Porto | sulphites | de:2 | wein | ~schwein |
| main:340 Töltött Káposzta | sulphites | de:2 | wein | ~schwein |
| main:341 Dobos Torte | molluscs | pt:4 | chocolate | chocolate |
| main:341 Dobos Torte | molluscs | fr:10 | moule | pour le moule |
| main:343 Somlói Galuska | molluscs | pt:9 | chocolate | chocolate |
| main:346 Argentine Locro | sulphites | de:3 | wein | ~schwein |
| main:347 Argentine Alfajores | nuts | ar:9 | جوز | جوز هند |
| main:350 Muhammara | milk | de:4 | grana | ~granatapfel |
| main:353 Yalanji | milk | it:2 | grana | a grana media |
| main:358 Faloodeh | gluten | ro:1 | tăiței | tăiței subțiri de amidon de orez |
| main:358 Faloodeh | gluten | es:1 | fideos | fideos finos de almidón de arroz |
| main:358 Faloodeh | gluten | ar:1 | شعيرية | شعيرية رفيعة من نشا الأرز |
| main:359 Fattoush | milk | de:12 | grana | ~granatapfel |
| main:364 Char Kway Teow | eggs | es:8 | clara | soja clara |
| main:366 Otak-Otak | milk | ar:3 | حليب | حليب جوز هند |
| main:366 Otak-Otak | nuts | ar:3 | جوز | جوز هند |
| main:371 Om Ali | nuts | ar:8 | جوز | جوز هند |
| main:373 Basbousa | nuts | ar:2 | جوز | جوز هند |
| main:375 Shiro Wat | gluten | ro:6 | făină | făină de năut |
| main:375 Shiro Wat | gluten | es:6 | harina | harina de garbanzo |
| main:375 Shiro Wat | gluten | fr:6 | farine | farine de pois chiche |
| main:375 Shiro Wat | gluten | de:6 | mehl | ~kichererbsenmehl |
| main:375 Shiro Wat | gluten | pt:6 | farinha | farinha de grão-de-bico |
| main:375 Shiro Wat | gluten | ar:6 | دقيق | دقيق حمص |
| main:375 Shiro Wat | gluten | hi:6 | आटा | चने का आटा |
| main:375 Shiro Wat | gluten | it:6 | farina | farina di ceci |
| main:379 Soto Ayam | gluten | ar:9 | شعيرية | شعيرية أرز |
| main:379 Soto Ayam | gluten | hi:9 | नूडल्स | चावल के नूडल्स |
| main:382 Nasi Uduk | gluten | ja:4 | パン | パンダン |
| main:382 Nasi Uduk | milk | it:1 | grana | a grana lunga |
| main:383 Klepon | gluten | ro:1 | făină | făină de orez |
| main:383 Klepon | gluten | es:1 | harina | harina de arroz |
| main:383 Klepon | gluten | fr:1 | farine | farine de riz |
| main:383 Klepon | gluten | de:1 | mehl | ~reismehl |
| main:383 Klepon | gluten | pt:1 | farinha | farinha de arroz |
| main:383 Klepon | gluten | ru:1 | муки | муки из клейкого риса |
| main:383 Klepon | gluten | ar:1 | دقيق | دقيق أرز |
| main:383 Klepon | gluten | hi:1 | आटा | चावल का आटा |
| main:383 Klepon | gluten | it:1 | farina | farina di riso |
| main:383 Klepon | gluten | ja:2 | パン | パンダン |
| main:383 Klepon | nuts | ar:5 | جوز | جوز هند |
| main:385 Anticuchos | gluten | ja:2 | パン | パンカ |
| main:393 Schwarzwälder Kirschtorte | molluscs | pt:13 | chocolate | chocolate |
| main:406 Seekh Kebab | gluten | es:11 | harina | harina de garbanzo |
| main:406 Seekh Kebab | gluten | fr:11 | farine | farine de pois chiche |
| main:406 Seekh Kebab | gluten | de:11 | mehl | ~kichererbsenmehl |
| main:406 Seekh Kebab | gluten | pt:11 | farinha | farinha de grão-de-bico |
| main:406 Seekh Kebab | gluten | ar:11 | دقيق | دقيق الحمص |
| main:406 Seekh Kebab | gluten | it:11 | farina | farina di ceci |
| main:407 Sarson da Saag | gluten | ro:8 | făină | făină de porumb |
| main:407 Sarson da Saag | gluten | es:8 | harina | harina de maíz |
| main:407 Sarson da Saag | gluten | fr:8 | farine | farine de maïs |
| main:407 Sarson da Saag | gluten | de:8 | mehl | ~maismehl |
| main:407 Sarson da Saag | gluten | pt:8 | farinha | farinha de milho |
| main:407 Sarson da Saag | gluten | ar:8 | دقيق | دقيق ذرة |
| main:407 Sarson da Saag | gluten | hi:8 | आटा | मक्के का आटा |
| main:407 Sarson da Saag | gluten | it:8 | farina | farina di mais |
| main:410 Tafelspitz | fish | es:6 | dorada | dorada en sartén |
| main:410 Tafelspitz | fish | pt:6 | dourada | dourada numa frigideira |
| main:414 Pelmeni | sulphites | de:6 | wein | ~schwein |
| main:415 BBQ Pulled Pork Sandwich | sulphites | de:1 | wein | ~schwein |
| main:417 Toast Skagen | eggs | fr:9 | œufs | œufs de saumon |
| main:417 Toast Skagen | eggs | ar:9 | بيض | بيض سمك |
| main:417 Toast Skagen | eggs | ja:9 | 卵 | サーモンの卵 |
| main:417 Toast Skagen | eggs | it:9 | uova | uova di salmone |
| main:420 Gołąbki | milk | it:2 | grana | a grana corta |
| main:420 Gołąbki | sulphites | de:3 | wein | ~schwein |
| main:422 Kalakukko | sulphites | de:6 | wein | ~schwein |
| main:423 Bangers and Mash | gluten | ro:2 | făinoși | cartofi făinoși |
| main:425 Sticky Toffee Pudding | gluten | ar:3 | الخبز | صودا الخبز |
| main:428 Lamingtons | nuts | ar:9 | جوز | جوز هند |
| main:432 Falafel | gluten | ar:8 | الخبز | صودا الخبز |
| main:433 Malabi | milk | de:7 | grana | ~granatapfel |
| main:433 Malabi | nuts | ar:9 | جوز | جوز هند |
| main:435 Sinigang | gluten | es:5 | pasta | pasta concentrada |
| main:435 Sinigang | sulphites | de:1 | wein | ~schwein |
| main:436 Lumpia | sulphites | de:1 | wein | ~schwein |
| main:438 Liège Waffles | milk | ja:9 | ギー | ベルギー |
| main:440 Chicons au Gratin | milk | ja:1 | ギー | ベルギー |
| main:444 Num Banh Chok | gluten | ar:1 | نودلز | نودلز أرز |
| main:444 Num Banh Chok | gluten | ja:1 | 麺 | 米麺 |
| main:444 Num Banh Chok | gluten | hi:1 | नूडल्स | चावल नूडल्स |
| main:445 Bai Sach Chrouk | sulphites | de:1 | wein | ~schwein |
| main:446 Nom Krok | nuts | ar:7 | جوز | جوز هند |
| main:450 Jjajangmyeon | sulphites | de:3 | wein | ~schwein |
| main:453 Bossam | sulphites | de:1 | wein | ~schwein |
| main:460 Bucatini all'Amatriciana | sulphites | de:2 | wein | ~schwein |
| main:464 Cannoli Siciliani | molluscs | pt:9 | chocolate | chocolate |
| main:465 Romanian Sour Meatball Soup | sulphites | de:1 | wein | ~schwein |
| main:466 Romanian Stuffed Bell Peppers | sulphites | de:2 | wein | ~schwein |
| main:469 Romanian Pan-Fried Meatballs | sulphites | de:1 | wein | ~schwein |
| main:472 Nikujaga | sulphites | de:1 | wein | ~schwein |
| main:474 Yakisoba | sulphites | de:2 | wein | ~schwein |
| main:476 Baozi | sulphites | de:5 | wein | ~schwein |
| main:477 Hotpot | gluten | ro:7 | tăiței | tăiței de sticlă |
| main:477 Hotpot | gluten | pt:7 | macarrao | macarrão de vidro |
| main:477 Hotpot | gluten | ar:7 | شعيرية | شعيرية زجاجية |
| main:477 Hotpot | gluten | hi:7 | नूडल्स | ग्लास नूडल्स |
| main:477 Hotpot | gluten | tr:7 | eristesi | cam erişte* |
| main:477 Hotpot | gluten | it:7 | spaghetti | spaghetti di soia |
| main:477 Hotpot | soybeans | it:7 | soia | spaghetti di soia |
| main:485 Enchiladas | gluten | ro:1 | tortilla | tortilla de porumb |
| main:485 Enchiladas | gluten | hi:1 | टॉर्टिला | मक्के की टॉर्टिला |
| main:486 Cochinita Pibil | gluten | ar:2 | عجينة | عجينة الأتشيوتي |
| main:486 Cochinita Pibil | sulphites | de:1 | wein | ~schwein |
| main:488 Birria | gluten | ro:9 | tortilla | tortilla de porumb |
| main:488 Birria | gluten | hi:9 | टॉर्टिला | मक्के की टॉर्टिला |
| main:489 Churros | molluscs | pt:9 | chocolate | chocolate |
| main:490 Bún Riêu | eggs | fr:1 | œufs | œufs de crabe |
| main:490 Bún Riêu | eggs | ar:1 | بيض | بيض السلطعون |
| main:490 Bún Riêu | eggs | hi:1 | अंडे | केकड़े के अंडे |
| main:490 Bún Riêu | eggs | tr:1 | yumurtası | yengeç yumurtası |
| main:490 Bún Riêu | eggs | it:1 | uova | uova di granchio |
| main:490 Bún Riêu | gluten | ro:2 | tăiței | tăiței subțiri de orez |
| main:490 Bún Riêu | gluten | es:2 | fideos | fideos finos de arroz |
| main:490 Bún Riêu | gluten | ar:2 | شعيرية | شعيرية أرز |
| main:490 Bún Riêu | gluten | ja:2 | 麺 | 米麺 |
| main:490 Bún Riêu | molluscs | it:1 | polpa | polpa |
| main:490 Bún Riêu | soybeans | ja:1 | 味噌 | 蟹味噌 |
| main:490 Bún Riêu | sulphites | de:4 | wein | ~schwein |
| main:491 Chả Cá Lã Vọng | gluten | es:2 | pasta | hasta formar una pasta |
| main:491 Chả Cá Lã Vọng | gluten | it:2 | pasta | formare una pasta |
| main:491 Chả Cá Lã Vọng | gluten | ar:9 | شعيرية | شعيرية أرز |
| main:491 Chả Cá Lã Vọng | gluten | ja:9 | 麺 | 米麺 |
| main:492 Cao Lầu | sulphites | de:2 | wein | ~schwein |
| main:493 Bánh Khọt | gluten | ro:1 | făină | făină de orez |
| main:493 Bánh Khọt | gluten | es:1 | harina | harina de arroz |
| main:493 Bánh Khọt | gluten | fr:1 | farine | farine de riz |
| main:493 Bánh Khọt | gluten | de:1 | mehl | ~reismehl |
| main:493 Bánh Khọt | gluten | pt:1 | farinha | farinha de arroz |
| main:493 Bánh Khọt | gluten | ar:1 | دقيق | دقيق الأرز |
| main:493 Bánh Khọt | gluten | hi:1 | आटा | चावल का आटा |
| main:493 Bánh Khọt | gluten | it:1 | farina | farina di riso |
| main:495 Chole Bhature | gluten | fr:5 | pate | pâte gingembre-ail |
| main:498 Vindaloo | sulphites | de:1 | wein | ~schwein |
| main:500 Pad Kra Pao | eggs | es:7 | clara | soja clara |
| main:500 Pad Kra Pao | gluten | pt:9 | pao | kra pao |
| main:500 Pad Kra Pao | sulphites | de:1 | wein | ~schwein |
| main:501 Larb | gluten | ro:9 | lipicios | lipicios |
| main:501 Larb | sulphites | de:1 | wein | ~schwein |
| main:502 Panang Curry | milk | ro:3 | smântână | smântână de cocos |
| main:502 Panang Curry | milk | pt:3 | natas | natas de coco |
| main:502 Panang Curry | milk | ru:3 | сливок | кокосов* сливок |
| main:502 Panang Curry | milk | hi:3 | क्रीम | नारियल क्रीम |
| main:502 Panang Curry | milk | ko:3 | 크림 | 코코넛 크림 |
| main:503 Khao Pad | eggs | es:8 | clara | soja clara |
| main:504 Moo Ping | gluten | ro:9 | lipicios | lipicios |
| main:504 Moo Ping | sulphites | de:1 | wein | ~schwein |
| main:505 Bakso | gluten | ar:7 | شعيرية | شعيرية أرز |
| main:505 Bakso | gluten | hi:7 | नूडल्स | चावल के नूडल्स |
| main:506 Gudeg | nuts | es:6 | nueces | nueces kemiri |
| main:506 Gudeg | nuts | fr:6 | noix | noix kemiri |
| main:506 Gudeg | nuts | de:6 | nusse | ~kemiri-nüsse |
| main:506 Gudeg | nuts | pt:6 | nozes | nozes kemiri |
| main:506 Gudeg | nuts | ru:6 | ореха | орех* кемири |
| main:506 Gudeg | nuts | ja:6 | ナッツ | キャンドルナッツ |
| main:506 Gudeg | nuts | it:6 | noci | noci kemiri |
| main:507 Soto Betawi | nuts | es:5 | nueces | nueces kemiri |
| main:507 Soto Betawi | nuts | fr:5 | noix | noix kemiri |
| main:507 Soto Betawi | nuts | de:5 | nusse | ~kemiri-nüsse |
| main:507 Soto Betawi | nuts | pt:5 | nozes | nozes kemiri |
| main:507 Soto Betawi | nuts | ru:5 | ореха | орех* кемири |
| main:507 Soto Betawi | nuts | ja:5 | ナッツ | ケミリナッツ |
| main:507 Soto Betawi | nuts | it:5 | noci | noci kemiri |
| main:509 Es Cendol | gluten | ro:1 | făină | făină de orez |
| main:509 Es Cendol | gluten | es:1 | harina | harina de arroz |
| main:509 Es Cendol | gluten | fr:1 | farine | farine de riz |
| main:509 Es Cendol | gluten | de:1 | mehl | ~reismehl |
| main:509 Es Cendol | gluten | pt:1 | farinha | farinha de arroz |
| main:509 Es Cendol | gluten | ar:1 | دقيق | دقيق أرز |
| main:509 Es Cendol | gluten | hi:1 | आटा | चावल का आटा |
| main:509 Es Cendol | gluten | it:1 | farina | farina di riso |
| main:509 Es Cendol | gluten | ja:4 | パン | パンダン |
| main:510 Badrijani Nigvzit | milk | de:9 | grana | ~granatapfel |
| main:514 Kubdari | sulphites | de:7 | wein | ~schwein |
| main:516 Pachamanca | sulphites | de:1 | wein | ~schwein |
| main:517 Chupe de Camarones | gluten | ja:5 | パン | パンカ |
| main:518 Seco de Res | soybeans | ko:9 | 콩 | 카나리오콩 |
| main:521 Baba Ghanoush | milk | de:8 | grana | ~granatapfel |
| main:522 Sfiha | milk | de:6 | grana | ~granatapfel |
| main:525 Hortobágyi Palacsinta | sulphites | de:2 | wein | ~schwein |
| main:527 Bableves | sulphites | de:2 | wein | ~schwein |
| main:529 Zserbó | molluscs | pt:9 | chocolate | chocolate |
| main:535 Lechón Asado | gluten | es:2 | pasta | hasta formar una pasta |
| main:535 Lechón Asado | gluten | fr:2 | pate | écrasées en pâte |
| main:535 Lechón Asado | gluten | ar:2 | عجينة | مهروسة إلى عجينة |
| main:535 Lechón Asado | gluten | it:2 | pasta | formare una pasta |
| main:535 Lechón Asado | sulphites | de:1 | wein | ~schwein |
| main:536 Arroz con Pollo | gluten | es:6 | pasta | en polvo o pasta |
| main:536 Arroz con Pollo | gluten | fr:6 | pate | en poudre ou en pâte |
| main:536 Arroz con Pollo | gluten | it:6 | pasta | o in pasta |
| main:536 Arroz con Pollo | milk | it:7 | grana | a grana lunga |
| main:537 Yuca con Mojo | fish | ja:1 | サバ | キャッサバ |
| main:540 Pulpo a la Gallega | fish | zh:1 | 鱼 | 章鱼 |
| main:540 Pulpo a la Gallega | fish | zh:9 | 鱼 | 章鱼 |
| main:541 Tarta de Santiago | molluscs | fr:7 | moule | le moule |
| main:542 Cochinillo Asado | sulphites | de:4 | wein | ~schwein |
| main:545 Königsberger Klopse | sulphites | de:1 | wein | ~schwein |
| main:546 Maultaschen | sulphites | de:2 | wein | ~schwein |
| main:551 Vatapá | milk | hi:1 | दूध | नारियल के दूध |
| main:552 Bobó de Camarão | fish | ja:1 | サバ | キャッサバ |
| main:553 Farofa | fish | ja:1 | サバ | キャッサバ |
| main:554 Quindim | nuts | ar:3 | جوز | جوز هند |
| main:565 Lokum | milk | ro:3 | cremă | cremă de tartru |
| main:565 Lokum | milk | fr:3 | creme | crème de tartre |
| main:565 Lokum | milk | ar:3 | كريمة | كريمة الطرطر |
| main:565 Lokum | milk | ja:3 | クリーム | クリームオブタルタル |
| main:565 Lokum | milk | hi:3 | क्रीम | क्रीम ऑफ टार्टर |
| main:565 Lokum | milk | ko:3 | 크림 | 크림 오브 타르타르 |
| main:565 Lokum | sulphites | de:3 | wein | ~weinstein |
| main:565 Lokum | sulphites | ru:3 | винного | винного камня |
| main:575 Arroz de Marisco | milk | it:1 | grana | a grana rotonda |
| main:576 Polvo à Lagareiro | fish | zh:1 | 鱼 | 章鱼 |
| main:578 Cozido à Portuguesa | sulphites | de:2 | wein | ~schwein |
| main:584 Gehaktbal | sulphites | de:2 | wein | ~schwein |
| main:585 Chapli Kebab | milk | de:5 | grana | ~granatapfel |
| main:594 Bambalouni | gluten | fr:8 | semoule | sucre semoule |
| main:595 Bak Kut Teh | eggs | es:5 | clara | soja clara |
| main:595 Bak Kut Teh | sulphites | de:1 | wein | ~schwein |
| main:598 Ayam Percik | milk | ar:6 | حليب | حليب جوز هند |
| main:598 Ayam Percik | nuts | ar:6 | جوز | جوز هند |
| main:599 Cendol | gluten | es:1 | harina | harina de arroz |
| main:599 Cendol | gluten | fr:1 | farine | farine de riz |
| main:599 Cendol | gluten | de:1 | mehl | ~reismehl |
| main:599 Cendol | gluten | pt:1 | farinha | farinha de arroz |
| main:599 Cendol | gluten | ar:1 | دقيق | دقيق أرز |
| main:599 Cendol | gluten | hi:1 | आटा | चावल का आटा |
| main:599 Cendol | gluten | it:1 | farina | farina di riso |
| main:599 Cendol | gluten | ja:4 | パン | パンダン |
| main:599 Cendol | milk | ar:7 | حليب | حليب جوز هند |
| main:599 Cendol | nuts | ar:7 | جوز | جوز هند |
| main:601 Fritada | sulphites | de:1 | wein | ~schwein |
| main:602 Hornado | sulphites | de:1 | wein | ~schwein |
| main:603 Cuy Asado | sulphites | de:1 | wein | ~schwein |
| main:609 Banga Soup | molluscs | it:1 | polpa | polpa |
| main:624 Cornbread | gluten | ro:1 | făină | făină de porumb |
| main:624 Cornbread | gluten | es:1 | harina | harina de maíz |
| main:624 Cornbread | gluten | fr:1 | farine | farine de maïs |
| main:624 Cornbread | gluten | de:1 | mehl | ~maismehl |
| main:624 Cornbread | gluten | pt:1 | farinha | farinha de milho |
| main:624 Cornbread | gluten | ar:1 | دقيق | دقيق ذرة |
| main:624 Cornbread | gluten | hi:1 | आटा | मकई का आटा |
| main:624 Cornbread | gluten | it:1 | farina | farina di mais |
| main:626 Blini | gluten | ro:1 | făină | făină de hrișcă |
| main:626 Blini | gluten | es:1 | harina | harina de trigo sarraceno |
| main:626 Blini | gluten | fr:1 | farine | farine de sarrasin |
| main:626 Blini | gluten | de:1 | weizen | ~buchweizenmehl |
| main:626 Blini | gluten | pt:1 | farinha | farinha de trigo-sarraceno |
| main:626 Blini | gluten | ar:1 | دقيق | دقيق حنطة سوداء |
| main:626 Blini | gluten | ja:1 | そば | そば粉 |
| main:626 Blini | gluten | hi:1 | आटा | कुट्टू का आटा |
| main:626 Blini | gluten | tr:1 | unu | karabuğday unu |
| main:626 Blini | gluten | it:1 | farina | farina di grano saraceno |
| main:631 Toad in the Hole | sulphites | de:1 | wein | ~schwein |
| main:632 Scotch Egg | sulphites | de:2 | wein | ~schwein |
| main:636 Kroppkakor | gluten | ro:1 | făinoși | cartofi făinoși |
| main:638 Semla | gluten | ar:7 | عجينة | عجينة لوز |
| main:640 Anzac Biscuits | nuts | ar:3 | جوز | جوز هند |
| main:643 Fairy Bread | gluten | ar:7 | خبز | ورق خبز |
| main:656 Krembo | molluscs | pt:6 | chocolate | chocolate |
| main:663 Lihapullat | sulphites | de:2 | wein | ~schwein |
| main:665 Pancit | gluten | ar:1 | شعيرية | شعيرية أرز |
| main:665 Pancit | gluten | ja:1 | 麺 | 米麺 |
| main:665 Pancit | gluten | hi:1 | नूडल्स | चावल के नूडल्स |
| main:666 Sisig | sulphites | de:1 | wein | ~schwein |
| main:666 Sisig | sulphites | de:2 | wein | ~schwein |
| main:667 Bicol Express | sulphites | de:1 | wein | ~schwein |
| main:669 Leche Flan | molluscs | fr:9 | moule | le moule |
| main:676 Čobanac | sulphites | de:2 | wein | ~schwein |
| main:678 Punjene Paprike | sulphites | de:2 | wein | ~schwein |
| main:680 Kuy Teav | gluten | ar:1 | شعيرية | شعيرية أرز |
| main:680 Kuy Teav | gluten | ja:1 | 麺 | 米麺 |
| main:680 Kuy Teav | gluten | hi:1 | नूडल्स | चावल के नूडल्स |
| main:680 Kuy Teav | sulphites | de:2 | wein | ~schwein |
| main:680 Kuy Teav | sulphites | de:3 | wein | ~schwein |
| main:680 Kuy Teav | sulphites | de:5 | wein | ~schwein |
| main:690 Sachertorte | molluscs | pt:1 | chocolate | chocolate |
| main:690 Sachertorte | molluscs | pt:7 | chocolate | chocolate |
| main:692 Tiroler Gröstl | sulphites | de:2 | wein | ~schwein |
| main:697 Chingri Malai Curry | milk | ar:6 | حليب | حليب جوز هند |
| main:697 Chingri Malai Curry | nuts | ar:6 | جوز | جوز هند |
| main:698 Beguni | gluten | ro:2 | făină | făină de năut |
| main:698 Beguni | gluten | es:2 | harina | harina de garbanzo |
| main:698 Beguni | gluten | fr:2 | farine | farine de pois chiches |
| main:698 Beguni | gluten | de:2 | mehl | ~kichererbsenmehl |
| main:698 Beguni | gluten | pt:2 | farinha | farinha de grão-de-bico |
| main:698 Beguni | gluten | ar:2 | دقيق | دقيق حمص |
| main:698 Beguni | gluten | it:2 | farina | farina di ceci |
| main:701 Ugali | gluten | ro:1 | făină | făină albă de porumb |
| main:701 Ugali | gluten | es:1 | harina | harina blanca de maíz |
| main:701 Ugali | gluten | fr:1 | farine | farine de maïs |
| main:701 Ugali | gluten | de:1 | mehl | ~maismehl |
| main:701 Ugali | gluten | pt:1 | farinha | farinha branca de milho |
| main:701 Ugali | gluten | ar:1 | دقيق | دقيق ذرة |
| main:701 Ugali | gluten | hi:1 | आटा | मक्के का आटा |
| main:701 Ugali | gluten | it:1 | farina | farina di mais |
| main:704 Samaki wa Kupaka | milk | ar:2 | حليب | حليب جوز هند |
| main:704 Samaki wa Kupaka | nuts | ar:2 | جوز | جوز هند |
| main:708 Kavarma | sulphites | de:1 | wein | ~schwein |
| main:709 Garash Torte | molluscs | pt:4 | chocolate | chocolate |
| main:709 Garash Torte | molluscs | pt:9 | chocolate | chocolate |
| main:710 Mohinga | gluten | ar:2 | شعيرية | شعيرية أرز |
| main:710 Mohinga | gluten | ja:2 | 麺 | 米麺 |
| main:710 Mohinga | gluten | ro:3 | făină | făină de năut |
| main:710 Mohinga | gluten | es:3 | harina | harina de garbanzo |
| main:710 Mohinga | gluten | fr:3 | farine | farine de pois chiche |
| main:710 Mohinga | gluten | de:3 | mehl | ~kichererbsenmehl |
| main:710 Mohinga | gluten | pt:3 | farinha | farinha de grão-de-bico |
| main:710 Mohinga | gluten | ar:3 | دقيق | دقيق حمص |
| main:710 Mohinga | gluten | hi:3 | आटा | चने का आटा |
| main:710 Mohinga | gluten | it:3 | farina | farina di ceci |
| main:712 Shan Noodles | gluten | ro:1 | tăiței | tăiței plați de orez |
| main:712 Shan Noodles | gluten | ar:1 | شعيرية | شعيرية أرز |
| main:712 Shan Noodles | gluten | ja:1 | 麺 | 米麺 |
| main:712 Shan Noodles | gluten | hi:1 | नूडल्स | चावल के नूडल्स |
| main:712 Shan Noodles | sulphites | de:2 | wein | ~schwein |
| main:713 Mont Lin Ma Yar | gluten | ro:1 | făină | făină de orez |
| main:713 Mont Lin Ma Yar | gluten | es:1 | harina | harina de arroz |
| main:713 Mont Lin Ma Yar | gluten | fr:1 | farine | farine de riz |
| main:713 Mont Lin Ma Yar | gluten | de:1 | mehl | ~reismehl |
| main:713 Mont Lin Ma Yar | gluten | pt:1 | farinha | farinha de arroz |
| main:713 Mont Lin Ma Yar | gluten | ru:1 | муки | муки из клейкого риса |
| main:713 Mont Lin Ma Yar | gluten | ar:1 | دقيق | دقيق أرز |
| main:713 Mont Lin Ma Yar | gluten | hi:1 | आटा | चावल का आटा |
| main:713 Mont Lin Ma Yar | gluten | it:1 | farina | farina di riso |
| main:713 Mont Lin Ma Yar | nuts | ar:6 | جوز | جوز هند |

</details>

## 3. Ambiguous cases left as conflicts (not masked)

Exhaustive scan after the review-2 repair: every conflict still left inside a documented group (21 entries) is listed here with the reason it stays.

| recipe:line | allergen | locale | locale wording | reason it stays |
|---|---|---|---|---|
| main:68:11 | peanuts | zh | 椰浆200毫升（用于花生酱汁） | locale adds information ("for the peanut sauce"); English line is shorter |
| main:139:5 | gluten | ro | 2 linguri amidon de porumb — doar dacă aluatul rămâne prea umed | translation error: ro "aluatul" (the dough) for "the raw potato"; fix the translation |
| main:187:13 | gluten | ar | للتقديم: أرز أبيض مطبوخ، خبز ذرة دافئ، أوراق كزبرة طازجة | ar "خبز ذرة" (corn bread) without "tortilla": could be wheat-containing cornbread |
| main:75:13 | gluten | es | 60 g de fideos finos, partidos en trozos de 2 cm | real: vermicelli is usually wheat; English rules have no "vermicelli" term (EN gap, follow-up) |
| main:75:13 | gluten | ar | 60 غ شعيرية رفيعة، مكسورة إلى قطع بطول 2 سم | real: vermicelli is usually wheat; English rules have no "vermicelli" term (EN gap, follow-up) |
| main:150:18 | gluten | es | 2 cucharadas de aceite vegetal para cocinar la pasta | owner rule 3: generic "pasta / pâte / عجينة" phrasing can also mean real pasta or dough, so it is not masked |
| main:150:18 | gluten | fr | 2 c. à soupe d'huile végétale pour cuire la pâte | owner rule 3: generic "pasta / pâte / عجينة" phrasing can also mean real pasta or dough, so it is not masked |
| main:150:18 | gluten | ar | 2 ملعقة كبيرة زيت نباتي لقلي العجينة | owner rule 3: generic "pasta / pâte / عجينة" phrasing can also mean real pasta or dough, so it is not masked |
| main:150:18 | gluten | it | 2 cucchiai di olio vegetale per cuocere la pasta | owner rule 3: generic "pasta / pâte / عجينة" phrasing can also mean real pasta or dough, so it is not masked |
| main:164:9 | gluten | es | Para untar con ajo: 4 dientes de ajo machacados con 1 cdta de sal + 1 cda de agua en pasta | owner rule 3: generic "pasta / pâte / عجينة" phrasing can also mean real pasta or dough, so it is not masked |
| main:164:9 | gluten | fr | Pour le badigeon à l'ail : 4 gousses d'ail écrasées avec 1 c. à café de sel + 1 c. à soupe d'eau en pâte | owner rule 3: generic "pasta / pâte / عجينة" phrasing can also mean real pasta or dough, so it is not masked |
| main:164:9 | gluten | it | Per la salsa all'aglio: 4 spicchi d'aglio schiacciati con 1 cucchiaino di sale + 1 cucchiaio d'acqua in una pasta | owner rule 3: generic "pasta / pâte / عجينة" phrasing can also mean real pasta or dough, so it is not masked |
| main:169:4 | soybeans | zh | 3汤匙郫县豆瓣酱（四川蚕豆辣椒酱）——这道菜的灵魂，不要省略或替代 | ambiguous: doubanjiang is broad-bean paste; some brands contain soybeans / wheat |
| main:169:4 | soybeans | ko | 피셴 두반장 (쓰촨 누에콩 고추 페이스트) 3큰술 — 이 요리의 영혼, 생략하거나 대체하지 말 것 | ambiguous: doubanjiang is broad-bean paste; some brands contain soybeans / wheat |
| main:207:4 | gluten | es | 4 chiles rojos Kashmiri secos, remojados 20 minutos en agua tibia y molidos a pasta (o 2 cdas de chile Kashmiri en polvo) | owner rule 3: generic "pasta / pâte / عجينة" phrasing can also mean real pasta or dough, so it is not masked |
| main:207:4 | gluten | it | 4 peperoncini rossi Kashmiri secchi, ammollati 20 minuti in acqua tiepida e macinati a pasta (oppure 2 cucchiai di peperoncino Kashmiri in polvere) | owner rule 3: generic "pasta / pâte / عجينة" phrasing can also mean real pasta or dough, so it is not masked |
| main:402:2 | gluten | es | 1 cebolla pequeña, finamente picada, más 1/2 cebolla para la pasta | owner rule 3: generic "pasta / pâte / عجينة" phrasing can also mean real pasta or dough, so it is not masked |
| main:402:2 | gluten | fr | 1 petit oignon, finement haché, plus 1/2 oignon pour la pâte | owner rule 3: generic "pasta / pâte / عجينة" phrasing can also mean real pasta or dough, so it is not masked |
| main:402:2 | gluten | it | 1 cipolla piccola, tritata finemente, più 1/2 cipolla per la pasta | owner rule 3: generic "pasta / pâte / عجينة" phrasing can also mean real pasta or dough, so it is not masked |
| main:450:2 | soybeans | ja | 炒め黒豆味噌（チュンジャン）150g | real: chunjang is fermented soybean paste; English line lacks a soy word (EN gap, follow-up) |
| main:491:2 | gluten | fr | 3 cuillères à soupe de curcuma en poudre mélangé à un peu d'eau pour former une pâte | owner rule 3: generic "pasta / pâte / عجينة" phrasing can also mean real pasta or dough, so it is not masked |

- hi "राई" — mustard seed in Hindi, used by the translation for rye (rye bread, rye flour): a real ambiguity in the translation; the conflict stays until the Hindi lines are fixed.
- ko "콩나물" — soybean sprouts; English "bean sprouts" can be mung bean or soybean: stays a soybeans conflict.
- ko "콩포트" (compote) and other "콩" compounds not yet listed; ro "alune" (hazelnuts / peanuts, colloquial); zh "饼" in 肉饼 (meat patty) / 煎饼 (pancake); ja "パン" in pan names (ポッフェルチェスパン); ar "الخبز" when it means baking in other phrasings. Each only blocks a verification; a lexicon change would need a case-by-case decision.
- Generic phrasings deliberately not masked because they can also mean real pasta, pastry or dough (owner rule 3): es "cocinar la pasta", "para la pasta", "fideos finos"; fr "en pâte" (pâte feuilletée!), "former une pâte"; it "in pasta" (pasta sfoglia!), "in una pasta" (generic); ar "إلى عجينة" (into a dough); "o pasta" / "en polvo o pasta". The test "owner rule 3" pins that puff pastry, pasta sfoglia, pasta brisée and dough phrasings are still detected. A first repair attempt used the broad mask fr "en pâte" and hid "en pâte feuilletée" (recipe 671); it was narrowed before the gate.
- Real translation errors keep their conflicts on purpose (e.g. ja "薄力粉ブラウンシュガー" for light brown sugar).

## 4. Limits of the check

- Measured on the current 736 recipes; new recipes are covered by the invariant test (no term or SF-009 mask removed; new masks only from SF011_MASKS) and the recall test (no pair more than 2 points below the baseline).
- A mask removes the phrase in every recipe of that locale; the test pins, for each group, that a real allergen word on the same line is still detected, but phrasings outside the list are not covered.
- Recall is measured only on lines the English rules mark CONFIRMED; it cannot measure locale-only allergens that English misses (those are exactly the conflicts kept).
- Two locale lines lose a hit that English still has (so no conflict changes and nothing is relaxed): main:209 ro "smântână de cocos … crema rămasă" (EN "coconut cream … skimmed cream" stays milk CONFIRMED) and main:553 ar "دقيق الكسافا" (EN "cassava (manioc) flour" stays gluten POSSIBLE). This is the only recall change: milk|ro 94.8 → 94.7.
- No recipe has a verified allergen record yet, so the planner is unchanged (allergen chips hidden).
