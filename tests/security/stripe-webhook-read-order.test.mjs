// SEC-005 — read-time ordering (tokens.stripe_synced_at) closes SEC-002's
// residual race R1 in both directions. Offline: fake Supabase (127.0.0.1 only)
// and fake Stripe behind node:https; no network, placeholder keys.
//   node --test tests/security/stripe-webhook-read-order.test.mjs
// Owner conditions (2026-11-28): duplicate / late / reordered events; ordering
// must not confuse the webhook receipt time with the subscription change time;
// cancellation, legitimate reactivation, renewal, late payment, replay; SEC-002
// stays active; works before the migration.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fakeTokens, fakeStripe } from './_lib/offline-backends.mjs';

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
const checkout = (subId, extra = {}) => ({ id: 'cs_' + subId, object: 'checkout.session', customer: 'cus_1', subscription: subId, customer_email: 'buyer@example.com', payment_status: 'paid', ...extra });
const invoice = (subId, extra = {}) => ({ id: 'in_' + subId, object: 'invoice', customer: 'cus_1', billing_reason: 'subscription_cycle',
  parent: { type: 'subscription_details', subscription_details: { subscription: subId } }, lines: { data: [] }, ...extra });

let n = 0;
// created: the event's own timestamp (seconds); id: re-use to replay the same event
async function send(type, obj, { created = now, id } = {}) {
  const payload = JSON.stringify({ id: id || 'evt_' + (++n), object: 'event', type, created, data: { object: obj } });
  const sig = stripe.webhooks.generateTestHeaderString({ payload, secret: WHSEC });
  const r = Readable.from([Buffer.from(payload)]); r.method = 'POST'; r.headers = { 'stripe-signature': sig };
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, send(b) { this.body = b; return this; }, end() { return this; }, setHeader() {} };
  const l = console.log, w = console.warn, e = console.error; console.log = console.warn = console.error = () => {};
  try { await handler(r, res); } finally { console.log = l; console.warn = w; console.error = e; }
  return res.statusCode;
}
const row = () => db.row('cus_1');
const hasAccess = () => { const r = row(); return !!r && (r.expires_at == null || Number(r.expires_at) > Date.now()); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function reset({ column = true } = {}) {
  db.tables.tokens.length = 0; db.tables.events.length = 0; db.log.length = 0;
  st.subs.clear(); st.customers.clear(); st.setFail(false); st.clearHold();
  st.customers.set('cus_1', { id: 'cus_1', object: 'customer', email: 'buyer@example.com' });
  db.setSyncedColumn(column);
}
async function buy(id = 'sub_1', end = P1) {
  st.subs.set(id, sub(id, 'active', end));
  assert.equal(await send('checkout.session.completed', checkout(id)), 200);
}
// Start `fn` with the next Stripe response held: it READS the subscription now
// and gets the answer only on release(). Waits until the read really happened.
async function startHeld(fn) {
  const release = st.holdNext();
  const p = fn();
  for (let i = 0; i < 500 && st.holdPending(); i++) await new Promise(r => setImmediate(r));
  if (st.holdPending()) { st.clearHold(); release(); await p; assert.fail('the webhook did not re-read the subscription from Stripe'); }
  await sleep(3); // the concurrent delivery below must read at a later millisecond
  return { release, done: p };
}

// ── R1, direction 1: a stale "active" read must not restore access after unpaid ──
async function staleActiveAfterUnpaid() {
  await buy();
  const slow = await startHeld(() => send('customer.subscription.updated', sub('sub_1', 'active')));  // reads ACTIVE now
  st.subs.set('sub_1', sub('sub_1', 'unpaid'));                                                       // dunning exhausted
  assert.equal(await send('customer.subscription.updated', sub('sub_1', 'unpaid')), 200);             // reads UNPAID later, writes first
  assert.equal(hasAccess(), false);
  slow.release(); await slow.done;                                                                    // stale ACTIVE write arrives last
}
test('R1 ↑: a delivery that read "active" before the subscription went unpaid cannot restore access', async () => {
  reset({ column: true });
  await staleActiveAfterUnpaid();
  assert.equal(hasAccess(), false, 'stale active read restored access');
  assert.equal(row().subscription_status, 'unpaid');
});
test('R1 ↑ control: without the read-time guard (column missing) the same race DOES restore access', async () => {
  reset({ column: false });
  await staleActiveAfterUnpaid();
  assert.equal(hasAccess(), true, 'control: expected the SEC-002-only behaviour to lose this race');
});

// ── R1, direction 2: a stale "unpaid" read must not revoke access after payment ──
async function staleUnpaidAfterPayment() {
  await buy();
  st.subs.set('sub_1', sub('sub_1', 'unpaid'));
  await send('customer.subscription.updated', sub('sub_1', 'unpaid'));
  assert.equal(hasAccess(), false);
  const slow = await startHeld(() => send('customer.subscription.updated', sub('sub_1', 'unpaid')));  // reads UNPAID now
  st.subs.set('sub_1', sub('sub_1', 'active', P2));                                                   // customer pays
  assert.equal(await send('invoice.payment_succeeded', invoice('sub_1')), 200);
  assert.equal(await send('customer.subscription.updated', sub('sub_1', 'active', P2)), 200);         // reads ACTIVE later
  assert.equal(hasAccess(), true);
  slow.release(); await slow.done;                                                                    // stale UNPAID write arrives last
}
test('R1 ↓: a delivery that read "unpaid" before the payment cannot revoke the paid access', async () => {
  reset({ column: true });
  await staleUnpaidAfterPayment();
  assert.equal(hasAccess(), true, 'stale unpaid read revoked a paid subscription');
  assert.equal(row().subscription_status, 'active');
  assert.equal(Number(row().expires_at), P2 * 1000);
});
test('R1 ↓ control: without the read-time guard (column missing) the same race DOES revoke access', async () => {
  reset({ column: false });
  await staleUnpaidAfterPayment();
  assert.equal(hasAccess(), false, 'control: expected the SEC-002-only behaviour to lose this race');
});

// ── ordering is by OUR read of Stripe, never by receipt time or event.created ──
test('receipt time / event time are not the change time: old and new events in any order converge on the current state, synced = read time', async () => {
  reset({ column: true }); await buy();
  st.subs.set('sub_1', sub('sub_1', 'unpaid'));
  const yearAgo = now - 365 * 86400;
  const t0 = Date.now();
  // an event created a year ago (snapshot active) arrives AFTER a fresh event (snapshot unpaid)
  await send('customer.subscription.updated', sub('sub_1', 'unpaid'), { created: now });
  await sleep(3);
  await send('customer.subscription.updated', sub('sub_1', 'active'), { created: yearAgo });
  const t1 = Date.now();
  assert.equal(row().subscription_status, 'unpaid', 'an old event restored its stale snapshot');
  assert.equal(hasAccess(), false);
  const synced = Number(row().stripe_synced_at);
  assert.ok(synced >= t0 && synced <= t1, `stripe_synced_at=${synced} is not the moment of the Stripe read`);
  assert.notEqual(synced, yearAgo * 1000, 'event.created used as the state time');
  assert.notEqual(synced, now * 1000, 'event.created used as the state time');
});

test('duplicate deliveries: same state, stripe_synced_at only moves forward', async () => {
  reset({ column: true }); await buy();
  const strip = r => { const { stripe_synced_at, ...rest } = r; return rest; };
  const before = strip(row());
  let last = Number(row().stripe_synced_at);
  for (let i = 0; i < 3; i++) {
    await sleep(2);
    assert.equal(await send('customer.subscription.updated', sub('sub_1', 'active')), 200);
    assert.ok(Number(row().stripe_synced_at) >= last, 'stripe_synced_at went backwards');
    last = Number(row().stripe_synced_at);
  }
  assert.deepEqual(strip(row()), before);
  assert.equal(db.tables.tokens.length, 1);
});

test('replay of an old event (same event id, much later) after a cancellation does not restore access', async () => {
  reset({ column: true }); await buy();
  const oldId = 'evt_old_active';
  await send('customer.subscription.updated', sub('sub_1', 'active'), { id: oldId, created: now - 7 * 86400 });
  st.subs.set('sub_1', sub('sub_1', 'canceled', P1, { ended_at: now }));
  await send('customer.subscription.deleted', sub('sub_1', 'canceled', P1, { ended_at: now }));
  assert.equal(hasAccess(), false);
  await sleep(2);
  await send('customer.subscription.updated', sub('sub_1', 'active'), { id: oldId, created: now - 7 * 86400 }); // replayed
  assert.equal(hasAccess(), false);
  assert.equal(row().subscription_status, 'canceled');
});

test('late delivery: a checkout and an invoice delivered after the cancellation grant nothing', async () => {
  reset({ column: true }); await buy();
  st.subs.set('sub_1', sub('sub_1', 'canceled', P1, { ended_at: now }));
  await send('customer.subscription.deleted', sub('sub_1', 'canceled', P1, { ended_at: now }));
  await sleep(2);
  await send('checkout.session.completed', checkout('sub_1'));
  await send('invoice.payment_succeeded', invoice('sub_1'));
  assert.equal(hasAccess(), false);
});

test('cancellation revokes; a stale "active" read held across the cancellation cannot re-grant', async () => {
  reset({ column: true }); await buy();
  const slow = await startHeld(() => send('customer.subscription.updated', sub('sub_1', 'active')));
  st.subs.set('sub_1', sub('sub_1', 'canceled', P1, { ended_at: now }));
  await send('customer.subscription.deleted', sub('sub_1', 'canceled', P1, { ended_at: now }));
  slow.release(); await slow.done;
  assert.equal(hasAccess(), false);
});

test('legitimate reactivation (unpaid → paid on the same subscription) restores access', async () => {
  reset({ column: true }); await buy();
  st.subs.set('sub_1', sub('sub_1', 'unpaid'));
  await send('customer.subscription.updated', sub('sub_1', 'unpaid'));
  assert.equal(hasAccess(), false);
  await sleep(2);
  st.subs.set('sub_1', sub('sub_1', 'active', P2));
  await send('invoice.payment_succeeded', invoice('sub_1'));
  await send('customer.subscription.updated', sub('sub_1', 'active', P2));
  assert.equal(hasAccess(), true);
  assert.equal(row().subscription_status, 'active');
  assert.equal(Number(row().expires_at), P2 * 1000);
});

test('renewal: the new period is written; a read of the old period held across the renewal cannot shorten it', async () => {
  reset({ column: true }); await buy();
  const slow = await startHeld(() => send('invoice.payment_succeeded', invoice('sub_1')));            // reads period P1
  st.subs.set('sub_1', sub('sub_1', 'active', P2));                                                   // renewed
  await send('invoice.payment_succeeded', invoice('sub_1'));
  assert.equal(Number(row().expires_at), P2 * 1000);
  slow.release(); await slow.done;
  assert.equal(Number(row().expires_at), P2 * 1000, 'stale read shortened the renewed period');
});

test('late payment: past_due keeps access, the late payment extends it, a stale past_due read does not undo it', async () => {
  reset({ column: true }); await buy();
  st.subs.set('sub_1', sub('sub_1', 'past_due', P1));
  await send('invoice.payment_failed', invoice('sub_1'));
  await send('customer.subscription.updated', sub('sub_1', 'past_due', P1));
  assert.equal(hasAccess(), true, 'past_due keeps access while Stripe retries');
  const slow = await startHeld(() => send('customer.subscription.updated', sub('sub_1', 'past_due', P1)));
  st.subs.set('sub_1', sub('sub_1', 'active', P2));                                                   // paid late
  await send('invoice.payment_succeeded', invoice('sub_1'));
  await send('customer.subscription.updated', sub('sub_1', 'active', P2));
  slow.release(); await slow.done;
  assert.equal(row().subscription_status, 'active');
  assert.equal(Number(row().expires_at), P2 * 1000);
});

test('before the migration (no stripe_synced_at column): every write still succeeds without it (SEC-002 behaviour)', async () => {
  reset({ column: false });
  await buy();
  assert.equal(hasAccess(), true);
  assert.equal('stripe_synced_at' in row(), false);
  st.subs.set('sub_1', sub('sub_1', 'active', P2));
  assert.equal(await send('invoice.payment_succeeded', invoice('sub_1')), 200);
  assert.equal(Number(row().expires_at), P2 * 1000);
  st.subs.set('sub_1', sub('sub_1', 'canceled', P1, { ended_at: now }));
  assert.equal(await send('customer.subscription.deleted', sub('sub_1', 'canceled')), 200);
  assert.equal(hasAccess(), false);
  // the guarded attempt was rejected by PostgREST and retried without the column
  assert.ok(db.log.some(e => e.method === 'PATCH' && /stripe_synced_at/.test(e.query + JSON.stringify(e.body))), 'guard was never attempted');
});

test('Stripe unreachable: .deleted still revokes from the snapshot without touching stripe_synced_at', async () => {
  reset({ column: true }); await buy();
  const synced = Number(row().stripe_synced_at);
  st.setFail(true);
  assert.equal(await send('customer.subscription.deleted', sub('sub_1', 'canceled')), 200);
  st.setFail(false);
  assert.equal(hasAccess(), false);
  assert.equal(Number(row().stripe_synced_at), synced);
});

test('writes record stripe_synced_at on every subscription write path (checkout, subscription event, invoice, new row)', async () => {
  reset({ column: true });
  st.subs.set('sub_9', sub('sub_9', 'active'));
  await send('customer.subscription.created', sub('sub_9', 'active'));      // no row yet → insert
  assert.ok(Number(row().stripe_synced_at) > 0, 'insert path');
  let prev = Number(row().stripe_synced_at);
  await sleep(2); await send('checkout.session.completed', checkout('sub_9'));
  assert.ok(Number(row().stripe_synced_at) > prev, 'checkout path'); prev = Number(row().stripe_synced_at);
  await sleep(2); await send('invoice.payment_succeeded', invoice('sub_9'));
  assert.ok(Number(row().stripe_synced_at) > prev, 'invoice path');
});
