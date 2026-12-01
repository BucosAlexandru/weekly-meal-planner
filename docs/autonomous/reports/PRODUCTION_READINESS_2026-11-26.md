# Production readiness: V2 commercial (prepared 2026-11-26, NOT executed)

Everything below is for the owner to run, in this order, after the integration path (SB-14) is chosen. Nothing here was run against Stripe, Vercel, Supabase or production.

## A. Stripe Dashboard checklist + webhook tests

**Before any Dashboard change:** SEC-001 (basil fix) and SEC-002 (event order) must be **deployed**. Without SEC-002, a late event can still restore access after a cancellation.

### A1. Configuration (live mode; repeat in test mode)

| # | where | what | expected |
|---|---|---|---|
| 1 | Developers → Webhooks → endpoint `https://meal-planner.ro/api/stripe-webhook` | Note its **API version** (read-only) | basil (`2025-03-31.basil` or later) or older; the code handles both since SEC-001 |
| 2 | same → Events | Select: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_succeeded`, **`invoice.payment_failed`** (new in SEC-002) | 6 events |
| 3 | same | The signing secret does not change, so `STRIPE_WEBHOOK_SECRET` stays as is | — |
| 4 | Settings → Billing → Subscriptions and emails → *Manage failed payments* | After the last retry: **cancel the subscription** (recommended) or **mark as unpaid**. Never "leave past due" | Access ends when the retries end |
| 5 | Settings → Billing → Customer portal | Cancellation: "at the end of the billing period" (recommended) | Paid access is kept until the period end |
| 6 | Developers → API keys | `STRIPE_SECRET_KEY` on Vercel = the LIVE secret key (prefix `sk_` + `live_`); it never appears in the repo (CI checks this) | — |

### A2. Webhook tests in **test mode** (test keys, against a Vercel **preview**, not production)

With the Stripe CLI on your own machine:
1. `stripe listen --forward-to https://<preview>.vercel.app/api/stripe-webhook`
2. Set the preview's `STRIPE_WEBHOOK_SECRET` to the `whsec_…` printed by `listen`.

| test | command / action | expected in Supabase (a test project, or `tokens` on the preview) |
|---|---|---|
| T1 signature | `curl -X POST <preview>/api/stripe-webhook -d '{}'` | 400 |
| T2 purchase | Checkout on the preview with card `4242 4242 4242 4242` | row `active`, `expires_at` = period end (not null, not +35 days) |
| T3 3-D Secure | card `4000 0027 6000 3184`, then refuse the authentication | no access (status `incomplete` / `incomplete_expired`) |
| T4 renewal | Billing → **Test clocks**: a customer + subscription on a clock; advance 1 month | `invoice.payment_succeeded` → `expires_at` moves to the new period |
| T5 failed payment | on the test clock: card `4000 0000 0000 0341` (attaches, then fails); advance | `past_due` with access kept; after the retries → `canceled`/`unpaid`, access revoked |
| T6 immediate cancel | Dashboard → subscription → Cancel → *immediately* | access revoked now |
| T7 cancel at period end | Customer portal → cancel | access kept until the period end, then revoked |
| T8 late event | Dashboard → Webhooks → endpoint → an old `customer.subscription.updated` event → **Resend** after T6 | access stays revoked (SEC-002) |
| T9 duplicate | Resend `checkout.session.completed` after T6 | access stays revoked |
| T10 re-subscribe | a new Checkout for the same customer after T6 | access again, row tied to the new subscription; resending events from the old one changes nothing |

### A3. After deploy (production, read-only)

- Webhooks → endpoint → "Send test event" `customer.subscription.updated` → 200.
- Supabase SQL editor, read-only: `select id, email, subscription_status, expires_at from tokens where stripe_subscription_id is not null and expires_at is null;`
  Every row returned is a subscription granted lifetime by mistake (the pre-SEC-001 bug). Correct them only after a manual decision.

## B. Arabic PDF on Linux

- The kit is ready in `reports/staged/PDF-002-linux/` (details in `PDF-002-linux-and-unicode-2026-11-26.md`).
- On a Linux machine you already have: `npm ci`, then `bash docs/autonomous/reports/staged/PDF-002-linux/run-linux-check.sh /tmp/pdf002-linux`.
  - **PASS** = only DejaVu embedded, ≥ 461/466 words, 14/14 names, RTL, 0 overlaps.
  - Then look at the PNGs in `/tmp/pdf002-linux`.
- Alternative: GitHub Actions with the staged workflow (manual trigger, ubuntu-24.04).
- Arabic PDF in production also needs Chromium on Vercel (`@sparticuz/chromium`, a new dependency) and `scripts/pdf/fonts/**` in `vercel.json`. **Until then, the 422 guard stays**; the launch does not depend on it.

## C. Final testing on mobile devices (MOB-001)

**Devices:**
- iPhone (iOS 17+ Safari);
- Android (Chrome);
- a tablet;
- desktop Safari, Firefox and Edge;
- 1 physical print.

**Locales:** at least ro, en, ar (RTL), de (long names), hi.

