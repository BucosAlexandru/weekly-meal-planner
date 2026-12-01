// PL-002 (owner decision D11 + mockup approved 2026-11-30): "Planuri
// anterioare" — last 4 weeks, local only. Pure logic in plan-history.js;
// the app.js wiring is checked structurally (the browser flow was verified by
// hand on the factory preview and is recorded in evidence/PL-002.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { HISTORY_KEY, HISTORY_MAX_WEEKS, SLOT_IDS, weekKey, weekRange, parseHistory, serializeHistory,
  upsertWeek, updateWeekIfPresent, cleanSlots, filledCount } from '../../public/js/plan-history.js';
import { i18n } from '../../public/js/i18n.js';

const APP = fs.readFileSync(new URL('../../public/js/app.js', import.meta.url), 'utf8');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const plan = (tag, n = 14) => Object.fromEntries(SLOT_IDS.slice(0, n).map((id, i) => [id, { en: `${tag}-${i}`, recipeId: i + 1, raw: `${tag} ${i}` }]));

test('week key = that week\'s Monday in local time (Sunday belongs to the week before)', () => {
  assert.equal(weekKey(new Date(2026, 10, 29)), '2026-11-23'); // Sun 29 Nov 2026
  assert.equal(weekKey(new Date(2026, 10, 23)), '2026-11-23'); // Mon
  assert.equal(weekKey(new Date(2026, 10, 23, 0, 0, 1)), '2026-11-23');
  assert.equal(weekKey(new Date(2026, 10, 30)), '2026-11-30'); // Mon 30 Nov
  assert.equal(weekKey(new Date(2026, 11, 1, 23, 59)), '2026-11-30'); // Tue 1 Dec
  assert.equal(weekKey(new Date(2027, 0, 3)), '2026-12-28'); // Sun, across the year
  const r = weekRange('2026-11-23');
  assert.deepEqual([r.start.getDate(), r.end.getDate(), r.end.getMonth()], [23, 29, 10]);
  assert.deepEqual([weekRange('2026-12-28').end.getFullYear(), weekRange('2026-12-28').end.getDate()], [2027, 3]);
});

test('one entry per week, at most the 4 newest, the oldest dropped', () => {
  assert.equal(HISTORY_KEY, 'mp:plan-history');
  assert.equal(HISTORY_MAX_WEEKS, 4);
  let h = [];
  for (const [i, k] of ['2026-11-03', '2026-11-10', '2026-11-17', '2026-11-24'].entries()) h = upsertWeek(h, k, plan(k), 1000 + i);
  assert.deepEqual(h.map(w => w.week), ['2026-11-24', '2026-11-17', '2026-11-10', '2026-11-03']);
  h = upsertWeek(h, '2026-12-01', plan('dec'), 2000);
  assert.deepEqual(h.map(w => w.week), ['2026-12-01', '2026-11-24', '2026-11-17', '2026-11-10'], '3 Nov left');
  // regenerating in the same week replaces that week's entry, no duplicate
  h = upsertWeek(h, '2026-12-01', plan('dec2', 12), 3000);
  assert.equal(h.length, 4);
  assert.equal(h[0].slots.d1l.en, 'dec2-0');
  assert.equal(filledCount(h[0].slots), 12);
});

test('an empty plan records nothing and never deletes history', () => {
  const h = upsertWeek([], '2026-11-24', plan('a'));
  assert.deepEqual(upsertWeek([], '2026-11-24', {}), []);
  assert.deepEqual(updateWeekIfPresent(h, '2026-11-24', {}).map(w => w.slots.d1l.en), ['a-0']);
});

test('later saves refresh only an entry Generate already created', () => {
  const h = upsertWeek([], '2026-11-24', plan('gen'));
  assert.deepEqual(updateWeekIfPresent(h, '2026-12-01', plan('other')).map(w => w.week), ['2026-11-24'], 'no new week from a save');
  const edited = updateWeekIfPresent(h, '2026-11-24', { ...plan('gen'), d1l: { en: 'Swapped', recipeId: 99, raw: 'Swapped' } });
  assert.equal(edited[0].slots.d1l.en, 'Swapped');
  assert.equal(edited.length, 1);
});

test('round trip through storage text keeps the PL-006 recipe id; malformed data is ignored', () => {
  const h = upsertWeek([], '2026-11-24', plan('x'), 5);
  const back = parseHistory(serializeHistory(h));
  assert.deepEqual(back, h);
  assert.equal(back[0].slots.d7c.recipeId, 14);
  for (const bad of [null, '', 'not json', '{"v":2,"weeks":[]}', '{"v":1}', '{"v":1,"weeks":"x"}', '[1,2]', 42]) {
    assert.deepEqual(parseHistory(bad), [], String(bad));
  }
  // foreign / broken entries are dropped, good ones survive
  const mixed = JSON.stringify({ v: 1, weeks: [
    { week: 'yesterday', slots: plan('a') },
    { week: '2026-11-17', slots: { d9x: { en: 'bad slot id' }, d1l: { en: 5 } } },
    { week: '2026-11-10', savedAt: 1, slots: { d1l: { en: 'Ok', recipeId: 'budget_007' }, d1c: { raw: '<b>free text</b>' } } },
    'junk',
  ] });
  const p = parseHistory(mixed);
  assert.deepEqual(p.map(w => w.week), ['2026-11-10']);
  assert.deepEqual(p[0].slots, { d1l: { en: 'Ok', recipeId: 'budget_007' }, d1c: { raw: '<b>free text</b>' } });
  assert.deepEqual(cleanSlots({ d1l: { en: '', raw: '', recipeId: '' } }), {});
});

