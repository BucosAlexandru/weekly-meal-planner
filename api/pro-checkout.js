// /api/pro-checkout.js
// V3 Pro subscription (owner, 12.12.2026: a separate tier for professionals,
// about 10 EUR, paid ONLY after the owner verified the professional).
// Behind the `pro` feature switch (api/_lib/features.js): off → 404.
//
// POST (Authorization: Bearer <session from api/verify-access.js>)
//   { locale? } → { url } of a Stripe Checkout for the Pro price.
// Refused unless ALL hold, decided on the server:
//   - the session is valid (Supabase Auth) — the email comes from it, never
//     from the body;
//   - the account is a Pro whose professional profile is `verified`
//     (read with the user's own token, so RLS applies);
//   - no Pro access is active already (no double subscription);
//   - STRIPE_PRICE_PRO is configured (a Stripe TEST price on Preview; the
//     owner creates it — this code never creates prices).
// The checkout carries metadata tier=pro and user_id; stripe-webhook.js marks
// rows of the Pro price as tier 'pro' (see proPriceId there).
// The Stripe client is lazy and injectable for offline tests (createProCheckout).
import Stripe from 'stripe';
import { createClient } from '@supabase/supabase-js';
import { bearerToken, accessFromRows } from './_lib/verifiedIdentity.js';
const toMsTs = v => { const n = Number(v); return n < 1e12 ? n * 1000 : n; };
import { featureOn } from './_lib/features.js';
import { trustedOrigin } from './create-checkout-session.js';
import { checkRateLimit } from './_lib/rateLimiter.js';
import { loadAllows } from './_lib/proOccupations.js';

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const STRIPE_LOCALES = new Set(['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'tr', 'it', 'ko', 'auto']);
const PRICE_RE = /^price_[A-Za-z0-9]{8,}$/;
// The site's 14 home pages (/ro/, /en/, …): the buyer comes back to the page in
// their own language, not to / (which picks a language from the browser).
const HOME_LANGS = new Set(['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko']);
export function returnHome(origin, body) {
  const lang = [body?.lang, body?.locale].find(v => typeof v === 'string' && HOME_LANGS.has(v));
  return lang ? `${origin}/${lang}/` : `${origin}/`;
}
const SITE = 'https://meal-planner.ro';

export function proPriceId(env = process.env) {
  const p = String(env.STRIPE_PRICE_PRO || '').trim();
  return PRICE_RE.test(p) ? p : null;
}

export function createProCheckout({ stripe, env = process.env, supabaseUrl = env.SUPABASE_URL, serviceKey = env.SUPABASE_SERVICE_ROLE_KEY } = {}) {
  const service = () => createClient(supabaseUrl, serviceKey, NO_SESSION);
  const asUser = token => createClient(supabaseUrl, serviceKey, { ...NO_SESSION, global: { headers: { Authorization: `Bearer ${token}` } } });

  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (!featureOn('accounts', env) || !featureOn('pro', env)) return res.status(404).json({ error: 'not_enabled' });
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'method_not_allowed' }); }
    const token = bearerToken(req);
    if (!token) return res.status(401).json({ error: 'invalid_session' });
    try {
      const { data, error } = await service().auth.getUser(token);
      const user = data?.user;
      if (error || !user?.id || !user?.email) return res.status(401).json({ error: 'invalid_session' });
      const email = String(user.email).trim().toLowerCase();

      const { allowed, retryAfterSec } = checkRateLimit(`pro-checkout:${user.id}`, 10, 60 * 60 * 1000);
      if (!allowed) { res.setHeader('Retry-After', String(retryAfterSec)); return res.status(429).json({ error: 'rate_limited', retryAfterSec }); }

      const price = proPriceId(env);
      if (!price) { console.error('[pro-checkout] STRIPE_PRICE_PRO missing or malformed'); return res.status(503).json({ error: 'pro_price_missing' }); }

      const db = asUser(token);
      const { data: profile, error: pErr } = await db.from('profiles').select('kind').eq('user_id', user.id).maybeSingle();
      if (pErr) return res.status(503).json({ error: 'unavailable' });
      if (profile?.kind !== 'pro') return res.status(403).json({ error: 'not_pro' });
      const { data: pro, error: rErr } = await db.from('professional_profiles').select('status').eq('user_id', user.id).maybeSingle();
      if (rErr) return res.status(503).json({ error: 'unavailable' });
      if (pro?.status !== 'verified') return res.status(403).json({ error: 'not_verified' });
      // V3-P2: nobody pays before at least one occupation is verified and usable
      if (featureOn('occupations', env) && !(await loadAllows(service(), user.id)).length) return res.status(403).json({ error: 'occupations_not_verified' });

      // No .single() on tokens: several rows per account are normal. V3-P3B:
      // Pro rows are this ACCOUNT's (tokens.user_id), not the address's.
      // '*': paid_until / subscription_status (V3-P3C) work before and after those migrations.
      const { data: rows, error: tErr } = await service().from('tokens').select('*').eq('user_id', user.id).eq('tier', 'pro').order('expires_at', { ascending: false });
      if (tErr) return res.status(503).json({ error: 'unavailable' });
      const own = (rows || []).filter(r => r.tier === 'pro');
      if (accessFromRows(own).active) return res.status(409).json({ error: 'already_active' });
      // V3-P3D: past the 30-day cap the access is off, but Stripe may still be
      // retrying the old subscription. A second subscription would charge twice
      // once that invoice is paid: the outstanding invoice is paid instead (portal).
      if (own.some(r => ['past_due', 'unpaid'].includes(r.subscription_status) && r.expires_at && toMsTs(r.expires_at) > Date.now())) {
        return res.status(409).json({ error: 'payment_outstanding' });
      }

      const origin = trustedOrigin(req.headers?.origin, env) || SITE;
      const locale = typeof req.body?.locale === 'string' && STRIPE_LOCALES.has(req.body.locale) ? req.body.locale : 'auto';
      const home = returnHome(origin, req.body);
      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        locale,
        customer_email: email,
        line_items: [{ price, quantity: 1 }],
        metadata: { tier: 'pro', user_id: user.id },
        subscription_data: { metadata: { tier: 'pro', user_id: user.id } },
        success_url: `${home}?pro=success&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${home}?pro=canceled`,
      });
      return res.status(200).json({ url: session.url });
    } catch (e) {
      if (e?.status === 503) return res.status(503).json({ error: 'unavailable' });
      console.error('[pro-checkout] error:', e?.message);
      return res.status(500).json({ error: 'internal_error' });
    }
  };
}

let _stripe = null;
export default function handler(req, res) {
  if (!_stripe) _stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  return createProCheckout({ stripe: _stripe })(req, res);
}
