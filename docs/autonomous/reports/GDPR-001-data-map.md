# GDPR-001 — Personal-data map (as implemented, 2026-11-22)

Input for owner decision **SB-12** (privacy, retention, deletion). Built only from the code in this repository (branch `factory/v3`). No production system, database, log or Stripe account was opened. "Retention as implemented" means what the code does. Nothing here is a legal opinion: whether the current state is compliant is the owner's call.

Legend: **P** = personal data (identifies a person directly), **PS** = pseudonymous (linkable to a person with extra data), **T** = technical/non-personal.

## Data inventory

### Server side (Supabase, Stripe, OpenAI, Vercel)

| # | Datum | Class | Where (file:line / table) | Purpose | Retention as implemented | Deletion path |
|---|---|---|---|---|---|---|
| S1 | `email` (plaintext, lower-cased) | P | Supabase `tokens.email` — written `api/stripe-webhook.js:140-146` (insert), merged `:125-134`, upserted `:211`; read `api/check-access.js:47`, `api/_lib/requirePremium.js:58,101`, `api/create-portal-session.js:35`, `api/generate-token.js:35`, `api/check-token.js:16` | Premium entitlement: "this email has paid until `expires_at`" | Indefinite. No expiry job; rows stay after a subscription ends (`subscription_status='canceled'`, `expires_at` in the past). | `POST /api/delete-my-data` deletes all `tokens` rows for the email (`api/delete-my-data.js:139`) — refused while a subscription is active (`:123-137`). |
| S1b | `tokens.token` — a bearer token stored next to the email | PS (tied to S1) | inserted `{ token, email, expires_at }` in `api/generate-token.js:34-38`; checked in `api/check-token.js:16` | Legacy token-based access check | Same as S1 (indefinite) | Same row deletion as S1 |
| S2 | `stripe_customer_id`, `stripe_subscription_id` | PS | `tokens` columns, `api/stripe-webhook.js:140-146` | Link the entitlement to Stripe for renewals and the billing portal | Same as S1 (indefinite) | Same row deletion as S1 |
| S3 | `expires_at`, `subscription_status` | PS (tied to S1) | `tokens`, `api/stripe-webhook.js:140-146,211-219,237-262` | Entitlement window | Same as S1 | Same as S1 |
| S4 | `email_hash` = HMAC-SHA256(email, `ANALYTICS_HASH_SALT`) | PS | Supabase `events.email_hash` on the `subscription_active` row, `api/stripe-webhook.js:159-162`; audit rows store it inside `props`, `api/delete-my-data.js:77-80` | Revenue attribution without storing email in analytics | Indefinite (no purge) | `delete-my-data` deletes `events` rows with that `email_hash` column (`:151`) **except** `data_deletion_requested` audit rows, which are kept on purpose (hash in `props`, not the column). |
| S5 | `anon_id` (random id from the browser, ≤ 64 chars) | PS | `events.anon_id`, `api/event.js:82`; also on the `subscription_active` row next to `email_hash`, `api/stripe-webhook.js:161` | Funnel analytics per browser | Indefinite | **None.** `delete-my-data` deletes by `email_hash` only; page/planner events keyed by `anon_id` stay (the one row that linked `anon_id` ↔ `email_hash` is deleted, so the rest becomes unlinked but not erased). |
| S6 | Event payload: `event`, `lang`, `path` (≤ 300 chars), `props` (client-defined object), `country` (from `x-vercel-ip-country`) | PS (with S5) | `api/event.js:64-89`; allowed event names `CLIENT_EVENTS` in the same file | Product analytics | Indefinite | None (see S5) |
| S7 | `client_reference_id` = `anon_id` sent to Stripe | PS | `api/create-checkout-session.js:12,35` | Join checkout to the analytics funnel | Stripe's retention (outside this code) | Stripe dashboard/API only; not touched by `delete-my-data` |
| S8 | Customer email, name, billing address, card data | P | Stripe Checkout (collected by Stripe, not by this site); email read back in `api/check-access.js:29-35` (session lookup) and the webhook | Payment | Stripe's retention (legal/accounting); explicitly out of scope of `delete-my-data` (header `:5-12`) | Stripe only |
| S9 | Chat / coach messages (free text the user types; may contain health or diet details) | P/PS (content) | Sent to OpenAI `gpt-4.1-mini` in `api/chat.js:57-60` and `api/coach.js:55-60`; coach can instead use an Ollama host `OLLAMA_URL` (`api/coach.js:20-21,45-48`) | AI meal-planning help (premium) | Not stored by this code (no DB write, no message logging). OpenAI-side retention is governed by the OpenAI account settings — not visible here. | Nothing stored locally; OpenAI-side: account policy |
| S10 | email used as rate-limit key | P | In-memory `Map` in `api/_lib/rateLimiter.js:20-46` (`checkRateLimit(email, …)` in `api/chat.js:27`, `api/coach.js:73`, `del:${email}` in `api/delete-my-data.js:97`, `'pdf:' + (email || clientIp(req))` for free PDFs in `api/generate-pdf.js:1119`) | Abuse protection | Lifetime of one serverless instance (minutes–hours), memory only | Automatic (instance recycling) |
| S11 | IP address (`x-forwarded-for`) as fallback rate-limit key | P | `api/event.js:72`; `api/generate-pdf.js:57` (`clientIp()`, free-PDF limit at `:1119` when no email is given) — memory only, never written to `events` | Abuse protection | Instance lifetime | Automatic |
| S12 | Server logs containing email in clear | P | `console.log(\`checkout.session.completed → email=${email} …\`)` `api/stripe-webhook.js:150` | Debugging payments | Vercel log retention (plan-dependent, outside the code) | Vercel log retention only |
| S13 | Email in request URLs (query string) | P | `GET /api/check-access?email=…` — `public/js/app.js:5819,5873`, read at `api/check-access.js:16-20` | Premium check | Lands in Vercel request logs / CDN logs with the URL (retention outside the code) | Vercel log retention only |
| S14 | Email in request bodies | P | `POST /api/generate-pdf` body `email` (`public/js/app.js:1807-1812`), `api/chat.js`, `api/coach.js`, `api/create-checkout-session.js:12`, `api/delete-my-data.js` | Server-side premium check | Not stored by these handlers (except S1/S10 above) | — |
| S15 | Deletion audit trail: `data_deletion_requested` with `props.email_hash` and `outcome` | PS | `api/delete-my-data.js:72-84` | Investigate abuse/disputes of an email-only-gated destructive endpoint | Indefinite, deliberately excluded from deletion | None (by design) |
| S16 | Email echoed back to the browser after a Stripe redirect | P | `api/check-access.js:57-59` returns the email resolved from `session_id` so the page can store it (B1) | Restore premium on the device that just paid | Not stored server-side (response only) | — |
| S17 | Visitor IP address + request metadata sent to third-party hosts by the pages | P (IP) | Google Fonts `fonts.googleapis.com` / `fonts.gstatic.com` and `cdn.jsdelivr.net` (`public/index.html:57-83` and the generated pages); recipe images hot-linked from `upload.wikimedia.org`, `img.spoonacular.com`, `en.wikipedia.org` (`public/js/recipe-images.js`) | Fonts, scripts, images | Each third party's own retention (outside the code) | None from the site; self-hosting would remove the transfer |

