// V3 offers: the homepage "Premium / Pro" section and the V3 additions to the
// pricing pages, in the 14 site languages (source: Romanian; the other 13 have
// NOT had a native-speaker review yet).
//
// Everything here is emitted ONLY by a build whose MP_FEATURES has `accounts`
// (Preview today): production output stays exactly as it is until the owner
// launches V3. A feature line tagged `f` is shown only when that switch is on
// too (`sync`, `household`), so a deployment never advertises a feature it
// has switched off. Allergens are deliberately absent: they wait for their
// risk assessment (INTEGRARE_V3 §1). Pro never includes Premium.
//
// Facts behind the copy: docs/ai/INTEGRARE_V3_2026-12-12.md §3l (household:
// invitation link, shared list, Saturday vote, members need no Premium),
// §3m (sync: plan, history, favourites, pantry on every device; Premium),
// account-strings.js (6-digit email code, no password; title "Contul tău").

export const HOME_OFFERS = {
  ro: {
    title: 'Premium sau Pro', lead: 'Două abonamente separate, pentru nevoi diferite.',
    premium: { kicker: 'Pentru tine și familie', lead: 'Planificarea meselor pentru tine și pentru cei de acasă.',
      feats: [
        { t: 'PDF complet de 7 zile și meniu cu buget săptămânal' },
        { f: 'household', t: 'Gospodăria: îi inviți pe ai tăi, aveți o listă de cumpărături comună și votați cina de sâmbătă' },
        { f: 'sync', t: 'Planul, istoricul, favoritele și cămara, pe toate dispozitivele tale' },
        { t: 'Intri cu un cod de 6 cifre primit pe e-mail, fără parolă' },
      ], price: '3 €/lună', cta: 'Vezi Premium →' },
    pro: { kicker: 'Pentru specialiști', lead: 'Pentru cei care lucrează cu clienți în nutriție, sport și wellness.',
      feats: [
        'Ocupația ta se verifică pe baza documentelor',
        'Clienții aleg ce date îți arată și pot retrage acordul oricând',
        'Publici planuri săptămânale de prânz și cină pentru fiecare client',
      ], note: 'Abonament separat: nu include Premium.', cta: 'Descoperă Pro →' },
  },
  en: {
    title: 'Premium or Pro', lead: 'Two separate subscriptions, for different needs.',
    premium: { kicker: 'For you and your family', lead: 'Meal planning for you and the people you live with.',
      feats: [
        { t: 'Full 7-day PDF and weekly budget menu' },
        { f: 'household', t: 'Household: invite the people you live with, share one shopping list and vote on Saturday dinner' },
        { f: 'sync', t: 'Your plan, history, favourites and pantry on all your devices' },
        { t: 'Sign in with a 6-digit code sent by email, no password' },
      ], price: '€3/month', cta: 'See Premium →' },
    pro: { kicker: 'For professionals', lead: 'For people who work with clients in nutrition, sport and wellness.',
      feats: [
        'Your occupation is verified from your documents',
        'Clients choose what data you see and can withdraw consent at any time',
        'Publish weekly lunch and dinner plans for each client',
      ], note: 'Separate subscription: does not include Premium.', cta: 'Discover Pro →' },
  },
  es: {
    title: 'Premium o Pro', lead: 'Dos suscripciones separadas, para necesidades distintas.',
    premium: { kicker: 'Para ti y tu familia', lead: 'Planificación de comidas para ti y para quienes viven contigo.',
      feats: [
        { t: 'PDF completo de 7 días y menú semanal con presupuesto' },
        { f: 'household', t: 'Hogar: invitas a los tuyos, compartís una lista de la compra y votáis la cena del sábado' },
        { f: 'sync', t: 'Tu plan, historial, favoritos y despensa en todos tus dispositivos' },
        { t: 'Entras con un código de 6 cifras enviado por correo, sin contraseña' },
      ], price: '3 €/mes', cta: 'Ver Premium →' },
    pro: { kicker: 'Para profesionales', lead: 'Para quienes trabajan con clientes en nutrición, deporte y bienestar.',
      feats: [
        'Tu ocupación se verifica con tus documentos',
        'Los clientes eligen qué datos ves y pueden retirar su consentimiento cuando quieran',
        'Publicas planes semanales de comida y cena para cada cliente',
      ], note: 'Suscripción aparte: no incluye Premium.', cta: 'Descubre Pro →' },
  },
  fr: {
    title: 'Premium ou Pro', lead: 'Deux abonnements séparés, pour des besoins différents.',
    premium: { kicker: 'Pour vous et votre famille', lead: 'La planification des repas pour vous et votre foyer.',
      feats: [
        { t: 'PDF complet sur 7 jours et menu hebdomadaire avec budget' },
        { f: 'household', t: 'Foyer : invitez vos proches, partagez une liste de courses et votez pour le dîner du samedi' },
        { f: 'sync', t: 'Votre plan, historique, favoris et garde-manger sur tous vos appareils' },
        { t: 'Connexion avec un code à 6 chiffres reçu par e-mail, sans mot de passe' },
      ], price: '3 €/mois', cta: 'Voir Premium →' },
    pro: { kicker: 'Pour les professionnels', lead: 'Pour celles et ceux qui travaillent avec des clients en nutrition, sport et bien-être.',
      feats: [
        'Votre activité est vérifiée à partir de vos documents',
        'Les clients choisissent les données que vous voyez et peuvent retirer leur consentement à tout moment',
        'Vous publiez des plans hebdomadaires de déjeuner et de dîner pour chaque client',
      ], note: 'Abonnement séparé : n’inclut pas Premium.', cta: 'Découvrir Pro →' },
  },
  de: {
    title: 'Premium oder Pro', lead: 'Zwei getrennte Abos für unterschiedliche Bedürfnisse.',
    premium: { kicker: 'Für dich und deine Familie', lead: 'Essensplanung für dich und alle, die mit dir leben.',
      feats: [
        { t: 'Vollständiges 7-Tage-PDF und wöchentliches Budgetmenü' },
        { f: 'household', t: 'Haushalt: Lade deine Leute ein, nutzt eine gemeinsame Einkaufsliste und stimmt über das Samstagsessen ab' },
        { f: 'sync', t: 'Dein Plan, Verlauf, Favoriten und Vorrat auf allen deinen Geräten' },
        { t: 'Anmeldung mit einem 6-stelligen Code per E-Mail, ohne Passwort' },
      ], price: '3 €/Monat', cta: 'Premium ansehen →' },
    pro: { kicker: 'Für Fachleute', lead: 'Für alle, die mit Kunden in Ernährung, Sport und Wellness arbeiten.',
      feats: [
        'Dein Beruf wird anhand deiner Unterlagen geprüft',
        'Kunden bestimmen, welche Daten du siehst, und können ihre Einwilligung jederzeit widerrufen',
        'Du veröffentlichst Wochenpläne für Mittag- und Abendessen für jeden Kunden',
      ], note: 'Separates Abo: enthält kein Premium.', cta: 'Pro entdecken →' },
  },
  pt: {
    title: 'Premium ou Pro', lead: 'Duas subscrições separadas, para necessidades diferentes.',
    premium: { kicker: 'Para ti e a tua família', lead: 'Planeamento de refeições para ti e para quem vive contigo.',
      feats: [
        { t: 'PDF completo de 7 dias e menu semanal com orçamento' },
        { f: 'household', t: 'Casa: convidas os teus, partilham uma lista de compras e votam no jantar de sábado' },
        { f: 'sync', t: 'O teu plano, histórico, favoritos e despensa em todos os teus dispositivos' },
        { t: 'Entras com um código de 6 dígitos enviado por e-mail, sem palavra-passe' },
      ], price: '3 €/mês', cta: 'Ver Premium →' },
    pro: { kicker: 'Para profissionais', lead: 'Para quem trabalha com clientes em nutrição, desporto e bem-estar.',
      feats: [
        'A tua ocupação é verificada com base nos teus documentos',
        'Os clientes escolhem que dados vês e podem retirar o consentimento a qualquer momento',
        'Publicas planos semanais de almoço e jantar para cada cliente',
      ], note: 'Subscrição separada: não inclui o Premium.', cta: 'Descobre o Pro →' },
  },
  ru: {
    title: 'Premium или Pro', lead: 'Две отдельные подписки для разных задач.',
    premium: { kicker: 'Для вас и вашей семьи', lead: 'Планирование питания для вас и тех, кто живёт с вами.',
      feats: [
        { t: 'Полный PDF на 7 дней и недельное меню с бюджетом' },
        { f: 'household', t: 'Семья: приглашайте близких, ведите общий список покупок и голосуйте за ужин в субботу' },
        { f: 'sync', t: 'Ваш план, история, избранное и запасы на всех ваших устройствах' },
        { t: 'Вход по 6-значному коду из письма, без пароля' },
      ], price: '3 €/мес.', cta: 'Подробнее о Premium →' },
    pro: { kicker: 'Для специалистов', lead: 'Для тех, кто работает с клиентами в области питания, спорта и велнеса.',
      feats: [
        'Ваша профессия проверяется по документам',
        'Клиенты выбирают, какие данные вам показать, и могут в любой момент отозвать согласие',
        'Вы публикуете недельные планы обедов и ужинов для каждого клиента',
      ], note: 'Отдельная подписка: Premium не входит.', cta: 'Узнать о Pro →' },
  },
  ar: {
    title: 'Premium أو Pro', lead: 'اشتراكان منفصلان لاحتياجات مختلفة.',
    premium: { kicker: 'لك ولعائلتك', lead: 'تخطيط الوجبات لك ولمن يعيش معك.',
      feats: [
        { t: 'ملف PDF كامل لـ7 أيام وقائمة أسبوعية بميزانية' },
        { f: 'household', t: 'الأسرة: تدعو أفراد بيتك، وتتشاركون قائمة تسوق واحدة، وتصوّتون على عشاء السبت' },
        { f: 'sync', t: 'خطتك وسجلّك ومفضّلاتك ومؤونتك على جميع أجهزتك' },
        { t: 'تسجيل الدخول برمز من 6 أرقام يصلك بالبريد، دون كلمة مرور' },
      ], price: '3 € شهريًا', cta: 'اكتشف Premium ←' },
    pro: { kicker: 'للمختصين', lead: 'لمن يعمل مع العملاء في التغذية والرياضة والعافية.',
      feats: [
        'يُتحقق من مهنتك بناءً على مستنداتك',
        'العملاء يختارون البيانات التي تراها ويمكنهم سحب موافقتهم في أي وقت',
        'تنشر خططًا أسبوعية للغداء والعشاء لكل عميل',
      ], note: 'اشتراك منفصل: لا يتضمن Premium.', cta: 'اكتشف Pro ←' },
  },
  zh: {
    title: 'Premium 还是 Pro', lead: '两种独立订阅，满足不同需求。',
    premium: { kicker: '为你和家人', lead: '为你和同住的家人规划每餐。',
      feats: [
        { t: '完整 7 天 PDF 和每周预算菜单' },
        { f: 'household', t: '家庭：邀请家人，共用一份购物清单，并投票决定周六晚餐' },
        { f: 'sync', t: '你的计划、历史、收藏和食材储备在所有设备上同步' },
        { t: '用邮件收到的 6 位验证码登录，无需密码' },
      ], price: '每月 3 €', cta: '了解 Premium →' },
    pro: { kicker: '面向专业人士', lead: '适合在营养、运动和健康领域与客户合作的人。',
      feats: [
        '根据你的文件验证职业',
        '客户选择你能看到哪些数据，并可随时撤回同意',
        '为每位客户发布每周午餐和晚餐计划',
      ], note: '独立订阅：不包含 Premium。', cta: '了解 Pro →' },
  },
  ja: {
    title: 'Premium と Pro', lead: '目的の異なる、別々の 2 つのプランです。',
    premium: { kicker: 'あなたとご家族に', lead: 'あなたと一緒に暮らす人のための献立づくり。',
      feats: [
        { t: '7 日間の完全版 PDF と予算つき週間メニュー' },
        { f: 'household', t: '家族：同居の家族を招待し、買い物リストを共有して、土曜の夕食を投票で決めます' },
        { f: 'sync', t: 'プラン、履歴、お気に入り、ストックをすべての端末で' },
        { t: 'メールで届く 6 桁のコードでログイン。パスワードは不要です' },
      ], price: '月額 3 €', cta: 'Premium を見る →' },
    pro: { kicker: '専門家向け', lead: '栄養、スポーツ、ウェルネスの分野でクライアントと仕事をする方へ。',
      feats: [
        '職業は提出書類にもとづいて確認されます',
        '表示するデータはクライアントが選び、同意はいつでも取り消せます',
        'クライアントごとに昼食と夕食の週間プランを公開できます',
      ], note: '別プラン：Premium は含まれません。', cta: 'Pro を見る →' },
  },
  hi: {
    title: 'Premium या Pro', lead: 'अलग-अलग ज़रूरतों के लिए दो अलग सदस्यताएँ।',
    premium: { kicker: 'आपके और आपके परिवार के लिए', lead: 'आपके और आपके साथ रहने वालों के लिए भोजन की योजना।',
      feats: [
        { t: 'पूरा 7 दिन का PDF और साप्ताहिक बजट मेन्यू' },
        { f: 'household', t: 'घर: अपने लोगों को आमंत्रित करें, एक साझा खरीदारी सूची रखें और शनिवार के डिनर पर वोट करें' },
        { f: 'sync', t: 'आपकी योजना, इतिहास, पसंदीदा और भंडार आपके सभी डिवाइस पर' },
        { t: 'ईमेल पर मिले 6 अंकों के कोड से साइन इन, बिना पासवर्ड' },
      ], price: '€3/माह', cta: 'Premium देखें →' },
    pro: { kicker: 'विशेषज्ञों के लिए', lead: 'पोषण, खेल और वेलनेस में क्लाइंट के साथ काम करने वालों के लिए।',
      feats: [
        'आपके पेशे का सत्यापन आपके दस्तावेज़ों से होता है',
        'क्लाइंट चुनते हैं कि आप कौन-सा डेटा देखें और कभी भी सहमति वापस ले सकते हैं',
        'हर क्लाइंट के लिए दोपहर और रात के भोजन की साप्ताहिक योजनाएँ प्रकाशित करें',
      ], note: 'अलग सदस्यता: Premium शामिल नहीं।', cta: 'Pro जानें →' },
  },
  tr: {
    title: 'Premium mu, Pro mu?', lead: 'Farklı ihtiyaçlar için iki ayrı abonelik.',
    premium: { kicker: 'Senin ve ailen için', lead: 'Senin ve birlikte yaşadıkların için yemek planlaması.',
      feats: [
        { t: 'Tam 7 günlük PDF ve haftalık bütçeli menü' },
        { f: 'household', t: 'Ev: evdekileri davet et, ortak bir alışveriş listesi kullanın ve cumartesi akşam yemeği için oy verin' },
        { f: 'sync', t: 'Planın, geçmişin, favorilerin ve kilerin tüm cihazlarında' },
        { t: 'E-postayla gelen 6 haneli kodla giriş, şifre yok' },
      ], price: '3 €/ay', cta: 'Premium’u gör →' },
    pro: { kicker: 'Uzmanlar için', lead: 'Beslenme, spor ve wellness alanında danışanlarla çalışanlar için.',
      feats: [
        'Mesleğin belgelerine göre doğrulanır',
        'Danışanlar hangi verileri göreceğini seçer ve onayını istediği zaman geri çekebilir',
        'Her danışan için haftalık öğle ve akşam yemeği planları yayınlarsın',
      ], note: 'Ayrı abonelik: Premium’u içermez.', cta: 'Pro’yu keşfet →' },
  },
  it: {
    title: 'Premium o Pro', lead: 'Due abbonamenti separati, per esigenze diverse.',
    premium: { kicker: 'Per te e la tua famiglia', lead: 'La pianificazione dei pasti per te e per chi vive con te.',
      feats: [
        { t: 'PDF completo di 7 giorni e menù settimanale con budget' },
        { f: 'household', t: 'Famiglia: inviti chi vive con te, condividete una lista della spesa e votate la cena del sabato' },
        { f: 'sync', t: 'Il tuo piano, la cronologia, i preferiti e la dispensa su tutti i tuoi dispositivi' },
        { t: 'Accedi con un codice di 6 cifre ricevuto via e-mail, senza password' },
      ], price: '3 €/mese', cta: 'Scopri Premium →' },
    pro: { kicker: 'Per professionisti', lead: 'Per chi lavora con clienti in nutrizione, sport e benessere.',
      feats: [
        'La tua professione viene verificata in base ai tuoi documenti',
        'I clienti scelgono quali dati vedi e possono revocare il consenso in qualsiasi momento',
        'Pubblichi piani settimanali di pranzo e cena per ogni cliente',
      ], note: 'Abbonamento separato: non include Premium.', cta: 'Scopri Pro →' },
  },
  ko: {
    title: 'Premium 또는 Pro', lead: '서로 다른 필요를 위한 두 가지 별도 구독입니다.',
    premium: { kicker: '나와 가족을 위해', lead: '나와 함께 사는 사람들을 위한 식단 계획.',
      feats: [
        { t: '7일 전체 PDF와 주간 예산 메뉴' },
        { f: 'household', t: '가정: 가족을 초대하고, 장보기 목록을 함께 쓰고, 토요일 저녁 메뉴를 투표로 정합니다' },
        { f: 'sync', t: '플랜, 기록, 즐겨찾기, 식료품 재고를 모든 기기에서' },
        { t: '이메일로 받은 6자리 코드로 로그인, 비밀번호 없음' },
      ], price: '월 3 €', cta: 'Premium 보기 →' },
    pro: { kicker: '전문가용', lead: '영양, 스포츠, 웰니스 분야에서 고객과 일하는 분을 위해.',
      feats: [
        '직업은 제출한 서류로 확인됩니다',
        '고객이 공유할 데이터를 고르고 언제든 동의를 철회할 수 있습니다',
        '고객마다 점심·저녁 주간 플랜을 게시합니다',
      ], note: '별도 구독: Premium 미포함.', cta: 'Pro 알아보기 →' },
  },
};

