// PS-001 — shopping list: units fused into names (zh/hi) and serving
// instructions surfacing as items. Cases pinned to the EXACT recipe strings
// that produced the artifacts (recipe id in each title), plus corpus-wide
// guards over every recipe in zh and hi, plus the English unit-word bug that
// caused the zh "升" leak ("1.5 litres" was summed as a bare count "2").
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIngredient, buildShoppingFromRawIngredients } from '../../public/js/shopping-list.js';
import { recipes } from '../../public/js/recipes.js';

const one = (en, loc, lc) => {
  const items = buildShoppingFromRawIngredients([{ en, loc }], lc).flatMap(g => g.items);
  assert.equal(items.length, 1, `one item for ${loc}: ${JSON.stringify(items)}`);
  return items[0];
};

test('EN long unit words are normalized and summed (litres, tablespoons, cups…)', () => {
  assert.equal(parseIngredient('1.5 litres fish stock or water').unit, 'l');
  assert.equal(parseIngredient('2 liters stock').unit, 'l');
  assert.equal(parseIngredient('1 litre milk').unit, 'l');
  assert.equal(parseIngredient('3 tablespoons oil').unit, 'tbsp');
  assert.equal(parseIngredient('1 teaspoon salt').unit, 'tsp');
  assert.equal(parseIngredient('2 cups rice').unit, 'cup');
  assert.equal(parseIngredient('300 grams flour').unit, 'g');
  assert.equal(parseIngredient('2 kilograms potatoes').unit, 'kg');
  assert.equal(parseIngredient('250 millilitres milk').unit, 'ml');
  const items = buildShoppingFromRawIngredients(['1.5 litres fish stock or water'], 'en').flatMap(g => g.items);
  assert.deepEqual(items.map(i => [i.name, i.qty]), [['Fish stock', '1.5 L']]);
  const chicken = buildShoppingFromRawIngredients(['300 grams chicken breast', '200 g chicken breast'], 'en').flatMap(g => g.items);
  assert.equal(chicken.length, 1, JSON.stringify(chicken));
  assert.equal(chicken[0].qty, '500 g', 'grams and g are summed together');
});

test('zh: litre unit no longer fused into the name (recipe 74)', () => {
  const it = one('1.5 litres fish stock or water', '1.5升鱼汤或清水', 'zh');
  assert.equal(it.name, '鱼汤');
  assert.equal(it.qty, '1.5 L');
});

test('zh: serving instructions are not part of the item name (118, 169, 5)', () => {
  assert.equal(one('To serve: warm khobz flatbread to mop up the sauce, or steamed couscous',
    '上桌：温热的摩洛哥薄饼 khobz 用来蘸酱汁，或蒸古斯米', 'zh').name, '温热的摩洛哥薄饼 khobz');
  assert.equal(one('To serve: 320 g (1.6 cups dry) cooked jasmine rice or short-grain rice',
    '上桌：320克（1.6杯干）熟茉莉香米或短粒米', 'zh').name, '熟茉莉香米');
  assert.equal(one('wasabi and pickled ginger (gari) to serve', '山葵酱和腌姜（甘利）用于搭配', 'zh').name, '山葵酱和腌姜');
});

test('hi: serving prefix and mid-string quantities removed (149, 56, 40, 44, 152, 141)', () => {
  assert.equal(one('200 g green cabbage, finely shredded for serving',
    'परोसने के लिए 200 ग्राम हरी पत्तागोभी बारीक कटी', 'hi').name, 'हरी पत्तागोभी बारीक कटी');
  assert.notEqual(one('To serve: whipped cream, cranberry compote, lemon slice, knedliky',
    'परोसने के लिए: फेंटी हुई क्रीम, क्रैनबेरी कॉम्पोट, नींबू की स्लाइस, knedliky', 'hi').name, 'परोसने के लिए');
  assert.equal(one('1 large egg plus 150ml warm water (for dough)',
    '1 बड़ा अंडा और 150 मिली गर्म पानी (आटे के लिए)', 'hi').name, 'बड़ा अंडा');
  assert.equal(one('2 x 400 g cans crushed tomatoes', '2 × 400 ग्राम डब्बाबंद कुटे टमाटर', 'hi').name, 'डब्बाबंद कुटे टमाटर');
  assert.equal(one('600 g lamb shoulder or beef chuck with some fat, cut into 3 cm cubes',
    'कुछ चर्बी सहित 600 ग्राम मेमने का कंधा या बीफ चक, 3 सेमी क्यूब में कटा', 'hi').name, 'कुछ चर्बी सहित मेमने का कंधा');
  assert.equal(one('60 g flaked almonds and 40 g sultanas, lightly toasted in 1 tsp ghee (to scatter on top)',
    '60 ग्राम बादाम स्लाइस और 40 ग्राम सुनहरी किशमिश, 1 छोटे चम्मच घी में हल्के भुने (ऊपर से छिड़कने के लिए)', 'hi').name, 'बादाम स्लाइस');
});

// Corpus-wide guards: no zh/hi item, for any recipe, keeps a fused/embedded
// metric unit or a serving marker in its displayed name.
const BAD = {
  zh: [// litre units never start a product name; 克/千克/公斤 only when glued to a Latin word
       // ("克rigatoni") — 克 also starts transliterations (克鲁昂酱 = kroeung, 克什米尔 = Kashmir).
       ['unit fused at start', n => /^(?:毫升|公升|升)|^(?:千克|公斤|克)(?=[A-Za-z])/.test(n)],
       ['serving marker', n => /(上桌|用于搭配|搭配：|装盘：)/.test(n)]],
  hi: [['metric unit in name', n => /(^|\s)(ग्राम|किलो|किलोग्राम|मिली|लीटर)(\s|$)/.test(n)],
       ['serving marker', n => /परोसने के लिए/.test(n)]],
};
for (const lc of ['zh', 'hi']) {
  test(`corpus: no ${lc} shopping item carries a unit or serving marker in its name`, () => {
    const bad = [];
    for (const r of recipes) {
      const en = r.ingredients?.en || []; const loc = r.ingredients?.[lc] || en;
      const groups = buildShoppingFromRawIngredients(en.map((e, i) => ({ en: e, loc: loc[i] ?? e })), lc);
      for (const g of groups) for (const it of g.items) for (const [what, f] of BAD[lc]) if (f(it.name)) bad.push(`${r.id} ${what}: ${it.name}`);
    }
    assert.deepEqual(bad, []);
  });
}
