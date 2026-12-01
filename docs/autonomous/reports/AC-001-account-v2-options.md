# AC-001 — Account V2 options paper (decision-ready, no code)

Input for owner decisions **SB-03** (account model) and **SB-04** (independent planner language). Everything under "Current identity model" and "Local storage inventory" is read from the code on branch `factory/v3` (file:line). Everything under "Options" is an **option**, not a requirement: no option is recommended as decided, and costs are orders of magnitude, not quotes.

## Current identity model

There are **no accounts, passwords or sessions**. Identity = "an email address that has a paid row in Supabase `tokens`".

1. **Purchase.** `public/js/checkout.js` starts Stripe Checkout through `api/create-checkout-session.js` (body `{ email, priceId, customerId, successUrl, cancelUrl, anonId, locale }`, `:12`; the browser's analytics id `anonId` becomes Stripe `client_reference_id`, `:35`). Stripe collects the email; the browser also remembers what the user typed: `localStorage.setItem('mp:lastEmail', email)` (`checkout.js:65`).
2. **Entitlement write.** `api/stripe-webhook.js` turns Stripe events into `tokens` rows keyed by lower-cased email (`insert` `:140-146`; renewals/cancellations `:200-262`). A user can have several rows; the entitlement checks never use `.single()`. A legacy path also stores a bearer `token` next to the email (`api/generate-token.js:34-38`, checked by `api/check-token.js:16`).
3. **Entitlement read — browser.** `GET /api/check-access?email=…` (`public/js/app.js:5873`) or, right after Stripe redirects back, `GET /api/check-access?session_id=cs_…` (`app.js:5478`). The handler resolves the email (from the query or from the Checkout Session, `api/check-access.js:16-41`), reads every `tokens` row for it (`:46-50`) and returns `{ active, found, until, email? }`. On success the page sets `window.hasUnlimited = true`, `window.verifiedEmail = email` and stores `mp:lastEmail` (`app.js:5899-5902`).
4. **Silent restore.** On every page load a remembered `mp:lastEmail` is re-checked (`app.js:5817-5823`, `restorePremiumFromHint`); content pages do the same (`public/js/content.js:303`). On a shared device whoever opens the page inherits the premium state; `switchAccount()` (`app.js:5757-5760`) only forgets the email locally.
5. **Entitlement read — server.** Premium endpoints call `requirePremium(req, res)` (`api/_lib/requirePremium.js:44-82`): it takes `req.body.email`, lower-cases it (`:50`), loads all rows (`:57-61`), treats `expires_at = null` as lifetime and `< 1e12` as seconds (`:69-74`), and answers 401/403 otherwise. `isPremiumEmail()` (`:96+`) is the non-throwing variant used by `api/generate-pdf.js` to serve a 2-day free preview.
6. **Trust level.** "Whoever can type the email" is the proof of identity everywhere (`check-access`, `create-portal-session`, `requirePremium`, and `delete-my-data` — whose header documents this as a known residual risk). `window.hasUnlimited` is client-side and can be flipped in DevTools (`app.js:5740-5744`); the server re-checks for PDF and AI endpoints.
7. **Anonymous id.** `public/js/analytics.js:28-34` creates a random `mp:anon` id per browser; it is sent with analytics events (`api/event.js:82`) and to Stripe as `client_reference_id`.
8. **Language resolution (planner).** `getLangFromPath()` (`app.js:249-252`) wins; otherwise `localStorage.lastLang`, otherwise `navigator.language`, otherwise `ro` (`app.js:253-255`); a URL language is written back to `lastLang` (`:257`) and the in-page switcher writes it too (`app.js:5715,5721`). **There is a single language** for the whole UI: planner chrome, recipe names in the plan, shopping list and PDF all use `lang`. There is no separate "planner language".

## Local storage inventory

Every key the site's JS writes (no cookies are written by site JS).

| Key | Written at | Holds | Personal data? |
|---|---|---|---|
| `mp:lastEmail` | `checkout.js:65`, `app.js:5482,5902` (removed `app.js:5758,5823,5931,5938`) | Last email used for premium/checkout | **Yes** (direct identifier) |
| `mp:anon` | `analytics.js:28-34` | Random analytics id, also sent to Stripe | **Pseudonymous** (linked to email via the `subscription_active` event row) |
| `mp:plan` | `app.js:2341-2359` | Current weekly plan | Not directly; user content (diet preferences can be inferred) |
| `mp:plan-cart` | `plan-cart.js:21,52`; `app.js:6124-6160` | Recipes queued for the plan | No (user content) |
| `mp:favorites` | `plan-cart.js:22,95`; read `app.js:1143` | Favourite recipes `[{en, display}]` | No (preference; inferable taste) |
| `lastLang` | `app.js:257,5715,5721`; read `checkout.js:20` | UI language | No |
| `pdfCount`, `pdfFirst` | `app.js:333-341,5457-5458` | Free PDF counter + 24 h window | No |
| sessionStorage scroll/hub keys | `content.js:412-429` | Back-navigation context | No |
| sessionStorage `mp:celebrated` | `app.js:4854-4855` | "Celebration shown once per tab" flag | No |

Consequence: favourites, the plan and the cart exist **only in one browser**; changing device or clearing storage loses them, and premium on a new device needs the email typed again.

## Options

### Account model (SB-03)

| | **A. Status quo** — email-only, no server-side user data | **B. Email-only + server-side favourites/plans** (keyed by email) | **C. Supabase Auth magic link** (+ optional server-side data) |
|---|---|---|---|
| What changes | Nothing. Possibly harden: `check-access` to POST, stop logging email in clear. | New tables (e.g. `user_favorites`, `user_plans`) keyed by `email`; endpoints gated by `requirePremium`. | Real session: Supabase Auth sends a sign-in link; JWT replaces "type your email"; `tokens` joined to `auth.users` by email. |
| Security | Weak identity proof (knows-the-email); shared-device auto-restore. | **Worse than A** for data: anyone knowing an email could read/overwrite that user's saved plans — a new disclosure surface with the same weak proof. | Strong: proof of mailbox control; sessions revocable; enables safe deletion/export. |
| GDPR | Minimal server data (S1–S5 of GDPR-001). | More personal data server-side with weak access control → higher risk, needs privacy text + retention. | More data, but access-controlled; erasure/export can be confirmed by link; needs privacy text + processor list. |
| Cost | 0 | Small: 2 tables, ~3 endpoints, migration none. | Moderate: needs a **transactional email provider** (none configured today — GDPR-001 open decision 2), Supabase Auth config, UI for sign-in/out, tests. Provider cost typically free tier → low tens €/month at this scale. |
| Migration | — | Opt-in upload of existing localStorage favourites/plan on first save. | Existing premium users: first sign-in by link to the email that is already in `tokens`; localStorage data uploaded on first sign-in; old "type email" path kept read-only during a transition. |
| Unlocks | — | Cross-device favourites (insecurely). | Cross-device favourites/plans/preferences, safe self-service deletion and export, AC-002/AC-003. |

A variant **C-lite** (magic link only to *confirm* destructive actions such as deletion, no general sessions) closes the `delete-my-data` residual risk without a full account system; it needs the same email provider.

### Planner language (SB-04)

Today one `lang` drives everything (see Current identity model §8). Options:

| | **L1. Keep one language** | **L2. Independent planner language** (UI stays in the page language, plan content in a chosen language) | **L3. Per-surface choice** |
|---|---|---|---|
| Surfaces affected | none | recipe names in the plan grid, shopping list, PDF (and its fonts/RTL rules — see PDF-002 for `ar`), planner chrome stays page language | each of: planner UI, plan recipe names, shopping list, PDF |
| Default | page language | page language until changed | page language |
| Persistence | `lastLang` | new key (e.g. `mp:planLang`) or, with option C, the user profile | several keys / profile fields |
| Cost / risk | 0 | Moderate: plan rendering and `shopping-list.js` already take a language argument; the recipe pack for a second language must be loaded (`ensureMainRecipes()` per locale); PDF payload `lang` (`app.js:1807-1812`) becomes the planner language; tests for mixed-language output. | High: combinatorial testing across 14×14 languages; confusing UI. |

## Questions for the owner

**SB-03 — account model**
1. Which option: **A** (status quo), **B** (server-side data keyed by email), **C** (Supabase Auth magic link), or **C-lite** (link only for destructive actions)?
2. If B or C: what is stored server-side — favourites, plans, preferences (diet, household), history? And for how long (retention per type)?
3. Which transactional email provider may be used (needed for C / C-lite and for confirming deletion)? Any budget ceiling per month?
4. Must existing premium users keep "type your email" access during a transition, and for how long?
5. Is shared-device silent restore of premium (via `mp:lastEmail`) acceptable, or must it require re-confirmation?

**SB-04 — planner language**
6. Which option: **L1** (one language), **L2** (independent planner language for plan names + shopping list + PDF), or **L3** (per surface)?
7. If L2/L3: default (page language?), where it is persisted (browser only, or the account profile from SB-03), and should the PDF follow it?
8. Should languages whose PDF is not yet correct (currently `ar`, see PDF-002) be selectable as planner language before that is fixed?

_No code was changed for this paper._
