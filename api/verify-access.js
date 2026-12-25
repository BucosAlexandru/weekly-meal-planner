// /api/verify-access.js
// AC-003 (C-lite, owner decision D1): recover Premium on any device by proving
// control of the purchase email with a one-time code — no new payment, nothing
// read from localStorage or the device.
//
// Flow (same Supabase Auth OTP mechanism as api/delete-my-data.js, GDPR-002):
//   1. POST { step: 'request', email }
//        → a one-time code is sent ONLY if that email has a `tokens` row (a
//          buyer). The answer is { sent: true } either way: no account probing,
//          no Auth user created for Free users or strangers, no wasted email
//          quota. Free users never need this: the Free planner has no account.
//   2. POST { step: 'confirm', email, code }
//        → verifyOtp proves the mailbox; only then the answer carries the
//          access status of THAT email and a Supabase session
//          { access_token, refresh_token, expires_at }. The client sends
//          `Authorization: Bearer <access_token>` to /api/check-access and to
//          premium APIs (api/_lib/verifiedIdentity.js); the body email is then
//          ignored.
//   1b. V3 (feature `accounts`): POST { step: 'request', email, purpose: 'account' }
//        → the code is sent to ANY valid address (account sign-in for Premium
//          and Pro alike). Same { sent: true } answer, same rate limits.
//   3. POST { step: 'refresh', refresh_token }
//        → a new session + the current access status of the session's email.
//
// Code expiry, single use and code length are enforced by Supabase Auth
// (project settings); this handler adds per-email / per-IP rate limits and
// never logs the plaintext email. Auth unreachable → 503, nothing granted.
// No new table, no migration, no new secret.
import { createClient } from '@supabase/supabase-js';
import { checkRateLimit } from './_lib/rateLimiter.js';
import { accessFromRows, premiumRowsOnly } from './_lib/verifiedIdentity.js';
import { featureOn } from './_lib/features.js';

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
// DB client: always the service key. The auth client is a fresh throw-away
// instance per call, because after verifyOtp a supabase-js client holds the
// USER's session and would send that token instead of the service key.
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, NO_SESSION);
const authClient = () => createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, NO_SESSION);

const HOUR = 60 * 60 * 1000;
const REQUEST_MAX = 3;      // codes per email per hour
const IP_REQUEST_MAX = 10;  // codes per client IP per hour
const CONFIRM_MAX = 5;      // code attempts per email per hour
const REFRESH_IP_MAX = 60;  // refreshes per client IP per hour
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_RE = /^\d{6,10}$/;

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

// No .single(): an email may have several rows (renewals, two tiers). '*': the
// `tier` column exists only after V3-C1. The access answer is about Premium
// only (premiumRowsOnly): a Pro row must never unlock it.
async function tokenRows(email) {
  return supabase.from('tokens').select('*').eq('email', email).order('expires_at', { ascending: false });
}

function sessionOut(session) {
  return { access_token: session.access_token, refresh_token: session.refresh_token, expires_at: session.expires_at ?? null };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }
  const body = req.body && typeof req.body === 'object' ? req.body : {};

  try {
    if (body.step === 'refresh') {
      if (limited(res, `va-refresh-ip:${clientIp(req)}`, REFRESH_IP_MAX)) return;
      const refreshToken = typeof body.refresh_token === 'string' ? body.refresh_token.trim() : '';
      if (!refreshToken) return res.status(400).json({ error: 'invalid_session' });
      const { data, error } = await authClient().auth.refreshSession({ refresh_token: refreshToken });
      const email = data?.user?.email ? String(data.user.email).trim().toLowerCase() : '';
      if (error || !data?.session || !email) return res.status(401).json({ error: 'invalid_session' });
      const { data: rows, error: dbError } = await tokenRows(email);
      if (dbError) {
        console.error('[verify-access] lookup error:', dbError.message);
        return res.status(500).json({ error: 'database_error' });
      }
      return res.status(200).json({ ...accessFromRows(premiumRowsOnly(rows)), verified: true, session: sessionOut(data.session) });
    }

    const email = String(body.email || '').trim().toLowerCase();
    if (!email || !EMAIL_RE.test(email)) return res.status(400).json({ error: 'invalid_email' });

    if (body.step === 'request') {
      if (limited(res, `va-req-ip:${clientIp(req)}`, IP_REQUEST_MAX)) return;
      if (limited(res, `va-req:${email}`, REQUEST_MAX)) return;
      const { data: rows, error: dbError } = await tokenRows(email);
      if (dbError) {
        console.error('[verify-access] lookup error:', dbError.message);
        return res.status(503).json({ error: 'verification_unavailable' });
      }
      // V3 accounts (feature `accounts`, off by default): everyone may sign in with a
      // code, buyer or not (owner, 12.12.2026). Without the switch: buyers only.
      const accountSignIn = body.purpose === 'account' && featureOn('accounts');
      if (!accountSignIn && (!rows || rows.length === 0)) return res.status(200).json({ sent: true }); // same answer, nothing sent
      const { error } = await authClient().auth.signInWithOtp({ email, options: { shouldCreateUser: true, data: { lang: emailLang(req, body) } } });
      if (error) {
        console.error('[verify-access] code not sent:', error.message);
        return res.status(503).json({ error: 'verification_unavailable' });
      }
      return res.status(200).json({ sent: true });
    }

    if (body.step !== 'confirm') return res.status(400).json({ error: 'invalid_step' });

    if (limited(res, `va-confirm:${email}`, CONFIRM_MAX)) return;
    const code = String(body.code || '').trim();
    if (!CODE_RE.test(code)) return res.status(400).json({ error: 'invalid_code' });
    const { data: auth, error: authError } = await authClient().auth.verifyOtp({ email, token: code, type: 'email' });
    const user = auth?.user;
    if (authError || !user || !auth?.session || String(user.email || '').toLowerCase() !== email) {
      return res.status(400).json({ error: 'invalid_code' });
    }
    const { data: rows, error: dbError } = await tokenRows(email);
    if (dbError) {
      console.error('[verify-access] lookup error:', dbError.message);
      return res.status(500).json({ error: 'database_error' });
    }
    return res.status(200).json({ ...accessFromRows(premiumRowsOnly(rows)), verified: true, session: sessionOut(auth.session) });
  } catch (e) {
    console.error('[verify-access] handler error:', e?.message);
    return res.status(500).json({ error: 'internal_error' });
  }
}
