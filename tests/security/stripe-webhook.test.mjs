// SEC-001 — stripe-webhook.js: only correctly signed events are processed, and
// the subscription lifecycle events the Stripe dashboard must send are handled.
// Offline: placeholder env values (no real keys), signatures computed locally
// with Stripe's own test helper; unhandled event types never touch Supabase.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import Stripe from 'stripe';

const WEBHOOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../api/stripe-webhook.js');
const WHSEC = 'whsec_offline_test_placeholder';
// placeholders only — the module builds its clients at import time
process.env.STRIPE_SECRET_KEY = 'sk_test_offline_placeholder';
process.env.STRIPE_WEBHOOK_SECRET = WHSEC;
process.env.SUPABASE_URL = 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'offline-test-placeholder';
const { default: handler } = await import('../../api/stripe-webhook.js');
const stripe = new Stripe('sk_test_offline_placeholder');

function req(body, headers = {}) {
  const r = Readable.from([Buffer.from(body)]);
  r.method = 'POST'; r.headers = headers;
  return r;
}
function res() {
  const r = { statusCode: 200, headers: {}, body: undefined };
  r.status = c => { r.statusCode = c; return r; };
  r.json = b => { r.body = b; return r; };
  r.send = b => { r.body = b; return r; };
  r.end = b => { r.body = b; return r; };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  return r;
}
const quiet = async fn => { const l = console.log, e = console.error; console.log = console.error = () => {}; try { return await fn(); } finally { console.log = l; console.error = e; } };
const event = type => JSON.stringify({ id: 'evt_test_1', object: 'event', type, data: { object: { id: 'obj_1' } } });

test('non-POST → 405', async () => {
  const r = res(); const q = req(''); q.method = 'GET';
  await handler(q, r);
  assert.equal(r.statusCode, 405);
});

test('missing Stripe-Signature header → 400, nothing processed', async () => {
  const r = res();
  await quiet(() => handler(req(event('checkout.session.completed')), r));
  assert.equal(r.statusCode, 400);
});

test('forged / wrong-secret / tampered signature → 400', async () => {
  const payload = event('checkout.session.completed');
  const wrong = stripe.webhooks.generateTestHeaderString({ payload, secret: 'whsec_attacker' });
  let r = res(); await quiet(() => handler(req(payload, { 'stripe-signature': wrong }), r));
  assert.equal(r.statusCode, 400);
  const good = stripe.webhooks.generateTestHeaderString({ payload, secret: WHSEC });
  r = res(); await quiet(() => handler(req(payload.replace('obj_1', 'obj_2'), { 'stripe-signature': good }), r));
  assert.equal(r.statusCode, 400, 'body changed after signing');
  r = res(); await quiet(() => handler(req(payload, { 'stripe-signature': 't=1,v1=deadbeef' }), r));
  assert.equal(r.statusCode, 400);
});

test('stale signature (replay outside Stripe tolerance) → 400', async () => {
  const payload = event('checkout.session.completed');
  const old = stripe.webhooks.generateTestHeaderString({ payload, secret: WHSEC, timestamp: Math.floor(Date.now() / 1000) - 3600 });
  const r = res(); await quiet(() => handler(req(payload, { 'stripe-signature': old }), r));
  assert.equal(r.statusCode, 400);
});

test('correctly signed event of an unhandled type → 200 without any database work', async () => {
  const payload = event('product.created');
  const sig = stripe.webhooks.generateTestHeaderString({ payload, secret: WHSEC });
  const r = res(); await quiet(() => handler(req(payload, { 'stripe-signature': sig }), r));
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.body, { received: true });
});

test('handler routes the subscription lifecycle events the dashboard must be subscribed to', () => {
  const src = fs.readFileSync(WEBHOOK, 'utf8');
  for (const t of ['checkout.session.completed', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', 'invoice.payment_succeeded']) {
    assert.match(src, new RegExp(`case '${t.replace(/\./g, '\\.')}'`), t);
  }
  assert.match(src, /constructEvent\(raw, sig, whsec\)/, 'signature verified on the raw body');
  assert.match(src, /bodyParser: false/, 'raw body preserved for signature verification');
});
