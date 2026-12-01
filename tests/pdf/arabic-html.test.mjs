// PDF-002 — Arabic plan PDF through the browser engine (scripts/pdf/html-plan.mjs
// → headless Chromium/Edge). Checks the owner's criteria on the real output:
// glyphs (embedded font, no fallback, no U+FFFD / presentation forms), RTL,
// layout (no overlapping text, no overflow), copy / search / Unicode
// extraction (pdftotext, logical order). Local/offline: skipped when no
// Chromium-family browser or no pdftotext is installed (set CHROME_PATH).
// Not wired into api/generate-pdf.js — the production 422 guard for ar stays.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildFixturePlan } from '../../scripts/pdf/fixture-plan.mjs';
import { renderPlanHtml } from '../../scripts/pdf/html-plan.mjs';
import { findBrowser, renderHtmlPdf, dumpDom } from '../../scripts/pdf/html-to-pdf.mjs';

const BROWSER = findBrowser();
const HAS_PDFTOTEXT = spawnSync('pdftotext', ['-v'], { encoding: 'utf8' }).error == null;
const skip = !BROWSER ? 'no Chromium-family browser (set CHROME_PATH)' : !HAS_PDFTOTEXT ? 'pdftotext not installed' : false;

const plan = buildFixturePlan('ar');
const meals = plan.days.flatMap(d => [d.lunch, d.dinner]).filter(Boolean);
const HARAKAT = /[ً-ٰٟ]/g;
const BIDI_CONTROLS = /[‎‏‪-‮⁦-⁩]/g;
const norm = s => s.normalize('NFC').replace(HARAKAT, '').replace(BIDI_CONTROLS, '').replace(/\s+/g, ' ').trim();
const words = s => s.normalize('NFC').replace(HARAKAT, '').split(/[^ء-يٱ-ۓ]+/).filter(w => w.length > 1);
// every Arabic word the document prints (plan strings that end up on the page)
const printed = [plan.title, ...Object.values(plan.labels).filter(v => typeof v === 'string'), ...meals.flatMap(m => [m.name, ...(m.ingredientsFull || [])]), ...plan.shoppingGroups.flatMap(g => [g.label, ...g.items.map(i => i.name)])];

