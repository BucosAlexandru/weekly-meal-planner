// api/_lib/verifiedIdentity.js — NOT a route (Vercel ignores _lib/).
//
// AC-003 (C-lite, owner decision D1): Premium follows a VERIFIED email, not
// whatever email a browser types. The proof is a Supabase Auth session obtained
// through api/verify-access.js (one-time code sent to the mailbox). Handlers
// that receive `Authorization: Bearer <access token>` decide on the email that
// Supabase Auth returns for that token, and on nothing else.
//
// Rules:
//   - no Authorization header          → legacy path (caller decides; unchanged)
//   - "Bearer <token>" that Supabase Auth accepts → its user's email (lowercased)
//   - anything else (malformed, expired, forged, Auth unreachable) → refused;
//     the caller must NOT fall back to an email from the body (fails closed).
//
// The Auth client is a fresh, session-less instance per call: supabase-js would
// otherwise remember the user's session and send the user token to the database.
import { createClient } from '@supabase/supabase-js';

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

/**
 * @returns {undefined|null|string} undefined = no Authorization header at all;
 *   null = a header that is not a usable "Bearer <token>"; otherwise the token.
 */
export function bearerToken(req) {
  const h = req?.headers?.authorization ?? req?.headers?.Authorization;
  if (h === undefined || h === null || h === '') return undefined;
  const m = /^Bearer\s+([A-Za-z0-9._~+/=-]+)$/i.exec(String(h).trim());
  return m ? m[1] : null;
}

/** Email of the Supabase Auth user owning `token`, or null (never throws). */
export async function verifiedEmail(token) {
  if (!token) return null;
  try {
    const auth = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, NO_SESSION).auth;
    const { data, error } = await auth.getUser(token);
    const email = data?.user?.email;
    if (error || !email) return null;
    return String(email).trim().toLowerCase();
  } catch (_) {
    return null;
  }
}

/**
 * Resolve the identity of a request.
 * @returns {Promise<{ mode: 'legacy' } | { mode: 'verified', email: string } | { mode: 'refused' }>}
 */
export async function requestIdentity(req) {
  const token = bearerToken(req);
  if (token === undefined) return { mode: 'legacy' };
  const email = await verifiedEmail(token);
  return email ? { mode: 'verified', email } : { mode: 'refused' };
}

/** Same expiry semantics as check-access / requirePremium (ms or s, NULL = lifetime). */
/**
 * Owner decision 17.12.2026: the two subscriptions are SEPARATE scopes.
 * Premium (3 EUR) = household, allergens and everything not professional;
 * Pro = only the professional features. A Pro row (tier 'pro') therefore never
 * unlocks Premium. Rows without a tier (every row written before V3, and the
 * production table before migration V3-C1) are Premium, exactly as before.
 * Callers select '*' so this works whether or not the `tier` column exists.
 */
export function premiumRowsOnly(rows) {
  return (rows || []).filter(r => (r?.tier ?? 'premium') !== 'pro');
}

// V3-P3D (owner 24.12.2026, "Da, 30 de zile"): a Pro row with a payment
// outstanding (paid_until set by the webhook while Stripe retries) gives access
// at most 30 days past its paid end, whatever the Stripe retry settings. The
// same cap as public.pc_pastdue_cap() in the database. Only while Stripe says
// the payment is outstanding (past_due / unpaid): a trial also carries
// paid_until and is not capped. Premium rows: unchanged.
export const PRO_PASTDUE_CAP_MS = 30 * 864e5;
const OWING = new Set(['past_due', 'unpaid']);
export const toMs = v => { const n = Number(v); return n < 1e12 ? n * 1000 : n; };

export function accessFromRows(rows) {
  if (!rows || rows.length === 0) return { active: false, found: false, until: null };
  let maxExpiry = null;
  for (const row of rows) {
    if (!row.expires_at) return { active: true, found: true, until: null };
    let exp = toMs(row.expires_at);
    if (row.tier === 'pro' && OWING.has(row.subscription_status) && row.paid_until != null && Number.isFinite(Number(row.paid_until))) exp = Math.min(exp, toMs(row.paid_until) + PRO_PASTDUE_CAP_MS);
    if (maxExpiry === null || exp > maxExpiry) maxExpiry = exp;
  }
  return { active: maxExpiry > Date.now(), found: true, until: maxExpiry };
}
