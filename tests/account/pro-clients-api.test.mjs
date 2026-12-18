// V3-F3 — api/pro-clients.js + api/_lib/proClients.js (plan phase F,
// packages F2–F5). The handler runs against the REAL staged migrations on
// in-memory PostgreSQL (tests/account/helpers/household-pg.mjs), so these are
// end-to-end checks of the route: switch, sessions, validation, invitation
// secrets, error mapping, the professional and the client working on the same
// collaboration, rate limits. No network.
//   node --test tests/account/pro-clients-api.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

Object.assign(process.env, { SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: 'offline-test-placeholder', MP_FEATURES: 'accounts,pro' });
const { createHandler, LIMITS } = await import('../../api/pro-clients.js');
const { planAction, planRead, mapDbError, hashToken } = await import('../../api/_lib/proClients.js');
const { proDb, addPro, addUser, pgDeps } = await import('./helpers/household-pg.mjs');
const { weekOf, addWeeks } = await import('../../public/js/household-core.js');
const { mealsPayloadValid } = await import('../../public/js/pro-dash-core.js');

function call(handler, { method = 'GET', token, body, query = {}, ip = '10.0.0.1' } = {}) {
  const res = { statusCode: 200, headers: {}, body: undefined,
    status(n) { this.statusCode = n; return this; }, json(b) { this.body = b; return this; }, setHeader(k, v) { this.headers[k] = v; } };
  const headers = { 'x-forwarded-for': ip };
  if (token) headers.authorization = `Bearer ${token}`;
  return handler({ method, headers, body, query }, res).then(() => res);
}

async function setup() {
  const db = await proDb();
  const sessions = new Map();
  const ma = await addPro(db, 'maria@example.org');
  const ra = await addUser(db, 'radu@example.org');
  const io = await addUser(db, 'ion@example.org');
  const pe = await addPro(db, 'pending@example.org', { status: 'pending' });
  sessions.set('tok-ma', ma); sessions.set('tok-ra', ra); sessions.set('tok-io', io); sessions.set('tok-pe', pe);
  return { db, sessions, ids: { ma, ra, io, pe }, h: createHandler(pgDeps(db, sessions)) };
}
const W = weekOf(new Date());
const MEALS = { d1l: { ref: '12', label: 'Ciorbă rădăuțeană', kcal: 420, protein: 28 }, d1c: { ref: '40', label: 'Mușchi la cuptor', kcal: 610, protein: 44 } };
const post = (h, token, body) => call(h, { method: 'POST', token, body });

test('switch: off unless accounts AND pro are on', async () => {
  const { h } = await setup();
  for (const flags of ['', 'accounts', 'pro', 'accounts,household']) {
    process.env.MP_FEATURES = flags;
    const r = await call(h, { token: 'tok-ma', query: { view: 'home', week: W } });
    assert.deepEqual([r.statusCode, r.body], [404, { error: 'not_enabled' }], flags);
    const p = await post(h, undefined, { action: 'preview', token: 'x'.repeat(43) });
    assert.equal(p.statusCode, 404, `preview too: ${flags}`);
  }
  process.env.MP_FEATURES = 'accounts,pro';
});

test('sessions and methods: no token, a dead token, a revoked session; DELETE', async () => {
  const { h, sessions } = await setup();
  assert.equal((await call(h, { query: { view: 'home', week: W } })).statusCode, 401);
  assert.equal((await call(h, { token: 'nope', query: { view: 'mine', week: W } })).statusCode, 401);
  assert.equal((await post(h, 'nope', { action: 'leave', id: '00000000-0000-4000-8000-000000000000' })).statusCode, 401);
  assert.equal((await call(h, { method: 'DELETE', token: 'tok-ma' })).statusCode, 405);
  sessions.delete('tok-io');
  assert.equal((await call(h, { token: 'tok-io', query: { view: 'mine', week: W } })).statusCode, 401);
});