| # | check (PLANNER_RESPONSIVE_SPEC §8) | ro | en | ar | de | hi |
|---|---|---|---|---|---|---|
| 1 | < 700 px: 1 column; ≥ 700 px: 2 columns; long names do not break the card at 320 px | | | | | |
| 2 | Picker = bottom sheet; search focused; **the iOS keyboard does not cover the results** | | | | | |
| 3 | Touch targets ≥ 44 px; nothing depends on hover | | | | | |
| 4 | 🎲 / ✕ / picker work; cost, list and PDF recalculate immediately | | | | | |
| 5 | RTL (ar): actions on the correct side | | | | | |
| 6 | Free PDF (2 days) downloads and opens on the phone; premium PDF (7 days) with a test account | | | | | |
| 7 | Stripe Checkout on the phone (preview, test card) → returns to the site with premium active | | | | | |
| 8 | "Manage subscription" opens the portal | | | | | |
| 9 | Physical print of the PDF: legible, the shopping-list boxes print | | | | | |
| 10 | 5 people (≥ 2 unknown), on their own phones, with no explanation: use 🎲/✕/picker; 4/5 answer "yes" to the trust question | | | | | |

Record the results per device in `docs/autonomous/reports/MOB-001-results.md`; that is MOB-001's acceptance criterion.

## D. GDPR and data deletion: verification (from GDPR-001 + the current code)

| # | requirement | current state | needed before commercial launch | owner |
|---|---|---|---|---|
| G1 | **Privacy policy** (Art. 13): controller, purposes, legal bases, recipients (Stripe, Supabase, Vercel, OpenAI, Google Fonts, jsDelivr), transfers outside the EU, retention, rights | **missing**: no privacy page in `public/` | text (I can draft it from GDPR-001 for legal review), linked in the footer in all 14 languages | you + legal |
| G2 | **Terms / subscription terms** (EU consumer law: withdrawal right for digital content, auto-renewal, cancellation) | **missing** | text; at checkout, a reference to the terms and to waiving withdrawal for immediately delivered digital content | you + legal |
| G3 | **Self-service deletion** (Art. 17) | `api/delete-my-data.js` exists. It refuses while a subscription is active, has a rate limit and logs the attempt, **but there is no UI caller** (0 references in `public/`), so users cannot use it | button + email confirmation before deletion (SB-12); GDPR-002 | you (decision), then the factory |
| G4 | Deletion confirmation by email | no transactional email (nodemailer unconfigured) | provider decision: **Supabase Auth email** (no new vendor) or Resend/Postmark | you |
| G5 | Retention | `tokens` indefinitely; `events` indefinitely; Vercel logs per plan | e.g. `tokens` deleted 24 months after expiry; analytics 13 months; accounting stays with Stripe | you + legal |
| G6 | **Email in the URL** (`GET /api/check-access?email=…`, S13) → ends up in Vercel logs | present | move it into the POST body (a small change in app.js + check-access) | factory, after approval |
| G7 | Email in plain text in logs (`checkout.session.completed → email=…`, S12) | present | log `hashEmail(email)` instead of the email | factory (in SEC-002 or separately) |
| G8 | Google Fonts / jsDelivr load from third-party hosts (the visitor's IP reaches Google; EU case law) | present (S17) | **self-host** fonts and libraries, or consent | factory, after approval |
| G9 | Chat/coach send free text, possibly health data, to OpenAI (S9) | endpoints without UI | **remove them** (PR-002) or a DPA + consent | you |
| G10 | Cookies / analytics | no cookies; pseudonymous `anon_id` in localStorage | state it in the policy; no banner needed if there are no non-essential cookies (to be confirmed by legal) | legal |
| G11 | Subprocessor DPAs | Stripe, Supabase, Vercel have standard DPAs; check region (Supabase EU?) | accept the DPAs, check the Supabase project's region | you |

**Deletion test (on a preview, test data):**
1. inactive email → 200 `deleted`; rows gone from `tokens` and `events`, only the audit row remains;
2. active subscription → 409;
3. 6 requests in an hour → 429;
4. unknown email → 200 `hadData:false` (no enumeration).

## E. Exact list of changes for the commercial version

**Blocking (security / revenue / legal):**
1. **SEC-002**: apply (`api/stripe-webhook.js` + `tests/security/**`). Staged and reviewed. Needs: `sync`, `grant`, `approve-run`, batch.
2. **QA-006**: `tests/ci/security-suite-wired.test.mjs`. Needs: `sync`, batch.
3. **Integration into `main`** of all the uncommitted factory work (SB-14). Without it, none of SEC-001/002, PL-006/008/009, SF-007 or QA-005/006 reaches production. Your choice: review the diff, commit, push.
4. **Deploy**, then the Stripe configuration (A1) and the tests (A2/A3).
5. **G1 + G2 + G3/G4**: privacy policy, terms, deletion with confirmation (GDPR-002, SB-12).

**Strongly recommended before launch:**
- 6. **PR-002**: remove `api/chat.js` / `api/coach.js` (no UI; sends data to OpenAI; cost).
- 7. **G6/G7/G8**: email out of URL and logs; fonts/libraries self-hosted.
- 8. **MOB-001**: real devices (section C).
- 9. **SF-008**: budget_010 name without "vegan" (staged).

**Can come after launch:**
- 10. Arabic PDF in production (B + server Chromium);
- 11. Durable rate limiting B (staged);
- 12. Evidence-gated features (SB-06…SB-11, SB-15);
- 13. Untranslated "6 large" quantities; picker twin.
