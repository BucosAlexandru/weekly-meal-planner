// V3 accounts — api/account.js, api/verify-access.js ({ purpose:'account' }),
// api/_lib/features.js, api/_lib/accountRoute.js.
// Offline: a fake Supabase Auth and a small in-memory PostgREST behind fetch
// (127.0.0.1 only). The database rules themselves (RLS, triggers) are tested on
// real PostgreSQL in tests/account/rls.test.mjs; here we check the handler:
// switches, sessions, validation, which credential each call uses, routing.
//   node --test tests/account/account-api.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const KEY = 'offline-test-placeholder';
Object.assign(process.env, { SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: KEY, MP_FEATURES: '' });

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const auth = { codes: new Map(), users: new Map(), sessions: new Map(), sent: [], revoked: [] };
const tables = { tokens: [], profiles: [], professional_profiles: [], consents: [], subscriptions: [], pro_documents: [] };
const calls = []; // { table, method, as }
let nextId = 1;

const newSession = email => {
  const at = 'at_' + crypto.randomBytes(10).toString('hex');
  auth.sessions.set(at, email);
  return { access_token: at, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'rt_' + at, user: auth.users.get(email) };
};
const filters = u => [...u.searchParams.entries()].filter(([k]) => !['select', 'order', 'on_conflict', 'limit'].includes(k));
const match = (row, fs) => fs.every(([col, f]) => {
  const [op, ...rest] = f.split('.'); const v = rest.join('.');
  if (op === 'eq') return String(row[col]) === v;
  if (op === 'is') return v === 'null' ? row[col] == null : String(row[col]) === v;
  throw new Error('fake: unsupported filter ' + f);
});

globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.origin !== 'http://127.0.0.1:9') throw new Error('blocked non-local fetch ' + u.origin);
  const h = new Headers(init.headers);
  const body = init.body ? JSON.parse(init.body) : null;
  if (u.pathname.startsWith('/auth/v1/')) {
    if (u.pathname === '/auth/v1/otp') {
      auth.codes.set(body.email, String(crypto.randomInt(100000, 999999))); auth.sent.push(body.email);
      if (!auth.users.has(body.email)) auth.users.set(body.email, { id: crypto.randomUUID(), email: body.email, aud: 'authenticated', role: 'authenticated' });
      return json(200, {});
    }
    if (u.pathname === '/auth/v1/verify') {
      if (auth.codes.get(body.email) !== body.token) return json(403, { code: 403, error_code: 'otp_expired', msg: 'invalid' });
      auth.codes.delete(body.email); return json(200, newSession(body.email));
    }
    if (u.pathname === '/auth/v1/user') {
      const email = auth.sessions.get((h.get('authorization') || '').replace(/^Bearer /, ''));
      return email ? json(200, auth.users.get(email)) : json(401, { code: 401, msg: 'bad jwt' });
    }
    if (u.pathname === '/auth/v1/logout') {
      const tok = (h.get('authorization') || '').replace(/^Bearer /, '');
      const email = auth.sessions.get(tok);
      if (u.searchParams.get('scope') === 'global') for (const [t, e] of auth.sessions) if (e === email) { auth.sessions.delete(t); auth.revoked.push(t); }
      return new Response(null, { status: 204 });
    }
    return json(404, { msg: 'fake auth: ' + u.pathname });
  }
  const table = u.pathname.split('/').pop();
  const rows = tables[table];
  const method = (init.method || 'GET').toUpperCase();
  const authz = (h.get('authorization') || '').replace(/^Bearer /, '');
  const as = authz === KEY ? 'service' : auth.sessions.has(authz) ? 'user:' + auth.sessions.get(authz) : 'invalid';
  calls.push({ table, method, as });
  if (as === 'invalid') return json(401, { code: 'PGRST301', message: 'JWT invalid' });
  const fs = filters(u);
  let out = [];
  if (method === 'HEAD') { // select(..., { count: 'exact', head: true })
    const n = rows.filter(r => match(r, fs)).length;
    return new Response(null, { status: 200, headers: { 'content-range': `*/${n}` } });
  }
  if (method === 'GET') out = rows.filter(r => match(r, fs));
  // tokens: return only the selected columns, as PostgREST does (V3-P3D: paid_until must be read)
  const sel = u.searchParams.get('select');
  if (method === 'GET' && table === 'tokens' && sel && sel !== '*') {
    const cols = sel.split(',').map(c => c.trim());
    out = out.map(r => Object.fromEntries(cols.filter(c => c in r).map(c => [c, r[c]])));
  }
  else if (method === 'PATCH') { out = rows.filter(r => match(r, fs)); out.forEach(r => Object.assign(r, body)); }
  else if (method === 'POST') {
    const ignore = (h.get('prefer') || '').includes('ignore-duplicates');
    for (const b of [].concat(body)) {
      const dup = b.user_id && table !== 'consents' && rows.find(r => r.user_id === b.user_id);
      if (dup) { if (ignore) continue; return json(409, { code: '23505', message: 'duplicate key' }); }
      const row = { id: nextId++, ...b };
      if (table === 'profiles') Object.assign(row, { onboarding_done: false, goals: [], cuisines: [], ...b });
      if (table === 'professional_profiles') Object.assign(row, { status: 'draft', ...b });
      if (table === 'consents') row.withdrawn_at = null;
      rows.push(row); out.push(row);
    }
  }
  if ((h.get('accept') || '').includes('vnd.pgrst.object')) {
    if (out.length === 0) return json(406, { code: 'PGRST116', message: '0 rows' });
    return json(200, out[0]);
  }
  return json(method === 'POST' ? 201 : 200, out);
};

