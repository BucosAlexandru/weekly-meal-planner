// V3 Pro payment (owner, 12.12.2026: ~10 EUR, only after verification).
//   api/pro-checkout.js            who may start a Pro checkout
//   api/create-checkout-session.js the generic checkout never sells the Pro price
//   api/stripe-webhook.js          a Pro subscription is written as tier 'pro'
// Offline: Stripe through the shared fake (no network), Supabase Auth + PostgREST
// through a fetch stub limited to 127.0.0.1. Placeholder keys only.
//   node --test tests/account/pro-payment.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fakeStripe } from '../security/_lib/offline-backends.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const st = fakeStripe();
st.customers.set('cus_pro', { id: 'cus_pro', object: 'customer', email: 'Dietolog@Example.org' });
st.customers.set('cus_prem', { id: 'cus_prem', object: 'customer', email: 'family@example.org' });
const WHSEC = 'whsec_offline_test_placeholder';
const PRO = 'price_PROtest12345', PREMIUM = 'price_PREMtest1234';
Object.assign(process.env, {
  STRIPE_SECRET_KEY: 'sk_test_offline_placeholder', STRIPE_WEBHOOK_SECRET: WHSEC, STRIPE_PRICE_PRO: PRO,
  SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: 'offline-test-placeholder', MP_FEATURES: 'accounts,pro',
});

// ── fetch stub: Supabase Auth (/auth/v1/user) + PostgREST tables ───────────
const sessions = new Map([['at_pro', { id: 'u-pro', email: 'dietolog@example.org' }], ['at_prem', { id: 'u-prem', email: 'family@example.org' }]]);
const db = { profiles: [], professional_profiles: [], tokens: [] };
const writes = [];
const json = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.origin !== 'http://127.0.0.1:9') throw new Error('blocked non-local fetch: ' + u.origin);
  const h = new Headers(init.headers);
  if (u.pathname === '/auth/v1/user') {
    const s = sessions.get((h.get('authorization') || '').replace(/^Bearer /, ''));
    return s ? json(200, { ...s, aud: 'authenticated' }) : json(401, { msg: 'bad jwt' });
  }
  const table = u.pathname.split('/').pop();
  const method = (init.method || 'GET').toUpperCase();
  writes.push({ method, table, query: decodeURIComponent(u.search), body: init.body ? JSON.parse(init.body) : null });
  if (method !== 'GET') return json(method === 'POST' ? 201 : 200, method === 'POST' ? [{ id: 1 }] : []);
  const rows = (db[table] || []).filter(r => [...u.searchParams.entries()].every(([k, v]) => !v.startsWith('eq.') || String(r[k]) === v.slice(3)));
  if ((h.get('accept') || '').includes('vnd.pgrst.object')) return rows.length ? json(200, rows[0]) : json(406, { code: 'PGRST116' });
  return json(200, rows);
};

const { default: Stripe } = await import(pathToFileURL(path.join(ROOT, 'node_modules/stripe/esm/stripe.esm.node.js')).href);
const stripe = new Stripe('sk_test_offline_placeholder');
const { default: webhook, isProPrice } = await import(pathToFileURL(path.join(ROOT, 'api/stripe-webhook.js')).href);
const { createProCheckout, proPriceId } = await import(pathToFileURL(path.join(ROOT, 'api/pro-checkout.js')).href);
const { createHandler: createCheckout } = await import(pathToFileURL(path.join(ROOT, 'api/create-checkout-session.js')).href);

