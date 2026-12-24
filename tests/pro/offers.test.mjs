// V3 public offers (owner approval 24.12.2026, Preview only): the homepage
// "Premium / Pro" section and the V3 pricing copy. Run: node --test tests/pro/offers.test.mjs
// The committed pages are checked in whichever shape they are: production
// (no section, pricing as before) or a V3 Preview build (section + V3 copy).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOME_OFFERS, PRICING_V3, onFor } from '../../scripts/offers-copy.mjs';
import { ACCT_STRINGS } from '../../public/js/account-strings.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const PRICING = { ro: 'premium', en: 'pricing', es: 'precios', fr: 'tarifs', de: 'preise', pt: 'precos', ru: 'tseny', ar: 'asaar', zh: 'jiage', ja: 'pricing', hi: 'pricing', tr: 'fiyatlar', it: 'prezzi', ko: 'pricing' };
// CRLF-normalised: Windows checkouts (core.autocrlf) must give the same result.
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const V3_BUILD = read('public/ro/index.html').includes('data-acct-root');
const HOMEPAGES = [...LANGS.map(lc => [lc, `public/${lc}/index.html`]), ['ro', 'public/index.html']];

function shape(v, p = '') {
  if (typeof v === 'string') return [[p, v]];
  if (Array.isArray(v)) return v.flatMap((x, i) => shape(x, `${p}[${i}]`));
  return Object.keys(v).flatMap(k => shape(v[k], p ? `${p}.${k}` : k));
}
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

test('both copy tables exist in all 14 languages with the Romanian shape and the same feature tags', () => {
  for (const table of [HOME_OFFERS, PRICING_V3]) {
    assert.deepEqual(Object.keys(table).sort(), [...LANGS].sort());
    const ref = shape(table.ro).map(([k]) => k);
    for (const lc of LANGS) {
      const s = shape(table[lc]);
      assert.deepEqual(s.map(([k]) => k), ref, `${lc}: keys differ from ro`);
      for (const [k, v] of s) assert.ok(v.trim(), `${lc}.${k} empty`);
    }
    for (const lc of LANGS) {
      const tags = x => JSON.stringify(shape(x).filter(([k]) => /\.f$/.test(k)));
      assert.equal(tags(table[lc]), tags(table.ro), `${lc}: feature tags differ`);
    }
  }
});

test('the copy only advertises what Preview has: no allergens, no Pro price, Pro never includes Premium', () => {
  for (const lc of LANGS) {
    const all = JSON.stringify([HOME_OFFERS[lc], PRICING_V3[lc]]);
    assert.doesNotMatch(all, /alerg|allerg|alérg|Allerg|аллерг|حساسي|过敏|アレルギ|एलर्ज|alerj|알레르기/i, `${lc}: allergens are not launched`);
    const pro = JSON.stringify(HOME_OFFERS[lc].pro);
    assert.doesNotMatch(pro, /[€$£¥₹]|\b(EUR|USD|GBP|RON|lei)\b/, `${lc}: no Pro price exists yet`);
    assert.match(HOME_OFFERS[lc].pro.note, /Premium/, `${lc}: "does not include Premium" note`);
    assert.match(PRICING_V3[lc].faqPro[1], /Premium/, `${lc}: Pro FAQ answers the Premium question`);
  }
  // Untagged Premium lines (always shown) are the ones that exist without extra switches.
  assert.deepEqual(HOME_OFFERS.ro.premium.feats.map(x => x.f || null), [null, 'household', 'sync', null]);
});

test('the sign-in answer names the real account box title in every language', () => {
  for (const lc of LANGS) {
    assert.ok(PRICING_V3[lc].faqSignIn[1].includes(ACCT_STRINGS[lc].title), `${lc}: "${ACCT_STRINGS[lc].title}" missing from the sign-in answer`);
    assert.match(PRICING_V3[lc].faqSignIn[1], /6/, `${lc}: 6-digit code`);
  }
});

test('onFor keeps untagged lines and the lines whose switch is on', () => {
  const items = [{ t: 'a' }, { f: 'sync', t: 'b' }, { f: 'household', t: 'c' }];
  assert.deepEqual(onFor(items, new Set()).map(x => x.t), ['a']);
  assert.deepEqual(onFor(items, new Set(['sync'])).map(x => x.t), ['a', 'b']);
  assert.deepEqual(onFor(items, new Set(['sync', 'household'])).map(x => x.t), ['a', 'b', 'c']);
});

