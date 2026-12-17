// api/_lib/requirePremium.js
// Shared premium-access validator — NOT exposed as a route (Vercel ignores _lib/).
//
// Usage in any API handler:
//   import { requirePremium } from './_lib/requirePremium.js';
//   const email = await requirePremium(req, res);
//   if (!email) return; // requirePremium already sent 401 or 403
//
import { createClient } from '@supabase/supabase-js';
import { requestIdentity, premiumRowsOnly } from './verifiedIdentity.js';

// The Supabase client is created LAZILY, on the first premium check — not at
// import time. Importing this module must never throw: offline tooling (the
// PDF harness in scripts/pdf/ + tests/pdf/) imports api/generate-pdf.js, which
// imports this file, in an environment with no Supabase credentials. Before,
// createClient() ran at import and threw "supabaseUrl is required", taking the
// whole module graph down. Lazy creation changes nothing for production
// callers: the env is read on the first call instead of at cold start, and a
// missing/invalid env still FAILS CLOSED — isPremiumEmail() catches the throw
// and returns false; requirePremium() lets it propagate to the handler (500),
// exactly as an import-time failure did. There is no flag or env switch that
// grants premium.
let _supabase = null;
function getSupabase() {
  if (!_supabase) {
    _supabase = createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );
  }
  return _supabase;
}

/**
 * Validates that the request body contains an `email` with an active premium
 * subscription in the Supabase `tokens` table.
 *
 * On failure: sends 401 or 403 JSON response and returns null.
 * On success: returns the validated email string.
 *
 * @param {import('http').IncomingMessage} req
 * @param {import('http').ServerResponse} res
 * @returns {Promise<string|null>}
 */
export async function requirePremium(req, res) {
  // Lowercased so a subscriber who typed "John@Gmail.com" at checkout still
  // matches when they later verify as "john@gmail.com" — email addresses are
  // case-insensitive in practice and users don't remember what casing they
  // used. Every write path (stripe-webhook.js) normalizes the same way, so
  // stored rows and lookups always agree.
  //
  // AC-003 (C-lite): `Authorization: Bearer <session>` from /api/verify-access
  // → the VERIFIED email decides and the body email is ignored; a bad or
  // expired token is refused (401) without falling back to the body (fails
  // closed). No header → the legacy body-email path, unchanged.
  const identity = await requestIdentity(req);
  if (identity.mode === 'refused') {
    res.status(401).json({ error: 'Invalid or expired session. Verify your email again.' });
    return null;
  }
  const email = identity.mode === 'verified' ? identity.email : (req.body?.email?.trim().toLowerCase() || null);
  if (!email) {
    res.status(401).json({ error: 'Missing email. Premium access required.' });
    return null;
  }

  // Query all token rows for this email — do NOT use .single() (fails if 2+ rows)
  // '*' (not 'expires_at, tier'): works before and after migration V3-C1.
  const { data: allRows, error } = await getSupabase()
    .from('tokens')
    .select('*')
    .eq('email', email)
    .order('expires_at', { ascending: false });
  const rows = error ? null : premiumRowsOnly(allRows); // a Pro row never unlocks Premium

  if (error || !rows || rows.length === 0) {
    res.status(401).json({ error: 'No subscription found for this email.' });
    return null;
  }

  const now = Date.now();
  const hasActive = rows.some(row => {
    if (!row.expires_at) return true; // lifetime — no expiry set
    let exp = Number(row.expires_at);
    if (exp < 1e12) exp = exp * 1000; // convert seconds → milliseconds
    return exp > now;
  });

  if (!hasActive) {
    res.status(403).json({ error: 'Subscription expired. Please renew your plan.' });
    return null;
  }

  return email;
}

/**
 * Non-throwing premium check. Returns a boolean and NEVER writes a response —
 * for handlers that must degrade gracefully (e.g. serve a free preview)
 * instead of rejecting the request when the email isn't premium.
 *
 * Fails CLOSED: a missing email, missing/expired row, or any backend error
 * resolves to `false` (treated as non-premium), so a Supabase outage or
 * misconfiguration can never accidentally unlock premium content.
 *
 * @param {string|null|undefined} email
 * @returns {Promise<boolean>}
 */
export async function isPremiumEmail(email) {
  const e = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!e) return false;
  try {
    const { data: allRows, error } = await getSupabase()
      .from('tokens')
      .select('*')
      .eq('email', e)
      .order('expires_at', { ascending: false });
    const rows = error ? null : premiumRowsOnly(allRows); // a Pro row never unlocks Premium

    if (error || !rows || rows.length === 0) return false;

    const now = Date.now();
    return rows.some(row => {
      if (!row.expires_at) return true; // lifetime — no expiry set
      let exp = Number(row.expires_at);
      if (exp < 1e12) exp = exp * 1000; // seconds → milliseconds
      return exp > now;
    });
  } catch (_) {
    return false; // fail closed
  }
}
