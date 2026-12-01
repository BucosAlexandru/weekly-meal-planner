# Report: security before the commercial launch (2026-11-26, after SEC-001)

_ZERO commit, push, merge, rebase or deploy. Stripe, Vercel, Supabase and production untouched. All new code is **staged** in `docs/autonomous/reports/staged/` until you run the human-only commands in §4._

## 1. Priority 1: Stripe, late / duplicate / out-of-order events (SEC-002)

**Reproduced (offline, `staged/SEC-002/repro-live.mjs`)**, on the SEC-001 webhook:

| sequence | result with the current webhook |
|---|---|
| checkout → immediate `.deleted` → **late** `customer.subscription.updated(active)` | **access restored** (`active`) |
| … → **duplicate** `checkout.session.completed` | **access restored** |

**The fix (staged in `staged/SEC-002/api/stripe-webhook.js`, diff `stripe-webhook.diff`).**

- **Current state, not the snapshot:** every event is only a trigger. Access is derived from the subscription's current state, re-read from Stripe (`subscriptions.retrieve`). Duplicates are idempotent, and any order converges.
- **Terminal states:** `canceled` / `incomplete_expired` are never reactivated by the same subscription. This also covers the race between concurrent deliveries.
- **No shortening:** a live write of the same subscription never shortens a later expiry, which covers the race around a renewal.
- **Old vs new subscription:**
  - events of an old subscription never touch a new one's row;
  - a new live subscription may take over an ended row;
  - a second live subscription gets its own row.
- **Stripe unreachable:**
  - grant-type events answer **500** (Stripe retries) and write nothing;
  - `.deleted` still revokes;
  - a brand-new, paid customer gets a `provisional` row (+35 days, never lifetime), which the retry corrects;
  - if the subscription does not exist (404), nothing is granted and the provisional row is withdrawn.
- **No dependency on a UNIQUE constraint** the repo cannot prove: plain insert; 23505 = the row exists.
- `invoice.payment_failed` is handled (it must be added in the Dashboard).
- The checkout log writes a hash, not the email (GDPR G7).

**Tests: `tests/security/` 54/54 on the fix.** Against the current webhook, **14 of the 54 fail**. The new suite `stripe-webhook-ordering.test.mjs` has 24 cases:
- cancellation then late `updated`; duplicate or late checkout; late invoice;
- idempotence; stale `past_due` after the recovery;
- renewal; failed payment → `past_due` → `unpaid` → paid (justified reinstatement);
- incomplete; incomplete → active;
- re-subscribe, with and without checkout;
- Stripe down (`updated`/invoice/checkout); 404; new customer during an outage + retry; unpaid async checkout;
- race `.deleted` vs a stale read (`updated` and checkout); race around a renewal;
- two live subscriptions; cancel at period end; never a NULL expiry.

Each scenario runs on an in-memory `tokens` table with real PostgREST semantics (`and`/`or`/`not.in`/`lte`, SQL NULL) and on an offline Stripe API that can simulate delays and outages.

**The existing SEC-001 tests:**
- **No assertion was changed** (checked with a diff by the reviewer).
- Only their harness gets an offline Stripe-API stub, needed because the webhook now re-reads the subscription. The insert-path stub answers GET consistently with its premise ("no row yet").
- The title "new period end from the line, no API call" in the basil test is no longer literally true. I did not rename it, because it is an existing test.

**Independent review (3 rounds):**
- R1 **FAIL**, 3 medium: checkout fallback during an outage, concurrency race, UNIQUE constraint.
- R2 **PASS** after the fixes.
- R3 **PASS**; I fixed 1 low afterwards (provisional row withdrawn on a later 404).
- Records are in `staged/SEC-002/reviews.json`.

**Remaining risks (low, NOT accepted automatically; each needs your decision):**

