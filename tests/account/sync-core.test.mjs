// V3-D3 — the pure sync logic (public/js/sync-core.js) and the history
// changes it needs (public/js/plan-history.js): what is sent, how the
// account's answer is merged with changes not sent yet, conflicts, the
// import batch and snapshot. No DOM, no network.
//   node --test tests/account/sync-core.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SYNC_KEY, SNAPSHOT_KEY, SYNCED_KEYS, PLAN_KEY, FAV_KEY, cleanPlanSlots, slotSig, readLocal, isEmptyLocal, emptyBase,
  parseState, diffLocal, importBatch, coveredBy, afterPush, keptPlan, applyPull, writesFor, makeSnapshot, parseSnapshot,
  importSummary,
} from '../../public/js/sync-core.js';
import { HISTORY_KEY, HISTORY_MAX_WEEKS, HISTORY_SYNC_MAX, parseHistory, serializeHistory, upsertWeek, updateWeekIfPresent } from '../../public/js/plan-history.js';
import { TASTE_KEY } from '../../public/js/taste.js';
import { PANTRY_KEY } from '../../public/js/pantry.js';

const U = '11111111-1111-4111-8111-111111111111';
function mem(init = {}) {
  const m = new Map(Object.entries(init));
  return { get: k => (m.has(k) ? m.get(k) : null), m, apply: w => { for (const [k, v] of Object.entries(w)) { if (v === null) m.delete(k); else m.set(k, v); } } };
}
const planText = (slots, savedAt = 1000) => JSON.stringify({ v: 1, savedAt, slots });
// a plan with one recipe per day; each recipe has its own id (identity = the id)
const S = (...names) => Object.fromEntries(names.map((n, i) => [`d${i + 1}l`, { en: n, raw: n, recipeId: 'id-' + n }]));

test('slots: only the planner slot ids and the three fields; compared by identity, not by language', () => {
  assert.deepEqual(cleanPlanSlots({ d1l: { en: 'A', raw: 'A', recipeId: 1, html: '<b>' }, d9l: { en: 'B' }, d2c: 'x', d3l: {} }), { d1l: { en: 'A', raw: 'A', recipeId: 1 } });
  const ro = { d1l: { en: 'Moussaka', raw: 'Musaca', recipeId: 7 } };
  const ja = { d1l: { en: 'Moussaka', raw: 'ムサカ', recipeId: 7 } };
  assert.equal(slotSig(ro), slotSig(ja), 'the same recipe shown in two languages is the same plan');
  assert.notEqual(slotSig(ro), slotSig({ d1l: { en: 'Moussaka', raw: 'Musaca', recipeId: 8 } }));
  assert.equal(slotSig({ d1l: { raw: ' Supă ' } }), slotSig({ d1l: { raw: 'supă' } }), 'free text: trimmed, case-insensitive');
  assert.equal(slotSig({}), '');
});

test('readLocal: plan, history (no 4-week limit), favorites, 👍/👎, pantry; empty browser', () => {
  assert.equal(isEmptyLocal(readLocal(mem().get)), true);
  const weeks = Array.from({ length: 6 }, (_, i) => ({ week: `2026-${String(i + 1).padStart(2, '0')}-05`.replace(/-0(\d)-05/, (m, d) => m), savedAt: i, slots: S('W' + i) }));
  const st = mem({
    [PLAN_KEY]: planText(S('Sarmale')),
    [HISTORY_KEY]: JSON.stringify({ v: 1, weeks: [{ week: '2026-11-30', savedAt: 5, slots: S('Gulaș') }, { week: '2026-12-07', savedAt: 6, slots: S('Ciorbă') }] }),
    [FAV_KEY]: JSON.stringify([{ en: 'Tacos', display: 'Tacos' }, { en: 'tacos', display: 'dup' }, { recipeId: 42, en: 'Pho', display: 'Phở' }, { nope: 1 }]),
    [TASTE_KEY]: JSON.stringify({ likes: ['7'], dislikes: ['9'] }),
    [PANTRY_KEY]: JSON.stringify(['salt', 'unknown-thing']),
  });
  const l = readLocal(st.get);
  assert.equal(isEmptyLocal(l), false);
  assert.equal(slotSig(l.plan.slots), slotSig(S('Sarmale')));
  assert.deepEqual([...l.weeks.keys()].sort(), ['2026-11-30', '2026-12-07']);
  assert.deepEqual([...l.items.keys()].map(k => k.replace('\u0001', ':')).sort(),
    ['fav:en:tacos', 'fav:id:42', 'pantry:salt', 'taste:7', 'taste:9'], 'favorites deduped like the planner does; unknown staples dropped');
  assert.equal(weeks.length, 6);
});

