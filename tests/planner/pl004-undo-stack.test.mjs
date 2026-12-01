// PL-004 (owner decision D13 + mockup approved 2026-11-30): multi-step undo,
// up to 10 steps, Ctrl+Z/⌘Z, no redo. The stack is pure (plan-undo.js); the
// wiring in app.js is checked structurally because the planner is a DOM
// script without a test harness here (the Cypress suite covers the browser).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createUndoStack, changedEntries, isTextEditingTarget, isUndoShortcut, UNDO_MAX_STEPS } from '../../public/js/plan-undo.js';
import { i18n } from '../../public/js/i18n.js';

const APP = fs.readFileSync(new URL('../../public/js/app.js', import.meta.url), 'utf8');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const step = (n) => ({ label: `s${n}`, entries: [{ inputId: 'd1l', prevValue: `v${n}`, prevRecipeId: String(n) }] });

test('at most 10 steps, last in first out, the oldest leaves on the 11th push', () => {
  assert.equal(UNDO_MAX_STEPS, 10);
  const s = createUndoStack();
  for (let i = 1; i <= 11; i++) assert.equal(s.push(step(i)), true);
  assert.equal(s.size(), 10);
  assert.equal(s.peek().label, 's11');
  const popped = [];
  let x;
  while ((x = s.pop())) popped.push(x.label);
  assert.deepEqual(popped, ['s11', 's10', 's9', 's8', 's7', 's6', 's5', 's4', 's3', 's2']); // s1 dropped
  assert.equal(s.size(), 0);
  assert.equal(s.pop(), null);
  assert.equal(s.peek(), null);
});

test('clear() empties the stack; a step with no slot entries is ignored', () => {
  const s = createUndoStack();
  s.push(step(1)); s.push(step(2));
  s.clear();
  assert.equal(s.size(), 0);
  assert.equal(s.push({ label: 'empty', entries: [] }), false);
  assert.equal(s.push(null), false);
  assert.equal(s.push({ label: 'no entries' }), false);
  assert.equal(s.size(), 0);
});

test('a pushed step is a copy: later edits to the caller objects do not leak in', () => {
  const s = createUndoStack();
  const st = step(1);
  s.push(st);
  st.entries[0].prevValue = 'mutated';
  assert.equal(s.peek().entries[0].prevValue, 'v1');
});

test('changedEntries keeps only the slots Generate really changed (value or recipe identity)', () => {
  const before = [
    { inputId: 'd1l', prevValue: 'A', prevRecipeId: '1' },
    { inputId: 'd1c', prevValue: 'B', prevRecipeId: '2' },
    { inputId: 'd2l', prevValue: '', prevRecipeId: null },
    { inputId: 'd2c', prevValue: 'Twin', prevRecipeId: '95' },
  ];
  const now = {
    d1l: { value: 'A', recipeId: '1' },        // unchanged
    d1c: { value: 'C', recipeId: '3' },        // replaced
    d2l: { value: 'D', recipeId: '4' },        // filled
    d2c: { value: 'Twin', recipeId: '329' },   // same text, other recipe (PL-006 twins)
  };
  assert.deepEqual(changedEntries(before, now).map(e => e.inputId), ['d1c', 'd2l', 'd2c']);
  assert.deepEqual(changedEntries(before, { d1l: { value: 'A', recipeId: '1' } }), []);
  assert.deepEqual(changedEntries(null, now), []);
});

test('Ctrl+Z / ⌘Z only; Shift or Alt never; text fields are never hijacked', () => {
  assert.equal(isUndoShortcut({ key: 'z', ctrlKey: true }), true);
  assert.equal(isUndoShortcut({ key: 'Z', metaKey: true }), true);
  assert.equal(isUndoShortcut({ key: 'z', ctrlKey: true, shiftKey: true }), false); // redo elsewhere
  assert.equal(isUndoShortcut({ key: 'z', ctrlKey: true, altKey: true }), false);
  assert.equal(isUndoShortcut({ key: 'z' }), false);
  assert.equal(isUndoShortcut({ key: 'y', ctrlKey: true }), false);
  for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT', 'input']) assert.equal(isTextEditingTarget({ tagName }), true, tagName);
  assert.equal(isTextEditingTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isTextEditingTarget({ tagName: 'BUTTON' }), false);
  assert.equal(isTextEditingTarget(null), false);
});

