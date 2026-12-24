// SEC-006 — idempotent, ordered Stripe webhook (owner brief 24.12.2026).
// Reproduces the two reported defects and pins every guarantee of the brief:
//   * a duplicate cancellation never extends access (expires_at never moves later
//     once access has ended);
//   * an old notification never overwrites a newer state, also when two reads
//     happen in the same millisecond (ordering = a database sequence ticket taken
//     BEFORE the Stripe read, never event.created nor a clock);
//   * every Stripe event id is processed once (ledger); concurrent deliveries of
//     the same id never both write; a failed attempt can be retried;
//   * a Premium payment never re-activates Pro, a Pro payment never gives Premium;
//   * a webhook never moves a row to another user_id;
//   * paid_until moves only with proof from Stripe (the latest PAID invoice);
//   * retries and any delivery order converge on the same final row.
// Offline: fake Supabase (127.0.0.1 only) and fake Stripe behind node:https.
//   node --test tests/security/stripe-webhook-idempotency.test.mjs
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

const DAY = 86400;
const now = Math.floor(Date.now() / 1000);
const P1 = now + 30 * DAY;
const PRO_PRICE = 'price_pro_test';
const PRO_A = '11111111-1111-4111-8111-111111111111', PRO_B = '22222222-2222-4222-8222-222222222222';
const sub = (id, status, { end = P1, start = now, price = 'price_1', cust = 'cus_1', ...extra } = {}) => ({ id, object: 'subscription', customer: cust, status,
  cancel_at_period_end: false, start_date: now - 90 * DAY,
  items: { data: [{ id: 'si_' + id, current_period_start: start, current_period_end: end, price: { id: price, product: 'prod_1' } }] }, ...extra });
const checkout = (subId, extra = {}) => ({ id: 'cs_' + subId, object: 'checkout.session', customer: 'cus_1', subscription: subId, customer_email: 'buyer@example.com', payment_status: 'paid', ...extra });
const invoice = (subId, extra = {}) => ({ id: 'in_' + subId, object: 'invoice', customer: 'cus_1', billing_reason: 'subscription_cycle',
  parent: { type: 'subscription_details', subscription_details: { subscription: subId } }, lines: { data: [] }, ...extra });
const paidInvoice = (subId, periodEnd, created, amount = 1500) => ({ id: `in_paid_${subId}_${periodEnd}`, object: 'invoice', subscription: subId, status: 'paid', created, amount_paid: amount,
  parent: { type: 'subscription_details', subscription_details: { subscription: subId } },
  lines: { object: 'list', data: [{ id: 'il_' + periodEnd, period: { start: periodEnd - 30 * DAY, end: periodEnd } }] } });

let n = 0;
async function send(type, obj, { created = now, id } = {}) {
  const evtId = id || 'evt_' + (++n);
  const payload = JSON.stringify({ id: evtId, object: 'event', type, created, data: { object: obj } });
  const sig = stripe.webhooks.generateTestHeaderString({ payload, secret: WHSEC });
  const r = Readable.from([Buffer.from(payload)]); r.method = 'POST'; r.headers = { 'stripe-signature': sig };
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, send(b) { this.body = b; return this; }, end() { return this; }, setHeader() {} };
  const l = console.log, w = console.warn, e = console.error; console.log = console.warn = console.error = () => {};
  try { await handler(r, res); } finally { console.log = l; console.warn = w; console.error = e; }
  return res.statusCode;
}
const rows = () => db.tables.tokens;
const row = (cust = 'cus_1') => db.row(cust);
const hasAccess = r => !!r && (r.expires_at == null || Number(r.expires_at) > Date.now());
const sleep = ms => new Promise(r => setTimeout(r, ms));
const tokenWrites = from => db.log.slice(from).filter(l => l.table === 'tokens' && l.method !== 'GET');

