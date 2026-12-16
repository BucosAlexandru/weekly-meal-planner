// V3-D3 — two devices of one account, end to end in Node: public/js/sync.js
// (the browser controller) → api/sync.js (the real route) → the STAGED
// migrations on in-memory PostgreSQL. Each "device" has its own storage and
// its own network switch. Covers the plan's new tests: the same plan changed
// on two devices (one of them offline), an import repeated without
// duplicates, undoing an import; plus switch off, signed out, Premium ended.
//   node --test tests/account/sync-devices.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

Object.assign(process.env, { SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: 'offline-test-placeholder', MP_FEATURES: 'accounts,sync' });
const { createHandler } = await import('../../api/sync.js');
const { syncDb, addUser, pgDeps } = await import('./helpers/household-pg.mjs');
const { startSync } = await import('../../public/js/sync.js');
const { SYNC_KEY, SNAPSHOT_KEY, PLAN_KEY, FAV_KEY, slotSig } = await import('../../public/js/sync-core.js');
const { HISTORY_KEY, HISTORY_SYNC_MAX, parseHistory } = await import('../../public/js/plan-history.js');
const { TASTE_KEY } = await import('../../public/js/taste.js');
const { PANTRY_KEY } = await import('../../public/js/pantry.js');

class Store {
  constructor(init = {}) { this.m = new Map(Object.entries(init)); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}

async function world({ premium = 0 } = {}) {
  const db = await syncDb();
  const sessions = new Map();
  const uid = await addUser(db, 'mihai@example.org', { premiumUntil: premium });
  sessions.set('tok', uid);
  const handler = createHandler(pgDeps(db, sessions));
  let clock = 1_800_000_000_000;
  const now = () => clock;
  function device(init = {}, { session = true, storage: shared = null } = {}) {
    const storage = shared || new Store({ ...(session ? { 'mp:acctSession': JSON.stringify({ access_token: 'tok', refresh_token: 'r' }) } : {}), ...init });
    const net = { online: true, calls: 0 };
    const win = new EventTarget();
    win.CustomEvent = CustomEvent;
    const events = [];
    win.addEventListener('mp:sync', e => events.push(e.detail));
    const fetchFn = async (url, opts) => {
      net.calls++;
      if (!net.online) throw new TypeError('Failed to fetch');
      const u = new URL(url, 'http://x');
      if (u.pathname !== '/api/sync') return { status: 404, json: async () => ({}), headers: { get: () => null } };
      const res = { statusCode: 200, headers: {}, body: undefined, status(n) { this.statusCode = n; return this; }, json(b) { this.body = b; return this; }, setHeader(k, v) { this.headers[k] = v; } };
      const auth = opts.headers?.Authorization;
      await handler({ method: opts.method, headers: auth ? { authorization: auth } : {}, query: Object.fromEntries(u.searchParams), body: opts.body ? JSON.parse(opts.body) : undefined }, res);
      return { status: res.statusCode, json: async () => res.body, headers: { get: k => res.headers[k] ?? null } };
    };
    const ctl = startSync({ win, storage, now, fetchFn, tickMs: 1e9, pullMs: 0 });
    const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)); };
    // one full round: look for local changes twice (they must settle), send, then fetch
    const round = async () => { await settle(); await ctl._tick(true); await ctl._tick(true); await settle(); };
    const storageEvent = (key, oldValue, newValue) => { const e = new Event('storage'); Object.assign(e, { key, oldValue, newValue }); win.dispatchEvent(e); };
    return { storage, net, ctl, events, round, storageEvent, settle, get: k => storage.getItem(k), set: (k, v) => storage.setItem(k, v),
      plan: () => JSON.parse(storage.getItem(PLAN_KEY) || 'null'), state: () => ctl.status.state };
  }
  return { db, sessions, uid, device, tick: (ms = 1000) => { clock += ms; } };
}
const S = (...names) => Object.fromEntries(names.map((n, i) => [`d${i + 1}l`, { en: n, raw: n, recipeId: 'id-' + n }]));
const planText = (slots, savedAt) => JSON.stringify({ v: 1, savedAt, slots });

