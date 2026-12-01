# Evidence — GDPR-002: Deletion endpoint: identity confirmed by a one-time code (code only)

Backlog: IMPLEMENTATION_BACKLOG.md line 870 · area X · P1 · risk high · gate full

## Acceptance criteria

Replace ⏳ with ✅ and a one-line pointer to the proof (test name, command output, file:line). `done` refuses while any AC lacks ✅.

- AC1 ✅ — api/delete-my-data.js:129 (no step → 400), :134-139 (verifyOtp + email equality) before any delete; tests "the old single-step deletion is gone", "wrong, missing or reused code deletes nothing", "someone else's code cannot delete my data", "a verified session for a DIFFERENT address never deletes this one" — gate full PASS + review-1 AC1.
- AC2 ✅ — :146-150 (409 active/lifetime), :120-124 (503), :117/:118/:131 (rate limits), :126/:177 (same answers); tests active/lifetime 409, fails closed, rate limits, anti-spam per IP, no account probing, no plaintext email in logs — review-1 AC2.
- AC3 ✅ — :153 (tokens by verified email), :167/:170 (events, audit kept, foreign hash untouched), :62 (audit hash only); tests shared browser, "leaves every other account's token rows untouched", audit row survives — review-1 AC3.
- AC4 ✅ — synthetic fixtures only (example.com, 203.0.113.9, 127.0.0.1:9, placeholder key); "retention" test asserts only 127.0.0.1:9 contacted; gate full: `npm test` PASS, task test `node --test tests/security/` PASS (reviewer 79/79) — review-1 AC4.
- Review-1 low, unverified: `shouldCreateUser: true` (:119) leaves an Auth user for unconfirmed requests; bounded by rate limits; cleanup job is an owner decision already listed (staged README §3, GDPR-003/SB-12). Not fixed here (would change the OTP flow Supabase needs for new addresses).

## Implementation notes

- Applied the reviewed staged version from `docs/autonomous/reports/staged/RC-2026-11-27/GDPR-002/files/` (api/delete-my-data.js, tests/security/delete-my-data.test.mjs, tests/security/_lib/offline-backends.mjs — the last under the owner grant of 2026-11-27; it only adds DELETE support to the PostgREST fake).
- Owner checklist (chat 2026-11-27) → where it is proven:
  - authentication / one-time code: deletion only after `verifyOtp` (api/delete-my-data.js:134-139), verified user's email must equal the requested address; tests "wrong, missing or reused code deletes nothing" (a code works once), "someone else's code cannot delete my data", "a verified session for a DIFFERENT address never deletes this one".
  - no deletion of other accounts: `tokens` delete filtered by the verified email (:153); NEW test "a confirmed deletion leaves every other account's token rows untouched" (other canceled + lifetime accounts byte-identical after). Mutation check: replacing the filter with `.neq('email','')` (delete-all) is caught only by this new test (14/15, 1 fail), then the handler was restored byte-identical to the staged file (`git diff --no-index --quiet` exit 0). Shared-browser test keeps rows carrying another email's hash.
  - legally retained data: audit row `data_deletion_requested` (email hash only) survives the deletion (test "confirmed request deletes … keeps the audit row"); active or lifetime subscription → 409, nothing deleted; NEW test "retention: the endpoint never contacts Stripe or any host other than the (offline) Supabase project" — payment/invoice records stay with Stripe. Retention periods themselves are NOT decided here (SB-12 / GDPR-003, owner + lawyer).
  - synthetic data only: `user<n>@example.com`, `someone.else@example.org`, `203.0.113.9` / `10.0.0.x` (documentation/private ranges), Supabase URL `http://127.0.0.1:9`, key `offline-test-placeholder`; no real email is sent, nothing real is deleted.
- Local run: `node --test tests/security/delete-my-data.test.mjs` → 15/15.
- Production activation remains an owner action (Supabase Auth email templates with `{{ .Token }}`, SMTP choice, cleanup of unconfirmed Auth users): until then signInWithOtp fails and the endpoint answers 503 without deleting anything.

## Gate runs

