// V3-D3 — api/sync.js + api/_lib/sync.js (plan phase D, package D3).
// The handler runs against the REAL staged migrations on in-memory PostgreSQL
// (tests/account/helpers/household-pg.mjs), so these are end-to-end checks of
// the route: switch, sessions, validation, error mapping, rate limits, two
// devices of one account, import and undo. No network.
//   node --test tests/account/sync-api.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

Object.assign(process.env, { SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: 'offline-test-placeholder', MP_FEATURES: 'accounts,sync' });
const { createHandler, LIMITS } = await import('../../api/sync.js');
const { planRequest, mapDbError, isMonday, MAX_ITEMS } = await import('../../api/_lib/sync.js');
const { syncDb, addUser, pgDeps } = await import('./helpers/household-pg.mjs');
const { parseFeatures } = await import('../../api/_lib/features.js');

function call(handler, { method = 'GET', token, body, query = {} } = {}) {
  const res = { statusCode: 200, headers: {}, body: undefined,
    status(n) { this.statusCode = n; return this; }, json(b) { this.body = b; return this; }, setHeader(k, v) { this.headers[k] = v; } };
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  return handler({ method, headers, body, query }, res).then(() => res);
}

async function setup(opts) {
  const db = await syncDb(opts);
  const sessions = new Map();
  const mi = await addUser(db, 'mihai@example.org', { premiumUntil: 0 });
  const an = await addUser(db, 'ana@example.org', { premiumUntil: 1700000000000 });   // expired
  sessions.set('tok-mi', mi); sessions.set('tok-mi-2', mi); sessions.set('tok-an', an);
  return { db, sessions, ids: { mi, an }, h: createHandler(pgDeps(db, sessions)) };
}
const slots = name => ({ d1l: { en: name, raw: name, recipeId: 12 } });

test('switch: off unless accounts AND sync are on', async () => {
  assert.deepEqual([...parseFeatures('sync')], [], 'sync alone is ignored');
  assert.deepEqual([...parseFeatures('accounts,sync')].sort(), ['accounts', 'sync']);
  assert.deepEqual([...parseFeatures('accounts,household,sync,pro')].sort(), ['accounts', 'household', 'pro', 'sync']);
  const { h } = await setup();
  for (const flags of ['', 'accounts', 'sync', 'accounts,household']) {
    process.env.MP_FEATURES = flags;
    const r = await call(h, { token: 'tok-mi' });
    assert.deepEqual([r.statusCode, r.body], [404, { error: 'not_enabled' }], flags);
    assert.equal(r.headers['Cache-Control'], 'no-store');
  }
  process.env.MP_FEATURES = 'accounts,sync';
});

test('sessions and methods: no token, a bad token, a revoked session; GET/POST only', async () => {
  const { h, sessions } = await setup();
  assert.equal((await call(h, {})).statusCode, 401);
  assert.equal((await call(h, { token: 'nope' })).statusCode, 401);
  sessions.delete('tok-mi-2');
  assert.deepEqual((await call(h, { token: 'tok-mi-2' })).body, { error: 'invalid_session' });
  const del = await call(h, { method: 'DELETE', token: 'tok-mi' });
  assert.equal(del.statusCode, 405);
  assert.equal(del.headers.Allow, 'GET, POST');
});

test('GET: everything, then only what changed; the cursor is checked', async () => {
  const { h, ids } = await setup();
  let r = await call(h, { token: 'tok-mi' });
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.user, ids.mi);
  assert.equal(r.body.rev, 0);
  assert.equal(r.body.premium, true);
  for (const bad of ['-1', 'abc', '1e3', '9'.repeat(16)]) {
    assert.deepEqual((await call(h, { token: 'tok-mi', query: { since: bad } })).body, { error: 'invalid_since' }, bad);
  }
  assert.equal((await call(h, { token: 'tok-mi', query: { since: ['1', '2'] } })).statusCode, 400, 'repeated parameter');
  r = await call(h, { method: 'POST', token: 'tok-mi', body: { action: 'push', items: [{ k: 'fav', i: 'Moussaka', v: 'Musaca' }] } });
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.rev, 1);
  r = await call(h, { token: 'tok-mi-2', query: { since: '0' } });
  assert.deepEqual(r.body.items, [{ k: 'fav', i: 'Moussaka', v: 'Musaca', on: true }]);
  r = await call(h, { token: 'tok-mi-2', query: { since: '1' } });
  assert.deepEqual(r.body.items, [], 'nothing new after revision 1');
});

