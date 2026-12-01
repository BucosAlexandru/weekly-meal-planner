// SEC-002 — Stripe events arrive late, duplicated and out of order. Access must
// follow the subscription's CURRENT state: never restored after an ended
// subscription, never revoked while it is legitimately paid.
// Offline: in-memory `tokens` table behind fetch (127.0.0.1 only) and a fake
// Stripe API behind node:https (no network, placeholder keys).
//   node --test tests/security/stripe-webhook-ordering.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fakeTokens, fakeStripe } from './_lib/offline-backends.mjs';

import fs from 'node:fs';
// repo root = nearest ancestor with node_modules/stripe (tests/security/ → ../..)
let ROOT = path.dirname(fileURLToPath(import.meta.url));
while (!fs.existsSync(path.join(ROOT, 'node_modules/stripe')) && path.dirname(ROOT) !== ROOT) ROOT = path.dirname(ROOT);
const TARGET = path.resolve(ROOT, process.env.WEBHOOK_UNDER_TEST || 'api/stripe-webhook.js');
const db = fakeTokens();
const st = fakeStripe();
const WHSEC = 'whsec_offline_test_placeholder';
Object.assign(process.env, { STRIPE_SECRET_KEY: 'sk_test_offline_placeholder', STRIPE_WEBHOOK_SECRET: WHSEC, SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: 'offline-test-placeholder' });
const { default: Stripe } = await import(pathToFileURL(path.join(ROOT, 'node_modules/stripe/esm/stripe.esm.node.js')).href);
const { default: handler } = await import(pathToFileURL(TARGET).href);
const stripe = new Stripe('sk_test_offline_placeholder');

const now = Math.floor(Date.now() / 1000);
const P1 = now + 30 * 86400, P2 = now + 60 * 86400;
const sub = (id, status, end = P1, extra = {}) => ({ id, object: 'subscription', customer: 'cus_1', status, cancel_at_period_end: false,
  items: { data: [{ id: 'si_' + id, current_period_start: now, current_period_end: end, price: { id: 'price_1', product: 'prod_1' } }] }, ...extra });
const checkout = (subId, extra = {}) => ({ id: 'cs_' + subId, object: 'checkout.session', customer: 'cus_1', subscription: subId, customer_email: 'Buyer@Example.com', payment_status: 'paid', ...extra });
const invoice = (subId, extra = {}) => ({ id: 'in_' + subId, object: 'invoice', customer: 'cus_1', billing_reason: 'subscription_cycle',
  parent: { type: 'subscription_details', subscription_details: { subscription: subId } }, lines: { data: [] }, ...extra });

let n = 0;
async function send(type, obj) {
  const payload = JSON.stringify({ id: 'evt_' + (++n), object: 'event', type, created: now, data: { object: obj } });
  const sig = stripe.webhooks.generateTestHeaderString({ payload, secret: WHSEC });
  const r = Readable.from([Buffer.from(payload)]); r.method = 'POST'; r.headers = { 'stripe-signature': sig };
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, send(b) { this.body = b; return this; }, end() { return this; }, setHeader() {} };
  const l = console.log, w = console.warn, e = console.error; console.log = console.warn = console.error = () => {};
  try { await handler(r, res); } finally { console.log = l; console.warn = w; console.error = e; }
  return res.statusCode;
}
const row = () => db.row('cus_1');
const hasAccess = () => { const r = row(); return !!r && (r.expires_at == null || Number(r.expires_at) > Date.now()); };
function reset() {
  db.tables.tokens.length = 0; db.tables.events.length = 0;
  st.subs.clear(); st.customers.clear(); st.setFail(false);
  st.customers.set('cus_1', { id: 'cus_1', object: 'customer', email: 'Buyer@Example.com' });
}

