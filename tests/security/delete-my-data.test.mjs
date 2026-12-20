// GDPR-002 — right to erasure with identity confirmation (one-time code by email).
// Offline: in-memory `tokens`/`events` (fetch, 127.0.0.1 only) and a fake
// Supabase Auth (/auth/v1/otp, /verify, /admin/users/:id) in the same fetch.
// No real email, no real deletion.
//   node --test tests/security/delete-my-data.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fakeTokens } from './_lib/offline-backends.mjs';

let ROOT = path.dirname(fileURLToPath(import.meta.url));
while (!fs.existsSync(path.join(ROOT, 'node_modules/stripe')) && path.dirname(ROOT) !== ROOT) ROOT = path.dirname(ROOT);
const KEY = 'offline-test-placeholder';
Object.assign(process.env, { SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: KEY, ANALYTICS_HASH_SALT: 'offline-salt' });

const db = fakeTokens();
const dbFetch = globalThis.fetch;
const auth = { codes: new Map(), sent: [], deleted: [], users: new Map(), down: false, otherUser: false };
const badAuthHeaders = [];
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const hostsSeen = new Set();
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  hostsSeen.add(u.host);
  const h = new Headers(init.headers);
  if (u.pathname.startsWith('/auth/v1/')) {
    const body = init.body ? JSON.parse(init.body) : {};
    if (u.pathname === '/auth/v1/otp') {
      if (auth.down) return json(500, { code: 500, error_code: 'unexpected_failure', msg: 'Error sending magic link email' });
      const code = String(crypto.randomInt(100000, 999999));
      auth.codes.set(body.email, code); auth.sent.push(body.email);
      if (!auth.users.has(body.email)) auth.users.set(body.email, { id: crypto.randomUUID(), email: body.email });
      return json(200, {});
    }
    if (u.pathname === '/auth/v1/verify') {
      if (!body.token || auth.codes.get(body.email) !== body.token) return json(403, { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' });
      auth.codes.delete(body.email);                        // single use
      const user = auth.otherUser ? { id: crypto.randomUUID(), email: 'someone.else@example.org' } : auth.users.get(body.email);
      return json(200, { access_token: 'USER_JWT', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: { ...user, aud: 'authenticated', role: 'authenticated' } });
    }
    const m = /^\/auth\/v1\/admin\/users\/([^/]+)$/.exec(u.pathname);
    if (m && init.method === 'DELETE') {
      auth.deleted.push(m[1]);
      for (const [e, usr] of auth.users) if (usr.id === m[1]) auth.users.delete(e);
      return json(200, {});
    }
    return json(404, { msg: 'offline fake: unknown auth route ' + u.pathname });
  }
  // every database call must carry the service key, never a user's session token
  if (h.get('authorization') !== `Bearer ${KEY}`) badAuthHeaders.push(`${init.method || 'GET'} ${u.pathname}: ${h.get('authorization')}`);
  return dbFetch(url, init);
};

const logged = [];
for (const k of ['log', 'info', 'warn', 'error']) console[k] = (...a) => logged.push(a.map(String).join(' '));
const { default: handler } = await import(pathToFileURL(path.join(ROOT, 'api/delete-my-data.js')).href);
const mkRes = () => ({ statusCode: 200, headers: {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; },
  end(b) { this.body = b; return this; }, send(b) { this.body = b; return this; }, setHeader(k, v) { this.headers[k.toLowerCase()] = v; } });
let ip = 0;
const call = async (body, method = 'POST', fromIp = `10.0.0.${++ip % 250}`) => { const res = mkRes(); await handler({ method, body, query: {}, headers: { 'x-forwarded-for': fromIp } }, res); return res; };
const hash = e => crypto.createHmac('sha256', 'offline-salt').update(e).digest('hex');
let k = 0;
const fresh = () => `user${++k}@example.com`;            // the in-memory rate limiter is per email
const seed = (email, tokenRows, anon = 'anon_' + k) => {
  for (const r of tokenRows) db.tables.tokens.push({ id: db.tables.tokens.length + 1000, email, ...r });
  db.tables.events.push(
    { id: 1, event: 'subscription_active', email_hash: hash(email), anon_id: anon, props: {} },
    { id: 2, event: 'page_view', email_hash: null, anon_id: anon, props: {} },
    { id: 3, event: 'page_view', email_hash: null, anon_id: 'someone_else', props: {} });
};
const tokensOf = e => db.tables.tokens.filter(r => r.email === e);

test('the old single-step deletion is gone: email alone deletes nothing', async () => {
  const e = fresh(); seed(e, [{ expires_at: Date.now() - 1000, subscription_status: 'canceled' }]);
  const r = await call({ email: e });
  assert.equal(r.statusCode, 400); assert.equal(r.body.error, 'confirmation_required');
  assert.equal(tokensOf(e).length, 1);
});

test('confirmed request deletes tokens, the linked analytics trail and the temporary auth user; keeps the audit row', async () => {
  db.tables.events.length = 0;
  const e = fresh(); seed(e, [{ expires_at: Date.now() - 1000, subscription_status: 'canceled' }]);
  assert.deepEqual((await call({ step: 'request', email: e.toUpperCase() })).body, { sent: true });
  assert.ok(auth.sent.includes(e), 'code sent to the normalized address');
  const r = await call({ step: 'confirm', email: e, code: auth.codes.get(e) });
  assert.deepEqual([r.statusCode, r.body], [200, { deleted: true }]);
  assert.equal(tokensOf(e).length, 0);
  assert.deepEqual(db.tables.events.filter(x => x.event !== 'data_deletion_requested').map(x => x.anon_id), ['someone_else'], 'only the unrelated session survives');
  assert.ok(db.tables.events.some(x => x.event === 'data_deletion_requested' && x.email_hash === hash(e) && x.props.outcome === 'deleted'));
  assert.ok(db.tables.events.some(x => x.event === 'data_deletion_requested' && x.email_hash === hash(e) && x.props.outcome === 'code_sent'), 'audit rows written before the deletion survive it');
  assert.ok(!db.tables.events.some(x => JSON.stringify(x).includes(e)), 'no plaintext email stored in events');
  assert.equal(auth.users.has(e), false, 'temporary auth user removed');
});

test('wrong, missing or reused code deletes nothing', async () => {
  const e = fresh(); seed(e, [{ expires_at: Date.now() - 1000 }]);
  await call({ step: 'request', email: e });
  const good = auth.codes.get(e);
  assert.equal((await call({ step: 'confirm', email: e, code: good === '111111' ? '222222' : '111111' })).body.error, 'invalid_code');
  assert.equal((await call({ step: 'confirm', email: e })).body.error, 'invalid_code');
  assert.equal(tokensOf(e).length, 1);
  assert.equal((await call({ step: 'confirm', email: e, code: good })).statusCode, 200);
  assert.equal((await call({ step: 'confirm', email: e, code: good })).body.error, 'invalid_code', 'a code works once');
});

test('a verified session for a DIFFERENT address never deletes this one (defence in depth)', async () => {
  const e = fresh(); seed(e, [{ expires_at: Date.now() - 1000 }]);
  await call({ step: 'request', email: e });
  auth.otherUser = true;
  try { assert.equal((await call({ step: 'confirm', email: e, code: auth.codes.get(e) })).body.error, 'invalid_code'); } finally { auth.otherUser = false; }
  assert.equal(tokensOf(e).length, 1);
});

test("someone else's code cannot delete my data", async () => {
  const victim = fresh(), attacker = fresh();
  seed(victim, [{ expires_at: Date.now() - 1000 }]);
  await call({ step: 'request', email: attacker });
  const r = await call({ step: 'confirm', email: victim, code: auth.codes.get(attacker) });
  assert.equal(r.body.error, 'invalid_code');
  assert.equal(tokensOf(victim).length, 1);
});

test('active or lifetime subscription: 409 after confirmation, nothing deleted', async () => {
  for (const row of [{ expires_at: Date.now() + 86400e3, subscription_status: 'active' }, { expires_at: null }]) {
    const e = fresh(); seed(e, [row]);
    await call({ step: 'request', email: e });
    const r = await call({ step: 'confirm', email: e, code: auth.codes.get(e) });
    assert.deepEqual([r.statusCode, r.body.requiresCancellation], [409, true]);
    assert.equal(tokensOf(e).length, 1);
  }
});

test('no account probing: unknown email gets the same answers as a known one', async () => {
  const e = fresh();
  assert.deepEqual((await call({ step: 'request', email: e })).body, { sent: true });
  assert.deepEqual((await call({ step: 'confirm', email: e, code: auth.codes.get(e) })).body, { deleted: true });
});

test('fails closed: auth email down → 503 and nothing deleted; bad input → 400; GET → 405', async () => {
  const e = fresh(); seed(e, [{ expires_at: Date.now() - 1000 }]);
  auth.down = true;
  try { assert.equal((await call({ step: 'request', email: e })).statusCode, 503); } finally { auth.down = false; }
  assert.equal(tokensOf(e).length, 1);
  assert.equal((await call({ step: 'request', email: 'not-an-email' })).statusCode, 400);
  assert.equal((await call({ step: 'confirm', email: e, code: 'abc' })).body.error, 'invalid_code');
  assert.equal((await call({}, 'GET')).statusCode, 405);
});

test('rate limits: 3 codes and 5 attempts per email per hour', async () => {
  const e = fresh();
  for (let i = 0; i < 3; i++) assert.equal((await call({ step: 'request', email: e })).statusCode, 200);
  assert.equal((await call({ step: 'request', email: e })).statusCode, 429);
  const f = fresh(); await call({ step: 'request', email: f });
  for (let i = 0; i < 5; i++) await call({ step: 'confirm', email: f, code: '000000' });
  assert.equal((await call({ step: 'confirm', email: f, code: auth.codes.get(f) })).statusCode, 429);
});

test("shared browser: deleting A never removes analytics rows that carry B's email hash", async () => {
  db.tables.events.length = 0;
  const a = fresh(), b = fresh();
  seed(a, [{ expires_at: Date.now() - 1000 }], 'shared_anon');
  db.tables.events.push({ id: 7, event: 'subscription_active', email_hash: hash(b), anon_id: 'shared_anon', props: {} });
  await call({ step: 'request', email: a });
  assert.equal((await call({ step: 'confirm', email: a, code: auth.codes.get(a) })).statusCode, 200);
  assert.ok(db.tables.events.some(x => x.email_hash === hash(b)), "B's row survives");
  assert.ok(!db.tables.events.some(x => x.email_hash === hash(a) && x.event !== 'data_deletion_requested'), "A's rows are gone");
  assert.ok(!db.tables.events.some(x => x.anon_id === 'shared_anon' && x.email_hash == null), 'the anonymous rows of that browser are gone');
});

test('anti-spam: at most 10 codes per client IP per hour, whatever the addresses', async () => {
  const sentBefore = auth.sent.length;
  const codes = [];
  for (let i = 0; i < 12; i++) codes.push((await call({ step: 'request', email: fresh() }, 'POST', '203.0.113.9')).statusCode);
  assert.deepEqual(codes.slice(0, 10), Array(10).fill(200));
  assert.deepEqual(codes.slice(10), [429, 429]);
  assert.equal(auth.sent.length - sentBefore, 10, 'no email sent once the IP limit is hit');
});

test("a confirmed deletion leaves every other account's token rows untouched", async () => {
  const me = fresh(), other = fresh(), lifetime = fresh();
  seed(me, [{ expires_at: Date.now() - 1000, subscription_status: 'canceled' }]);
  seed(other, [{ expires_at: Date.now() - 1000, subscription_status: 'canceled' }, { expires_at: Date.now() - 5000 }]);
  seed(lifetime, [{ expires_at: null }]);
  const before = db.tables.tokens.filter(r => r.email !== me).map(r => JSON.stringify(r)).sort();
  await call({ step: 'request', email: me });
  assert.equal((await call({ step: 'confirm', email: me, code: auth.codes.get(me) })).statusCode, 200);
  assert.equal(tokensOf(me).length, 0);
  assert.deepEqual(db.tables.tokens.map(r => JSON.stringify(r)).sort(), before, 'only the confirmed address lost rows');
});

// GDPR-004, owner decision 9 (16.12.2026): the rule changed from "never contacts
// Stripe" to "contacts Stripe ONLY to cancel a subscription the requester
// explicitly agreed to cancel (cancelSubscription:true)". Payment records still
// stay with Stripe (nothing is deleted there). Behaviour of that path:
// tests/account/account-delete-active.test.mjs.
test('retention: without an explicit cancellation the endpoint never contacts Stripe or any host other than Supabase', () => {
  assert.ok(hostsSeen.size > 0, 'the suite exercised the handler');
  assert.deepEqual([...hostsSeen], ['127.0.0.1:9'], 'payment records stay with Stripe: no Stripe or third-party call');
  const src = fs.readFileSync(path.join(ROOT, 'api/delete-my-data.js'), 'utf8');
  assert.doesNotMatch(src, /api\.stripe\.com|customers\.del|invoices|refunds|charges/, 'nothing at Stripe is deleted or refunded here');
  assert.equal((src.match(/new Stripe\(/g) || []).length, 1, 'one Stripe client, inside cancelSubscriptions only');
  assert.match(src, /if \(active && body\.cancelSubscription !== true\) \{/, 'consent gate before any cancellation');
  assert.ok(src.indexOf('body.cancelSubscription !== true') < src.indexOf('await cancelSubscriptions('), 'the gate comes first');
});

test('database calls always use the service key (a verified user session never replaces it)', () => {
  assert.deepEqual(badAuthHeaders, []);
});

test('no plaintext email in any log line', () => {
  const leaks = logged.filter(l => /user\d+@example\.com/i.test(l));
  assert.deepEqual(leaks, []);
});