// Pricing page, V3 build only. `premFeats` are inserted after the budget-menu
// line of the Premium card; `faqSignIn` replaces the old "activate after
// payment" answer (the "Already subscribed?" form is gone where accounts are
// on); `faqHousehold` (household on) and `faqPro` (pro on) are appended.
export const PRICING_V3 = {
  ro: {
    metaTitle: 'Prețuri – Gratuit, Premium și Pro | Meal-Planner.ro',
    metaDesc: 'Compară Gratuit și Premium (3 €/lună: PDF complet, meniu cu buget, gospodărie). Pro, pentru specialiștii verificați, e un abonament separat.',
    premFeats: [{ t: '✅ Cont cu cod pe e-mail, fără parolă' }, { f: 'sync', t: '✅ Planul și istoricul pe toate dispozitivele' }, { f: 'household', t: '✅ Gospodărie: listă comună și vot pentru cină' }],
    faqSignIn: ['Cum intru în cont după plată?', 'Pe pagina principală, la „Contul tău”, scrii adresa de e-mail folosită la plată și primești un cod de 6 cifre. Nu ai nevoie de parolă, iar Premium apare automat în cont.'],
    faqHousehold: ['Ce este gospodăria?', 'Cu Premium creezi o gospodărie și îi inviți pe cei din casă printr-un link. Ei intră cu un cont gratuit, văd planul comun, bifează lista de cumpărături și votează cina de sâmbătă.'],
    faqPro: ['Ce este Pro și include Premium?', 'Pro e abonamentul separat pentru specialiștii verificați în nutriție, sport și wellness care lucrează cu clienți. Nu include Premium. Detaliile sunt pe pagina Pro.'],
  },
  en: {
    metaTitle: 'Pricing – Free, Premium and Pro | Meal-Planner.ro',
    metaDesc: 'Compare Free and Premium (€3/month: full PDF, budget menu, household). Pro, for verified professionals, is a separate subscription.',
    premFeats: [{ t: '✅ Account with an email code, no password' }, { f: 'sync', t: '✅ Your plan and history on every device' }, { f: 'household', t: '✅ Household: shared list and dinner vote' }],
    faqSignIn: ['How do I sign in after paying?', 'On the homepage, under “Your account”, enter the email address you paid with and you will receive a 6-digit code. No password is needed, and Premium shows up in your account automatically.'],
    faqHousehold: ['What is the household?', 'With Premium you create a household and invite the people you live with through a link. They join with a free account, see the shared plan, tick off the shopping list and vote on Saturday dinner.'],
    faqPro: ['What is Pro, and does it include Premium?', 'Pro is the separate subscription for verified nutrition, sport and wellness professionals who work with clients. It does not include Premium. The details are on the Pro page.'],
  },
  es: {
    metaTitle: 'Precios – Gratis, Premium y Pro | Meal-Planner.ro',
    metaDesc: 'Compara Gratis y Premium (3 €/mes: PDF completo, menú con presupuesto, hogar). Pro, para profesionales verificados, es una suscripción aparte.',
    premFeats: [{ t: '✅ Cuenta con código por correo, sin contraseña' }, { f: 'sync', t: '✅ Tu plan e historial en todos tus dispositivos' }, { f: 'household', t: '✅ Hogar: lista compartida y votación de la cena' }],
    faqSignIn: ['¿Cómo entro en mi cuenta después de pagar?', 'En la página principal, en «Tu cuenta», escribe el correo con el que pagaste y recibirás un código de 6 cifras. No necesitas contraseña y Premium aparece automáticamente en tu cuenta.'],
    faqHousehold: ['¿Qué es el hogar?', 'Con Premium creas un hogar e invitas a quienes viven contigo mediante un enlace. Entran con una cuenta gratuita, ven el plan común, marcan la lista de la compra y votan la cena del sábado.'],
    faqPro: ['¿Qué es Pro y si incluye Premium?', 'Pro es la suscripción aparte para profesionales verificados de nutrición, deporte y bienestar que trabajan con clientes. No incluye Premium. Los detalles están en la página de Pro.'],
  },
  fr: {
    metaTitle: 'Tarifs – Gratuit, Premium et Pro | Meal-Planner.ro',
    metaDesc: 'Comparez Gratuit et Premium (3 €/mois : PDF complet, menu avec budget, foyer). Pro, pour les professionnels vérifiés, est un abonnement séparé.',
    premFeats: [{ t: '✅ Compte avec code par e-mail, sans mot de passe' }, { f: 'sync', t: '✅ Votre plan et historique sur tous vos appareils' }, { f: 'household', t: '✅ Foyer : liste partagée et vote du dîner' }],
    faqSignIn: ['Comment me connecter après le paiement ?', 'Sur la page d’accueil, dans « Votre compte », saisissez l’adresse e-mail utilisée pour le paiement : vous recevrez un code à 6 chiffres. Aucun mot de passe n’est nécessaire et Premium apparaît automatiquement dans votre compte.'],
    faqHousehold: ['Qu’est-ce que le foyer ?', 'Avec Premium, vous créez un foyer et invitez les personnes qui vivent avec vous grâce à un lien. Elles entrent avec un compte gratuit, voient le plan commun, cochent la liste de courses et votent pour le dîner du samedi.'],
    faqPro: ['Qu’est-ce que Pro, et inclut-il Premium ?', 'Pro est l’abonnement séparé destiné aux professionnels vérifiés de la nutrition, du sport et du bien-être qui travaillent avec des clients. Il n’inclut pas Premium. Les détails sont sur la page Pro.'],
  },
  de: {
    metaTitle: 'Preise – Kostenlos, Premium und Pro | Meal-Planner.ro',
    metaDesc: 'Vergleiche Kostenlos und Premium (3 €/Monat: vollständiges PDF, Budgetmenü, Haushalt). Pro für geprüfte Fachleute ist ein separates Abo.',
    premFeats: [{ t: '✅ Konto mit E-Mail-Code, ohne Passwort' }, { f: 'sync', t: '✅ Plan und Verlauf auf allen Geräten' }, { f: 'household', t: '✅ Haushalt: gemeinsame Liste und Abstimmung übers Essen' }],
    faqSignIn: ['Wie melde ich mich nach der Zahlung an?', 'Gib auf der Startseite unter „Dein Konto“ die E-Mail-Adresse ein, mit der du bezahlt hast. Du erhältst einen 6-stelligen Code. Ein Passwort brauchst du nicht, und Premium erscheint automatisch in deinem Konto.'],
    faqHousehold: ['Was ist der Haushalt?', 'Mit Premium legst du einen Haushalt an und lädst die Menschen, mit denen du lebst, per Link ein. Sie treten mit einem kostenlosen Konto bei, sehen den gemeinsamen Plan, haken die Einkaufsliste ab und stimmen über das Samstagsessen ab.'],
    faqPro: ['Was ist Pro, und enthält es Premium?', 'Pro ist das separate Abo für geprüfte Fachleute aus Ernährung, Sport und Wellness, die mit Kunden arbeiten. Es enthält kein Premium. Die Details stehen auf der Pro-Seite.'],
  },
  pt: {
    metaTitle: 'Preços – Gratuito, Premium e Pro | Meal-Planner.ro',
    metaDesc: 'Compara Gratuito e Premium (3 €/mês: PDF completo, menu com orçamento, casa). O Pro, para profissionais verificados, é uma subscrição separada.',
    premFeats: [{ t: '✅ Conta com código por e-mail, sem palavra-passe' }, { f: 'sync', t: '✅ Plano e histórico em todos os dispositivos' }, { f: 'household', t: '✅ Casa: lista partilhada e votação do jantar' }],
    faqSignIn: ['Como entro na conta depois de pagar?', 'Na página inicial, em «A tua conta», escreve o e-mail usado no pagamento e recebes um código de 6 dígitos. Não precisas de palavra-passe e o Premium aparece automaticamente na conta.'],
    faqHousehold: ['O que é a casa?', 'Com o Premium crias uma casa e convidas quem vive contigo através de um link. Entram com uma conta gratuita, veem o plano comum, assinalam a lista de compras e votam no jantar de sábado.'],
    faqPro: ['O que é o Pro e inclui o Premium?', 'O Pro é a subscrição separada para profissionais verificados de nutrição, desporto e bem-estar que trabalham com clientes. Não inclui o Premium. Os detalhes estão na página do Pro.'],
  },
  ru: {
    metaTitle: 'Цены – Бесплатно, Premium и Pro | Meal-Planner.ro',
    metaDesc: 'Сравните бесплатный план и Premium (3 €/мес.: полный PDF, меню с бюджетом, семья). Pro для проверенных специалистов — отдельная подписка.',
    premFeats: [{ t: '✅ Аккаунт с кодом по e-mail, без пароля' }, { f: 'sync', t: '✅ План и история на всех устройствах' }, { f: 'household', t: '✅ Семья: общий список и голосование за ужин' }],
    faqSignIn: ['Как войти в аккаунт после оплаты?', 'На главной странице в разделе «Ваш аккаунт» введите адрес e-mail, с которого платили, и получите 6-значный код. Пароль не нужен, а Premium появится в аккаунте автоматически.'],
    faqHousehold: ['Что такое «семья»?', 'С Premium вы создаёте семью и приглашаете тех, кто живёт с вами, по ссылке. Они входят с бесплатным аккаунтом, видят общий план, отмечают покупки в списке и голосуют за ужин в субботу.'],
    faqPro: ['Что такое Pro и входит ли в него Premium?', 'Pro — отдельная подписка для проверенных специалистов по питанию, спорту и велнесу, которые работают с клиентами. Premium в неё не входит. Подробности — на странице Pro.'],
  },
  ar: {
    metaTitle: 'الأسعار – المجاني وPremium وPro | Meal-Planner.ro',
    metaDesc: 'قارن بين المجاني وPremium (‏3 € شهريًا: PDF كامل، قائمة بميزانية، الأسرة). اشتراك Pro للمختصين الموثَّقين منفصل.',
    premFeats: [{ t: '✅ حساب برمز عبر البريد، دون كلمة مرور' }, { f: 'sync', t: '✅ خطتك وسجلّك على جميع الأجهزة' }, { f: 'household', t: '✅ الأسرة: قائمة مشتركة وتصويت على العشاء' }],
    faqSignIn: ['كيف أدخل إلى حسابي بعد الدفع؟', 'في الصفحة الرئيسية، في قسم «حسابك»، اكتب البريد الإلكتروني الذي دفعت به وسيصلك رمز من 6 أرقام. لا تحتاج إلى كلمة مرور، ويظهر Premium في حسابك تلقائيًا.'],
    faqHousehold: ['ما هي الأسرة؟', 'مع Premium تنشئ أسرة وتدعو من يعيش معك عبر رابط. ينضمون بحساب مجاني، ويرون الخطة المشتركة، ويؤشّرون على قائمة التسوق، ويصوّتون على عشاء السبت.'],
    faqPro: ['ما هو Pro، وهل يتضمن Premium؟', 'Pro اشتراك منفصل للمختصين الموثَّقين في التغذية والرياضة والعافية الذين يعملون مع العملاء. لا يتضمن Premium. التفاصيل في صفحة Pro.'],
  },
  zh: {
    metaTitle: '价格 – 免费版、Premium 与 Pro | Meal-Planner.ro',
    metaDesc: '比较免费版和 Premium（每月 3 €：完整 PDF、预算菜单、家庭）。Pro 面向已验证的专业人士，是独立订阅。',
    premFeats: [{ t: '✅ 邮件验证码登录账户，无需密码' }, { f: 'sync', t: '✅ 计划和历史在所有设备上同步' }, { f: 'household', t: '✅ 家庭：共享清单和晚餐投票' }],
    faqSignIn: ['付款后如何登录账户？', '在首页的“你的账户”中输入付款时使用的邮箱，你会收到 6 位验证码。无需密码，Premium 会自动出现在你的账户中。'],
    faqHousehold: ['什么是家庭？', '有了 Premium，你可以创建家庭，并通过链接邀请同住的人。他们用免费账户加入，查看共同计划，勾选购物清单，并投票决定周六晚餐。'],
    faqPro: ['Pro 是什么？包含 Premium 吗？', 'Pro 是面向与客户合作、已通过验证的营养、运动和健康专业人士的独立订阅，不包含 Premium。详情见 Pro 页面。'],
  },
  ja: {
    metaTitle: '料金 – 無料・Premium・Pro | Meal-Planner.ro',
    metaDesc: '無料と Premium（月額 3 €：完全版 PDF、予算メニュー、家族）を比較。確認済みの専門家向け Pro は別プランです。',
    premFeats: [{ t: '✅ メールのコードでログイン、パスワード不要' }, { f: 'sync', t: '✅ プランと履歴をすべての端末で' }, { f: 'household', t: '✅ 家族：共有リストと夕食の投票' }],
    faqSignIn: ['支払い後、どうやってログインしますか？', 'トップページの「アカウント」で、支払いに使ったメールアドレスを入力すると 6 桁のコードが届きます。パスワードは不要で、Premium は自動的にアカウントに表示されます。'],
    faqHousehold: ['「家族」とは何ですか？', 'Premium では家族グループを作り、同居の家族をリンクで招待できます。招待された人は無料アカウントで参加し、共通のプランを見て、買い物リストにチェックを入れ、土曜の夕食を投票で決めます。'],
    faqPro: ['Pro とは？ Premium は含まれますか？', 'Pro は、クライアントと仕事をする栄養・スポーツ・ウェルネスの確認済み専門家向けの別プランで、Premium は含まれません。詳しくは Pro のページをご覧ください。'],
  },
  hi: {
    metaTitle: 'कीमतें – मुफ़्त, Premium और Pro | Meal-Planner.ro',
    metaDesc: 'मुफ़्त और Premium (€3/माह: पूरा PDF, बजट मेन्यू, घर) की तुलना करें। सत्यापित विशेषज्ञों के लिए Pro एक अलग सदस्यता है।',
    premFeats: [{ t: '✅ ईमेल कोड वाला खाता, बिना पासवर्ड' }, { f: 'sync', t: '✅ योजना और इतिहास सभी डिवाइस पर' }, { f: 'household', t: '✅ घर: साझा सूची और डिनर पर वोट' }],
    faqSignIn: ['भुगतान के बाद मैं खाते में कैसे जाऊँ?', 'होमपेज पर “आपका खाता” में वह ईमेल लिखें जिससे आपने भुगतान किया, और आपको 6 अंकों का कोड मिलेगा। पासवर्ड की ज़रूरत नहीं है, और Premium अपने-आप आपके खाते में दिखेगा।'],
    faqHousehold: ['घर क्या है?', 'Premium से आप एक घर बनाते हैं और साथ रहने वालों को लिंक से आमंत्रित करते हैं। वे मुफ़्त खाते से जुड़ते हैं, साझा योजना देखते हैं, खरीदारी सूची पर निशान लगाते हैं और शनिवार के डिनर पर वोट करते हैं।'],
    faqPro: ['Pro क्या है, और क्या इसमें Premium शामिल है?', 'Pro क्लाइंट के साथ काम करने वाले सत्यापित पोषण, खेल और वेलनेस विशेषज्ञों के लिए अलग सदस्यता है। इसमें Premium शामिल नहीं है। विवरण Pro पेज पर है।'],
  },
  tr: {
    metaTitle: 'Fiyatlar – Ücretsiz, Premium ve Pro | Meal-Planner.ro',
    metaDesc: 'Ücretsiz ile Premium’u karşılaştır (3 €/ay: tam PDF, bütçeli menü, ev). Doğrulanmış uzmanlar için Pro ayrı bir aboneliktir.',
    premFeats: [{ t: '✅ E-posta koduyla hesap, şifre yok' }, { f: 'sync', t: '✅ Plan ve geçmiş tüm cihazlarda' }, { f: 'household', t: '✅ Ev: ortak liste ve akşam yemeği oylaması' }],
    faqSignIn: ['Ödemeden sonra hesabıma nasıl girerim?', 'Ana sayfada “Hesabın” bölümüne ödemede kullandığın e-posta adresini yaz; 6 haneli bir kod alırsın. Şifre gerekmez, Premium hesabında otomatik olarak görünür.'],
    faqHousehold: ['Ev nedir?', 'Premium ile bir ev oluşturur ve birlikte yaşadıklarını bir bağlantıyla davet edersin. Ücretsiz bir hesapla katılırlar, ortak planı görürler, alışveriş listesini işaretlerler ve cumartesi akşam yemeği için oy verirler.'],
    faqPro: ['Pro nedir, Premium’u içerir mi?', 'Pro, danışanlarla çalışan doğrulanmış beslenme, spor ve wellness uzmanları için ayrı bir aboneliktir. Premium’u içermez. Ayrıntılar Pro sayfasında.'],
  },
  it: {
    metaTitle: 'Prezzi – Gratis, Premium e Pro | Meal-Planner.ro',
    metaDesc: 'Confronta Gratis e Premium (3 €/mese: PDF completo, menù con budget, famiglia). Pro, per professionisti verificati, è un abbonamento separato.',
    premFeats: [{ t: '✅ Account con codice via e-mail, senza password' }, { f: 'sync', t: '✅ Piano e cronologia su tutti i dispositivi' }, { f: 'household', t: '✅ Famiglia: lista condivisa e voto per la cena' }],
    faqSignIn: ['Come accedo dopo il pagamento?', 'Nella pagina principale, in «Il tuo account», scrivi l’indirizzo e-mail usato per pagare e ricevi un codice di 6 cifre. Non serve una password e Premium compare automaticamente nel tuo account.'],
    faqHousehold: ['Che cos’è la famiglia?', 'Con Premium crei una famiglia e inviti chi vive con te tramite un link. Entrano con un account gratuito, vedono il piano comune, spuntano la lista della spesa e votano la cena del sabato.'],
    faqPro: ['Che cos’è Pro e include Premium?', 'Pro è l’abbonamento separato per i professionisti verificati di nutrizione, sport e benessere che lavorano con i clienti. Non include Premium. I dettagli sono nella pagina Pro.'],
  },
  ko: {
    metaTitle: '가격 – 무료, Premium, Pro | Meal-Planner.ro',
    metaDesc: '무료와 Premium(월 3 €: 전체 PDF, 예산 메뉴, 가정)을 비교하세요. 확인된 전문가를 위한 Pro는 별도 구독입니다.',
    premFeats: [{ t: '✅ 이메일 코드 계정, 비밀번호 없음' }, { f: 'sync', t: '✅ 플랜과 기록을 모든 기기에서' }, { f: 'household', t: '✅ 가정: 공유 목록과 저녁 메뉴 투표' }],
    faqSignIn: ['결제 후 어떻게 로그인하나요?', '홈페이지의 “내 계정”에서 결제에 사용한 이메일 주소를 입력하면 6자리 코드를 받습니다. 비밀번호는 필요 없으며 Premium은 계정에 자동으로 표시됩니다.'],
    faqHousehold: ['가정이란 무엇인가요?', 'Premium으로 가정을 만들고 함께 사는 사람들을 링크로 초대할 수 있습니다. 초대받은 사람은 무료 계정으로 참여해 공동 플랜을 보고, 장보기 목록을 체크하고, 토요일 저녁 메뉴에 투표합니다.'],
    faqPro: ['Pro는 무엇이며 Premium이 포함되나요?', 'Pro는 고객과 일하는 확인된 영양·스포츠·웰니스 전문가를 위한 별도 구독이며 Premium은 포함되지 않습니다. 자세한 내용은 Pro 페이지에 있습니다.'],
  },
};

/** The lines whose switch is on (untagged lines always). */
export const onFor = (items, features) => items.filter(x => !x.f || features.has(x.f));
