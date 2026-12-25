// /api/stripe-webhook.js
import Stripe from 'stripe';
import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import { featureOn } from './_lib/features.js';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

// V3 Pro price (env STRIPE_PRICE_PRO, set by the owner; unset = no Pro sales).
// When that price changes, the OLD id must go into STRIPE_PRICE_PRO_PREVIOUS
// (comma-separated): Stripe keeps existing subscribers on the old price, and
// without it their next event would turn a Pro row into Premium.
export function isProPrice(priceId, env = process.env) {
  if (!priceId || !String(env.STRIPE_PRICE_PRO || '').trim()) return false;
  return [env.STRIPE_PRICE_PRO, ...String(env.STRIPE_PRICE_PRO_PREVIOUS || '').split(',')]
    .some(p => String(p).trim() === priceId);
}

// Funnel analytics: pseudonymous, deterministic email id so subscription_active
// rows can join the anonymous client funnel without ever storing the raw email.
function hashEmail(email) {
  if (!email) return null;
  const salt = process.env.ANALYTICS_HASH_SALT || '';
  return crypto.createHmac('sha256', salt).update(String(email).trim().toLowerCase()).digest('hex');
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// Converts a Unix timestamp (seconds) to milliseconds for expires_at column
function toMs(unixSeconds) {
  if (!unixSeconds) return null;
  return unixSeconds * 1000;
}

// SEC-001: Stripe API >= 2025-03-31 ("basil"; stripe-node 18 pins
// 2025-06-30.basil) moved current_period_start/end from the subscription to its
// items, and invoice.subscription to invoice.parent.subscription_details.
// Read both shapes; never write a null expiry for a subscription (null = LIFETIME
// in check-access / requirePremium).
function periodEndSec(sub) {
  if (!sub) return null;
  const ends = (sub.items?.data || []).map(i => i?.current_period_end).filter(Number.isFinite);
  if (ends.length) return Math.max(...ends);
  return Number.isFinite(sub.current_period_end) ? sub.current_period_end : null;
}
function periodStartSec(sub) {
  if (!sub) return null;
  const starts = (sub.items?.data || []).map(i => i?.current_period_start).filter(Number.isFinite);
  if (starts.length) return Math.min(...starts);
  return Number.isFinite(sub.current_period_start) ? sub.current_period_start : null;
}
const isoOrNull = sec => (Number.isFinite(sec) ? new Date(sec * 1000).toISOString() : null);
const invoiceSubId = inv => inv?.subscription || inv?.parent?.subscription_details?.subscription || null;

// ─────────────────────────────────────────────────────────────────────────────
// SEC-002: event ORDER is not trusted.
// Stripe does not guarantee delivery order and re-delivers events (retries,
// duplicates). A payload is a snapshot from when the event was created, so a
// late customer.subscription.updated(active) or a duplicate
// checkout.session.completed could restore access after a cancellation.
// Rule: every event is only a trigger. The access we write is derived from the
// subscription's CURRENT state, fetched from Stripe (strongly consistent).
// Applying the current state is idempotent, so duplicates and any arrival order
// converge on the same row. If Stripe cannot be reached, a grant is not written
// and the handler answers 500 so Stripe retries later; a revocation from a
// .deleted payload is still applied (revoking is always safe).
// ─────────────────────────────────────────────────────────────────────────────
// No premium access in these states (Stripe subscription lifecycle):
//   canceled / incomplete_expired: terminal, a subscription never comes back;
//   unpaid: dunning exhausted; incomplete: first payment not made;
//   paused: trial ended without a payment method.
const NO_ACCESS = new Set(['canceled', 'unpaid', 'incomplete_expired', 'incomplete', 'paused']);
// States from which another (new) subscription of the same customer may take
// over the customer's row. A row tied to a LIVE subscription is never taken
// over by events of another subscription.
const RELEASED = [...NO_ACCESS];
// Terminal for a given subscription id: Stripe never reactivates it. A row in
// one of these states is never written back to "live" by events of the SAME
// subscription — this also closes the race where a slow delivery read
// "active" before a concurrent .deleted wrote "canceled".
const TERMINAL = ['canceled', 'incomplete_expired'];

// ─────────────────────────────────────────────────────────────────────────────
// SEC-005: read-time ordering (closes SEC-002's residual race R1 both ways).
// Two deliveries can read the subscription at different moments and write in
// the opposite order (a slow one that read "active" before the subscription
// went unpaid, or one that read "unpaid" before the payment recovered). Every
// subscription write therefore records WHEN its Stripe read started
// (`tokens.stripe_synced_at`, ms, server clock, taken immediately before
// stripe.subscriptions.retrieve) and is accepted only if that read is not older
// than the stored one — the latest read always wins.
// Ordering is by the moment WE read Stripe's current state. It never uses the
// webhook receipt time nor the event's `created` time: a late or replayed old
// event re-reads the subscription now, so it carries the current state and the
// newest read time.
// Before the owner's migration adds the column, PostgREST rejects it; the write
// is then retried without the guard (SEC-002 behaviour, unchanged).
// The SEC-002 guards (terminal states, never shorter, re-read on every event)
// stay as a second line of defence.
// ─────────────────────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────────────────────
// SEC-006 (owner brief 24.12.2026): ordering by a DATABASE TICKET, not a clock.
// Two reads in the same millisecond, or on two instances whose clocks differ,
// are not ordered by a time, and event.created (1 s, the time of the EVENT) is
// not the time of the state we write. Before each Stripe read the webhook takes
// a ticket from a database sequence (rpc stripe_sync_ticket): unique, strictly
// increasing for the whole project. The read that started later always has the
// higher ticket. A row keeps the ticket of its last write (stripe_sync_seq); a
// write with an older ticket is refused by the UPDATE's own filter (atomic in
// PostgreSQL) and, as a second line, by the tokens_0_stripe_guard trigger.
// A refused delivery may have read a NEWER state than the winner (it took its
// ticket first but read later), so it re-reads Stripe once with a fresh ticket
// (reconcile). Without the SEC-006 migration: SEC-005 read time (ms), as before.
// `order` = { seq } | { ms } | null (no fresh read: no guard).
// ─────────────────────────────────────────────────────────────────────────────
const errText = err => `${err?.message || ''} ${err?.details || ''} ${err?.hint || ''}`;
const missingFn = (err, name) => !!err && (err.code === 'PGRST202' || err.code === '42883') && errText(err).includes(name);
async function orderTicket() {
  const { data, error } = await supabase.rpc('stripe_sync_ticket');
  if (!error && Number.isSafeInteger(Number(data)) && Number(data) > 0) return { seq: Number(data) };
  if (error && !missingFn(error, 'stripe_sync_ticket')) {
    // a DATABASE failure, never to be taken for a Stripe outage (no provisional access)
    throw Object.assign(new Error('ordering ticket failed: ' + error.message), { ticket: true });
  }
  return { ms: Date.now() };                     // BEFORE the read: a later read sees a newer state
}
async function currentSubscription(subId) {
  const order = await orderTicket();             // BEFORE the read
  const sub = await stripe.subscriptions.retrieve(subId);
  return { sub, order };
}
const isMissing = e => e?.code === 'resource_missing' || e?.statusCode === 404;

// PostgREST answers for a column that does not exist yet (before the migration):
// PGRST204 (unknown column in the payload) or 42703 (unknown column in a filter).
const missingSyncedColumn = err => !!err && (err.code === 'PGRST204' || err.code === '42703')
  && /stripe_synced_at/.test(errText(err));

// Run an UPDATE built by `build(row)` with the read-time guard; without it if
// the column is not there yet. readAt null (no fresh read, e.g. a .deleted
// snapshot applied while Stripe is unreachable — revoking is always safe) means
// no guard and no stripe_synced_at written.
// V3-P3C: tokens.paid_until exists only once the owner's V3-P3C migration
// ran. Until then (or on a project without it) the write is retried without
// the field: Premium and Pro sync never fail because of it.
const missingPaidColumn = err => !!err && (err.code === 'PGRST204' || err.code === '42703')
  && /paid_until/.test(errText(err));
const withoutPaid = ({ paid_until, ...rest }) => rest;   // eslint-disable-line no-unused-vars
// `build(row, tree)` must apply `tree` (or null) as the query's ONLY .or():
// every condition of a write is one PostgREST logic tree, and(or(..),or(..)).
const tree = alts => (alts.length ? `and(${alts.map(a => `or(${a})`).join(',')})` : null);
async function guardedUpdate(build, row, order, alts = []) {
  const res = await guardedUpdate0(build, row, order, alts);
  if ('paid_until' in row && missingPaidColumn(res.error)) {
    console.warn('[webhook] tokens.paid_until missing (V3-P3C migration not run) — written without it');
    return guardedUpdate0(build, withoutPaid(row), order, alts);
  }
  return res;
}
async function guardedUpdate0(build, row, order, alts) {
  if (order?.seq != null) return build({ ...row, stripe_sync_seq: order.seq }, tree([...alts, `stripe_sync_seq.lte.${order.seq}`]));
  if (order?.ms == null) return build(row, tree(alts));
  const res = await build({ ...row, stripe_synced_at: order.ms }, tree([...alts, `stripe_synced_at.is.null,stripe_synced_at.lte.${order.ms}`]));
  if (!missingSyncedColumn(res.error)) return res;
  return build(row, tree(alts));
}
// Same for an INSERT of a new row.
async function guardedInsert(row, order) {
  try {
    return await guardedInsert0(row, order);
  } catch (e) {
    if (!('paid_until' in row) || !missingPaidColumn(e.cause)) throw e;
    console.warn('[webhook] tokens.paid_until missing (V3-P3C migration not run) — inserted without it');
    return guardedInsert0(withoutPaid(row), order);
  }
}
async function guardedInsert0(row, order) {
  if (order?.seq != null) return insertRow({ ...row, stripe_sync_seq: order.seq });
  if (order?.ms == null) return insertRow(row);
  try {
    return await insertRow({ ...row, stripe_synced_at: order.ms });
  } catch (e) {
    if (!missingSyncedColumn(e.cause)) throw e;
    return insertRow(row);
  }
}
const withOr = (q, t) => (t ? q.or(t) : q);
// A refused write (0 rows) is STALE when a row of this subscription already
// carries a newer ticket: a later read wrote first. The caller reconciles.
async function staleFor(customerId, subId, order) {
  if (order?.seq == null) return false;
  const { data, error } = await supabase.from('tokens').select('stripe_sync_seq')
    .eq('stripe_customer_id', customerId).eq('stripe_subscription_id', subId);
  if (error) throw new Error('tokens lookup failed: ' + error.message);
  return (data || []).some(r => Number(r.stripe_sync_seq) > order.seq);
}
// SEC-006: a write that ends access never moves expires_at LATER. Rows that
// still grant access get expires_at = now; rows whose access already ended keep
// their end (a duplicate / late cancellation used to move it forward). Values
// below 1e12 are seconds (legacy rows), as everywhere else.
function endAlts(nowMs = Date.now()) {
  const nowSec = Math.floor(nowMs / 1000);
  return {
    // a row tied to a subscription is never lifetime: no end = still open (review M1)
    stillOpen: `expires_at.is.null,expires_at.gt.${nowMs},and(expires_at.lt.1000000000000,expires_at.gt.${nowSec})`,
    ended: `expires_at.lte.${nowSec},and(expires_at.gte.1000000000000,expires_at.lte.${nowMs})`,
  };
}
const withoutExpiry = ({ expires_at, ...rest }) => rest;   // eslint-disable-line no-unused-vars

// Access implied by a subscription's current state.
//   expiresAt: ms to write; undefined = leave the stored value (active
//   subscription without a readable period end: never guess, never null).
//   paidUntil (V3-P3C, owner 24.12.2026: the 60 days count from the end of
//   the last PAID period): while a payment is outstanding (past_due, unpaid)
//   the start of the unpaid period = the end of the last paid one; null once
//   paid (active, trialing); undefined = leave the stored value (an ended
//   subscription keeps what was last known about its payments). While the
//   payment stays outstanding across several periods the database keeps the
//   EARLIEST value (pc_tokens_settle), so it never moves onto an unpaid period.
//   SEC-006: the value needs PROOF of a paid period: the end of the latest
//   PAID invoice of the subscription, read from Stripe (never later than the
//   start of the current, unpaid period; the subscription start if nothing was
//   ever paid). A trial is not a paid period. Only for Pro rows (Premium has no
//   collaborations): Premium writes are unchanged and cost no extra Stripe read.
const OUTSTANDING = new Set(['past_due', 'unpaid']);
async function lastPaidEndSec(sub) {
  // a $0 "paid" invoice (trial, 100% coupon) is not a paid period (review S1)
  const list = await stripe.invoices.list({ subscription: sub.id, status: 'paid', limit: 10 });
  const inv = (list?.data || []).find(i => Number(i?.amount_paid) > 0);
  const ends = (inv?.lines?.data || []).map(l => l?.period?.end).filter(Number.isFinite);
  const paidEnd = ends.length ? Math.max(...ends) : (Number.isFinite(sub.start_date) ? sub.start_date : null);
  const start = periodStartSec(sub);
  if (paidEnd == null) return Number.isFinite(start) ? start : null;
  return Number.isFinite(start) ? Math.min(paidEnd, start) : paidEnd;
}
async function paidUntilFor(sub) {
  if (!featureOn('pro')) return undefined;          // a V3 column: with Pro off, written exactly as before
  if (!isProPrice(sub.items?.data?.[0]?.price?.id)) return undefined;
  if (sub.status === 'active') return null;          // Stripe: the latest invoice is paid
  if (!OUTSTANDING.has(sub.status) && sub.status !== 'trialing') return undefined;
  const sec = await lastPaidEndSec(sub);             // throws → 500, Stripe retries; nothing written
  return Number.isFinite(sec) ? sec * 1000 : undefined;
}
async function accessFor(sub) {
  const paidUntil = await paidUntilFor(sub);
  if (NO_ACCESS.has(sub.status)) return { live: false, expiresAt: Date.now(), paidUntil };
  const endSec = periodEndSec(sub);
  // active, trialing, past_due (Stripe is retrying the payment; the dunning
  // setting "cancel / mark unpaid" ends it, see the SEC-002 checklist).
  return { live: true, expiresAt: endSec ? endSec * 1000 : undefined, paidUntil };
}

function rowFor(sub, access) {
  const item = sub.items?.data?.[0] || null;
  const row = {
    stripe_subscription_id: sub.id,
    subscription_status:    sub.status,
    current_period_start:   isoOrNull(periodStartSec(sub)),
    current_period_end:     isoOrNull(periodEndSec(sub)),
    cancel_at_period_end:   !!sub.cancel_at_period_end,
    canceled_at:            sub.canceled_at ? new Date(sub.canceled_at * 1000).toISOString() : null,
    price_id:               item?.price?.id   || null,
    product_id:             item?.price?.product || null,
  };
  // V3 Pro (owner, 12.12.2026): a subscription on the Pro price is a Pro
  // purchase. Only then is `tier` written (needs the V3-C1 column); every
  // other row is written exactly as before and keeps the column default
  // 'premium'. Decided from the price Stripe reports, never from the client.
  // With the Pro switch on (the V3-C1 column exists) the tier is written on
  // EVERY row, so a row that changes price (portal plan switch, or a takeover
  // of a released row) never keeps the tier of its old price: a Premium
  // payment must never renew Pro access, nor Pro unlock Premium.
  if (isProPrice(row.price_id)) row.tier = 'pro';
  else if (featureOn('pro')) row.tier = 'premium';
  if (access.expiresAt !== undefined) row.expires_at = access.expiresAt;
  else console.error('[webhook] subscription without a period end — expires_at left unchanged', sub.id);
  if (access.paidUntil !== undefined) row.paid_until = access.paidUntil;
  return row;
}

// Which rows of this customer an event about `subId` may write:
//   always the row already tied to this subscription (or an unlinked row);
//   a LIVE subscription may also take over a row whose subscription ended
//   (re-subscribe). An ended subscription never touches another one's row.
//   A live write never resurrects a row of the same subscription that is
//   already terminal (canceled / incomplete_expired).
//   A live write of the same subscription never shortens a later expiry
//   (a slow delivery that read the old period around a renewal).
// owner: undefined = not a Pro write with the Pro feature on (no user_id column
// involved); null = a Pro write without an owner; a uuid = that account.
// [linked-unlinked row, own row, released row] — the alternatives a live write
// may target (or the single own-row one when the subscription has ended).
function targetFilter(subId, live, expiresAt, tier, owner, priceId) {
  // SEC-006: an ENDED subscription writes only its own rows (it used to write
  // the customer's unlinked rows too, and revoked a one-time lifetime purchase)
  if (!live) return [`stripe_subscription_id.eq.${subId}`];
  // (a provisional row, written while Stripe was unreachable, may be corrected down)
  // A plan switch (another price) is applied even when its period ends earlier
  // (Pro yearly → Premium monthly): the tier must follow the price (review S3).
  const switched = priceId ? `,price_id.is.null,price_id.neq.${priceId}` : '';
  const notShorter = Number.isFinite(expiresAt) ? `,or(expires_at.is.null,expires_at.lte.${expiresAt},subscription_status.eq.provisional${switched})` : '';
  // V3-P3B: a Pro purchase never extends or takes over a row of ANOTHER account;
  // one without an owner touches only rows without an owner (review 22.12.2026)
  const mine = owner ? `,or(user_id.is.null,user_id.eq.${owner})` : owner === null ? ',user_id.is.null' : '';
  return [
    // an unlinked row is linked only if it is not a one-time LIFETIME purchase and
    // is of the same tier (review S2: a subscription never takes over either)
    `and(stripe_subscription_id.is.null${mine},expires_at.not.is.null${tier ? `,tier.eq.${tier}` : ''})`,
    `and(stripe_subscription_id.eq.${subId},or(subscription_status.is.null,subscription_status.not.in.(${TERMINAL.join(',')}))${notShorter})`,
    // a released row is taken over only by a subscription of the same tier (and owner)
    `and(stripe_subscription_id.neq.${subId},subscription_status.in.(${RELEASED.join(',')})${tier ? `,tier.eq.${tier}` : ''}${mine})`,
  ];
}

// V3-P3B (owner, 22.12.2026, D-PRO-9 point 6A): a Pro row belongs to an
// ACCOUNT (tokens.user_id), never to an email address. The owner comes from
// the Pro checkout's server-set metadata (api/pro-checkout.js: the signed-in,
// verified professional who started it), checked against a Pro profile; a
// subscription without it (made in the Stripe dashboard) gets the owner the
// same Stripe customer's Pro rows already have, if exactly one. Otherwise
// none: the row grants no Pro until it is linked. The database refuses to
// move an owner to another account (pc:pro_owner_fixed), so the owner is never
// part of an UPDATE body: claimOwner only fills it where it is still empty.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function proOwner(customerId, ...metaIds) {
  for (const id of metaIds) {
    if (typeof id !== 'string' || !UUID_RE.test(id)) continue;
    const { data, error } = await supabase.from('profiles').select('user_id').eq('user_id', id.toLowerCase()).eq('kind', 'pro').limit(1);
    if (error) throw new Error('profiles lookup failed: ' + error.message);   // 500 → Stripe retries
    if (data?.length) return id.toLowerCase();
  }
  if (!customerId) return null;
  const { data, error } = await supabase.from('tokens').select('user_id')
    .eq('stripe_customer_id', customerId).eq('tier', 'pro').not('user_id', 'is', null);
  if (error) throw new Error('tokens owner lookup failed: ' + error.message);
  const owners = [...new Set((data || []).map(r => r.user_id).filter(Boolean))];
  return owners.length === 1 ? owners[0] : null;
}
async function claimOwner(customerId, subId, owner) {
  if (!owner || !customerId || !subId) return;
  const { error } = await supabase.from('tokens').update({ user_id: owner })
    .eq('stripe_customer_id', customerId).eq('stripe_subscription_id', subId).eq('tier', 'pro').is('user_id', null);
  if (error) throw new Error('tokens owner update failed: ' + error.message);
}
const ownerFor = (row, customerId, ...metaIds) =>
  row.tier === 'pro' && featureOn('pro') ? proOwner(customerId, ...metaIds) : Promise.resolve(undefined);
