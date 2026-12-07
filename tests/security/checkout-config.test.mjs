// PAY-001 (plan OP-14) — the Pay button gets its price from the server.
//   * /api/checkout-config answers with the first entry of the SAME allowlist
//     /api/create-checkout-session enforces: the live price by default
//     (production), the configured price when STRIPE_ALLOWED_PRICE_IDS is set
//     (Preview: the Stripe test price).
//   * The client bundle carries no price id of its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConfigHandler } from '../../api/checkout-config.js';
import { DEFAULT_PRICE_IDS, allowedPriceIds } from '../../api/create-checkout-session.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function res() {
  return {
    statusCode: 200, headers: {}, body: undefined,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    end(b) { this.body = b; return this; },
  };
}
const call = (env, method = 'GET') => { const r = res(); createConfigHandler({ env })({ method, headers: {} }, r); return r; };

test('checkout-config: no env → the default (live) site price, not cached', () => {
  const r = call({});
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.body, { priceId: DEFAULT_PRICE_IDS[0] });
  assert.equal(r.headers['cache-control'], 'no-store');
});

test('checkout-config: STRIPE_ALLOWED_PRICE_IDS → its first entry, and that price passes the checkout allowlist', () => {
  const env = { STRIPE_ALLOWED_PRICE_IDS: ' price_TEST_a , price_TEST_b ' };
  const r = call(env);
  assert.deepEqual(r.body, { priceId: 'price_TEST_a' });
  assert.ok(allowedPriceIds(env).has(r.body.priceId));
  assert.ok(!allowedPriceIds(env).has(DEFAULT_PRICE_IDS[0]), 'the live price is not accepted where a test allowlist is set');
});

test('checkout-config: only GET (405 + Allow: GET otherwise)', () => {
  for (const m of ['POST', 'PUT', 'DELETE']) {
    const r = call({}, m);
    assert.equal(r.statusCode, 405, m);
    assert.equal(r.headers.allow, 'GET', m);
  }
});

test('checkout-config: the response holds only the price id (no keys, no env dump)', () => {
  const r = call({ STRIPE_SECRET_KEY: 'sk_test_secret', STRIPE_ALLOWED_PRICE_IDS: 'price_TEST_a' });
  assert.deepEqual(Object.keys(r.body), ['priceId']);
  assert.ok(!JSON.stringify(r.body).includes('sk_'));
});

test('client checkout code carries no Stripe price id literal and asks the server', () => {
  for (const f of ['public/js/checkout.js', 'public/js/checkout.min.js']) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!/price_[A-Za-z0-9]{8,}/.test(src), `${f} must not hard-code a price id`);
    assert.ok(src.includes('/api/checkout-config'), `${f} must read the price from /api/checkout-config`);
  }
});
