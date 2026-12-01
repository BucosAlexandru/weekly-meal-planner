# Report: V2 toward commercial launch (2026-11-26)

_ZERO commit, push, merge or deploy. Production, Stripe Dashboard, Vercel and Supabase untouched. No paid service activated, nothing installed. HEAD `31dde5c`, unchanged._

## 0. In short

- **Most important finding: a latent high-severity billing defect (SEC-001).**
  - `stripe@18` uses Stripe API **basil**, and the webhook reads the old fields.
  - A basil-shaped `customer.subscription.updated` writes `expires_at = null`, which the site treats as **lifetime access**.
  - Renewals are never recorded, so paying subscribers lose access after 35 days.
  - **Do not add the subscription events to the Stripe Dashboard before the fix.** This reverses my 2026-11-23 recommendation.
  - The safe fix is staged and tested, and passed independent review 2.
- **Cypress 85/85** on the current local state (after PL-008, PL-009, SF-007).
- **Vegan:** the planner has no vegan filter and shows no vegan label. One recipe **name** still says "vegan" (budget_010 en/it). The fix is staged as SF-008 (needs `factory sync`).
- **PDF-002 Linux: NOT verified.** There is no Linux on this PC (no WSL or Docker) and I installed nothing. The kit is ready.
- The 18 blocked tasks fall into 7 decisions (§5). **No task can become READY without a decision from you**, so the factory is waiting.

## 1. Status of the 57 tasks

**DONE: 39**

| area | tasks |
|---|---|
| QA | QA-001, QA-002, QA-003, QA-004, QA-005 |
| data | FD-001, FD-002, FD-003, FD-004, FD-005, FD-006, FD-007 |
| safety | SF-001, SF-002, SF-003, SF-005, SF-006, SF-007 |
| planner | PL-001, PL-006, PL-008, PL-009 |
| PDF | PDF-001, PDF-002 (local; Linux outstanding), PDF-003, PDF-004, PDF-005 |
| i18n | I18N-001, I18N-002 |
| other | AC-001, HH-001, PS-001, TC-001, TC-002, AW-001, RD-001, DOC-001, AN-001, GDPR-001 |

**BLOCKED: 18**
- AC-002, AC-003, SF-004, PL-002, PL-003, PL-004, PL-005, HH-002, PS-002, PS-003, TC-003, AW-002, RD-002, PR-001, PR-002, GDPR-002, SEC-001, MOB-001.
- Grouped by decision in §5.

**READY / RUNNING / REVIEW: 0.** `factory validate`: VALID, 57 tasks.

**Proposed, not in the backlog: SF-008**
- Files are in `reports/staged/SF-008/`.
- It needs `factory sync` + a batch, both human-only commands.

**Closure checks:**
- **PL-009:** DONE, review-1 PASS (2 lows). Checkpoints #1–#5 all have integrity OK, and the working tree matches `#5-done`.
- **SF-007:** DONE, gate 20/20, review PASS with 0 defects, cp#7.

## 2. Real defects remaining

| sev. | where | defect | status |
|---|---|---|---|
| **HIGH** (latent) | `api/stripe-webhook.js` | With basil: `subscription.created/updated` writes `expires_at=null` (lifetime). Renewal (`invoice.payment_succeeded`) writes nothing, so paying subscribers lose access after 35 days. `deleted` after an immediate cancel keeps access until the period end. Reproduced offline: live file **1/9 + 0/2** | fix **staged**, review 2 PASS: 9/9 + 2/2 + 4/4 |
| medium | Stripe configuration | Whether the webhook endpoint is on basil, and which events it receives, is unknown (visible only in the Dashboard) | your check, read-only |
| low (pre-existing) | webhook | `past_due` extends access if dunning is set to "leave past_due"; event order not guaranteed; 1 row per customer; `pause_collection`; checkout `unpaid` | documented, SEC-001 doc §4 |
| low | rate limit | Per instance, in memory | durable variant staged; recommendation in §5 |
| low | content | budget_010 en "Vegan cabbage rolls", it "…vegani": a vegan claim without verification | SF-008 staged (test 0/2 → 2/2) |
| outstanding | PDF ar | **Linux unverified**; Chromium missing on Vercel; no page numbers or branding; `vercel.json` must include `scripts/pdf/fonts` | kit ready |
| low (Chromium limit) | PDF ar | Copying harakat (U1/U2): 0/33 words with marks come out in source order, and a space is inserted in 2 words. MuPDF writes لا as "ال" (U3). Diacritics **kept** | `PDF-002-linux-and-unicode-2026-11-26.md` §2 |
| minor | planner | In the picker, choosing the twin with the identical name has no effect | follow-up |
| minor | PDF data | "6 large" / "1 small" not translated | follow-up |
| minor | tests | PL-008: a leftover exclusion in a test. PL-009: the PDF shoppingGroups pairing is not pinned by a test | follow-up |

