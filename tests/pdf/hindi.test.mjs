// PDF-003 — Hindi / Devanagari in the PDF.
// Visual shaping is checked on page crops (docs/autonomous/evidence/PDF-003/*.png,
// made with scripts/pdf/hindi-crops.py — review evidence, no Python in npm test).
// This test pins what can be checked headlessly:
//   - the probe words are printed, every Devanagari text node uses NotoSansDevanagari
//     (hi never falls back to a Latin font), and no printed character is lost;
//   - the hero cost is one unbroken token ("~€61", not "~€-" / "61") and its number
//     uses the dedicated Roboto-hi alias in hi only (other locales unchanged);
//   - the pdftotext round trip per probe word, as a ratchet: words that round-trip
//     today must keep doing so; the ones that do not are listed (text-layer order
//     limitation of @react-pdf, not a visual defect — see the evidence).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { buildFixturePlan } from '../../scripts/pdf/fixture-plan.mjs';
import { MealPlanDocument, renderPlanPdf } from '../../api/generate-pdf.js';
import { collectTexts } from '../../scripts/pdf/glyph-coverage.mjs';
import { lostGlyphs, pdftotextVersion, pdfText, squash } from '../../scripts/pdf/regression.mjs';

// Each probe covers a conjunct / reordering case: प्त + pre-base ि, क्र, स्व, ग्र, च्च,
// ि, ि + ट्ट, reph र्, त्त, ड़ + ों, ें, क्र + ि, ज़्, स्प + ि.
export const PROBES = ['साप्ताहिक', 'क्रीम', 'स्वाद', 'सामग्री', 'कच्चे', 'दिन', 'रिसोट्टो', 'कार्बोनारा', 'पत्ती', 'टुकड़ों', 'में', 'क्रेमिनी', 'गज़्पाचो', 'स्पानाकोपिटा'];
// pdftotext does not return these in logical order (pre-base ि emitted before its
// consonant, ो / ों split) — ratchet: may only shrink.
// Recorded with pdftotext 4.06 (xpdf, this laptop); another extractor (CI poppler)
// only reports the rows, it does not enforce them.
const ROUND_TRIP_EXTRACTOR = '4.06';
const ROUND_TRIP_KNOWN_FAILURES = new Set(['साप्ताहिक', 'दिन', 'रिसोट्टो', 'कार्बोनारा', 'टुकड़ों', 'क्रेमिनी', 'स्पानाकोपिटा']);

const plan = buildFixturePlan('hi');
const nodes = collectTexts(MealPlanDocument(plan));
const DEV = /[ऀ-ॿ]/;

test('at least 12 probe words, all printed in the hi PDF', () => {
  assert.ok(PROBES.length >= 12);
  const printed = nodes.map(n => n.text).join(' ');
  assert.deepEqual(PROBES.filter(w => !printed.includes(w)), []);
});

test('every Devanagari text node uses NotoSansDevanagari (never a Latin font) and nothing is lost', () => {
  const wrong = nodes.filter(n => DEV.test(n.text) && n.fontFamily !== 'NotoSansDevanagari').map(n => `${n.fontFamily}: ${n.text}`);
  assert.deepEqual(wrong, []);
  assert.deepEqual(lostGlyphs(plan), []);
});

test('hero cost: Roboto-hi number in hi only; other locales keep their own family', () => {
  const heroNum = (p) => collectTexts(MealPlanDocument(p)).find(n => n.text === String(p.weekCost));
  assert.equal(heroNum(plan)?.fontFamily, 'Roboto-hi');
  for (const lc of ['en', 'ro', 'zh', 'ja', 'ko', 'ru']) {
    const p = buildFixturePlan(lc);
    const n = heroNum(p);
    assert.ok(n, `${lc}: hero cost node`);
    assert.notEqual(n.fontFamily, 'Roboto-hi', `${lc} unchanged`);
  }
});

const hasText = pdftotextVersion() != null;

test('hero cost is one unbroken token in the extracted text', { skip: hasText ? false : 'pdftotext not available' }, async () => {
  const txt = pdfText(await renderPlanPdf(plan));
  assert.ok(squash(txt).includes(squash(plan.weekCost)), `"${plan.weekCost}" not found unbroken`);
  assert.ok(!/~€-\s/.test(txt), 'no "~€-" line break');
});

test('pdftotext round trip per probe word (ratchet)', { skip: hasText ? false : 'pdftotext not available' }, async t => {
  const txt = pdfText(await renderPlanPdf(plan)).normalize('NFC');
  const rows = PROBES.map(w => ({ w, ok: txt.includes(w.normalize('NFC')) }));
  for (const r of rows) t.diagnostic(`${r.ok ? 'round-trip ok ' : 'round-trip FAIL'} ${r.w}`);
  if (pdftotextVersion() !== ROUND_TRIP_EXTRACTOR) { t.diagnostic(`ratchet recorded with pdftotext ${ROUND_TRIP_EXTRACTOR}; running ${pdftotextVersion()} — reported only`); return; }
  const regressed = rows.filter(r => !r.ok && !ROUND_TRIP_KNOWN_FAILURES.has(r.w)).map(r => r.w);
  const fixed = rows.filter(r => r.ok && ROUND_TRIP_KNOWN_FAILURES.has(r.w)).map(r => r.w);
  assert.deepEqual(regressed, [], 'words that used to round-trip no longer do');
  assert.deepEqual(fixed, [], 'now round-trips — remove from ROUND_TRIP_KNOWN_FAILURES (ratchet)');
});

test('visual review evidence exists for the probe words', () => {
  const dir = new URL('../../docs/autonomous/evidence/PDF-003/', import.meta.url);
  const crops = JSON.parse(fs.readFileSync(new URL('crops.json', dir), 'utf8'));
  const found = crops.filter(c => c.found);
  assert.ok(found.length >= 12, `${found.length} cropped words`);
  for (const c of found) assert.ok(fs.existsSync(new URL(c.png.split('/').pop(), dir)), `missing ${c.png}`);
});