const quiet = async fn => { const l = console.log, w = console.warn, e = console.error; console.log = console.warn = console.error = () => {}; try { return await fn(); } finally { console.log = l; console.warn = w; console.error = e; } };
const mkRes = () => ({ statusCode: 200, headers: {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, send(b) { this.body = b; return this; }, end() { return this; }, setHeader(k, v) { this.headers[k] = v; } });
const now = Math.floor(Date.now() / 1000), END = now + 30 * 86400;
const sub = (id, customer, price, status = 'active') => ({ id, object: 'subscription', customer, status, cancel_at_period_end: false,
  items: { data: [{ id: 'si_' + id, current_period_start: now, current_period_end: END, price: { id: price, product: 'prod_x' } }] } });

async function event(type, obj) {
  writes.length = 0;
  if (obj?.object === 'subscription') st.subs.set(obj.id, obj);
  const payload = JSON.stringify({ id: 'evt_' + Math.random(), object: 'event', type, data: { object: obj } });
  const sig = stripe.webhooks.generateTestHeaderString({ payload, secret: WHSEC });
  const r = Readable.from([Buffer.from(payload)]); r.method = 'POST'; r.headers = { 'stripe-signature': sig };
  const res = mkRes();
  await quiet(() => webhook(r, res));
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  return writes;
}

// ── webhook ─────────────────────────────────────────────────────────────────
test('webhook: a subscription on the Pro price is inserted as tier pro', async () => {
  const w = await event('customer.subscription.created', sub('sub_pro', 'cus_pro', PRO));
  const ins = w.find(x => x.method === 'POST' && x.table === 'tokens');
  assert.ok(ins, 'row inserted');
  assert.equal(ins.body.tier, 'pro'); assert.equal(ins.body.email, 'dietolog@example.org'); assert.equal(ins.body.expires_at, END * 1000);
  const upd = w.find(x => x.method === 'PATCH' && x.table === 'tokens');
  assert.equal(upd.body.tier, 'pro', 'updates of a Pro subscription keep tier pro');
});

test('webhook: with the Pro switch OFF a Premium subscription is written exactly as before (no tier key at all)', async () => {
  const was = process.env.MP_FEATURES; process.env.MP_FEATURES = 'accounts';
  try {
    const w = await event('customer.subscription.created', sub('sub_prem', 'cus_prem', PREMIUM));
    for (const x of w.filter(x => x.table === 'tokens' && x.body)) assert.equal('tier' in x.body, false, JSON.stringify(x.body));
    assert.equal(w.some(x => /tier\.eq\./.test(x.query)), false, 'no tier filter without the column');
  } finally { process.env.MP_FEATURES = was; }
});

// Review 22.12.2026: a Premium payment must never renew Pro access. With the
// Pro switch on every row carries its own tier, and a released row is taken
// over only by a subscription of the same tier.
test('webhook: with the Pro switch ON a Premium subscription is written as tier premium', async () => {
  const w = await event('customer.subscription.created', sub('sub_prem2', 'cus_prem', PREMIUM));
  const writesWithBody = w.filter(x => x.table === 'tokens' && x.body);
  assert.ok(writesWithBody.length > 0);
  for (const x of writesWithBody) assert.equal(x.body.tier, 'premium', JSON.stringify(x.body));
});

test('webhook: a released Pro row is never taken over by a Premium subscription (and vice versa)', async () => {
  const takeover = q => /stripe_subscription_id\.neq\./.test(q);
  const prem = await event('customer.subscription.updated', sub('sub_prem3', 'cus_pro', PREMIUM));
  const pu = prem.find(x => x.method === 'PATCH' && x.table === 'tokens' && takeover(x.query));
  assert.ok(pu, 'update with a takeover branch');
  assert.match(pu.query, /subscription_status\.in\.\([^)]*\),tier\.eq\.premium\)/);
  assert.doesNotMatch(pu.query, /tier\.eq\.pro\b/);
  const pro = await event('customer.subscription.updated', sub('sub_pro3', 'cus_pro', PRO));
  const qu = pro.find(x => x.method === 'PATCH' && x.table === 'tokens' && takeover(x.query));
  assert.match(qu.query, /subscription_status\.in\.\([^)]*\),tier\.eq\.pro\)/);
});

