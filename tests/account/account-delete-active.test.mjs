// GDPR-004 (owner decision 9) — erasure of an account WITH an active
// subscription: never blocked outright, but the subscription is cancelled in
// Stripe only after an explicit cancelSubscription:true, and if Stripe cannot
// confirm the cancellation NOTHING is deleted. Offline: Supabase + Stripe
// behind a fetch stub (127.0.0.1 and api.stripe.com only, both simulated).
//   node --test tests/account/account-delete-active.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

Object.assign(process.env, { SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: 'offline-test-placeholder', ANALYTICS_HASH_SALT: 'test-salt', MP_FEATURES: 'accounts,pro', STRIPE_SECRET_KEY: 'sk_test_offline' });

const json = (s, b, h = {}) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json', ...h } });
const auth = { codes: new Map(), users: new Map(), sessions: new Map(), deleted: [] };
let db, order, stripeSubs, stripeDown, failTokensDelete;
function reset() {
  db = { tokens: [], events: [], profiles: [], professional_profiles: [], pro_documents: [], consents: [], subscriptions: [], pro_reviews: [] };
  order = []; stripeSubs = new Map(); stripeDown = false; failTokensDelete = false; auth.deleted = [];
}
reset();
const user = email => { if (!auth.users.has(email)) auth.users.set(email, { id: crypto.randomUUID(), email }); return auth.users.get(email); };

globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const method = (init.method || 'GET').toUpperCase();
  if (u.origin === 'https://api.stripe.com') {
    if (stripeDown) return json(500, { error: { type: 'api_error', message: 'down' } });
    if (u.pathname === '/v1/subscriptions' && method === 'GET') {
      const cust = u.searchParams.get('customer');
      if (cust === 'cus_GONE') return json(404, { error: { type: 'invalid_request_error', code: 'resource_missing', message: 'No such customer' } });
      const all = [...stripeSubs.values()].filter(x => x.customer === cust).map(x => ({ id: x.id, object: 'subscription', status: x.status }));
      const from = all.findIndex(x => x.id === u.searchParams.get('starting_after')) + 1; const n = Number(u.searchParams.get('limit') || 10);
      return json(200, { object: 'list', has_more: all.length > from + n, data: all.slice(from, from + n) });
    }
    const m = /^\/v1\/subscriptions\/([^/]+)$/.exec(u.pathname);
    if (!m) throw new Error('unexpected Stripe call ' + u.pathname);
    const sub = stripeSubs.get(m[1]);
    if (!sub) return json(404, { error: { type: 'invalid_request_error', code: 'resource_missing', message: 'No such subscription' } });
    if (method === 'DELETE') { order.push('stripe.cancel ' + m[1]); sub.status = 'canceled'; }
    return json(200, { id: sub.id, object: 'subscription', status: sub.status });
  }
  if (u.origin !== 'http://127.0.0.1:9') throw new Error('blocked non-local fetch ' + u.origin);
  const h = new Headers(init.headers);
  const body = init.body ? JSON.parse(init.body) : null;
  if (u.pathname === '/auth/v1/otp') { user(body.email); auth.codes.set(body.email, '123456'); return json(200, {}); }
  if (u.pathname === '/auth/v1/verify') {
    if (auth.codes.get(body.email) !== body.token) return json(403, { code: 403, msg: 'invalid' });
    const usr = user(body.email); const at = 'at_' + crypto.randomBytes(6).toString('hex'); auth.sessions.set(at, body.email);
    return json(200, { access_token: at, token_type: 'bearer', expires_in: 3600, refresh_token: 'r' + at, user: { ...usr, aud: 'authenticated' } });
  }
  const del = /^\/auth\/v1\/admin\/users\/(.+)$/.exec(u.pathname);
  if (del && method === 'DELETE') {
    order.push('auth.deleteUser'); auth.deleted.push(del[1]);
    for (const t of ['profiles', 'professional_profiles', 'pro_documents', 'consents', 'subscriptions', 'pro_reviews']) db[t] = db[t].filter(r => r.user_id !== del[1]);
    return json(200, {});
  }
  const table = u.pathname.split('/').pop();
  const rows = db[table] || [];
  const filters = [...u.searchParams.entries()].filter(([k]) => !['select', 'order', 'limit'].includes(k));
  const match = r => filters.every(([k, v]) => {
    if (v.startsWith('eq.')) return String(r[k]) === v.slice(3);
    if (v.startsWith('neq.')) return String(r[k]) !== v.slice(4);
    if (v.startsWith('in.(')) return v.slice(4, -1).split(',').includes(String(r[k]));
    if (v.startsWith('not.is.null')) return r[k] != null;
    return true;
  });
  if (method === 'GET') return json(200, rows.filter(match));
  if (method === 'POST') { rows.push(...[].concat(body)); return json(201, []); }
  if (method === 'DELETE' && table === 'tokens' && failTokensDelete) return json(500, { code: 'XX000', message: 'boom' });
  if (method === 'DELETE') { order.push(`delete ${table}`); db[table] = rows.filter(r => !match(r)); return json(200, []); }
  return json(200, []);
};

