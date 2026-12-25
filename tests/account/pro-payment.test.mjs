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
  // a project without the SEC-006 migration: PostgREST does not know its functions
  if (u.pathname.includes('/rpc/')) return json(404, { code: 'PGRST202', message: `Could not find the function public.${table} in the schema cache` });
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
  // SEC-006 (N-M1): the takeover candidates are looked up (GET) and one is updated; the filter is the same
  const pu = prem.find(x => (x.method === 'PATCH' || x.method === 'GET') && x.table === 'tokens' && takeover(x.query));
  assert.ok(pu, 'update with a takeover branch');
  assert.match(pu.query, /subscription_status\.in\.\([^)]*\),tier\.eq\.premium\)/);
  assert.doesNotMatch(pu.query, /tier\.eq\.pro\b/);
  const pro = await event('customer.subscription.updated', sub('sub_pro3', 'cus_pro', PRO));
  const qu = pro.find(x => (x.method === 'PATCH' || x.method === 'GET') && x.table === 'tokens' && takeover(x.query));
  assert.match(qu.query, /subscription_status\.in\.\([^)]*\),tier\.eq\.pro,user_id\.is\.null\)/);   // V3-P3B: no owner known here → only ownerless rows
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

// ── V3-P3B (owner, 22.12.2026, D-PRO-9 6A): a Pro row belongs to an account ──
const MA_ID = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b', PREM_ID = '0a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d';
const ownerWrites = w => w.filter(x => x.table === 'tokens' && x.body && 'user_id' in x.body);
const withSub = (s, meta) => ({ ...s, metadata: meta });
async function withProfiles(fn) {
  const was = db.profiles, wasT = db.tokens;
  db.profiles = [{ user_id: MA_ID, kind: 'pro' }, { user_id: PREM_ID, kind: 'premium' }];
  try { return await fn(); } finally { db.profiles = was; db.tokens = wasT; }
}

test('webhook 6A: the owner comes only from the Pro checkout metadata of a Pro account, never from an address', () => withProfiles(async () => {
  db.tokens = [];
  const w = await event('customer.subscription.created', withSub(sub('sub_own1', 'cus_pro', PRO), { tier: 'pro', user_id: MA_ID }));
  const main = w.filter(x => x.method === 'PATCH' && x.table === 'tokens' && !/user_id=is\.null/.test(x.query));
  for (const x of main) assert.equal('user_id' in x.body, false, 'the owner is never part of the main update');
  const lookup = w.find(x => x.method === 'GET' && x.table === 'tokens' && /stripe_subscription_id\.neq\./.test(x.query));   // SEC-006 (N-M1): takeover candidates
  assert.match(lookup.query, new RegExp(`user_id\\.eq\\.${MA_ID}`), 'never extends or takes over a row of another account');
  assert.equal(w.find(x => x.method === 'POST' && x.table === 'tokens').body.user_id, MA_ID);
  const claim = w.find(x => x.method === 'PATCH' && /user_id=is\.null/.test(x.query));
  assert.deepEqual(claim.body, { user_id: MA_ID }); assert.match(claim.query, /stripe_subscription_id=eq\.sub_own1/); assert.match(claim.query, /tier=eq\.pro/);
}));

test('webhook 6A: metadata naming a Premium account, junk, or an injection attempt gives no owner', () => withProfiles(async () => {
  db.tokens = [];
  for (const id of [PREM_ID, 'u-pro', `${MA_ID},user_id.is.null`, `x),or(id.gt.0`, 42, null]) {
    const w = await event('customer.subscription.created', withSub(sub('sub_own2', 'cus_pro', PRO), { tier: 'pro', user_id: id }));
    assert.deepEqual(ownerWrites(w), [], String(id));
    assert.equal(w.some(x => /user_id\.eq\./.test(x.query)), false, String(id));
  }
}));

test('webhook 6A: a Premium subscription never gets an owner, even with Pro metadata', () => withProfiles(async () => {
  db.tokens = [];
  const w = await event('customer.subscription.created', withSub(sub('sub_own3', 'cus_prem', PREMIUM), { tier: 'pro', user_id: MA_ID }));
  assert.deepEqual(ownerWrites(w), []);
}));

test('webhook 6A: without metadata, the owner the same Stripe customer already has (exactly one), else none', () => withProfiles(async () => {
  db.tokens = [{ stripe_customer_id: 'cus_pro', tier: 'pro', user_id: MA_ID }];
  let w = await event('customer.subscription.created', sub('sub_own4', 'cus_pro', PRO));
  assert.equal(w.find(x => x.method === 'POST' && x.table === 'tokens').body.user_id, MA_ID);
  db.tokens.push({ stripe_customer_id: 'cus_pro', tier: 'pro', user_id: PREM_ID });
  w = await event('customer.subscription.created', sub('sub_own5', 'cus_pro', PRO));
  assert.deepEqual(ownerWrites(w), [], 'two accounts on one customer: nobody is guessed');
  db.tokens = [{ stripe_customer_id: 'cus_pro', tier: 'premium', user_id: MA_ID }];
  w = await event('customer.subscription.created', sub('sub_own6', 'cus_pro', PRO));
  assert.deepEqual(ownerWrites(w), [], 'a Premium row names no Pro owner');
}));

