// SF-003 — recorded diet-label decisions (2026-10-15), used by the audit, the
// review report and the regression tests. Rules (IMPLEMENTATION_BACKLOG SF-003):
//   - a label needs positive evidence; unknown ⇒ not vegetarian;
//   - optional / alternative animal ingredients: the label stays only if the
//     option is explicit in that ingredient line in ALL 14 locales (checked by
//     tests/planner/vegetarian-filter.test.mjs with LOCALE_MARKERS);
//   - unspecified stock / bouillon or a compound product commonly made with
//     meat, fish or lard ⇒ unknown ⇒ label removed;
//   - method text, every locale (owner rule after review round 2): a sentence
//     that tells the reader to ADD or SERVE a meat/fish item — even through a
//     mistranslation such as tr "et suyu" (meat stock) — removes the label; a
//     mistranslated noun that only DESCRIBES the pot's own liquid stays a
//     translation gap when that locale's ingredient line states the
//     vegetarian liquid (METHOD_NOTES 161).

// Labels removed in SF-003, with the evidence.
export const REMOVED = Object.freeze({
  // the 16 wrong vegetarian labels (SF-001)
  43: 'whole carp or sea bass', 91: 'smoked haddock', 211: 'Thai fish sauce + dried shrimp', 267: 'powdered gelatin',
  285: 'bonito flakes (katsuobushi)', 392: 'warm beef broth', 418: 'Swedish sprat fillets', 427: 'barramundi fillets',
  459: 'Burgundy snails', 470: 'unagi (freshwater eel)', 543: 'jamón ibérico garnish', 560: 'flank steak',
  564: 'sirloin steaks', 603: 'whole guinea pig', 607: 'cow foot + bouillon + dried crayfish', 626: 'caviar for serving',
  // unknown compound ingredient (conservative rule), found while verifying one by one
  70: 'canned refried beans (often made with lard); also wrongly vegan: queso / mozzarella',
  147: 'served with an unspecified West African soup (light/palmnut/groundnut/egusi — usually meat or fish)',
  365: 'curry sauce for serving, unspecified',
  382: 'sambal for serving, unspecified (commonly contains shrimp paste)',
  401: '1 bouillon cube, unspecified',
  634: 'shortcrust pastry, fat unspecified (traditional British shortcrust may use lard)',
  646: 'shortcrust pastry base, fat unspecified',
  652: 'shortcrust pastry, fat unspecified',
  673: 'raw tart base, fat unspecified',
  // found in METHOD texts during review round 1 (ingredients alone were not enough)
  506: 'method: serve with shredded chicken and sambal goreng krecek (beef skin), all locales',
  324: 'method: "SERVE: add capers, olives, tuna …" — tuna is not optional in the method (all locales)',
  14: 'tr method pours "et suyu" (meat broth) — the vegetable alternative is lost in that locale; also sour cream to serve',
  315: 'tr method: "suyu veya et suyunu ekleyin" (water or MEAT broth) — vegetable broth lost in tr',
  377: 'tr method: "suyu veya et suyunu" (water or MEAT broth) — vegetable broth lost in tr',
  132: 'method: "fried egg on top, smoked ham, or Bratwurst" — ja turns the ham/Bratwurst into an accompaniment (や), not an alternative',
  // review round 2 (2026-10-15)
  611: 'tr method: served "üzerine biraz lezzetli et suyu gezdirilerek" (drizzled with a little tasty MEAT stock) — an instruction to serve with meat stock; same rule as 14, 315, 377 (vegan + vegetarian removed)',
});

// Vegan label removed, vegetarian kept.
export const VEGAN_REMOVED = Object.freeze({
  42: 'Gruyère + Emmental',
  12: 'method melts ghee with no oil alternative (ro/es/fr/tr/hi); vegetarian kept',
  197: 'method: served with a bowl of thick yoghurt; vegetarian kept',
});