for (const k of ['log', 'info', 'warn', 'error']) console[k] = () => {};
const { default: account, validateStep } = await import('../../api/account.js');
const { default: verifyAccess } = await import('../../api/verify-access.js');
const { parseFeatures, featureOn } = await import('../../api/_lib/features.js');
const { accountRoute } = await import('../../api/_lib/accountRoute.js');

const mkRes = () => ({ statusCode: 200, headers: {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, setHeader(k, v) { this.headers[k.toLowerCase()] = v; } });
let ip = 0;
const va = async body => { const res = mkRes(); await verifyAccess({ method: 'POST', body, headers: { 'x-forwarded-for': `10.9.0.${++ip % 250}` } }, res); return res; };
const call = async (method, token, body) => { const res = mkRes(); await account({ method, body, headers: token ? { authorization: `Bearer ${token}` } : {} }, res); return res; };
const setFeatures = v => { process.env.MP_FEATURES = v; };
let n = 0;
const fresh = () => `person${++n}@example.org`;
async function signIn(email) {
  assert.deepEqual((await va({ step: 'request', email, purpose: 'account' })).body, { sent: true });
  const r = await va({ step: 'confirm', email, code: auth.codes.get(email) });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  return r.body.session.access_token;
}

// ── switches ────────────────────────────────────────────────────────────────
test('features: only known names, pro needs accounts, default everything off', () => {
  assert.deepEqual([...parseFeatures('')], []);
  assert.deepEqual([...parseFeatures(undefined)], []);
  assert.deepEqual([...parseFeatures(' Accounts , pro ,bogus')].sort(), ['accounts', 'pro']);
  assert.deepEqual([...parseFeatures('pro')], [], 'pro alone is ignored');
  assert.equal(featureOn('accounts', {}), false);
});

test('switch off: /api/account answers 404 and touches nothing; account sign-in sends no code to non-buyers', async () => {
  setFeatures('');
  const before = calls.length;
  const r = await call('GET', 'whatever');
  assert.equal(r.statusCode, 404); assert.equal(r.body.error, 'not_enabled');
  assert.equal(calls.length, before, 'no database call');
  const email = fresh();
  const q = await va({ step: 'request', email, purpose: 'account' });
  assert.deepEqual(q.body, { sent: true });
  assert.ok(!auth.sent.includes(email), 'today’s behaviour: only buyers get a code');
});

test('switch on: anyone gets a code with purpose account; without purpose only buyers (REC-001 unchanged)', async () => {
  setFeatures('accounts');
  const a = fresh(), b = fresh();
  await va({ step: 'request', email: a, purpose: 'account' });
  await va({ step: 'request', email: b });
  assert.ok(auth.sent.includes(a)); assert.ok(!auth.sent.includes(b));
  const same = await va({ step: 'request', email: fresh(), purpose: 'account' });
  assert.deepEqual(same.body, { sent: true }, 'same answer for everyone (no account probing)');
});

// ── sessions ────────────────────────────────────────────────────────────────
test('no token, malformed or unknown token → 401, nothing read', async () => {
  setFeatures('accounts');
  const before = calls.length;
  assert.equal((await call('GET', null)).statusCode, 401);
  assert.equal((await call('GET', 'not a token!')).statusCode, 401);
  assert.equal((await call('GET', 'at_unknown')).statusCode, 401);
  assert.equal(calls.length, before);
  assert.equal((await call('PUT', 'x')).statusCode, 405, 'unsupported method refused, nothing read');
});

test('new person: GET → choose; personal tables read with the USER token, tokens with the service key', async () => {
  setFeatures('accounts');
  const email = fresh();
  const tok = await signIn(email);
  const before = calls.length;
  const r = await call('GET', tok);
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.email, email); assert.equal(r.body.profile, null);
  assert.deepEqual(r.body.next, { screen: 'choose' });
  const used = calls.slice(before);
  assert.deepEqual(used.filter(c => c.table === 'profiles').map(c => c.as), ['user:' + email]);
  assert.deepEqual(used.filter(c => c.table === 'tokens').map(c => c.as), ['service']);
});

