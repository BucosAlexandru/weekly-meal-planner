// (SEC-001, 2026-11-26). Offline: placeholder keys, Supabase
// captured through a fetch stub that refuses any non-local URL, signatures made
// with Stripe's own test helper. No network, no live keys.
//
// Target handler from WEBHOOK_UNDER_TEST (default: the staged safe variant):
//   node --test tests/security/stripe-webhook-basil.test.mjs
//   WEBHOOK_UNDER_TEST=api/stripe-webhook.js node --test …   (live file: shows the defect)
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
// SEC-002: the webhook re-reads the subscription from Stripe; serve it offline.
import { fakeStripe } from './_lib/offline-backends.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TARGET = path.resolve(ROOT, process.env.WEBHOOK_UNDER_TEST || 'api/stripe-webhook.js');
const WHSEC = 'whsec_offline_test_placeholder';
process.env.STRIPE_SECRET_KEY = 'sk_test_offline_placeholder';
process.env.STRIPE_WEBHOOK_SECRET = WHSEC;
process.env.SUPABASE_URL = 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'offline-test-placeholder';

const writes = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (!u.startsWith('http://127.0.0.1:9/')) throw new Error('blocked non-local fetch: ' + u);
  // a project without the SEC-006 migration: PostgREST does not know its functions
  if (u.includes('/rpc/')) return new Response(JSON.stringify({ code: 'PGRST202', message: 'Could not find the function public.' + u.split('/rpc/')[1] + ' in the schema cache' }), { status: 404, headers: { 'content-type': 'application/json' } });
  writes.push({ method: init.method, url: u, body: init.body ? JSON.parse(init.body) : null });
  return new Response(JSON.stringify([{ id: 1 }]), { status: 200, headers: { 'content-type': 'application/json' } });
};
const st = fakeStripe(); // the subscription Stripe returns = the snapshot sent (set in send())
const { default: Stripe } = await import(pathToFileURL(path.join(ROOT, 'node_modules/stripe/esm/stripe.esm.node.js')).href);
const { default: handler } = await import(pathToFileURL(TARGET).href);
const stripe = new Stripe('sk_test_offline_placeholder');

const now = Math.floor(Date.now() / 1000), END = now + 30 * 86400;
const basil = (extra = {}) => ({ id: 'sub_1', object: 'subscription', customer: 'cus_1', status: 'active', cancel_at_period_end: false,
  items: { data: [{ id: 'si_1', current_period_start: now, current_period_end: END, price: { id: 'price_1', product: 'prod_1' } }] }, ...extra });
const legacy = (extra = {}) => ({ ...basil(), current_period_start: now, current_period_end: END, ...extra });

async function send(type, obj) {
  writes.length = 0;
  // current Stripe state: the subscription snapshot sent, else (invoices) the active basil subscription
  st.subs.set('sub_1', obj?.object === 'subscription' ? obj : basil());
  const payload = JSON.stringify({ id: 'evt_1', object: 'event', type, data: { object: obj } });
  const sig = stripe.webhooks.generateTestHeaderString({ payload, secret: WHSEC });
  const r = Readable.from([Buffer.from(payload)]); r.method = 'POST'; r.headers = { 'stripe-signature': sig };
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, send(b) { this.body = b; return this; }, end() { return this; }, setHeader() {} };
  const l = console.log, w = console.warn, e = console.error; console.log = console.warn = console.error = () => {};
  try { await handler(r, res); } finally { console.log = l; console.warn = w; console.error = e; }
  assert.equal(res.statusCode, 200);
  // SEC-006: an ending write is two statements (rows already ended keep their end,
  // rows still open end now); the one that carries expires_at is the revocation
  const patches = writes.filter(x => x.method === 'PATCH');
  return (patches.find(x => x.body && 'expires_at' in x.body) || patches[0])?.body || null;
}

test('subscription.updated, basil shape: expires_at = item period end, never null (null = lifetime)', async () => {
  const p = await send('customer.subscription.updated', basil());
  assert.equal(p.expires_at, END * 1000);
});

test('subscription.updated, legacy shape still works', async () => {
  const p = await send('customer.subscription.updated', legacy());
  assert.equal(p.expires_at, END * 1000);
});

test('subscription.created, basil shape: never null', async () => {
  const p = await send('customer.subscription.created', basil());
  assert.notEqual(p.expires_at, null);
  assert.equal(p.expires_at, END * 1000);
});

test('subscription.updated with no period end anywhere: expires_at not written (keeps stored date)', async () => {
  const p = await send('customer.subscription.updated', { ...basil(), items: { data: [{ id: 'si_1', price: { id: 'price_1' } }] } });
  assert.ok(!('expires_at' in p) || p.expires_at !== null, 'must not write null');
});

test('status unpaid / canceled / incomplete_expired revoke now; past_due keeps the period end', async () => {
  for (const status of ['unpaid', 'canceled', 'incomplete_expired']) {
    const p = await send('customer.subscription.updated', basil({ status }));
    assert.ok(p.expires_at <= Date.now() && p.expires_at > Date.now() - 60_000, `${status} → now`);
  }
  const pd = await send('customer.subscription.updated', basil({ status: 'past_due' }));
  assert.equal(pd.expires_at, END * 1000);
});

test('subscription.deleted (immediate cancel, legacy period end in the future) revokes now', async () => {
  const p = await send('customer.subscription.deleted', legacy({ status: 'canceled' }));
  assert.ok(p.expires_at <= Date.now(), `expires_at ${p.expires_at} is in the future`);
});

test('invoice.payment_succeeded renewal, basil invoice (parent.subscription_details): new period end from the line, no API call', async () => {
  const inv = { id: 'in_1', object: 'invoice', customer: 'cus_1', billing_reason: 'subscription_cycle',
    parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_1' } },
    lines: { data: [
      { id: 'il_1', period: { start: now, end: END }, parent: { type: 'subscription_item_details', subscription_item_details: { proration: false } } },
      // merchant invoice item with a custom far-future period: must not extend access
      { id: 'il_2', period: { start: now, end: now + 400 * 86400 }, parent: { type: 'invoice_item_details', invoice_item_details: {} } },
    ] } };
  const p = await send('invoice.payment_succeeded', inv);
  assert.ok(p, 'renewal must update the row');
  assert.equal(p.expires_at, END * 1000);
  assert.ok(!('subscription_status' in p), 'the invoice path does not force a status');
});

test('legacy invoice line shape (type=subscription) also renews; proration lines ignored', async () => {
  const inv = { id: 'in_2', object: 'invoice', customer: 'cus_1', billing_reason: 'subscription_cycle', subscription: 'sub_1',
    lines: { data: [
      { id: 'il_1', type: 'subscription', proration: false, period: { start: now, end: END } },
      { id: 'il_3', type: 'subscription', proration: true, period: { start: now, end: now + 90 * 86400 } },
    ] } };
  const p = await send('invoice.payment_succeeded', inv);
  assert.equal(p.expires_at, END * 1000);
});

test('a late invoice event cannot re-grant a canceled row (update filtered on status)', async () => {
  const inv = { id: 'in_3', object: 'invoice', customer: 'cus_1', billing_reason: 'subscription_cycle', subscription: 'sub_1',
    lines: { data: [{ id: 'il_1', type: 'subscription', proration: false, period: { start: now, end: END } }] } };
  await send('invoice.payment_succeeded', inv);
  const patch = writes.find(x => x.method === 'PATCH');
  assert.match(decodeURIComponent(patch.url), /subscription_status\.neq\.canceled/);
});