test('webhook: a plan switch on the same subscription rewrites the tier (Pro → Premium)', async () => {
  const w = await event('customer.subscription.updated', sub('sub_pro', 'cus_pro', PREMIUM));
  const upd = w.find(x => x.method === 'PATCH' && x.table === 'tokens');
  assert.equal(upd.body.tier, 'premium', 'the row of the switched subscription is no longer Pro');
});

test('webhook: a Pro checkout never takes over a hand-made Premium row by email', async () => {
  st.subs.set('sub_pro2', sub('sub_pro2', 'cus_pro', PRO));
  const w = await event('checkout.session.completed', { id: 'cs_1', object: 'checkout.session', customer: 'cus_pro', subscription: 'sub_pro2', customer_email: 'dietolog@example.org', payment_status: 'paid' });
  assert.equal(w.some(x => x.method === 'PATCH' && /stripe_customer_id=is\.null/.test(x.query)), false, 'no merge into a row without a Stripe customer');
  assert.equal(w.find(x => x.method === 'POST' && x.table === 'tokens')?.body.tier, 'pro');
});

test('webhook: with STRIPE_PRICE_PRO unset nothing is ever Pro', () => {
  assert.equal(isProPrice(PRO, {}), false);
  assert.equal(isProPrice(PRO, { STRIPE_PRICE_PRO: PRO }), true);
  assert.equal(isProPrice(PREMIUM, { STRIPE_PRICE_PRO: PRO }), false);
});

// ── generic checkout ───────────────────────────────────────────────────────
test('the generic checkout refuses the Pro price even if it is wrongly allowlisted', async () => {
  let created = 0;
  const fake = { checkout: { sessions: { create: async () => { created++; return { url: 'https://checkout.stripe.test/x', id: 'cs' }; } } }, customers: { retrieve: async () => null } };
  const h = createCheckout({ stripe: fake, env: { STRIPE_ALLOWED_PRICE_IDS: `${PREMIUM},${PRO}`, STRIPE_PRICE_PRO: PRO } });
  const r1 = mkRes(); await quiet(() => h({ method: 'POST', headers: {}, body: { priceId: PRO, email: 'x@y.z' } }, r1));
  assert.equal(r1.statusCode, 400); assert.equal(created, 0);
  const r2 = mkRes(); await quiet(() => h({ method: 'POST', headers: {}, body: { priceId: PREMIUM, email: 'x@y.z' } }, r2));
  assert.equal(r2.statusCode, 200); assert.equal(created, 1, 'Premium checkout unchanged');
});

// ── Pro checkout ────────────────────────────────────────────────────────────
function proCheckout(env = process.env) {
  const calls = [];
  const fake = { checkout: { sessions: { create: async p => { calls.push(p); return { url: 'https://checkout.stripe.test/pro', id: 'cs_pro' }; } } } };
  const h = createProCheckout({ stripe: fake, env });
  const call = async (token, body = {}) => { const res = mkRes(); await quiet(() => h({ method: 'POST', headers: token ? { authorization: `Bearer ${token}`, origin: 'https://meal-planner.ro' } : {}, body }, res)); return res; };
  return { call, calls };
}
const setPro = status => {
  db.profiles = [{ user_id: 'u-pro', kind: 'pro' }, { user_id: 'u-prem', kind: 'premium' }];
  db.professional_profiles = [{ user_id: 'u-pro', status }];
};

test('Pro checkout: switches off → 404; no / bad session → 401', async () => {
  const off = proCheckout({ ...process.env, MP_FEATURES: 'accounts' });
  assert.equal((await off.call('at_pro')).statusCode, 404);
  const p = proCheckout();
  assert.equal((await p.call(null)).statusCode, 401);
  assert.equal((await p.call('at_nobody')).statusCode, 401);
  assert.equal(p.calls.length, 0);
});