test('POST validation: only known actions and fields; bad shapes never reach the database', async () => {
  const { h, db } = await setup();
  const bad = [
    [null, 'invalid_body'], ['text', 'invalid_body'], [[], 'invalid_body'],
    [{ action: 'drop' }, 'unknown_action'],
    [{ action: 'push' }, 'empty'],
    [{ action: 'push', user_id: 'x', items: [{ k: 'fav', i: 'a' }] }, 'unknown_field'],
    [{ action: 'push', items: {} }, 'invalid_items'],
    [{ action: 'push', items: [{ k: 'fav', i: 'a', extra: 1 }] }, 'invalid_items'],
    [{ action: 'push', items: [{ k: 'ratings', i: 'a' }] }, 'invalid_items'],
    [{ action: 'push', items: [{ k: 'taste', i: '1', v: 'meh' }] }, 'invalid_items'],
    [{ action: 'push', items: [{ k: 'fav', i: 'a', on: 'yes' }] }, 'invalid_items'],
    [{ action: 'push', items: Array.from({ length: MAX_ITEMS + 1 }, (_, i) => ({ k: 'fav', i: 'r' + i })) }, 'invalid_items'],
    [{ action: 'push', weeks: [{ w: '2026-12-08', slots: slots('x'), s: 1 }] }, 'invalid_weeks'],
    [{ action: 'push', weeks: [{ w: '2026-12-07', slots: {}, s: 1 }] }, 'invalid_weeks'],
    [{ action: 'push', weeks: [{ w: '2026-12-07', slots: slots('x'), s: -1 }] }, 'invalid_weeks'],
    [{ action: 'push', plan: { slots: { d9l: { en: 'x' } }, s: 1 } }, 'invalid_plan'],
    [{ action: 'push', plan: { slots: { d1l: { en: 'x', onclick: 'y' } }, s: 1 } }, 'invalid_plan'],
    [{ action: 'push', plan: { slots: { d1l: {} }, s: 1 } }, 'invalid_plan'],
    [{ action: 'push', plan: { slots: {}, s: 1.5 } }, 'invalid_plan'],
    [{ action: 'push', plan: { slots: {}, s: 1, base: 'x' } }, 'invalid_plan'],
    [{ action: 'push', plan: { slots: {}, s: 1 }, import: 'yes' }, 'invalid_body'],
    [{ action: 'undo_import', id: 'not-a-uuid' }, 'invalid_id'],
    [{ action: 'undo_import', id: '7e1f0c34-6a4b-4d8e-9c1a-1b2c3d4e5f60', more: 1 }, 'unknown_field'],
  ];
  for (const [body, code] of bad) {
    const r = await call(h, { method: 'POST', token: 'tok-mi', body });
    assert.deepEqual([r.statusCode, r.body], [400, { error: code }], JSON.stringify(body).slice(0, 80));
  }
  // a JSON string body is parsed like an object
  const ok = await call(h, { method: 'POST', token: 'tok-mi', body: JSON.stringify({ action: 'push', items: [{ k: 'pantry', i: 'salt' }] }) });
  assert.equal(ok.statusCode, 200);
  assert.equal((await db.query(`select count(*)::int n from public.sync_items`)).rows[0].n, 1, 'only the valid call wrote');
  assert.equal(isMonday('2026-12-07'), true);
  assert.equal(isMonday('2026-02-30'), false);
  assert.equal(isMonday('2026-12-06'), false);
});

test('planRequest cleans what reaches the database (no extra fields, defaults)', () => {
  const c = planRequest({ action: 'push', plan: { slots: { d1l: { en: 'A', raw: 'A', recipeId: 5 } }, s: 10 }, items: [{ k: 'fav', i: 'A' }] });
  assert.deepEqual(c, { fn: 'sync_push', args: {
    p_plan: { slots: { d1l: { en: 'A', raw: 'A', recipeId: 5 } }, s: 10, base: -1 },
    p_items: [{ k: 'fav', i: 'A', v: null, on: true }], p_weeks: [], p_import: false } });
  assert.deepEqual(planRequest({ action: 'undo_import', id: '7E1F0C34-6A4B-4D8E-9C1A-1B2C3D4E5F60' }),
    { fn: 'sync_undo_import', args: { p_id: '7e1f0c34-6a4b-4d8e-9c1a-1b2c3d4e5f60' } });
});

