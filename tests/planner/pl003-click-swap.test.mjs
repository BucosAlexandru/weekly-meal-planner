// PL-003 (owner decision D12 + mockup approved 2026-11-30): click-swap only,
// every device; drag-and-drop stays gated by SB-15. Pure logic in
// plan-swap.js; the app.js wiring is checked structurally (the browser flow
// was verified by hand on the factory preview, see evidence/PL-003.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { slotPosition, swapWrites, swapAction } from '../../public/js/plan-swap.js';
import { i18n } from '../../public/js/i18n.js';

const APP = fs.readFileSync(new URL('../../public/js/app.js', import.meta.url), 'utf8');
const CSS = fs.readFileSync(new URL('../../public/css/style.css', import.meta.url), 'utf8');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];

test('slot positions: d1l..d7c only', () => {
  assert.deepEqual(slotPosition('d2l'), { day: 1, kind: 'lunch' });
  assert.deepEqual(slotPosition('d7c'), { day: 6, kind: 'dinner' });
  for (const bad of ['d0l', 'd8c', 'd1x', 'x', '', null, undefined]) assert.equal(slotPosition(bad), null, String(bad));
});

test('swap: both meals and both recipe identities change places (PL-006 twins stay distinct)', () => {
  const a = { inputId: 'd2l', value: 'Paella', recipeId: '12', recipeRaw: null, recipeEn: null };
  const b = { inputId: 'd1c', value: 'Mercimek Çorbası', recipeId: '329', recipeRaw: null, recipeEn: null };
  assert.deepEqual(swapWrites(a, b), [
    { inputId: 'd2l', value: 'Mercimek Çorbası', recipeId: '329', recipeRaw: null, recipeEn: null },
    { inputId: 'd1c', value: 'Paella', recipeId: '12', recipeRaw: null, recipeEn: null },
  ]);
});

test('move to an empty slot: the source becomes empty, a pending identity travels with the meal', () => {
  const a = { inputId: 'd3c', value: 'Budget polenta', recipeId: 'budget_007', recipeRaw: 'Budget polenta', recipeEn: 'Polenta with cheese & sour cream' };
  const empty = { inputId: 'd5l', value: '', recipeId: 'stale', recipeRaw: 'stale', recipeEn: 'stale' };
  assert.deepEqual(swapWrites(a, empty), [
    { inputId: 'd3c', value: '', recipeId: null, recipeRaw: null, recipeEn: null },
    { inputId: 'd5l', value: 'Budget polenta', recipeId: 'budget_007', recipeRaw: 'Budget polenta', recipeEn: 'Polenta with cheese & sour cream' },
  ]);
});

test('no-ops: same slot, empty source, non-week slot', () => {
  const a = { inputId: 'd1l', value: 'A', recipeId: '1' };
  assert.deepEqual(swapWrites(a, { ...a }), []);
  assert.deepEqual(swapWrites({ inputId: 'd1l', value: '  ' }, { inputId: 'd1c', value: 'B' }), []);
  assert.deepEqual(swapWrites(a, { inputId: 'email', value: 'x' }), []);
  assert.deepEqual(swapWrites(null, a), []);
});

test('what the second click means', () => {
  assert.equal(swapAction('d1l', 'd1l', 'A'), 'cancel');
  assert.equal(swapAction('d1l', 'd4c', 'Sarmale'), 'swap');
  assert.equal(swapAction('d1l', 'd4c', ''), 'move');
  assert.equal(swapAction('d1l', 'd4c', '   '), 'move');
  assert.equal(swapAction('d1l', 'pw-history-btn', ''), null);
});