function reset({ seq = true, ledger = true, pro = false } = {}) {
  db.tables.tokens.length = 0; db.tables.events.length = 0; db.log.length = 0;
  db.tables.profiles = [{ user_id: PRO_A, kind: 'pro' }, { user_id: PRO_B, kind: 'pro' }];
  st.subs.clear(); st.customers.clear(); st.invoices.length = 0; st.setFail(false); st.clearHold();
  st.customers.set('cus_1', { id: 'cus_1', object: 'customer', email: 'buyer@example.com' });
  db.setSyncedColumn(false); db.setSeq(seq); db.setLedger(ledger); db.setAbsentColumns([]);
  if (pro) { process.env.MP_FEATURES = 'accounts,pro'; process.env.STRIPE_PRICE_PRO = PRO_PRICE; }
  else { delete process.env.MP_FEATURES; delete process.env.STRIPE_PRICE_PRO; }
}
async function buy(id = 'sub_1', opts = {}) {
  st.subs.set(id, sub(id, 'active', opts));
  st.invoices.push(paidInvoice(id, opts.end || P1, now));
  assert.equal(await send('checkout.session.completed', checkout(id, opts.meta ? { metadata: { user_id: opts.meta } } : {})), 200);
}
async function startHeld(fn) {
  const release = st.holdNext();
  const p = fn();
  for (let i = 0; i < 500 && st.holdPending(); i++) await new Promise(r => setImmediate(r));
  if (st.holdPending()) { st.clearHold(); release(); await p; assert.fail('the webhook did not re-read the subscription from Stripe'); }
  return { release, done: p };
}
// Freeze the clock: every read of the race happens in the SAME millisecond.
function frozenClock() { const real = Date.now, t = real(); Date.now = () => t; return () => { Date.now = real; }; }

// ── Defect 1: a duplicate cancellation must not extend access ────────────────
for (const pro of [false, true]) {
  test(`defect 1 (${pro ? 'Pro' : 'Premium'}): a re-delivered cancellation never moves the end of access later`, async () => {
    for (const ledger of [true, false]) {
      reset({ pro, ledger });
      await buy('sub_1', pro ? { price: PRO_PRICE, meta: PRO_A } : {});
      st.subs.set('sub_1', sub('sub_1', 'canceled', pro ? { price: PRO_PRICE } : {}));
      assert.equal(await send('customer.subscription.deleted', sub('sub_1', 'canceled'), { id: 'evt_del' }), 200);
      const ended = Number(row().expires_at);
      assert.equal(hasAccess(row()), false);
      await sleep(15);
      assert.equal(await send('customer.subscription.deleted', sub('sub_1', 'canceled'), { id: 'evt_del' }), 200);     // same event again
      assert.equal(await send('customer.subscription.deleted', sub('sub_1', 'canceled')), 200);                       // another delivery, new id
      assert.equal(await send('customer.subscription.updated', sub('sub_1', 'canceled')), 200);
      assert.equal(await send('invoice.payment_failed', invoice('sub_1')), 200);
      assert.equal(Number(row().expires_at), ended, `ledger=${ledger}: the end of access moved after the cancellation`);
    }
  });
}
test('defect 1, Stripe unreachable: the .deleted snapshot revokes but never moves an ended access later', async () => {
  reset();
  await buy();
  st.subs.set('sub_1', sub('sub_1', 'canceled'));
  assert.equal(await send('customer.subscription.deleted', sub('sub_1', 'canceled')), 200);
  const ended = Number(row().expires_at);
  await sleep(15);
  st.setFail(true);
  assert.equal(await send('customer.subscription.deleted', sub('sub_1', 'canceled')), 200);
  assert.equal(Number(row().expires_at), ended);
});

