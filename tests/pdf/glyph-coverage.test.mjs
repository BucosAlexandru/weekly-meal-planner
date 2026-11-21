// PDF-005 — glyph coverage of the PDF fonts, 14 locales (static, no rendering).
// Ratchet: a character that the PDF prints but neither the locale's font nor the
// Helvetica fallback can draw must be listed in glyph-coverage-baseline.json;
// new ones fail, and entries that became covered must be removed (list only shrinks).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { Text, View } from '@react-pdf/renderer';
import { audit, parseFontRegistrations, collectTexts, helveticaCovers } from '../../scripts/pdf/glyph-coverage.mjs';
import { PDF_LOCALES } from '../../scripts/pdf/fixture-plan.mjs';

const baseline = JSON.parse(fs.readFileSync(new URL('./glyph-coverage-baseline.json', import.meta.url), 'utf8'));
const pdfSrc = fs.readFileSync(new URL('../../api/generate-pdf.js', import.meta.url), 'utf8');

test('font registrations are read from api/generate-pdf.js, incl. the per-locale Roboto aliases', () => {
  const fam = parseFontRegistrations(pdfSrc);
  for (const lc of ['ro', 'en', 'es', 'fr', 'de', 'pt', 'it', 'tr', 'ru']) assert.ok(fam[`Roboto-${lc}`]?.includes('Roboto-Regular.ttf'), `Roboto-${lc}`);
  assert.deepEqual(fam.NotoSansDevanagari, ['NotoSansDevanagari-Regular.ttf', 'NotoSansDevanagari-Bold.ttf']);
  for (const f of ['NotoSansArabic', 'NotoSansSC', 'NotoSansJP', 'NotoSansKR', 'Roboto']) assert.ok(fam[f]?.length, f);
});

test('tree walker: effective fontFamily is inherited and overridden like @react-pdf', () => {
  const h = React.createElement;
  const tree = h(View, { style: { fontFamily: 'A' } },
    h(Text, null, 'x'),
    h(Text, { style: [{ color: 'red' }, { fontFamily: 'B' }] }, 'y', h(Text, null, 'z')),
    h(Text, { render: ({ pageNumber, totalPages }) => `${pageNumber}/${totalPages}` }));
  const got = collectTexts(tree).map(t => `${t.text}:${t.fontFamily}`);
  assert.deepEqual(got.slice(0, 3), ['x:A', 'y:B', 'z:B']);
  assert.ok(got.includes('1/9:A'), 'render-prop page counters are collected');
});

test('Helvetica fallback covers Latin-1 only (as pdfkit loads it)', () => {
  assert.equal(helveticaCovers('A'.codePointAt(0)), true);
  assert.equal(helveticaCovers('é'.codePointAt(0)), true);
  assert.equal(helveticaCovers('š'.codePointAt(0)), true);   // in WinAnsi
  assert.equal(helveticaCovers('ț'.codePointAt(0)), false);  // not in WinAnsi
  assert.equal(helveticaCovers('가'.codePointAt(0)), false);
});

test('every printed character is covered or in the baseline; the baseline only shrinks', () => {
  const r = audit();
  assert.deepEqual(Object.keys(r.locales).sort(), [...PDF_LOCALES].sort(), 'all 14 locales audited');
  const problems = [];
  for (const [lc, x] of Object.entries(r.locales)) {
    const allowed = new Set((baseline[lc] || []).map(s => s.split(' ')[0]));
    const now = new Set(x.uncovered.map(u => u.cp));
    for (const u of x.uncovered) if (!allowed.has(u.cp)) problems.push(`NEW ${lc} ${u.cp} "${u.char}" (${u.family}) e.g. ${u.samples[0]}`);
    for (const cp of allowed) if (!now.has(cp)) problems.push(`FIXED ${lc} ${cp}: remove it from glyph-coverage-baseline.json`);
  }
  assert.deepEqual(problems, []);
});

test('each locale uses its own assigned family for the body text (no silent swap)', () => {
  const r = audit({ recipeLimit: 3 });
  const expected = { ar: 'NotoSansArabic', hi: 'NotoSansDevanagari', zh: 'NotoSansSC', ja: 'NotoSansJP', ko: 'NotoSansKR' };
  for (const lc of PDF_LOCALES) assert.equal(r.locales[lc].bodyFamily, expected[lc] || `Roboto-${lc}`, lc);
});
