// SEC-001 — create-checkout-session treats the request body as untrusted.
// Fully offline: a fake Stripe client records calls; no key, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler, allowedPriceIds, trustedOrigin, safeRedirect, verifiedCustomer, DEFAULT_PRICE_IDS } from '../../api/create-checkout-session.js';

const PRICE = DEFAULT_PRICE_IDS[0];

function fakeStripe({ customers = {}, failCreate = false } = {}) {
  const calls = { create: [], retrieve: [] };
  return {
    calls,
    customers: {
      async retrieve(id) {
        calls.retrieve.push(id);
        if (!(id in customers)) { const e = new Error('No such customer: ' + id); e.type = 'StripeInvalidRequestError'; throw e; }
        return customers[id];
      },
    },
    checkout: {
      sessions: {
        async create(params) {
          calls.create.push(params);
          if (failCreate) throw new Error('internal stripe detail sk_test_SECRET');
          return { id: 'cs_test_123', url: 'https://checkout.stripe.com/c/pay/cs_test_123' };
        },
      },
    },
  };
}

function res() {
  const r = { statusCode: 200, headers: {}, body: undefined };
  r.status = c => { r.statusCode = c; return r; };
  r.json = b => { r.body = b; return r; };
  r.end = b => { r.body = b; return r; };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  return r;
}

const call = async (stripe, body, { origin = 'https://meal-planner.ro', method = 'POST', env = {} } = {}) => {
  const r = res();
  await createHandler({ stripe, env })({ method, headers: { origin }, body }, r);
  return r;
};

test('non-POST is refused with 405', async () => {
  const s = fakeStripe();
  const r = await call(s, {}, { method: 'GET' });
  assert.equal(r.statusCode, 405);
  assert.equal(r.headers.Allow, 'POST');
  assert.equal(s.calls.create.length, 0);
});

test('priceId: missing → 400; not on the allowlist → 400 and no checkout is created', async () => {
  const s = fakeStripe();
  assert.equal((await call(s, { email: 'a@b.c' })).statusCode, 400);
  const r = await call(s, { email: 'a@b.c', priceId: 'price_attacker_cheap' });
  assert.equal(r.statusCode, 400);
  assert.deepEqual(r.body, { error: 'Unknown priceId' });
  assert.equal(s.calls.create.length, 0);
});

test('priceId allowlist: default is the site price; env STRIPE_ALLOWED_PRICE_IDS replaces it', async () => {
  assert.deepEqual([...allowedPriceIds({})], DEFAULT_PRICE_IDS);
  assert.deepEqual([...allowedPriceIds({ STRIPE_ALLOWED_PRICE_IDS: ' price_A , price_B ,' })], ['price_A', 'price_B']);
  const s = fakeStripe();
  assert.equal((await call(s, { priceId: PRICE }, { env: { STRIPE_ALLOWED_PRICE_IDS: 'price_A' } })).statusCode, 400);
  assert.equal((await call(s, { priceId: 'price_A' }, { env: { STRIPE_ALLOWED_PRICE_IDS: 'price_A' } })).statusCode, 200);
});

test('happy path: allowed price → 200, one line item of that price, defaults to same-origin URLs', async () => {
  const s = fakeStripe();
  const r = await call(s, { email: 'buyer@example.com', priceId: PRICE, locale: 'de', anonId: 'u-1' });
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.body, { url: 'https://checkout.stripe.com/c/pay/cs_test_123', id: 'cs_test_123' });
  const p = s.calls.create[0];
  assert.equal(p.mode, 'subscription');
  assert.deepEqual(p.line_items, [{ price: PRICE, quantity: 1 }]);
  assert.equal(p.customer_email, 'buyer@example.com');
  assert.equal(p.customer, undefined);
  assert.equal(p.locale, 'de');
  assert.equal(p.success_url, 'https://meal-planner.ro/?success=true&session_id={CHECKOUT_SESSION_ID}');
  assert.equal(p.cancel_url, 'https://meal-planner.ro/?canceled=true');
});

