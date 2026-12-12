// api/create-checkout-session.js
import Stripe from 'stripe';

// SEC-001 — the request body is untrusted. Only these values are accepted:
//   • priceId: must be on the allowlist (env STRIPE_ALLOWED_PRICE_IDS, comma-
//     separated; defaults to the one price the site sells). A client-chosen
//     price could otherwise start a checkout for any price on the account.
//   • successUrl / cancelUrl: only URLs on the request's trusted origin;
//     anything else falls back to the default — no open redirect after payment.
//     Trusted (trustedOrigin): the site's own origins always; on a Vercel
//     preview only THIS deployment's own URLs (env VERCEL_URL / VERCEL_BRANCH_URL,
//     set by Vercel — never a name pattern, which another Vercel project could
//     match); localhost only when not running on Vercel. The Origin header is
//     caller-controlled, so nothing broader is trusted.
//   • customerId: used only if it is a well-formed Stripe id AND that customer's
//     email matches the email in the request; otherwise ignored (the checkout
//     uses customer_email), so a checkout cannot be bound to someone else's customer.
//   • errors: internal details are logged, never returned to the client.
// The Stripe client is created lazily (importing this module never needs a key)
// and is injectable for offline tests (createHandler).
export const DEFAULT_PRICE_IDS = Object.freeze(['price_1RvvfCH2AzHMl4LgJDB1QS8O']);
const SITE_ORIGINS = ['https://meal-planner.ro', 'https://www.meal-planner.ro'];
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

export function allowedPriceIds(env = process.env) {
  const list = String(env.STRIPE_ALLOWED_PRICE_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
  return new Set(list.length ? list : DEFAULT_PRICE_IDS);
}

export function trustedOrigin(origin, env = process.env) {
  if (typeof origin !== 'string') return null;
  if (SITE_ORIGINS.includes(origin)) return origin;
  if (env.VERCEL_ENV === 'preview') {
    const own = [env.VERCEL_URL, env.VERCEL_BRANCH_URL]
      .filter(h => typeof h === 'string' && h).map(h => `https://${h.toLowerCase()}`);
    return own.includes(origin) ? origin : null;
  }
  if (!env.VERCEL_ENV && !env.VERCEL && LOCAL_ORIGIN.test(origin)) return origin; // local dev only
  return null;
}

// A redirect URL is accepted only if it points at the trusted origin of this request.
export function safeRedirect(url, origin, fallback) {
  if (typeof url !== 'string' || !url) return fallback;
  try {
    const u = new URL(url);
    if (!origin || u.origin !== origin) return fallback;
    return u.toString().replace(/%7BCHECKOUT_SESSION_ID%7D/g, '{CHECKOUT_SESSION_ID}');
  } catch { return fallback; }
}

export async function verifiedCustomer(stripe, customerId, email) {
  if (typeof customerId !== 'string' || !/^cus_[A-Za-z0-9]{6,}$/.test(customerId)) return null;
  if (typeof email !== 'string' || !email.trim()) return null;
  try {
    const c = await stripe.customers.retrieve(customerId);
    if (!c || c.deleted) return null;
    return (c.email || '').trim().toLowerCase() === email.trim().toLowerCase() ? customerId : null;
  } catch { return null; }
}

// Stripe Checkout locale — whitelist against the locales Stripe actually
// supports from our 14 (hi is not supported → 'auto'). Without this the
// checkout rendered in a language unrelated to the page the buyer came
// from (observed: RO chrome for an EN visitor — trust killer at the most
// sensitive step). See docs/ai/REAL_PAYMENT_VALIDATION.md F4.
const STRIPE_LOCALES = new Set(['ro','en','es','fr','de','pt','ru','ar','zh','ja','tr','it','ko','auto']);

export function createHandler({ stripe, env = process.env }) {
  return async function handler(req, res) {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).end('Method Not Allowed');
    }
    try {
      const { email, priceId, customerId, successUrl, cancelUrl, anonId, locale } = req.body || {};
      if (!priceId) return res.status(400).json({ error: 'Missing priceId' });
      if (!allowedPriceIds(env).has(priceId)) return res.status(400).json({ error: 'Unknown priceId' });
      // V3 Pro: the Pro price is sold ONLY through api/pro-checkout.js (verified
      // professionals). Even if someone adds it to the allowlist by mistake,
      // this generic checkout refuses it.
      if (env.STRIPE_PRICE_PRO && priceId === String(env.STRIPE_PRICE_PRO).trim()) return res.status(400).json({ error: 'Unknown priceId' });

      const origin = trustedOrigin(req.headers?.origin, env) || SITE_ORIGINS[0];
      const safeLocale = (typeof locale === 'string' && STRIPE_LOCALES.has(locale)) ? locale : 'auto';
      const customer = await verifiedCustomer(stripe, customerId, email);

      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        locale: safeLocale,
        customer: customer || undefined,
        customer_email: customer ? undefined : (typeof email === 'string' && email ? email : undefined),
        line_items: [{ price: priceId, quantity: 1 }],
        // Pseudonymous funnel id (random UUID, no PII) so stripe-webhook.js can
        // join subscription_active back to the anonymous client funnel. Stripe
        // caps client_reference_id at 200 chars; omit when absent.
        client_reference_id: (typeof anonId === 'string' && anonId) ? anonId.slice(0, 200) : undefined,
        success_url: safeRedirect(successUrl, origin, `${origin}/?success=true&session_id={CHECKOUT_SESSION_ID}`),
        cancel_url: safeRedirect(cancelUrl, origin, `${origin}/?canceled=true`),
      });

      return res.status(200).json({ url: session.url, id: session.id });
    } catch (err) {
      console.error('create-checkout-session error:', err);
      return res.status(500).json({ error: 'Checkout could not be started. Please try again.' });
    }
  };
}

let _stripe = null;
export default function handler(req, res) {
  if (!_stripe) _stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  return createHandler({ stripe: _stripe })(req, res);
}