test('app.js: ⇄ on every slot next to 🎲 and ✕, labelled with the recipe and the slot', () => {
  assert.match(APP, /from '\.\/plan-swap\.js'/);
  const card = APP.slice(APP.indexOf('function renderWeekCards()'), APP.indexOf('function updateWeekOverview()'));
  const actions = card.slice(card.indexOf('<div class="pw-actions">'), card.indexOf('</div>', card.indexOf('<div class="pw-actions">')));
  assert.match(actions, /data-act="swap"[^>]*aria-pressed="false"/);
  assert.ok(actions.indexOf('data-act="swap"') < actions.indexOf('data-act="reroll"'), '⇄ sits with the other action buttons');
  assert.match(actions, /data-act="reroll"/);
  assert.match(actions, /data-act="remove"/);
  // aria-label follows the recipe ("Schimbă <rețeta> (<zi>, <masă>) cu altă masă")
  const sync = APP.slice(APP.indexOf('function syncSlotDisplay(input)'), APP.indexOf('function slotStateOf('));
  assert.match(sync, /t\('pw\.swapWith'\)\.replace\('\{name\}'[^\n]*\.replace\('\{slot\}'/);
  // no hover-only hiding was added for the swap button (always visible, 44 px from .pw-btn on touch)
  assert.doesNotMatch(CSS, /\.pw-btn-swap[^{]*\{[^}]*display:\s*none/);
});

test('app.js: two steps, cancel by same slot / Esc / Renunță, one undo step, toast', () => {
  const block = APP.slice(APP.indexOf('function startPwSwap('), APP.indexOf('// ── end PL-003'));
  assert.ok(block.length > 500);
  assert.match(block, /classList\.add\('pw-swap-src'\)/);
  assert.match(block, /setAttribute\('aria-pressed', 'true'\)/);
  assert.match(block, /t\('pw\.swapPick'\)/);
  assert.match(block, /action === 'cancel'\) \{ cancelPwSwap\(true\)/);
  assert.match(block, /setSlotValue\(input, w\.value, w\.value \? w\.recipeId : null, pendingOf\(w\.recipeRaw, w\.recipeEn\)\)/);
  assert.match(block, /showChangeToast\(\{ bulk: changed, label: t\('pw\.actSwap'\), text \}\)/);
  assert.match(block, /e\.key === 'Escape' && _pwSwapFrom\) cancelPwSwap\(true\)/);
  // the pending swap takes the next slot click before anything else runs
  assert.match(APP, /if \(_pwSwapFrom && btn\.dataset\.input\) \{ finishPwSwap\(btn\.dataset\.input\); return; \}/);
  assert.match(APP, /classList\.contains\('pw-swap-cancel'\)\) \{ cancelPwSwap\(true\); return; \}/);
  // banner text reaches the DOM as text
  assert.match(block, /querySelector\('\.pw-swap-text'\)\.textContent =/);
});

test('no drag-and-drop anywhere in the planner (SB-15)', () => {
  assert.doesNotMatch(APP, /draggable/i);
  assert.doesNotMatch(APP, /addEventListener\(\s*['"](drag\w*|drop)['"]/);
  assert.doesNotMatch(APP, /\bondrag\w*|\bondrop\b/i);
});

test('new strings exist in all 14 languages, with their placeholders', () => {
  const keys = { 'pw.swap': [], 'pw.swapWith': ['{name}', '{slot}'], 'pw.swapPick': ['{name}'], 'pw.swapCancel': [],
    'pw.swapped': ['{a}', '{slotA}', '{b}', '{slotB}'], 'pw.moved': ['{a}', '{slotB}'], 'pw.actSwap': [] };
  for (const [k, ph] of Object.entries(keys)) for (const l of LANGS) {
    const v = i18n[l]?.[k];
    assert.ok(typeof v === 'string' && v.trim(), `${k}.${l}`);
    for (const p of ph) assert.ok(v.includes(p), `${k}.${l} keeps ${p}`);
  }
});

// SF-004 inventory reason (owner-approved 2026-11-30): the click-swap brings
// no new recipe into the plan. Every write it performs carries a value and an
// identity taken from one of the two involved slots — nothing is looked up,
// picked or proposed.
test('the swap path brings no new recipe into the plan (SF-004 inventory reason)', () => {
  const a = { inputId: 'd1l', value: 'A', recipeId: '1', recipeRaw: null, recipeEn: null };
  const b = { inputId: 'd6c', value: 'B', recipeId: 'budget_007', recipeRaw: 'B', recipeEn: 'Bee' };
  for (const [x, y] of [[a, b], [a, { inputId: 'd2c', value: '' }]]) {
    const writes = swapWrites(x, y);
    assert.equal(writes.length, 2);
    const allowed = new Set([x, y].filter(s => s.value).map(s => JSON.stringify([s.value, s.recipeId ?? null, s.recipeRaw ?? null, s.recipeEn ?? null])));
    allowed.add(JSON.stringify(['', null, null, null])); // the emptied source of a move
    for (const w of writes) assert.ok(allowed.has(JSON.stringify([w.value, w.recipeId, w.recipeRaw, w.recipeEn])), JSON.stringify(w));
    assert.deepEqual(writes.map(w => w.inputId).sort(), [x.inputId, y.inputId].sort(), 'only the two involved slots');
  }
  // app.js: finishPwSwap writes ONLY what swapWrites returns, from the two slot states
  const fin = APP.slice(APP.indexOf('function finishPwSwap('), APP.indexOf("document.addEventListener('keydown', (e) => {\n    if (e.key === 'Escape' && _pwSwapFrom)"));
  assert.match(fin, /const a = slotStateOf\(src\);\s*const b = slotStateOf\(dst\);/);
  assert.match(fin, /for \(const w of swapWrites\(a, b\)\)/);
  assert.equal((fin.match(/setSlotValue\(/g) || []).length, 1, 'one write site, fed by swapWrites');
  assert.doesNotMatch(fin, /getGenerationPool|findRecipeByStoredRef|recipesMain|smartPick/, 'no lookup or pick');
});
