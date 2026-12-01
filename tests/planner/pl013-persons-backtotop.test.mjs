// PL-013 (owner 2026-12-01): persons between the primary button and the tool
// buttons (not in the cost card); the "back to top" arrow is never covered by
// the Premium sticky pill or the phone PDF dock.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const APP = fs.readFileSync(new URL('../../public/js/app.js', import.meta.url), 'utf8');
const CSS = fs.readFileSync(new URL('../../public/css/style.css', import.meta.url), 'utf8');
const MIN = fs.readFileSync(new URL('../../public/css/style.min.css', import.meta.url), 'utf8');
const CARD = APP.slice(APP.indexOf('function renderWeekCards()'), APP.indexOf('function updateWeekOverview()'));

test('AC1: persons sit between the primary button and the tools row, label in view; the cost card is a plain card again', () => {
  const hdr = CARD.slice(CARD.indexOf('<div class="pw-plan-header pw-tools pw-tools-centred">'), CARD.indexOf('<div id="pw-history-panel"'));
  const iMain = hdr.indexOf('pw-cta-main'), iHh = hdr.indexOf('id="pw-hh-slot"'), iRow = hdr.indexOf('pw-tools-row');
  assert.ok(iMain >= 0 && iMain < iHh && iHh < iRow, `order ${iMain} < ${iHh} < ${iRow}`);
  assert.equal((CARD.match(/id="pw-hh-slot"/g) || []).length, 1, 'one slot');
  assert.match(CARD, /\$\{ovCard\('pw-ov-cost', 'pw\.ovCost'\)\}/, 'cost card without the persons slot');
  assert.doesNotMatch(CARD, /pw-ov-card-cost/);
  // label in view in the centred slot (overrides the compact tools rule)
  assert.match(CSS, /\.pw-hh-centre \.hh-control \.pw-tool-label \{ position: static;/);
  // single control, moved — never duplicated (meal/day keep the bar row)
  const ctl = APP.slice(APP.indexOf('function renderHouseholdControl()'), APP.indexOf('function setHousehold('));
  assert.match(ctl, /const target = document\.getElementById\('pw-hh-slot'\) \|\| bar;/);
  assert.match(ctl, /if \(box\.parentElement !== target\) target\.appendChild\(box\);/);
});

test('AC2: the back-to-top arrow moves above the Premium pill and the phone PDF dock', () => {
  assert.match(CSS, /body:has\(\.hp-sticky-upgrade--show\) \.mp-back-to-top \{ bottom: calc\(max\(14px, env\(safe-area-inset-bottom\)\) \+ 72px\); \}/);
  assert.match(CSS, /body:has\(\.pw-dock-show\) \.mp-back-to-top \{ bottom: calc\(84px \+ env\(safe-area-inset-bottom\)\); \}/);
  assert.ok(MIN.includes('.mp-back-to-top{bottom:calc('), 'min.css rebuilt');
});

test('AC3: no stale comments about the removed ⋯ menu', () => {
  assert.doesNotMatch(APP, /⋯/);
});