test('database errors map to precise answers; unknown ones are a 500 without details', () => {
  assert.deepEqual(mapDbError({ message: 'sync:premium_needed' }), { status: 403, error: 'premium_needed' });
  assert.deepEqual(mapDbError({ message: 'sync:expired' }), { status: 410, error: 'expired' });
  assert.deepEqual(mapDbError({ message: 'sync:already_undone' }), { status: 409, error: 'already_undone' });
  assert.deepEqual(mapDbError({ code: 'PGRST301', message: 'JWT expired' }), { status: 401, error: 'invalid_session' });
  assert.deepEqual(mapDbError({ code: '23514', message: 'check' }), { status: 400, error: 'invalid_field' });
  assert.deepEqual(mapDbError({ code: 'XX000', message: 'boom with secrets' }), { status: 500, error: 'server' });
});

test('Premium: an expired account reads but cannot save (403), and is told so', async () => {
  const { h } = await setup();
  const g = await call(h, { token: 'tok-an' });
  assert.equal(g.statusCode, 200);
  assert.equal(g.body.premium, false);
  const p = await call(h, { method: 'POST', token: 'tok-an', body: { action: 'push', items: [{ k: 'fav', i: 'x' }] } });
  assert.deepEqual([p.statusCode, p.body], [403, { error: 'premium_needed' }]);
});

test('two devices of one account: the plan conflict keeps both versions; Ana never sees Mihai', async () => {
  const { h } = await setup();
  const first = await call(h, { method: 'POST', token: 'tok-mi', body: { action: 'push', plan: { slots: slots('Ciorbă'), s: 1000 } } });
  assert.equal(first.body.plan, 'saved');
  const seen = (await call(h, { token: 'tok-mi-2' })).body.plan;
  const a = await call(h, { method: 'POST', token: 'tok-mi', body: { action: 'push', plan: { slots: slots('Moussaka'), s: 2000, base: seen.rev } } });
  const b = await call(h, { method: 'POST', token: 'tok-mi-2', body: { action: 'push', plan: { slots: slots('Paella'), s: 1500, base: seen.rev } } });
  assert.deepEqual([a.body.plan, b.body.plan], ['saved', 'kept_account']);
  const g = (await call(h, { token: 'tok-mi' })).body;
  assert.equal(g.plan.slots.d1l.en, 'Moussaka');
  assert.deepEqual(g.versions.map(v => v.slots.d1l.en), ['Paella']);
  const ana = (await call(h, { token: 'tok-an' })).body;
  assert.equal(ana.plan, null);
  assert.deepEqual(ana.versions, []);
});

test('import, then undo: counts, the open import is offered, then gone; Ana cannot undo it', async () => {
  const { h } = await setup();
  const imp = await call(h, { method: 'POST', token: 'tok-mi', body: { action: 'push', import: true,
    plan: { slots: slots('Sarmale'), s: 5 }, items: [{ k: 'fav', i: 'Tacos', v: 'Tacos' }, { k: 'pantry', i: 'salt' }],
    weeks: [{ w: '2026-11-30', slots: slots('Gulaș'), s: 5 }] } });
  assert.equal(imp.statusCode, 200);
  assert.deepEqual(imp.body.import.counts, { items: 2, weeks: 1, plan: true, versions: 0 });
  const g = (await call(h, { token: 'tok-mi' })).body;
  assert.equal(g.import.id, imp.body.import.id);
  assert.ok(Date.parse(g.import.until) > Date.now() + 29 * 864e5);
  const other = await call(h, { method: 'POST', token: 'tok-an', body: { action: 'undo_import', id: imp.body.import.id } });
  assert.deepEqual([other.statusCode, other.body], [404, { error: 'not_found' }]);
  const u = await call(h, { method: 'POST', token: 'tok-mi', body: { action: 'undo_import', id: imp.body.import.id } });
  assert.equal(u.statusCode, 200);
  const again = await call(h, { method: 'POST', token: 'tok-mi', body: { action: 'undo_import', id: imp.body.import.id } });
  assert.deepEqual([again.statusCode, again.body], [409, { error: 'already_undone' }]);
  const after = (await call(h, { token: 'tok-mi' })).body;
  assert.equal(after.import, null);
  assert.deepEqual(after.items, []);
  assert.deepEqual(after.weeks, []);
  assert.deepEqual(after.plan.slots, {});
});

test('rate limits: per account, reads and writes counted apart', async () => {
  assert.ok(LIMITS.read >= 120 * 3, 'a check every 30 s on three devices fits');
  const { h } = await setup();
  let last;
  for (let i = 0; i <= LIMITS.write; i++) {
    last = await call(h, { method: 'POST', token: 'tok-an', body: { action: 'push', items: [{ k: 'fav', i: 'x' }] } });
  }
  assert.equal(last.statusCode, 429);
  assert.ok(Number(last.headers['Retry-After']) > 0);
  assert.equal((await call(h, { token: 'tok-an' })).statusCode, 200, 'reading still works');
});