// Labels kept under the optional/alternative rule.
// `en` finds the ingredient line, which is index-aligned across the 14 locales.
export const ACCEPTED = Object.freeze({
  549: { label: 'vegetarian', rule: 'oil-option', en: /oil or fat/i, reason: 'oil OR fat for deep-frying — oil named in every locale' },
  467: { label: 'vegan', rule: 'optional', en: /mayonnaise \(optional/i, reason: 'mayonnaise, optional' },
});

// Method-text mentions reviewed and judged harmless (the label stays). `allow`
// matches the vocabulary term the method scan reports; tests fail on any other
// mention, so a new one must be reviewed before it can pass.
export const METHOD_NOTES = Object.freeze({
  130: { allow: /^(fish|pește|pescado|poisson|fisch|pesce|peixe|рыб\S*|balık\S*|鱼|魚|생선|मछल\S*|سمك مشوي)$/i, note: 'side dish: "serve immediately alongside curry, sambols or grilled fish" — accompaniments, not part of the rice (all locales)' },
  161: { allow: /^et suy/i, note: 'tr uses "et suyu" only to DESCRIBE the soup\'s own liquid ("gives a cleaner-tasting broth", "the broth should reduce by half"); it never tells the reader to add meat stock, and the tr ingredient line says "1,5 L su (veya sebze suyu)" — translation gap, label kept (rule in the header)' },
  549: { allow: /^(चर्बी)$/, note: 'hi method repeats the ingredient line\'s "oil or fat" for frying (तेल या चर्बी) — the accepted oil option' },
  705: { allow: /^(meat|carne|viande|fleisch\S*|мяс\S*|et|dana\S*|kuzu\S*|고기|اللحم|لحم|मांस|肉)$/i, note: 'serving suggestion: "as an appetizer or alongside a grilled meat main course" — a different dish' },
});

// SF-005 (2026-11-21) — labels kept on positive evidence, pinned by
// tests/planner/vegetarian-filter.test.mjs: each test fails if a piece of the
// evidence below changes, so the decision is re-reviewed instead of silently
// going stale.
export const KEPT_WITH_EVIDENCE = Object.freeze({
  // 161 Fasolada — why the vegetarian label stays despite tr "et suyu".
  161: {
    label: 'vegetarian',
    evidence: {
      trIngredient: /1,5 L su \(veya sebze suyu\)/,                 // the tr ingredient line names water OR vegetable stock
      trMethodDescriptive: [/daha temiz tatlı bir et suyu verir/, /et suyu yaklaşık yarıya inmeli/], // the only two "et suyu" uses
      trMethodNoInstruction: /et suyu(?:nu)? (?:ekle|dök|ilave|gezdir)/i, // must NOT appear: an instruction to add/pour meat stock
    },
    justification: 'tr uses "et suyu" only to DESCRIBE the soup\'s own cooking liquid ("gives a cleaner-tasting broth"; "the broth should reduce by half") — never as an instruction to add meat stock (contrast 611, where the method pours "et suyu" over the dish). The tr ingredient line says "1,5 L su (veya sebze suyu)" (water or vegetable stock). Translation gap (TRANSLATION_GAPS), label kept.',
  },
  // es "manteca" — investigated without assuming butter or lard (SF-005 AC7).
  561: {
    label: 'vegetarian',
    evidence: { esLine: /2 cdas de manteca/, enLine: /^2 tbsp butter$/ },
    justification: 'Humita (Argentina). es "2 cdas de manteca"; EN "2 tbsp butter"; all 12 other locales say butter (unt, beurre, Butter, manteiga, burro, сливочное масло, tereyağı, زبدة, 黄油, バター, 버터, मक्खन); the es method cooks the base "en manteca" where EN says "in butter". In Argentine/Uruguayan Spanish "manteca" is the everyday word for butter (lard is "grasa"). Consistent positive evidence for a vegetarian fat → label kept; "manteca" not added to any vocabulary list (its meaning is regional, no context rule could decide it).',
  },
  563: {
    label: 'vegetarian',
    evidence: { esLine: /3 cdas de manteca derretida/, enLine: /^3 tbsp melted butter/ },
    justification: 'Crepes with Dulce de Leche (Argentina). es "3 cdas de manteca derretida"; EN "3 tbsp melted butter"; all 12 other locales say butter; es method "la manteca derretida" = EN "melted butter". Same River Plate usage as 561 → label kept.',
  },
});
// The 13 locales checked for a butter word on the "manteca" line of 561/563.
export const BUTTER_WORDS = Object.freeze({
  en: /butter/i, ro: /\bunt\b/i, fr: /beurre/i, de: /butter/i, pt: /manteiga/i, it: /burro/i, ru: /сливочн|масл/i, tr: /tereyağ/i,
  ar: /زبدة/, zh: /黄油/, ja: /バター/, ko: /버터/, hi: /मक्खन/,
});

// Recorded for completeness (owner asked about it in AC4).
export const NOT_LABELLED = Object.freeze({
  624: 'Cornbread — "lard or oil": never labelled (the old regex caught lard) and not added now; it would qualify under the oil-option rule if the owner wants a label after review',
});

// Translation gaps found while reviewing (follow-up I18N task).
export const TRANSLATION_GAPS = Object.freeze([
  '14 Borscht tr method: "et suyu" (meat broth) instead of beef-or-vegetable broth',
  '161 Fasolada tr method: "et suyu" for the bean cooking liquid',
  '315 Locro de Papa tr method: "et suyu" for vegetable broth',
  '377 Misir Wat tr method: "et suyu" for vegetable broth',
  '611 Mahshi tr method: "et suyu" (meat stock) drizzled over the dish instead of the tomato cooking liquid — label removed',
  '132 Rösti ja method: ham/Bratwurst presented as accompaniment (や) instead of an alternative to the egg',
]);

// What "explicit" means per locale for each rule.
export const LOCALE_MARKERS = Object.freeze({
  alternative: { ro: /\bsau\b/i, en: /\bor\b/i, es: /\bo\b/i, fr: /\bou\b/i, de: /\boder\b/i, pt: /\bou\b/i, ru: /или/i,
    ar: /أو/, zh: /或/, ja: /または/, hi: /या/, tr: /\bveya\b|\bya da\b/i, it: /\bo\b/i, ko: /또는/ },
  'oil-option': { ro: /ulei/i, en: /\boil\b/i, es: /aceite/i, fr: /huile/i, de: /öl/i, pt: /óleo/i, ru: /масло/i,
    ar: /زيت/, zh: /油/, ja: /油/, hi: /तेल/, tr: /yağ/i, it: /olio/i, ko: /오일|기름/ },
  optional: { ro: /opțional/i, en: /optional/i, es: /opcional/i, fr: /facultatif/i, de: /optional/i, pt: /opcional/i,
    ru: /по желанию/i, ar: /اختياري/, zh: /可选/, ja: /お好みで/, hi: /वैकल्पिक/, tr: /isteğe bağlı/i, it: /facoltativ/i, ko: /선택/ },
  'named-vegetable': { ro: /roșii/i, en: /tomato/i, es: /tomate/i, fr: /tomate/i, de: /tomaten/i, pt: /tomate/i, ru: /томат/i,
    ar: /طماطم/, zh: /番茄/, ja: /トマト/, hi: /टमाटर/, tr: /domates/i, it: /pomodor/i, ko: /토마토/ },
});

// Owner decision pending (recorded, not decided by the factory): hard cheeses
// whose protected recipes require animal rennet (Parmigiano Reggiano, Pecorino
// Romano, Grana Padano) and traditional Alpine cheeses usually made with it.
// The common lacto-ovo convention is applied meanwhile (cheese = vegetarian).
export const RENNET_POLICY_PENDING = Object.freeze([42, 96, 132, 203, 266, 272, 304, 391, 416, 431]);
