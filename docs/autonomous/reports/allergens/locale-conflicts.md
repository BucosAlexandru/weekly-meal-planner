# SF-009 — locale allergen conflicts

A locale names an allergen on an ingredient line where the English line has no signal for it (`scripts/allergens/locale-lexicon.mjs`). Until the translation (or the English line) is fixed, an ABSENT decision for that allergen is refused. Many rows are gaps in the English rules (e.g. flatbread, baguette, dough) or translation errors; some are lexicon false hits, which only block a verification.

Rows: 177.

| recipe | name | allergen | locale:line term |
|---|---|---|---|
| main:2 | Tripe Soup | celery | tr:11 kereviz |
| main:16 | Pad Thai | soybeans | ar:11 الصويا |
| main:16 | Pad Thai | nuts | ro:13 alune |
| main:21 | Pho | soybeans | ko:12 콩 |
| main:23 | Bibimbap | soybeans | ar:6 الصويا / ko:6 콩 |
| main:42 | Fondue | sulphites | it:10 aceto |
| main:45 | Salmon Soup | eggs | pt:3 clara |
| main:52 | Stamppot | sesame | ar:1 الطحينية |
| main:56 | Svíčková | gluten | zh:22 面包 |
| main:56 | Svíčková | soybeans | ko:22 콩 |
| main:59 | Crni Rizot | fish | de:1 fisch |
| main:63 | Khachapuri | gluten | it:2 birra |
| main:68 | Satay | gluten | ja:4 薄力粉 |
| main:68 | Satay | peanuts | zh:11 花生 |
| main:68 | Satay | milk | hi:10 मक्खन |
| main:69 | Laksa | soybeans | ar:9 الصويا / ko:9 콩 |
| main:70 | Pupusa | gluten | zh:6 饼 |
| main:75 | Harira | gluten | es:13 fideos / ar:13 شعيرية |
| main:81 | Zeama | celery | es:7 apio |
| main:84 | Smørrebrød | mustard | hi:1 राई |
| main:87 | Bún bò Huế | soybeans | ar:13 الصويا / ko:13 콩 |
| main:92 | Gado-Gado | peanuts | ar:7 الفول السوداني |
| main:92 | Gado-Gado | soybeans | ko:5 콩 / ru:7 соевых / ko:7 콩 |
| main:92 | Gado-Gado | milk | hi:10 मक्खन |
| main:93 | Cinnamon Bun | gluten | it:3 birra |
| main:104 | La Bandera | soybeans | ko:2 콩 |
| main:106 | Kare-Kare | soybeans | ko:8 콩 |
| main:106 | Kare-Kare | milk | hi:2 मक्खन |
| main:121 | Karelian Pie | mustard | hi:2 राई |
| main:123 | Pasta e fagioli | soybeans | ko:2 콩 |
| main:126 | Banh Xeo | fish | fr:16 nuoc / fr:17 nuoc |
| main:131 | Nasi lemak | molluscs | ja:7 イカ / ja:17 イカ |
| main:132 | Rösti | crustaceans | zh:9 虾 |
| main:132 | Rösti | sulphites | ru:3 виноградных |
| main:133 | Beans with Sausages | soybeans | ja:1 大豆 / ko:1 콩 |
| main:137 | Ichlekli | sulphites | ru:4 виноградных |
| main:139 | Cepelinai | gluten | hi:2 आटा / ro:5 aluatul / ko:10 보리 |
| main:143 | Cassoulet | soybeans | ko:1 콩 / ko:2 콩 / ko:18 콩 |
| main:144 | Pasticada | nuts | pt:1 peca |
| main:145 | Sheftalia | gluten | ko:13 반죽 |
| main:147 | Fufu | nuts | ar:7 جوز / ja:7 ナッツ / ru:9 орехи |
| main:150 | Pepian | gluten | ko:3 피타 / es:18 pasta / fr:18 pate / ar:18 العجينة / it:18 pasta |
| main:151 | Okroshka | mustard | hi:15 राई |
| main:153 | Potica | gluten | ar:17 الخبز |
| main:154 | Egusi soup | fish | de:4 fisch / ar:4 سمك / ko:4 피쉬 / ko:13 피쉬 |
| main:154 | Egusi soup | soybeans | ko:17 콩 |
| main:158 | Pljeskavica | gluten | zh:3 饼 / zh:9 饼 |
| main:161 | Fasolada | soybeans | ko:1 콩 |
| main:162 | Tlayudas | soybeans | ko:3 콩 / ko:5 콩 |
| main:163 | Bandeja Paisa | soybeans | ko:1 콩 |
| main:164 | Lángos | gluten | es:9 pasta / fr:9 pate / it:9 pasta / fr:11 pate |
| main:164 | Lángos | crustaceans | zh:12 虾 |
| main:165 | Rajma | soybeans | ko:2 콩 |
| main:168 | Shepherd's Pie | fish | es:15 dorada / pt:15 dourada |
| main:169 | Mapo Tofu | soybeans | zh:4 豆瓣 / ko:4 콩 / zh:5 豆豉 |
| main:169 | Mapo Tofu | mustard | hi:3 सरसों |
| main:171 | Solyanka | mustard | hi:17 राई |
| main:176 | Pav Bhaji | gluten | hi:1 मैदा |
| main:176 | Pav Bhaji | fish | de:11 fisch |
| main:177 | Karelian stew | mustard | hi:13 राई |
| main:179 | Chakchouka | gluten | tr:8 un |
| main:186 | Yakitori | eggs | es:2 claras / pt:2 clara |
| main:187 | Mole Poblano | gluten | ar:13 خبز |
| main:189 | Tres Leches Cake | gluten | pt:4 pao |
| main:189 | Tres Leches Cake | eggs | zh:4 蛋 |
| main:190 | Bouillabaisse | fish | zh:8 鱼 / tr:8 balık |
| main:190 | Bouillabaisse | mustard | de:1 senf |
| main:191 | Croque Monsieur | soybeans | ko:3 콩 |
| main:197 | Dolmades | sulphites | de:1 wein / ru:1 виноградных / it:1 aceto |
| main:201 | Osso Buco alla Milanese | molluscs | ja:1 タコ |
| main:202 | Tiramisu | gluten | zh:6 饼 |
| main:202 | Tiramisu | sulphites | ko:5 와인 |
| main:207 | Rogan Josh | gluten | es:4 pasta / it:4 pasta |
| main:218 | Salade Niçoise | soybeans | ko:3 콩 |
| main:226 | Vietnamese Spring Rolls | fish | fr:9 nuoc / zh:9 鱼露 |
| main:239 | Yangzhou Fried Rice | mustard | hi:9 सरसों |
| main:240 | Lo Mein | mustard | hi:9 सरसों |
| main:241 | Wonton Soup | gluten | ro:10 lipi |
| main:243 | Char Siu | fish | ar:1 بسمك |
| main:244 | Hot and Sour Soup | eggs | es:10 claramente / pt:10 claramente |
| main:246 | Storceag | celery | ar:10 الكرفس |
| main:252 | Dakgangjeong | nuts | ro:6 alune |
| main:253 | Galbi | soybeans | ko:12 쌈장 |
| main:260 | Gamjatang | sesame | ja:13 ごま |
| main:261 | Jeyuk Bokkeum | sesame | ja:14 ごま |
| main:263 | Fettuccine Alfredo | milk | ru:1 феттучини |
| main:265 | Tomato Bruschetta | gluten | zh:3 面包 |
| main:266 | Minestrone | soybeans | ko:11 콩 |
| main:269 | Croissant | eggs | de:1 eiweiß / zh:1 蛋 |
| main:286 | Takoyaki | molluscs | zh:9 章鱼 |
| main:306 | Picanha | nuts | pt:1 peca |
| main:311 | Cuban Sandwich | sulphites | es:7 vinagre |
| main:321 | Fabada Asturiana | soybeans | ko:1 콩 |
| main:321 | Fabada Asturiana | nuts | pt:4 peca |
| main:333 | Künefe | peanuts | tr:7 fıstık |
| main:337 | Tripas à Moda do Porto | soybeans | ko:4 콩 |
| main:363 | Ma'amoul | nuts | tr:9 cevizi |
| main:367 | Nasi Kandar | soybeans | ko:7 콩 |
| main:370 | Ta'ameya | molluscs | ko:11 굴 |
| main:371 | Om Ali | peanuts | ro:6 alune |
| main:383 | Klepon | molluscs | ko:4 굴 |
| main:390 | Rouladen | sulphites | es:5 vinagre |
| main:395 | Erwtensoep | soybeans | zh:1 豆瓣 |
| main:395 | Erwtensoep | mustard | hi:9 राई |
| main:400 | Puff Puff | molluscs | ko:8 굴 |
| main:402 | Akara | gluten | es:2 pasta / fr:2 pate / it:2 pasta |
| main:408 | Halwa Puri | gluten | zh:12 饼 |
| main:410 | Tafelspitz | nuts | pt:1 peca |
| main:414 | Pelmeni | gluten | it:11 grano |
| main:415 | BBQ Pulled Pork Sandwich | sulphites | de:10 essig |
| main:419 | Żurek | mustard | hi:1 राई |
| main:422 | Kalakukko | mustard | hi:1 राई |
| main:424 | Beef Wellington | nuts | pt:1 peca |
| main:425 | Sticky Toffee Pudding | fish | ja:9 マス |
| main:433 | Malabi | peanuts | tr:8 fıstık |
| main:435 | Sinigang | soybeans | ko:7 콩 |
| main:436 | Lumpia | soybeans | ko:5 콩 |
| main:437 | Halo-Halo | milk | es:9 leche |
| main:437 | Halo-Halo | molluscs | ko:4 굴 |
| main:450 | Jjajangmyeon | soybeans | ja:2 味噌 |
| main:454 | Patbingsu | gluten | ru:9 муки |
| main:454 | Patbingsu | sesame | ja:5 ごま |
| main:463 | Bistecca alla Fiorentina | soybeans | ko:8 콩 |
| main:464 | Cannoli Siciliani | gluten | ro:5 lipit |
| main:464 | Cannoli Siciliani | molluscs | fr:1 coques / fr:2 coques / fr:3 coques / fr:4 coques / fr:5 coques / fr:6 coques |
| main:465 | Romanian Sour Meatball Soup | celery | tr:9 kereviz |
| main:467 | Romanian Eggplant Salad | milk | tr:5 kremamsı |
| main:480 | Saganaki | gluten | de:8 mehl / ar:8 بالدقيق / hi:8 आटे / ko:8 밀가루 |
| main:481 | Loukoumades | gluten | it:2 birra |
| main:477 | Hotpot | soybeans | zh:2 豆瓣 |
| main:511 | Churchkhela | sulphites | ru:1 виноградного |
| main:509 | Es Cendol | molluscs | ko:5 굴 |
| main:490 | Bún Riêu | soybeans | ar:9 الصويا / ko:9 콩 |
| main:491 | Chả Cá Lã Vọng | gluten | fr:2 pate |
| main:492 | Cao Lầu | soybeans | ar:6 الصويا / ko:6 콩 |
| main:497 | Idli Sambar | soybeans | zh:3 黄豆 |
| main:515 | Tacu Tacu | soybeans | ko:2 콩 |
| main:516 | Pachamanca | soybeans | ko:9 콩 |
| main:523 | Syrian Ma'amoul | gluten | it:4 birra |
| main:531 | Tanjia | milk | ar:8 سمن / zh:8 黄油 |
| main:541 | Tarta de Santiago | molluscs | fr:9 saint-jacques |
| main:554 | Quindim | molluscs | fr:8 moules / fr:9 moules |
| main:557 | Knafeh | peanuts | tr:9 fıstık |
| main:558 | Labneh | milk | de:3 kase / ja:3 チーズ / ko:3 치즈 |
| main:562 | Vitel Toné | nuts | fr:1 noix / de:1 nuss |
| main:564 | Bife de Chorizo | fish | ar:1 بسمك |
| main:565 | Lokum | peanuts | tr:7 fıstık |
| main:568 | Su Böreği | gluten | zh:8 面皮 |
| main:572 | Abgoosht | soybeans | ko:3 콩 |
| main:573 | Khoresh Gheimeh | soybeans | zh:2 豆瓣 |
| main:582 | Zeeuwse Mosselen | eggs | pt:5 clara |
| main:592 | Assida Zgougou | peanuts | ro:7 alune |
| main:596 | Rojak | nuts | ro:9 alune |
| main:599 | Cendol | molluscs | ko:5 굴 |
| main:600 | Guatita | nuts | ro:2 alune |
| main:602 | Hornado | gluten | zh:8 饼 / zh:9 饼 |
| main:602 | Hornado | milk | zh:8 奶酪 |
| main:609 | Banga Soup | fish | zh:7 鱼 |
| main:616 | Fir Fir | gluten | zh:1 饼 |
| main:633 | Eton Mess | eggs | zh:5 蛋 |
| main:634 | Bakewell Tart | molluscs | fr:1 moule |
| main:643 | Fairy Bread | milk | pt:7 manteiga |
| main:650 | Birchermüesli | peanuts | ro:7 alune |
| main:656 | Krembo | milk | ar:7 زبدة / ja:7 バター / ko:7 버터 |
| main:659 | Cholent | soybeans | ko:2 콩 |
| main:661 | Ruisleipä | mustard | hi:1 राई / hi:2 राई / hi:7 राई |
| main:662 | Mämmi | mustard | hi:1 राई / hi:2 राई |
| main:665 | Pancit | soybeans | ko:5 콩 |
| main:668 | Pinakbet | soybeans | ko:4 콩 |
| main:673 | Tarte au Riz | gluten | ja:1 生地 / ko:1 반죽 |
| main:688 | Uzbek Halva | peanuts | tr:9 fıstık |
| main:699 | Mishti Doi | peanuts | tr:7 fıstık |
| main:701 | Ugali | soybeans | ko:9 콩 |
| main:711 | Lahpet Thoke | nuts | ro:6 alune |
| budget:budget_001 | White bean sour soup | soybeans | ko:1 콩 |
| budget:budget_003 | Romanian bean stew | soybeans | ko:1 콩 |
| budget:budget_006 | Romanian bean spread | soybeans | ko:1 콩 |
