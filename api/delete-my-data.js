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
//          - active / lifetime subscription → 409 (cancel in the billing portal
//            first: deleting the row would leave Stripe charging with no
//            record here);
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
import { checkRateLimit } from './_lib/rateLimiter.js';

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
  if (!user?.id) return;
  try {
    const { error } = await supabase.auth.admin.deleteUser(user.id);
    if (error) console.warn('[delete-my-data] auth user cleanup failed:', error.message);
  } catch (e) {
    console.warn('[delete-my-data] auth user cleanup failed:', e?.message);
  }
}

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

    const { data: rows, error } = await supabase.from('tokens').select('expires_at, subscription_status').eq('email', email);
    if (error) {
      console.error('[delete-my-data] lookup error:', error.message);
      return res.status(500).json({ error: 'database_error' });
    }
    if (rows?.length && isActive(rows)) {
      // V3: the Auth user may be a real account (profile, consents, Pro data,
      // all ON DELETE CASCADE). A refused deletion must leave it untouched;
      // only the temporary user created for this confirmation goes.
      if (!(await hasAccount(user))) await removeAuthUser(user);
      await logAttempt(email, 'blocked_active_subscription');
      return res.status(409).json({ error: 'active_subscription', requiresCancellation: true });
    }

    // V3-F2: a professional's uploaded documents live in Storage, outside the
    // database cascade. Delete the files FIRST; if that fails, stop before
    // anything else is deleted (fails closed, the request can be repeated).
    const files = await documentPaths(user);
    if (files === null) {
      await logAttempt(email, 'documents_cleanup_failed');
      return res.status(503).json({ error: 'deletion_unavailable' });
    }
    if (files.length) {
      const { error: rmError } = await supabase.storage.from(DOCS_BUCKET).remove(files);
      if (rmError) {
        console.error('[delete-my-data] documents removal failed:', rmError.message);
        await logAttempt(email, 'documents_cleanup_failed');
        return res.status(503).json({ error: 'deletion_unavailable' });
      }
    }

    if (rows?.length) {
      const { error: delError } = await supabase.from('tokens').delete().eq('email', email);
      if (delError) {
        console.error('[delete-my-data] tokens delete error:', delError.message);
        return res.status(500).json({ error: 'database_error' });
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

    await removeAuthUser(user);
    await logAttempt(email, rows?.length ? 'deleted' : 'no_data');
    // Same answer whether or not there was data (no account probing).
    return res.status(200).json({ deleted: true });
  } catch (e) {
    console.error('[delete-my-data] handler error:', e?.message);
    return res.status(500).json({ error: 'internal_error' });
  }
}