### Browser side (localStorage / sessionStorage on the user's device)

| # | Key | Class | Written / read | Holds | Retention | Deletion path |
|---|---|---|---|---|---|---|
| B1 | `mp:lastEmail` | P | set `public/js/app.js:5482,5902`, `public/js/checkout.js:65`; read `app.js:1808,5476,5817`, `public/js/content.js:303`; removed `app.js:5758,5823,5931,5938` | Last email used for premium/checkout | Until the user signs out / it is invalidated, or clears site data | In-app removal paths above; browser "clear site data" |
| B2 | `mp:anon` | PS | `public/js/analytics.js:28-34` | Random analytics id (S5) | Until site data is cleared | Browser only |
| B3 | `mp:plan` | T (user content) | `app.js:2341-2359` | The current weekly plan | Until replaced/emptied | Emptying the plan removes it (`app.js:2341`) |
| B4 | `mp:plan-cart` | T | `public/js/plan-cart.js:21,52`; `app.js:6124-6160` | Recipes queued for a plan (≤ cap) | Until emptied | Emptied list removes it |
| B5 | `mp:favorites` | T (preference) | `plan-cart.js:22,95`; read `app.js:1143` | Favourite recipes `[{en, display}]` | Until removed | In-app / browser |
| B6 | `lastLang` | T | `app.js:254-259,5715,5721`; `checkout.js:20` | UI language | Until cleared | Browser |
| B7 | `pdfCount`, `pdfFirst` | T | `app.js:333-341,5457-5458` | Free-tier PDF counter and its 24 h window | Rolling 24 h logic | Browser |
| B8 | sessionStorage scroll/hub keys | T | `public/js/content.js:412-429` | Back-navigation context between recipe and hub pages | Tab session | Automatic |
| B9 | sessionStorage `mp:celebrated` | T | `app.js:4854-4855` | "Celebration shown once per tab" flag | Tab session | Automatic |