test('first device with data: asks; "Not now" changes nothing; "Add" imports and links; the second device gets it all', async () => {
  const w = await world();
  const a = w.device({ [PLAN_KEY]: planText(S('Sarmale'), 1000), [FAV_KEY]: JSON.stringify([{ en: 'Tacos', display: 'Tacos' }]),
    [TASTE_KEY]: JSON.stringify({ likes: ['7'], dislikes: ['9'] }), [PANTRY_KEY]: JSON.stringify(['salt']),
    [HISTORY_KEY]: JSON.stringify({ v: 1, weeks: [{ week: '2026-11-30', savedAt: 5, slots: S('Gulaș') }] }) });
  await a.round();
  assert.equal(a.state(), 'needsImport');
  const before = JSON.stringify([...a.storage.m]);
  a.ctl.decline();
  await a.round();
  assert.equal(a.state(), 'declined', 'stays off after a reload-like round');
  assert.equal(JSON.stringify([...a.storage.m].filter(([k]) => k !== SYNC_KEY)), JSON.stringify(JSON.parse(before).filter(([k]) => k !== SYNC_KEY)), 'nothing local touched');
  await a.ctl.enable();
  assert.equal(a.state(), 'needsImport');
  const r = await a.ctl.importNow();
  assert.equal(r.ok, true);
  assert.deepEqual(r.counts, { items: 4, weeks: 1, plan: true, versions: 0 });
  assert.equal(a.state(), 'ok');
  assert.ok(a.get(SNAPSHOT_KEY), 'a full copy was taken before the import');
  assert.equal(a.ctl.status.import.canRestore, true);
  const b = w.device();
  await b.round();
  assert.equal(b.state(), 'ok', 'an empty browser links without asking');
  assert.equal(slotSig(b.plan().slots), slotSig(S('Sarmale')));
  assert.deepEqual(JSON.parse(b.get(TASTE_KEY)), { likes: ['7'], dislikes: ['9'] });
  assert.deepEqual(JSON.parse(b.get(PANTRY_KEY)), ['salt']);
  assert.equal(JSON.parse(b.get(FAV_KEY))[0].en, 'Tacos');
  assert.equal(parseHistory(b.get(HISTORY_KEY), HISTORY_SYNC_MAX).length, 1);
});

test('changes travel both ways; removals too; the same data shown in another language is never re-sent', async () => {
  const w = await world();
  const a = w.device(); const b = w.device();
  await a.round(); await b.round();
  a.set(FAV_KEY, JSON.stringify([{ en: 'Pho', display: 'Phở', recipeId: 42 }]));
  a.set(PLAN_KEY, planText(S('Moussaka'), 2000));
  await a.round(); await b.round();
  assert.equal(JSON.parse(b.get(FAV_KEY))[0].recipeId, 42);
  assert.equal(slotSig(b.plan().slots), slotSig(S('Moussaka')));
  assert.ok(b.events.some(e => e.changed.includes('plan')), 'the page is told the plan changed');
  // B shows the plan in Japanese and saves it again (the planner does that on every render)
  b.set(PLAN_KEY, planText({ d1l: { en: 'Moussaka', raw: 'ムサカ', recipeId: 'id-Moussaka' } }, 3000));
  const callsBefore = b.net.calls;
  await b.round();
  const sent = b.net.calls - callsBefore;
  assert.equal(sent, 2, 'only the two checks, no save');
  // B removes the favorite; A learns it
  b.set(FAV_KEY, JSON.stringify([]));
  await b.round(); await a.round();
  assert.equal(a.get(FAV_KEY), null);
});

test('the same plan changed on two devices, one offline (CA-2.5): the later change wins, the other is kept in the history of both', async () => {
  const w = await world();
  const a = w.device(); const b = w.device();
  await a.round(); await b.round();
  a.set(PLAN_KEY, planText(S('Ciorbă'), 1000));
  await a.round(); await b.round();
  // A goes offline and changes the plan; its change waits
  a.net.online = false;
  a.set(PLAN_KEY, planText(S('Sarmale'), 2000));
  await a.round();
  assert.equal(a.state(), 'offline');
  assert.equal(a.ctl.status.pending, true);
  // B changes it later, online
  b.set(PLAN_KEY, planText(S('Paella'), 3000));
  await b.round();
  // A is back: its (earlier) change loses; it shows B's plan at once, and keeps its own as another version
  a.net.online = true;
  await a.round();
  assert.equal(a.state(), 'ok');
  assert.equal(slotSig(a.plan().slots), slotSig(S('Paella')));
  await b.round();
  for (const d of [a, b]) {
    const alts = parseHistory(d.get(HISTORY_KEY), HISTORY_SYNC_MAX).filter(x => x.alt !== undefined);
    assert.deepEqual(alts.map(x => x.slots.d1l.en), ['Sarmale'], 'kept, not lost');
  }
});