_Started attempt 1 in r-20261127-175338-189a at 2026-11-27T18:10:04.881Z (base 31dde5ccaf)._
_No-commit mode: baseline checkpoint #1; 5628 pre-existing uncommitted file(s) are off-limits to this task: .github/workflows/build-check.yml, CLAUDE.md, api/chat.js, api/check-access.js, api/check-token.js, api/coach.js, api/create-checkout-session.js, api/generate-pdf.js, api/stripe-webhook.js, cypress/e2e/07-saved-plan-identity.cy.js, cypress/e2e/07b-identity-roundtrip.cy.js, cypress/e2e/07c-identity-edge-cases.cy.js …._

_Started attempt 2 in r-20261127-190033-1ecc at 2026-11-27T19:01:12.261Z (base 31dde5ccaf)._
_No-commit mode: baseline checkpoint #4; 5628 pre-existing uncommitted file(s) are off-limits to this task: .github/workflows/build-check.yml, CLAUDE.md, api/chat.js, api/check-access.js, api/check-token.js, api/coach.js, api/create-checkout-session.js, api/generate-pdf.js, api/stripe-webhook.js, cypress/e2e/07-saved-plan-identity.cy.js, cypress/e2e/07b-identity-roundtrip.cy.js, cypress/e2e/07c-identity-edge-cases.cy.js …._

### Gate 2026-11-27T19:13:12.841Z — FAIL (full) @ wt:ca4c1cd5fd

| result | check | time |
|---|---|---|
| ✅ PASS | factory state valid | 0.0s |
| ✅ PASS | branch guard | 0.0s |
| ✅ PASS | task is RUNNING or REVIEW in this run | 0.0s |
| ✅ PASS | no-commit baseline recorded at task start | 0.0s |
| ✅ PASS | HEAD unchanged since task start (no commits in no-commit mode) | 0.0s |
| ✅ PASS | task has uncommitted changes since start | 0.0s |
| ✅ PASS | ownership: no edits to files that were already modified at task start | 0.0s |
| ✅ PASS | scope | 0.0s |
| ✅ PASS | no curly quotes in public/js/recipes.js | 0.1s |
| ✅ PASS | node --check api/**/*.js + factory scripts | 3.0s |
| ⚠️ WARN | CI node --check list covers every api file (CLAUDE.md invariant 6) | 0.1s |
| ✅ PASS | no secrets committed | 7.1s |
| ✅ PASS | npm test | 270.5s |
| ✅ PASS | task test: node --test tests/security/ | 2.2s |
| ✅ PASS | task test: npm test | 267.2s |
| ✅ PASS | build (MENU_WEEK=150) | 53.8s |
| ✅ PASS | npm run validate:plans | 2.3s |
| ❌ FAIL | verify-corpus-counts | 1.1s |
| ✅ PASS | validate:budget | 1.8s |
| ✅ PASS | smoke-analytics | 9.2s |
| ✅ PASS | generated output in sync with sources | 7.1s |

### Gate 2026-11-27T19:24:29.202Z — PASS (full) @ wt:ca4c1cd5fd

| result | check | time |
|---|---|---|
| ✅ PASS | factory state valid | 0.0s |
| ✅ PASS | branch guard | 0.0s |
| ✅ PASS | task is RUNNING or REVIEW in this run | 0.0s |
| ✅ PASS | no-commit baseline recorded at task start | 0.0s |
| ✅ PASS | HEAD unchanged since task start (no commits in no-commit mode) | 0.0s |
| ✅ PASS | task has uncommitted changes since start | 0.0s |
| ✅ PASS | ownership: no edits to files that were already modified at task start | 0.0s |
| ✅ PASS | scope | 0.0s |
| ✅ PASS | no curly quotes in public/js/recipes.js | 0.1s |
| ✅ PASS | node --check api/**/*.js + factory scripts | 4.0s |
| ⚠️ WARN | CI node --check list covers every api file (CLAUDE.md invariant 6) | 0.1s |
| ✅ PASS | no secrets committed | 9.1s |
| ✅ PASS | npm test | 270.8s |
| ✅ PASS | task test: node --test tests/security/ | 2.7s |
| ✅ PASS | task test: npm test | 246.6s |
| ✅ PASS | build (MENU_WEEK=150) | 53.2s |
| ✅ PASS | npm run validate:plans | 2.0s |
| ✅ PASS | verify-corpus-counts | 5.2s |
| ✅ PASS | validate:budget | 1.1s |
| ✅ PASS | smoke-analytics | 9.6s |
| ✅ PASS | generated output in sync with sources | 6.8s |

