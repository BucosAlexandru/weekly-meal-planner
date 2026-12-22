// api/create-portal-session.js — SECURITY HOTFIX (Stripe customer portal).
//
// The previous version opened the Stripe billing portal for ANY email or
// customerId sent in the request body, with no proof that the caller owns
// it: anyone who knew a subscriber's email could see their billing details
// and cancel their subscription. The site cannot confirm an email address on
// its own, so the portal is now reached only through Stripe's hosted
// customer-portal login link: Stripe e-mails the customer a one-time code
// before showing anything. The link is created in the Stripe Dashboard
// (Settings → Billing → Customer portal → login link) and given to the site
// as the STRIPE_PORTAL_LOGIN_URL environment variable. Until it is set, this
// endpoint refuses with 503. Nothing from the request is used: no email
// lookup, no customerId, no client-chosen return URL (no open redirect).
const LOGIN_RE = /^https:\/\/billing\.stripe\.com\/p\/login\/[A-Za-z0-9_-]+$/;

export default function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).end('Method Not Allowed');
  }
  res.setHeader('Cache-Control', 'no-store');
  const login = String(process.env.STRIPE_PORTAL_LOGIN_URL || '').trim();
  // A Sandbox (test-mode) login link must never be served by the live site.
  const testLinkInProd = process.env.VERCEL_ENV === 'production' && login.includes('/p/login/test_');
  if (!LOGIN_RE.test(login) || testLinkInProd) {
    return res.status(503).json({ error: 'portal_unavailable' });
  }
  return res.status(200).json({ url: login });
}