test('history: the 4-week limit stays for browser-only use; synced browsers keep every week and other versions', () => {
  const many = Array.from({ length: 10 }, (_, i) => ({ week: new Date(Date.UTC(2026, 0, 5 + 7 * i)).toISOString().slice(0, 10), savedAt: i, slots: S('W' + i) }));
  assert.equal(parseHistory(serializeHistory(many)).length, HISTORY_MAX_WEEKS);
  assert.equal(parseHistory(serializeHistory(many, HISTORY_SYNC_MAX), HISTORY_SYNC_MAX).length, 10);
  const alt = { week: '2026-01-05', savedAt: 99, slots: S('Alt'), alt: 3 };
  const withAlt = parseHistory(serializeHistory([...many, alt], HISTORY_SYNC_MAX), HISTORY_SYNC_MAX);
  assert.equal(withAlt.filter(w => w.alt === 3).length, 1, 'the other version is kept next to its week');
  assert.equal(withAlt.filter(w => w.week === '2026-01-05').length, 2);
  assert.equal(parseHistory(serializeHistory([...many, alt])).some(w => w.alt), false, 'never on a browser-only history');
  // the planner saving this week never replaces or drops another version of it
  const up = upsertWeek(withAlt, '2026-01-05', S('New'), 1000, HISTORY_SYNC_MAX);
  assert.deepEqual(up.filter(w => w.week === '2026-01-05').map(w => [w.alt ?? null, w.slots.d1l.en]).sort(), [[3, 'Alt'], [null, 'New']].sort());
  assert.equal(updateWeekIfPresent([alt], '2026-01-05', S('X'), 1, HISTORY_SYNC_MAX).some(w => w.alt === undefined), false, 'a version alone does not count as the week being present');
});

test('diffLocal: nothing changed → null; adds, changes and removals; weeks by content; plan with its base revision', () => {
  const st = mem({ [PLAN_KEY]: planText(S('A')), [TASTE_KEY]: JSON.stringify({ likes: ['7'], dislikes: [] }) });
  let l = readLocal(st.get);
  const base = { ...emptyBase(U), planRev: 4, planSig: slotSig(S('A')), items: { 'taste\u00017': 'like', 'pantry\u0001salt': '' }, weeks: { '2026-12-07': slotSig(S('C')) } };
  // salt was removed here; nothing else changed
  assert.deepEqual(diffLocal(base, l), { plan: null, items: [{ k: 'pantry', i: 'salt', v: null, on: false }], weeks: [] });
  st.apply({ [TASTE_KEY]: JSON.stringify({ likes: [], dislikes: ['7'] }), [PLAN_KEY]: planText(S('B'), 2000),
    [HISTORY_KEY]: JSON.stringify({ v: 1, weeks: [{ week: '2026-12-07', savedAt: 9, slots: { d1l: { en: 'C', raw: 'C (ro)', recipeId: 'id-C' } } }] }) });
  l = readLocal(st.get);
  const d = diffLocal(base, l);
  assert.deepEqual(d.items, [{ k: 'taste', i: '7', v: 'dislike', on: true }, { k: 'pantry', i: 'salt', v: null, on: false }]);
  assert.deepEqual(d.weeks, [], 'the same week shown in another language is not a change');
  assert.deepEqual(d.plan, { slots: S('B'), s: 2000, base: 4 });
  const removedTaste = diffLocal({ ...base, items: { 'taste\u00019': 'dislike' } }, readLocal(mem().get));
  assert.deepEqual(removedTaste.items, [{ k: 'taste', i: '9', v: 'dislike', on: false }], 'a removed 👎 keeps a valid value');
  const synced = { ...base, planSig: slotSig(S('B')), items: { 'taste\u00017': 'dislike' }, weeks: { '2026-12-07': slotSig(S('C')) } };
  assert.equal(diffLocal(synced, l), null);
});