// A row merged BY EMAIL (hand-made, not linked to Stripe yet) is never one an
// account owns, nor a Pro row (e.g. the ended Pro row a Pro -> Premium switch
// leaves behind): a payment under that address must not inherit either.
const unownedNonPro = q => featureOn('pro') ? q.is('user_id', null).or('tier.is.null,tier.neq.pro') : q;
// The same as conditions of a guarded write (which owns the query's only .or()).
const unownedNonProQ = q => featureOn('pro') ? q.is('user_id', null) : q;
const nonProAlts = () => (featureOn('pro') ? ['tier.is.null,tier.neq.pro'] : []);

// Insert a new row for this customer/subscription. Plain insert (no reliance on
// a UNIQUE constraint on stripe_customer_id, which the repo cannot prove); if
// such a constraint exists and a row is already there, 23505 = nothing to do.
// SEC-006: with the migration (customer, subscription) is UNIQUE, so 23505 means
// a concurrent delivery inserted it first: returns 'conflict' and the caller
// writes through the ordered UPDATE instead (reconcile).
async function insertRow(row) {
  const { error } = await supabase.from('tokens').insert(row);
  if (error && error.code === '23505') return 'conflict';
  if (error) throw new Error('tokens insert failed: ' + error.message, { cause: error });
  return 'inserted';
}