test('Premium onboarding: start → steps 1, 2, 4 → payment step; allergies step refused (tier C3)', async () => {
  setFeatures('accounts');
  const email = fresh(); const tok = await signIn(email);
  let r = await call('POST', tok, { action: 'start', kind: 'premium', lang: 'ro' });
  assert.deepEqual(r.body.next, { screen: 'onboarding', kind: 'premium', step: 1 });
  r = await call('POST', tok, { action: 'save', step: 1, answers: { display_name: ' Ana ', for_whom: 'family', adults: 2, children: 2 } });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(r.body.profile.display_name, 'Ana');
  assert.deepEqual(r.body.next, { screen: 'onboarding', kind: 'premium', step: 2 });
  r = await call('POST', tok, { action: 'save', step: 2, answers: { goals: ['save', 'kids'] } });
  assert.deepEqual(r.body.next, { screen: 'onboarding', kind: 'premium', step: 4 }, 'step 3 (art. 9) skipped');
  assert.equal((await call('POST', tok, { action: 'save', step: 3, answers: {} })).body.error, 'step_not_available');
  r = await call('POST', tok, { action: 'save', step: 4, answers: { cuisines: ['italian', 'romanian'], max_minutes: 45, weekly_budget: 400, budget_currency: 'RON', city: 'Iași' } });
  assert.deepEqual(r.body.next, { screen: 'onboarding', kind: 'premium', step: 5 }, 'never paid → payment step');
  assert.equal(r.body.profile.onboarding_done, false);
});

test('existing buyer (CA-1.4): keeps Premium, skips payment, lands on the household dashboard', async () => {
  setFeatures('accounts');
  const email = fresh();
  tables.tokens.push({ id: nextId++, email, expires_at: Date.now() + 30 * 86400e3, tier: 'premium' });
  const tok = await signIn(email);
  let r = await call('GET', tok);
  assert.deepEqual(r.body.next, { screen: 'onboarding', kind: 'premium', step: 1 }, 'asked the short questionnaire, not to pay');
  assert.equal(r.body.premium.active, true);
  await call('POST', tok, { action: 'start', kind: 'premium' });
  await call('POST', tok, { action: 'save', step: 1, answers: { for_whom: 'family', adults: 2, children: 1 } });
  await call('POST', tok, { action: 'save', step: 2, answers: { goals: ['quick'] } });
  r = await call('POST', tok, { action: 'save', step: 4, answers: {} });
  assert.equal(r.body.profile.onboarding_done, true);
  assert.deepEqual(r.body.next, { screen: 'dashboard-household' });
});

