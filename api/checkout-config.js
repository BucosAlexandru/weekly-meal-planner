// api/checkout-config.js
// PAY-001 (plan OP-14) — tells the Pay button which Stripe price to use, so the
// client carries no price id of its own. The answer is the first entry of the
// SAME allowlist create-checkout-session.js enforces (allowedPriceIds), so the
// two can never disagree:
//   • Production: STRIPE_ALLOWED_PRICE_IDS unset → DEFAULT_PRICE_IDS (the live price).
//   • Preview:    STRIPE_ALLOWED_PRICE_IDS = the Stripe test price → test checkout.
// A price id is public (it is visible in every Checkout URL); nothing secret is
// returned. GET only; not cached, so a changed env is picked up immediately.
import { allowedPriceIds } from './create-checkout-session.js';

export function createConfigHandler({ env = process.env } = {}) {
  return function handler(req, res) {
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return res.status(405).end('Method Not Allowed');
    }
    const [priceId] = [...allowedPriceIds(env)];
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ priceId });
  };
}

export default function handler(req, res) {
  return createConfigHandler()(req, res);
}