// Write `row` (the access `access` implies) to the rows of `customerId` that an
// event about `sub` may write. Returns how many rows were written.
// A live write: the targeted rows (targetFilter). An ending write (SEC-006):
// only this subscription's own rows; those that still grant access end now,
// those whose access already ended keep their end (never moved later).
// Returns the rows written, or CONFLICT when a concurrent delivery created this
// subscription's row first (the caller reconciles).
const CONFLICT = -1;
async function writeAccess(customerId, sub, access, row, owner, order) {
  const alts = targetFilter(sub.id, access.live, access.expiresAt, row.tier, owner, row.price_id);
  const upd = (r, t) => withOr(supabase.from('tokens').update(r).eq('stripe_customer_id', customerId), t).select('id');
  if (access.live) {
    // (review 24.12.2026, N-M1) One row per (customer, subscription): first the
    // subscription's own row; only when it has none, take over exactly ONE
    // unlinked / released row (taking several would collide on the unique key).
    const own = await guardedUpdate(upd, row, order, [alts[1]]);
    if (own.error) throw new Error('tokens update failed: ' + own.error.message);
    if (own.data?.length) return own.data.length;
    const { data: mine, error: mineErr } = await supabase.from('tokens').select('id')
      .eq('stripe_customer_id', customerId).eq('stripe_subscription_id', sub.id).limit(1);
    if (mineErr) throw new Error('tokens lookup failed: ' + mineErr.message);
    if (mine?.length) return 0;   // its own row exists but refused the write (stale / ended)
    const others = [alts[0], alts[2]].join(',');
    const { data: cand, error: candErr } = await supabase.from('tokens').select('id')
      .eq('stripe_customer_id', customerId).or(others).order('id', { ascending: true }).limit(1);
    if (candErr) throw new Error('tokens lookup failed: ' + candErr.message);
    if (!cand?.length) return 0;
    const one = (r, t) => withOr(supabase.from('tokens').update(r).eq('stripe_customer_id', customerId).eq('id', cand[0].id), t).select('id');
    const took = await guardedUpdate(one, row, order, [others]);
    if (took.error?.code === '23505') return CONFLICT;
    if (took.error) throw new Error('tokens update failed: ' + took.error.message);
    return took.data?.length || 0;
  }
  const target = alts[0];
  const { stillOpen, ended } = endAlts();
  const a = await guardedUpdate(upd, withoutExpiry(row), order, [target, ended]);
  if (a.error) throw new Error('tokens update failed: ' + a.error.message);
  const b = await guardedUpdate(upd, row, order, [target, stillOpen]);
  if (b.error) throw new Error('tokens update failed: ' + b.error.message);
  return (a.data?.length || 0) + (b.data?.length || 0);
}