// ── Defect 2: an old notification delivered after a newer one ─────────────────
async function staleActiveAfterUnpaid() {
  await buy();
  const slow = await startHeld(() => send('customer.subscription.updated', sub('sub_1', 'active'), { created: now }));
  st.subs.set('sub_1', sub('sub_1', 'unpaid'));
  assert.equal(await send('customer.subscription.updated', sub('sub_1', 'unpaid'), { created: now }), 200);   // SAME event.created
  slow.release(); assert.equal(await slow.done, 200);
}
test('defect 2: two reads in the SAME millisecond, delivered in the opposite order — the newer state stays (no grant back)', async () => {
  reset();
  const restore = frozenClock();
  try { await staleActiveAfterUnpaid(); } finally { restore(); }
  assert.equal(hasAccess(row()), false, 'a stale "active" read restored access');
  assert.equal(row().subscription_status, 'unpaid');
});
test('defect 2: the same race in the other direction — a stale "unpaid" read never revokes a newer payment', async () => {
  reset();
  const restore = frozenClock();
  try {
    await buy();
    st.subs.set('sub_1', sub('sub_1', 'unpaid'));
    assert.equal(await send('customer.subscription.updated', sub('sub_1', 'unpaid')), 200);
    const slow = await startHeld(() => send('customer.subscription.updated', sub('sub_1', 'unpaid')));    // reads UNPAID
    st.subs.set('sub_1', sub('sub_1', 'active'));                                                          // the customer pays
    assert.equal(await send('invoice.payment_succeeded', invoice('sub_1')), 200);
    assert.equal(await send('customer.subscription.updated', sub('sub_1', 'active')), 200);
    slow.release(); assert.equal(await slow.done, 200);
  } finally { restore(); }
  assert.equal(row().subscription_status, 'active');
  assert.equal(hasAccess(row()), true, 'a stale "unpaid" read revoked the newer payment');
});
test('a write refused as stale is reconciled: the loser re-reads Stripe once and the final row is the CURRENT state', async () => {
  reset();
  await buy();
  // ticket 1 is taken, then its read is held; ticket 2 reads and writes; the
  // state changes AFTER ticket 2's read, so ticket 1's (later) read is the newest
  const slow = await startHeld(() => send('customer.subscription.updated', sub('sub_1', 'active')));
  assert.equal(await send('customer.subscription.updated', sub('sub_1', 'active')), 200);
  st.subs.set('sub_1', sub('sub_1', 'past_due', { end: P1 + 30 * DAY }));
  slow.release(); assert.equal(await slow.done, 200);
  assert.equal(row().subscription_status, 'past_due', 'the newest read was dropped instead of reconciled');
});
test('event.created is not used for ordering: an event created LATER but carrying an older state cannot win', async () => {
  reset();
  await buy();
  st.subs.set('sub_1', sub('sub_1', 'canceled'));
  assert.equal(await send('customer.subscription.deleted', sub('sub_1', 'canceled'), { created: now }), 200);
  assert.equal(await send('customer.subscription.updated', sub('sub_1', 'active'), { created: now + 3600 }), 200);
  assert.equal(hasAccess(row()), false);
});

// ── Event ledger ─────────────────────────────────────────────────────────────
test('ledger: the same event id is processed once; a second delivery reads nothing and writes nothing', async () => {
  reset();
  await buy();
  st.subs.set('sub_1', sub('sub_1', 'active', { end: P1 + 30 * DAY }));
  assert.equal(await send('invoice.payment_succeeded', invoice('sub_1'), { id: 'evt_renew' }), 200);
  const calls = st.calls.length, from = db.log.length;
  assert.equal(await send('invoice.payment_succeeded', invoice('sub_1'), { id: 'evt_renew' }), 200);
  assert.equal(st.calls.length, calls, 'a processed event was read from Stripe again');
  assert.deepEqual(tokenWrites(from), [], 'a processed event wrote tokens again');
  assert.ok(db.ledger.get('evt_renew').processed);
});
test('ledger: two concurrent deliveries of the same id — one processes, the other is told to retry later (409), never both', async () => {
  reset();
  await buy();
  const first = await startHeld(() => send('customer.subscription.updated', sub('sub_1', 'active'), { id: 'evt_c' }));
  const from = db.log.length;
  assert.equal(await send('customer.subscription.updated', sub('sub_1', 'active'), { id: 'evt_c' }), 409);
  assert.deepEqual(tokenWrites(from), []);
  first.release(); assert.equal(await first.done, 200);
  assert.equal(await send('customer.subscription.updated', sub('sub_1', 'active'), { id: 'evt_c' }), 200);
  assert.equal(db.ledger.get('evt_c').attempts, 1);
});
test('ledger: a failed attempt (Stripe down) is released, so Stripe\'s retry of the same id is processed', async () => {
  reset();
  await buy();
  st.setFail(true);
  assert.equal(await send('customer.subscription.updated', sub('sub_1', 'active', { end: P1 + 30 * DAY }), { id: 'evt_r' }), 500);
  assert.equal(db.ledger.get('evt_r').processed, null);
  st.setFail(false); st.subs.set('sub_1', sub('sub_1', 'active', { end: P1 + 30 * DAY }));
  assert.equal(await send('customer.subscription.updated', sub('sub_1', 'active'), { id: 'evt_r' }), 200);
  assert.equal(Number(row().expires_at), (P1 + 30 * DAY) * 1000);
  assert.ok(db.ledger.get('evt_r').processed);
});
test('without the SEC-006 migration (no ticket, no ledger) every event still syncs, as before', async () => {
  reset({ seq: false, ledger: false });
  await buy();
  st.subs.set('sub_1', sub('sub_1', 'canceled'));
  assert.equal(await send('customer.subscription.deleted', sub('sub_1', 'canceled')), 200);
  assert.equal(hasAccess(row()), false);
  assert.equal(rows().some(r => 'stripe_sync_seq' in r), false);
});

