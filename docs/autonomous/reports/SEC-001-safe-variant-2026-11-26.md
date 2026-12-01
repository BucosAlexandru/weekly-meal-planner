# SEC-001: safe variant (2026-11-26). Prepared, NOT applied

Nothing changed in Stripe, Vercel, Supabase or production. `api/stripe-webhook.js` (live) is untouched. Everything below is in `reports/staged/SEC-001/`.

## 0. ⚠️ Correction to `SEC-001-owner-actions.md` §1: do NOT add the events yet

Offline tests found a **high** revenue defect that is still latent. Enabling the `customer.subscription.*` events today could activate it.

**Cause:**
- `package.json` pins `stripe@^18.3.0`, which pins Stripe API **`2025-06-30.basil`** (`node_modules/stripe/esm/apiVersion.js`).
- Since `2025-03-31.basil`, `current_period_start/end` live on the subscription **items**, not on the subscription. `invoice.subscription` has moved to `invoice.parent.subscription_details.subscription`.
- `api/stripe-webhook.js` reads only the old fields.
- `requirePremium.js` and `check-access.js` treat `expires_at = null` as **lifetime** and ignore `subscription_status`.

**What the live code does today (offline repro: `WEBHOOK_UNDER_TEST=api/stripe-webhook.js node --test …/stripe-webhook-basil.test.mjs` → 6 of 7 fail):**

| event / path | result with the basil shape | impact |
|---|---|---|
| `checkout.session.completed` (retrieve via SDK = basil) | `current_period_end` undefined → +35-day fallback | explains the production observation of 2026-07-10 (`stripe-webhook.js:96-104`) |
| `customer.subscription.created/updated` (when the endpoint sends basil) | `expires_at: null` | **lifetime access** from one subscription event, including when status is `past_due` |
| `invoice.payment_succeeded` (renewal) | `invoice.subscription` absent → no-op. On the old shape, retrieve (basil) → `new Date(NaN).toISOString()` throws → caught → nothing written | **paying subscribers lose access** after the 35-day fallback |
| `customer.subscription.deleted` | old shape: access until period end even after an immediate cancellation (refund/fraud) | minor revenue leak |

The event payloads use the **webhook endpoint's** API version, set in the Dashboard; I cannot see it.
- If the endpoint is on basil, adding the subscription events without the fix grants lifetime access on the first `updated`.
- If it is on an older version, the events work, but renewals still fail through the SDK.

## 1. Staged fix: `staged/SEC-001/api/stripe-webhook.js` (diff: `stripe-webhook.diff`)

- Reads the period from the items (basil) **and** from the subscription (legacy).
- **Never writes `expires_at: null` for a subscription.** With no period end, it keeps the stored value and logs an error.
- `unpaid` / `canceled` / `incomplete_expired` → revoke now. `incomplete` / `paused` → no extension. `past_due` → period end (Stripe retries).
- `deleted` → revoke now (`ended_at` or now).
- Insert path (no `tokens` row yet, e.g. `subscription.created` with status `incomplete` before checkout): a new row without a period end gets `expires_at = now`, never NULL (review-1 finding, medium).
- Renewal: the subscription comes from `invoice.subscription` or `invoice.parent.subscription_details.subscription`. The period comes **only from recurring subscription lines** (no prorations, no invoice items with custom periods); it falls back to the subscription in both shapes. No forced status. The update skips rows with status `canceled`, so a late invoice event cannot restore access. No null; no unguarded `toISOString()`.
- Signature verification, the raw body and `bodyParser:false` are unchanged.

**Tests (offline, placeholder keys, fetch stub that refuses any non-local URL):**
- `staged/SEC-001/tests/stripe-webhook-basil.test.mjs`: **9/9 on the staged file**, **1/9 on the live file**.
- `staged/SEC-001/tests/stripe-webhook-insert-path.test.mjs` (stub `https.request`, no network): **2/2 staged**, **0/2 live**.
- **Independent review 1: FAIL** (medium: the insert path could leave NULL; low: invoice lines and a forced status). All verified findings were fixed; review 2 below.
- The existing `tests/security`: 19/19.

**Not covered offline:** the checkout path calls `stripe.subscriptions.retrieve` over the network, so it is covered by code review only.

## 2. Safe order of operations (owner)

1. Approve unblocking SEC-001 and applying the staged webhook. The factory then runs it with gate and independent review; the task is risk=high, with an approve-run already recorded.
2. Deploy, after your separate approval.
3. Only then, in the Stripe Dashboard, add `customer.subscription.created/updated/deleted` and check `invoice.payment_succeeded` (steps in `SEC-001-owner-actions.md` §1). Check that "Send test event" returns 200.
4. Optional and recommended: in Supabase, find the rows that `customer.subscription.*` may already have set to null. This is read-only, in the SQL editor:
   `select id, email, subscription_status, expires_at from tokens where stripe_subscription_id is not null and expires_at is null;`
   Any row returned is a subscription with lifetime access by mistake.

## 3. Durable rate limiting: recommendation B, on the existing Supabase

| file | what it does |
|---|---|
| `staged/SEC-001/supabase/rate_limit.sql` | `api_rate_limits` table (RLS on, no policies), `rate_limit_hit(key, limit, window)` function with an atomic upsert, `security definer` with `search_path = ''` and qualified names, ~1% cleanup, execute rights for `service_role` only, rollback included. Fixed window (up to 2× at the boundary, accepted) |
| `staged/SEC-001/api/_lib/rateLimiterDurable.js` | in-memory limiter as the first line → Supabase RPC. Keys are HMAC-hashed (`ANALYTICS_HASH_SALT`, domain-separated, so they cannot be linked to analytics), so no email is stored. Without a salt it works from memory only. Falls back to the in-memory limit on error or timeout (800 ms) |
| `staged/SEC-001/tests/rate-limiter-durable.test.mjs` | **4/4 offline**: global counter, hashed key, DB down → in-memory, slow DB → timeout |

**Cost:** no new vendor, secret or service; roughly 1 DB round trip per limited call.

**Not verified:** the SQL against a real Postgres (none exists locally; no installs).

**To apply:**
- run the migration on a non-production Supabase branch or project first;
- the 5 call sites (chat, coach, delete-my-data, event, generate-pdf) change from `checkRateLimit` to `await checkRateLimitDurable`;
- the migration needs your approval.

**Recommendation:** close item 2 of SEC-001 as **A (accepted for launch)** and run B as a follow-up task before paid AI traffic grows. The webhook defect in §0 is the priority, not the rate limit.

## 4. Accepted residual risks (pre-existing in the live file; not regressions)

These need product/Stripe configuration decisions, not code:
- `past_due` extends to the new period end. If the Stripe dunning setting is "leave past_due", access continues without payment. **Recommended:** Stripe → Billing → Subscriptions → *Manage failed payments* → "cancel the subscription" or "mark as unpaid" after the retries.
- Stripe does not guarantee event order: a stale `updated(active)` after `deleted` restores access until the period end.
- The `tokens` row is keyed on `stripe_customer_id`: 2 subscriptions for the same customer overwrite each other.
- `pause_collection` keeps status `active`.
- `checkout.session.completed` writes "active" even when `payment_status` is `unpaid` (asynchronous methods; only relevant if they are enabled).