test('applyPull: the account wins where this browser did not change anything; local changes not sent yet are kept', () => {
  const st = mem({ [PLAN_KEY]: planText(S('Mine'), 5000), [TASTE_KEY]: JSON.stringify({ likes: ['1'], dislikes: [] }),
    [FAV_KEY]: JSON.stringify([{ en: 'Tacos', display: 'Tacos' }]) });
  const base = { ...emptyBase(U), rev: 3, planRev: 2, planSig: slotSig(S('Old')),
    items: { 'taste\u00011': 'like', 'fav\u0001en:tacos': JSON.stringify({ en: 'Tacos', d: 'Tacos', r: null }), 'pantry\u0001salt': '' }, weeks: {} };
  const local = readLocal(st.get);
  const pull = { user: U, rev: 7, full: false,
    plan: { slots: S('Theirs'), saved_at: 6000, rev: 7 },
    items: [{ k: 'taste', i: '1', v: 'dislike', on: true }, { k: 'pantry', i: 'flour', v: null, on: true }, { k: 'fav', i: 'en:tacos', v: null, on: false }],
    weeks: [{ w: '2026-11-30', slots: S('Gulaș'), s: 1, del: false }],
    versions: [{ id: 5, slots: S('Lost'), s: Date.UTC(2026, 11, 9), reason: 'conflict', del: false }] };
  const r = applyPull(base, local, pull);
  assert.equal(r.base.rev, 7);
  assert.equal(r.base.planRev, 2, 'plan changed here, not sent: the base keeps the revision it agreed with, so the push is seen as a conflict');
  assert.equal(slotSig(r.local.plan.slots), slotSig(S('Mine')), 'the plan was changed here and not sent: it stays (the server decides the conflict on push)');
  assert.equal(r.local.items.get('taste\u00011'), 'dislike', 'unchanged here → the account value');
  assert.equal(r.local.items.has('pantry\u0001flour'), true);
  assert.equal(r.local.items.has('pantry\u0001salt'), false, 'salt was removed here, not sent yet → stays removed');
  assert.equal(r.local.items.has('fav\u0001en:tacos'), false, 'removed on another device');
  assert.equal(r.local.weeks.has('2026-11-30'), true);
  assert.equal(r.local.alts.get(5).week, '2026-12-07', 'a version is placed in the week it was saved');
  assert.deepEqual([...r.changed].sort(), ['favs', 'history', 'pantry', 'taste']);
  // the plan not changed here: the account's plan replaces it
  const st2 = mem({ [PLAN_KEY]: planText(S('Old')) });
  const r2 = applyPull(base, readLocal(st2.get), pull);
  assert.equal(slotSig(r2.local.plan.slots), slotSig(S('Theirs')));
  assert.equal(r2.base.planRev, 7);
  assert.ok(r2.changed.has('plan'));
});

test('applyPull full: removals while away are applied; local additions not sent yet survive; no plan → empty plan', () => {
  const st = mem({ [PANTRY_KEY]: JSON.stringify(['salt', 'flour']), [PLAN_KEY]: planText(S('A')),
    [HISTORY_KEY]: JSON.stringify({ v: 1, weeks: [{ week: '2026-11-30', savedAt: 1, slots: S('Old') }, { week: '2026-11-23', savedAt: 1, slots: S('Mine') }] }) });
  const base = { ...emptyBase(U), rev: 50, planSig: slotSig(S('A')), items: { 'pantry\u0001salt': '' }, weeks: { '2026-11-30': slotSig(S('Old')) } };
  const r = applyPull(base, readLocal(st.get), { user: U, rev: 60, full: true, plan: null, items: [], weeks: [], versions: [] });
  assert.equal(r.local.items.has('pantry\u0001salt'), false, 'removed on the account while this browser was away');
  assert.equal(r.local.items.has('pantry\u0001flour'), true, 'added here, not sent yet');
  assert.equal(r.local.weeks.has('2026-11-30'), false);
  assert.equal(r.local.weeks.has('2026-11-23'), true, 'a week of its own, not sent yet');
  assert.deepEqual(r.local.plan.slots, {}, 'the account has no plan and this browser had not changed it');
  assert.equal(r.base.planRev, -1);
});

