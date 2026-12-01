// SF-009 review-1 repair — cross-locale allergen agreement.
// A locale that names an allergen where the English line has no signal must
// block an ABSENT decision for that allergen (review-1 reproduction below).
import test from 'node:test';
import assert from 'node:assert/strict';
import { recipes } from '../../public/js/recipes.js';
import { preclassifyAllergens, EU14_ALLERGENS } from '../../public/js/diet-filter.js';
import { LEXICON, localeHits, localeHit } from '../../scripts/allergens/locale-lexicon.mjs';
import { LOCALES, ingredientsHash, localeConsistency, preclassifyRecipe, validateVerifications } from '../../scripts/allergens/lib.mjs';

const OTHERS = LOCALES.filter(lc => lc !== 'en');

test('lexicon covers every EU-14 allergen in all 13 non-English locales', () => {
  assert.deepEqual(Object.keys(LEXICON).sort(), [...EU14_ALLERGENS].sort());
  for (const id of EU14_ALLERGENS) for (const lc of OTHERS) assert.ok(LEXICON[id][lc]?.length, `${id}.${lc}`);
});

test('review-1 reproduction: DE "Butter" / FR "oeufs" where EN says "olive oil" ⇒ conflict, ABSENT excluded', () => {
  const ing = Object.fromEntries(LOCALES.map(lc => [lc, ['200 g rice', '2 tbsp olive oil']]));
  ing.de = ['200 g Reis', '30 g Butter'];
  ing.fr = ['200 g de riz', '2 oeufs'];
  const recipe = { id: 77, ingredients: ing };
  const r = { key: 'main:77', set: 'main', id: 77, main: true, hash: ingredientsHash(recipe), pre: preclassifyRecipe(recipe), consistency: localeConsistency(recipe) };
  assert.deepEqual(r.consistency.conflicts.milk, [{ lc: 'de', line: 2, term: 'butter' }]);
  assert.equal(r.consistency.conflicts.eggs[0].lc, 'fr');
  const dec = allergen => ({ recipe: r.key, allergen, decision: 'ABSENT', sourceType: 'annex-ii-definition', sourceRef: 'Reg. (EU) 1169/2011 Annex II',
    reviewer: 'owner', reviewedAt: '2026-11-28', ingredientsHash: r.hash, _line: 1 });
  const v = validateVerifications([dec('milk'), dec('eggs'), dec('fish')],
    { recipes: new Map([[r.key, r]]), policy: { reviewers: ['owner'], secondReviewerForAbsent: false, acceptedSourceTypes: ['annex-ii-definition'] }, now: new Date('2026-11-28T12:00:00Z') });
  assert.deepEqual(v.excluded.map(e => e.allergen).sort(), ['eggs', 'milk']);
  assert.match(v.excluded.find(e => e.allergen === 'milk').why, /locale-conflict: de line 2 "butter"/);
  assert.deepEqual(v.valid.map(e => e.allergen), ['fish'], 'an allergen no locale names can still be decided');
});

test('per-locale detection probes, incl. compounds, clitics and untranslated English', () => {
  const yes = [
    ['milk', 'de', '300ml Schlagsahne'], ['gluten', 'de', 'Feines Meersalz für das Nudelwasser'], ['fish', 'de', '600 g Weißfischfilets'],
    ['eggs', 'ar', 'بيضتان'], ['milk', 'ar', 'بالزبدة'], ['crustaceans', 'ro', '200g creveți cruzi'], ['milk', 'ru', '300мл жирных сливок'],
    ['molluscs', 'hi', '1 बड़ा चम्मच oyster sauce'], ['fish', 'hi', '4 cod या haddock फ़िलेट'], ['celery', 'zh', '块根芹1块'],
    ['peanuts', 'pt', '60 g de amendoins crus'], ['sesame', 'tr', '2 yemek kaşığı tahin'], ['soybeans', 'ja', '醤油 大さじ2'],
    ['nuts', 'it', '50 g di mandorle'], ['mustard', 'fr', '1 c. à café de moutarde de Dijon'], ['lupin', 'pt', 'tremoços'],
  ];
  for (const [id, lc, line] of yes) assert.ok(localeHit(id, lc, line), `${id}/${lc}: ${line}`);
});

test('masks and boundaries: look-alikes that are not the allergen do not hit', () => {
  const no = [
    ['milk', 'fr', '400 ml de lait de coco'], ['milk', 'ru', '400мл кокосового молока'], ['milk', 'de', '400 ml Kokosmilch'], ['milk', 'tr', '200 ml hindistancevizi sütü'],
    ['milk', 'ru', '4 сливовидных помидора'], ['nuts', 'es', 'una pizca de nuez moscada'], ['nuts', 'ru', 'щепотка мускатного ореха'], ['nuts', 'ar', 'جوز الطيب مبروش'],
    ['nuts', 'it', '30 g di pinoli'], ['nuts', 'fr', '200 ml de lait de noix de coco'], ['gluten', 'es', '1 cda de pasta de jengibre'], ['gluten', 'it', 'patate a pasta soda'],
    ['gluten', 'de', '2 Zwiebeln, halbiert'], ['gluten', 'ar', '1 بصلة كبيرة'], ['eggs', 'ar', 'فلفل أبيض'], ['mustard', 'hi', 'डीप-फ्राई के लिए तेल'],
    ['gluten', 'ja', 'フライパンに油'], ['mustard', 'ja', '赤唐辛子（粉）'], ['soybeans', 'ko', '말린 검은 콩 400g'], ['soybeans', 'it', '100g di germogli di soia'],
    ['crustaceans', 'ja', '細かに刻む'], ['eggs', 'fr', '1 poivron jaune'],
  ];
  for (const [id, lc, line] of no) assert.equal(localeHit(id, lc, line), null, `${id}/${lc}: ${line} → ${localeHit(id, lc, line)}`);
});

// Recall on the corpus: English lines the SF-004 rules mark CONFIRMED for an
// allergen, and how often the aligned locale line is detected too. A drop
// means a lexicon regression (floors set below the 2026-11-28 measurement).
test('recall per allergen × locale on the corpus stays above the floors', () => {
  const hit = {};
  for (const r of recipes) {
    const en = r.ingredients.en;
    for (let i = 0; i < en.length; i++) {
      const s = preclassifyAllergens({ ingredients: { en: [en[i]] } }).allergens;
      for (const lc of OTHERS) {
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
  const low = [];
  const perAllergen = {};
  for (const [k, [a, b]] of Object.entries(hit)) {
    const pct = (100 * a) / b;
    if (b >= 10 && pct < 70) low.push(`${k} ${pct.toFixed(0)}% (${a}/${b})`);
    const id = k.split('|')[0];
    perAllergen[id] = perAllergen[id] || [0, 0];
    perAllergen[id][0] += a; perAllergen[id][1] += b;
  }
  assert.deepEqual(low, [], 'pairs below 70%');
  for (const [id, [a, b]] of Object.entries(perAllergen)) assert.ok((100 * a) / b >= 85, `${id} overall ${((100 * a) / b).toFixed(0)}% < 85%`);
});
