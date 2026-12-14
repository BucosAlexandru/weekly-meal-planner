// V3-E1 — api/household.js + api/_lib/household.js (plan phase E).
// The handler runs against the REAL staged migrations on in-memory PostgreSQL
// (tests/account/helpers/household-pg.mjs), so these are end-to-end checks of
// the route: switch, sessions, validation, invitation secrets, error mapping,
// rate limits, two members working on the same household. No network.
//   node --test tests/account/household-api.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

Object.assign(process.env, { SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: 'offline-test-placeholder', MP_FEATURES: 'accounts,household' });
const { createHandler, LIMITS } = await import('../../api/household.js');
const { planAction, mapDbError, hashToken, text } = await import('../../api/_lib/household.js');
const { householdDb, addUser, pgDeps } = await import('./helpers/household-pg.mjs');
const { weekOf, voteWeekFor, addWeeks } = await import('../../public/js/household-core.js');
const { parseFeatures } = await import('../../api/_lib/features.js');

function call(handler, { method = 'GET', token, body, query = {}, ip = '10.0.0.1' } = {}) {
  const res = { statusCode: 200, headers: {}, body: undefined,
    status(n) { this.statusCode = n; return this; }, json(b) { this.body = b; return this; }, setHeader(k, v) { this.headers[k] = v; } };
  const headers = { 'x-forwarded-for': ip };
  if (token) headers.authorization = `Bearer ${token}`;
  return handler({ method, headers, body, query }, res).then(() => res);
}

async function setup() {
  const db = await householdDb();
  const sessions = new Map();
  const mi = await addUser(db, 'mihai@example.org', { premiumUntil: 0 });
  const an = await addUser(db, 'ana@example.org');
  const io = await addUser(db, 'ion@example.org');
  sessions.set('tok-mi', mi); sessions.set('tok-an', an); sessions.set('tok-io', io);
  return { db, sessions, ids: { mi, an, io }, h: createHandler(pgDeps(db, sessions)) };
}
const W = weekOf(new Date());

test('switch: off unless accounts AND household are on', async () => {
  assert.deepEqual([...parseFeatures('household')], [], 'household alone is ignored');
  assert.deepEqual([...parseFeatures('accounts,household')].sort(), ['accounts', 'household']);
  const { h } = await setup();
  for (const flags of ['', 'accounts', 'household', 'accounts,pro']) {
    process.env.MP_FEATURES = flags;
    const r = await call(h, { token: 'tok-mi', query: { week: W } });
    assert.deepEqual([r.statusCode, r.body], [404, { error: 'not_enabled' }], flags);
  }
  process.env.MP_FEATURES = 'accounts,household';
});

test('sessions: no token, a bad token and a revoked session are refused; methods', async () => {
  const { h, sessions } = await setup();
  assert.equal((await call(h, { query: { week: W } })).statusCode, 401);
  assert.equal((await call(h, { token: 'nope', query: { week: W } })).statusCode, 401);
  assert.equal((await call(h, { token: 'nope', query: { rev: '1' } })).statusCode, 401, 'polling with a dead token');
  assert.equal((await call(h, { method: 'POST', token: 'nope', body: { action: 'leave' } })).statusCode, 401);
  assert.equal((await call(h, { method: 'DELETE', token: 'tok-mi' })).statusCode, 405);
  sessions.delete('tok-io');
  assert.equal((await call(h, { method: 'POST', token: 'tok-io', body: { action: 'create', name: 'x', display_name: 'y' } })).statusCode, 401);
});