test('an offline change made LATER wins when it comes back', async () => {
  const w = await world();
  const a = w.device(); const b = w.device();
  await a.round(); await b.round();
  b.set(PLAN_KEY, planText(S('Paella'), 3000));
  await b.round();
  a.net.online = false;
  a.set(PLAN_KEY, planText(S('Sarmale'), 4000));
  await a.round();
  a.net.online = true;
  await a.round(); await b.round();
  assert.equal(slotSig(b.plan().slots), slotSig(S('Sarmale')));
  assert.deepEqual(parseHistory(b.get(HISTORY_KEY), HISTORY_SYNC_MAX).filter(x => x.alt !== undefined).map(x => x.slots.d1l.en), ['Paella']);
});

test('import repeated (a second browser with the same data): no duplicates; covered data links without asking', async () => {
  const w = await world();
  const data = { [FAV_KEY]: JSON.stringify([{ en: 'Tacos', display: 'Tacos' }]), [PANTRY_KEY]: JSON.stringify(['salt']) };
  const a = w.device(data);
  await a.round();
  await a.ctl.importNow();
  const c = w.device(data);
  await c.round();
  assert.equal(c.state(), 'ok', 'everything here is already in the account: nothing to ask');
  const rows = await w.db.query(`select count(*)::int n from public.sync_items`);
  assert.equal(rows.rows[0].n, 2);
});

test('undo import (CA-1.9): this browser returns exactly to its copy and stops syncing; other devices drop what it added', async () => {
  const w = await world();
  const local = { [FAV_KEY]: JSON.stringify([{ en: 'Tacos', display: 'Tacos' }]), [PLAN_KEY]: planText(S('Sarmale'), 10) };
  const a = w.device(local);
  await a.round();
  await a.ctl.importNow();
  const b = w.device();
  await b.round();
  assert.equal(JSON.parse(b.get(FAV_KEY)).length, 1);
  await a.round();
  const r = await a.ctl.undoImport();
  assert.deepEqual(r, { ok: true, restored: true });
  assert.equal(a.state(), 'declined');
  assert.equal(a.get(FAV_KEY), local[FAV_KEY], 'byte for byte');
  assert.equal(a.get(PLAN_KEY), local[PLAN_KEY]);
  assert.equal(a.get(SNAPSHOT_KEY), null);
  await b.round();
  assert.equal(b.get(FAV_KEY), null);
  assert.equal(b.plan(), null);
});

test('switch off → stops; no session → signed out; Premium ended → reads, never sends', async () => {
  const w = await world();
  process.env.MP_FEATURES = 'accounts';
  const off = w.device();
  await off.round();
  assert.equal(off.state(), 'off');
  const calls = off.net.calls;
  await off.round();
  assert.equal(off.net.calls, calls, 'no more requests once the switch is known to be off');
  process.env.MP_FEATURES = 'accounts,sync';
  const anon = w.device({}, { session: false });
  await anon.round();
  assert.equal(anon.state(), 'signedOut');
  assert.equal(anon.net.calls, 0);

  const w2 = await world({ premium: 1700000000000 });   // expired
  const x = w2.device({ [FAV_KEY]: JSON.stringify([{ en: 'Tacos' }]) });
  await x.round();
  assert.equal(x.state(), 'readOnly');
  assert.equal((await x.ctl.importNow()).ok, false);
  assert.equal(x.get(FAV_KEY), JSON.stringify([{ en: 'Tacos' }]), 'local data untouched');
});

test('two open tabs do not pull each other in a loop: only a change of account / linking / "not now" counts', async () => {
  const w = await world();
  const a = w.device();
  await a.round();
  const st = a.get(SYNC_KEY);
  const later = JSON.stringify({ ...JSON.parse(st), rev: 99, lastOk: 123 });
  const calls = a.net.calls;
  a.storageEvent(SYNC_KEY, st, later);
  await a.settle();
  assert.equal(a.net.calls, calls, 'another tab only advanced its cursor: nothing to do');
  a.storageEvent(SYNC_KEY, st, JSON.stringify({ v: 1, user: JSON.parse(st).user, declinedAt: 5 }));
  await a.settle();
  assert.ok(a.net.calls > calls, 'the "not now" choice in another tab is picked up');
});

