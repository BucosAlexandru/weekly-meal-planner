// V3 public Pro landing (/{lc}/pro/) and the Pro card on the pricing pages.
// Copy: scripts/pro-landing-copy.mjs. Guards what the owner's brief forbids:
// no invented price, Pro never sold as including Premium, the 14 languages
// complete and shaped alike, and the pages noindex + out of the sitemap until
// the owner launches Pro. The generated-page checks run on the committed
// output of `npm run content`, built without the `accounts` switch, i.e. the
// shape production would get: no Pro card and no Pro CTA (the account card is
// the Premium unlock box there). The Preview shape (switch on) is checked in
// the browser on Preview.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRO_COPY, PRO_LANDING_PUBLIC, PRO_PRICE } from '../../scripts/pro-landing-copy.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const PRICING = { ro: 'premium', en: 'pricing', es: 'precios', fr: 'tarifs', de: 'preise', pt: 'precos', ru: 'tseny', ar: 'asaar', zh: 'jiage', ja: 'pricing', hi: 'pricing', tr: 'fiyatlar', it: 'prezzi', ko: 'pricing' };
// CRLF-normalised: Windows checkouts (core.autocrlf) must give the same result.
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
// The committed pages come in two shapes: production (no V3 switch: pro-v3/p2,
// main) and Preview (the preview-only commit, built with MP_FEATURES=accounts,…).
// The account box marks a V3 build.
const V3_BUILD = read('public/ro/index.html').includes('data-acct-root');

// Every string leaf, with its key path, so shapes can be compared language to language.
function shape(v, p = '') {
  if (typeof v === 'string') return [[p, v]];
  if (Array.isArray(v)) return v.flatMap((x, i) => shape(x, `${p}[${i}]`));
  return Object.keys(v).flatMap(k => shape(v[k], p ? `${p}.${k}` : k));
}

test('the copy exists in all 14 languages, with the same keys and list lengths as Romanian', () => {
  assert.deepEqual(Object.keys(PRO_COPY).sort(), [...LANGS].sort());
  const ref = shape(PRO_COPY.ro).map(([k]) => k);
  for (const lc of LANGS) {
    const leaves = shape(PRO_COPY[lc]);
    assert.deepEqual(leaves.map(([k]) => k), ref, `${lc}: keys differ from ro`);
    for (const [k, v] of leaves) assert.ok(v.trim().length > 0, `${lc}.${k} is empty`);
  }
});

test('no price is claimed while the owner has not set one', () => {
  assert.equal(PRO_PRICE, null);
  for (const lc of LANGS) {
    for (const [k, v] of shape(PRO_COPY[lc])) {
      assert.doesNotMatch(v, /[€$£]|\bEUR\b|\bRON\b|lei\b/, `${lc}.${k} mentions a price or currency`);
    }
  }
});

test('the separate-subscription rule is stated in every language (FAQ, "what Pro is not", the card)', () => {
  for (const lc of LANGS) {
    const t = PRO_COPY[lc];
    assert.ok(t.faq[0][0].includes('Premium') && t.faq[0][1].length > 20, `${lc}: first FAQ is not the Premium question`);
    assert.ok(t.not.some(s => s.includes('Premium')), `${lc}: "what Pro is not" lacks the Premium line`);
    assert.ok(t.card.feats.some(s => s.includes('Premium')), `${lc}: pricing card lacks the Premium line`);
    // The comparison table: the PDF/budget row (Premium's) is "no" for Pro.
    const pdfRow = t.rows[1];
    assert.equal(pdfRow[3], pdfRow[1], `${lc}: Pro column of the Premium-only row must match Free (no)`);
    assert.notEqual(pdfRow[2], pdfRow[1], `${lc}: Premium column of the Premium-only row must differ from Free`);
  }
});

test('the rules the copy states match the code: 60-day grace, 30-day past-due cap, up to 5 occupations', () => {
  assert.match(read('docs/autonomous/reports/staged/V3-P3/02-migration.sql'), /select interval '60 days'/);
  assert.match(read('docs/autonomous/reports/staged/V3-P3D/02-migration.sql'), /select interval '30 days'/);
  assert.match(read('api/_lib/proOccupations.js'), /export const MAX_OCCUPATIONS = 5\b/);
  for (const lc of LANGS) {
    const care = PRO_COPY[lc].care.join(' ');
    assert.match(care, /60/, `${lc}: 60-day grace missing`);
    assert.match(care, /30/, `${lc}: 30-day cap missing`);
    assert.match(PRO_COPY[lc].steps[1], /5/, `${lc}: occupation limit missing`);
  }
});