// ── Tiers and owners ─────────────────────────────────────────────────────────
test('a Premium payment never re-activates an ended Pro row; a Pro payment never takes over a Premium row', async () => {
  reset({ pro: true });
  await buy('sub_pro', { price: PRO_PRICE, meta: PRO_A });
  st.subs.set('sub_pro', sub('sub_pro', 'canceled', { price: PRO_PRICE }));
  assert.equal(await send('customer.subscription.deleted', sub('sub_pro', 'canceled')), 200);
  const proEnd = Number(rows().find(r => r.tier === 'pro').expires_at);
  await buy('sub_prem');                                                   // Premium price, same customer
  const pro = rows().filter(r => r.tier === 'pro'), prem = rows().filter(r => r.tier === 'premium');
  assert.equal(pro.length, 1); assert.equal(Number(pro[0].expires_at), proEnd, 'the Premium payment touched the Pro row');
  assert.equal(prem.length, 1); assert.equal(hasAccess(prem[0]), true);
  st.subs.set('sub_prem', sub('sub_prem', 'canceled'));
  assert.equal(await send('customer.subscription.deleted', sub('sub_prem', 'canceled')), 200);
  await buy('sub_pro2', { price: PRO_PRICE, meta: PRO_A });
  assert.equal(rows().find(r => r.stripe_subscription_id === 'sub_pro2').tier, 'pro');
  assert.equal(hasAccess(rows().find(r => r.tier === 'premium')), false, 'the Pro payment gave Premium access');
});
test('a webhook never moves a Pro row to another account (user_id), whatever the metadata says', async () => {
  reset({ pro: true });
  await buy('sub_pro', { price: PRO_PRICE, meta: PRO_A });
  assert.equal(row().user_id, PRO_A);
  st.subs.set('sub_pro', sub('sub_pro', 'active', { price: PRO_PRICE, end: P1 + 30 * DAY, metadata: { user_id: PRO_B } }));
  assert.equal(await send('customer.subscription.updated', sub('sub_pro', 'active')), 200);
  assert.equal(await send('checkout.session.completed', checkout('sub_pro', { metadata: { user_id: PRO_B } })), 200);
  assert.ok(rows().every(r => r.user_id !== PRO_B), 'a row was moved to another account');
  assert.ok(db.log.every(l => l.table !== 'tokens' || l.method !== 'PATCH' || !l.body || !('user_id' in l.body) || l.query.includes('user_id=is.null')),
    'a tokens write set user_id on a row that already had an owner');
});
test('an ended subscription never touches a lifetime (one-time) purchase of the same customer', async () => {
  reset();
  db.tables.tokens.push({ id: 900, email: 'buyer@example.com', stripe_customer_id: 'cus_1', stripe_subscription_id: null, subscription_status: 'active', expires_at: null });
  await buy();
  st.subs.set('sub_1', sub('sub_1', 'canceled'));
  assert.equal(await send('customer.subscription.deleted', sub('sub_1', 'canceled')), 200);
  const life = rows().find(r => r.id === 900);
  assert.equal(life.expires_at, null, 'the lifetime purchase was revoked');
  assert.equal(life.stripe_subscription_id, null);
});

test('an ended subscription never revokes another, unlinked access of the same customer (e.g. granted by hand)', async () => {
  reset();
  const until = Date.now() + 40 * DAY * 1000;
  await buy();   // (a LIVE purchase links an unlinked row by design; this one is added afterwards)
  db.tables.tokens.push({ id: 901, email: 'buyer@example.com', stripe_customer_id: 'cus_1', stripe_subscription_id: null, subscription_status: 'active', expires_at: until, stripe_sync_seq: 0 });
  st.subs.set('sub_1', sub('sub_1', 'canceled'));
  assert.equal(await send('customer.subscription.deleted', sub('sub_1', 'canceled')), 200);
  const other = rows().find(r => r.id === 901);
  assert.deepEqual([other.expires_at, other.subscription_status, other.stripe_subscription_id], [until, 'active', null]);
});

