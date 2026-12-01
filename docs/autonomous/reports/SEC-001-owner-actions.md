# SEC-001: the owner's two decisions (prepared 2026-11-23, nothing changed in Stripe or production)

> **⚠️ 2026-11-26: do not apply §1 before the webhook fix.** With Stripe API basil (pinned by stripe@18), `customer.subscription.updated` writes `expires_at = null`, which means lifetime access. See `SEC-001-safe-variant-2026-11-26.md` §0.

SEC-001 stays BLOCKED until the owner decides both items. The code part (checkout hardening, offline adversarial tests 19/19, two independent reviews) is done; see `docs/autonomous/evidence/SEC-001.md`.

## 1. Stripe webhook events (Stripe Dashboard, about 2 minutes; owner only)

**Why it matters:**
- `api/stripe-webhook.js` already handles `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted` and `invoice.payment_succeeded` (renewals).
- If the Stripe endpoint is not subscribed to them, cancellations and renewals never reach the `tokens` table.
- Access then depends only on the `expires_at` written at checkout, which is the current period end. If the subscription fetch fails, a +35-day fallback is used.
- So a cancelled customer keeps access until that date. A renewing customer loses access at period end unless `invoice.payment_succeeded` is delivered.
- PRODUCT_RELEASE_CHECKLIST §6 rates this **MARE** (high).

**Exact steps (live mode):**
1. Stripe Dashboard → top-right switch: **Live mode** (not Test mode).
2. **Developers → Webhooks** (Workbench → Webhooks in the new UI) → open the endpoint whose URL is `https://meal-planner.ro/api/stripe-webhook`.
3. **Events to send → Add events / Select events**. Make sure all of these are selected:
   - `checkout.session.completed` (should already be there)
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.payment_succeeded`
4. Save. The signing secret does **not** change, so `STRIPE_WEBHOOK_SECRET` on Vercel needs no update.
5. **Verify without spending money:**
   - On the endpoint page, use **Send test event** for `customer.subscription.updated`.
   - Expected result: HTTP 200 `{"received":true}` in the delivery log.
   - The test object's customer id matches no row, so no data changes.
6. **Optional, test mode:** repeat steps 2–5 on the test-mode endpoint, if one exists, to keep test and live in sync.

**Alternative:** accept the risk. Cancellation stays effective only at the stored period end, and renewals depend on `invoice.payment_succeeded`. Not recommended.

## 2. Durable (global) rate limiting

**Today:**
- `api/_lib/rateLimiter.js` keeps a per-instance, in-memory sliding window.
- Used by chat (20/h), coach (10/h), delete-my-data, event (120/min) and generate-pdf (free PDF limit).
- It resets on cold start and is not shared between warm instances.
- PRODUCT_RELEASE_CHECKLIST §6 rates it "small at the current scale".

| option | new vendor / cost | effort | consistency | notes |
|---|---|---|---|---|
| **A. Keep in-memory (accept)** | none | 0 | per instance | Enough while traffic is small. The AI endpoints are also gated by `requirePremium`, which bounds abuse to paying users. |
| **B. Supabase table + SQL function** | none (existing Supabase project); DB writes count toward the current plan | ~0.5–1 day: migration `api_requests(key, window_start, count)` + `rpc('rate_limit_hit', …)` doing an atomic upsert-and-check; a cleanup job | global | No new vendor and no new secret (uses the existing service role in `api/`). Adds about 1 DB round trip per limited call, and needs a migration on the production DB (owner approval). |
| **C. Upstash Redis (`@upstash/ratelimit`)** | new vendor + 2 secrets; free tier exists, verify current limits/pricing | ~0.5 day | global, low latency | The standard pattern on Vercel. Adds an npm dependency and an external service. |
| **D. Vercel Firewall / WAF rate-limit rules** | depends on the Vercel plan; verify | config only | per IP at the edge | Not per email. Good against bots, but does not replace per-user limits. |

**Recommendation:** **A now** (accept, document), and **B when traffic grows or before paid AI features scale**. B reuses existing infrastructure with no new vendor or cost. C only if latency or DB load becomes an issue. Nothing has been activated.

**Owner decision needed:** accept A (SEC-001 can then close with item 2 "accepted"), or choose B/C as a follow-up task (needs a production DB migration or a new vendor; explicit approval either way).