// Race helper: start `fn` with the next Stripe response held. Fails fast (instead
// of hanging) if the webhook never asks Stripe for the current state.
async function startHeld(fn) {
  const release = st.holdNext();
  const p = fn();
  // wait until the held request has actually READ the subscription (stripe-node
  // sends it a few ticks later); only then may the caller change the state
  for (let i = 0; i < 500 && st.holdPending(); i++) await new Promise(r => setImmediate(r));
  if (st.holdPending()) { st.clearHold(); release(); await p; assert.fail('the webhook did not re-read the subscription from Stripe'); }
  return { release, done: p };
}
async function buy(id = 'sub_1', end = P1) {
  st.subs.set(id, sub(id, 'active', end));
  assert.equal(await send('checkout.session.completed', checkout(id)), 200);
}

test('cancellation, then a LATE customer.subscription.updated(active) → access stays revoked', async () => {
  reset(); await buy();
  st.subs.set('sub_1', sub('sub_1', 'canceled', P1, { ended_at: now }));
  await send('customer.subscription.deleted', sub('sub_1', 'canceled', P1, { ended_at: now }));
  assert.equal(hasAccess(), false);
  await send('customer.subscription.updated', sub('sub_1', 'active'));     // stale snapshot
  assert.equal(hasAccess(), false, 'late updated(active) restored access');
  assert.equal(row().subscription_status, 'canceled');
});

test('duplicate / late checkout.session.completed after cancellation does not restore access', async () => {
  reset(); await buy();
  st.subs.set('sub_1', sub('sub_1', 'canceled', P1, { ended_at: now }));
  await send('customer.subscription.deleted', sub('sub_1', 'canceled'));
  await send('checkout.session.completed', checkout('sub_1'));             // re-delivered
  assert.equal(hasAccess(), false);
});

test('late renewal invoice after cancellation does not restore access', async () => {
  reset(); await buy();
  st.subs.set('sub_1', sub('sub_1', 'canceled', P1, { ended_at: now }));
  await send('customer.subscription.deleted', sub('sub_1', 'canceled'));
  await send('invoice.payment_succeeded', invoice('sub_1', { lines: { data: [{ type: 'subscription', proration: false, period: { start: now, end: P2 } }] } }));
  assert.equal(hasAccess(), false);
});

test('duplicate events are idempotent (same event 3×, same row)', async () => {
  reset(); await buy();
  await send('customer.subscription.updated', sub('sub_1', 'active'));
  const before = JSON.stringify(row());
  for (let i = 0; i < 3; i++) await send('customer.subscription.updated', sub('sub_1', 'active'));
  await send('checkout.session.completed', checkout('sub_1'));
  await send('invoice.payment_succeeded', invoice('sub_1'));
  assert.equal(JSON.stringify(row()), before);
  assert.equal(db.tables.tokens.length, 1);
});

test('out of order: stale updated(past_due) arriving after the recovery keeps the paid access', async () => {
  reset(); await buy();
  // payment failed → past_due, then recovered → active for the next period
  st.subs.set('sub_1', sub('sub_1', 'active', P2));
  await send('invoice.payment_succeeded', invoice('sub_1'));
  await send('customer.subscription.updated', sub('sub_1', 'past_due', P1)); // stale
  assert.equal(row().subscription_status, 'active');
  assert.equal(Number(row().expires_at), P2 * 1000, 'legitimately paid period was shortened');
});

test('renewal: invoice.payment_succeeded moves access to the new period', async () => {
  reset(); await buy();
  st.subs.set('sub_1', sub('sub_1', 'active', P2));
  await send('invoice.payment_succeeded', invoice('sub_1'));
  assert.equal(Number(row().expires_at), P2 * 1000);
});

test('payment failed: past_due keeps access to the period end while Stripe retries; unpaid revokes', async () => {
  reset(); await buy();
  st.subs.set('sub_1', sub('sub_1', 'past_due', P1));
  // Stripe sends both, in either order
  await send('invoice.payment_failed', invoice('sub_1'));
  await send('customer.subscription.updated', sub('sub_1', 'past_due'));
  assert.equal(row().subscription_status, 'past_due');
  assert.equal(hasAccess(), true);
  st.subs.set('sub_1', sub('sub_1', 'unpaid', P1));
  await send('customer.subscription.updated', sub('sub_1', 'unpaid'));
  assert.equal(hasAccess(), false);
  // the customer pays the open invoice → active again: reinstatement is justified
  st.subs.set('sub_1', sub('sub_1', 'active', P2));
  await send('invoice.payment_succeeded', invoice('sub_1'));
  assert.equal(hasAccess(), true);
  assert.equal(Number(row().expires_at), P2 * 1000);
});