// ── Review 24.12.2026 (M1, M2, S1–S4) ───────────────────────────────────────
test('M1: a subscription row with NO end (legacy lifetime-shaped) is ended by the cancellation', async () => {
  reset();
  db.tables.tokens.push({ id: 902, email: 'buyer@example.com', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1', subscription_status: 'active', expires_at: null, stripe_sync_seq: 0 });
  st.subs.set('sub_1', sub('sub_1', 'canceled'));
  assert.equal(await send('customer.subscription.deleted', sub('sub_1', 'canceled')), 200);
  const r = rows().find(x => x.id === 902);
  assert.equal(r.subscription_status, 'canceled');
  assert.ok(r.expires_at != null && Number(r.expires_at) <= Date.now(), 'the canceled subscription kept lifetime access');
});
test('M2: first deliveries with no row yet — an older "active" read never creates access after a newer read saw the end', async () => {
  for (const firstWins of [false, true]) {
    reset();
    st.subs.set('sub_1', sub('sub_1', 'active'));
    const slow = await startHeld(() => send('checkout.session.completed', checkout('sub_1')));            // ticket 1 reads ACTIVE
    st.subs.set('sub_1', sub('sub_1', 'canceled'));                                                       // canceled at once
    if (firstWins) { slow.release(); assert.equal(await slow.done, 200); }
    assert.equal(await send('customer.subscription.deleted', sub('sub_1', 'canceled')), 200);            // ticket 2 reads CANCELED
    if (!firstWins) { slow.release(); assert.equal(await slow.done, 200); }
    const mine = rows().filter(r => r.stripe_subscription_id === 'sub_1');
    assert.equal(mine.length, 1, `firstWins=${firstWins}: ${mine.length} rows for one subscription`);
    assert.equal(hasAccess(mine[0]), false, `firstWins=${firstWins}: access after the cancellation`);
  }
});
test('M2: two concurrent first deliveries of a live subscription create ONE row', async () => {
  reset();
  st.subs.set('sub_1', sub('sub_1', 'active'));
  const slow = await startHeld(() => send('customer.subscription.created', sub('sub_1', 'active')));
  assert.equal(await send('checkout.session.completed', checkout('sub_1')), 200);
  slow.release(); assert.equal(await slow.done, 200);
  assert.equal(rows().filter(r => r.stripe_subscription_id === 'sub_1').length, 1);
  assert.equal(hasAccess(row()), true);
});
test('M2: a newer read whose insert loses the race to an older "active" insert reconciles and wins', async () => {
  reset();
  st.subs.set('sub_1', sub('sub_1', 'unpaid'));
  db.onceBeforeInsert(rows => rows.push({ id: 950, email: 'buyer@example.com', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1',
    subscription_status: 'active', expires_at: Date.now() + 30 * DAY * 1000, stripe_sync_seq: 0 }));   // the older delivery's insert
  assert.equal(await send('customer.subscription.updated', sub('sub_1', 'unpaid')), 200);
  const mine = rows().filter(r => r.stripe_subscription_id === 'sub_1');
  assert.equal(mine.length, 1);
  assert.equal(hasAccess(mine[0]), false, 'the older "active" insert won the race');
  assert.equal(mine[0].subscription_status, 'unpaid');
});
test('N-M1: a returning customer with SEVERAL ended rows (and an incomplete first event) gets access — one row per subscription', async () => {
  reset();
  for (const [id, old] of [[960, 'sub_a'], [961, 'sub_b']]) {
    db.tables.tokens.push({ id, email: 'buyer@example.com', stripe_customer_id: 'cus_1', stripe_subscription_id: old, subscription_status: 'canceled', expires_at: Date.now() - 9 * DAY * 1000, stripe_sync_seq: 0 });
  }
  st.subs.set('sub_n', sub('sub_n', 'incomplete'));
  assert.equal(await send('customer.subscription.created', sub('sub_n', 'incomplete')), 200);   // 3DS pending
  st.subs.set('sub_n', sub('sub_n', 'active'));
  assert.equal(await send('customer.subscription.updated', sub('sub_n', 'active')), 200);
  const mine = rows().filter(r => r.stripe_subscription_id === 'sub_n');
  assert.equal(mine.length, 1, 'one row per (customer, subscription)');
  assert.equal(hasAccess(mine[0]), true, 'the returning customer paid but got no access');
  reset();
  for (const [id, old] of [[962, 'sub_a'], [963, 'sub_b']]) {
    db.tables.tokens.push({ id, email: 'buyer@example.com', stripe_customer_id: 'cus_1', stripe_subscription_id: old, subscription_status: 'canceled', expires_at: Date.now() - 9 * DAY * 1000, stripe_sync_seq: 0 });
  }
  st.subs.set('sub_n', sub('sub_n', 'active'));
  assert.equal(await send('customer.subscription.created', sub('sub_n', 'active')), 200);           // two released rows, one taken
  assert.equal(rows().filter(r => r.stripe_subscription_id === 'sub_n').length, 1);
  assert.equal(hasAccess(rows().find(r => r.stripe_subscription_id === 'sub_n')), true);
});
test('N-M1: two subscriptions racing for ONE released row — the loser never overwrites the winner (with and without the migration)', async () => {
 for (const seq of [true, false]) {
  reset({ seq, ledger: seq });
  db.tables.tokens.push({ id: 970, email: 'buyer@example.com', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_old', subscription_status: 'canceled', expires_at: Date.now() - 9 * DAY * 1000, stripe_sync_seq: 0 });
  st.subs.set('sub_b', sub('sub_b', 'active'));
  st.subs.set('sub_c', sub('sub_c', 'active', { end: P1 + 30 * DAY }));
  const slow = await startHeld(() => send('customer.subscription.created', sub('sub_b', 'active')));   // B read, then waits
  assert.equal(await send('customer.subscription.created', sub('sub_c', 'active')), 200);            // C takes the released row
  slow.release(); assert.equal(await slow.done, 200);
  const r = rows().find(x => x.id === 970);
  assert.equal(r.stripe_subscription_id, 'sub_c', 'the later takeover overwrote the winner');
  assert.equal(Number(r.expires_at), (P1 + 30 * DAY) * 1000);
  const b = rows().filter(x => x.stripe_subscription_id === 'sub_b');
  assert.equal(b.length, 1, `seq=${seq}`); assert.equal(hasAccess(b[0]), true);
 }
});
test('N-M1: a released row taken by another subscription between the lookup and the update is not overwritten (with and without the migration)', async () => {
  for (const seq of [true, false]) {
    reset({ seq, ledger: seq });
    db.tables.tokens.push({ id: 971, email: 'buyer@example.com', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_old', subscription_status: 'canceled', expires_at: Date.now() - 9 * DAY * 1000, stripe_sync_seq: 0 });
    st.subs.set('sub_b', sub('sub_b', 'active'));
    const cEnd = (P1 + 30 * DAY) * 1000;
    db.onceBeforeTakeover(rs => Object.assign(rs.find(r => r.id === 971), { stripe_subscription_id: 'sub_c', subscription_status: 'active', expires_at: cEnd }));
    assert.equal(await send('customer.subscription.created', sub('sub_b', 'active')), 200);
    const r = rows().find(x => x.id === 971);
    assert.deepEqual([r.stripe_subscription_id, Number(r.expires_at)], ['sub_c', cEnd], `seq=${seq}: the winner was overwritten`);
    const b = rows().filter(x => x.stripe_subscription_id === 'sub_b');
    assert.equal(b.length, 1, `seq=${seq}`); assert.equal(hasAccess(b[0]), true);
  }
});
test('N-M2: a Pro subscription that never paid (incomplete, then expired / canceled) never gets an owner row (no D-PRO-9 restart)', async () => {
  for (const end of ['incomplete_expired', 'canceled']) {
    reset({ pro: true });
    st.subs.set('sub_np', sub('sub_np', 'incomplete', { price: PRO_PRICE, metadata: { user_id: PRO_A } }));
    assert.equal(await send('customer.subscription.created', sub('sub_np', 'incomplete')), 200);
    st.subs.set('sub_np', sub('sub_np', end, { price: PRO_PRICE, metadata: { user_id: PRO_A } }));
    assert.equal(await send('customer.subscription.updated', sub('sub_np', end)), 200);
    const mine = rows().filter(r => r.stripe_subscription_id === 'sub_np');
    assert.ok(mine.every(r => r.user_id == null), `${end}: an unpaid Pro row got an owner`);
    assert.ok(mine.every(r => !hasAccess(r)));
  }
});
test('S1: a $0 invoice (trial, 100% coupon) is not proof of a paid period', async () => {
  reset({ pro: true });
  await buy('sub_pro', { price: PRO_PRICE, meta: PRO_A });
  st.invoices.length = 0;
  st.invoices.push(paidInvoice('sub_pro', P1, now, 0));                       // the trial invoice: "paid", 0
  st.subs.set('sub_pro', sub('sub_pro', 'past_due', { price: PRO_PRICE, start: P1, end: P1 + 30 * DAY }));
  assert.equal(await send('customer.subscription.updated', sub('sub_pro', 'past_due')), 200);
  assert.equal(Number(row().paid_until), (now - 90 * DAY) * 1000, 'a $0 invoice counted as a paid period');
});
test('S2: a live subscription never takes over a one-time lifetime purchase, nor a Pro one a Premium row', async () => {
  reset();
  db.tables.tokens.push({ id: 903, email: 'buyer@example.com', stripe_customer_id: 'cus_1', stripe_subscription_id: null, subscription_status: 'active', expires_at: null, stripe_sync_seq: 0 });
  await buy();
  const life = rows().find(r => r.id === 903);
  assert.deepEqual([life.expires_at, life.stripe_subscription_id], [null, null], 'the lifetime purchase was turned into a subscription row');
  reset({ pro: true });
  const until = Date.now() + 40 * DAY * 1000;
  db.tables.tokens.push({ id: 904, email: 'buyer@example.com', stripe_customer_id: 'cus_1', stripe_subscription_id: null, subscription_status: 'active', expires_at: until, tier: 'premium', stripe_sync_seq: 0 });
  await buy('sub_pro', { price: PRO_PRICE, meta: PRO_A });
  const prem = rows().find(r => r.id === 904);
  assert.deepEqual([prem.tier, prem.stripe_subscription_id], ['premium', null], 'a Pro purchase took the Premium row');
});
test('S3: a plan switch whose new period ends EARLIER (Pro yearly → Premium monthly) still rewrites the tier', async () => {
  reset({ pro: true });
  await buy('sub_x', { price: PRO_PRICE, meta: PRO_A, end: now + 365 * DAY });
  st.subs.set('sub_x', sub('sub_x', 'active', { price: 'price_1', end: P1 }));
  assert.equal(await send('customer.subscription.updated', sub('sub_x', 'active')), 200);
  const r = rows().find(x => x.stripe_subscription_id === 'sub_x');
  assert.deepEqual([r.tier, Number(r.expires_at)], ['premium', P1 * 1000], 'a Premium plan kept the Pro row alive');
});
test('S4: a database ticket failure is not taken for a Stripe outage (no provisional access is written)', async () => {
  reset();
  st.subs.set('sub_1', sub('sub_1', 'active'));
  db.setTicketDown(true);
  assert.equal(await send('checkout.session.completed', checkout('sub_1')), 500);
  db.setTicketDown(false);
  assert.equal(rows().length, 0, 'a provisional row was written although Stripe was never asked');
  assert.equal(await send('checkout.session.completed', checkout('sub_1')), 200);
  assert.equal(hasAccess(row()), true);
});

// ── paid_until needs proof of a PAID period ──────────────────────────────────
test('paid_until = the end of the latest PAID invoice (proof from Stripe), never the start of an unpaid period', async () => {
  reset({ pro: true });
  await buy('sub_pro', { price: PRO_PRICE, meta: PRO_A });
  const paidEnd = P1;
  // the first failure was missed (webhook down); Stripe is now two periods on, still unpaid
  st.subs.set('sub_pro', sub('sub_pro', 'past_due', { price: PRO_PRICE, start: P1 + 30 * DAY, end: P1 + 60 * DAY }));
  assert.equal(await send('invoice.payment_failed', invoice('sub_pro')), 200);
  assert.equal(Number(row().paid_until), paidEnd * 1000, 'paid_until advanced onto a period nobody paid');
});
test('paid_until never goes past the start of the unpaid period, and with no paid invoice at all it is the subscription start', async () => {
  reset({ pro: true });
  await buy('sub_pro', { price: PRO_PRICE, meta: PRO_A });
  st.invoices.length = 0;
  st.invoices.push(paidInvoice('sub_pro', P1 + 10 * DAY, now));   // a paid invoice reaching past the unpaid period's start
  st.subs.set('sub_pro', sub('sub_pro', 'past_due', { price: PRO_PRICE, start: P1, end: P1 + 30 * DAY }));
  assert.equal(await send('customer.subscription.updated', sub('sub_pro', 'past_due')), 200);
  assert.equal(Number(row().paid_until), P1 * 1000);
  reset({ pro: true });
  await buy('sub_pro', { price: PRO_PRICE, meta: PRO_A });
  st.invoices.length = 0;
  st.subs.set('sub_pro', sub('sub_pro', 'past_due', { price: PRO_PRICE, start: P1, end: P1 + 30 * DAY }));
  assert.equal(await send('customer.subscription.updated', sub('sub_pro', 'past_due')), 200);
  assert.equal(Number(row().paid_until), (now - 90 * DAY) * 1000);
});
test('paid_until: if Stripe cannot list the paid invoices nothing is written and Stripe retries (500)', async () => {
  reset({ pro: true });
  await buy('sub_pro', { price: PRO_PRICE, meta: PRO_A });
  const before = { ...row() };
  st.subs.set('sub_pro', sub('sub_pro', 'past_due', { price: PRO_PRICE, start: P1, end: P1 + 30 * DAY }));
  const realReq = (await import('node:https')).default.request;
  const https = (await import('node:https')).default;
  https.request = (opts, cb) => { const p = typeof opts === 'string' ? opts : opts.path; if (/\/v1\/invoices/.test(p)) st.setFail(true); const r = realReq(opts, cb); return r; };
  try { assert.equal(await send('customer.subscription.updated', sub('sub_pro', 'past_due')), 500); }
  finally { https.request = realReq; st.setFail(false); }
  assert.equal(row().subscription_status, before.subscription_status);
  assert.equal(row().paid_until ?? null, before.paid_until ?? null);
});

// ── Retries and any delivery order converge ──────────────────────────────────
const permutations = a => a.length <= 1 ? [a] : a.flatMap((x, i) => permutations([...a.slice(0, i), ...a.slice(i + 1)]).map(p => [x, ...p]));
test('every delivery order of a subscription\'s events, with duplicates, ends in the same row; replaying them all changes nothing', async () => {
  const restore = frozenClock();
  try {
    const events = [
      ['customer.subscription.created', () => sub('sub_1', 'active'), 'evt_p1'],
      ['invoice.payment_succeeded', () => invoice('sub_1'), 'evt_p2'],
      ['customer.subscription.updated', () => sub('sub_1', 'past_due'), 'evt_p3'],
      ['invoice.payment_failed', () => invoice('sub_1'), 'evt_p4'],
      ['customer.subscription.deleted', () => sub('sub_1', 'canceled'), 'evt_p5'],
    ];
    const finals = new Set();
    for (const order of permutations(events)) {
      reset();
      await buy();
      st.subs.set('sub_1', sub('sub_1', 'canceled'));            // Stripe's CURRENT state when the events arrive
      for (const [type, obj, id] of [...order, order[0], order[2]]) assert.equal(await send(type, obj(), { id }), 200);
      const pick = r => JSON.stringify([r.subscription_status, Number(r.expires_at), r.stripe_subscription_id, rows().length]);
      const before = pick(row()), from = db.log.length;
      for (const [type, obj, id] of order) assert.equal(await send(type, obj(), { id }), 200);   // Sandbox-style resend of the same ids
      assert.equal(pick(row()), before, 'replaying the same events changed the row');
      assert.deepEqual(tokenWrites(from), []);
      finals.add(before);
    }
    assert.equal(finals.size, 1, `different final rows: ${[...finals].join(' | ')}`);
  } finally { restore(); }
});
test('concurrent deliveries of different events for one subscription converge on Stripe\'s current state', async () => {
  for (let round = 0; round < 20; round++) {
    reset();
    await buy();
    const states = ['active', 'past_due', 'active', 'unpaid', 'active'];
    const inflight = [];
    for (const s of states) {
      st.subs.set('sub_1', sub('sub_1', s, { end: P1 + (round % 3) * DAY }));
      inflight.push(send('customer.subscription.updated', sub('sub_1', s)));
      if ((round + inflight.length) % 2) await new Promise(r => setImmediate(r));
    }
    for (const code of await Promise.all(inflight)) assert.equal(code, 200);
    assert.equal(row().subscription_status, 'active', `round ${round}`);
    assert.equal(hasAccess(row()), true);
  }
});
