// AC-003 (C-lite, owner decision D1) — Premium follows a VERIFIED email.
//   api/verify-access.js       one-time code → Supabase session
//   api/_lib/verifiedIdentity.js  Authorization: Bearer → verified email
//   api/check-access.js / api/_lib/requirePremium.js  decide on that email only
// Offline: in-memory `tokens` (fetch, 127.0.0.1 only) and a fake Supabase Auth
// (/auth/v1/otp, /verify, /user, /token?grant_type=refresh_token) in the same
// fetch. No real email, no network, placeholder keys.
//   node --test tests/security/verify-access.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fakeTokens } from './_lib/offline-backends.mjs';

let ROOT = path.dirname(fileURLToPath(import.meta.url));
while (!fs.existsSync(path.join(ROOT, 'node_modules/@supabase/supabase-js')) && path.dirname(ROOT) !== ROOT) ROOT = path.dirname(ROOT);
const KEY = 'offline-test-placeholder';
Object.assign(process.env, { SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: KEY, STRIPE_SECRET_KEY: 'sk_test_offline_placeholder' });

const db = fakeTokens();
const dbFetch = globalThis.fetch;
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// Fake Supabase Auth: codes expire, are single use; sessions and refresh tokens are opaque.
const auth = {
  codes: new Map(),      // email → { code, exp }
  users: new Map(),      // email → { id, email }
  sessions: new Map(),   // access_token → { email, exp }
  refresh: new Map(),    // refresh_token → email (rotates on use)
  sent: [], down: false, userDown: false, otherUser: false,
};
const newSession = email => {
  const at = 'at_' + crypto.randomBytes(12).toString('hex'), rt = 'rt_' + crypto.randomBytes(12).toString('hex');
  auth.sessions.set(at, { email, exp: Date.now() + 3600e3 }); auth.refresh.set(rt, email);
  const user = { ...auth.users.get(email), aud: 'authenticated', role: 'authenticated' };
  return { access_token: at, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: rt, user };
};
const badDbAuth = [];
const hostsSeen = new Set();
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  hostsSeen.add(u.host);
  const h = new Headers(init.headers);
  if (u.pathname.startsWith('/auth/v1/')) {
    const body = init.body ? JSON.parse(init.body) : {};
    if (u.pathname === '/auth/v1/otp') {
      if (auth.down) return json(500, { code: 500, error_code: 'unexpected_failure', msg: 'Error sending magic link email' });
      auth.codes.set(body.email, { code: String(crypto.randomInt(100000, 999999)), exp: Date.now() + 600e3 });
      auth.sent.push(body.email);
      if (!auth.users.has(body.email)) auth.users.set(body.email, { id: crypto.randomUUID(), email: body.email });
      return json(200, {});
    }
    if (u.pathname === '/auth/v1/verify') {
      if (auth.down) return json(500, { code: 500, msg: 'auth down' });
      const c = auth.codes.get(body.email);
      if (!c || !body.token || c.code !== body.token || c.exp < Date.now()) return json(403, { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' });
      auth.codes.delete(body.email); // single use
      if (auth.otherUser) { const o = 'someone.else@example.org'; if (!auth.users.has(o)) auth.users.set(o, { id: crypto.randomUUID(), email: o }); return json(200, newSession(o)); }
      return json(200, newSession(body.email));
    }
    if (u.pathname === '/auth/v1/user') {
      if (auth.userDown) return json(500, { code: 500, msg: 'auth down' });
      const tok = (h.get('authorization') || '').replace(/^Bearer /, '');
      const s = auth.sessions.get(tok);
      if (!s || s.exp < Date.now()) return json(401, { code: 401, error_code: 'bad_jwt', msg: 'invalid JWT' });
      return json(200, { ...auth.users.get(s.email), aud: 'authenticated', role: 'authenticated' });
    }
    if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'refresh_token') {
      const email = auth.refresh.get(body.refresh_token);
      if (!email) return json(400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
      auth.refresh.delete(body.refresh_token);
      return json(200, newSession(email));
    }
    return json(404, { msg: 'offline fake: unknown auth route ' + u.pathname });
  }
  // every database call carries the service key, never a user's session token
  if (h.get('authorization') !== `Bearer ${KEY}`) badDbAuth.push(`${init.method || 'GET'} ${u.pathname}: ${h.get('authorization')}`);
  return dbFetch(url, init);
};

const logged = [];
for (const k of ['log', 'info', 'warn', 'error']) console[k] = (...a) => logged.push(a.map(String).join(' '));
const imp = p => import(pathToFileURL(path.join(ROOT, p)).href);
const { default: verifyAccess } = await imp('api/verify-access.js');
const { default: checkAccess } = await imp('api/check-access.js');
const { requirePremium } = await imp('api/_lib/requirePremium.js');
const { bearerToken } = await imp('api/_lib/verifiedIdentity.js');

const mkRes = () => ({ statusCode: 200, headers: {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; },
  end(b) { this.body = b; return this; }, send(b) { this.body = b; return this; }, setHeader(k, v) { this.headers[k.toLowerCase()] = v; } });
let ip = 0;
const va = async (body, method = 'POST') => { const res = mkRes(); await verifyAccess({ method, body, query: {}, headers: { 'x-forwarded-for': `10.1.0.${++ip % 250}` } }, res); return res; };
const access = async (body, headers = {}) => { const res = mkRes(); await checkAccess({ method: 'POST', body, query: {}, headers }, res); return res; };
const gate = async (body, headers = {}) => { const res = mkRes(); const out = await requirePremium({ method: 'POST', body, headers }, res); return { out, status: out ? 200 : res.statusCode, body: res.body }; };
const bearer = t => ({ authorization: `Bearer ${t}` });

let k = 0;
const fresh = () => `buyer${++k}.private@example.com`; // the in-memory rate limiter is per email
const DAY = 86400e3;
const buyer = (email = fresh(), expires_at = Date.now() + 30 * DAY) => { db.tables.tokens.push({ id: 5000 + db.tables.tokens.length, email, expires_at }); return email; };
const codeOf = e => auth.codes.get(e)?.code;
async function verify(email) {
  assert.equal((await va({ step: 'request', email })).statusCode, 200);
  const r = await va({ step: 'confirm', email, code: codeOf(email) });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  return r;
}

test('launch condition: a Pro buyer recovers Premium on a second device by verifying the email, without paying again', async () => {
  const email = buyer();
  // "second device": nothing stored, only the email typed + the code from the mailbox
  const req = await va({ step: 'request', email: email.toUpperCase() });
  assert.deepEqual(req.body, { sent: true });
  assert.ok(auth.sent.includes(email), 'code sent to the lowercased purchase email');
  const r = await va({ step: 'confirm', email, code: codeOf(email) });
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.active, true); assert.equal(r.body.found, true); assert.equal(r.body.verified, true);
  assert.ok(r.body.session.access_token && r.body.session.refresh_token);
  // the session alone opens both gates; no email in the body, no Stripe call
  const a = await access({}, bearer(r.body.session.access_token));
  assert.equal(a.statusCode, 200); assert.equal(a.body.active, true); assert.equal(a.body.verified, true);
  const g = await gate({}, bearer(r.body.session.access_token));
  assert.equal(g.out, email);
  assert.deepEqual([...hostsSeen], ['127.0.0.1:9'], 'no host other than the local fakes (no Stripe, no network)');
});

