// STAGED — NOT APPLIED (SEC-001, 2026-11-26; review-1 finding). Offline: Node's
// https.request is stubbed to return a fake Stripe customer (no network), and
// Supabase goes through a fetch stub limited to 127.0.0.1. The PATCH returns no
// row, so the handler takes the "no row yet" upsert branch.
//   node --test docs/autonomous/reports/staged/SEC-001/tests/stripe-webhook-insert-path.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough, Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../..');
const TARGET = path.resolve(ROOT, process.env.WEBHOOK_UNDER_TEST || 'docs/autonomous/reports/staged/SEC-001/api/stripe-webhook.js');
https.request = (opts, cb) => {
  const req = new EventEmitter(); req.setTimeout = () => {}; req.write = () => {}; req.setHeader = () => {}; req.destroy = () => {};
  req.end = () => setImmediate(() => {
    const res = new PassThrough(); res.statusCode = 200; res.headers = { 'request-id': 'req_offline' };
    req.emit('response', res); res.end(JSON.stringify({ id: 'cus_1', object: 'customer', email: 'Buyer@Example.com' }));
  });
  setImmediate(() => req.emit('socket', { connecting: false }));
  return req;
};
const WHSEC = 'whsec_offline_test_placeholder';
process.env.STRIPE_SECRET_KEY = 'sk_test_offline_placeholder';
process.env.STRIPE_WEBHOOK_SECRET = WHSEC;
process.env.SUPABASE_URL = 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'offline-test-placeholder';
const writes = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (!u.startsWith('http://127.0.0.1:9/')) throw new Error('blocked non-local fetch: ' + u);
  writes.push({ method: init.method, body: init.body ? JSON.parse(init.body) : null });
  const rows = init.method === 'PATCH' ? [] : [{ id: 1 }];
  return new Response(JSON.stringify(rows), { status: 200, headers: { 'content-type': 'application/json' } });
};
const { default: Stripe } = await import(pathToFileURL(path.join(ROOT, 'node_modules/stripe/esm/stripe.esm.node.js')).href);
const { default: handler } = await import(pathToFileURL(TARGET).href);
const stripe = new Stripe('sk_test_offline_placeholder');
const now = Math.floor(Date.now() / 1000), END = now + 30 * 86400;

async function send(type, obj) {
  writes.length = 0;
  const payload = JSON.stringify({ id: 'evt_1', object: 'event', type, data: { object: obj } });
  const sig = stripe.webhooks.generateTestHeaderString({ payload, secret: WHSEC });
  const r = Readable.from([Buffer.from(payload)]); r.method = 'POST'; r.headers = { 'stripe-signature': sig };
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, send(b) { this.body = b; return this; }, end() { return this; }, setHeader() {} };
  const l = console.log, w = console.warn, e = console.error; console.log = console.warn = console.error = () => {};
  try { await handler(r, res); } finally { console.log = l; console.warn = w; console.error = e; }
  assert.equal(res.statusCode, 200);
  return writes.find(x => x.method === 'POST')?.body || null;
}
const sub = status => ({ id: 'sub_1', object: 'subscription', customer: 'cus_1', status, cancel_at_period_end: false,
  items: { data: [{ id: 'si_1', current_period_start: now, current_period_end: END, price: { id: 'price_1', product: 'prod_1' } }] } });

test('created(incomplete) before checkout, no row yet: the inserted row is NOT lifetime', async () => {
  const row = await send('customer.subscription.created', sub('incomplete'));
  assert.ok(row, 'upsert happened');
  assert.equal(row.email, 'buyer@example.com');
  assert.ok(Number.isFinite(row.expires_at) && row.expires_at <= Date.now(), `expires_at=${row.expires_at}`);
});

test('created(active), no row yet: inserted with the period end', async () => {
  const row = await send('customer.subscription.created', sub('active'));
  assert.equal(row.expires_at, END * 1000);
});