test('a plan cleared on one device LATER than an edit on another wins (it is no longer always the loser)', async () => {
  const w = await world();
  const a = w.device(); const b = w.device();
  await a.round(); await b.round();
  a.set(PLAN_KEY, planText(S('Ciorbă'), 1000));
  await a.round(); await b.round();
  w.tick(5000);
  a.set(PLAN_KEY, planText(S('Sarmale'), 1_800_000_003_000));
  await a.round();
  w.tick(5000);
  b.storage.removeItem(PLAN_KEY);            // "Golește planul", after A's edit, before B pulled it
  await b.round(); await a.round();
  assert.equal(a.plan()?.slots && Object.keys(a.plan().slots).length || 0, 0, 'the clear reached A');
  const alts = parseHistory(a.get(HISTORY_KEY), HISTORY_SYNC_MAX).filter(x => x.alt !== undefined);
  assert.deepEqual(alts.map(x => x.slots.d1l.en), ['Sarmale'], 'A\'s edit is kept as another version');
});

test('Q1: importing into an account that already has a plan keeps the account plan, also after the next rounds (found on Preview)', async () => {
  // Preview 2026-12-14: the import kept the account plan, but right after it the
  // importing browser treated its own (already imported) plan as a fresh edit and
  // pushed it, so it replaced the account plan on every device.
  const w = await world();
  const a = w.device({ [PLAN_KEY]: planText(S('Sarmale'), 1000) });
  await a.round();
  await a.ctl.importNow();
  assert.equal(slotSig(a.plan().slots), slotSig(S('Sarmale')));
  w.tick(60_000);
  const c = w.device({ [PLAN_KEY]: planText(S('Tacos'), 2000), [FAV_KEY]: JSON.stringify([{ en: 'Paella', display: 'Paella' }]) });
  await c.round();
  assert.equal(c.state(), 'needsImport');
  const r = await c.ctl.importNow();
  assert.equal(r.ok, true);
  assert.equal(r.counts.plan, false, 'the account plan was kept');
  assert.equal(slotSig(c.plan().slots), slotSig(S('Sarmale')), 'this browser now shows the account plan');
  for (let i = 0; i < 3; i++) { w.tick(5_000); await c.round(); }
  assert.equal(slotSig(c.plan().slots), slotSig(S('Sarmale')), 'and keeps it: nothing was re-sent as a new edit');
  const cur = await w.db.query(`select slots from public.sync_plan`);
  assert.equal(slotSig(cur.rows[0].slots), slotSig(S('Sarmale')), 'the account plan is unchanged on the server');
  await a.round();
  assert.equal(slotSig(a.plan().slots), slotSig(S('Sarmale')), 'the other device keeps it too');
  const hist = parseHistory(c.get(HISTORY_KEY), HISTORY_SYNC_MAX);
  assert.ok(hist.some(h => slotSig(h.slots) === slotSig(S('Tacos'))), 'the imported plan is in "Planuri anterioare"');
  assert.equal(JSON.parse(c.get(FAV_KEY))[0].en, 'Paella', 'what the import added stays');
});

test('Q1: a plan changed in this browser WHILE the import is on its way is kept and sent as a normal change', async () => {
  const w = await world();
  const a = w.device({ [PLAN_KEY]: planText(S('Sarmale'), 1000) });
  await a.round();
  await a.ctl.importNow();
  w.tick(60_000);
  const c = w.device({ [PLAN_KEY]: planText(S('Tacos'), 2000) });
  await c.round();
  // the change lands between the import push and the pull that follows it
  const p = c.ctl.importNow();
  c.set(PLAN_KEY, planText(S('Ramen'), 3000));
  await p;
  assert.equal(slotSig(c.plan().slots), slotSig(S('Ramen')), 'the change made meanwhile stays');
  w.tick(5_000); await c.round();
  const cur = await w.db.query(`select slots from public.sync_plan`);
  assert.equal(slotSig(cur.rows[0].slots), slotSig(S('Ramen')), 'and is sent like any other change');
});