## 3. Tests executed this session

| what | result |
|---|---|
| Cypress, full suite (`run-cypress.mjs local`, APIs mocked) | **85/85**, 12 specs, 1m47 |
| `npm test` | green ("all suites green") |
| `tests/planner` | 46/46 |
| `tests/security` | 19/19 |
| `tests/content` (includes the SF-007 test) | 18/18 |
| `tests/pdf` (includes the Arabic browser route 8/8) | 66/66, 0 todo |
| SEC-001 staged: basil webhook | staged **9/9**; live **1/9** |
| SEC-001 staged: insert path (https stub) | staged **2/2**; live **0/2** |
| SEC-001 staged: durable rate limit | 4/4 |
| SEC-001: independent reviews of the staged patch | R1 **FAIL** (1 medium + lows, all fixed) → R2 **PASS** |
| SF-008 staged: no vegan names | live tree **0/2**, patched copy **2/2** |
| PDF-002 Linux kit: Windows report | 461/466 words, 14/14 names, 0 presentation forms or U+FFFD, rtl, 0 overlaps |
| PDF-002 Linux kit: comparison | dry run: good report PASS, bad report FAIL |
| Vegan scan (planner chips, i18n, names in 14 locales, 701 + 35 recipes) | 0 vegan chips or labels; 2 names (budget_010 en/it) |

**Not run, and why:**
- the SQL on a real Postgres: none available locally;
- Linux: not installed;
- the webhook's checkout path: needs a network call to Stripe.

## 4. Vegan check in the planner (requirement 2)

- The planner has **no** vegan filter. Its chips are all, chicken, meat, fish, pasta, med, asian, vegetarian, budget, quick, family (`planner-core.js`).
- Vegetarian is a hard constraint and needs reviewed labels.
- The vegan tag is hidden everywhere it would be displayed: planner (`displayTags`), JSON-LD, tiles and search indexes (SF-007).
- The i18n strings contain no vegan claim.
- **Exception:** the budget_010 **name** in en/it. Its ingredients are plant-only (cabbage, rice, onion, carrot, passata, oil, salt), but there is no verified record. Proposed fix: "Lenten cabbage rolls (sarmale)" / "Involtini di verza di magro (sarmale)", matching the ro "Sarmale de post".
- Old plans saved without an id may no longer recognise the old name. Plans with an id (PL-006) are unaffected.

## 5. Your decisions, ordered by impact

**1. SEC-001: webhook fix (BEFORE launch, blocks revenue)**
- **Proposal:** "unblock SEC-001 and apply the staged patch".
- The factory then applies `staged/SEC-001/api/stripe-webhook.js` + the tests in `tests/security/`, with a full gate and review.
- Afterwards, with separate approvals:
  - deploy;
  - in Stripe, check the endpoint's API version and add `customer.subscription.created/updated/deleted` + `invoice.payment_succeeded`;
  - "Send test event" → 200;
  - set dunning to "cancel/unpaid";
  - run in Supabase the read-only query from the SEC-001 doc §2.4, which finds rows already set to lifetime by mistake.
- **Rate limiting:** accept **A** (in memory) for launch; run **B** (Supabase, staged, no new vendor) as a follow-up before paid AI traffic grows.
- Unblocks: SEC-001 (P1).

**2. GDPR-002: privacy policy + deletion confirmation (needed for a commercial launch in the EU)**
- Decide SB-12:
  - (a) the privacy-policy text: I can draft it from the GDPR-001 data map, for legal review;
  - (b) the email channel for deletion confirmation;
  - (c) retention periods.
- **Proposal with no new vendor:** confirmation by a single-use link sent through **Supabase Auth email** (OTP/magic link, already in the project). `nodemailer` is in `package.json` but unconfigured.
- Unblocks: GDPR-002 (P2).

**3. PR-002: remove `api/chat.js` and `api/coach.js`**
- They have no caller in the UI (checked: 0 references in `public/`), yet they call OpenAI.
- **Proposal: remove them** (reversible from git). This removes cost, attack surface and 2 of the 5 rate-limit points.
- Unblocks: PR-002; it also simplifies SEC-001.

