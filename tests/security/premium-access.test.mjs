// SEC-003 — the Premium access decision, end to end, offline:
//   Stripe event → api/stripe-webhook.js → tokens → api/check-access.js
//   (frontend gate) and api/_lib/requirePremium.js (API gate).
// Plus privacy: the email never travels in a URL built by the shipped client,
// and no handler logs it in plain text.
// Offline: in-memory `tokens` (fetch, 127.0.0.1 only) + fake Stripe (node:https).
//   node --test tests/security/premium-access.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fakeTokens, fakeStripe } from './_lib/offline-backends.mjs';

let ROOT = path.dirname(fileURLToPath(import.meta.url));
while (!fs.existsSync(path.join(ROOT, 'node_modules/stripe')) && path.dirname(ROOT) !== ROOT) ROOT = path.dirname(ROOT);
const db = fakeTokens();
// supabase-js keeps the fetch it saw at import: wrap the fake once, so a test
// can simulate a database outage by flipping `dbDown`.
let dbDown = false;
const fakeFetch = globalThis.fetch;
globalThis.fetch = (...a) => (dbDown ? Promise.resolve(new Response(JSON.stringify({ message: 'offline fake: db down' }), { status: 500, headers: { 'content-type': 'application/json' } })) : fakeFetch(...a));
const st = fakeStripe();
const WHSEC = 'whsec_offline_test_placeholder';
Object.assign(process.env, { STRIPE_SECRET_KEY: 'sk_test_offline_placeholder', STRIPE_WEBHOOK_SECRET: WHSEC, SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: 'offline-test-placeholder' });
const imp = p => import(pathToFileURL(path.join(ROOT, p)).href);
const { default: Stripe } = await imp('node_modules/stripe/esm/stripe.esm.node.js');
const { default: webhook } = await imp('api/stripe-webhook.js');
const { default: checkAccess } = await imp('api/check-access.js');
const { requirePremium, isPremiumEmail } = await imp('api/_lib/requirePremium.js');
const stripe = new Stripe('sk_test_offline_placeholder');

const EMAIL = 'Buyer.Private@Example.com', email = EMAIL.toLowerCase();
const now = Math.floor(Date.now() / 1000), P1 = now + 30 * 86400, P2 = now + 60 * 86400;
const sub = (status, end = P1, extra = {}) => ({ id: 'sub_1', object: 'subscription', customer: 'cus_1', status, cancel_at_period_end: false,
  items: { data: [{ id: 'si_1', current_period_start: now, current_period_end: end, price: { id: 'price_1', product: 'prod_1' } }] }, ...extra });

// every console line any handler prints during this file
const logged = [];
for (const k of ['log', 'info', 'warn', 'error']) console[k] = (...a) => logged.push(a.map(x => (x instanceof Error ? x.stack : typeof x === 'string' ? x : JSON.stringify(x))).join(' '));

const mkRes = () => ({ statusCode: 200, headers: {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; },
  send(b) { this.body = b; return this; }, end(b) { this.body = b; return this; }, setHeader(k, v) { this.headers[k.toLowerCase()] = v; } });
let n = 0;
async function event(type, obj) {
  if (obj.object === 'subscription') st.subs.set(obj.id, obj);
  const payload = JSON.stringify({ id: 'evt_' + (++n), object: 'event', type, created: now, data: { object: obj } });
  const r = Readable.from([Buffer.from(payload)]); r.method = 'POST';
  r.headers = { 'stripe-signature': stripe.webhooks.generateTestHeaderString({ payload, secret: WHSEC }) };
  const res = mkRes(); await webhook(r, res); return res.statusCode;
}
const access = async (body, method = 'POST') => { const res = mkRes();
  await checkAccess(method === 'POST' ? { method, body, query: {} } : { method, query: body }, res); return res; };
const gate = async e => { const res = mkRes(); const out = await requirePremium({ method: 'POST', body: { email: e } }, res); return { out, status: out ? 200 : res.statusCode }; };
function reset() {
  db.tables.tokens.length = 0; st.subs.clear(); st.customers.clear(); st.setFail(false);
  st.customers.set('cus_1', { id: 'cus_1', object: 'customer', email: EMAIL });
}
const checkout = () => ({ id: 'cs_test_1', object: 'checkout.session', customer: 'cus_1', subscription: 'sub_1', customer_email: EMAIL, payment_status: 'paid' });