test('the whole flow: create, invite by email, preview, accept, shared plan, list, vote', async () => {
  const { h, ids } = await setup();
  let r = await call(h, { token: 'tok-mi', query: { week: W } });
  assert.deepEqual(r.body, { household: null });
  r = await call(h, { method: 'POST', token: 'tok-mi', body: { action: 'create', name: '  Familia   N. ', display_name: 'Mihai', children: 2, view_week: W } });
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.state.household.name, 'Familia N.', 'spaces cleaned');
  // invitation: the secret comes back once; the database keeps only its hash
  r = await call(h, { method: 'POST', token: 'tok-mi', body: { action: 'invite', email: 'Ana@Example.org', view_week: W } });
  const secret = r.body.token;
  assert.match(secret, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(r.body.state.invites[0].email, 'ana@example.org');
  assert.ok(!JSON.stringify(r.body.state).includes(secret), 'the secret is not in the state');
  // the link preview, without a session
  r = await call(h, { method: 'POST', body: { action: 'preview', token: secret } });
  assert.deepEqual(r.body, { status: 'ok', household_name: 'Familia N.', inviter: 'Mihai', for_email: true });
  r = await call(h, { method: 'POST', body: { action: 'preview', token: 'x'.repeat(43) } });
  assert.deepEqual(r.body, { status: 'unknown' });
  r = await call(h, { method: 'POST', body: { action: 'preview', token: '<script>' } });
  assert.deepEqual(r.body, { status: 'unknown' }, 'malformed: same answer, no database call');
  // someone else cannot use it
  r = await call(h, { method: 'POST', token: 'tok-io', body: { action: 'accept', token: secret, display_name: 'Ion' } });
  assert.deepEqual([r.statusCode, r.body.error], [403, 'invite_other_email']);
  r = await call(h, { method: 'POST', token: 'tok-an', body: { action: 'accept', token: secret, display_name: 'Ana', view_week: W } });
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.body.state.members.map(m => m.display_name), ['Mihai', 'Ana']);
  assert.deepEqual(r.body.state.invites, [], 'members never see invitations');
  r = await call(h, { method: 'POST', body: { action: 'preview', token: secret } });
  assert.equal(r.body.status, 'used');
  // shared plan
  r = await call(h, { method: 'POST', token: 'tok-an', body: { action: 'set_plan', week: W, slots: { d1l: { ref: '12', label: 'Minestrone' }, d2c: null } } });
  assert.equal(r.statusCode, 200);
  r = await call(h, { method: 'POST', token: 'tok-an', body: { action: 'set_cook', week: W, slot: 'd1l', user_id: ids.an } });
  r = await call(h, { method: 'POST', token: 'tok-mi', body: { action: 'set_present', week: W, slot: 'd1l', user_id: ids.mi, present: false, view_week: W } });
  const d1l = r.body.state.slots.find(s => s.slot === 'd1l');
  assert.deepEqual([d1l.recipe_ref, d1l.cook_id, d1l.absent], ['12', ids.an, [ids.mi]]);
  // list
  r = await call(h, { method: 'POST', token: 'tok-mi', body: { action: 'list_add', label: 'Cartofi', qty: '3 kg', aisle: 'Legume' } });
  const itemId = r.body.result;
  assert.equal(typeof itemId, 'number');
  const [a, b] = await Promise.all([
    call(h, { method: 'POST', token: 'tok-mi', body: { action: 'list_check', id: itemId, checked: true } }),
    call(h, { method: 'POST', token: 'tok-an', body: { action: 'list_check', id: itemId, checked: true } }),
  ]);
  assert.deepEqual([a.statusCode, b.statusCode, a.body.result.checked, b.body.result.checked], [200, 200, true, true]);
  // vote (for the week a new vote is for right now)
  const vw = voteWeekFor(new Date());
  r = await call(h, { method: 'POST', token: 'tok-an', body: { action: 'poll_start', week: vw, candidates: [{ ref: '12', label: 'Mușchi' }, { ref: '40', label: 'Ciorbă' }, { ref: '7', label: 'Mămăligă' }] } });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  r = await call(h, { method: 'POST', token: 'tok-mi', body: { action: 'vote', week: vw, choice: '40', view_week: weekOf(new Date()) } });
  assert.equal(r.statusCode, 200);
  const poll = r.body.state.polls.find(p => p.week === vw);
  assert.deepEqual([poll.counts, poll.mine], [{ 40: 1 }, '40']);
  r = await call(h, { method: 'POST', token: 'tok-an', body: { action: 'poll_start', week: vw, candidates: [{ ref: '1', label: 'a' }, { ref: '2', label: 'b' }] } });
  assert.deepEqual([r.statusCode, r.body.error], [409, 'poll_exists']);
  // polling number moves
  const rev1 = (await call(h, { token: 'tok-an', query: { rev: '1' } })).body.rev;
  await call(h, { method: 'POST', token: 'tok-mi', body: { action: 'list_add', label: 'Pâine' } });
  const rev2 = (await call(h, { token: 'tok-an', query: { rev: '1' } })).body.rev;
  assert.ok(rev2 > rev1);
  assert.deepEqual((await call(h, { token: 'tok-io', query: { rev: '1' } })).body, { rev: null });
});