test('open redirect: foreign success/cancel URLs fall back to the trusted origin', async () => {
  const s = fakeStripe();
  await call(s, { priceId: PRICE, successUrl: 'https://evil.example/phish', cancelUrl: 'javascript:alert(1)' });
  const p = s.calls.create[0];
  assert.match(p.success_url, /^https:\/\/meal-planner\.ro\//);
  assert.match(p.cancel_url, /^https:\/\/meal-planner\.ro\//);
  // look-alike hosts and userinfo tricks are refused too
  for (const u of ['https://meal-planner.ro.evil.example/x', 'https://meal-planner.ro@evil.example/x', '//evil.example/x', 'http://meal-planner.ro/x']) {
    assert.equal(safeRedirect(u, 'https://meal-planner.ro', 'FALLBACK'), 'FALLBACK', u);
  }
});

test('same-origin success URL is kept, with the {CHECKOUT_SESSION_ID} placeholder intact', async () => {
  const s = fakeStripe();
  await call(s, { priceId: PRICE, successUrl: 'https://meal-planner.ro/en/?success=true&session_id={CHECKOUT_SESSION_ID}' });
  assert.equal(s.calls.create[0].success_url, 'https://meal-planner.ro/en/?success=true&session_id={CHECKOUT_SESSION_ID}');
});

test('untrusted Origin header: redirects are built on the production origin, not the attacker origin', async () => {
  const s = fakeStripe();
  await call(s, { priceId: PRICE, successUrl: 'https://evil.example/ok' }, { origin: 'https://evil.example' });
  assert.match(s.calls.create[0].success_url, /^https:\/\/meal-planner\.ro\//);
  assert.equal(trustedOrigin('https://evil.example', {}), null);
  assert.equal(trustedOrigin(undefined, {}), null);
  assert.equal(trustedOrigin('https://meal-planner.ro', { VERCEL_ENV: 'production', VERCEL: '1' }), 'https://meal-planner.ro');
});

test('review-1 regression: preview origins are this deployment only; localhost only off Vercel', async () => {
  const PREVIEW = { VERCEL: '1', VERCEL_ENV: 'preview', VERCEL_URL: 'weekly-meal-planner-abc123-team.vercel.app', VERCEL_BRANCH_URL: 'weekly-meal-planner-git-feat-team.vercel.app' };
  const PROD = { VERCEL: '1', VERCEL_ENV: 'production', VERCEL_URL: 'weekly-meal-planner-xyz-team.vercel.app' };
  // look-alike Vercel projects (anyone can register these names) are never trusted
  for (const o of ['https://weekly-meal-planner-phish.vercel.app', 'https://weekly-meal-planner.vercel.app', 'https://weekly-meal-planner-abc123-team.vercel.app.evil.example']) {
    assert.equal(trustedOrigin(o, PREVIEW), null, o);
    assert.equal(trustedOrigin(o, PROD), null, o);
    assert.equal(trustedOrigin(o, {}), null, o);
  }
  // the preview's own URLs are trusted on that preview only
  assert.equal(trustedOrigin('https://weekly-meal-planner-abc123-team.vercel.app', PREVIEW), 'https://weekly-meal-planner-abc123-team.vercel.app');
  assert.equal(trustedOrigin('https://weekly-meal-planner-git-feat-team.vercel.app', PREVIEW), 'https://weekly-meal-planner-git-feat-team.vercel.app');
  assert.equal(trustedOrigin('https://weekly-meal-planner-xyz-team.vercel.app', PROD), null, 'production trusts only the site origins');
  // localhost: local dev yes; any Vercel environment no
  assert.equal(trustedOrigin('http://localhost:3000', {}), 'http://localhost:3000');
  assert.equal(trustedOrigin('http://127.0.0.1:5173', {}), 'http://127.0.0.1:5173');
  assert.equal(trustedOrigin('http://localhost:1', PROD), null);
  assert.equal(trustedOrigin('http://localhost:1', PREVIEW), null);
  assert.equal(trustedOrigin('http://localhost:1', { VERCEL: '1' }), null);
  // end to end: the reviewer's attack produces a checkout that returns to the real site
  const s = fakeStripe();
  await call(s, { priceId: PRICE, successUrl: 'https://weekly-meal-planner-phish.vercel.app/steal', cancelUrl: 'https://weekly-meal-planner-phish.vercel.app/x' }, { origin: 'https://weekly-meal-planner-phish.vercel.app', env: PROD });
  assert.match(s.calls.create[0].success_url, /^https:\/\/meal-planner\.ro\//);
  assert.match(s.calls.create[0].cancel_url, /^https:\/\/meal-planner\.ro\//);
  // and a legitimate preview keeps its own return URLs
  await call(s, { priceId: PRICE, successUrl: 'https://weekly-meal-planner-abc123-team.vercel.app/?success=true' }, { origin: 'https://weekly-meal-planner-abc123-team.vercel.app', env: PREVIEW });
  assert.equal(s.calls.create[1].success_url, 'https://weekly-meal-planner-abc123-team.vercel.app/?success=true');
});

test('customerId is used only when well-formed AND its email matches the request email', async () => {
  const s = fakeStripe({ customers: { cus_VICTIM123: { id: 'cus_VICTIM123', email: 'victim@example.com' }, cus_BUYER1234: { id: 'cus_BUYER1234', email: 'Buyer@Example.com' } } });
  await call(s, { email: 'attacker@example.com', priceId: PRICE, customerId: 'cus_VICTIM123' });
  assert.equal(s.calls.create[0].customer, undefined, 'someone else\'s customer is ignored');
  assert.equal(s.calls.create[0].customer_email, 'attacker@example.com');
  await call(s, { email: 'buyer@example.com', priceId: PRICE, customerId: 'cus_BUYER1234' });
  assert.equal(s.calls.create[1].customer, 'cus_BUYER1234', 'own customer (case-insensitive email) is used');
  assert.equal(s.calls.create[1].customer_email, undefined);
  // malformed ids never reach Stripe; unknown or deleted customers are ignored
  assert.equal(await verifiedCustomer(s, 'cus_../../x', 'a@b.c'), null);
  assert.equal(await verifiedCustomer(s, { $ne: 1 }, 'a@b.c'), null);
  assert.equal(await verifiedCustomer(s, 'cus_UNKNOWN99', 'a@b.c'), null);
  assert.equal(await verifiedCustomer(fakeStripe({ customers: { cus_DELETED99: { deleted: true } } }), 'cus_DELETED99', 'a@b.c'), null);
  assert.equal(await verifiedCustomer(s, 'cus_BUYER1234', ''), null, 'no email → no customer binding');
  assert.ok(!s.calls.retrieve.includes('cus_../../x'));
});

test('locale is whitelisted (hi and junk → auto)', async () => {
  const s = fakeStripe();
  await call(s, { priceId: PRICE, locale: 'hi' });
  await call(s, { priceId: PRICE, locale: '../../etc' });
  assert.deepEqual(s.calls.create.map(p => p.locale), ['auto', 'auto']);
});

test('Stripe errors: generic 500 message, internal detail never returned to the client', async () => {
  const s = fakeStripe({ failCreate: true });
  const orig = console.error; console.error = () => {};
  try {
    const r = await call(s, { priceId: PRICE });
    assert.equal(r.statusCode, 500);
    assert.doesNotMatch(JSON.stringify(r.body), /sk_test|internal stripe detail/);
  } finally { console.error = orig; }
});

test('importing the module needs no Stripe key (lazy client)', async () => {
  const mod = await import('../../api/create-checkout-session.js');
  assert.equal(typeof mod.default, 'function');
});