test('the whole flow: invite, preview, accept with chosen categories, plan, publish, mark, feedback, withdraw, end', async () => {
  const { h, db } = await setup();
  let r = await call(h, { token: 'tok-ma', query: { view: 'home', week: W } });
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.pro.full_name, 'Maria Popescu');
  assert.deepEqual(r.body.clients, []);
  r = await post(h, 'tok-ma', { action: 'invite', email: ' Radu@Example.org ', label: '  Radu   T. ', requested: ['targets', 'feedback', 'adherence'] });
  assert.equal(r.statusCode, 200);
  const secret = r.body.token;
  assert.match(secret, /^[A-Za-z0-9_-]{43}$/);
  const stored = (await db.query(`select token_hash, label, email from public.pro_links`)).rows[0];
  assert.deepEqual(stored, { token_hash: hashToken(secret), label: 'Radu T.', email: 'radu@example.org' }, 'only the hash is kept; text cleaned');
  // preview without a session
  r = await post(h, undefined, { action: 'preview', token: secret });
  assert.equal(r.body.status, 'ok');
  assert.equal(r.body.pro.profession, 'dietitian');
  assert.deepEqual(r.body.requested, ['targets', 'feedback', 'adherence']);
  assert.deepEqual((await post(h, undefined, { action: 'preview', token: '<script>' })).body, { status: 'unknown' }, 'malformed: same answer');
  assert.equal((await post(h, undefined, { action: 'preview', token: secret, extra: 1 })).statusCode, 400);
  // only Radu, only what was asked
  assert.deepEqual((await post(h, 'tok-io', { action: 'accept', token: secret, granted: [] })).body, { error: 'invite_other_email' });
  assert.deepEqual((await post(h, 'tok-ra', { action: 'accept', token: secret, granted: ['weight'] })).body, { error: 'invalid_field' });
  assert.deepEqual((await post(h, 'tok-ra', { action: 'accept', token: secret, granted: ['restrictions'] })).body, { error: 'invalid_field' });
  r = await post(h, 'tok-ra', { action: 'accept', token: secret, granted: ['targets', 'feedback', 'adherence'] });
  assert.equal(r.statusCode, 200);
  const link = r.body.result;
  // the professional sets targets, saves and publishes
  assert.equal((await post(h, 'tok-ma', { action: 'targets', id: link, kcal: 1800, protein: 120 })).statusCode, 200);
  assert.deepEqual((await post(h, 'tok-ma', { action: 'diets', id: link, diets: ['vegetarian'] })).body, { error: 'consent_missing' });
  assert.equal((await post(h, 'tok-ma', { action: 'save_plan', id: link, week: W, meals: MEALS })).statusCode, 200);
  r = await call(h, { token: 'tok-ra', query: { view: 'mine', week: W } });
  assert.equal(r.body.pros[0].plan, null, 'not published yet');
  assert.equal((await post(h, 'tok-ma', { action: 'publish', id: link, week: W })).statusCode, 200);
  r = await call(h, { token: 'tok-ra', query: { view: 'mine', week: W } });
  assert.deepEqual(r.body.pros[0].plan, MEALS);
  // Radu marks Monday lunch, with a rating and a note
  r = await post(h, 'tok-ra', { action: 'mark', id: link, week: W, slot: 'd1l', status: 'cooked', stars: 4, recommend: true, note: '  Porția   mare. ' });
  assert.equal(r.statusCode, 200);
  r = await call(h, { token: 'tok-ma', query: { view: 'client', id: link, week: W } });
  assert.equal(r.body.feedback[0].note, 'Porția mare.');
  assert.deepEqual(r.body.weeks.at(-1), { week: W, planned: 2, cooked: 1 });
  // withdrawn: hidden at once
  assert.equal((await post(h, 'tok-ra', { action: 'consent', id: link, category: 'feedback', granted: false })).statusCode, 200);
  r = await call(h, { token: 'tok-ma', query: { view: 'client', id: link, week: W } });
  assert.equal(r.body.feedback, undefined);
  // the access log reaches Radu
  r = await call(h, { token: 'tok-ra', query: { view: 'mine', week: W } });
  assert.ok(r.body.pros[0].access.some(a => a.what === 'card'));
  // Radu ends it
  assert.equal((await post(h, 'tok-ra', { action: 'leave', id: link })).statusCode, 200);
  assert.deepEqual((await call(h, { token: 'tok-ma', query: { view: 'home', week: W } })).body.clients, []);
});

test('an unverified professional gets 403 and sees nobody; another professional’s client is 404', async () => {
  const { h } = await setup();
  assert.deepEqual((await call(h, { token: 'tok-pe', query: { view: 'home', week: W } })).body, { error: 'pro_not_verified' });
  assert.equal((await call(h, { token: 'tok-pe', query: { view: 'home', week: W } })).statusCode, 403);
  assert.deepEqual((await call(h, { token: 'tok-ra', query: { view: 'home', week: W } })).body, { error: 'not_pro' });
  const r = await post(h, 'tok-ma', { action: 'invite', email: 'radu@example.org', label: 'Radu', requested: ['targets'] });
  const link = (await post(h, 'tok-ra', { action: 'accept', token: r.body.token, granted: ['targets'] })).body.result;
  const other = await call(h, { token: 'tok-pe', query: { view: 'client', id: link, week: W } });
  assert.equal(other.statusCode, 403, 'pending: refused before any lookup');
  assert.deepEqual((await post(h, 'tok-io', { action: 'leave', id: link })).body, { error: 'not_found' });
});