test('app.js: records on week Generate, refreshes on save, local only, week mode only', () => {
  assert.match(APP, /from '\.\/plan-history\.js'/);
  // Generate (week mode, something filled) creates/updates the current week
  const gen = APP.slice(APP.indexOf('async function generateRandomMenu('), APP.indexOf('function collectMeals()'));
  assert.match(gen, /mode === 'week' && filledCount > 0\) recordPlanHistory\(\{ create: true \}\)/);
  // save path only refreshes an existing entry
  const save = APP.slice(APP.indexOf('function savePlanToStorage()'), APP.indexOf('async function restorePlanFromStorage()'));
  assert.match(save, /recordPlanHistory\(\{ create: false, slots \}\)/);
  // storage only — no network call carries the history
  assert.match(APP, /localStorage\.setItem\(HISTORY_KEY, serializeHistory\(/);
  assert.doesNotMatch(APP, /fetch\([^)]*(history|HISTORY)/);
  // the button lives in the week-card header (renderWeekCards), not in table modes
  const week = APP.slice(APP.indexOf('function renderWeekCards()'), APP.indexOf('function updateWeekOverview()'));
  assert.match(week, /id="pw-history-btn"/);
  assert.match(week, /aria-expanded="false" aria-controls="pw-history-panel"/);
  const table = APP.slice(APP.indexOf('function renderTable()'), APP.indexOf('function ensurePlanCardsContainer()'));
  assert.doesNotMatch(table, /pw-history/);
});

test('app.js: reapply resolves by identity, respects hard constraints, is one undo step', () => {
  const ap = APP.slice(APP.indexOf('async function applyHistoryWeek('), APP.indexOf('// ── end PL-002'));
  assert.ok(ap.length > 200, 'applyHistoryWeek present');
  assert.match(ap, /findRecipeByStoredRef\(s, allSrc, \{ strictId: true \}\)/);
  assert.match(ap, /passesHardConstraints\(rec\)/);
  assert.match(ap, /skipped\+\+/);
  assert.match(ap, /setSlotValue\(input, value, rec \|\| null\)/);
  // SF-004 (the new slot-write path counted in the sf004 inventory): the
  // hard-constraint check runs BEFORE the write; a recipe that fails it is
  // written as '' (value stays empty), and free text is put back only while
  // no hard restriction is active.
  const iCheck = ap.indexOf('if (rec && passesHardConstraints(rec)) value = getRecipeText(rec, lang);');
  const iFree = ap.indexOf('if (hard) skipped++; else value = s.raw;');
  const iWrite = ap.indexOf('setSlotValue(input, value, rec || null)');
  assert.ok(iCheck > 0 && iFree > iCheck && iWrite > iFree, 'check → free-text rule → write');
  assert.match(ap, /let value = '';/);
  assert.match(ap, /else \{ rec = null; skipped\+\+; \}/);
  assert.match(ap, /const hard = hasHardConstraints\(activeHardConstraints\(\)\);/);
  assert.match(ap, /showChangeToast\(\{ bulk: changed, label: t\('pw\.actHistory'\)/);
  // empty history → disabled with the explanation
  const up = APP.slice(APP.indexOf('function updatePwHistoryBtn()'), APP.indexOf('function updatePwHistoryBtn()') + 700);
  assert.match(up, /btn\.disabled = !weeks\.length/);
  assert.match(up, /t\('pw\.historyEmpty'\)/);
  // Esc closes and focus returns to the button
  assert.match(APP, /e\.key === 'Escape'[^\n]*closePwHistory\(true\)/);
  assert.match(APP, /function closePwHistory\(returnFocus\)[\s\S]{0,400}btn\.focus\(\)/);
  // recipe names reach the DOM as text, never as HTML
  assert.doesNotMatch(ap, /innerHTML/);
  const list = APP.slice(APP.indexOf('async function openPwHistory('), APP.indexOf('function closePwHistory('));
  assert.doesNotMatch(list, /innerHTML\s*=\s*`[^`]*\$\{/);
});

test('new strings exist in all 14 languages, with their placeholders', () => {
  const keys = { 'pw.history': [], 'pw.historyTitle': [], 'pw.historyEmpty': [], 'pw.historyUse': [], 'pw.historyClose': [],
    'pw.historyWeek': ['{range}'], 'pw.historyMeals': ['{n}'], 'pw.historyApplied': ['{range}'], 'pw.historySkipped': ['{n}'], 'pw.actHistory': [] };
  for (const [k, ph] of Object.entries(keys)) for (const l of LANGS) {
    const v = i18n[l]?.[k];
    assert.ok(typeof v === 'string' && v.trim(), `${k}.${l}`);
    for (const p of ph) assert.ok(v.includes(p), `${k}.${l} keeps ${p}`);
  }
});
