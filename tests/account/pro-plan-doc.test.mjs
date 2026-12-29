// The finished weekly menu (/cont/plan/): what the client gets on screen and as PDF.
//   node --test tests/account/pro-plan-doc.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DOC_LANGS, DOC_STRINGS, docT } from '../../public/js/pro-plan-doc-strings.js';
import { renderDoc, recipeFromPage, shoppingFor } from '../../public/js/pro-plan-doc.js';
import { planDocHref } from '../../public/js/pro-dash-core.js';
import { clientSteps, renderPro } from '../../public/js/pro-dash.js';
import { recipeHref } from '../../public/js/dashboard-core.js';
import { DEMO_WEEK, demoMeals } from '../../scripts/dev/pro-week-demo.mjs';

const ROOT = new URL('../../', import.meta.url);
const WEEK = '2026-12-28';
async function model(L, over = {}) {
  const { recipes } = await import(`../../public/js/recipe-packs/${L}.js`);
  const meals = demoMeals(recipes, L), pages = {};
  for (const id of Object.values(DEMO_WEEK)) pages[String(id)] = recipeFromPage(readFileSync(new URL(`public${recipeHref(recipes.find(r => r.id === id), L)}index.html`, ROOT), 'utf8'));
  return { L, state: 'ok', week: WEEK, meals, corpus: recipes, pages, client: 'Client <b>X</b>', targets: { kcal: 780, protein: 55 }, pro: { full_name: 'Specialist <i>Y</i>', profession: 'nutritionist' }, ...over };
}

test('every text exists in all 14 languages and is translated', () => {
  assert.equal(DOC_LANGS.length, 14);
  const keys = Object.keys(DOC_STRINGS.en).sort();
  for (const L of DOC_LANGS) {
    assert.deepEqual(Object.keys(DOC_STRINGS[L]).sort(), keys, L);
    for (const k of keys) {
      assert.ok(DOC_STRINGS[L][k].trim(), `${L}.${k}`);
      assert.deepEqual((DOC_STRINGS[L][k].match(/\{\w+\}/g) || []).sort(), (DOC_STRINGS.en[k].match(/\{\w+\}/g) || []).sort(), `${L}.${k} placeholders`);
      if (L !== 'en' && DOC_STRINGS.en[k].length > 14) assert.notEqual(DOC_STRINGS[L][k], DOC_STRINGS.en[k], `${L}.${k} is still English`);
    }
  }
});

test('the whole week in 14 languages: 7 days, 14 meals with ingredients and steps, a shopping list without English sizes', async () => {
  for (const L of DOC_LANGS) {
    const m = await model(L), html = renderDoc(m);
    assert.equal((html.match(/class="doc-day"/g) || []).length, 7, L);
    assert.equal((html.match(/class="doc-meal"/g) || []).length, 14, L);
    assert.equal((html.match(/<ol><li><span dir="auto">/g) || []).length, 14, `${L}: steps of every meal`);
    assert.ok(!html.includes(docT(L, 'noRecipe')), L);
    assert.ok(!/undefined|NaN|\[object|\{\w+\}/.test(html), L);
    const { groups } = shoppingFor(m);
    assert.ok(groups.length >= 4, L);
    for (const i of groups.flatMap(g => g.items)) assert.ok(!/large|medium|small|whole|big/.test(i.qty || ''), `${L}: ${i.name} ${i.qty}`);
  }
});

test('names are escaped; a draft says so and the published plan does not', async () => {
  const html = renderDoc(await model('ro'));
  assert.ok(html.includes('Client &lt;b&gt;X') && html.includes('Specialist &lt;i&gt;Y') && !html.includes('<i>Y'));
  assert.ok(!html.includes('doc-draft'));
  assert.ok(renderDoc(await model('ro', { draft: true })).includes(docT('ro', 'draft')));
});

test('missing steps are said, never hidden; no page and no plan have their own message', async () => {
  const html = renderDoc(await model('ro', { pages: {} }));
  assert.equal(html.split(docT('ro', 'noRecipe')).length - 1, 14);
  assert.equal(recipeFromPage('<p>nothing</p>'), null);
  assert.equal(recipeFromPage('<script type="application/ld+json">{broken</script>'), null);
  const empty = renderDoc({ L: 'ro', state: 'empty', week: WEEK });
  assert.ok(empty.includes(docT('ro', 'empty')) && !empty.includes('data-doc-print'));
});

test('one serving on the list: a 4-serving recipe counts a quarter', () => {
  const m = { L: 'en', meals: { d1l: { ref: '1' } }, corpus: [{ id: 1, servings: 4, ingredients: { en: ['400g chicken breast'] } }] };
  assert.equal(shoppingFor(m).groups[0].items[0].qty, '100 g');
});

test('the link carries the week and the view; the page stays out of search engines', () => {
  assert.equal(planDocHref('ro', { id: 'a b', week: WEEK }), `/cont/plan/?lang=ro&id=a%20b&week=${WEEK}`);
  assert.ok(planDocHref('ro', { id: 'x', week: WEEK, pro: true }).endsWith('&as=pro'));
  assert.match(readFileSync(new URL('public/cont/plan/index.html', ROOT), 'utf8'), /name="robots" content="noindex,nofollow"/);
  assert.ok(!readFileSync(new URL('public/sitemap.xml', ROOT), 'utf8').includes('/cont/plan'));
});

test('the five steps follow the real state of the client', () => {
  const pro = { profession: 'nutritionist' }, base = { categories: ['targets'], consents: ['targets'], meals: {}, targets: null };
  assert.equal(clientSteps(base, pro).done[0], true);
  assert.equal(clientSteps(base, pro).done[2], false);
  assert.equal(clientSteps({ ...base, targets: { kcal: 780 }, meals: { d1l: {} } }, pro).done[2], true);
  assert.equal(typeof renderPro, 'function');
});
