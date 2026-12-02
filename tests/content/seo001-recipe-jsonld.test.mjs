// SEO-001 (owner 2026-12-02, Search Console "Recipes → Improve item appearance"):
// HowToStep name + url (#step-N anchors on the page) and recipeIngredient lines
// short enough for Google. Only structured-data views of content already on the
// page: no per-step images/videos, no ratings (real ratings only, RT-001/002).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LD_INGR_MAX, splitLongIngredients, stepName, howToSteps } from '../../scripts/lib/recipe-jsonld.mjs';

const ROOT = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, ROOT), 'utf8');
const ldOf = html => JSON.parse(html.match(/<script type="application\/ld\+json">(\{"@context":"https:\/\/schema\.org","@type":"Recipe"[\s\S]*?)<\/script>/)[1]);

test('long packed lines split into separate ingredients; normal lines untouched', () => {
  const normal = ['500 g vită', '1,5 kg cartofi', '2 linguri ulei (sau unt)'];
  assert.deepEqual(splitLongIngredients(normal), normal, 'nothing changes under the limit, "1,5" is not a separator');
  const plus = '1 tsp ground cumin + 1 tsp ground ginger + 1 tsp ground coriander (optional, freshly ground) + 0.5 tsp ground cinnamon + 0.5 tsp turmeric + 0.25 tsp cayenne pepper + 1 tsp sweet paprika + a pinch of saffron threads';
  assert.ok(plus.length > LD_INGR_MAX);
  assert.deepEqual(splitLongIngredients([plus]).slice(0, 3), ['1 tsp ground cumin', '1 tsp ground ginger', '1 tsp ground coriander (optional, freshly ground)'], 'commas inside parentheses stay');
  const header = 'Pentru sosul de bază: 800 g roșii coapte (sau o cutie mare de roșii tocate), 60 g caju crud, 1 ceapă mare în sferturi, 4 căței de usturoi, 2 linguri ulei, 1 linguriță zahăr, 1 linguriță sare, 1 frunză de dafin și 250 ml apă';
  const h = splitLongIngredients([header]);
  assert.equal(h[0], '800 g roșii coapte (sau o cutie mare de roșii tocate)', 'header "Pentru …:" dropped');
  assert.ok(h.length >= 8 && h.every(x => x.length <= LD_INGR_MAX));
});

test('step name = first phrase, short; url = the page anchor', () => {
  assert.equal(stepName('Preheat the oven to 200°C. Then bake for 20 minutes.'), 'Preheat the oven to 200°C');
  const long = stepName('Încălziți uleiul într-o tigaie mare la foc mediu și adăugați ceapa tocată mărunt, amestecând des timp de 8 minute');
  assert.ok(long.length <= 71 && long.endsWith('…') && !/[,;:]…$/.test(long));
  assert.equal(stepName('将锅烧热，加入油和葱姜蒜爆香，然后加入肉片翻炒至变色，再加入酱油和糖继续翻炒均匀直到入味为止'), '将锅烧热');
  assert.deepEqual(howToSteps(['Mix. Now.', 'Bake.'], 'https://meal-planner.ro/en/recipes/x/'), [
    { '@type': 'HowToStep', name: 'Mix', text: 'Mix. Now.', url: 'https://meal-planner.ro/en/recipes/x/#step-1' },
    { '@type': 'HowToStep', name: 'Bake', text: 'Bake.', url: 'https://meal-planner.ro/en/recipes/x/#step-2' },
  ]);
});

test('generated pages: every step has name + url pointing to an existing #step-N; no ingredient over 250 chars', () => {
  const pages = [];
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = `${d}/${e.name}`; if (e.isDirectory()) walk(p); else if (e.name === 'index.html') pages.push(p); } };
  for (const dir of ['public/en/recipes', 'public/ro/retete', 'public/zh/shipu', 'public/ar/wasafat', 'public/es/recetas', 'public/fr/recettes', 'public/it/ricette', 'public/pt/receitas']) walk(new URL(dir, ROOT).pathname.replace(/^\/([A-Z]:)/, '$1'));
  let checked = 0, longest = 0;
  for (const p of pages) {
    const html = fs.readFileSync(p, 'utf8');
    if (!html.includes('"@type":"Recipe"')) continue;
    const ld = ldOf(html);
    checked++;
    for (const s of ld.recipeIngredient) longest = Math.max(longest, s.length);
    ld.recipeInstructions.forEach((st, i) => {
      assert.ok(st.name && st.name.length <= 71, `${p} step ${i + 1} name`);
      assert.ok(st.url.endsWith(`#step-${i + 1}`) && st.url.startsWith('https://meal-planner.ro/'), `${p} step ${i + 1} url`);
      assert.ok(html.includes(`<li id="step-${i + 1}">`), `${p} anchor step-${i + 1}`);
    });
  }
  assert.ok(checked > 5000, `checked ${checked} recipe pages`);
  assert.ok(longest <= 250, `longest JSON-LD ingredient ${longest}`);
});

test('nothing invented: no per-step image/video, no aggregateRating in the JSON-LD builder', () => {
  const gen = read('scripts/generate-content.mjs');
  assert.match(gen, /"recipeIngredient":splitLongIngredients\(ingr\)/);
  assert.match(gen, /"recipeInstructions":howToSteps\(steps, pageUrl\)/);
  assert.doesNotMatch(gen, /"aggregateRating"|"video"\s*:/);
  assert.match(gen, /<li id="step-\$\{i\+1\}"><span class="step-num">/);
});