test('afterPush / keptPlan: the base follows what was sent; a lost plan shows the account plan at once', () => {
  const st = mem({ [PLAN_KEY]: planText(S('Mine')) });
  const local = readLocal(st.get);
  const base = { ...emptyBase(U), planRev: 2, planSig: slotSig(S('Old')) };
  const sent = { plan: { slots: S('Mine'), s: 1, base: 2 }, items: [{ k: 'fav', i: 'en:x', v: 'v', on: true }, { k: 'pantry', i: 'salt', v: null, on: false }], weeks: [{ w: '2026-12-07', slots: S('W'), s: 1 }] };
  const saved = afterPush({ ...base, items: { 'pantry\u0001salt': '' } }, sent, { plan: 'saved', plan_rev: 9 });
  assert.equal(saved.planRev, 9);
  assert.equal(saved.planSig, slotSig(S('Mine')));
  assert.deepEqual(saved.items, { 'fav\u0001en:x': 'v' });
  assert.equal(saved.weeks['2026-12-07'], slotSig(S('W')));
  const lost = afterPush(base, sent, { plan: 'kept_account', plan_rev: 8, plan_now: { slots: S('Theirs'), saved_at: 9, rev: 8 } });
  assert.equal(lost.planSig, slotSig(S('Old')), 'not agreed yet');
  const k = keptPlan(lost, local, { plan: 'kept_account', plan_now: { slots: S('Theirs'), saved_at: 9, rev: 8 } });
  assert.equal(slotSig(k.local.plan.slots), slotSig(S('Theirs')));
  assert.equal(k.base.planRev, 8);
  assert.ok(k.changed.has('plan'));
  assert.equal(keptPlan(lost, local, { plan: 'saved' }), null);
});

test('import: the batch is everything here; covered → nothing to import', () => {
  const st = mem({ [PLAN_KEY]: planText(S('Mine'), 77), [TASTE_KEY]: JSON.stringify({ likes: ['1'], dislikes: [] }),
    [HISTORY_KEY]: JSON.stringify({ v: 1, weeks: [{ week: '2026-11-30', savedAt: 5, slots: S('Gulaș') }] }) });
  const l = readLocal(st.get);
  const b = importBatch(l);
  assert.deepEqual(b.plan, { slots: S('Mine'), s: 77 });
  assert.deepEqual(b.items, [{ k: 'taste', i: '1', v: 'like', on: true }]);
  assert.deepEqual(b.weeks, [{ w: '2026-11-30', slots: S('Gulaș'), s: 5 }]);
  const server = { items: [{ k: 'taste', i: '1', v: 'like', on: true }], weeks: [{ w: '2026-11-30', slots: S('Gulaș') }], plan: { slots: S('Mine') }, versions: [] };
  assert.equal(coveredBy(l, server), true);
  assert.equal(coveredBy(l, { ...server, plan: { slots: S('Other') } }), false, 'a different plan → ask');
  assert.equal(coveredBy(l, { ...server, plan: { slots: S('Other') }, versions: [{ slots: S('Mine') }] }), true, 'already kept as a version');
  assert.equal(coveredBy(l, { ...server, items: [{ k: 'taste', i: '1', v: 'dislike', on: true }] }), false, 'a 👍 the account has as 👎 → ask');
  assert.equal(importBatch(readLocal(mem().get)).plan, null);
});

test('writesFor: storage in the planner\'s own formats; empty areas are removed', () => {
  const model = {
    plan: { slots: S('A'), savedAt: 5 }, weeks: new Map([['2026-12-07', { slots: S('W'), savedAt: 1 }]]),
    alts: new Map([[3, { week: '2026-12-07', savedAt: 2, slots: S('Alt'), alt: 3 }]]),
    items: new Map([['fav\u0001id:42', JSON.stringify({ en: 'Pho', d: 'Phở', r: 42 })], ['fav\u0001en:tacos', JSON.stringify({ en: 'Tacos', d: null, r: null })],
      ['taste\u00011', 'like'], ['taste\u00012', 'dislike'], ['pantry\u0001salt', '']]),
    favOrder: ['en:tacos'],
  };
  const w = writesFor(model, new Set(['plan', 'history', 'favs', 'taste', 'pantry']));
  assert.deepEqual(JSON.parse(w[PLAN_KEY]), { v: 1, savedAt: 5, slots: S('A') });
  assert.deepEqual(JSON.parse(w[FAV_KEY]), [{ en: 'Tacos' }, { en: 'Pho', display: 'Phở', recipeId: 42 }], 'local order first, every entry has an en name (plan-cart.js needs it)');
  assert.deepEqual(JSON.parse(w[TASTE_KEY]), { likes: ['1'], dislikes: ['2'] });
  assert.deepEqual(JSON.parse(w[PANTRY_KEY]), ['salt']);
  assert.equal(parseHistory(w[HISTORY_KEY], HISTORY_SYNC_MAX).length, 2);
  const empty = writesFor({ plan: { slots: {} }, weeks: new Map(), alts: new Map(), items: new Map(), favOrder: [] }, new Set(['plan', 'history', 'favs', 'taste', 'pantry']));
  assert.deepEqual(empty, { [PLAN_KEY]: null, [HISTORY_KEY]: null, [FAV_KEY]: null, [TASTE_KEY]: null, [PANTRY_KEY]: null });
  // a favorite read back gives the same value (no endless re-sending)
  const st = mem(Object.fromEntries(Object.entries(w).filter(([, v]) => v !== null)));
  assert.equal(readLocal(st.get).items.get('fav\u0001id:42'), model.items.get('fav\u0001id:42'));
});

