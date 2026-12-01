// SEC-002 repro (offline): late / duplicate / out-of-order Stripe events against
// a webhook under test (default: the live api/stripe-webhook.js).
import { Readable } from 'node:stream';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const ROOT = 'C:/meal-planner/weekly-meal-planner-factory';
const { fakeTokens, fakeStripe } = await import(pathToFileURL(ROOT + '/docs/autonomous/reports/staged/SEC-002/tests/_lib/offline-backends.mjs').href);
const db = fakeTokens(), st = fakeStripe();
const WHSEC = 'whsec_offline_test_placeholder';
Object.assign(process.env, { STRIPE_SECRET_KEY: 'sk_test_offline_placeholder', STRIPE_WEBHOOK_SECRET: WHSEC, SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: 'offline' });
const { default: Stripe } = await import(pathToFileURL(ROOT + '/node_modules/stripe/esm/stripe.esm.node.js').href);
const target = path.resolve(ROOT, process.env.WEBHOOK_UNDER_TEST || 'api/stripe-webhook.js');
const { default: handler } = await import(pathToFileURL(target).href);
const stripe = new Stripe('sk_test_offline_placeholder');
let n = 0;
async function send(type, obj) {
  const payload = JSON.stringify({ id: 'evt_' + (++n), object: 'event', type, created: Math.floor(Date.now() / 1000), data: { object: obj } });
  const sig = stripe.webhooks.generateTestHeaderString({ payload, secret: WHSEC });
  const r = Readable.from([Buffer.from(payload)]); r.method = 'POST'; r.headers = { 'stripe-signature': sig };
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json() { return this; }, send() { return this; }, end() { return this; }, setHeader() {} };
  const l = console.log, w = console.warn, e = console.error; console.log = console.warn = console.error = () => {};
  try { await handler(r, res); } finally { console.log = l; console.warn = w; console.error = e; }
  return res.statusCode;
}
const now = Math.floor(Date.now() / 1000), END = now + 30 * 86400;
const sub = (status, extra = {}) => ({ id: 'sub_1', object: 'subscription', customer: 'cus_1', status, cancel_at_period_end: false,
  items: { data: [{ id: 'si_1', current_period_start: now, current_period_end: END, price: { id: 'price_1', product: 'prod_1' } }] }, ...extra });
st.customers.set('cus_1', { id: 'cus_1', object: 'customer', email: 'buyer@example.com' });
const active = (r) => r && (r.expires_at == null || Number(r.expires_at) > Date.now());

// 1. buy
st.subs.set('sub_1', sub('active'));
await send('checkout.session.completed', { id: 'cs_1', object: 'checkout.session', customer: 'cus_1', subscription: 'sub_1', customer_email: 'buyer@example.com', payment_status: 'paid' });
console.log('after checkout        active =', active(db.row('cus_1')), db.row('cus_1')?.subscription_status);
// 2. immediate cancel (refund / dashboard "cancel now")
st.subs.set('sub_1', sub('canceled', { ended_at: now, canceled_at: now }));
await send('customer.subscription.deleted', sub('canceled', { ended_at: now, canceled_at: now }));
console.log('after deleted         active =', active(db.row('cus_1')), db.row('cus_1')?.subscription_status);
// 3. a stale customer.subscription.updated(active) delivered late (Stripe retry)
await send('customer.subscription.updated', sub('active'));
console.log('after LATE updated    active =', active(db.row('cus_1')), db.row('cus_1')?.subscription_status, '  <-- must be false');
// 4. re-run deleted, then a duplicate of the original checkout event
await send('customer.subscription.deleted', sub('canceled', { ended_at: now }));
await send('checkout.session.completed', { id: 'cs_1', object: 'checkout.session', customer: 'cus_1', subscription: 'sub_1', customer_email: 'buyer@example.com', payment_status: 'paid' });
console.log('after DUP checkout    active =', active(db.row('cus_1')), db.row('cus_1')?.subscription_status, '  <-- must be false');
