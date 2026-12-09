// XMAS-001: holiday menu strings in the 14 site languages.
// Drink suggestions are wine/sparkling STYLES (no brands, no photos); every menu
// also lists alcohol-free alternatives and an adults-only note.
export const HOLIDAY_LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];

export const HOLIDAY_STRINGS = {
  ro: {
    eyebrow: { christmas: 'Sărbători de iarnă', newyear: 'Revelion' },
    title: { christmas: 'Meniul de Crăciun', newyear: 'Meniul de Revelion' },
    sub: {
      christmas: 'Un meniu festiv complet, cu preparate din toată lumea și o băutură potrivită pentru fiecare fel.',
      newyear: 'Un meniu rafinat pentru ultima seară a anului, de la aperitive la desert.',
    },
    course: { starters: 'Aperitive', soup: 'Supă', warm: 'Antreu cald', main: 'Fel principal', dessert: 'Desert' },
    drinks: 'Băuturi recomandate', toast: 'Toastul de la miezul nopții', alcoholFree: 'Fără alcool',
    responsible: 'Alcoolul se servește doar adulților. Consumă cu moderație.',
    cta: { christmas: 'Vezi meniul de Crăciun', newyear: 'Vezi meniul de Revelion' },
    pair: {
      christmas: { starters: 'un vin alb sec sau un spumant brut', main: 'un vin roșu de corp mediu (Pinot Noir, Côtes du Rhône)', dessert: 'vin fiert sau un vin dulce de desert' },
      newyear: { toast: 'șampanie sau alt spumant brut', starters: 'un vin alb proaspăt (Chablis, Sauvignon Blanc)', main: 'un vin roșu elegant (Pinot Noir, Bordeaux)', dessert: 'un spumant demisec' },
    },
    free: {
      christmas: 'must spumant de struguri, punch cald de mere cu condimente, apă minerală cu citrice',
      newyear: 'spumant fără alcool, must spumant de struguri, spritz de rodie și lime',
    },
  },
  en: {
    eyebrow: { christmas: 'Winter holidays', newyear: "New Year's Eve" },
    title: { christmas: 'Christmas Menu', newyear: "New Year's Eve Menu" },
    sub: {
      christmas: 'A complete festive menu with dishes from around the world and a drink for every course.',
      newyear: 'A refined menu for the last night of the year, from starters to dessert.',
    },
    course: { starters: 'Starters', soup: 'Soup', warm: 'Warm starter', main: 'Main course', dessert: 'Dessert' },
    drinks: 'Drink pairings', toast: 'Midnight toast', alcoholFree: 'Alcohol-free',
    responsible: 'Alcohol is for adults only. Please drink responsibly.',
    cta: { christmas: 'See the Christmas menu', newyear: "See the New Year's Eve menu" },
    pair: {
      christmas: { starters: 'a dry white wine or a brut sparkling wine', main: 'a medium-bodied red (Pinot Noir, Côtes du Rhône)', dessert: 'mulled wine or a sweet dessert wine' },
      newyear: { toast: 'Champagne or another brut sparkling wine', starters: 'a crisp white (Chablis, Sauvignon Blanc)', main: 'an elegant red (Pinot Noir, Bordeaux)', dessert: 'a demi-sec sparkling wine' },
    },
    free: {
      christmas: 'sparkling grape juice, warm spiced apple punch, sparkling water with citrus',
      newyear: 'alcohol-free sparkling wine, sparkling grape juice, pomegranate and lime spritz',
    },
  },
  es: {
    eyebrow: { christmas: 'Fiestas de invierno', newyear: 'Nochevieja' },
    title: { christmas: 'Menú de Navidad', newyear: 'Menú de Nochevieja' },
    sub: {
      christmas: 'Un menú festivo completo, con platos de todo el mundo y una bebida para cada plato.',
      newyear: 'Un menú refinado para la última noche del año, de los entrantes al postre.',
    },
    course: { starters: 'Entrantes', soup: 'Sopa', warm: 'Entrante caliente', main: 'Plato principal', dessert: 'Postre' },
    drinks: 'Maridaje de bebidas', toast: 'Brindis de medianoche', alcoholFree: 'Sin alcohol',
    responsible: 'El alcohol es solo para adultos. Bebe con moderación.',
    cta: { christmas: 'Ver el menú de Navidad', newyear: 'Ver el menú de Nochevieja' },
    pair: {
      christmas: { starters: 'un vino blanco seco o un espumoso brut', main: 'un tinto de cuerpo medio (Pinot Noir, Côtes du Rhône)', dessert: 'vino caliente especiado o un vino dulce de postre' },
      newyear: { toast: 'champán u otro espumoso brut', starters: 'un blanco fresco (Chablis, Sauvignon Blanc)', main: 'un tinto elegante (Pinot Noir, Burdeos)', dessert: 'un espumoso semiseco' },
    },
    free: {
      christmas: 'mosto espumoso de uva, ponche caliente de manzana con especias, agua con gas y cítricos',
      newyear: 'espumoso sin alcohol, mosto espumoso de uva, spritz de granada y lima',
    },
  },
  fr: {
    eyebrow: { christmas: "Fêtes d'hiver", newyear: 'Réveillon du Nouvel An' },
    title: { christmas: 'Menu de Noël', newyear: 'Menu de la Saint-Sylvestre' },
    sub: {
      christmas: 'Un menu de fête complet, avec des plats du monde entier et une boisson pour chaque plat.',
      newyear: "Un menu raffiné pour le dernier soir de l'année, de l'entrée au dessert.",
    },
    course: { starters: 'Entrées', soup: 'Soupe', warm: 'Entrée chaude', main: 'Plat principal', dessert: 'Dessert' },
    drinks: 'Accords boissons', toast: 'Toast de minuit', alcoholFree: 'Sans alcool',
    responsible: "L'alcool est réservé aux adultes. À consommer avec modération.",
    cta: { christmas: 'Voir le menu de Noël', newyear: 'Voir le menu de la Saint-Sylvestre' },
    pair: {
      christmas: { starters: 'un vin blanc sec ou un crémant brut', main: 'un rouge de corps moyen (Pinot Noir, Côtes du Rhône)', dessert: 'vin chaud ou un vin doux de dessert' },
      newyear: { toast: 'champagne ou un autre effervescent brut', starters: 'un blanc vif (Chablis, Sauvignon Blanc)', main: 'un rouge élégant (Pinot Noir, Bordeaux)', dessert: 'un effervescent demi-sec' },
    },
    free: {
      christmas: 'jus de raisin pétillant, punch chaud aux pommes et aux épices, eau pétillante aux agrumes',
      newyear: 'effervescent sans alcool, jus de raisin pétillant, spritz grenade et citron vert',
    },
  },
  de: {
    eyebrow: { christmas: 'Festtage im Winter', newyear: 'Silvester' },
    title: { christmas: 'Weihnachtsmenü', newyear: 'Silvestermenü' },
    sub: {
      christmas: 'Ein komplettes Festmenü mit Gerichten aus aller Welt und dem passenden Getränk zu jedem Gang.',
      newyear: 'Ein raffiniertes Menü für den letzten Abend des Jahres, von der Vorspeise bis zum Dessert.',
    },
    course: { starters: 'Vorspeisen', soup: 'Suppe', warm: 'Warme Vorspeise', main: 'Hauptgang', dessert: 'Dessert' },
    drinks: 'Passende Getränke', toast: 'Anstoßen um Mitternacht', alcoholFree: 'Alkoholfrei',
    responsible: 'Alkohol nur für Erwachsene. Bitte verantwortungsvoll genießen.',
    cta: { christmas: 'Zum Weihnachtsmenü', newyear: 'Zum Silvestermenü' },
    pair: {
      christmas: { starters: 'ein trockener Weißwein oder ein Sekt brut', main: 'ein mittelkräftiger Rotwein (Pinot Noir, Côtes du Rhône)', dessert: 'Glühwein oder ein süßer Dessertwein' },
      newyear: { toast: 'Champagner oder ein anderer Schaumwein brut', starters: 'ein frischer Weißwein (Chablis, Sauvignon Blanc)', main: 'ein eleganter Rotwein (Pinot Noir, Bordeaux)', dessert: 'ein halbtrockener Schaumwein' },
    },
    free: {
      christmas: 'prickelnder Traubensaft, warmer Apfelpunsch mit Gewürzen, Mineralwasser mit Zitrus',
      newyear: 'alkoholfreier Sekt, prickelnder Traubensaft, Granatapfel-Limetten-Spritz',
    },
  },
  pt: {
    eyebrow: { christmas: 'Festas de inverno', newyear: 'Réveillon de Ano Novo' },
    title: { christmas: 'Menu de Natal', newyear: 'Menu de Réveillon' },
    sub: {
      christmas: 'Um menu festivo completo, com pratos de todo o mundo e uma bebida para cada prato.',
      newyear: 'Um menu requintado para a última noite do ano, das entradas à sobremesa.',
    },
    course: { starters: 'Entradas', soup: 'Sopa', warm: 'Entrada quente', main: 'Prato principal', dessert: 'Sobremesa' },
    drinks: 'Bebidas sugeridas', toast: 'Brinde da meia-noite', alcoholFree: 'Sem álcool',
    responsible: 'Álcool apenas para adultos. Beba com moderação.',
    cta: { christmas: 'Ver o menu de Natal', newyear: 'Ver o menu de Réveillon' },
    pair: {
      christmas: { starters: 'um vinho branco seco ou um espumante bruto', main: 'um tinto de corpo médio (Pinot Noir, Côtes du Rhône)', dessert: 'vinho quente ou um vinho doce de sobremesa' },
      newyear: { toast: 'champanhe ou outro espumante bruto', starters: 'um branco fresco (Chablis, Sauvignon Blanc)', main: 'um tinto elegante (Pinot Noir, Bordeaux)', dessert: 'um espumante meio-seco' },
    },
    free: {
      christmas: 'suco de uva espumante, ponche quente de maçã com especiarias, água com gás e citrinos',
      newyear: 'espumante sem álcool, suco de uva espumante, spritz de romã e lima',
    },
  },
  ru: {
    eyebrow: { christmas: 'Зимние праздники', newyear: 'Новогодняя ночь' },
    title: { christmas: 'Рождественское меню', newyear: 'Новогоднее меню' },
    sub: {
      christmas: 'Полное праздничное меню с блюдами со всего мира и напитком к каждому блюду.',
      newyear: 'Изысканное меню для последнего вечера года — от закусок до десерта.',
    },
    course: { starters: 'Закуски', soup: 'Суп', warm: 'Горячая закуска', main: 'Основное блюдо', dessert: 'Десерт' },
    drinks: 'Напитки к блюдам', toast: 'Тост в полночь', alcoholFree: 'Без алкоголя',
    responsible: 'Алкоголь — только для взрослых. Пейте умеренно.',
    cta: { christmas: 'Открыть рождественское меню', newyear: 'Открыть новогоднее меню' },
    pair: {
      christmas: { starters: 'сухое белое вино или игристое брют', main: 'красное вино средней насыщенности (Пино Нуар, Кот-дю-Рон)', dessert: 'глинтвейн или сладкое десертное вино' },
      newyear: { toast: 'шампанское или другое игристое брют', starters: 'свежее белое вино (Шабли, Совиньон Блан)', main: 'элегантное красное вино (Пино Нуар, Бордо)', dessert: 'полусухое игристое' },
    },
    free: {
      christmas: 'игристый виноградный сок, горячий пряный яблочный пунш, газированная вода с цитрусами',
      newyear: 'безалкогольное игристое, игристый виноградный сок, спритц с гранатом и лаймом',
    },
  },
  ar: {
    eyebrow: { christmas: 'أعياد الشتاء', newyear: 'ليلة رأس السنة' },
    title: { christmas: 'قائمة عيد الميلاد', newyear: 'قائمة ليلة رأس السنة' },
    sub: {
      christmas: 'قائمة احتفالية كاملة بأطباق من حول العالم ومشروب مناسب لكل طبق.',
      newyear: 'قائمة راقية لآخر ليلة في العام، من المقبلات حتى الحلوى.',
    },
    course: { starters: 'المقبلات', soup: 'الحساء', warm: 'مقبلات ساخنة', main: 'الطبق الرئيسي', dessert: 'الحلوى' },
    drinks: 'المشروبات المقترحة', toast: 'نخب منتصف الليل', alcoholFree: 'بدون كحول',
    responsible: 'الكحول للبالغين فقط. يُرجى الاعتدال.',
    cta: { christmas: 'عرض قائمة عيد الميلاد', newyear: 'عرض قائمة رأس السنة' },
    pair: {
      christmas: { starters: 'نبيذ أبيض جاف أو نبيذ فوّار جاف', main: 'نبيذ أحمر متوسط القوام (بينو نوار، كوت دو رون)', dessert: 'نبيذ ساخن بالتوابل أو نبيذ حلو للحلوى' },
      newyear: { toast: 'شمبانيا أو نبيذ فوّار جاف آخر', starters: 'نبيذ أبيض منعش (شابلي، سوفينيون بلان)', main: 'نبيذ أحمر أنيق (بينو نوار، بوردو)', dessert: 'نبيذ فوّار نصف جاف' },
    },
    free: {
      christmas: 'عصير عنب فوّار، بانش تفاح دافئ بالتوابل، مياه فوّارة بالحمضيات',
      newyear: 'نبيذ فوّار خالٍ من الكحول، عصير عنب فوّار، سبريتز الرمان والليمون الأخضر',
    },
  },
  zh: {
    eyebrow: { christmas: '冬季节日', newyear: '跨年夜' },
    title: { christmas: '圣诞菜单', newyear: '跨年夜菜单' },
    sub: {
      christmas: '一份完整的节日菜单，汇集世界各地的菜肴，每道菜都有合适的饮品。',
      newyear: '为一年最后一晚准备的精致菜单，从前菜到甜点。',
    },
    course: { starters: '前菜', soup: '汤', warm: '热前菜', main: '主菜', dessert: '甜点' },
    drinks: '饮品搭配', toast: '午夜祝酒', alcoholFree: '无酒精',
    responsible: '酒精饮品仅限成年人，请适量饮用。',
    cta: { christmas: '查看圣诞菜单', newyear: '查看跨年夜菜单' },
    pair: {
      christmas: { starters: '干白葡萄酒或天然型（brut）起泡酒', main: '中等酒体红葡萄酒（黑皮诺、罗讷河谷）', dessert: '热红酒或甜型甜点酒' },
      newyear: { toast: '香槟或其他天然型起泡酒', starters: '清爽白葡萄酒（夏布利、长相思）', main: '优雅红葡萄酒（黑皮诺、波尔多）', dessert: '半干型起泡酒' },
    },
    free: {
      christmas: '起泡葡萄汁、热香料苹果宾治、柑橘气泡水',
      newyear: '无醇起泡酒、起泡葡萄汁、石榴青柠气泡饮',
    },
  },
  ja: {
    eyebrow: { christmas: '冬のホリデー', newyear: '大晦日' },
    title: { christmas: 'クリスマスメニュー', newyear: '年越しメニュー' },
    sub: {
      christmas: '世界の料理を集めた本格的なお祝いメニュー。一皿ごとに合う飲み物もご紹介します。',
      newyear: '一年最後の夜のための洗練されたメニュー。前菜からデザートまで。',
    },
    course: { starters: '前菜', soup: 'スープ', warm: '温かい前菜', main: 'メインディッシュ', dessert: 'デザート' },
    drinks: 'おすすめの飲み物', toast: '真夜中の乾杯', alcoholFree: 'ノンアルコール',
    responsible: 'お酒は成人の方のみ。適量を楽しみましょう。',
    cta: { christmas: 'クリスマスメニューを見る', newyear: '年越しメニューを見る' },
    pair: {
      christmas: { starters: '辛口の白ワインまたはブリュットのスパークリングワイン', main: 'ミディアムボディの赤ワイン（ピノ・ノワール、コート・デュ・ローヌ）', dessert: 'ホットワインまたは甘口のデザートワイン' },
      newyear: { toast: 'シャンパンまたはブリュットのスパークリングワイン', starters: '爽やかな白ワイン（シャブリ、ソーヴィニヨン・ブラン）', main: 'エレガントな赤ワイン（ピノ・ノワール、ボルドー）', dessert: 'ドゥミセックのスパークリングワイン' },
    },
    free: {
      christmas: 'スパークリンググレープジュース、温かいスパイスアップルパンチ、柑橘の炭酸水',
      newyear: 'ノンアルコールスパークリング、スパークリンググレープジュース、ザクロとライムのスプリッツ',
    },
  },
  hi: {
    eyebrow: { christmas: 'सर्दियों के त्योहार', newyear: 'नए साल की पूर्व संध्या' },
    title: { christmas: 'क्रिसमस मेन्यू', newyear: 'नए साल की शाम का मेन्यू' },
    sub: {
      christmas: 'दुनिया भर के व्यंजनों वाला एक पूरा उत्सव मेन्यू, हर व्यंजन के साथ उपयुक्त पेय।',
      newyear: 'साल की आख़िरी शाम के लिए एक परिष्कृत मेन्यू, स्टार्टर से मिठाई तक।',
    },
    course: { starters: 'स्टार्टर', soup: 'सूप', warm: 'गरम स्टार्टर', main: 'मुख्य व्यंजन', dessert: 'मिठाई' },
    drinks: 'सुझाए गए पेय', toast: 'आधी रात का टोस्ट', alcoholFree: 'बिना अल्कोहल',
    responsible: 'शराब केवल वयस्कों के लिए है। कृपया संयम से पिएँ।',
    cta: { christmas: 'क्रिसमस मेन्यू देखें', newyear: 'नए साल का मेन्यू देखें' },
    pair: {
      christmas: { starters: 'सूखी व्हाइट वाइन या ब्रूट स्पार्कलिंग वाइन', main: 'मध्यम बॉडी वाली रेड वाइन (पिनो नोयर, कोट दु रोन)', dessert: 'मसालेदार गरम वाइन या मीठी डेज़र्ट वाइन' },
      newyear: { toast: 'शैम्पेन या कोई अन्य ब्रूट स्पार्कलिंग वाइन', starters: 'ताज़ा व्हाइट वाइन (शाब्ली, सॉविन्यों ब्लां)', main: 'शानदार रेड वाइन (पिनो नोयर, बोर्दो)', dessert: 'डेमी-सेक स्पार्कलिंग वाइन' },
    },
    free: {
      christmas: 'स्पार्कलिंग अंगूर का रस, गरम मसालेदार सेब पंच, खट्टे फलों वाला सोडा पानी',
      newyear: 'अल्कोहल-रहित स्पार्कलिंग वाइन, स्पार्कलिंग अंगूर का रस, अनार और नींबू स्प्रिट्ज़',
    },
  },
  tr: {
    eyebrow: { christmas: 'Kış tatili', newyear: 'Yılbaşı gecesi' },
    title: { christmas: 'Noel Menüsü', newyear: 'Yılbaşı Menüsü' },
    sub: {
      christmas: 'Dünyanın dört bir yanından yemekler ve her tabağa uygun bir içecekle eksiksiz bir bayram menüsü.',
      newyear: 'Yılın son gecesi için başlangıçtan tatlıya zarif bir menü.',
    },
    course: { starters: 'Başlangıçlar', soup: 'Çorba', warm: 'Sıcak başlangıç', main: 'Ana yemek', dessert: 'Tatlı' },
    drinks: 'İçecek önerileri', toast: 'Gece yarısı kadeh kaldırma', alcoholFree: 'Alkolsüz',
    responsible: 'Alkol yalnızca yetişkinler içindir. Lütfen ölçülü tüketin.',
    cta: { christmas: 'Noel menüsünü gör', newyear: 'Yılbaşı menüsünü gör' },
    pair: {
      christmas: { starters: 'sek beyaz şarap veya brut köpüklü şarap', main: 'orta gövdeli kırmızı şarap (Pinot Noir, Côtes du Rhône)', dessert: 'sıcak baharatlı şarap veya tatlı bir tatlı şarabı' },
      newyear: { toast: 'şampanya veya başka bir brut köpüklü şarap', starters: 'ferah bir beyaz şarap (Chablis, Sauvignon Blanc)', main: 'zarif bir kırmızı şarap (Pinot Noir, Bordeaux)', dessert: 'demi-sec köpüklü şarap' },
    },
    free: {
      christmas: 'köpüklü üzüm suyu, sıcak baharatlı elma punch, narenciyeli maden suyu',
      newyear: 'alkolsüz köpüklü şarap, köpüklü üzüm suyu, nar ve misket limonlu spritz',
    },
  },
  it: {
    eyebrow: { christmas: "Feste d'inverno", newyear: 'Notte di Capodanno' },
    title: { christmas: 'Menù di Natale', newyear: 'Menù di Capodanno' },
    sub: {
      christmas: 'Un menù di festa completo, con piatti da tutto il mondo e una bevanda per ogni portata.',
      newyear: "Un menù raffinato per l'ultima sera dell'anno, dagli antipasti al dolce.",
    },
    course: { starters: 'Antipasti', soup: 'Zuppa', warm: 'Antipasto caldo', main: 'Piatto principale', dessert: 'Dolce' },
    drinks: 'Abbinamenti', toast: 'Brindisi di mezzanotte', alcoholFree: 'Analcolico',
    responsible: "L'alcol è solo per adulti. Bevi responsabilmente.",
    cta: { christmas: 'Vedi il menù di Natale', newyear: 'Vedi il menù di Capodanno' },
    pair: {
      christmas: { starters: 'un vino bianco secco o uno spumante brut', main: 'un rosso di medio corpo (Pinot Nero, Côtes du Rhône)', dessert: 'vin brulé o un vino dolce da dessert' },
      newyear: { toast: 'champagne o un altro spumante brut', starters: 'un bianco fresco (Chablis, Sauvignon Blanc)', main: 'un rosso elegante (Pinot Nero, Bordeaux)', dessert: 'uno spumante demi-sec' },
    },
    free: {
      christmas: "succo d'uva frizzante, punch caldo di mele speziato, acqua frizzante agli agrumi",
      newyear: "spumante analcolico, succo d'uva frizzante, spritz di melagrana e lime",
    },
  },
  ko: {
    eyebrow: { christmas: '겨울 연휴', newyear: '새해 전야' },
    title: { christmas: '크리스마스 메뉴', newyear: '새해 전야 메뉴' },
    sub: {
      christmas: '세계 각국의 요리와 코스마다 어울리는 음료로 구성한 푸짐한 축제 메뉴.',
      newyear: '한 해의 마지막 밤을 위한 세련된 메뉴, 전채부터 디저트까지.',
    },
    course: { starters: '전채', soup: '수프', warm: '따뜻한 전채', main: '메인 요리', dessert: '디저트' },
    drinks: '추천 음료', toast: '자정의 건배', alcoholFree: '무알코올',
    responsible: '주류는 성인만 즐길 수 있습니다. 적당히 즐기세요.',
    cta: { christmas: '크리스마스 메뉴 보기', newyear: '새해 전야 메뉴 보기' },
    pair: {
      christmas: { starters: '드라이 화이트 와인 또는 브뤼 스파클링 와인', main: '미디엄 바디 레드 와인(피노 누아, 코트 뒤 론)', dessert: '뱅쇼 또는 달콤한 디저트 와인' },
      newyear: { toast: '샴페인 또는 다른 브뤼 스파클링 와인', starters: '산뜻한 화이트 와인(샤블리, 소비뇽 블랑)', main: '우아한 레드 와인(피노 누아, 보르도)', dessert: '드미섹 스파클링 와인' },
    },
    free: {
      christmas: '스파클링 포도 주스, 따뜻한 향신료 사과 펀치, 시트러스 탄산수',
      newyear: '무알코올 스파클링 와인, 스파클링 포도 주스, 석류 라임 스프리츠',
    },
  },
};
