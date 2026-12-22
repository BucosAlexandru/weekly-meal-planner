// SECURITY HOTFIX — the Stripe customer portal must never open for a caller
// who merely knows (or guesses) a subscriber's email or customer id.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import handler from '../../api/create-portal-session.js';

const LOGIN = 'https://billing.stripe.com/p/login/test_AbC123xyz';

function mockRes() {
  return {
    statusCode: 200, headers: {}, body: undefined,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    end(b) { this.body = b; return this; },
  };
}
async function call(req, env) {
  const prev = process.env.STRIPE_PORTAL_LOGIN_URL;
  if (env === undefined) delete process.env.STRIPE_PORTAL_LOGIN_URL;
  else process.env.STRIPE_PORTAL_LOGIN_URL = env;
  try { const res = mockRes(); await handler(req, res); return res; }
  finally {
    if (prev === undefined) delete process.env.STRIPE_PORTAL_LOGIN_URL;
    else process.env.STRIPE_PORTAL_LOGIN_URL = prev;
  }
}
const victim = { email: 'victim@example.com', customerId: 'cus_VICTIM123', return_url: 'https://evil.example/' };

test('GET is refused (405)', async () => {
  const res = await call({ method: 'GET', headers: {}, body: {} }, LOGIN);
  assert.equal(res.statusCode, 405);
});

test('unauthorized: a victim email/customerId opens nothing while the login link is not configured', async () => {
  const res = await call({ method: 'POST', headers: {}, body: victim }, undefined);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.url, undefined);
  assert.equal(res.headers['cache-control'], 'no-store');
});

test('unauthorized: any non-Stripe-login URL in the env is refused', async () => {
  for (const bad of ['https://evil.example/p/login/x', 'http://billing.stripe.com/p/login/abc',
    'https://billing.stripe.com/p/session/abc', 'https://billing.stripe.com/p/login/abc?prefilled_email=a@b.c',
    'https://billing.stripe.com.evil.example/p/login/abc', '']) {
    const res = await call({ method: 'POST', headers: {}, body: victim }, bad);
    assert.equal(res.statusCode, 503, bad);
    assert.equal(res.body.url, undefined, bad);
  }
});

test('the answer is only the Stripe login page: the body (email, customerId, return_url) is ignored', async () => {
  const a = await call({ method: 'POST', headers: {}, body: victim }, LOGIN);
  const b = await call({ method: 'POST', headers: {}, body: {} }, LOGIN);
  assert.equal(a.statusCode, 200);
  assert.deepEqual(a.body, { url: LOGIN });
  assert.deepEqual(b.body, a.body);
  assert.doesNotMatch(JSON.stringify(a.body), /victim|cus_|evil/);
});

test('server code no longer creates portal sessions or looks customers up', () => {
  const src = readFileSync(new URL('../../api/create-portal-session.js', import.meta.url), 'utf8');
  const code = src.split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(code, /billingPortal|customers\.list|from\(['"]tokens|req\.body|supabase|^import /im);
});

test('client sends no email, customer id or return URL', () => {
  const src = readFileSync(new URL('../../public/js/portal.js', import.meta.url), 'utf8');
  assert.match(src, /fetch\('\/api\/create-portal-session', \{ method: 'POST' \}\)/);
  assert.doesNotMatch(src, /body:|currentUserEmail|emailInput|currentStripeCustomerId/);
  for (const lc of ['ro','en','es','fr','de','pt','ru','ar','zh','ja','hi','tr','it','ko']) {
    assert.match(src, new RegExp(`\\n  ${lc}: '`), `missing ${lc} message`);
  }
});

test('production never serves a Sandbox (test_) login link; Preview may', async () => {
  const prev = process.env.VERCEL_ENV;
  try {
    process.env.VERCEL_ENV = 'production';
    const p = await call({ method: 'POST', headers: {}, body: {} }, LOGIN);
    assert.equal(p.statusCode, 503); assert.equal(p.body.url, undefined);
    const live = await call({ method: 'POST', headers: {}, body: {} }, 'https://billing.stripe.com/p/login/LiveAbC123');
    assert.equal(live.statusCode, 200);
    process.env.VERCEL_ENV = 'preview';
    assert.equal((await call({ method: 'POST', headers: {}, body: {} }, LOGIN)).statusCode, 200);
  } finally { if (prev === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = prev; }
});

test('trailing newline and uppercase host are rejected', async () => {
  for (const bad of ['https://BILLING.stripe.com/p/login/abc', 'https://billing.stripe.com/p/login/abc%0A']) {
    const res = await call({ method: 'POST', headers: {}, body: {} }, bad);
    assert.equal(res.statusCode, 503, bad);
  }
});