let pdf, text, layout;
test.before(() => {
  if (skip) return;
  pdf = renderHtmlPdf(renderPlanHtml(plan), { browser: BROWSER });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf002-test-'));
  try {
    fs.writeFileSync(path.join(dir, 'ar.pdf'), pdf);
    const r = spawnSync('pdftotext', ['-enc', 'UTF-8', path.join(dir, 'ar.pdf'), path.join(dir, 'ar.txt')], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    text = fs.readFileSync(path.join(dir, 'ar.txt'), 'utf8');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  const dom = dumpDom(renderPlanHtml(plan, { probe: true }), { browser: BROWSER });
  const m = /<pre id="layout-report">([^<]*)<\/pre>/.exec(dom);
  layout = m ? JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')) : null;
});

test('renders a multi-page PDF with only the embedded DejaVu Sans (no system-font fallback)', { skip }, () => {
  assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-');
  const raw = pdf.toString('latin1');
  const pages = (raw.match(/\/Type\s*\/Page(?![a-z])/g) || []).length;
  assert.ok(pages >= 5, `pages ${pages}`);
  const fonts = [...new Set([...raw.matchAll(/\/BaseFont\s*\/(?:[A-Z]{6}\+)?([A-Za-z0-9_-]+)/g)].map(m => m[1]))].sort();
  assert.deepEqual(fonts, ['DejaVuSans', 'DejaVuSans-Bold'], `embedded: ${fonts.join(', ')}`);
});

test('Unicode extraction: logical Arabic, no presentation forms, no U+FFFD', { skip }, () => {
  assert.equal((text.match(/[ﭐ-﷿ﹰ-﻿]/g) || []).length, 0, 'presentation forms in the text layer');
  assert.equal((text.match(/�/g) || []).length, 0, 'replacement characters');
  // logical (not visual / reversed) order: the title reads as written
  assert.ok(norm(text).includes(norm(plan.title)), 'title not found in logical order');
  assert.ok(!norm(text).includes([...norm(plan.title)].reverse().join('')), 'title appears reversed');
});

test('copy / search: every recipe name and ≥ 98% of the printed Arabic words are extractable as written', { skip }, () => {
  const t = norm(text);
  const names = [...new Set(meals.map(m => m.name))];
  const missingNames = names.filter(n => !t.includes(norm(n)));
  assert.deepEqual(missingNames, [], 'recipe names not searchable');
  const want = [...new Set(printed.flatMap(words))];
  const have = new Set(words(text));
  const missing = want.filter(w => !have.has(w));
  // measured 2026-11-23: 461/466 (Tahoma reference 460/466); the misses are
  // words with shadda/tanween where pdftotext re-attaches the mark to the
  // neighbouring letter, plus two labels the plan document does not print
  assert.ok(missing.length / want.length <= 0.02, `${missing.length}/${want.length} words missing: ${missing.slice(0, 10).join(' ')}`);
  const shop = plan.shoppingGroups.flatMap(g => g.items.map(i => i.name));
  const shopMissing = shop.filter(s => !t.includes(norm(s)));
  assert.ok(shopMissing.length <= 1, `shopping items not extractable: ${shopMissing.join(' | ')}`);
});

test('numbers and Latin runs stay in their RTL lines (bidi isolated)', { skip }, () => {
  const t = norm(text);
  // quantity + Arabic noun, as written in the plan ("400غ سباغيتي")
  const qtyLine = meals.flatMap(m => m.ingredientsFull || []).find(l => /^\d+غ /.test(l));
  assert.ok(qtyLine && t.includes(norm(qtyLine).split(' ').slice(0, 2).join(' ')), `"${qtyLine}" not extracted in order`);
});

test('layout: RTL document, no overlapping text boxes, no horizontal overflow', { skip }, () => {
  assert.ok(layout, 'layout probe did not run');
  assert.equal(layout.dir, 'rtl');
  assert.equal(layout.direction, 'rtl');
  assert.ok(layout.textBoxes > 200, `only ${layout.textBoxes} text boxes measured`);
  assert.deepEqual(layout.overlaps, [], 'overlapping text');
  assert.deepEqual(layout.overflow, [], 'text outside the page');
  assert.deepEqual(layout.headingAlign, ['start'], 'headings must align to the RTL start (right)');
});

test('pagination: no page ends with a lone day heading', { skip }, () => {
  const days = new Set(plan.days.map(d => norm(d.day)));
  const pages = text.split('\f').map(p => p.split('\n').map(norm).filter(Boolean)).filter(p => p.length);
  assert.ok(pages.length >= 5);
  // day-by-day pages only (page 1's week table also lists the day labels)
  const first = pages.findIndex(p => p.includes(norm(plan.labels.dayByDay)));
  assert.ok(first > 0, 'day-by-day section not found');
  const orphans = pages.map((p, i) => [i + 1, p.at(-1)]).slice(first).filter(([, last]) => days.has(last));
  assert.deepEqual(orphans, [], `day heading left alone at the end of page(s): ${orphans.map(o => o.join(':')).join(', ')}`);
});

test('shopping list: every item has a checkbox box (CSS, not a glyph) and reads "name … quantity" on one line', { skip }, () => {
  const html = renderPlanHtml(plan);
  assert.match(html, /\.items li::before \{ content: '';[^}]*border: 1px solid/);
  assert.equal((text.match(/[☐-☒□▢]/g) || []).length, 0, 'checkbox must not add characters to the text layer');
  const n = plan.shoppingGroups.flatMap(g => g.items).length;
  assert.equal(layout.shop.items, n, 'every shopping item rendered');
  assert.equal(layout.shop.withoutCheckbox, 0, 'items without a checkbox');
  assert.equal(layout.shop.notSameLine, 0, 'quantity not on the name line');
  assert.ok(layout.shop.maxGapPx < 400, `quantity too far from the name (${layout.shop.maxGapPx}px)`);
});

test('ar only: the HTML route refuses other locales; production API untouched', () => {
  assert.throws(() => renderPlanHtml(buildFixturePlan('en')), /ar only/);
  const api = fs.readFileSync(new URL('../../api/generate-pdf.js', import.meta.url), 'utf8');
  assert.doesNotMatch(api, /html-plan|html-to-pdf/, 'browser route must not be wired into the API (owner decision)');
});