test('homepages: the offers section exists only in a V3 build, once, between the planner and the account box', () => {
  for (const [lc, rel] of HOMEPAGES) {
    const html = read(rel);
    const n = (html.match(/<!-- V3:offers:start -->/g) || []).length;
    if (!V3_BUILD) {
      assert.equal(n, 0, `${rel}: offers in a production build`);
      assert.doesNotMatch(html, /offers\.css|id="hp-offers"/, rel);
      continue;
    }
    assert.equal(n, 1, `${rel}: one offers block`);
    const t = HOME_OFFERS[lc];
    const sec = html.slice(html.indexOf('<!-- V3:offers:start -->'), html.indexOf('<!-- V3:offers:end -->'));
    assert.ok(html.indexOf('class="export-section') < html.indexOf('id="hp-offers"'), `${rel}: section must follow the planner`);
    assert.ok(html.indexOf('id="hp-offers"') < html.indexOf('id="access-card"'), `${rel}: section must precede the account box`);
    assert.match(sec, new RegExp(`href="/${lc}/${PRICING[lc]}/"`), `${rel}: Premium CTA`);
    assert.match(sec, new RegExp(`href="/${lc}/pro/"`), `${rel}: Pro CTA`);
    assert.ok(sec.includes(esc(t.premium.cta)) && sec.includes(esc(t.pro.cta)), `${rel}: CTA labels`);
    assert.ok(sec.includes(esc(t.pro.note)), `${rel}: "not Premium" note`);
    assert.match(sec, /<h2 id="hp-offers-title"/, rel);
    assert.match(sec, new RegExp(`id="hp-offers" data-lang="${lc}"`), `${rel}: section language for app.js`);
    assert.ok(fs.existsSync(path.join(ROOT, 'public', lc, PRICING[lc], 'index.html')) && fs.existsSync(path.join(ROOT, 'public', lc, 'pro', 'index.html')), `${lc}: CTA targets exist`);
  }
});

test('pricing pages: V3 copy and FAQ schema only in a V3 build, and the schema matches the visible FAQ', () => {
  for (const lc of LANGS) {
    const html = read(`public/${lc}/${PRICING[lc]}/index.html`);
    const v3 = PRICING_V3[lc];
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
    const faq = blocks.find(b => b['@type'] === 'FAQPage');
    if (!V3_BUILD) {
      assert.equal(faq, undefined, `${lc}: FAQ schema in a production build`);
      assert.ok(!html.includes(esc(v3.faqSignIn[0])), `${lc}: V3 FAQ in a production build`);
      assert.match(html, /id="emailInput"/, `${lc}: production keeps the email unlock box`);
      continue;
    }
    assert.ok(faq, `${lc}: FAQ schema`);
    const visible = [...html.matchAll(/<dt>([\s\S]*?)<\/dt>/g)].map(m => m[1]);
    assert.deepEqual(faq.mainEntity.map(q => esc(q.name)), visible, `${lc}: schema = visible questions`);
    assert.ok(visible.includes(esc(v3.faqSignIn[0])), `${lc}: sign-in question`);
    assert.doesNotMatch(html, /id="emailInput"/, `${lc}: the old email unlock box is gone in V3`);
    assert.ok(html.includes(`<title>${esc(v3.metaTitle)}</title>`), `${lc}: V3 title`);
  }
});

test('the generator writes the offers only through the V3 switch, and app.js yields to them', () => {
  const gen = read('scripts/generate-content.mjs');
  assert.match(gen, /injectOffers\(path\.join\(PUBLIC, lc_code, 'index\.html'\), lc_code, V3_PUBLIC\)/);
  assert.match(gen, /injectOffers\(path\.join\(PUBLIC, 'index\.html'\), 'ro', V3_PUBLIC\)/);
  assert.match(gen, /const v3 = V3_PUBLIC \? PRICING_V3\[lc_code\] : null;/);
  const app = read('public/js/app.js');
  assert.match(app, /function renderPremiumPreview\(\) \{\n[\s\S]{0,400}document\.getElementById\('hp-offers'\)[\s\S]{0,120}getAttribute\('data-lang'\) === lang/, 'a language switch on / must not leave a section in the old language');
  assert.match(gen, /const v3Meta = v3 && PRO_OFFERED && BUILD_FEATURES\.has\('household'\);/, 'meta names the household only when it is on');
  assert.match(app, /\|\| document\.getElementById\('hp-offers'\)/, 'premium_viewed still observes something');
});