test('webhook 7: a repeated or late delivery writes the same thing and never moves an owner', () => withProfiles(async () => {
  db.tokens = [];
  const s = withSub(sub('sub_own7', 'cus_pro', PRO), { tier: 'pro', user_id: MA_ID });
  const a = await event('customer.subscription.updated', s);
  const b = await event('customer.subscription.updated', s);
  assert.deepEqual(b.map(x => [x.method, x.query, x.body]), a.map(x => [x.method, x.query, x.body]), 'idempotent');
  // late: Stripe now says canceled → the row ends now; the owner is only ever filled where empty
  const late = await event('customer.subscription.deleted', { ...s, status: 'canceled' });
  for (const x of late.filter(x => x.method === 'PATCH' && !/user_id=is\.null/.test(x.query))) {
    assert.equal('user_id' in x.body, false);
    // SEC-006: rows whose access already ended keep their end (no expires_at in
    // the body); rows still open end now
    assert.ok(!('expires_at' in x.body) || x.body.expires_at <= Date.now(), 'an ended subscription grants nothing');
  }
  assert.ok(late.some(x => x.method === 'PATCH' && x.body && x.body.expires_at <= Date.now()), 'an open row is ended now');
  for (const x of ownerWrites(late)) assert.ok(x.method === 'POST' || /user_id=is\.null/.test(x.query), 'only an empty owner is filled');
}));

test('webhook 6A (review 22.12.2026): a Pro write without an owner touches only rows without one', () => withProfiles(async () => {
  db.tokens = [];
  const w = await event('customer.subscription.updated', sub('sub_own9', 'cus_none', PRO));
  // SEC-006 (N-M1): the rows a live write may take over are looked up first (one is taken);
  // the ownership rule lives in that lookup's filter (and in the takeover update that repeats it)
  const q = w.find(x => x.method === 'GET' && x.table === 'tokens' && /stripe_subscription_id\.is\.null/.test(x.query)).query;
  assert.match(q, /and\(stripe_subscription_id\.is\.null,user_id\.is\.null[,)]/);
  assert.match(q, /tier\.eq\.pro,user_id\.is\.null\)/, 'a released row of an account is not taken over by an ownerless subscription');
}));

test('webhook 6A (review 22.12.2026): the merge by email never takes a row an account owns, nor a Pro row', async () => {
  for (const [subId, extra] of [['sub_prem9', {}], [null, {}]]) {
    if (subId) st.subs.set(subId, sub(subId, 'cus_prem', PREMIUM));
    const w = await event('checkout.session.completed', { id: 'cs_m' + subId, object: 'checkout.session', customer: 'cus_prem', subscription: subId,
      customer_email: 'family@example.org', payment_status: 'paid', ...extra });
    const merge = w.find(x => x.method === 'PATCH' && /stripe_customer_id=is\.null/.test(x.query));
    assert.ok(merge, `merge attempted (${subId || 'one-time'})`);
    assert.match(merge.query, /user_id=is\.null/); assert.match(merge.query, /or(=\(|\()tier\.is\.null,tier\.neq\.pro\)/);
  }
});

test('webhook 6A: checkout.session.completed takes the owner from the session metadata', () => withProfiles(async () => {
  db.tokens = [];
  st.subs.set('sub_own8', sub('sub_own8', 'cus_pro', PRO));
  const w = await event('checkout.session.completed', { id: 'cs_own', object: 'checkout.session', customer: 'cus_pro', subscription: 'sub_own8',
    customer_email: 'dietolog@example.org', payment_status: 'paid', metadata: { tier: 'pro', user_id: MA_ID } });
  assert.equal(w.find(x => x.method === 'POST' && x.table === 'tokens')?.body.user_id, MA_ID);
  assert.ok(w.some(x => x.method === 'PATCH' && /user_id=is\.null/.test(x.query) && x.body.user_id === MA_ID));
}));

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
  // V3-P3B: a Pro row with this address but no owner (or another owner) is not hers
  db.tokens.push({ email: 'dietolog@example.org', expires_at: Date.now() + 864e5, tier: 'pro' });
  assert.equal((await proCheckout().call('at_pro')).statusCode, 200);
  db.tokens.push({ email: 'someone@else.org', expires_at: Date.now() + 864e5, tier: 'pro', user_id: 'u-pro' });
  assert.equal((await proCheckout().call('at_pro')).body.error, 'already_active', 'her own Pro row, whatever address it carries');
  db.tokens = [];
});