test('errors are precise and safe; nothing internal leaks', async () => {
  const { h } = await setup();
  const post = (token, body) => call(h, { method: 'POST', token, body });
  let r = await post('tok-an', { action: 'create', name: 'Casa', display_name: 'Ana' });
  assert.deepEqual([r.statusCode, r.body], [403, { error: 'premium_needed' }]);
  r = await post('tok-an', { action: 'list_add', label: 'x' });
  assert.deepEqual([r.statusCode, r.body], [404, { error: 'no_household' }]);
  r = await post('tok-mi', { action: 'accept', token: 'y'.repeat(43), display_name: 'M' });
  assert.deepEqual([r.statusCode, r.body], [404, { error: 'invite_unknown' }]);
  r = await post('tok-mi', { action: 'nuke' });
  assert.deepEqual([r.statusCode, r.body], [400, { error: 'invalid_action' }]);
  r = await post('tok-mi', { action: 'create', name: 'x', display_name: 'y', role: 'admin' });
  assert.deepEqual([r.statusCode, r.body], [400, { error: 'unknown_field' }]);
  r = await post('tok-mi', { action: 'create', name: '<b>x</b>', display_name: 'y' });
  assert.deepEqual([r.statusCode, r.body], [400, { error: 'invalid_field' }]);
  r = await post('tok-mi', 'not json');
  assert.deepEqual([r.statusCode, r.body], [400, { error: 'invalid_body' }]);
  r = await call(h, { token: 'tok-mi', query: { week: '2026-12-15' } });
  assert.deepEqual([r.statusCode, r.body], [400, { error: 'invalid_week' }]);
  // unexpected database failure: generic 500, no message
  const broken = createHandler({ getUser: async () => ({ id: 'x' }), rpc: async () => ({ data: null, error: { code: 'XX000', message: 'secret internals: relation "tokens" …' } }) });
  const orig = console.error; console.error = () => {};
  r = await call(broken, { token: 'tok-mi', query: { week: W } });
  console.error = orig;
  assert.deepEqual([r.statusCode, r.body], [500, { error: 'server' }]);
});

test('validation (planAction): every action, refused shapes', () => {
  const bad = [
    { action: 'create', name: '', display_name: 'a' }, { action: 'create', name: 'a', display_name: 'a', children: 13 },
    { action: 'create', name: 'a'.repeat(61), display_name: 'a' }, { action: 'update' },
    { action: 'invite', email: 'not-an-email' }, { action: 'revoke', id: '1' }, { action: 'accept', token: 'short', display_name: 'a' },
    { action: 'remove', user_id: 'x' }, { action: 'set_role', user_id: '11111111-1111-4111-8111-111111111111', role: 'owner' },
    { action: 'set_plan', week: W, slots: { d9l: null } }, { action: 'set_plan', week: W, slots: { d1l: { ref: '1', cook: 'x' } } },
    { action: 'set_plan', week: W, slots: { d1l: {} } }, { action: 'set_plan', week: W, slots: [] },
    { action: 'set_cook', week: W, slot: 'd1l', user_id: 'me' }, { action: 'set_present', week: W, slot: 'd1l', user_id: '11111111-1111-4111-8111-111111111111', present: 'no' },
    { action: 'list_add', label: 'x'.repeat(81) }, { action: 'list_check', id: '3', checked: true }, { action: 'list_check', id: 0, checked: true },
    { action: 'list_from_plan', items: [{ label: 'a', price: 3 }] }, { action: 'list_from_plan', items: Array.from({ length: 201 }, () => ({ label: 'a' })) },
    { action: 'poll_start', week: W, candidates: [{ ref: '1', label: 'a' }] }, { action: 'poll_start', week: W, candidates: [{ ref: '1', label: 'a' }, { ref: '1', label: 'b' }] },
    { action: 'poll_start', week: '2020-01-06', candidates: [{ ref: '1', label: 'a' }, { ref: '2', label: 'b' }] },
    { action: 'vote', week: W, choice: '' }, { action: 'list_add', label: 'a\u0007b' },
  ];
  for (const b of bad) assert.throws(() => planAction(b), /./, JSON.stringify(b));
  // the invitation token is random each time; only the hash goes to the database
  const i1 = planAction({ action: 'invite' }); const i2 = planAction({ action: 'invite', email: null });
  assert.notEqual(i1.token, i2.token);
  assert.equal(i1.args.p_token_hash, hashToken(i1.token));
  assert.equal(i1.args.p_email, null);
  assert.equal(planAction({ action: 'accept', token: i1.token, display_name: 'Ana' }).args.p_token_hash, i1.args.p_token_hash);
  // the vote closes Friday 20:00 Romanian time of the chosen week
  const p = planAction({ action: 'poll_start', week: '2027-01-04', candidates: [{ ref: '1', label: 'a' }, { ref: '2', label: 'b' }] }, new Date('2027-01-05T10:00:00Z'));
  assert.equal(p.args.p_closes_at, '2027-01-08T18:00:00.000Z', 'winter: UTC+2');
  const s = planAction({ action: 'poll_start', week: '2027-06-07', candidates: [{ ref: '1', label: 'a' }, { ref: '2', label: 'b' }] }, new Date('2027-06-07T10:00:00Z'));
  assert.equal(s.args.p_closes_at, '2027-06-11T17:00:00.000Z', 'summer: UTC+3');
  assert.equal(text('  a \n b  ', 10), 'a b');
});

