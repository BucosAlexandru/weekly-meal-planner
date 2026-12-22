// /api/delete-my-data.js
// GDPR Article 17 (right to erasure): self-service deletion, with the
// requester's identity confirmed by a one-time code sent to the email (GDPR-002).
//
// NOT a full legal implementation of Article 17 on its own. Article 17(3)
// allows exceptions (e.g. accounting/tax retention of payment records) that
// code cannot decide. What this endpoint deletes is OUR copy: the access /
// entitlement rows in Supabase `tokens`, the pseudonymous analytics trail
// linked to that email, and the temporary Supabase Auth user created for the
// confirmation. Stripe keeps its own payment/invoice records, independently.
// What the privacy policy promises about that split, and how long the audit
// row below is kept, is the owner's legal call (SB-12): nothing here settles it.
//
// Flow (two steps; the old single-step "type an email, it gets deleted" is gone):
//   1. POST { step: 'request', email }
//        → Supabase Auth sends a one-time code to that address
//          (signInWithOtp; uses the project's Auth email settings, no extra
//          service). Always answers { sent: true } (no account probing).
//   2. POST { step: 'confirm', email, code }
//        → verifyOtp proves the requester controls the mailbox; only then:
//          - active / lifetime subscription and NO cancelSubscription:true →
//            409 (the UI must first show what happens to the subscription);
//          - active subscription WITH cancelSubscription:true (GDPR-004,
//            owner decision 9: an active subscription no longer blocks the
//            erasure) → every non-canceled Stripe subscription of the email is
//            cancelled immediately; if Stripe cannot confirm that, 503 and
//            NOTHING is deleted (no charging without a record here). Then the
//            normal deletion below. Invoices and payment records stay with
//            Stripe (accounting obligation); the audit row stays here;
//          - otherwise delete `tokens` rows, the `events` rows linked by
//            email_hash and by the anon_id(s) of those rows (except the audit
//            rows), and the temporary Auth user.
//   No step → 400 confirmation_required. Auth email not working → 503 and
//   nothing is deleted (fails closed).
//
// Two Supabase clients on purpose: once verifyOtp succeeds, a supabase-js
// client holds the USER's session and sends that token instead of the service
// key. The DB client below never verifies anything; the auth client is a fresh
// throw-away instance per request.
//
// Every attempt is logged in `events` (data_deletion_requested) keyed by the
// email HASH, never the plaintext email, so disputes can be investigated.
import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import Stripe from 'stripe';
import { checkRateLimit } from './_lib/rateLimiter.js';
import { featureOn } from './_lib/features.js';

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, NO_SESSION);
const authClient = () => createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, NO_SESSION);

const HOUR = 60 * 60 * 1000;
const REQUEST_MAX = 3;  // codes sent per email per hour
const CONFIRM_MAX = 5;  // code attempts per email per hour
const IP_REQUEST_MAX = 10; // codes sent per client IP per hour (anti-spam, protects the Auth email quota)
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_RE = /^\d{6,10}$/;
const AUDIT = 'data_deletion_requested';

// Must match hashEmail() in api/stripe-webhook.js (same salt, same normalization).
function hashEmail(email) {
  const salt = process.env.ANALYTICS_HASH_SALT || '';
  return crypto.createHmac('sha256', salt).update(String(email).trim().toLowerCase()).digest('hex');
}

// Best effort: an audit hiccup must never block the request itself.
async function logAttempt(email, outcome) {
  try {
    const { error } = await supabase.from('events').insert({ event: AUDIT, email_hash: hashEmail(email), props: { outcome } });
    if (error) console.warn('[delete-my-data] audit log failed:', error.message);
  } catch (e) {
    console.warn('[delete-my-data] audit log failed:', e?.message);
  }
}

// EML-001: language of the code email (Supabase Auth user metadata `lang`,
// read by the OP-13 templates). Body `lang` first, else the X-MP-Lang header;
// anything outside the 14 page languages -> 'en'.
const EMAIL_LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
function emailLang(req, body) {
  const raw = body.lang !== undefined && body.lang !== null && body.lang !== '' ? body.lang : req.headers?.['x-mp-lang'];
  const lang = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return EMAIL_LANGS.includes(lang) ? lang : 'en';
}