test('V3-P3D: past_due Pro — within 30 days still active; past the cap no access, and no second subscription while Stripe retries', async () => {
  // its own account: the checkout's per-account rate limit (10/h) is not shared with the other tests
  sessions.set('at_cap', { id: 'u-cap', email: 'cap@example.org' });
  setPro('verified');
  db.profiles.push({ user_id: 'u-cap', kind: 'pro' }); db.professional_profiles.push({ user_id: 'u-cap', status: 'verified' });
  const D = 864e5, mine = { email: 'cap@example.org', tier: 'pro', user_id: 'u-cap', subscription_status: 'past_due', expires_at: Date.now() + 20 * D };
  db.tokens = [{ ...mine, paid_until: Date.now() - 29 * D }];
  assert.equal((await proCheckout().call('at_cap')).body.error, 'already_active', 'inside the 30 days: still Pro');
  db.tokens = [{ ...mine, paid_until: Date.now() - 31 * D }];
  const p = proCheckout(); const r = await p.call('at_cap');
  assert.deepEqual([r.statusCode, r.body.error], [409, 'payment_outstanding'], 'pay the open invoice, not a new subscription');
  assert.equal(p.calls.length, 0, 'Stripe never called');
  db.tokens = [{ ...mine, subscription_status: 'canceled', expires_at: Date.now() - D, paid_until: Date.now() - 40 * D }];
  assert.equal((await proCheckout().call('at_cap')).statusCode, 200, 'the old subscription ended: a new one may start');
  db.tokens = [{ ...mine, subscription_status: 'unpaid', expires_at: Date.now() - D, paid_until: Date.now() - 40 * D }];
  assert.equal((await proCheckout().call('at_cap')).statusCode, 200, 'unpaid and past its period: nothing left to retry, a new one may start');
  db.tokens = [];
});

test('V3-P3D: accessFromRows caps a Pro row with a payment outstanding at paid_until + 30 days; Premium untouched', async () => {
  const { accessFromRows, PRO_PASTDUE_CAP_MS } = await import('../../api/_lib/verifiedIdentity.js');
  const D = 864e5, P = Date.now() - 31 * D, E = Date.now() + 20 * D;
  assert.equal(PRO_PASTDUE_CAP_MS, 30 * D);
  assert.deepEqual(accessFromRows([{ tier: 'pro', subscription_status: 'past_due', expires_at: E, paid_until: P }]), { active: false, found: true, until: P + 30 * D });
  assert.equal(accessFromRows([{ tier: 'pro', subscription_status: 'past_due', expires_at: E, paid_until: Date.now() - 29 * D }]).active, true);
  assert.equal(accessFromRows([{ tier: 'pro', subscription_status: 'past_due', expires_at: Math.floor(E / 1000), paid_until: Math.floor(P / 1000) }]).active, false, 'seconds');
  assert.equal(accessFromRows([{ tier: 'pro', subscription_status: 'past_due', expires_at: E, paid_until: null }]).active, true, 'paid up');
  const X = Date.now() - D;
  assert.equal(accessFromRows([{ tier: 'pro', subscription_status: 'past_due', expires_at: X, paid_until: Date.now() - 5 * D }]).until, X, 'the cap never extends the access');
  assert.equal(accessFromRows([{ tier: 'premium', subscription_status: 'past_due', expires_at: E, paid_until: P }]).active, true, 'Premium: not capped');
  assert.equal(accessFromRows([{ tier: 'pro', subscription_status: 'past_due', expires_at: null, paid_until: P }]).active, true, 'lifetime');
  assert.equal(accessFromRows([{ tier: 'pro', subscription_status: 'trialing', expires_at: E, paid_until: P }]).active, true, 'a trial is not capped');
  assert.equal(accessFromRows([{ tier: 'pro', subscription_status: 'unpaid', expires_at: E, paid_until: P }]).active, false, 'unpaid is');
});

test('Pro checkout: missing or malformed STRIPE_PRICE_PRO → 503, Stripe never called', async () => {
  setPro('verified');
  for (const v of ['', 'not-a-price', 'price_']) {
    const p = proCheckout({ ...process.env, STRIPE_PRICE_PRO: v });
    assert.equal((await p.call('at_pro')).body.error, 'pro_price_missing'); assert.equal(p.calls.length, 0);
  }
  assert.equal(proPriceId({ STRIPE_PRICE_PRO: ` ${PRO} ` }), PRO);
});

test('webhook: a subscriber on an earlier Pro price stays Pro after the price changes (never turns into Premium)', async () => {
  const OLD = 'price_pro_before_the_change';
  const env = { STRIPE_PRICE_PRO: PRO, STRIPE_PRICE_PRO_PREVIOUS: ` ${OLD} , ,price_pro_older` };
  assert.equal(isProPrice(OLD, env), true);
  assert.equal(isProPrice('price_pro_older', env), true);
  assert.equal(isProPrice(PRO, env), true);
  assert.equal(isProPrice(PREMIUM, env), false);
  for (const v of ['', undefined, null]) assert.equal(isProPrice(v, env), false);
  assert.equal(proPriceId(env), PRO, 'only the current price is sold');
});
