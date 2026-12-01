// PL-012 (owner feedback 2026-12-01): no "⋯" menu. After generation the
// primary button stays big and centred; under it the tools are in view, each
// only when it makes sense (undo with steps, history with saved weeks, clear
// while a plan exists). The empty-state sentence names the active chips.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { i18n } from '../../public/js/i18n.js';

const APP = fs.readFileSync(new URL('../../public/js/app.js', import.meta.url), 'utf8');
const CSS = fs.readFileSync(new URL('../../public/css/style.css', import.meta.url), 'utf8');
const MIN = fs.readFileSync(new URL('../../public/css/style.min.css', import.meta.url), 'utf8');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const CARD = APP.slice(APP.indexOf('function renderWeekCards()'), APP.indexOf('function updateWeekOverview()'));

test('AC1: centred primary + a row of visible, conditional tools; no ⋯ menu', () => {
  const hdr = CARD.slice(CARD.indexOf('<div class="pw-plan-header pw-tools pw-tools-centred">'), CARD.indexOf('<div id="pw-history-panel"'));
  assert.ok(hdr.length > 0, 'centred tools header');
  assert.match(hdr, /<button type="button" class="pw-cta-generate pw-cta-main" data-act="generate">🔀 \$\{t\('pw\.regenAll'\)\}<\/button>/);
  const row = hdr.slice(hdr.indexOf('<div class="pw-tools-row">'));
  const order = ['id="pw-undo"', 'id="pw-history-btn"', 'id="pw-clear-plan"'].map(n => row.indexOf(n));
  assert.ok(order.every(i => i >= 0) && order[0] < order[1] && order[1] < order[2], `order ${order}`);
  assert.ok(hdr.indexOf('pw-cta-main') < hdr.indexOf('pw-tools-row'), 'primary above the tools');
  // each tool only when it makes sense
  assert.match(CSS, /\.pw-tools \.pw-undo-btn:disabled \{ display: none; \}/, 'undo: only with steps');
  assert.match(CSS, /\.pw-tools-centred \.pw-history-btn:disabled \{ display: none; \}/, 'history: only with saved weeks');
  assert.match(row, /id="pw-clear-plan" class="pw-clear-plan pw-hidden"/, 'clear: toggled by updatePwClearBtn (plan has a meal)');
  assert.match(CSS, /\.pw-tools-row:not\(:has\(button:not\(:disabled\):not\(\.pw-hidden\)\)\) \{ display: none; \}/, 'empty row takes no space');
  // centred, visible styling; full-width primary on phones
  assert.match(CSS, /\.pw-plan-header\.pw-tools\.pw-tools-centred \{\n\s*flex-direction: column; align-items: center;/);
  assert.match(CSS, /\.pw-tools-centred \.pw-cta-main \{ width: 100%; \}/);
  assert.ok(MIN.includes('.pw-tools-row{'), 'min.css rebuilt');
  // the menu is gone everywhere
  assert.doesNotMatch(APP, /pw-more|PwMore|aria-haspopup/);
  assert.doesNotMatch(CSS, /pw-more/);
  // the primary keeps the existing Generate flow
  assert.match(APP, /if \(btn\.dataset\.act === 'generate'\) \{ cancelPwSwap\(false\); document\.getElementById\('auto-menu-btn'\)\?\.click\(\); return; \}/);
});

test('AC2: the empty-state sentence names the active filter chips and follows them', () => {
  assert.match(CARD, /<p class="pw-es-lead">\$\{t\('pw\.emptyLead'\)\} <strong class="pw-es-filter"><\/strong><\/p>/);
  const fn = APP.slice(APP.indexOf('function updatePwFilterLabel()'), APP.indexOf('function updatePwFilterLabel()') + 600);
  assert.match(fn, /querySelectorAll\('#filter-chip-row \.filter-chip\.active'\)/);
  assert.match(fn, /out\.textContent = names\.join\(' \+ '\);/, 'text only');
  assert.match(APP, /closest\('#filter-chip-row \.filter-chip'\)\) setTimeout\(updatePwFilterLabel, 0\);/);
  assert.match(APP, /updatePwFilterLabel\(\); \/\/ PL-012: the empty-state sentence names the active chips/);
  for (const l of LANGS) {
    const v = i18n[l]?.['pw.emptyLead'];
    assert.ok(typeof v === 'string' && /[:：]$/.test(v.trim()), `pw.emptyLead.${l} ends with a colon before the chip names: ${v}`);
  }
});

test('AC3: closing the history panel returns focus to a visible control', () => {
  const fn = APP.slice(APP.indexOf('function closePwHistory(returnFocus)'), APP.indexOf('function closePwHistory(returnFocus)') + 500);
  assert.match(fn, /if \(btn\.offsetParent\) btn\.focus\(\); else document\.querySelector\('#plan-cards \[data-act="history"\]'\)\?\.focus\(\);/);
});

test('AC4: persons under the cost and the PDF next step unchanged; 44 px tools on phones', () => {
  // updated by PL-013 (owner 2026-12-01): persons sit between the primary button and the tools row
  assert.match(CARD, /data-act="generate">🔀 \$\{t\('pw\.regenAll'\)\}<\/button>\n\s*<div id="pw-hh-slot" class="pw-hh-slot pw-hh-centre"><\/div>\n\s*<div class="pw-tools-row">/);
  assert.match(CARD, /<div id="pw-next-step" class="pw-next-step">/);
  const phone = CSS.slice(CSS.indexOf('.pw-tools-centred .pw-cta-main { width: 100%; }'));
  assert.match(phone.slice(0, 500), /\.pw-tools-centred \.pw-undo-btn, \.pw-tools-centred \.pw-history-btn, \.pw-tools-centred \.pw-clear-plan \{ min-height: 44px; \}/);
});