const quiet = async fn => { const l = console.log, w = console.warn, e = console.error; console.log = console.warn = console.error = () => {}; try { return await fn(); } finally { console.log = l; console.warn = w; console.error = e; } };
const { default: deleteMyData } = await import('../../api/delete-my-data.js');
const mkRes = () => ({ statusCode: 200, headers: {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, end(b) { this.body = b; return this; }, setHeader(k, v) { this.headers[k] = v; } });
let ip = 0;
const del = async body => { const res = mkRes(); await quiet(() => deleteMyData({ method: 'POST', body, headers: { 'x-forwarded-for': `10.9.0.${++ip}` } }, res)); return res; };
async function erase(email, extra = {}) { await del({ step: 'request', email }); return del({ step: 'confirm', email, code: '123456', ...extra }); }
let k = 0; const fresh = () => `active${++k}@example.org`;
const audits = () => db.events.filter(e => e.event === 'data_deletion_requested').map(e => e.props.outcome);

function activeAccount() {
  const email = fresh(); const u = user(email);
  db.tokens.push({ email, expires_at: Date.now() + 20 * 864e5, subscription_status: 'active', stripe_subscription_id: 'sub_A' });
  stripeSubs.set('sub_A', { id: 'sub_A', status: 'active' });
  db.profiles.push({ user_id: u.id, kind: 'premium' }); db.consents.push({ user_id: u.id, kind: 'terms' });
  return { email, u };
}

test('without the explicit confirmation: 409, nothing cancelled, nothing deleted', async () => {
  reset(); const { u } = activeAccount();
  const r = await erase(db.tokens[0].email);
  assert.equal(r.statusCode, 409); assert.equal(r.body.error, 'active_subscription');
  assert.equal(stripeSubs.get('sub_A').status, 'active');
  assert.equal(db.tokens.length, 1); assert.equal(auth.deleted.includes(u.id), false);
});

test('cancelSubscription must be exactly true (a truthy string is not consent)', async () => {
  reset(); activeAccount();
  const r = await erase(db.tokens[0].email, { cancelSubscription: 'yes' });
  assert.equal(r.statusCode, 409); assert.equal(stripeSubs.get('sub_A').status, 'active');
});

test('with the confirmation: Stripe subscription cancelled FIRST, then the data and the account are deleted', async () => {
  reset(); const { email, u } = activeAccount();
  const r = await erase(email, { cancelSubscription: true });
  assert.equal(r.statusCode, 200); assert.deepEqual(r.body, { deleted: true, subscriptionCanceled: true });
  assert.equal(stripeSubs.get('sub_A').status, 'canceled');
  assert.ok(order.indexOf('stripe.cancel sub_A') < order.indexOf('delete tokens'), order.join(' → '));
  assert.equal(db.tokens.length + db.profiles.length + db.consents.length, 0);
  assert.ok(auth.deleted.includes(u.id));
  assert.deepEqual(audits().slice(-2), ['subscription_canceled_for_erasure', 'deleted']);
  assert.ok(db.events.every(e => !JSON.stringify(e).includes(email)), 'audit keeps only the hash');
});

test('Stripe unreachable: 503 and NOTHING deleted (no charging without a record here)', async () => {
  reset(); const { email, u } = activeAccount(); stripeDown = true;
  const r = await erase(email, { cancelSubscription: true });
  assert.equal(r.statusCode, 503); assert.equal(r.body.error, 'deletion_unavailable');
  assert.equal(db.tokens.length, 1); assert.equal(db.profiles.length, 1); assert.equal(auth.deleted.includes(u.id), false);
  assert.equal(audits().at(-1), 'subscription_cancel_failed');
});

test('subscription already gone in Stripe (resource_missing) counts as cancelled; deletion proceeds', async () => {
  reset(); const { email } = activeAccount(); stripeSubs.clear();
  const r = await erase(email, { cancelSubscription: true });
  assert.equal(r.statusCode, 200); assert.equal(db.tokens.length, 0);
});

test('lifetime access without a Stripe subscription: confirmed erasure needs no Stripe call', async () => {
  reset(); const email = fresh(); user(email);
  db.tokens.push({ email, expires_at: null });
  const r = await erase(email, { cancelSubscription: true });
  assert.equal(r.statusCode, 200); assert.equal(db.tokens.length, 0);
  assert.equal(order.some(o => o.startsWith('stripe.')), false);
});

test('no subscription at all: the flag changes nothing and the answer stays { deleted: true }', async () => {
  reset(); const email = fresh(); user(email);
  db.tokens.push({ email, expires_at: Date.now() - 864e5, subscription_status: 'canceled', stripe_subscription_id: 'sub_OLD' });
  const r = await erase(email, { cancelSubscription: true });
  assert.equal(r.statusCode, 200); assert.deepEqual(r.body, { deleted: true });
});

test('expired by date but still open in Stripe (past_due): needs the confirmation, then it is cancelled', async () => {
  reset(); const email = fresh(); user(email);
  db.tokens.push({ email, expires_at: Date.now() - 2 * 864e5, subscription_status: 'past_due', stripe_subscription_id: 'sub_PD' });
  stripeSubs.set('sub_PD', { id: 'sub_PD', status: 'past_due' });
  assert.equal((await erase(email)).statusCode, 409, 'no silent deletion while Stripe may still charge');
  const r = await erase(email, { cancelSubscription: true });
  assert.equal(r.statusCode, 200); assert.equal(stripeSubs.get('sub_PD').status, 'canceled'); assert.equal(db.tokens.length, 0);
});

test('a subscription Stripe lists for the customer but our rows do not show is cancelled too', async () => {
  reset(); const email = fresh(); user(email);
  db.tokens.push({ email, expires_at: Date.now() - 864e5, subscription_status: 'canceled', stripe_subscription_id: 'sub_OLD', stripe_customer_id: 'cus_X' });
  stripeSubs.set('sub_OLD', { id: 'sub_OLD', status: 'canceled', customer: 'cus_X' });
  stripeSubs.set('sub_HIDDEN', { id: 'sub_HIDDEN', status: 'active', customer: 'cus_X' });
  const r = await erase(email, { cancelSubscription: true });
  assert.equal(r.statusCode, 200); assert.deepEqual(r.body, { deleted: true, subscriptionCanceled: true });
  assert.equal(stripeSubs.get('sub_HIDDEN').status, 'canceled');
});

test('a customer deleted in Stripe does not hide another customer’s open subscription', async () => {
  reset(); const email = fresh(); user(email);
  for (const c of ['cus_GONE', 'cus_LIVE']) db.tokens.push({ email, expires_at: Date.now() - 864e5, subscription_status: 'canceled', stripe_subscription_id: null, stripe_customer_id: c });
  stripeSubs.set('sub_LIVE', { id: 'sub_LIVE', status: 'active', customer: 'cus_LIVE' });
  const r = await erase(email, { cancelSubscription: true });
  assert.equal(r.statusCode, 200); assert.equal(stripeSubs.get('sub_LIVE').status, 'canceled');
});

test('an open subscription on Stripe’s second page is cancelled too', async () => {
  reset(); const email = fresh(); user(email);
  db.tokens.push({ email, expires_at: Date.now() - 864e5, subscription_status: 'canceled', stripe_subscription_id: null, stripe_customer_id: 'cus_MANY' });
  for (let i = 0; i < 100; i++) stripeSubs.set(`sub_o${i}`, { id: `sub_o${i}`, status: 'canceled', customer: 'cus_MANY' });
  stripeSubs.set('sub_LAST', { id: 'sub_LAST', status: 'active', customer: 'cus_MANY' });
  assert.equal((await erase(email, { cancelSubscription: true })).statusCode, 200); assert.equal(stripeSubs.get('sub_LAST').status, 'canceled');
});

test('failure AFTER the cancellation is reported as such (subscriptionCanceled:true), data kept, retry works', async () => {
  reset(); const { email } = activeAccount(); failTokensDelete = true;
  const r = await erase(email, { cancelSubscription: true });
  assert.equal(r.statusCode, 500); assert.deepEqual(r.body, { error: 'database_error', subscriptionCanceled: true });
  assert.equal(stripeSubs.get('sub_A').status, 'canceled'); assert.equal(db.tokens.length, 1);
  assert.equal(audits().at(-1), 'deletion_incomplete_after_cancel');
  failTokensDelete = false;
  const again = await erase(email, { cancelSubscription: true });
  assert.equal(again.statusCode, 200); assert.equal(db.tokens.length, 0);
});