// ── two tabs of ONE browser (found on Preview, Etapa 2 test 3b) ─────────────
// Both tabs share one localStorage. A write made in one tab reaches the
// others as a 'storage' event, never the writer itself (like a browser).
class SharedStore extends Store {
  constructor(init) { super(init); this.tabs = []; }
  tab() {
    const me = { storageEvent: null };
    const fire = (k, oldValue, newValue) => { for (const t of this.tabs) if (t !== me && oldValue !== newValue) t.storageEvent(k, oldValue, newValue); };
    me.store = {
      getItem: k => this.getItem(k),
      setItem: (k, v) => { const o = this.getItem(k); this.setItem(k, v); fire(k, o, String(v)); },
      removeItem: k => { const o = this.getItem(k); this.removeItem(k); fire(k, o, null); },
    };
    this.tabs.push(me);
    return me;
  }
}
const wait = ms => new Promise(r => setTimeout(r, ms));
const SESSION = { 'mp:acctSession': JSON.stringify({ access_token: 'tok', refresh_token: 'r' }) };

function twoTabs(w, init = {}) {
  const shared = new SharedStore({ ...SESSION, ...init });
  const tA = shared.tab(); const tB = shared.tab();
  const planner = w.device({}, { storage: tA.store }); tA.storageEvent = planner.storageEvent;
  const board = w.device({}, { storage: tB.store }); tB.storageEvent = board.storageEvent;
  return { planner, board };
}

test('two tabs: the plan the other tab brought from another device reaches this page, said as coming from another device', async () => {
  const w = await world();
  const phone = w.device();
  await phone.round();                 // linked while empty
  phone.set(PLAN_KEY, planText(S('Ciorbă'), 1000));
  await phone.round();
  const { planner, board } = twoTabs(w);
  await planner.round(); await board.round();
  assert.equal(slotSig(planner.plan().slots), slotSig(S('Ciorbă')), 'both tabs linked, showing the account plan');
  w.tick(10_000);
  phone.set(PLAN_KEY, planText(S('Tacos'), 5000));
  await phone.round();
  w.tick(1_000);
  await wait(80);
  planner.events.length = 0;
  const calls = planner.net.calls;
  await board.round();                 // the OTHER tab pulls the phone's plan
  await wait(80);
  assert.equal(slotSig(planner.plan().slots), slotSig(S('Tacos')), 'the shared storage holds the new plan');
  const told = planner.events.filter(e => e.changed.includes('plan'));
  assert.equal(told.length, 1, "this tab's page is told once that the plan changed");
  assert.equal(told[0].source, 'pulled', 'and that it came from the account (another device)');
  assert.equal(planner.net.calls, calls, 'without asking the server anything');
});

test('two tabs: an edit saved by the page of the other tab reaches this page as a local change, with no network', async () => {
  const w = await world();
  const { planner, board } = twoTabs(w);
  await planner.round(); await board.round();
  await wait(80);
  planner.events.length = 0;
  const calls = planner.net.calls;
  board.set(PLAN_KEY, planText(S('Ramen'), 6000));   // the other tab's page saves an edit
  board.set(FAV_KEY, JSON.stringify([{ en: 'Pho', display: 'Pho', recipeId: 42 }]));
  await wait(80);
  const told = planner.events.filter(e => e.changed.length);
  assert.equal(told.length, 1, 'one message for the whole batch of writes');
  assert.deepEqual([...told[0].changed].sort(), ['favs', 'plan']);
  assert.equal(told[0].source, 'tab', 'not said as another device');
  assert.equal(planner.net.calls, calls, 'no network: no loop between tabs');
});

test('two tabs: undoing the import in the other tab brings this page back too', async () => {
  const w = await world();
  const phone = w.device(); await phone.round();
  phone.set(PLAN_KEY, planText(S('Paella'), 500)); await phone.round();
  const { planner, board } = twoTabs(w, { [PLAN_KEY]: planText(S('Sarmale'), 1000) });
  await board.round();
  assert.equal(board.state(), 'needsImport');
  const r = await board.ctl.importNow();
  assert.equal(r.ok, true, JSON.stringify(r));
  await wait(80);
  assert.equal(slotSig(planner.plan().slots), slotSig(S('Paella')), 'after the import the browser shows the account plan');
  planner.events.length = 0;
  await board.ctl.undoImport();
  await wait(80);
  assert.equal(slotSig(planner.plan().slots), slotSig(S('Sarmale')), 'after the undo the browser is back to its own plan');
  assert.ok(planner.events.some(e => e.changed.includes('plan')), 'and this page is told, to show it');
});