No cookies are set by the site's own JS (no `document.cookie` writes found in `public/js`).

## Deletion paths

1. **Self-service erasure — `POST /api/delete-my-data` (`api/delete-my-data.js`).** Deletes every `tokens` row for the email (S1–S3) and the `events` rows whose `email_hash` column matches (S4), then returns `200 {deleted:true}` whether or not data existed (no account probing). Refuses with `409` while any row is active or lifetime.
2. **Documented residual risk (from the file header, `api/delete-my-data.js:14-31`):** identity proof is "knows the email", the same trust level as the rest of the site, but this is the first *destructive* action gated that way. Anyone who knows a target's email can delete that target's **inactive** history; active and lifetime subscriptions are protected. The standard fix — an emailed confirmation link — is not possible today because **there is no working transactional email sender** (nodemailer is listed but unconfigured; no provider credentials). Mitigations in place: per-email rate limit (5/h, in memory only), and an audit row per attempt (S15).
3. **What erasure does not reach today:**
   - `anon_id`-keyed analytics rows (S5/S6) — they stay, only unlinked.
   - Stripe data (S7, S8) — authoritative payment record, deliberately untouched.
   - Vercel logs with email in clear (S12) or in URLs (S13).
   - OpenAI-side copies of chat/coach prompts (S9), if the OpenAI account retains them.
   - The audit rows (S15) — kept by design.
   - Browser storage (B1–B8) — only the user's browser can clear it; the endpoint does not tell the page to clear `mp:lastEmail` / `mp:anon`.
4. **No retention jobs exist** for `tokens` or `events`: nothing in `api/`, `scripts/` or the CI workflows deletes old rows.

## Open decisions

For the owner (SB-12). Each is a choice, not a finding of non-compliance.

1. **Privacy text:** there is no privacy policy page in `public/` (no `privacy`/`confidentialitate` page found). What must it promise (controller identity, purposes S1–S17, processors: Supabase, Stripe, OpenAI, Vercel; third parties receiving visitor IPs: Google Fonts, jsDelivr, Wikimedia/Wikipedia, Spoonacular (S17) — or self-host fonts/scripts/images; transfers outside the EU; retention; rights)?
2. **Email provider:** pick a transactional email provider (and credentials) so deletion — and any future account flow — can require an emailed confirmation link. Until then the residual risk in Deletion paths §2 stays.
3. **Retention periods:** how long to keep expired/canceled `tokens` rows, `events` (raw vs aggregated), and the deletion audit trail (S15).
4. **Scope of erasure:** should deletion also remove `anon_id` analytics (would need the browser to send its `mp:anon`), ask Stripe to delete the customer, and clear `mp:lastEmail` / `mp:anon` in the browser?
5. **Email in logs and URLs:** remove the clear-text email from `api/stripe-webhook.js:150` and move `check-access` from `GET ?email=` to `POST` (S12, S13)? (Code changes — separate task.)
6. **OpenAI data controls:** confirm the OpenAI account's retention / training settings for S9, and whether the chat UI must warn users not to enter health data.
7. **Analytics legal basis / consent:** `mp:anon` + events are first-party and pseudonymous; decide whether a consent banner or an opt-out is wanted.

_No code was changed and no production data was accessed for this map (AC3)._