test('existing buyer answering step 1 straight away (no start call, as the questionnaire does) gets a Premium profile', async () => {
  // Found on Preview 2026-12-14: the box opens step 1 for a buyer without a profile and
  // never sends 'start', so 'save' used to answer 409 no_profile ("Ceva n-a mers").
  setFeatures('accounts');
  const email = fresh();
  tables.tokens.push({ id: nextId++, email, expires_at: null, tier: 'premium' });
  const tok = await signIn(email);
  assert.deepEqual((await call('GET', tok)).body.next, { screen: 'onboarding', kind: 'premium', step: 1 });
  let r = await call('POST', tok, { action: 'save', step: 1, answers: { display_name: 'Ana', for_whom: 'family', adults: 2, children: 0 } });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(r.body.profile.kind, 'premium'); assert.equal(r.body.profile.display_name, 'Ana');
  assert.deepEqual(r.body.next, { screen: 'onboarding', kind: 'premium', step: 2 });
  assert.equal(tables.profiles.filter(p => p.display_name === 'Ana' && p.kind === 'premium').length >= 1, true);
  r = await call('POST', tok, { action: 'save', step: 2, answers: { goals: ['quick'] } });
  r = await call('POST', tok, { action: 'save', step: 4, answers: {} });
  assert.equal(r.body.profile.onboarding_done, true);
  assert.deepEqual(r.body.next, { screen: 'dashboard-household' });
});

test('without a purchase, answering before choosing is still refused (409 no_profile)', async () => {
  setFeatures('accounts');
  const tok = await signIn(fresh());
  const r = await call('POST', tok, { action: 'save', step: 1, answers: { for_whom: 'self' } });
  assert.equal(r.statusCode, 409); assert.equal(r.body.error, 'no_profile');
});

test('a Pro purchase row does not count as Premium, and vice versa', async () => {
  setFeatures('accounts,pro');
  const email = fresh();
  const tok = await signIn(email);
  // V3-P3B: a Pro row counts for the account that owns it (tokens.user_id)
  tables.tokens.push({ id: nextId++, email, expires_at: null, tier: 'pro', user_id: auth.users.get(email).id });
  const r = await call('GET', tok);
  assert.equal(r.body.premium.found, false); assert.equal(r.body.proAccess.active, true);
  // a Pro row that only carries the same address grants nothing (D-PRO-9, 6A)
  const other = fresh(); const tok2 = await signIn(other);
  tables.tokens.push({ id: nextId++, email: other, expires_at: null, tier: 'pro' });
  const r2 = await call('GET', tok2);
  assert.equal(r2.body.proAccess.active, false); assert.equal(r2.body.premium.found, false);
});

test('V3-P3D: past_due Pro more than 30 days after the last paid period → no Pro access; a trial is not capped', async () => {
  setFeatures('accounts,pro');
  const D = 864e5, email = fresh(); const tok = await signIn(email);
  const row = { id: nextId++, email, tier: 'pro', user_id: auth.users.get(email).id, subscription_status: 'past_due', expires_at: Date.now() + 20 * D, paid_until: Date.now() - 31 * D };
  tables.tokens.push(row);
  assert.equal((await call('GET', tok)).body.proAccess.active, false, 'capped at paid_until + 30 days');
  row.paid_until = Date.now() - 29 * D;
  assert.equal((await call('GET', tok)).body.proAccess.active, true, 'inside the 30 days');
  Object.assign(row, { subscription_status: 'trialing', paid_until: Date.now() - 40 * D });
  assert.equal((await call('GET', tok)).body.proAccess.active, true, 'a trial carries paid_until but owes nothing');
});