test('Pro checkout: only a VERIFIED Pro may pay; Premium accounts and pending/rejected Pros are refused', async () => {
  const p = proCheckout();
  setPro('pending');
  assert.equal((await p.call('at_pro')).body.error, 'not_verified');
  setPro('rejected');
  assert.equal((await p.call('at_pro')).body.error, 'not_verified');
  setPro('verified');
  assert.equal((await p.call('at_prem')).body.error, 'not_pro');
  assert.equal(p.calls.length, 0, 'Stripe never called');
});

test('Pro checkout: verified Pro → Stripe Checkout on the Pro price, email from the session, tier metadata', async () => {
  setPro('verified'); db.tokens = [];
  const p = proCheckout();
  const r = await p.call('at_pro', { email: 'attacker@evil.example', locale: 'ro', priceId: PREMIUM });
  assert.equal(r.statusCode, 200); assert.equal(r.body.url, 'https://checkout.stripe.test/pro');
  const c = p.calls[0];
  assert.deepEqual(c.line_items, [{ price: PRO, quantity: 1 }], 'price from the server env, never from the body');
  assert.equal(c.customer_email, 'dietolog@example.org', 'email from the verified session');
  assert.deepEqual(c.metadata, { tier: 'pro', user_id: 'u-pro' });
  assert.deepEqual(c.subscription_data.metadata, { tier: 'pro', user_id: 'u-pro' });
  assert.equal(c.mode, 'subscription'); assert.equal(c.locale, 'ro');
  assert.equal(c.success_url, 'https://meal-planner.ro/ro/?pro=success&session_id={CHECKOUT_SESSION_ID}', 'back to the buyer\'s own language');
  assert.equal(c.cancel_url, 'https://meal-planner.ro/ro/?pro=canceled');
});

test('Pro checkout: the return page keeps the language; hi gets its home page; junk falls back to /', async () => {
  const { returnHome } = await import('../../api/pro-checkout.js');
  const O = 'https://meal-planner.ro';
  for (const L of ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko']) assert.equal(returnHome(O, { lang: L }), O + '/' + L + '/', L);
  assert.equal(returnHome(O, { locale: 'de' }), O + '/de/', 'lang falls back to the Stripe locale');
  assert.equal(returnHome(O, { locale: 'auto', lang: 'hi' }), O + '/hi/');
  for (const lang of ['../evil', 'xx', 'https://evil.example', '', null, 7, ['ro']]) assert.equal(returnHome(O, { lang }), O + '/', String(lang));
  assert.equal(returnHome(O, undefined), O + '/');
  setPro('verified'); db.tokens = [];
  const p = proCheckout(); await p.call('at_pro', { locale: 'hi' });
  assert.equal(p.calls[0].locale, 'auto', 'Stripe has no Hindi');
  assert.equal(p.calls[0].success_url, O + '/hi/?pro=success&session_id={CHECKOUT_SESSION_ID}');
});

test('Pro checkout: an active Pro subscription is not sold twice; a Premium row does not block it', async () => {
  setPro('verified');
  db.tokens = [{ email: 'dietolog@example.org', expires_at: Date.now() + 864e5, tier: 'premium' }];
  assert.equal((await proCheckout().call('at_pro')).statusCode, 200);
  db.tokens.push({ email: 'dietolog@example.org', expires_at: Date.now() + 864e5, tier: 'pro' });
  assert.equal((await proCheckout().call('at_pro')).body.error, 'already_active');
  db.tokens = [];
});

test('Pro checkout: missing or malformed STRIPE_PRICE_PRO → 503, Stripe never called', async () => {
  setPro('verified');
  for (const v of ['', 'not-a-price', 'price_']) {
    const p = proCheckout({ ...process.env, STRIPE_PRICE_PRO: v });
    assert.equal((await p.call('at_pro')).body.error, 'pro_price_missing'); assert.equal(p.calls.length, 0);
  }
  assert.equal(proPriceId({ STRIPE_PRICE_PRO: ` ${PRO} ` }), PRO);
});