test('lifecycle: buy → Premium on both gates; cancel → both gates closed; resubscribe → open again', async () => {
  reset();
  assert.deepEqual((await access({ email })).body, { active: false, found: false, until: null, email: undefined });
  assert.equal((await gate(email)).status, 401);

  st.subs.set('sub_1', sub('active'));
  assert.equal(await event('checkout.session.completed', checkout()), 200);
  let r = await access({ email: '  ' + EMAIL + ' ' });              // case / whitespace insensitive
  assert.equal(r.body.active, true); assert.equal(r.body.until, P1 * 1000);
  assert.deepEqual(await gate(EMAIL), { out: email, status: 200 });
  assert.equal(await isPremiumEmail(email), true);

  st.subs.set('sub_1', sub('active', P2));                          // renewal
  assert.equal(await event('invoice.payment_succeeded', { id: 'in_1', object: 'invoice', customer: 'cus_1', parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_1' } }, lines: { data: [] } }), 200);
  assert.equal((await access({ email })).body.until, P2 * 1000);

  st.subs.set('sub_1', sub('canceled', P2, { ended_at: now }));
  assert.equal(await event('customer.subscription.deleted', sub('canceled', P2)), 200);
  r = await access({ email });
  assert.equal(r.body.active, false); assert.equal(r.body.found, true);
  assert.equal((await gate(email)).status, 403);
  assert.equal(await isPremiumEmail(email), false);

  st.subs.set('sub_2', { ...sub('active', P2), id: 'sub_2' });     // new subscription via portal
  assert.equal(await event('customer.subscription.created', { ...sub('active', P2), id: 'sub_2' }), 200);
  assert.equal((await access({ email })).body.active, true);
  assert.equal((await gate(email)).status, 200);
});

test('failed payment: past_due keeps both gates open to the period end; unpaid closes them', async () => {
  reset(); st.subs.set('sub_1', sub('active')); await event('checkout.session.completed', checkout());
  await event('customer.subscription.updated', sub('past_due'));
  assert.equal((await access({ email })).body.active, true);
  await event('customer.subscription.updated', sub('unpaid'));
  assert.equal((await access({ email })).body.active, false);
  assert.equal((await gate(email)).status, 403);
});

// SEC-006: paid_until is written for Pro rows only, and only with proof of a paid
// period (the latest PAID invoice, read from Stripe). price_1 is the Pro price here;
// its last paid invoice covered the period that ended at `now`.
const withPro = async fn => { const was = process.env.MP_FEATURES, wasPrice = process.env.STRIPE_PRICE_PRO;
  process.env.MP_FEATURES = 'accounts,pro'; process.env.STRIPE_PRICE_PRO = 'price_1';
  st.invoices.length = 0;
  st.invoices.push({ id: 'in_paid_1', object: 'invoice', subscription: 'sub_1', status: 'paid', created: now - 30 * 86400,
    lines: { object: 'list', data: [{ id: 'il_paid_1', period: { start: now - 30 * 86400, end: now } }] } });
  try { await fn(); } finally {
    if (was === undefined) delete process.env.MP_FEATURES; else process.env.MP_FEATURES = was;
    if (wasPrice === undefined) delete process.env.STRIPE_PRICE_PRO; else process.env.STRIPE_PRICE_PRO = wasPrice;
    st.invoices.length = 0; db.setAbsentColumns([]);
  } };

test('V3-P3C: an outstanding payment records the end of the last PAID period (paid_until); paid again clears it; the end keeps it', () => withPro(async () => {
  reset(); st.subs.set('sub_1', sub('active')); await event('checkout.session.completed', checkout());
  const row = () => db.tables.tokens.find(r => r.stripe_subscription_id === 'sub_1');
  assert.equal(row().paid_until ?? null, null, 'paid: nothing outstanding');
  // the renewal fails: Stripe starts the new (unpaid) period at `now` and retries
  st.subs.set('sub_1', sub('past_due', P2)); await event('customer.subscription.updated', sub('past_due', P2));
  assert.deepEqual([row().expires_at, row().paid_until], [P2 * 1000, now * 1000], 'access to the period end; paid only to its start');
  st.subs.set('sub_1', sub('past_due', P2));
  await event('invoice.payment_failed', { id: 'in_2', object: 'invoice', customer: 'cus_1', parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_1' } }, lines: { data: [] } });
  assert.equal(row().paid_until, now * 1000);
  // Stripe gives up: the end keeps what was paid
  st.subs.set('sub_1', sub('canceled', P2, { ended_at: now }));
  await event('customer.subscription.deleted', sub('canceled', P2));
  assert.equal(row().paid_until, now * 1000, 'the cancellation does not erase the last paid end');
  assert.ok(row().expires_at <= Date.now());
  // a new subscription that is paid: nothing outstanding
  reset(); st.subs.set('sub_1', sub('past_due', P2)); await event('customer.subscription.created', sub('past_due', P2));
  st.subs.set('sub_1', sub('active', P2));
  await event('invoice.payment_succeeded', { id: 'in_3', object: 'invoice', customer: 'cus_1', parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_1' } }, lines: { data: [] } });
  assert.equal(row().paid_until, null, 'recovered: paid up to the period end');
  st.subs.set('sub_1', sub('unpaid', P2)); await event('customer.subscription.updated', sub('unpaid', P2));
  assert.equal(row().paid_until, now * 1000, 'unpaid: paid only to the start of the unpaid period');
}));

test('V3-P3C: with Pro off nothing about paid_until is written (the site behaves exactly as before)', async () => {
  reset(); const from = db.log.length;
  st.subs.set('sub_1', sub('active')); await event('checkout.session.completed', checkout());
  st.subs.set('sub_1', sub('past_due', P2));
  assert.equal(await event('customer.subscription.updated', sub('past_due', P2)), 200);
  assert.ok(db.log.length > from);
  assert.ok(!db.log.slice(from).some(l => l.table === 'tokens' && [].concat(l.body || []).some(b => b && 'paid_until' in b)), 'no paid_until in any write');
});

test('V3-P3C: a project without the column (migration not run yet) still syncs Premium and Pro', () => withPro(async () => {
  reset(); db.setAbsentColumns(['paid_until']);
  st.subs.set('sub_1', sub('past_due', P2));
  assert.equal(await event('checkout.session.completed', checkout()), 200, 'new row inserted without the field');
  assert.equal(await event('customer.subscription.updated', sub('past_due', P2)), 200);
  assert.equal(await event('invoice.payment_failed', { id: 'in_9', object: 'invoice', customer: 'cus_1', parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_1' } }, lines: { data: [] } }), 200);
  const r = db.tables.tokens.find(x => x.stripe_subscription_id === 'sub_1');
  assert.deepEqual([r.tier, r.subscription_status, r.expires_at, 'paid_until' in r], ['pro', 'past_due', P2 * 1000, false]);
  // the same on the Premium price (SEC-006: price_1 is the Pro price in withPro)
  process.env.STRIPE_PRICE_PRO = 'price_other';
  reset(); db.setAbsentColumns(['paid_until']);
  st.subs.set('sub_1', sub('past_due', P2));
  assert.equal(await event('checkout.session.completed', checkout()), 200);
  assert.equal(await event('customer.subscription.updated', sub('past_due', P2)), 200);
  assert.equal((await access({ email })).body.active, true);
}));

test('expiry semantics shared by both gates: seconds vs ms, lifetime NULL, max over several rows', async () => {
  reset();
  const fut = Date.now() + 86400e3, past = Date.now() - 1000;
  db.tables.tokens.push({ id: 1, email, expires_at: past }, { id: 2, email, expires_at: Math.floor(fut / 1000) }); // seconds
  let r = await access({ email });
  assert.equal(r.body.active, true); assert.equal(r.body.until, Math.floor(fut / 1000) * 1000);
  assert.equal((await gate(email)).status, 200);
  db.tables.tokens.length = 0; db.tables.tokens.push({ id: 3, email, expires_at: past });
  assert.equal((await access({ email })).body.active, false);
  assert.equal((await gate(email)).status, 403);
  db.tables.tokens.push({ id: 4, email, expires_at: null });         // lifetime
  r = await access({ email });
  assert.deepEqual([r.body.active, r.body.until], [true, null]);
  assert.equal((await gate(email)).status, 200);
});

test('fails closed: missing email, database error, forged session_id', async () => {
  reset();
  assert.equal((await access({})).statusCode, 400);
  assert.equal((await gate('')).status, 401);
  db.tables.tokens.push({ id: 9, email, expires_at: null });       // lifetime row exists…
  dbDown = true;                                                     // …but the database is unreachable
  try {
    assert.equal((await access({ email })).statusCode, 500);
    assert.equal((await gate(email)).status, 401);
    assert.equal(await isPremiumEmail(email), false);
  } finally { dbDown = false; }
  const r = await access({ session_id: 'cs_test_forged123' });        // fake Stripe: no such session
  assert.equal(r.statusCode, 400);
  assert.equal((await access({ session_id: 'not-a-session' })).statusCode, 400);
});

test('transport: POST body is the primary path; GET ?email= still answered (old cached clients); other methods 405; never cached', async () => {
  reset(); db.tables.tokens.push({ id: 1, email, expires_at: null });
  const post = await access({ email });
  assert.equal(post.body.active, true);
  assert.equal(post.headers['cache-control'], 'no-store');
  assert.equal((await access({ email }, 'GET')).body.active, true);
  const res = mkRes(); await checkAccess({ method: 'DELETE', query: {}, body: {} }, res);
  assert.equal(res.statusCode, 405);
});

test('privacy: the shipped client never puts an email in a URL', () => {
  const offenders = [];
  for (const f of ['public/js/app.js', 'public/js/content.js', 'public/js/checkout.js', 'public/js/portal.js', 'public/js/analytics.js']) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    src.split('\n').forEach((l, i) => { if (/[?&]email=|searchParams\.(set|append)\(\s*['"]email/.test(l)) offenders.push(`${f}:${i + 1}`); });
  }
  assert.deepEqual(offenders, []);
  const app = fs.readFileSync(path.join(ROOT, 'public/js/app.js'), 'utf8');
  assert.ok((app.match(/fetch\('\/api\/check-access', \{ method: 'POST'/g) || []).length >= 2, 'app.js must POST the email to check-access');
});

test('privacy: no handler printed the plaintext email in any log line of this file', () => {
  assert.ok(logged.length > 0, 'the handlers logged something (the capture works)');
  const leaks = logged.filter(l => l.toLowerCase().includes(email));
  assert.deepEqual(leaks, []);
});