function clientIp(req) {
  const fwd = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.socket?.remoteAddress || 'unknown';
}

function limited(res, key, max) {
  const { allowed, retryAfterSec } = checkRateLimit(key, max, HOUR);
  if (allowed) return false;
  res.setHeader('Retry-After', String(retryAfterSec));
  res.status(429).json({ error: 'rate_limited', retryAfterSec });
  return true;
}

function isActive(rows) {
  const now = Date.now();
  return rows.some(row => {
    if (row.subscription_status === 'canceled') return false;
    if (!row.expires_at) return true; // lifetime
    let exp = Number(row.expires_at);
    if (exp < 1e12) exp *= 1000;
    return exp > now;
  });
}

// Stripe states in which a subscription can still charge (not terminal).
const OPEN_SUB = new Set(['active', 'trialing', 'past_due', 'unpaid', 'incomplete', 'paused', 'provisional']);

/** A row whose Stripe subscription may still charge, whatever expires_at says
 *  (missed renewal webhook, past_due retries beyond the period end). */
function mayStillCharge(rows) {
  return rows.some(r => r.stripe_subscription_id && OPEN_SUB.has(String(r.subscription_status || 'active')));
}

// Stripe over fetch (no module-level client: tests stub fetch, and the key is
// read when needed). Cancels every open subscription known from our rows AND
// every open subscription Stripe lists for the rows' customers (a webhook that
// never wrote a row must not leave a subscription charging after erasure). An
// already deleted subscription (resource_missing) counts as cancelled.
async function cancelSubscriptions(rows) {
  const ids = new Set(rows.filter(r => r.stripe_subscription_id && r.subscription_status !== 'canceled').map(r => r.stripe_subscription_id));
  const customers = [...new Set(rows.map(r => r.stripe_customer_id).filter(Boolean))];
  if (!ids.size && !customers.length) return { ok: true, canceled: 0 };
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return { ok: false, canceled: 0 };
  const stripe = new Stripe(key, { httpClient: Stripe.createFetchHttpClient(), maxNetworkRetries: 1 });
  let canceled = 0;
  for (const customer of customers) {
    try {
      for (let after = null, more = true; more;) {
        const list = await stripe.subscriptions.list({ customer, status: 'all', limit: 100, ...(after ? { starting_after: after } : {}) });
        for (const sub of list.data || []) if (OPEN_SUB.has(sub.status)) ids.add(sub.id);
        after = list.data?.at(-1)?.id;
        more = !!list.has_more && !!after;
      }
    } catch (e) {
      // one customer deleted in Stripe must not hide the others' subscriptions
      if (e && e.code === 'resource_missing') continue;
      console.error('[delete-my-data] subscription lookup failed:', e && (e.code || e.type));
      return { ok: false, canceled };
    }
  }
  for (const id of ids) {
    try {
      const sub = await stripe.subscriptions.retrieve(id);
      if (OPEN_SUB.has(sub.status)) { await stripe.subscriptions.cancel(id); canceled++; }
    } catch (e) {
      if (e && e.code === 'resource_missing') continue;
      console.error('[delete-my-data] subscription cancel failed:', e && (e.code || e.type));
      return { ok: false, canceled };
    }
  }
  return { ok: true, canceled };
}

// V3 tables may not exist yet (migrations staged, applied by the owner):
// "relation does not exist" means "no V3 data", any other error is an error.
const MISSING_TABLE = new Set(['42P01', 'PGRST205', 'PGRST202']);
const DOCS_BUCKET = 'pro-documents';

/** True when this Auth user owns a V3 account (a profiles row). */
async function hasAccount(user) {
  if (!user?.id) return false;
  const { data, error } = await supabase.from('profiles').select('user_id').eq('user_id', user.id).limit(1);
  if (error) return !MISSING_TABLE.has(error.code); // unsure → keep the user (never delete an account by accident)
  return !!data?.length;
}

/** Storage paths of the user's Pro documents; [] when none; null when unknown (error). */
async function documentPaths(user) {
  if (!user?.id) return [];
  const { data, error } = await supabase.from('pro_documents').select('object_path').eq('user_id', user.id);
  if (error) return MISSING_TABLE.has(error.code) ? [] : null;
  return (data || []).map(d => d.object_path).filter(p => typeof p === 'string' && p.startsWith(`${user.id}/`));
}