test('validation: unknown fields, wrong types, markup and out-of-range values are refused', async () => {
  setFeatures('accounts');
  const tok = await signIn(fresh());
  await call('POST', tok, { action: 'start', kind: 'premium' });
  const bad = [
    { step: 1, answers: { for_whom: 'family', adults: 2, children: 0, is_admin: true } },
    { step: 1, answers: { for_whom: 'everyone' } },
    { step: 1, answers: { for_whom: 'family', adults: '2' } },
    { step: 1, answers: { for_whom: 'family', adults: 1, children: 0 } },
    { step: 1, answers: { for_whom: 'self', display_name: '<script>x</script>' } },
    { step: 2, answers: { goals: ['save', 'quick', 'kids'] } },
    { step: 2, answers: { goals: ['save', 'save'] } },
    { step: 2, answers: { goals: [] } },
    { step: 4, answers: { max_minutes: 1000 } },
    { step: 4, answers: { weekly_budget: 100 } },
    { step: 4, answers: { weekly_budget: 100, budget_currency: 'lei' } },
    { step: 4, answers: { cuisines: ['../etc'] } },
    { step: 9, answers: {} },
    { step: 1, answers: ['x'] },
  ];
  for (const b of bad) {
    const r = await call('POST', tok, { action: 'save', ...b });
    assert.equal(r.statusCode, 400, JSON.stringify(b));
  }
  assert.equal((await call('POST', tok, { action: 'nope' })).body.error, 'invalid_action');
  assert.equal((await call('POST', tok, { action: 'start', kind: 'admin' })).body.error, 'invalid_kind');
  assert.equal((await call('POST', tok, { action: 'settings', lang: 'xx' })).statusCode, 400);
  assert.equal((await call('POST', tok, { action: 'settings' })).body.error, 'nothing_to_save');
});

test('the body can never choose the user: user_id / email in the body are ignored', async () => {
  setFeatures('accounts');
  const victim = fresh(); const vTok = await signIn(victim);
  await call('POST', vTok, { action: 'start', kind: 'premium' });
  const attacker = fresh(); const aTok = await signIn(attacker);
  await call('POST', aTok, { action: 'start', kind: 'premium', user_id: 'x', email: victim });
  await call('POST', aTok, { action: 'settings', display_name: 'Mallory', email: victim });
  const v = await call('GET', vTok);
  assert.equal(v.body.profile.display_name ?? null, null, 'victim unchanged');
  assert.equal(v.body.email, victim);
});

test('Pro: hidden without the pro switch; full questionnaire → pending; payment only after verification', async () => {
  setFeatures('accounts');
  const email = fresh(); const tok = await signIn(email);
  assert.equal((await call('POST', tok, { action: 'start', kind: 'pro' })).statusCode, 404);
  setFeatures('accounts,pro');
  let r = await call('POST', tok, { action: 'start', kind: 'pro' });
  assert.deepEqual(r.body.next, { screen: 'onboarding', kind: 'pro', step: 1 });
  await call('POST', tok, { action: 'save', step: 1, answers: { profession: 'dietitian' } });
  r = await call('POST', tok, { action: 'save', step: 2, answers: { full_name: 'Ana Pop', city: 'Iași' } });
  assert.equal(r.body.error, 'registration_required', 'a dietitian must give a registration number');
  await call('POST', tok, { action: 'save', step: 2, answers: { full_name: 'Ana Pop', registration_no: 'CDR-1', organization: 'Cabinet' } });
  assert.equal((await call('POST', tok, { action: 'save', step: 3, answers: { declaration: 'yes' } })).body.error, 'declaration_required');
  assert.equal((await call('POST', tok, { action: 'submit_pro' })).body.error, 'incomplete');
  await call('POST', tok, { action: 'save', step: 3, answers: { declaration: true } });
  await call('POST', tok, { action: 'save', step: 4, answers: { practice_name: 'Nutriție Ana', practice_lang: 'ro', client_count: '11-30' } });
  // spec §10.2 step 3: at least one checked document before verification
  assert.equal((await call('POST', tok, { action: 'submit_pro' })).body.error, 'documents_required');
  const uid = auth.users.get(email).id;
  tables.pro_documents.push({ id: nextId++, user_id: uid, object_path: `${uid}/x.pdf`, original_name: 'atestat.pdf', mime: 'application/pdf', size_bytes: 1000 });
  r = await call('POST', tok, { action: 'submit_pro' });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.next, { screen: 'pro-pending' });
  assert.equal((await call('POST', tok, { action: 'submit_pro' })).body.error, 'already_submitted');
  assert.equal((await call('POST', tok, { action: 'save', step: 1, answers: { profession: 'trainer' } })).body.error, 'pro_submitted');
  assert.equal((await call('POST', tok, { action: 'start', kind: 'premium' })).body.error, 'kind_locked');
  // the administrator verifies (service role, outside this API)
  tables.professional_profiles.find(p => p.user_id === auth.users.get(email).id).status = 'verified';
  assert.deepEqual((await call('GET', tok)).body.next, { screen: 'pro-pay' });
  // switch off again: the Pro sees the choice screen, nothing breaks
  setFeatures('accounts');
  assert.deepEqual((await call('GET', tok)).body.next, { screen: 'choose' });
});

