// PL-016 (owner approval 2026-12-02, mockup A1): recipe detail panel inside
// the planner. "Detalii ›" opens it; the meal name keeps opening the picker.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RECIPE_SEGMENT, slug, recipePageUrl, scaleLine, panelHtml } from '../../public/js/recipe-panel.js';
import { recipes } from '../../public/js/recipe-packs/ro.js';
import { i18n } from '../../public/js/i18n.js';

const ROOT = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, ROOT), 'utf8').split('\r\n').join('\n');
const APP = read('public/js/app.js');
const CSS = read('public/css/style.css');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const t = k => i18n.ro[k];

test('"See the full recipe" points to pages that exist, in every language', async () => {
  assert.deepEqual(Object.keys(RECIPE_SEGMENT).sort(), [...LANGS].sort());
  const sample = recipes.filter((_, i) => i % 35 === 0);
  assert.ok(sample.length >= 20);
  for (const lang of LANGS) for (const r of sample) {
    const url = recipePageUrl(r, lang);
    assert.ok(fs.existsSync(new URL(`public${url}index.html`, ROOT)), `${lang} ${url}`);
  }
  assert.equal(slug('Chiles en Nogada!'), 'chiles-en-nogada');
  // review-1: budget recipes have no static pages; their ids never collide with main ids, so hasPage is false
  const budget = (await import('../../public/js/recipes-budget.js')).recipes;
  assert.ok(budget.length > 0 && budget.every(b => !recipes.some(r => r.id === b.id)));
  assert.equal(recipePageUrl({ name: {} }, 'ro'), null);
});

test('ingredient lines scale with the household; unit-less counts round up, never 0', () => {
  assert.equal(scaleLine('500 g vită', 1), '500 g vită', 'as in the recipe');
  assert.equal(scaleLine('500 g vită', 0.5, 'ro'), '250 g vită');
  assert.equal(scaleLine('1,5 kg cartofi', 2, 'ro'), '3 kg cartofi');
  assert.equal(scaleLine('0.5 kg rice', 0.5, 'en'), '0.3 kg rice');
  assert.equal(scaleLine('3 ouă', 0.25, 'ro'), '1 ouă');
  assert.equal(scaleLine('1 ceapă', 1.5, 'ro'), '2 ceapă');
  assert.equal(scaleLine('1/2 cup milk', 2, 'en'), '1/2 cup milk', 'fractions left as authored');
  assert.equal(scaleLine('sare după gust', 2, 'ro'), 'sare după gust');
  // review-1: ranges scale on both ends; mixed fractions stay as authored
  assert.equal(scaleLine('2-3 cloves garlic', 2, 'en'), '4-6 cloves garlic');
  assert.equal(scaleLine('8–10 ardei iuți', 0.5, 'ro'), '4–5 ardei iuți');
  assert.equal(scaleLine('1 1/2 cups flour', 2, 'en'), '1 1/2 cups flour');
});

test('panel content: name, chips, servings, first 4 ingredients + rest, actions, escaped', () => {
  const rec = { id: 1, name: { ro: 'Supă <b>test</b>', en: 'Test Soup' }, ingredients: { ro: ['500 g vită', '2 morcovi', '1 ceapă', 'sare', 'piper', '1 l apă'] } };
  const html = panelHtml({ rec, lang: 'ro', t, img: 'https://example.org/a.jpg', factor: 0.5, persons: 2, chipsHtml: '<span class="rmeta-chip">⏱️ 30 min</span>' });
  assert.match(html, /<h2 class="pw-rp-title" id="pw-rp-title">Supă &lt;b&gt;test&lt;\/b&gt;<\/h2>/);
  assert.match(html, /<img class="pw-rp-photo" src="https:\/\/example\.org\/a\.jpg" alt="" loading="lazy"/);
  assert.match(html, /<p class="pw-rp-serv">pentru 2 pers\.<\/p>/);
  assert.deepEqual([...html.matchAll(/<li>([^<]*)<\/li>/g)].map(m => m[1]), ['250 g vită', '1 morcovi', '1 ceapă', 'sare']);
  assert.match(html, /<p class="pw-rp-more">\+2 ingrediente<\/p>/);
  assert.match(html, /<button type="button" class="pw-rp-replace">⇄ Înlocuiește<\/button>/);
  assert.match(html, /<a class="pw-rp-full" href="\/ro\/retete\/test-soup\/" target="_blank" rel="noopener">Vezi rețeta completă ↗<\/a>/);
  assert.match(html, /<button type="button" class="pw-rp-close" aria-label="Închide">✕<\/button>/);
  const plain = panelHtml({ rec, lang: 'ro', t, img: 'http://insecure/x.jpg' });
  assert.match(plain, /pw-rp-nophoto/, 'no non-https image');
  assert.match(plain, /<p class="pw-rp-serv">ca în rețetă<\/p>/);
  // review-1: budget recipes have no generated page → no link (never a 404)
  assert.doesNotMatch(panelHtml({ rec, lang: 'ro', t, hasPage: false }), /pw-rp-full/);
});