// Best effort: the deletion that matters (tokens, events) is already done; a
// leftover temporary auth user must not turn that into an error for the user.
async function removeAuthUser(user) {
  if (!user?.id) return true;
  try {
    const { error } = await supabase.auth.admin.deleteUser(user.id);
    if (error) { console.warn('[delete-my-data] auth user cleanup failed:', error.message); return false; }
    return true;
  } catch (e) {
    console.warn('[delete-my-data] auth user cleanup failed:', e?.message);
    return false;
  }
}

// V3-P3B (D-PRO-9 6A): with Pro on, a row that only carries this address but
// belongs to ANOTHER account (a Pro who used to have it) is not the caller's:
// never cancelled, deleted or counted for them.
const notOthers = (q, user) => featureOn('pro') ? q.or(`user_id.is.null,user_id.eq.${user.id}`) : q;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).end('Method Not Allowed');
  }
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const email = String(body.email || '').trim().toLowerCase();
  if (!email || !EMAIL_RE.test(email)) return res.status(400).json({ error: 'invalid_email' });

  try {
    if (body.step === 'request') {
      if (limited(res, `del-req-ip:${clientIp(req)}`, IP_REQUEST_MAX)) return;
      if (limited(res, `del-req:${email}`, REQUEST_MAX)) { await logAttempt(email, 'rate_limited'); return; }
      const { error } = await authClient().auth.signInWithOtp({ email, options: { shouldCreateUser: true, data: { lang: emailLang(req, body) } } });
      if (error) {
        console.error('[delete-my-data] code not sent:', error.message);
        await logAttempt(email, 'code_send_failed');
        return res.status(503).json({ error: 'deletion_unavailable' });
      }
      await logAttempt(email, 'code_sent');
      return res.status(200).json({ sent: true });
    }

    if (body.step !== 'confirm') return res.status(400).json({ error: 'confirmation_required', step: 'request' });

    if (limited(res, `del-confirm:${email}`, CONFIRM_MAX)) { await logAttempt(email, 'rate_limited'); return; }
    const code = String(body.code || '').trim();
    if (!CODE_RE.test(code)) return res.status(400).json({ error: 'invalid_code' });
    const { data: auth, error: authError } = await authClient().auth.verifyOtp({ email, token: code, type: 'email' });
    const user = auth?.user;
    if (authError || !user || String(user.email || '').toLowerCase() !== email) {
      await logAttempt(email, 'code_invalid');
      return res.status(400).json({ error: 'invalid_code' });
    }

    const COLS = 'email, expires_at, subscription_status, stripe_subscription_id, stripe_customer_id';
    const { data: byEmail, error } = await notOthers(supabase.from('tokens').select(COLS).eq('email', email), user);
    if (error) {
      console.error('[delete-my-data] lookup error:', error.message);
      return res.status(500).json({ error: 'database_error' });
    }
    // V3-P3B: a Pro row belongs to the account (tokens.user_id) and may carry
    // an earlier address of it; it is this person's too (cancelled, deleted).
    let owned = [];
    if (featureOn('pro')) {
      const { data, error: oErr } = await supabase.from('tokens').select(COLS).eq('user_id', user.id);
      if (oErr) {
        console.error('[delete-my-data] lookup error:', oErr.message);
        return res.status(500).json({ error: 'database_error' });
      }
      owned = (data || []).filter(r => r.email !== email);   // the others are already in byEmail (same filter)
    }
    const rows = [...(byEmail || []), ...owned];
    const active = !!(rows?.length && (isActive(rows) || mayStillCharge(rows)));
    if (active && body.cancelSubscription !== true) {
      // V3: the Auth user may be a real account (profile, consents, Pro data,
      // all ON DELETE CASCADE). A refused deletion must leave it untouched;
      // only the temporary user created for this confirmation goes.
      if (!(await hasAccount(user))) await removeAuthUser(user);
      await logAttempt(email, 'blocked_active_subscription');
      return res.status(409).json({ error: 'active_subscription', requiresCancellation: true });
    }
    // With the explicit confirmation, every open subscription of this buyer is
    // cancelled first (also ones our rows no longer show as active).
    let subscriptionCanceled = false;
    if (body.cancelSubscription === true && rows?.length) {
      const c = await cancelSubscriptions(rows);
      if (c.canceled > 0) subscriptionCanceled = true;
      if (!c.ok) {
        if (!(await hasAccount(user))) await removeAuthUser(user);
        await logAttempt(email, 'subscription_cancel_failed');
        return res.status(503).json(subscriptionCanceled ? { error: 'deletion_unavailable', subscriptionCanceled: true } : { error: 'deletion_unavailable' });
      }
      if (subscriptionCanceled) await logAttempt(email, 'subscription_canceled_for_erasure');
    }
    // After a cancellation, a later failure must say so: the subscription is
    // already stopped, only the data deletion has to be repeated.
    const failAfter = async (status, error) => {
      if (subscriptionCanceled) await logAttempt(email, 'deletion_incomplete_after_cancel');
      return res.status(status).json(subscriptionCanceled ? { error, subscriptionCanceled: true } : { error });
    };

    // V3-F2: a professional's uploaded documents live in Storage, outside the
    // database cascade. Delete the files FIRST; if that fails, stop before
    // anything else is deleted (fails closed, the request can be repeated).
    const files = await documentPaths(user);
    if (files === null) {
      await logAttempt(email, 'documents_cleanup_failed');
      return failAfter(503, 'deletion_unavailable');
    }
    if (files.length) {
      const { error: rmError } = await supabase.storage.from(DOCS_BUCKET).remove(files);
      if (rmError) {
        console.error('[delete-my-data] documents removal failed:', rmError.message);
        await logAttempt(email, 'documents_cleanup_failed');
        return failAfter(503, 'deletion_unavailable');
      }
    }

    if (rows?.length) {
      let { error: delError } = await notOthers(supabase.from('tokens').delete().eq('email', email), user);
      if (!delError && owned.length) ({ error: delError } = await supabase.from('tokens').delete().eq('user_id', user.id));
      if (delError) {
        console.error('[delete-my-data] tokens delete error:', delError.message);
        return failAfter(500, 'database_error');
      }
    }

    // Pseudonymous analytics trail: rows keyed by this email's hash, and the
    // anonymous sessions (anon_id) those rows link to. Audit rows are kept, and
    // a row that carries ANOTHER email's hash (shared browser) is never touched.
    const hash = hashEmail(email);
    const { data: linked, error: linkError } = await supabase.from('events').select('anon_id').eq('email_hash', hash).not('anon_id', 'is', null);
    if (linkError) console.warn('[delete-my-data] events lookup failed:', linkError.message);
    const anonIds = [...new Set((linked || []).map(r => r.anon_id).filter(Boolean))];
    const { error: e1 } = await supabase.from('events').delete().eq('email_hash', hash).neq('event', AUDIT);
    if (e1) console.warn('[delete-my-data] events cleanup failed:', e1.message);
    if (anonIds.length) {
      const { error: e2 } = await supabase.from('events').delete().in('anon_id', anonIds).neq('event', AUDIT).or(`email_hash.is.null,email_hash.eq.${hash}`);
      if (e2) console.warn('[delete-my-data] anon events cleanup failed:', e2.message);
    }

    // V3-P3B (4A): deleting a real account is what closes a professional's
    // collaborations and revokes every permission (database trigger on
    // auth.users). If it fails, say so: the request is repeated, never
    // reported as done with the collaborations still open.
    const accountGone = await hasAccount(user) ? await removeAuthUser(user) : (await removeAuthUser(user), true);
    if (!accountGone) {
      await logAttempt(email, 'account_delete_failed');
      return failAfter(503, 'deletion_unavailable');
    }
    await logAttempt(email, rows?.length ? 'deleted' : 'no_data');
    // Same answer whether or not there was data (no account probing); the
    // flag is set only for the requester who confirmed the cancellation.
    return res.status(200).json(subscriptionCanceled ? { deleted: true, subscriptionCanceled: true } : { deleted: true });
  } catch (e) {
    console.error('[delete-my-data] handler error:', e?.message);
    return res.status(500).json({ error: 'internal_error' });
  }
}
