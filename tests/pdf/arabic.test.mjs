// PDF-002 — Arabic / RTL export (builder only; the production 422 guard stays).
// With @react-pdf/renderer 4.9.0 (textkit 7.0.1) Arabic no longer crashes the
// bidi step. RTL handling lives in api/generate-pdf.js (mirrorForRtl), applied
// to ar ONLY. What is still broken is recorded, not hidden: glyph shaping of
// some letters (isolated غ body, final ي dots — renderer/font) is in the
// evidence images, and the text layer is not in logical order (pinned below as
// a ratchet so a renderer fix is noticed).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Text, View } from '@react-pdf/renderer';
import { buildFixturePlan } from '../../scripts/pdf/fixture-plan.mjs';
import { MealPlanDocument, renderPlanPdf, pdfLanguageGuard } from '../../api/generate-pdf.js';
import { collectTexts } from '../../scripts/pdf/glyph-coverage.mjs';
import { pdftotextVersion, pdfText, normalizeLines } from '../../scripts/pdf/regression.mjs';

const AR = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
const plan = buildFixturePlan('ar');

function walk(node, visit) {
  if (node == null || typeof node !== 'object') return;
  if (Array.isArray(node)) return node.forEach(n => walk(n, visit));
  if (!node.props) return;
  visit(node);
  walk(node.props.children, visit);
}
const flat = s => Object.assign({}, ...[].concat(s || []).filter(Boolean).map(x => (Array.isArray(x) ? flat(x) : x)));

test('the production guard still refuses ar (lifting it is a separate owner decision)', () => {
  assert.equal(pdfLanguageGuard(plan)?.status, 422);
});

test('ar renders through the builder without crashing (renderer 4.9.0 / textkit 7)', async () => {
  const buf = await renderPlanPdf(plan);
  assert.ok(buf.length > 10000);
  assert.ok((buf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) || []).length >= 3);
});

test('RTL treatment is applied to ar only', () => {
  const stats = lc => {
    let rlm = 0, rowRev = 0, row = 0, arTracked = 0;
    walk(MealPlanDocument(buildFixturePlan(lc)), n => {
      const st = flat(n.props.style);
      if (n.type === View && st.flexDirection === 'row-reverse') rowRev++;
      if (n.type === View && st.flexDirection === 'row') row++;
      if (n.type === Text) {
        const kids = [].concat(n.props.children).filter(c => typeof c === 'string').join('');
        if (kids.startsWith('‏')) rlm++;
        if (AR.test(kids) && st.letterSpacing) arTracked++;
      }
    });
    return { rlm, rowRev, row, arTracked };
  };
  const ar = stats('ar');
  assert.ok(ar.rlm > 50, `ar: RLM on Arabic text (${ar.rlm})`);
  assert.ok(ar.rowRev > 10 && ar.row === 0, `ar: rows mirrored (${ar.rowRev} reversed, ${ar.row} left)`);
  assert.equal(ar.arTracked, 0, 'no letter spacing on Arabic text');
  for (const lc of ['en', 'ro', 'hi', 'zh', 'ru']) {
    const s = stats(lc);
    assert.equal(s.rlm, 0, `${lc}: no RLM`);
    assert.equal(s.rowRev, 0, `${lc}: no mirrored rows`);
  }
});

test('ar hero cost is one Roboto-ar number, unbroken', () => {
  const n = collectTexts(MealPlanDocument(plan)).find(t => t.text === String(plan.weekCost));
  assert.equal(n?.fontFamily, 'Roboto-ar');
});

const hasText = pdftotextVersion() != null;

test('an in-process ar render does not change later locales (no font-state poisoning)', { skip: hasText ? false : 'pdftotext not available' }, async () => {
  await renderPlanPdf(plan);
  for (const lc of ['en', 'tr', 'ru', 'hi', 'zh']) {
    const lines = normalizeLines(pdfText(await renderPlanPdf(buildFixturePlan(lc))));
    const snap = fs.readFileSync(new URL(`./snapshots/${lc}.txt`, import.meta.url), 'utf8').split(/\r?\n/).filter(l => l && !l.startsWith('#'));
    assert.equal(lines.join(''), snap.join(''), `${lc} changed after an ar render`);
  }
});

test('known limitation (ratchet): the Arabic text layer is not in logical order', { skip: hasText ? false : 'pdftotext not available' }, async () => {
  const txt = pdfText(await renderPlanPdf(plan)).normalize('NFC');
  const logical = [plan.title, plan.labels.weekAtGlance, plan.days[0].lunch.name].filter(s => txt.includes(s.normalize('NFC')));
  assert.deepEqual(logical, [], 'Arabic now extracts in logical order — update PDF-002 evidence, remove ar "headings" from regression-expected-failures.json');
});