| # | risk | why not fixed in code | proposal |
|---|---|---|---|
| R1 | Stale-write race between `active` and `unpaid`, **both directions** (SEC-002 review 2): a slow delivery can restore access until the period end after a concurrent `unpaid`, or a stale `unpaid` read can revoke access paid meanwhile; window of milliseconds, corrected by the next event | Status alone cannot tell old from new; it needs a version or timestamp column per row | DB migration `tokens.stripe_synced_at` (the event's `created`) + an `lte` filter. **Production DB change → your approval** |
| R2 | `past_due` keeps access until the end of the new, unpaid period | An existing SEC-001 assertion pins exactly this behaviour; changing it means changing an existing test | **Stripe Dashboard:** dunning "cancel / mark unpaid" (checklist A1#4). Alternatively, approve a 7-day grace cap plus a change to that assertion |
| R3 | The "no shortening" guard can delay a legitimate period shortening (switching from yearly to monthly) | Trade-off chosen in favour of never revoking paid access | Accept, or R1 (a version column also solves this) |
| R4 | If production has a CHECK/enum on `subscription_status`, the `provisional` value fails, so the handler answers 500 and grants no provisional access | Schema invisible in the repo | Read-only check in Supabase: the definition of the `tokens` table |
| R5 | If production has UNIQUE(`stripe_customer_id`), a second live subscription is not recorded separately | Schema invisible | Same check as R4 |

## 2. Priority 2: security in CI (QA-006)

**Correction of my 2026-11-25 claim:**
- `tests/security/` **is already** part of `npm test`: `scripts/run-tests.mjs` discovers `tests/**/*.test.mjs` recursively.
- CI (`build-check.yml`, "npm test" step, on push/PR to main) and the factory gate both run `npm test`.
- Proof: with the pre-SEC-001 webhook, `npm test` exits **1** ("1 suite(s) failed").

**What was missing:** protection against the suite silently dropping out.

**Staged fix:**
- `staged/QA-006/tests/ci/security-suite-wired.test.mjs` runs inside `npm test`. QA-003 forbids explicit `node --test` steps in CI, so I respected that.
- `scripts/run-tests.mjs` gets a `--list` mode that prints exactly the executed arguments (`RUN_ARGS`). Diff: 21 lines; no other behaviour changes.

**The guard fails when:**
- a required file disappears, or there are < 30 cases;
- skip / todo / only appears in any form;
- the runner drops security files on the discovery line or the execution line;
- the runner stops failing on a failed test (checked on a copy in a temp dir, with a probe that must actually run);
- `npm test` stops running in CI: missing step, `if:` on the step or the job, `continue-on-error`, `|| true`, or a `paths`/`branches-ignore` filter;
- the gate stops running `npm test`.

**Mutations: all 17 detected** (`staged/QA-006/mutations.mjs`). The existing CI tests (QA-001, QA-003) stay green: `tests/ci` 13/13 with the staged runner.

**Independent review:** R1 FAIL (2 medium) → R2 FAIL (1 medium, the probe fooled by default discovery) → R3 **PASS**. I fixed the remaining low (M13c) afterwards.

**Still not "mandatory" in GitHub terms:**
- CI runs after push. With your workflow (direct to main, no PRs), a red check does not block the push.
- To make it a hard block: GitHub → Settings → Branches → a protection rule for `main` with "Require status checks: Build & Quality Check". That implies working through PRs.
- **Your decision.**

## 3. Priority 3: production readiness (prepared, not executed)

Everything is in `reports/PRODUCTION_READINESS_2026-11-26.md`:
- **A.** Stripe Dashboard checklist (6 events including `invoice.payment_failed`, dunning, portal) + 10 test-mode tests (T1–T10, test clocks, test cards, late and duplicate events) + post-deploy read-only checks.
- **B.** Linux check for the Arabic PDF (ready kit, PASS criteria).
- **C.** Mobile test plan (10 checks × 5 locales, real devices, physical print, 5 users).
- **D.** GDPR: 11 requirements vs the current state. Main gaps:
  - no privacy policy or terms;
  - the deletion endpoint has no button in the UI;
  - no transactional email;
  - email in the URL and in logs;
  - Google Fonts from a third-party host.
- **E.** Exact list of changes for the commercial version (blocking / recommended / after launch).

## 4. Commands for you (human-only), from `C:\meal-planner\weekly-meal-planner-factory`

The backlog already contains SEC-002 and QA-006. Until `sync`, `factory validate` reports INVALID, as expected.

```powershell
node scripts/factory/factory.mjs sync
```
```powershell
node scripts/factory/factory.mjs grant SEC-002 --paths "api/stripe-webhook.js,tests/security/stripe-webhook-basil.test.mjs,tests/security/stripe-webhook-insert-path.test.mjs" --note "Owner 2026-11-26: SEC-002 event order (harness-only change to the 2 SEC-001 tests)"
```
```powershell
node scripts/factory/factory.mjs approve-run SEC-002 --note "Owner 2026-11-26: billing code, local only, offline tests"
```
```powershell
node scripts/factory/factory.mjs set-batch --name batch-12 --tasks QA-006,SEC-002
```
```powershell
node scripts/factory/factory.mjs activate-batch --note "Owner 2026-11-26: security before launch"
```

After "gata":
1. I apply the staged files exactly (QA-006 first, then SEC-002).
2. SEC-002: full gate (risk high); QA-006: quick gate.
3. An independent review for each task in the factory.
4. Checkpoint.
5. After SEC-002 lands, the QA-006 floor can be raised (54 cases, 6 files). That would be a new owner decision, since QA-006 will then be DONE.

## 5. Tests executed this session

| test | result |
|---|---|
| offline repro of the reviewer's observation (current webhook) | late `updated` and duplicate checkout restore access: **confirmed** |
| `tests/security` + `tests/ci`, staged (mirror `scratch_phase2/sec002`) | **68/68** |
| `tests/security` on the current webhook with the new tests | 40/54 (14 fail = the defects) |
| QA-006 guard mutations | 17/17 detected |
| `npm test` on the real tree (unchanged) | green; `tests/security` 30/30 |
| `npm test` with the pre-SEC-001 webhook | exit 1 (a security regression stops validation) |
| independent reviews | SEC-002 R1 FAIL → R2 PASS → R3 PASS; QA-006 R1 FAIL → R2 FAIL → R3 PASS |

**Not run:** Node 20 (CI) locally (only Node 26; the reviewer found no API newer than Node 20); real Postgres; Stripe test mode.

## 6. Decisions that block the launch, ordered by impact

1. **Run the commands in §4** (SEC-002 + QA-006). Without SEC-002, a late event restores access after a cancellation.
2. **Integration into `main` + deploy** (SB-14): all the factory work exists only uncommitted on `factory/v3`.
3. **Stripe Dashboard** after deploy: the 6 events, dunning "cancel/unpaid" (covers R2), tests T1–T10 in test mode.
4. **GDPR/legal:** privacy policy, terms, deletion button + email confirmation (GDPR-002/SB-12), with the Supabase Auth email as the provider proposal.
5. **R1 (stale race):** approve the `tokens.stripe_synced_at` migration or accept it explicitly. **R4/R5:** run the read-only check of the `tokens` schema in Supabase.
6. **Branch protection on GitHub** (CI as a hard block) or keep direct-to-main.
7. **PR-002** (remove chat/coach) and the GDPR items G6–G8 (email in the URL and logs, self-hosted fonts).
8. **MOB-001** (real devices).

## 7. Applied in the factory (2026-11-26 evening, batch-12, run r-20261126-190159-f331)

Owner ran sync, grant, approve-run, set-batch, activate-batch. Still NO commit / push / deploy; production untouched.

| task | result |
|---|---|
| **QA-006** | applied verbatim from staged; gate quick PASS 14/14; independent review **PASS** (17/17 mutations re-run on byte-identical files; 1 low: the 30-case floor has no mutation); **DONE**, cp#5 |
| **SEC-002** | applied verbatim; gate full PASS 20/20; independent review **R1 FAIL** (2 verified medium) → repair → gate full PASS 20/20 → review **R2 PASS**; **DONE**, cp#8 |

**SEC-002 repair after review 1 (the staged R3 PASS was not enough; the factory reviewer found real gaps):**
1. The invoice path (`invoice.payment_succeeded/failed`) lacked the "never shorten" guard: a stale invoice read could cut a renewed period back by a full month. Fixed with the same guard as the other paths (one PostgREST `or(and(...))` filter; the reviewer confirmed the syntax and that supabase-js sends it as one parameter).
2. The race tests were **vacuous**: the fake Stripe took its snapshot after the test had already changed state, so removing the guards still passed 25/25. Fixed: the hold now waits until the read really happened. Two new invoice-path race tests.
3. Proof: 4 own mutants + 10 reviewer mutants (every guard removed) are all caught; reviewer repro 3/3.

**Tests now:** `tests/security` 57/57 (6 files), `tests/security`+`tests/ci` 70/70, `npm test` green, gate full PASS, factory `validate` VALID, checkpoints #5/#8 integrity OK.

**New lows (not accepted automatically, your decision):**
- R1 extended (above): the same race can also *revoke* paid access for milliseconds; same fix (version column `tokens.stripe_synced_at`).
- A live event with no readable period end leaves a matched NULL-expiry row as is (theoretical under basil).
- The basil test title "no API call" is outdated (existing test, not renamed).
- QA-006 floor is 30 cases / 5 files; with SEC-002 the suite has 57 cases / 6 files (+helper). Raising the floor means changing a DONE task's file → needs `factory grant` (a follow-up task, owner decision).

Checkpoint: `C:\meal-planner\factory-checkpoints\20261126T195358Z-batch12-sec002\` (tracked.patch + untracked.tgz; the only live-key-prefix matches are the gate's own regex lines).