test('incomplete subscription: no access; access only once it is really active', async () => {
  reset();
  st.subs.set('sub_1', sub('sub_1', 'incomplete'));
  await send('customer.subscription.created', sub('sub_1', 'incomplete'));
  assert.ok(row(), 'row created before checkout');
  assert.equal(hasAccess(), false, 'incomplete must not grant access');
  // a stale created(active)-looking snapshot does not help while Stripe says incomplete
  await send('customer.subscription.updated', sub('sub_1', 'active'));
  assert.equal(hasAccess(), false);
  st.subs.set('sub_1', sub('sub_1', 'incomplete_expired'));
  await send('customer.subscription.updated', sub('sub_1', 'incomplete_expired'));
  assert.equal(hasAccess(), false);
});

test('incomplete → active (3-D Secure completed): access granted when Stripe says active', async () => {
  reset();
  st.subs.set('sub_1', sub('sub_1', 'incomplete'));
  await send('customer.subscription.created', sub('sub_1', 'incomplete'));
  st.subs.set('sub_1', sub('sub_1', 'active'));
  await send('customer.subscription.updated', sub('sub_1', 'active'));
  assert.equal(hasAccess(), true);
  assert.equal(Number(row().expires_at), P1 * 1000);
});

test('re-subscribe: late events of the OLD subscription never touch the NEW one', async () => {
  reset(); await buy('sub_old');
  st.subs.set('sub_old', sub('sub_old', 'canceled', P1, { ended_at: now }));
  await send('customer.subscription.deleted', sub('sub_old', 'canceled'));
  await buy('sub_new', P2);
  assert.equal(row().stripe_subscription_id, 'sub_new');
  assert.equal(hasAccess(), true);
  // stale old events, in any order
  await send('customer.subscription.updated', sub('sub_old', 'active'));
  await send('customer.subscription.deleted', sub('sub_old', 'canceled'));
  await send('checkout.session.completed', checkout('sub_old'));
  await send('invoice.payment_succeeded', invoice('sub_old'));
  assert.equal(row().stripe_subscription_id, 'sub_new');
  assert.equal(hasAccess(), true, 'old subscription events revoked the new paid access');
  assert.equal(Number(row().expires_at), P2 * 1000);
  assert.equal(db.tables.tokens.length, 1);
});

test('re-subscribe without a checkout event (e.g. via portal): a live new subscription takes over an ended row', async () => {
  reset(); await buy('sub_old');
  st.subs.set('sub_old', sub('sub_old', 'canceled', P1, { ended_at: now }));
  await send('customer.subscription.deleted', sub('sub_old', 'canceled'));
  st.subs.set('sub_new', sub('sub_new', 'active', P2));
  await send('customer.subscription.created', sub('sub_new', 'active', P2));
  assert.equal(row().stripe_subscription_id, 'sub_new');
  assert.equal(hasAccess(), true);
});

test('Stripe unreachable: grant-type events answer 500 (Stripe retries) and write nothing', async () => {
  reset(); await buy();
  st.subs.set('sub_1', sub('sub_1', 'canceled', P1, { ended_at: now }));
  await send('customer.subscription.deleted', sub('sub_1', 'canceled'));
  const before = JSON.stringify(row());
  st.setFail(true);
  assert.equal(await send('customer.subscription.updated', sub('sub_1', 'active')), 500);
  assert.equal(await send('invoice.payment_succeeded', invoice('sub_1')), 500);
  assert.equal(JSON.stringify(row()), before);
  assert.equal(hasAccess(), false);
});

test('Stripe unreachable: .deleted still revokes (revoking is always safe)', async () => {
  reset(); await buy();
  st.setFail(true);
  assert.equal(await send('customer.subscription.deleted', sub('sub_1', 'canceled')), 200);
  assert.equal(hasAccess(), false);
});