// Write the current state of `sub` to the customer's row (idempotent).
// order: the ticket taken before the Stripe read behind `sub` (SEC-006), or null.
// Returns the access, with stale: true when a newer read already wrote the row.
async function syncSubscription(sub, order) {
  const access = await accessFor(sub);
  const row = rowFor(sub, access);
  const owner = await ownerFor(row, sub.customer, sub.metadata?.user_id);
  const updated = await writeAccess(sub.customer, sub, access, row, owner, order);
  if (updated === CONFLICT) return { ...access, stale: true };

  if (!updated) {
    if (await staleFor(sub.customer, sub.id, order)) return { ...access, stale: true };
    // No row we may write: either the customer has no row yet (event before
    // checkout) or their row belongs to another subscription that is still
    // live / to this subscription after it ended. Never overwrite it — add a
    // separate row for this subscription (readers take the best row per email).
    // An ended subscription has nothing to create.
    // Without the ordering ticket an ended subscription has nothing to create.
    // With it, its no-access row is written as well (review M2): a concurrent
    // older "active" read then collides with it and is reconciled, instead of
    // creating access after the end.
    if (TERMINAL.includes(sub.status) && order?.seq == null) return access;
    // A row of THIS subscription that the update could not write (terminal,
    // guarded above) must not be duplicated into a live one.
    const { data: own, error: selErr } = await supabase.from('tokens').select('id')
      .eq('stripe_customer_id', sub.customer).eq('stripe_subscription_id', sub.id);
    if (selErr) throw new Error('tokens lookup failed: ' + selErr.message);
    if (own?.length) return access;
    let email = null;
    try {
      const c = await stripe.customers.retrieve(sub.customer);
      if (c.deleted) return access;
      email = c.email ? c.email.trim().toLowerCase() : null;
    } catch (e) {
      if (!isMissing(e)) throw e;
      return access;
    }
    // (review N-M2) a row WITHOUT access never gets an owner: it would count as
    // Pro access in the D-PRO-9 closing rule and restart the 60 days unpaid.
    const ins = await guardedInsert({ email, stripe_customer_id: sub.customer, ...row, ...(owner && access.live ? { user_id: owner } : {}), expires_at: row.expires_at ?? Date.now() }, order);
    if (ins === 'conflict') return { ...access, stale: true };
  }
  if (access.live) await claimOwner(sub.customer, sub.id, owner);   // (N-M2) only once it is paid access
  return access;
}
// Re-read and write once more with a fresh ticket (SEC-006 reconciliation).
async function reconcile(subId) {
  const { sub, order } = await currentSubscription(subId);
  const r = await syncSubscription(sub, order);
  if (r?.stale) console.warn('[webhook] still stale after one reconciliation — a newer read wrote it', subId);
  return r;
}