test('app.js: one stack, cleared on every re-render, used by the toast, the header button and Ctrl+Z', () => {
  assert.match(APP, /import \{[^}]*createUndoStack[^}]*\} from '\.\/plan-undo\.js'/);
  assert.equal((APP.match(/createUndoStack\(/g) || []).length, 1, 'exactly one stack');
  assert.doesNotMatch(APP, /\b_pwUndo\b(?!Stack)/, 'the old single-step slot is gone');
  const render = APP.slice(APP.indexOf('function renderTable()'), APP.indexOf('function ensurePlanCardsContainer()'));
  assert.match(render, /_pwUndoStack\.clear\(\)/, 'renderTable clears the stack');
  // header button: id, counter, disabled at start, wired to undoLastStep
  assert.match(APP, /id="pw-undo" class="pw-undo-btn" disabled/);
  assert.match(APP, /class="pw-undo-count"/);
  assert.match(APP, /btn\.disabled = n === 0/);
  assert.match(APP, /classList\.contains\('pw-undo-btn'\)\) \{\s*undoLastStep\(\)/);
  // toast button pops the same stack
  assert.match(APP, /undoBtn\.addEventListener\('click', \(\) => \{ undoLastStep\(\); \}\)/);
  // keyboard: guarded by the shortcut, text fields and the open picker
  const kd = APP.slice(APP.indexOf("document.addEventListener('keydown', (e) => {\n    // size first"));
  assert.ok(kd.length > 0, 'keydown handler present');
  assert.match(kd.slice(0, 400), /isUndoShortcut\(e\)/);
  assert.match(kd.slice(0, 400), /isTextEditingTarget\(e\.target\)/);
  assert.match(kd.slice(0, 400), /_pwPicker/);
  // nothing is stored: the stack never reaches localStorage
  assert.doesNotMatch(APP, /localStorage\.setItem\([^)]*[Uu]ndo/);
  // no redo
  assert.doesNotMatch(APP, /pw-redo|redoLastStep/);
});

test('app.js: every planner change records one labelled step', () => {
  const labels = [
    ["label: t('pw.reroll')", 'reroll'],
    ["label: t('pw.remove')", 'remove'],
    ["label: t('pw.clearPlan')", 'clear'],
    ["label: t('pw.actPick')", 'picker change/add + cart pour'],
  ];
  for (const [needle, what] of labels) assert.ok(APP.includes(needle), what);
  assert.equal(APP.split("label: t('pw.actPick')").length - 1, 3, 'picker replace, picker add, cart pour');
  // Generate: one step whenever a slot changed — also on an empty plan
  assert.match(APP, /const pwChanged = changedEntries\(pwSnapshot, pwSlotState\(\)\);/);
  assert.match(APP, /else \{ hidePwToast\(\); pushUndoStep\(t\('pw\.actGenerate'\), pwChanged\); \}/);
  // every showChangeToast call passes a label
  const calls = APP.split('showChangeToast({').slice(1).map(c => c.slice(0, 260))
    .filter(c => !c.startsWith(' inputId, prevValue, bulk, text, label })')); // skip the definition
  assert.ok(calls.length >= 7);
  for (const c of calls) assert.match(c, /label:/, c.slice(0, 80));
  // undo restores through setSlotValue (identity included, PL-006)
  const undo = APP.slice(APP.indexOf('function undoLastStep()'), APP.indexOf('function updatePwUndoBtn()'));
  assert.match(undo, /setSlotValue\(input, prevValue, prevRecipeId, pendingOf\(prevRecipeRaw, prevRecipeEn\)\)/);
});

test('new strings exist in all 14 languages', () => {
  for (const key of ['pw.undo', 'pw.actPick', 'pw.actGenerate', 'pw.reroll', 'pw.remove', 'pw.clearPlan']) {
    for (const l of LANGS) assert.ok(typeof i18n[l]?.[key] === 'string' && i18n[l][key].trim(), `${key}.${l}`);
  }
});