test('Free user / unknown email: same answer, no code sent, no Auth user created', async () => {
  const email = fresh();
  const r = await va({ step: 'request', email });
  assert.equal(r.statusCode, 200); assert.deepEqual(r.body, { sent: true });
  assert.ok(!auth.sent.includes(email)); assert.ok(!auth.users.has(email));
  // and nothing to confirm
  assert.equal((await va({ step: 'confirm', email, code: '123456' })).body.error, 'invalid_code');
});

test('expired code is refused and grants nothing', async () => {
  const email = buyer();
  await va({ step: 'request', email });
  const c = auth.codes.get(email); c.exp = Date.now() - 1;
  const r = await va({ step: 'confirm', email, code: c.code });
  assert.equal(r.statusCode, 400); assert.equal(r.body.error, 'invalid_code'); assert.equal(r.body.session, undefined);
});

test('wrong code and malformed code are refused', async () => {
  const email = buyer();
  await va({ step: 'request', email });
  const wrong = codeOf(email) === '111111' ? '222222' : '111111';
  assert.equal((await va({ step: 'confirm', email, code: wrong })).body.error, 'invalid_code');
  assert.equal((await va({ step: 'confirm', email, code: 'abc' })).body.error, 'invalid_code');
  assert.equal((await va({ step: 'confirm', email, code: '' })).body.error, 'invalid_code');
});