// ─────────────────────────────────────────────────────────────────────────────
// SEC-006: event ledger. Each Stripe event id is claimed once (rpc
// stripe_event_claim, primary key + lease): 'done' = already processed (200,
// nothing read or written), 'busy' = another delivery is processing it now (409,
// Stripe retries later), 'new' = process. A failure releases the claim so
// Stripe's retry runs. Without the migration: null (processed as before).
// ─────────────────────────────────────────────────────────────────────────────
const HANDLED = new Set(['checkout.session.completed', 'customer.subscription.created', 'customer.subscription.updated',
  'customer.subscription.deleted', 'invoice.payment_succeeded', 'invoice.payment_failed']);
async function claimEvent(event) {
  const { data, error } = await supabase.rpc('stripe_event_claim',
    { p_id: event.id, p_type: event.type, p_created: Number.isFinite(event.created) ? event.created : null });
  if (error) {
    if (missingFn(error, 'stripe_event_claim')) { console.warn('[webhook] SEC-006 ledger missing — processed without it'); return null; }
    throw new Error('event claim failed: ' + error.message);
  }
  if (!['new', 'done', 'busy'].includes(data)) throw new Error('event claim: unexpected answer');
  return data;
}
async function settleEvent(event, claim, ok) {
  if (claim !== 'new') return;
  const { error } = ok
    ? await supabase.rpc('stripe_event_finish', { p_id: event.id, p_outcome: 'ok' })
    : await supabase.rpc('stripe_event_release', { p_id: event.id });
  if (error) console.warn(`[webhook] event ${ok ? 'finish' : 'release'} failed:`, error.message);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).end('Method Not Allowed');
  }

  const sig   = req.headers['stripe-signature'];
  const whsec = process.env.STRIPE_WEBHOOK_SECRET;
  if (!sig || !whsec) return res.status(400).send('Missing signature or secret');

  let event;
  try {
    const raw = await readRawBody(req);
    event = stripe.webhooks.constructEvent(raw, sig, whsec);
  } catch (err) {
    console.error('❌ Webhook signature failed:', err?.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  console.log('✅ Stripe event:', event.type);

  // Event types this webhook does not handle: answered without any database work.
  if (!HANDLED.has(event.type)) return res.status(200).json({ received: true });

  let claim = null;
  try {
    claim = await claimEvent(event);
  } catch (e) {
    console.error('❌ Webhook handler error:', e);
    return res.status(500).send('Internal webhook handler error');
  }
  if (claim === 'done') return res.status(200).json({ received: true, duplicate: true });
  if (claim === 'busy') return res.status(409).send('Event is being processed');

  try {
    switch (event.type) {

      // ─────────────────────────────────────────────────────────────
      // 1. Checkout completed → link the customer row, access from the
      //    subscription's CURRENT state (a duplicate / late delivery of an
      //    old checkout cannot restore an ended subscription).
      // ─────────────────────────────────────────────────────────────
      case 'checkout.session.completed': {
        const session    = event.data.object;
        const customerId = session.customer || null;
        // Anonymous funnel id set by create-checkout-session.js (no PII) — lets
        // the subscription_active row below join the client-side funnel.
        const anonId     = session.client_reference_id || null;

        let email =
          session.customer_email ||
          session?.customer_details?.email ||
          null;

        if (!email && customerId) {
          try {
            const c = await stripe.customers.retrieve(customerId);
            if (!c.deleted) email = c.email || null;
          } catch {}
        }
        // Normalize once here so every row this handler writes/matches is
        // lowercase — check-access.js and requirePremium.js lowercase their
        // incoming lookups the same way, so a buyer who typed "John@Gmail.com"
        // in Stripe's checkout still matches later as "john@gmail.com".
        if (email) email = email.trim().toLowerCase();

        const subId = session.subscription || null;
        let expiresAt = null;   // one-time payment (no subscription): lifetime, unchanged
        let status    = 'active';

        if (!customerId) {
          console.warn('checkout.session.completed: missing customerId');
        } else if (!subId) {
          // One-time payment: unchanged behaviour (lifetime row) — never on a Pro row
          // (SEC-006: a Premium payment never turns Pro into lifetime Pro).
          const linkRow = { email, stripe_subscription_id: null, subscription_status: status, expires_at: null };
          const q = supabase.from('tokens').update(linkRow).eq('stripe_customer_id', customerId);
          const { data: existing } = await (featureOn('pro') ? q.or('tier.is.null,tier.neq.pro') : q).select('id');
          if (!existing?.length) {
            let merged = false;
            if (email) {
              const { data: byEmail } = await unownedNonPro(supabase.from('tokens')
                .update({ stripe_customer_id: customerId, ...linkRow })
                .eq('email', email).is('stripe_customer_id', null)).select('id');
              merged = !!(byEmail?.length);
            }
            if (!merged) await insertRow({ stripe_customer_id: customerId, ...linkRow });
          }
        } else {
          let sub = null;
          let order = null;
          try {
            ({ sub, order } = await currentSubscription(subId));
          } catch (e) {
            if (e?.ticket) throw e;   // the database, not Stripe: 500, Stripe retries; nothing provisional
            if (isMissing(e)) {
              // also withdraw a provisional row written for it during an outage
              await supabase.from('tokens').update({ expires_at: Date.now(), subscription_status: 'incomplete_expired' })
                .eq('stripe_customer_id', customerId).eq('stripe_subscription_id', subId).eq('subscription_status', 'provisional');
              console.error(`[webhook] checkout: subscription ${subId} not found — nothing granted`);
              break;
            }
            // Stripe unreachable. REVENUE GUARD (F1, 2026-07-10; null = LIFETIME):
            // only a brand-new, PAID customer gets a provisional month + grace
            // row; an existing row (e.g. canceled) is never touched from a
            // snapshot. Then answer 500 so Stripe retries and writes the exact state.
            const { data: anyRow, error: selErr } = await supabase.from('tokens').select('id').eq('stripe_customer_id', customerId);
            if (!selErr && !anyRow?.length && session.payment_status === 'paid') {
              await insertRow({ email, stripe_customer_id: customerId, stripe_subscription_id: subId,
                subscription_status: 'provisional', expires_at: Date.now() + 35 * 24 * 60 * 60 * 1000 });
              console.error('[webhook] provisional +35d row for a new paid customer; Stripe will retry this event');
            }
            throw new Error('checkout: subscription fetch failed — retry: ' + e.message);
          }
          const access = await accessFor(sub);
          const row = { email, ...rowFor(sub, access) };
          const owner = await ownerFor(row, customerId, session.metadata?.user_id, sub.metadata?.user_id);
          status    = sub.status;
          expiresAt = row.expires_at ?? null;
          // Same targeting as the subscription events: a live purchase links an
          // unlinked / ended row; an ended subscription (late or duplicate
          // delivery) only touches its own row and never resurrects it.
          const written = await writeAccess(customerId, sub, access, row, owner, order);

          if (written === CONFLICT) {
            await reconcile(subId);   // a concurrent delivery created this subscription's row first
          } else if (!written) {
            if (await staleFor(customerId, subId, order)) {
              await reconcile(subId);   // a newer read wrote first: write the CURRENT state
            } else {
              // Legacy row created by hand for this email, not linked to Stripe yet
              let merged = false;
              // (never for Pro: a hand-made Premium row must not become a Pro one)
              if (email && access.live && row.tier !== 'pro') {
                const { data: byEmail } = await guardedUpdate((r, t) => withOr(unownedNonProQ(supabase.from('tokens')
                  .update({ stripe_customer_id: customerId, ...r })
                  .eq('email', email).is('stripe_customer_id', null)), t).select('id'), row, order, nonProAlts());
                merged = !!(byEmail?.length);
              }
              if (!merged && !TERMINAL.includes(sub.status)) {
                const { data: own } = await supabase.from('tokens').select('id')
                  .eq('stripe_customer_id', customerId).eq('stripe_subscription_id', subId);
                if (!own?.length) {
                  const ins = await guardedInsert({ stripe_customer_id: customerId, ...row, ...(owner && access.live ? { user_id: owner } : {}),
                    expires_at: row.expires_at ?? (access.live ? Date.now() + 35 * 24 * 60 * 60 * 1000 : Date.now()) }, order);
                  if (ins === 'conflict') await reconcile(subId);   // a concurrent delivery inserted it first
                } else if (await staleFor(customerId, subId, order)) {
                  await reconcile(subId);
                }
              }
            }
          }
          if (access.live) await claimOwner(customerId, subId, owner);   // (N-M2)
        }
        if (customerId) console.log(`checkout.session.completed → email_hash=${(hashEmail(email) || '').slice(0, 12)}, expires_at=${expiresAt}, status=${status}`);

        // Funnel analytics — final step. Recorded server-side (no raw email).
        // Wrapped so a telemetry failure can never break billing. With the
        // SEC-006 ledger a re-delivered event never gets here twice.
        try {
          await supabase.from('events').insert({
            event: 'subscription_active',
            anon_id: anonId ? String(anonId).slice(0, 64) : null,
            email_hash: hashEmail(email),
            props: {
              plan: 'subscription',
              amount: session.amount_total ?? null,
              currency: session.currency ?? null,
              expiresAt: expiresAt,
              stripeEventId: event.id,
            },
          });
        } catch (e) {
          console.warn('analytics subscription_active insert failed:', e?.message);
        }
        break;
      }

      // ─────────────────────────────────────────────────────────────
      // 2. Subscription created / updated / deleted, invoice paid / failed
      //    → re-read the subscription and write its CURRENT state.
      // ─────────────────────────────────────────────────────────────
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const snapshot = event.data.object;
        const once = async () => {
          let sub;
          let order = null;
          try {
            ({ sub, order } = await currentSubscription(snapshot.id));
          } catch (e) {
            if (event.type === 'customer.subscription.deleted') {
              // Revoking is always safe: apply the ended snapshot (no fresh read →
              // no ordering ticket; it can only end access, never move it later).
              sub = { ...snapshot, status: 'canceled' };
            } else if (isMissing(e)) {
              console.error(`[webhook] ${event.type}: subscription ${snapshot.id} not found — ignored`);
              return null;
            } else {
              throw e; // 500 → Stripe retries; nothing granted from a stale snapshot
            }
          }
          if (event.type === 'customer.subscription.deleted' && !NO_ACCESS.has(sub.status)) {
            console.warn(`[webhook] .deleted but ${sub.id} is ${sub.status} now — current state applied`);
          }
          const access = await syncSubscription(sub, order);
          console.log(`${event.type} → current status=${sub.status}, expires_at=${access.expiresAt}`);
          return access;
        };
        const first = await once();
        if (first?.stale) await reconcile(snapshot.id);
        break;
      }

      case 'invoice.payment_succeeded':
      case 'invoice.payment_failed': {
        const invoice = event.data.object;
        const subId = invoiceSubId(invoice);
        if (!subId) break; // one-off invoice, not a subscription

        const once = async () => {
          let sub;
          let order;
          try {
            ({ sub, order } = await currentSubscription(subId));
          } catch (e) {
            if (isMissing(e)) { console.error(`[webhook] ${event.type}: subscription ${subId} not found — ignored`); return null; }
            throw e; // 500 → Stripe retries
          }
          // The invoice is only a trigger. It moves the EXPIRY of the row already
          // tied to this subscription to what the current subscription implies
          // (new period after a renewal or a recovery; now if it has ended).
          // The status itself is written by the customer.subscription.* events
          // Stripe sends with every status change; a canceled row is never
          // touched from here (a late invoice cannot re-grant it).
          const access = await accessFor(sub);
          if (access.expiresAt === undefined) { console.error('[webhook] invoice: subscription without a period end — unchanged', subId); return null; }
          // A LIVE re-read never shortens a later expiry (same guard as
          // targetFilter): a delivery that read the subscription before a
          // renewal must not cut the renewed period back. A provisional row may
          // be corrected down. An ended subscription (expiresAt = now) revokes,
          // and never moves an access that already ended (SEC-006).
          const notCanceled = 'subscription_status.is.null,subscription_status.neq.canceled';
          const body = { expires_at: access.expiresAt, current_period_end: isoOrNull(periodEndSec(sub)),
            ...(access.paidUntil !== undefined ? { paid_until: access.paidUntil } : {}) };
          const upd = (r, t) => withOr(supabase.from('tokens').update(r)
            .eq('stripe_customer_id', invoice.customer).eq('stripe_subscription_id', subId), t).select('id');
          let written = 0;
          if (access.live) {
            const alts = [notCanceled];
            if (Number.isFinite(access.expiresAt)) alts.push(`expires_at.is.null,expires_at.lte.${access.expiresAt},subscription_status.eq.provisional`);
            const { data, error } = await guardedUpdate(upd, body, order, alts);
            if (error) throw new Error('tokens update failed: ' + error.message);
            written = data?.length || 0;
          } else {
            const { stillOpen, ended } = endAlts();
            const a = await guardedUpdate(upd, withoutExpiry(body), order, [notCanceled, ended]);
            if (a.error) throw new Error('tokens update failed: ' + a.error.message);
            const b = await guardedUpdate(upd, body, order, [notCanceled, stillOpen]);
            if (b.error) throw new Error('tokens update failed: ' + b.error.message);
            written = (a.data?.length || 0) + (b.data?.length || 0);
          }
          console.log(`${event.type} → current status=${sub.status}, expires_at=${access.expiresAt}`);
          return { stale: !written && await staleFor(invoice.customer, subId, order) };
        };
        const first = await once();
        if (first?.stale) await once();   // reconcile once with a fresh ticket
        break;
      }

      default:
        break;
    }

    await settleEvent(event, claim, true);
    return res.status(200).json({ received: true });
  } catch (e) {
    console.error('❌ Webhook handler error:', e);
    await settleEvent(event, claim, false);
    return res.status(500).send('Internal webhook handler error');
  }
}

export const config = { api: { bodyParser: false } };