test('cancel at period end: access kept until the period end, revoked by the final .deleted', async () => {
  reset(); await buy();
  st.subs.set('sub_1', sub('sub_1', 'active', P1, { cancel_at_period_end: true }));
  await send('customer.subscription.updated', sub('sub_1', 'active', P1, { cancel_at_period_end: true }));
  assert.equal(hasAccess(), true);
  assert.equal(row().cancel_at_period_end, true);
  st.subs.set('sub_1', sub('sub_1', 'canceled', P1, { ended_at: P1 }));
  await send('customer.subscription.deleted', sub('sub_1', 'canceled'));
  assert.equal(hasAccess(), false);
});

test('no subscription row is ever written with a NULL expiry (null = lifetime)', async () => {
  reset(); await buy();
  for (const s of ['active', 'past_due', 'unpaid', 'incomplete', 'paused', 'canceled', 'trialing']) {
    st.subs.set('sub_1', sub('sub_1', s));
    await send('customer.subscription.updated', sub('sub_1', s));
    assert.notEqual(row().expires_at, null, s);
  }
});

// ── review-1 findings (SEC-002 staged review, 2026-11-26) ───────────────────

test('ADV-A: re-delivered checkout while Stripe is unreachable after a cancellation → 500, no grant', async () => {
  reset(); await buy();
  st.subs.set('sub_1', sub('sub_1', 'canceled', P1, { ended_at: now }));
  await send('customer.subscription.deleted', sub('sub_1', 'canceled'));
  const before = JSON.stringify(row());
  st.setFail(true);
  assert.equal(await send('checkout.session.completed', checkout('sub_1')), 500, 'Stripe must retry');
  assert.equal(JSON.stringify(row()), before);
  assert.equal(hasAccess(), false);
});

test('ADV-E: checkout whose subscription does not exist (404) grants nothing', async () => {
  reset();
  assert.equal(await send('checkout.session.completed', checkout('sub_missing')), 200);
  assert.equal(row(), undefined);
});

test('new paid customer while Stripe is unreachable: provisional row (never lifetime) + 500; the retry writes the exact state', async () => {
  reset();
  st.subs.set('sub_1', sub('sub_1', 'active', P1));
  st.setFail(true);
  assert.equal(await send('checkout.session.completed', checkout('sub_1')), 500);
  assert.ok(row(), 'provisional row');
  assert.notEqual(row().expires_at, null);
  assert.ok(Number(row().expires_at) <= Date.now() + 36 * 86400 * 1000);
  st.setFail(false);
  assert.equal(await send('checkout.session.completed', checkout('sub_1')), 200); // Stripe's retry
  assert.equal(Number(row().expires_at), P1 * 1000);
  assert.equal(db.tables.tokens.length, 1);
});

test('unpaid (async) checkout while Stripe is unreachable gets no provisional access', async () => {
  reset();
  st.setFail(true);
  assert.equal(await send('checkout.session.completed', checkout('sub_1', { payment_status: 'unpaid' })), 500);
  assert.equal(row(), undefined);
});

test('ADV-B race: a delivery that read "active" BEFORE a concurrent .deleted cannot resurrect the row', async () => {
  reset(); await buy();
  const { release, done: slow } = await startHeld(() => send('customer.subscription.updated', sub('sub_1', 'active'))); // A read "active", answer delayed
  st.subs.set('sub_1', sub('sub_1', 'canceled', P1, { ended_at: now }));
  await send('customer.subscription.deleted', sub('sub_1', 'canceled'));
  assert.equal(hasAccess(), false);
  release();
  assert.equal(await slow, 200);
  assert.equal(hasAccess(), false, 'stale "active" read resurrected a canceled subscription');
  assert.equal(row().subscription_status, 'canceled');
  assert.equal(db.tables.tokens.filter(r => r.stripe_customer_id === 'cus_1').length, 1, 'no duplicate live row');
});