test('attempt limit: after 5 tries in an hour even the right code is refused (429)', async () => {
  const email = buyer();
  await va({ step: 'request', email });
  const right = codeOf(email), wrong = right === '111111' ? '222222' : '111111';
  for (let i = 0; i < 5; i++) assert.equal((await va({ step: 'confirm', email, code: wrong })).statusCode, 400);
  const r = await va({ step: 'confirm', email, code: right });
  assert.equal(r.statusCode, 429); assert.equal(r.body.session, undefined);
  assert.ok(Number(r.headers['retry-after']) > 0);
});

test('request limits: 3 codes per email per hour, 10 per IP per hour', async () => {
  const email = buyer();
  for (let i = 0; i < 3; i++) assert.equal((await va({ step: 'request', email })).statusCode, 200);
  assert.equal((await va({ step: 'request', email })).statusCode, 429);
  const res = [];
  for (let i = 0; i < 11; i++) { const r = mkRes(); await verifyAccess({ method: 'POST', body: { step: 'request', email: fresh() }, headers: { 'x-forwarded-for': '10.9.9.9' } }, r); res.push(r.statusCode); }
  assert.deepEqual(res.slice(0, 10), Array(10).fill(200)); assert.equal(res[10], 429);
});

test('a code works once: reuse is refused', async () => {
  const email = buyer();
  await va({ step: 'request', email });
  const code = codeOf(email);
  assert.equal((await va({ step: 'confirm', email, code })).statusCode, 200);
  const again = await va({ step: 'confirm', email, code });
  assert.equal(again.statusCode, 400); assert.equal(again.body.session, undefined);
});

test("a code for one email never confirms another email", async () => {
  const a = buyer(), b = buyer();
  await va({ step: 'request', email: a });
  const r = await va({ step: 'confirm', email: b, code: codeOf(a) });
  assert.equal(r.statusCode, 400); assert.equal(r.body.session, undefined);
});

test("no access to another user's subscription: token of A + body email of B → only A's status", async () => {
  const a = fresh(); const ra = await (async () => { buyer(a, Date.now() - DAY); return verify(a); })(); // A: expired
  const b = buyer();                                                                                   // B: active Pro
  const tok = ra.body.session.access_token;
  const acc = await access({ email: b }, bearer(tok));
  assert.equal(acc.statusCode, 200); assert.equal(acc.body.active, false); assert.equal(acc.body.found, true);
  const g = await gate({ email: b }, bearer(tok));
  assert.equal(g.out, null); assert.equal(g.status, 403, "A's own (expired) subscription decides, not B's");
  // and session_id is ignored too in verified mode
  const s = await access({ session_id: 'cs_test_forged123' }, bearer(tok));
  assert.equal(s.body.active, false);
});

test('expired, forged or malformed session → 401, never a fallback to the body email', async () => {
  const pro = buyer();
  const r = await verify(buyer());
  auth.sessions.get(r.body.session.access_token).exp = Date.now() - 1; // expired
  for (const headers of [bearer(r.body.session.access_token), bearer('forged.token.value'), { authorization: 'Bearer' }, { authorization: 'Basic abc' }, { authorization: `Bearer ${KEY} extra` }]) {
    const a = await access({ email: pro }, headers);
    assert.equal(a.statusCode, 401, JSON.stringify(headers)); assert.equal(a.body.active, undefined);
    const g = await gate({ email: pro }, headers);
    assert.equal(g.out, null); assert.equal(g.status, 401);
  }
  // Auth unreachable while checking the token → refused as well (fails closed)
  const ok = await verify(buyer());
  auth.userDown = true;
  try {
    assert.equal((await access({ email: pro }, bearer(ok.body.session.access_token))).statusCode, 401);
    assert.equal((await gate({ email: pro }, bearer(ok.body.session.access_token))).status, 401);
  } finally { auth.userDown = false; }
});

test('refresh: a valid refresh token gives a new session and the current status; reused or bogus → 401', async () => {
  const email = buyer();
  const r = await verify(email);
  const rt = r.body.session.refresh_token;
  const n = await va({ step: 'refresh', refresh_token: rt });
  assert.equal(n.statusCode, 200); assert.equal(n.body.active, true); assert.equal(n.body.verified, true);
  assert.notEqual(n.body.session.access_token, r.body.session.access_token);
  assert.equal((await access({}, bearer(n.body.session.access_token))).body.active, true);
  assert.equal((await va({ step: 'refresh', refresh_token: rt })).statusCode, 401, 'rotated refresh token is single use');
  assert.equal((await va({ step: 'refresh', refresh_token: 'rt_bogus' })).statusCode, 401);
  assert.equal((await va({ step: 'refresh' })).statusCode, 400);
});