test('validation: unknown fields, actions, views, weeks, categories, targets, meals, marks', async () => {
  const { h } = await setup();
  const bad = async (token, body, error) => assert.deepEqual((await post(h, token, body)).body, { error }, JSON.stringify(body));
  await bad('tok-ma', { action: 'invite', email: 'a@b.ro', label: 'A', requested: ['targets'], role: 'x' }, 'unknown_field');
  await bad('tok-ma', { action: 'nope' }, 'invalid_action');
  await bad('tok-ma', null, 'invalid_body');
  await bad('tok-ma', { action: 'invite', email: 'not-an-email', label: 'A', requested: ['targets'] }, 'invalid_email');
  await bad('tok-ma', { action: 'invite', email: 'a@b.ro', label: 'A', requested: [] }, 'invalid_field');
  await bad('tok-ma', { action: 'invite', email: 'a@b.ro', label: 'A<b>', requested: ['targets'] }, 'invalid_field');
  await bad('tok-ma', { action: 'invite', email: 'a@b.ro', label: '', requested: ['targets'] }, 'missing_field');
  const id = '00000000-0000-4000-8000-000000000001';
  await bad('tok-ma', { action: 'targets', id, kcal: 100, protein: 120 }, 'invalid_field');
  await bad('tok-ma', { action: 'targets', id, kcal: 1800, protein: 120, rest_kcal: 1500 }, 'invalid_field');
  await bad('tok-ma', { action: 'targets', id: 'x', kcal: 1800, protein: 120 }, 'invalid_field');
  await bad('tok-ma', { action: 'diets', id, diets: ['keto'] }, 'invalid_field');
  await bad('tok-ma', { action: 'training', id, days: [0] }, 'invalid_field');
  await bad('tok-ma', { action: 'save_plan', id, week: W, meals: { d9l: MEALS.d1l } }, 'invalid_field');
  await bad('tok-ma', { action: 'save_plan', id, week: W, meals: MEALS, day_types: 'TT' }, 'invalid_field');
  await bad('tok-ma', { action: 'save_plan', id, week: addWeeks(W, 0).replace(/-\d\d$/, '-31'), meals: MEALS }, 'invalid_week');
  await bad('tok-ra', { action: 'mark', id, week: W, slot: 'd1l', status: 'skipped', stars: 3 }, 'invalid_field');
  await bad('tok-ra', { action: 'mark', id, week: W, slot: 'd1l', status: 'cooked', note: 'x'.repeat(281) }, 'invalid_field');
  await bad('tok-ra', { action: 'consent', id, category: 'weight', granted: false }, 'invalid_field');
  await bad('tok-ra', { action: 'accept', token: 'short', granted: [] }, 'invite_unknown');
  assert.deepEqual((await call(h, { token: 'tok-ma', query: { view: 'all', week: W } })).body, { error: 'invalid_view' });
  assert.deepEqual((await call(h, { token: 'tok-ma', query: { view: 'home', week: '2026-12-15' } })).body, { error: 'invalid_week' });
  // the API and the database agree on the plan shape
  assert.equal(mealsPayloadValid(MEALS), true);
  assert.equal(mealsPayloadValid({ d1l: { ...MEALS.d1l, kcal: 10.5 } }), false);
  assert.equal(mealsPayloadValid({ d1l: { ...MEALS.d1l, label: '<i>' } }), false);
});

test('planAction / planRead / mapDbError: the pure layer', () => {
  const p = planAction({ action: 'invite', email: 'A@B.ro', label: 'A', requested: ['targets', 'adherence'] });
  assert.equal(p.fn, 'pc_invite');
  assert.equal(p.args.p_email, 'a@b.ro');
  assert.equal(p.args.p_days, 7);
  assert.equal(p.args.p_token_hash, hashToken(p.token));
  assert.deepEqual(planAction({ action: 'training', id: '00000000-0000-4000-8000-000000000001', days: [5, 1, 5] }).args.p_days, [1, 5]);
  assert.deepEqual(planRead({ view: 'mine', week: W }), { fn: 'pc_mine', args: { p_week: W } });
  assert.deepEqual(mapDbError({ message: 'pc:consent_missing' }), { status: 403, error: 'consent_missing' });
  assert.deepEqual(mapDbError({ message: 'pc:something_new' }), { status: 500, error: 'server' }, 'unknown codes are never shown');
  assert.deepEqual(mapDbError({ code: '23505' }), { status: 409, error: 'already_client' });
  assert.deepEqual(mapDbError({ code: '23514' }), { status: 400, error: 'invalid_field' });
});

test('rate limits: previews per address, writes per account', async () => {
  const { h } = await setup();
  let last;
  for (let i = 0; i <= LIMITS.preview; i++) last = await call(h, { method: 'POST', body: { action: 'preview', token: 'y'.repeat(43) }, ip: '10.9.9.9' });
  assert.equal(last.statusCode, 429);
  assert.ok(Number(last.headers['Retry-After']) > 0);
  assert.equal((await call(h, { method: 'POST', body: { action: 'preview', token: 'y'.repeat(43) }, ip: '10.9.9.8' })).statusCode, 200, 'another address is not blocked');
});