test('same race through checkout: stale read cannot resurrect either', async () => {
  reset(); await buy();
  const { release, done: slow } = await startHeld(() => send('checkout.session.completed', checkout('sub_1')));
  st.subs.set('sub_1', sub('sub_1', 'canceled', P1, { ended_at: now }));
  await send('customer.subscription.deleted', sub('sub_1', 'canceled'));
  release();
  await slow;
  assert.equal(hasAccess(), false);
});

test('two live subscriptions: the second never takes over the first one\'s row; canceling one keeps the other', async () => {
  reset(); await buy('sub_A', P1);
  await buy('sub_B', P2);
  const rows = db.tables.tokens.filter(r => r.stripe_customer_id === 'cus_1');
  assert.deepEqual(rows.map(r => r.stripe_subscription_id).sort(), ['sub_A', 'sub_B']);
  st.subs.set('sub_B', sub('sub_B', 'canceled', P2, { ended_at: now }));
  await send('customer.subscription.deleted', sub('sub_B', 'canceled'));
  const a = db.tables.tokens.find(r => r.stripe_subscription_id === 'sub_A');
  assert.ok(Number(a.expires_at) > Date.now(), 'sub_A access lost when sub_B was canceled');
});

test('unpaid → paid: reinstatement through the same subscription is allowed (not terminal)', async () => {
  reset(); await buy();
  st.subs.set('sub_1', sub('sub_1', 'unpaid', P1));
  await send('customer.subscription.updated', sub('sub_1', 'unpaid'));
  assert.equal(hasAccess(), false);
  st.subs.set('sub_1', sub('sub_1', 'active', P2));
  await send('customer.subscription.updated', sub('sub_1', 'active', P2));
  assert.equal(hasAccess(), true);
  assert.equal(row().subscription_status, 'active');
});

test('renewal race: a delivery that read the OLD period cannot shorten the renewed access', async () => {
  reset(); await buy('sub_1', P1);
  const { release, done: slow } = await startHeld(() => send('customer.subscription.updated', sub('sub_1', 'active', P1))); // A read P1, answer delayed
  st.subs.set('sub_1', sub('sub_1', 'active', P2));     // renewal
  await send('invoice.payment_succeeded', invoice('sub_1'));
  assert.equal(Number(row().expires_at), P2 * 1000);
  release();
  assert.equal(await slow, 200);
  assert.equal(Number(row().expires_at), P2 * 1000, 'stale read shortened paid access to the old period');
});

test('renewal race through the invoice path: a stale invoice read cannot shorten the renewed access', async () => {
  reset(); await buy('sub_1', P1);
  const { release, done: slow } = await startHeld(() => send('invoice.payment_failed', invoice('sub_1'))); // read P1 (past_due-era), answer delayed
  st.subs.set('sub_1', sub('sub_1', 'active', P2));     // renewal paid meanwhile
  await send('invoice.payment_succeeded', invoice('sub_1'));
  assert.equal(Number(row().expires_at), P2 * 1000);
  release();
  assert.equal(await slow, 200);
  assert.equal(Number(row().expires_at), P2 * 1000, 'stale invoice read shortened paid access to the old period');
});

test('same race through the invoice path: a renewal invoice that read "active" before .deleted cannot re-grant', async () => {
  reset(); await buy('sub_1', P1);
  const { release, done: slow } = await startHeld(() => send('invoice.payment_succeeded', invoice('sub_1'))); // read active P1, answer delayed
  st.subs.set('sub_1', sub('sub_1', 'canceled', P1, { ended_at: now }));
  await send('customer.subscription.deleted', sub('sub_1', 'canceled'));
  assert.equal(hasAccess(), false);
  release();
  assert.equal(await slow, 200);
  assert.equal(hasAccess(), false, 'stale invoice read re-granted a canceled subscription');
});

test('provisional row is withdrawn if Stripe later says the subscription does not exist', async () => {
  reset();
  st.setFail(true);
  assert.equal(await send('checkout.session.completed', checkout('sub_x')), 500);
  assert.equal(hasAccess(), true, 'provisional access while Stripe is down');
  st.setFail(false);                                     // retry: sub_x unknown to Stripe
  assert.equal(await send('checkout.session.completed', checkout('sub_x')), 200);
  assert.equal(hasAccess(), false);
});