test('error mapping table', () => {
  assert.deepEqual(mapDbError({ message: 'hh:last_admin' }), { status: 409, error: 'last_admin' });
  assert.deepEqual(mapDbError({ message: 'hh:invite_expired' }), { status: 410, error: 'invite_expired' });
  assert.deepEqual(mapDbError({ message: 'hh:something_new' }), { status: 500, error: 'server' });
  assert.deepEqual(mapDbError({ code: '23514', message: 'new row violates check constraint' }), { status: 400, error: 'invalid_field' });
  assert.deepEqual(mapDbError(null), { status: 500, error: 'server' });
});

test('rate limits: the link preview is limited per address', async () => {
  const { h } = await setup();
  let last;
  for (let i = 0; i <= LIMITS.preview; i++) last = await call(h, { method: 'POST', ip: '203.0.113.9', body: { action: 'preview', token: 'z'.repeat(43) } });
  assert.equal(last.statusCode, 429);
  assert.ok(Number(last.headers['Retry-After']) > 0);
  const other = await call(h, { method: 'POST', ip: '203.0.113.10', body: { action: 'preview', token: 'z'.repeat(43) } });
  assert.equal(other.statusCode, 200, 'another address is not affected');
});

test('week helpers used by the page and the API agree', () => {
  assert.equal(weekOf(new Date(2026, 11, 17)), '2026-12-14');
  assert.equal(weekOf(new Date(2026, 11, 20)), '2026-12-14', 'Sunday belongs to the week that started Monday');
  assert.equal(addWeeks('2026-12-28', 1), '2027-01-04');
  assert.equal(voteWeekFor(new Date('2026-12-18T17:59:00Z')), '2026-12-14', 'Friday 19:59 in Bucharest: this week');
  assert.equal(voteWeekFor(new Date('2026-12-18T18:00:00Z')), '2026-12-21', 'Friday 20:00: next week');
  assert.equal(voteWeekFor(new Date('2026-12-20T21:59:00Z')), '2026-12-21', 'Sunday 23:59 in Bucharest');
  assert.equal(voteWeekFor(new Date('2026-12-20T22:00:00Z')), '2026-12-21', 'Monday 00:00 in Bucharest');
});

test('CI checks the new API files; the route is documented in the build check', () => {
  const ci = fs.readFileSync(new URL('../../.github/workflows/build-check.yml', import.meta.url), 'utf8');
  assert.match(ci, /api\/household\.js/);
  assert.match(ci, /api\/_lib\/household\.js/);
});

test('a unique-key race (create twice, two accepts at once) is "already in a household", not a server error', async () => {
  const { mapDbError } = await import('../../api/_lib/household.js');
  assert.deepEqual(mapDbError({ code: '23505', message: 'duplicate key value violates unique constraint "household_members_user_id_key"' }), { status: 409, error: 'already_in_household' });
});