test('app: "Detalii ›" in the feedback row opens a modal dialog; the name still opens the picker', () => {
  const tpl = APP.slice(APP.indexOf('<div class="pw-meal">'), APP.indexOf('</div>\n        </div>`;') + 30);
  const dislike = tpl.indexOf('data-act="dislike"'), detail = tpl.indexOf('class="pw-detail-link" data-act="detail"'), dbl = tpl.indexOf('class="pw-double"');
  assert.ok(dislike > 0 && detail > dislike && dbl > detail, 'order: 👎 → Detalii → 🍲');
  assert.match(tpl, /aria-controls="pw-recipe-panel">\$\{t\('pd\.details'\)\} <span aria-hidden="true">›<\/span><\/button>/);
  assert.match(APP, /if \(btn\.dataset\.act === 'detail'\) \{ cancelPwSwap\(false\); openRecipePanel\(btn\.dataset\.input, btn\); return; \} \/\/ PL-016/);
  const fn = APP.slice(APP.indexOf('async function openRecipePanel('), APP.indexOf('// ── PL-011: the planner by state'));
  assert.match(fn, /role="dialog" aria-modal="true" aria-labelledby="pw-rp-title"/);
  assert.match(fn, /if \(wrap\.hidden\) return;\n\s*if \(e\.key === 'Escape'\) \{ e\.preventDefault\(\); closeRecipePanel\(\); return; \}/);
  assert.match(fn, /e\.key === 'Tab'[\s\S]*last\.focus\(\)[\s\S]*first\.focus\(\)/, 'focus stays inside the modal (review-1)');
  assert.match(fn, /hasPage: recipesMain\.some\(r => r\.id === rec\.id\)/, 'full-recipe link only for recipes with a static page (review-1)');
  assert.match(fn, /wrap\.querySelector\('\.pw-rp-close'\)\.focus\(\)/);
  assert.match(fn, /_pwPanelReturn\.focus\(\)/, 'focus returns to "Detalii"');
  assert.match(fn, /openPwPicker\(id, 'replace'\)/, '"Înlocuiește" opens the same picker');
  assert.match(fn, /panelHtml\(\{ rec, lang: planLang\(\), t, img, factor: hhFactor\(rec\), persons: _household/);
  assert.doesNotMatch(fn, /fetch\(/, 'no network beyond the lazy image map');
});

test('CSS: side panel on desktop, bottom sheet on phones, 44px touch targets, logical properties', () => {
  const block = CSS.slice(CSS.indexOf('/* PL-016'), CSS.indexOf('/* HH-002: "Gătesc pentru'));
  assert.match(block, /\.pw-rp-backdrop\[hidden\] \{ display: none; \}/);
  assert.match(block, /@media \(max-width: 699px\) \{\n\s*\.pw-rp-backdrop \{ align-items: flex-end; \}/);
  assert.match(block, /@media \(pointer: coarse\) \{\n\s*\.pw-detail-link \{ min-height: 44px;/);
  assert.doesNotMatch(block, /margin-left|margin-right|padding-left|padding-right|\bleft:|\bright:/);
  assert.ok(read('public/css/style.min.css').includes('.pw-rp-backdrop'), 'min.css rebuilt');
});

test('strings in 14 languages', () => {
  for (const l of LANGS) for (const k of ['pd.details', 'pd.replace', 'pd.fullRecipe', 'pd.more', 'pd.close']) {
    assert.ok(typeof i18n[l]?.[k] === 'string' && i18n[l][k].trim(), `${k}.${l}`);
  }
  for (const l of LANGS) assert.ok(i18n[l]['pd.more'].includes('{n}'), `pd.more.${l}`);
});
