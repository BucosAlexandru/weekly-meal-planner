// PL-011 (owner-approved "plannerul pe stări", 2026-11-30): one primary
// action per state; tools appear only when they can act. Replaces the PL-010
// layout test (owner approval 2026-11-30: it pinned the replaced variant A);
// its still-valid checks are carried over below (single primary button,
// single household control, swap cleanup, accessible names).
// Structural checks on app.js + style.css; browser checks are in
// evidence/PL-011.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { i18n } from '../../public/js/i18n.js';

const APP = fs.readFileSync(new URL('../../public/js/app.js', import.meta.url), 'utf8');
const CSS = fs.readFileSync(new URL('../../public/css/style.css', import.meta.url), 'utf8');
const MIN = fs.readFileSync(new URL('../../public/css/style.min.css', import.meta.url), 'utf8');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const CARD = APP.slice(APP.indexOf('function renderWeekCards()'), APP.indexOf('function updateWeekOverview()'));
const between = (a, b) => APP.slice(APP.indexOf(a), APP.indexOf(b, APP.indexOf(a)));

test('AC1 empty plan: one big Generate in the card + two small links; everything else hidden; bar button hidden in week mode only', () => {
  const es = CARD.slice(CARD.indexOf('<div id="pw-empty-state"'), CARD.indexOf('<div class="pw-plan-header pw-tools">'));
  assert.match(es, /class="pw-cta-generate" data-act="generate">✨ \$\{t\('mode\.btn\.week'\)\}/);
  assert.match(es, /data-act="manual">\$\{t\('pw\.pickManual'\)\}/);
  assert.match(es, /class="pw-es-hist pw-hidden">[^]*data-act="history"/, 'history link hidden until a week exists');
  assert.match(APP, /querySelector\('#plan-cards \.pw-es-hist'\)\?\.classList\.toggle\('pw-hidden', !weeks\.length\)/);
  for (const sel of ['.pw-tools', '.pw-overview', '.pw-days', '.pw-next-step']) assert.ok(CSS.includes(`#plan-cards.pw-state-empty ${sel}`), sel);
  assert.ok(CSS.includes('#plan-cards.pw-state-ready .pw-empty-state'));
  // the in-card Generate runs the existing button's own flow (analytics, filters, undo …)
  assert.match(APP, /if \(btn\.dataset\.act === 'generate'\) \{ cancelPwSwap\(false\); document\.getElementById\('auto-menu-btn'\)\?\.click\(\); return; \}/);
  // week mode hides the bar button; meal/day keep it as their single primary (variant-A style carried over)
  assert.match(APP, /classList\.toggle\('pw-bar-week', mode === 'week'\)/);
  assert.match(CSS, /\.auto-menu-bar\.pw-bar-week button#auto-menu-btn \{ display: none; \}/);
  assert.match(CSS, /\.auto-menu-bar button#auto-menu-btn \{[^}]*min-height: 56px;/);
  assert.ok(MIN.includes('.auto-menu-bar.pw-bar-week button#auto-menu-btn{display:none}'), 'min.css rebuilt');
  // state machine
  const st = between('function updatePlanState()', 'let _pwReady = false;');
  assert.match(st, /const state = filled \? 'ready' : \(_pwManual \? 'manual' : 'empty'\);/);
  assert.match(APP, /updatePlanState\(\);  \/\/ PL-011: empty \/ manual \/ ready/);
});

test('AC2 plan ready: undo only with steps, "Generează alt plan", history + clear, persons under the cost', () => {
  // Updated by PL-012 (owner approval 2026-12-01): the "⋯" menu was replaced by
  // tools in view — the full layout is pinned in pl012-tools-in-view.test.mjs.
  const hdr = CARD.slice(CARD.indexOf('<div class="pw-plan-header pw-tools'), CARD.indexOf('<div id="pw-history-panel"'));
  for (const n of ['data-act="generate"', 'id="pw-undo"', 'id="pw-history-btn"', 'id="pw-clear-plan"']) assert.ok(hdr.includes(n), n);
  assert.match(CSS, /\.pw-tools \.pw-undo-btn:disabled \{ display: none; \}/, 'hidden at 0 steps, not greyed');
  assert.doesNotMatch(APP, /pw-more|PwMore/, 'no ⋯ menu');
  // persons: exactly one control, under the cost in week mode, own row in meal/day (carried over from PL-010)
  // updated by PL-013 (owner 2026-12-01): persons sit between the primary button and the tools row
  assert.match(CARD, /data-act="generate">🔀 \$\{t\('pw\.regenAll'\)\}<\/button>\n\s*<div id="pw-hh-slot" class="pw-hh-slot pw-hh-centre"><\/div>\n\s*<div class="pw-tools-row">/);
  const ctl = between('function renderHouseholdControl()', 'function setHousehold(');
  assert.match(ctl, /const target = document\.getElementById\('pw-hh-slot'\) \|\| bar;/);
  assert.match(ctl, /if \(box\.parentElement !== target\) target\.appendChild\(box\);/);
  assert.equal((ctl.match(/\.id = 'hh-control'/g) || []).length, 1);
});

test('AC3 next step: "Descarcă planul (PDF)" runs the existing PDF button; phone dock; Premium pill steps aside', () => {
  assert.match(CARD, /<div id="pw-next-step" class="pw-next-step">[^]*data-act="pdf">📄 \$\{t\('pw\.downloadPlan'\)\}/);
  const pdf = between('function pwDownloadPdf()', 'let _pwCardsOnScreen');
  assert.match(pdf, /const g = document\.getElementById\('generate-btn'\);/);
  assert.match(pdf, /g\.click\(\);/);
  assert.doesNotMatch(pdf, /isPremium|hasUnlimited|fetch\(/, 'no new PDF path, no change to the offer');
  const dock = between('function syncPwDock(', '// ── Day 2: meal mutations');
  assert.match(dock, /matchMedia\('\(max-width: 699px\)'\)/);
  assert.match(dock, /const show = allowed && phone && _pwReady && _pwCardsOnScreen/);
  assert.match(dock, /_stickyState\.dockVisible = show;\s*refreshStickyUpgrade\(\);/);
  assert.match(APP, /!_stickyState\.pricingVisible && !_stickyState\.dockVisible; \/\/ PL-011/);
  assert.match(CSS, /\.pw-dock \{ display: none; \}/);
  assert.match(CSS, /\.pw-dock\.pw-dock-show \{\n\s*display: flex; position: fixed;/);
});

test('AC4 behaviour kept: same ids/flows; swap cleanup; accessible names; 44 px on phones; strings in 14 languages', () => {
  for (const s of ['id="pw-undo" class="pw-undo-btn" disabled', 'class="pw-undo-count"',
    'aria-expanded="false" aria-controls="pw-history-panel"', 'id="pw-clear-plan" class="pw-clear-plan pw-hidden"']) assert.ok(APP.includes(s), s);
  assert.match(APP, /autoBtn\.id = 'auto-menu-btn';/);
  assert.match(CARD, /cancelPwSwap\(false\);/);
  assert.doesNotMatch(APP, /slotPosition/);
  // state buttons never carry data-input, so a pending swap cannot take them
  const es = CARD.slice(CARD.indexOf('<div id="pw-empty-state"'), CARD.indexOf('<div class="pw-overview"'));
  assert.doesNotMatch(es, /data-input=/);
  // updated by PL-012 (no ⋯ menu): accessible names of the visible tools
  for (const n of ['pw.undo', 'pw.history', 'pw.clearPlan']) assert.ok(CARD.includes(`aria-label="\${t('${n}')}"`), n);
  for (const k of ['pw.emptyLead', 'pw.or', 'pw.pickManual', 'pw.useHistory', 'pw.regenAll', 'pw.more', 'pw.nextStep', 'pw.downloadPlan'])
    for (const l of LANGS) assert.ok(typeof i18n[l]?.[k] === 'string' && i18n[l][k].trim(), `${k}.${l}`);
});