test('status follows the subscription after verification: renewal, cancellation, lifetime', async () => {
  const email = buyer(fresh(), Date.now() + DAY);
  const tok = (await verify(email)).body.session.access_token;
  const row = db.tables.tokens.find(t => t.email === email);
  row.expires_at = Date.now() - 1000;                       // cancelled / lapsed
  assert.equal((await access({}, bearer(tok))).body.active, false);
  assert.equal((await gate({}, bearer(tok))).status, 403);
  row.expires_at = Math.floor((Date.now() + 60 * DAY) / 1000); // renewed, seconds
  assert.equal((await access({}, bearer(tok))).body.active, true);
  row.expires_at = null;                                    // lifetime
  assert.deepEqual((await access({}, bearer(tok))).body, { active: true, found: true, until: null, verified: true });
});

test('confirm is refused when Auth answers for a different user than the email asked', async () => {
  const email = buyer();
  await va({ step: 'request', email });
  auth.otherUser = true;
  try {
    const r = await va({ step: 'confirm', email, code: codeOf(email) });
    assert.equal(r.statusCode, 400); assert.equal(r.body.session, undefined); assert.equal(r.body.active, undefined);
  } finally { auth.otherUser = false; }
});

test('Auth down → 503 on request, nothing granted', async () => {
  const email = buyer();
  auth.down = true;
  try {
    const r = await va({ step: 'request', email });
    assert.equal(r.statusCode, 503); assert.equal(r.body.error, 'verification_unavailable');
    const c = await va({ step: 'confirm', email, code: '123456' });
    assert.equal(c.statusCode, 400); assert.equal(c.body.session, undefined);
  } finally { auth.down = false; }
});

test('input validation and transport: POST only, never cached', async () => {
  assert.equal((await va({}, 'GET')).statusCode, 405);
  assert.equal((await va({ step: 'request', email: 'not-an-email' })).body.error, 'invalid_email');
  assert.equal((await va({ step: 'nope', email: fresh() })).body.error, 'invalid_step');
  const r = await va({ step: 'request', email: fresh() });
  assert.equal(r.headers['cache-control'], 'no-store');
});

test('legacy path (no Authorization header) is unchanged: same body, no `verified` key', async () => {
  const email = buyer();
  const r = await access({ email });
  assert.equal(r.statusCode, 200); assert.equal(r.body.active, true);
  assert.equal(Object.prototype.hasOwnProperty.call(r.body, 'verified'), false);
  assert.equal((await gate({ email })).out, email);
  assert.equal(bearerToken({ headers: {} }), undefined);
  assert.equal(bearerToken({}), undefined);
});

test('every database call used the service key, never a user session token', () => {
  assert.deepEqual(badDbAuth, []);
});

test('privacy: no handler printed a plaintext email in any log line of this file', () => {
  const leaks = logged.filter(l => /@example\.com/i.test(l));
  assert.deepEqual(leaks, []);
});

test('a Pro subscription alone: neither confirm nor refresh reports Premium access (separate subscriptions, owner 17.12.2026)', async () => {
  const email = fresh();
  const row = { id: 9000, email, expires_at: Date.now() + 30 * DAY, tier: 'pro' };
  db.tables.tokens.push(row);
  const r = await verify(email);
  assert.equal(r.body.verified, true, 'the sign-in itself works');
  assert.deepEqual([r.body.active, r.body.found, r.body.until], [false, false, null], 'confirm: a Pro row is not Premium');
  const f = await va({ step: 'refresh', refresh_token: r.body.session.refresh_token });
  assert.equal(f.statusCode, 200);
  assert.deepEqual([f.body.active, f.body.found, f.body.until], [false, false, null], 'refresh: same');
  // the same answer as the two Premium gates
  assert.equal((await access({}, bearer(f.body.session.access_token))).body.active, false);
  assert.equal((await gate({}, bearer(f.body.session.access_token))).out, null);
  // both subscriptions: the Premium row decides, with its own end date
  const until = Date.now() + 5 * DAY;
  buyer(email, until);
  const both = await va({ step: 'refresh', refresh_token: f.body.session.refresh_token });
  assert.deepEqual([both.body.active, both.body.until], [true, until]);
});
