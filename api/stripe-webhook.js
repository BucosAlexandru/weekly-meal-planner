// /api/stripe-webhook.js
import Stripe from 'stripe';
import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import { featureOn } from './_lib/features.js';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

// V3 Pro price (env STRIPE_PRICE_PRO, set by the owner; unset = no Pro sales).
export function isProPrice(priceId, env = process.env) {
  const pro = String(env.STRIPE_PRICE_PRO || '').trim();
  return !!pro && priceId === pro;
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
async function currentSubscription(subId) {
  const readAt = Date.now();                     // BEFORE the read: a later read sees a newer state
  const sub = await stripe.subscriptions.retrieve(subId);
  return { sub, readAt };
}
const isMissing = e => e?.code === 'resource_missing' || e?.statusCode === 404;

// PostgREST answers for a column that does not exist yet (before the migration):
// PGRST204 (unknown column in the payload) or 42703 (unknown column in a filter).
const missingSyncedColumn = err => !!err && (err.code === 'PGRST204' || err.code === '42703')
  && /stripe_synced_at/.test(`${err.message || ''} ${err.details || ''} ${err.hint || ''}`);

// Run an UPDATE built by `build(row)` with the read-time guard; without it if
// the column is not there yet. readAt null (no fresh read, e.g. a .deleted
// snapshot applied while Stripe is unreachable — revoking is always safe) means
// no guard and no stripe_synced_at written.
// V3-P3C: tokens.paid_until exists only once the owner's V3-P3C migration
// ran. Until then (or on a project without it) the write is retried without
// the field: Premium and Pro sync never fail because of it.
const missingPaidColumn = err => !!err && (err.code === 'PGRST204' || err.code === '42703')
  && /paid_until/.test(`${err.message || ''} ${err.details || ''} ${err.hint || ''}`);
const withoutPaid = ({ paid_until, ...rest }) => rest;   // eslint-disable-line no-unused-vars
async function guardedUpdate(build, row, readAt) {
  const res = await guardedUpdate0(build, row, readAt);
  if ('paid_until' in row && missingPaidColumn(res.error)) {
    console.warn('[webhook] tokens.paid_until missing (V3-P3C migration not run) — written without it');
    return guardedUpdate0(build, withoutPaid(row), readAt);
  }
  return res;
}
async function guardedUpdate0(build, row, readAt) {
  if (readAt == null) return build(row);
  const res = await build({ ...row, stripe_synced_at: readAt })
    .or(`stripe_synced_at.is.null,stripe_synced_at.lte.${readAt}`);
  if (!missingSyncedColumn(res.error)) return res;
  return build(row);
}
// Same for an INSERT of a new row.
async function guardedInsert(row, readAt) {
  try {
    return await guardedInsert0(row, readAt);
  } catch (e) {
    if (!('paid_until' in row) || !missingPaidColumn(e.cause)) throw e;
    console.warn('[webhook] tokens.paid_until missing (V3-P3C migration not run) — inserted without it');
    return guardedInsert0(withoutPaid(row), readAt);
  }
}
async function guardedInsert0(row, readAt) {
  if (readAt == null) return insertRow(row);
  try {
    return await insertRow({ ...row, stripe_synced_at: readAt });
  } catch (e) {
    if (!missingSyncedColumn(e.cause)) throw e;
    return insertRow(row);
  }
}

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
const OUTSTANDING = new Set(['past_due', 'unpaid']);
function paidUntilFor(sub) {
  if (!featureOn('pro')) return undefined;          // a V3 column: with Pro off, written exactly as before
  if (sub.status === 'active' || sub.status === 'trialing') return null;
  if (!OUTSTANDING.has(sub.status)) return undefined;
  const startSec = periodStartSec(sub);
  return startSec ? startSec * 1000 : undefined;
}
function accessFor(sub) {
  const paidUntil = paidUntilFor(sub);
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
function targetFilter(subId, live, expiresAt, tier, owner) {
  if (!live) return `stripe_subscription_id.is.null,stripe_subscription_id.eq.${subId}`;
  // (a provisional row, written while Stripe was unreachable, may be corrected down)
  const notShorter = Number.isFinite(expiresAt) ? `,or(expires_at.is.null,expires_at.lte.${expiresAt},subscription_status.eq.provisional)` : '';
  // V3-P3B: a Pro purchase never extends or takes over a row of ANOTHER account;
  // one without an owner touches only rows without an owner (review 22.12.2026)
  const mine = owner ? `,or(user_id.is.null,user_id.eq.${owner})` : owner === null ? ',user_id.is.null' : '';
  return [
    mine ? `and(stripe_subscription_id.is.null${mine})` : 'stripe_subscription_id.is.null',
    `and(stripe_subscription_id.eq.${subId},or(subscription_status.is.null,subscription_status.not.in.(${TERMINAL.join(',')}))${notShorter})`,
    // a released row is taken over only by a subscription of the same tier (and owner)
    `and(stripe_subscription_id.neq.${subId},subscription_status.in.(${RELEASED.join(',')})${tier ? `,tier.eq.${tier}` : ''}${mine})`,
  ].join(',');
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

// Insert a new row for this customer/subscription. Plain insert (no reliance on
// a UNIQUE constraint on stripe_customer_id, which the repo cannot prove); if
// such a constraint exists and a row is already there, 23505 = nothing to do.
async function insertRow(row) {
  const { error } = await supabase.from('tokens').insert(row);
  if (error && error.code !== '23505') throw new Error('tokens insert failed: ' + error.message, { cause: error });
}

// Write the current state of `sub` to the customer's row (idempotent).
// readAt: when the Stripe read behind `sub` started (SEC-005), or null.
async function syncSubscription(sub, readAt) {
  const access = accessFor(sub);
  const row = rowFor(sub, access);
  const owner = await ownerFor(row, sub.customer, sub.metadata?.user_id);
  const { data: updated, error } = await guardedUpdate(r => supabase
    .from('tokens')
    .update(r)
    .eq('stripe_customer_id', sub.customer)
    .or(targetFilter(sub.id, access.live, access.expiresAt, row.tier, owner))
    .select('id'), row, readAt);
  if (error) throw new Error('tokens update failed: ' + error.message);

  if (!updated?.length) {
    // No row we may write: either the customer has no row yet (event before
    // checkout) or their row belongs to another subscription that is still
    // live / to this subscription after it ended. Never overwrite it — add a
    // separate row for this subscription (readers take the best row per email).
    // An ended subscription has nothing to create.
    if (TERMINAL.includes(sub.status)) return access;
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
    await guardedInsert({ email, stripe_customer_id: sub.customer, ...row, ...(owner ? { user_id: owner } : {}), expires_at: row.expires_at ?? Date.now() }, readAt);
  }
  await claimOwner(sub.customer, sub.id, owner);
  return access;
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
          // One-time payment: unchanged behaviour (lifetime row).
          const linkRow = { email, stripe_subscription_id: null, subscription_status: status, expires_at: null };
          const { data: existing } = await supabase.from('tokens').update(linkRow).eq('stripe_customer_id', customerId).select('id');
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
          let readAt = null;
          try {
            ({ sub, readAt } = await currentSubscription(subId));
          } catch (e) {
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
          const access = accessFor(sub);
          const row = { email, ...rowFor(sub, access) };
          const owner = await ownerFor(row, customerId, session.metadata?.user_id, sub.metadata?.user_id);
          status    = sub.status;
          expiresAt = row.expires_at ?? null;
          // Same targeting as the subscription events: a live purchase links an
          // unlinked / ended row; an ended subscription (late or duplicate
          // delivery) only touches its own row and never resurrects it.
          const { data: existing, error: upErr } = await guardedUpdate(r => supabase.from('tokens').update(r)
            .eq('stripe_customer_id', customerId).or(targetFilter(subId, access.live, access.expiresAt, row.tier, owner)).select('id'), row, readAt);
          if (upErr) throw new Error('tokens update failed: ' + upErr.message);

          if (!existing?.length) {
            // Legacy row created by hand for this email, not linked to Stripe yet
            let merged = false;
            // (never for Pro: a hand-made Premium row must not become a Pro one)
            if (email && access.live && row.tier !== 'pro') {
              const { data: byEmail } = await guardedUpdate(r => unownedNonPro(supabase.from('tokens')
                .update({ stripe_customer_id: customerId, ...r })
                .eq('email', email).is('stripe_customer_id', null)).select('id'), row, readAt);
              merged = !!(byEmail?.length);
            }
            if (!merged && !TERMINAL.includes(sub.status)) {
              const { data: own } = await supabase.from('tokens').select('id')
                .eq('stripe_customer_id', customerId).eq('stripe_subscription_id', subId);
              if (!own?.length) {
                await guardedInsert({ stripe_customer_id: customerId, ...row, ...(owner ? { user_id: owner } : {}),
                  expires_at: row.expires_at ?? (access.live ? Date.now() + 35 * 24 * 60 * 60 * 1000 : Date.now()) }, readAt);
              }
            }
          }
          await claimOwner(customerId, subId, owner);
        }
        if (customerId) console.log(`checkout.session.completed → email_hash=${(hashEmail(email) || '').slice(0, 12)}, expires_at=${expiresAt}, status=${status}`);

        // Funnel analytics — final step. Recorded server-side (no raw email).
        // Wrapped so a telemetry failure can never break billing. Dedupe in
        // queries via props.stripeEventId if Stripe re-delivers the event.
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
        let sub;
        let readAt = null;
        try {
          ({ sub, readAt } = await currentSubscription(snapshot.id));
        } catch (e) {
          if (event.type === 'customer.subscription.deleted') {
            // Revoking is always safe: apply the ended snapshot (no fresh read →
            // readAt stays null: no ordering guard, stripe_synced_at untouched).
            sub = { ...snapshot, status: 'canceled' };
          } else if (isMissing(e)) {
            console.error(`[webhook] ${event.type}: subscription ${snapshot.id} not found — ignored`);
            break;
          } else {
            throw e; // 500 → Stripe retries; nothing granted from a stale snapshot
          }
        }
        if (event.type === 'customer.subscription.deleted' && !NO_ACCESS.has(sub.status)) {
          console.warn(`[webhook] .deleted but ${sub.id} is ${sub.status} now — current state applied`);
        }
        const access = await syncSubscription(sub, readAt);
        console.log(`${event.type} → current status=${sub.status}, expires_at=${access.expiresAt}`);
        break;
      }

      case 'invoice.payment_succeeded':
      case 'invoice.payment_failed': {
        const invoice = event.data.object;
        const subId = invoiceSubId(invoice);
        if (!subId) break; // one-off invoice, not a subscription

        let sub;
        let readAt;
        try {
          ({ sub, readAt } = await currentSubscription(subId));
        } catch (e) {
          if (isMissing(e)) { console.error(`[webhook] ${event.type}: subscription ${subId} not found — ignored`); break; }
          throw e; // 500 → Stripe retries
        }
        // The invoice is only a trigger. It moves the EXPIRY of the row already
        // tied to this subscription to what the current subscription implies
        // (new period after a renewal or a recovery; now if it has ended).
        // The status itself is written by the customer.subscription.* events
        // Stripe sends with every status change; a canceled row is never
        // touched from here (a late invoice cannot re-grant it).
        const access = accessFor(sub);
        if (access.expiresAt === undefined) { console.error('[webhook] invoice: subscription without a period end — unchanged', subId); break; }
        // A LIVE re-read never shortens a later expiry (same guard as
        // targetFilter): a delivery that read the subscription before a
        // renewal must not cut the renewed period back. A provisional row may
        // be corrected down. An ended subscription (expiresAt = now) revokes.
        const notCanceled = 'or(subscription_status.is.null,subscription_status.neq.canceled)';
        const notShorter = access.live && Number.isFinite(access.expiresAt)
          ? `,or(expires_at.is.null,expires_at.lte.${access.expiresAt},subscription_status.eq.provisional)` : '';
        const { error } = await guardedUpdate(r => supabase
          .from('tokens')
          .update(r)
          .eq('stripe_customer_id', invoice.customer)
          .eq('stripe_subscription_id', subId)
          .or(`and(${notCanceled}${notShorter})`),
          { expires_at: access.expiresAt, current_period_end: isoOrNull(periodEndSec(sub)),
            ...(access.paidUntil !== undefined ? { paid_until: access.paidUntil } : {}) }, readAt);
        if (error) throw new Error('tokens update failed: ' + error.message);
        console.log(`${event.type} → current status=${sub.status}, expires_at=${access.expiresAt}`);
        break;
      }

      default:
        break;
    }

    return res.status(200).json({ received: true });
  } catch (e) {
    console.error('❌ Webhook handler error:', e);
    return res.status(500).send('Internal webhook handler error');
  }
}

export const config = { api: { bodyParser: false } };