test('consents: record and withdraw own; cannot withdraw twice; health consent not accepted yet', async () => {
  setFeatures('accounts');
  const tok = await signIn(fresh());
  assert.equal((await call('POST', tok, { action: 'consent', kind: 'terms', text_version: '2026-12' })).statusCode, 200);
  assert.equal((await call('POST', tok, { action: 'consent', kind: 'health_art9', text_version: '1' })).statusCode, 400);
  const id = tables.consents.at(-1).id;
  assert.equal((await call('POST', tok, { action: 'withdraw', id })).statusCode, 200);
  assert.equal((await call('POST', tok, { action: 'withdraw', id })).statusCode, 404);
});

test('logout everywhere revokes every session of that user only', async () => {
  setFeatures('accounts');
  const email = fresh();
  const t1 = await signIn(email); const t2 = await signIn(email);
  const other = await signIn(fresh());
  assert.equal((await call('POST', t1, { action: 'logout_all' })).statusCode, 200);
  assert.equal((await call('GET', t2)).statusCode, 401, 'second device signed out too');
  assert.equal((await call('GET', other)).statusCode, 200, 'other people unaffected');
});

// ── routing (§10.3), pure ───────────────────────────────────────────────────
test('accountRoute covers every row of spec §10.3', () => {
  const P = (o = {}) => ({ kind: 'premium', onboarding_step: 1, onboarding_done: true, for_whom: 'self', ...o });
  const on = { active: true, found: true }, expired = { active: false, found: true }, none = { active: false, found: false };
  assert.deepEqual(accountRoute({ profile: null, premium: none }), { screen: 'choose' });
  assert.deepEqual(accountRoute({ profile: P({ onboarding_done: false, onboarding_step: 2 }), premium: none }), { screen: 'onboarding', kind: 'premium', step: 2 });
  assert.deepEqual(accountRoute({ profile: P(), premium: on }), { screen: 'dashboard-user' });
  assert.deepEqual(accountRoute({ profile: P({ for_whom: 'family' }), premium: on }), { screen: 'dashboard-household' });
  assert.deepEqual(accountRoute({ profile: P(), premium: expired }), { screen: 'renew' });
  const pro = (status, profession = 'dietitian') => ({ profile: P({ kind: 'pro', onboarding_done: status !== 'draft', onboarding_step: 3 }), pro: { status, profession, rejection_reason: 'x' }, premium: none, proEnabled: true });
  assert.deepEqual(accountRoute(pro('draft')), { screen: 'onboarding', kind: 'pro', step: 3 });
  assert.deepEqual(accountRoute(pro('pending')), { screen: 'pro-pending' });
  assert.deepEqual(accountRoute(pro('rejected')), { screen: 'pro-rejected', reason: 'x' });
  assert.deepEqual(accountRoute(pro('verified')), { screen: 'pro-pay' });
  assert.deepEqual(accountRoute({ ...pro('verified'), proAccess: expired }), { screen: 'pro-renew' });
  assert.deepEqual(accountRoute({ ...pro('verified'), proAccess: on }), { screen: 'dashboard-dietitian' });
  assert.deepEqual(accountRoute({ ...pro('verified', 'trainer'), proAccess: on }), { screen: 'dashboard-trainer' });
  assert.deepEqual(accountRoute({ ...pro('verified'), proAccess: on, proEnabled: false }), { screen: 'choose' });
  assert.deepEqual(accountRoute({ profile: P({ onboarding_step: 99, onboarding_done: false }), premium: none }), { screen: 'onboarding', kind: 'premium', step: 5 });
});

test('validateStep never passes through unknown keys', () => {
  assert.throws(() => validateStep('premium', 2, { goals: ['save'], role: 'admin' }));
  assert.throws(() => validateStep('pro', 3, { declaration: true, status: 'verified' }));
  assert.throws(() => validateStep('admin', 1, {}));
});