## Review 2026-11-27T19:38:39.828Z — PASS @ wt:ca4c1cd5fd

4/4 ACs met; low findings: ACs unticked (fixed), unconfirmed Auth users need owner cleanup decision

<details><summary>Reviewer report</summary>

{
  "task": "GDPR-002",
  "head": "wt:ca4c1cd5fd",
  "verdict": "PASS",
  "acceptance": [
    { "ac": 1, "met": true, "evidence": "api/delete-my-data.js:129 returns 400 confirmation_required when no step; :134-139 verifyOtp + verified user email must equal requested address; only after that do deletions occur (:153, :167, :170). Tests pass: 'the old single-step deletion is gone', 'wrong, missing or reused code deletes nothing', 'someone else's code cannot delete my data', 'a verified session for a DIFFERENT address never deletes this one'." },
    { "ac": 2, "met": true, "evidence": "409 when isActive (active or null expires_at lifetime) at :146-150; signInWithOtp error → 503 (:120-124); rate limits per IP 10/h (:117), per email 3 requests/h (:118), 5 confirms/h (:131); identical {sent:true}/{deleted:true} for known/unknown emails (:126, :177); logs only error.message and email hash. Tests pass: active/lifetime 409, fails closed 503, rate limits, anti-spam per IP, no account probing, no plaintext email in any log line." },
    { "ac": 3, "met": true, "evidence": "tokens delete filtered .eq('email', verified email) (:153); events deleted by email_hash with neq AUDIT (:167); anon_id rows only where email_hash is null or equals this hash (:170); audit row insert stores only email_hash (:62). Tests pass: shared-browser (B's row survives), 'leaves every other account's token rows untouched', audit row survives deletion." },
    { "ac": 4, "met": true, "evidence": "Synthetic fixtures: user<n>@example.com, 203.0.113.9 / 10.0.x, Supabase at 127.0.0.1:9, placeholder key; fetch fake refuses non-local origins and the 'retention' test asserts only 127.0.0.1:9 was contacted. node --test tests/security/ → 79/79 pass; npm test → 'all suites green' (exit 0)." }
  ],
  "defects": [
    { "severity": "low", "verified": true, "file": "docs/autonomous/evidence/GDPR-002.md", "line": 9, "description": "All four AC lines still marked ⏳ rather than ✅ with proof pointers; `done` will refuse until filled per the file's own instructions.", "reproduction": "Read docs/autonomous/evidence/GDPR-002.md lines 9-12: each line begins 'AC<n> ⏳'." },
    { "severity": "low", "verified": false, "file": "api/delete-my-data.js", "line": 119, "description": "signInWithOtp uses shouldCreateUser: true, so any request (even never confirmed) leaves a Supabase Auth user for that address; only the confirm path removes it. Bounded by rate limits and listed in evidence as an owner action (cleanup), but it is PII accumulation outside this task's deletion path.", "reproduction": "Reasoning from :119 and :147/:174 — removeAuthUser only runs after a successful verifyOtp." }
  ],
  "tests_run": [
    { "command": "node --test tests/security/", "exit": 0 },
    { "command": "npm test", "exit": 0 },
    { "command": "node scripts/factory/gate.mjs --level full", "exit": 0 }
  ],
  "notes": "factory diff GDPR-002 --json fingerprint matches HEAD with no foreign files; all changed files in scope (offline-backends.mjs covered by grant). The full gate's WARN (api/chat.js, check-token.js, coach.js missing from CI node --check list) is pre-existing and unrelated; api/delete-my-data.js is already listed in build-check.yml:79. No frontend code in public/js calls the endpoint, so the API contract change breaks no UI."
}

</details>
