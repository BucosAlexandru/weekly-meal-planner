// api/check-access.js
// Returns { active: boolean, found: boolean, until: number|null }
//
// 'found'  — false means no account at all (show "buy" CTA)
// 'active' — true means premium is valid right now
// 'until'  — highest expiry timestamp in milliseconds (null = lifetime)
//
// PRIVACY (SEC-003): the email travels in a POST JSON body, never in the URL.
// URLs end up in Vercel request logs, CDN logs, browser history and Referer
// headers; a body does not. `GET ?email=` is still answered for tabs that
// loaded the old app.js before a deploy (compat for one release, see
// docs/autonomous/reports/staged/RC-2026-11-27/SEC-003/README.md); the shipped client never
// sends it. `GET ?session_id=` (a Stripe id, not personal data) stays.
//
import { createClient } from '@supabase/supabase-js';
import { requestIdentity, accessFromRows, premiumRowsOnly } from './_lib/verifiedIdentity.js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  // AC-003 (C-lite): with `Authorization: Bearer <session>` from
  // /api/verify-access the answer is about the VERIFIED email only. Any email
  // or session_id in the request is ignored, and a bad/expired token is refused
  // without falling back to them (fails closed). Without the header the legacy
  // path below is unchanged (owner decision before it is switched off).
  const identity = await requestIdentity(req);
  if (identity.mode === 'refused') return res.status(401).json({ error: 'invalid_session' });
  if (identity.mode === 'verified') {
    const { data: vrows, error: verr } = await supabase
      .from('tokens')
      .select('*')
      .eq('email', identity.email)
      .order('expires_at', { ascending: false });
    if (verr) {
      console.error('[check-access] Supabase error:', verr.message);
      return res.status(500).json({ error: 'Database error' });
    }
    return res.status(200).json({ ...accessFromRows(premiumRowsOnly(vrows)), verified: true }); // Premium only: a Pro row never unlocks it
  }

  const input =req.method === 'POST' ? (req.body && typeof req.body === 'object' ? req.body : {}) : (req.query || {});
  let { email } = input;
  // Case-insensitive: a user who checked out as "John@Gmail.com" but later
  // types "john@gmail.com" (or vice versa) must still match. Every write
  // path (stripe-webhook.js) lowercases too, so stored rows always agree.
  if (typeof email === 'string') email = email.trim().toLowerCase() || undefined;
  const { session_id: sessionId } = input;

  // P1 (session_id propagation): right after Stripe redirects back, the buyer
  // has a session_id in the URL but has never typed their email ON THE SITE
  // (Stripe collected it). Resolve email from the Checkout Session so the
  // success page can auto-unlock instead of asking them to re-enter it.
  // Server-side only, read-only, and the entitlement check below still runs
  // against OUR tokens table — a forged session_id grants nothing.
  if (!email && sessionId && /^cs_(live|test)_[A-Za-z0-9]+$/.test(String(sessionId))) {
    try {
      const { default: Stripe } = await import('stripe');
      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
      const session = await stripe.checkout.sessions.retrieve(String(sessionId));
      const rawEmail = session?.customer_details?.email || session?.customer_email || null;
      email = rawEmail ? rawEmail.trim().toLowerCase() : null;
    } catch (e) {
      console.warn('[check-access] session_id lookup failed:', e.message);
    }
  }

  if (!email) return res.status(400).json({ error: 'Missing email' });

  // IMPORTANT: Do NOT use .single() here.
  // A user can have multiple rows (e.g. renewed subscription) and .single()
  // returns a PGRST116 error in that case, incorrectly blocking valid users.
  const { data: allRows, error } = await supabase
    .from('tokens')
    .select('*')
    .eq('email', email)
    .order('expires_at', { ascending: false });
  const rows = error ? null : premiumRowsOnly(allRows); // Premium only: a Pro row never unlocks it

  if (error) {
    console.error('[check-access] Supabase error:', error.message);
    return res.status(500).json({ error: 'Database error' });
  }

  // When the email was resolved from a Checkout Session, echo it back so the
  // client can store it for future restores (it never typed it on-site).
  const echoEmail = sessionId ? (email || undefined) : undefined;

  if (!rows || rows.length === 0) {
    return res.status(200).json({ active: false, found: false, until: null, email: echoEmail });
  }

  const now = Date.now();
  let maxExpiry = null;

  for (const row of rows) {
    // null/undefined expires_at = lifetime subscription
    if (!row.expires_at) {
      return res.status(200).json({ active: true, found: true, until: null, email: echoEmail });
    }
    let exp = Number(row.expires_at);
    if (exp < 1e12) exp = exp * 1000; // convert seconds → milliseconds
    if (maxExpiry === null || exp > maxExpiry) maxExpiry = exp;
  }

  return res.status(200).json({
    active: maxExpiry > now,
    found: true,
    until: maxExpiry,
    email: echoEmail
  });
}