test('the generated Pro pages: noindex until launch, canonical + 14 hreflang + x-default, CTA only in a V3 build', () => {
  assert.equal(PRO_LANDING_PUBLIC, false, 'flip only at launch, together with this test');
  for (const lc of LANGS) {
    const html = read(`public/${lc}/pro/index.html`);
    assert.match(html, /<meta name="robots" content="noindex,follow" \/>/, `${lc}: noindex missing`);
    assert.match(html, new RegExp(`<link rel="canonical" href="https://meal-planner\\.ro/${lc}/pro/" />`));
    assert.equal((html.match(/rel="alternate" hreflang=/g) || []).length, 15, `${lc}: hreflang count`);
    assert.match(html, new RegExp(`<html lang="${lc}" dir="${lc === 'ar' ? 'rtl' : 'ltr'}">`));
    if (V3_BUILD) assert.match(html, new RegExp(`href="/${lc}/#access-card"`), `${lc}: V3 build without the CTA`);
    else {
      assert.doesNotMatch(html, /#access-card/, `${lc}: CTA shown without the accounts switch`);
      assert.ok(html.includes(PRO_COPY[lc].ctaSoon), `${lc}: not-open-yet note missing`);
    }
    // Structured data: WebPage + BreadcrumbList + FAQPage, valid JSON, never an offer or a price.
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => m[1]);
    assert.equal(blocks.length, 1, `${lc}: one JSON-LD block`);
    const ld = JSON.parse(blocks[0]);
    assert.deepEqual(ld['@graph'].map(x => x['@type']), ['WebPage', 'BreadcrumbList', 'FAQPage'], lc);
    assert.equal(ld['@graph'][0].inLanguage, lc);
    assert.equal(ld['@graph'][2].mainEntity.length, PRO_COPY[lc].faq.length, `${lc}: FAQ schema = visible FAQ`);
    assert.doesNotMatch(blocks[0], /"Offer"|"price"|"priceCurrency"/, `${lc}: no offer or price in structured data`);
    assert.ok(html.includes(PRO_COPY[lc].faq[0][0].replace(/&/g, '&amp;')), `${lc}: copy not rendered`);
  }
});

test('the Pro pages are not in the sitemap, and the sitemap still lists every pricing page', () => {
  const sm = read('public/sitemap.xml');
  assert.doesNotMatch(sm, /meal-planner\.ro\/[a-z]{2}\/pro\//);
  for (const lc of LANGS) assert.ok(sm.includes(`https://meal-planner.ro/${lc}/${PRICING[lc]}/`), `${lc}: pricing missing from sitemap`);
});

test('the pricing pages offer Pro only in a V3 build, and never a Pro price in JSON-LD', () => {
  for (const lc of LANGS) {
    const html = read(`public/${lc}/${PRICING[lc]}/index.html`);
    if (V3_BUILD) assert.match(html, new RegExp(`class="pricing-card pricing-card--pro"[\\s\\S]*href="/${lc}/pro/"`), `${lc}: V3 build without the Pro card`);
    else assert.doesNotMatch(html, /pricing-card--pro|href="\/[a-z]{2}\/pro\/"/, `${lc}: Pro offered without accounts`);
    const offers = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .map(m => JSON.parse(m[1])).flatMap(b => b.offers || []);
    assert.ok(offers.length >= 2, `${lc}: Free + Premium offers`);
    for (const o of offers) assert.doesNotMatch(o.name, /\bPro\b/, `${lc}: Pro must not appear as a priced offer`);
  }
});

test('the generator offers Pro (card + CTA) only behind the accounts switch', () => {
  const gen = read('scripts/generate-content.mjs');
  assert.match(gen, /const V3_PUBLIC = BUILD_FEATURES\.has\('accounts'\);/);
  assert.match(gen, /const PRO_OFFERED = V3_PUBLIC && BUILD_FEATURES\.has\('pro'\);/);
  assert.match(gen, /\$\{PRO_OFFERED \? `[^`]*\$\{proPricingCard\(lc_code\)\}[^`]*` : ''\}/);
  assert.match(gen, /\$\{PRO_OFFERED\n\s+\? `[^`]*#access-card/);
  assert.equal((gen.match(/proPricingCard\(/g) || []).length, 2, 'proPricingCard defined once, called once');
});