**4. PDF ar in production**
- (a) Approve one way to run the Linux check: your own Linux machine (lowest risk), GitHub Actions (copy the staged yml), or `wsl --install` on this PC.
- (b) Server Chromium: `@sparticuz/chromium` (new dependency) or an external service.
- (c) Page numbers and branding.
- Until then the 422 guard stays. **Arabic can launch later without blocking V2.**

**5. SB-13: the UI change workflow (the most work in one decision)**
- **Proposal:** "mockup → your OK in chat → implementation with gate and review".
- This unblocks **PL-002** (last week's plan) and **PL-004** (multi-step undo), which wait only on SB-13. It partly unblocks SF-004, HH-002, PS-002, TC-003, AW-002 and AC-002 (each also has another blocker).
- **SF-004:** the vegetarian part is already done (SF-003). **Proposal:** launch with no allergen claims (disclaimer only) and keep SF-004 for allergens after SB-05.

**6. SB-03/SB-04: accounts and planner language**
- **Proposal for V2:** keep the email identity (no accounts) and have the planner follow the UI language.
- AC-002 and AC-003 move to V2.1. They stay blocked but leave the launch path.
- **SB-16 (PL-005, the One Meal / One Day modes):** decide from usage. If analytics show < 5% usage, remove them.

**7. Post-launch: no action needed now**
- SB-06/07/08/09/10/11/15: HH-002, PS-002, PS-003, TC-003, AW-002, RD-002, PR-001, PL-003.
- They are evidence-gated (interviews, user tests, commercial signals). **Proposal:** mark them V2.x.
- **MOB-001:** manual tests on a real iPhone/Android + a physical print. It needs a person with the phones; the checklist is in the task.

**Also:**
- run `factory sync` + a batch for **SF-008** (staged);
- decide repo visibility (public).

## 6. What concretely remains before a commercial V2

1. **Billing correct:** apply and deploy the SEC-001 fix, then configure the Stripe events and dunning, then query Supabase for lifetime rows. *(Blocking.)*
2. **Legal:** privacy page + terms + deletion confirmation (GDPR-002). *(Blocking in the EU.)*
3. **Integration:** the factory output is uncommitted on `factory/v3`. You choose the path to `main` (SB-14): review, commit, merge. **Nothing reaches production without this step.**
4. **Mobile and print:** a real-device test (MOB-001).
5. **Attack and cost surface:** remove chat/coach (PR-002), or keep them consciously.
6. **Content:** SF-008 (one name), the untranslated "6 large" quantities.
7. **Arabic PDF:** optional at launch (the guard stays); Linux check + server Chromium before turning it on.
8. **After launch:** the evidence-gated features (§5.7), durable rate limiting (B), allergens (SB-05).

## 7. Artefacts created this session (none in production files)

- `reports/SEC-001-safe-variant-2026-11-26.md`, plus a ⚠️ banner in `SEC-001-owner-actions.md`.
- `reports/staged/SEC-001/`: the webhook + diff, 3 tests, `rateLimiterDurable.js`, `rate_limit.sql`, review-1/2.
- `reports/PDF-002-linux-and-unicode-2026-11-26.md` + `reports/staged/PDF-002-linux/`: script, report generator, Windows baseline, staged workflow.
- `reports/staged/SF-008/`: backlog entry, diff, test.
- `OWNER_DECISIONS.md`: a row recording the SF-008 proposal.

## 8. Update: SEC-001 closed (owner: "Da, deblochează SEC-001", "Da, accept A", batch-11 run by the owner)

- **SEC-001 DONE**, gate quick 14/14, independent review 3 **PASS** (2 lows), cp#15.
- `api/stripe-webhook.js` now carries the basil-safe fix. It is byte-identical (CR aside) to the staged file that passed review 2.
- Tests: `tests/security` **30/30**. The new tests fail against HEAD's webhook (1/11 pass) and pass now. `npm test` is green.
- Rate limiting: **A accepted** for launch; B (Supabase) staged as a follow-up.
- **Still yours, AFTER the deploy you approve:**
  - Stripe Dashboard: check the endpoint's API version; add `customer.subscription.created/updated/deleted` + `invoice.payment_succeeded`; Send test event → 200;
  - dunning: "cancel / unpaid";
  - read-only Supabase query for lifetime rows created by mistake (SEC-001 doc §2.4).
- **Lows from review 3:**
  - (1) a late `subscription.updated` or `checkout.session.completed` after `.deleted` can restore access until the old period end (pre-existing, "event order", accepted residual);
  - (2) stale evidence lines, since marked as superseded.
- **Follow-up:** `tests/security/` is not part of `npm test` / CI.

**Status: 40 DONE, 17 BLOCKED, 0 READY** (57 tasks).