test('state, snapshot and summary parsing are strict', () => {
  assert.equal(parseState('nope'), null);
  assert.deepEqual(parseState(JSON.stringify({ v: 1, user: U, declinedAt: 5 })), { v: 1, user: U, declinedAt: 5 });
  const st = parseState(JSON.stringify({ v: 1, user: U, linked: true, rev: 3, planRev: 2, planSig: 'x', weeks: { '2026-12-07': 's', bad: 1 }, items: { 'fav\u0001a': 'v', nokey: 'v' }, alts: [1, -1, 'x'] }));
  assert.deepEqual(st.weeks, { '2026-12-07': 's' });
  assert.deepEqual(st.items, { 'fav\u0001a': 'v' });
  assert.deepEqual(st.alts, [1]);
  assert.equal(parseState(JSON.stringify({ v: 1, linked: true })).linked, undefined, 'linked needs a user');
  const snap = makeSnapshot(k => (k === PLAN_KEY ? 'P' : null), U, 9);
  assert.deepEqual(parseSnapshot(snap), { at: 9, user: U, importId: null, keys: Object.fromEntries(SYNCED_KEYS.map(k => [k, k === PLAN_KEY ? 'P' : null])) });
  assert.equal(parseSnapshot('{}'), null);
  assert.deepEqual(importSummary({ items: 3, weeks: '2', plan: 1, versions: 1 }), { items: 3, weeks: 2, plan: false, versions: 1 });
  assert.equal(SYNC_KEY, 'mp:sync');
  assert.equal(SNAPSHOT_KEY, 'mp:sync-snapshot');
});

test('review fixes: a cleared plan is stamped; an edit made during a push is not replaced; the same plan on both sides is agreed', () => {
  const base = { ...emptyBase(U), planRev: 3, planSig: slotSig(S('A')) };
  const cleared = diffLocal(base, readLocal(mem().get), 5000);
  assert.deepEqual(cleared.plan, { slots: {}, s: 5000, base: 3 }, 'a clear can win a conflict');
  // the plan changed again while the push was on its way
  const nowLocal = readLocal(mem({ [PLAN_KEY]: planText(S('Newer'), 9) }).get);
  const res = { plan: 'kept_account', plan_now: { slots: S('Theirs'), saved_at: 8, rev: 7 } };
  assert.equal(keptPlan(base, nowLocal, res, S('Sent')), null, 'kept here, unsent');
  assert.ok(keptPlan(base, nowLocal, res, S('Newer')), 'unchanged since sending: the account plan is shown');
  // after an import: the account has exactly this browser's plan → agreed, nothing to send
  const l = readLocal(mem({ [PLAN_KEY]: planText(S('Mine'), 1), [TASTE_KEY]: JSON.stringify({ likes: ['1'], dislikes: [] }) }).get);
  const r = applyPull(emptyBase(U), l, { user: U, rev: 4, full: true, plan: { slots: S('Mine'), saved_at: 1, rev: 4 }, items: [{ k: 'taste', i: '1', v: 'like', on: true }], weeks: [], versions: [] });
  assert.equal(r.base.planRev, 4);
  assert.equal(diffLocal(r.base, r.local, 1), null);
});
