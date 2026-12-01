# Evidence — GDPR-003: Privacy page, terms and public deletion form (step 1: drafts for the lawyer)

Backlog: IMPLEMENTATION_BACKLOG.md line 967 · area X · P2 · risk high · gate full

## Acceptance criteria

Replace ⏳ with ✅ and a one-line pointer to the proof (test name, command output, file:line). `done` refuses while any AC lacks ✅.

- AC1 ✅ — staged/GDPR-003/POLITICA_CONFIDENTIALITATE_DRAFT_RO.md (§2 D10 retention only as "propunere D10 … [DE VALIDAT JURIDIC]", new row for AC-003 Supabase Auth users of buyers, §3 Brevo as proposal, §5 code limits, §7 recovery session in localStorage) and TERMENI_SI_CONDITII_DRAFT_RO.md (§2 SF-004/D14 provisional allergen wording, §3 recovery by code without new payment, §5 code limits). Company data, legal bases, final periods and choices remain [DE COMPLETAT]/[DE DECIS]/[DE VALIDAT JURIDIC] markers. Repair 2 (review-2): every AC-003 statement now describes the factory code exactly — server-side recovery exists, the site does not use it yet, and the legacy typed-email path still grants Premium; such sentences carry [LA LANSARE AC-003] (question A31). Headers + README step 0 state that GDPR-002, SEC-003, SF-004, AC-003 are factory code not yet on main (checked: git show origin/main has no verifyOtp in delete-my-data.js, no POST in check-access.js, no verify-access.js, no diet-filter.js). Self-audit of every factual sentence vs code: localStorage list completed (mp:plan-cart, mp:favorites, pdfCount/pdfFirst), sessionStorage on recipe pages (content.js), SEC-003 wording (server still accepts the old URL format), vegan/vegetarian wording = filter rule of diet-filter.js:80-81 (not a display claim).
- AC2 ✅ — staged/GDPR-003/INTREBARI_JURIST.md: 31 questions A–G (B8 DPO, B12 HMAC, B14 IP commitment added in repair 1; A31 AC-003 launch confirmation in repair 2). Traceability table generated from line content by scratch script: 44 marker lines (incl. [LA LANSARE]) of both drafts, 0 unmapped, every referenced question exists. Deletion form = D20, lifetime 409 = D18.
- AC3 ✅ — staged/GDPR-003/README.md: changes vs GDPR-002 drafts, owner inputs (section A), order company data → lawyer → RO final → 13 translations → public pages + form (GDPR-002 endpoint) → Brevo SMTP in Supabase Auth. factory diff GDPR-003 --stat: only staged/GDPR-003/** files; nothing in public/.

## Implementation notes

- Repair 1 (review-1 FAIL): missing lawyer questions added with a full marker→question trace; P §2 recovery Auth-user row corrected (not deleted automatically, only on a deletion request — verify-access.js:103 / delete-my-data.js:98).
- Docs-only, Romanian (owner + lawyer audience). Facts about AC-003 and SF-004 are from the factory code (api/verify-access.js, public/js/diet-filter.js), both local and not deployed; the drafts say "dacă funcția e lansată" where a feature is not live.

## Gate runs

_Started attempt 1 in r-20261130-073451-9497 at 2026-11-30T07:35:07.312Z (base 31dde5ccaf)._
_No-commit mode: baseline checkpoint #1; 5663 pre-existing uncommitted file(s) are off-limits to this task: .github/workflows/build-check.yml, CLAUDE.md, api/_lib/requirePremium.js, api/_lib/verifiedIdentity.js, api/chat.js, api/check-access.js, api/check-token.js, api/coach.js, api/create-checkout-session.js, api/delete-my-data.js, api/generate-pdf.js, api/stripe-webhook.js …._

### Gate 2026-11-30T07:44:29.239Z — PASS (full) @ wt:828ee234a1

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
| ✅ PASS | node --check api/**/*.js + factory scripts | 2.1s |
| ⚠️ WARN | CI node --check list covers every api file (CLAUDE.md invariant 6) | 0.1s |
| ✅ PASS | no secrets committed | 6.0s |
| ✅ PASS | npm test | 185.8s |
| ✅ PASS | task test: npm test | 181.8s |
| ✅ PASS | build (MENU_WEEK=150) | 40.3s |
| ✅ PASS | npm run validate:plans | 1.2s |
| ✅ PASS | verify-corpus-counts | 3.5s |
| ✅ PASS | validate:budget | 0.6s |
| ✅ PASS | smoke-analytics | 6.4s |
| ✅ PASS | generated output in sync with sources | 4.9s |

## Review 2026-11-30T07:54:10.630Z — FAIL @ wt:828ee234a1

Review-1 FAIL: AC2 question list misses DPO, HMAC hash basis, IP-retention commitment; low: Auth-user retention wording inaccurate.

<details><summary>Reviewer report</summary>

{
  "task": "GDPR-003",
  "head": "wt:828ee234a1",
  "verdict": "FAIL",
  "acceptance": [
    { "ac": 1, "met": true, "evidence": "Drafts in staged/GDPR-003/: POLITICA section 2 lines 26-33 give every D10 retention only as 'propunere D10 ... [DE VALIDAT JURIDIC]'; line 28 AC-003 Auth-user row matches api/verify-access.js:8-11,102-103; Brevo proposal section 3 line 50; section 5 lines 74-76 code limits match verify-access.js:38-40; TERMENI section 2 lines 21-27 match diet-filter.js. No invented company data, legal basis or period." },
    { "ac": 2, "met": false, "evidence": "INTREBARI_JURIST.md 26 questions A-G incl. deletion form (Q16) and lifetime/409 (Q14), but misses open markers: DPO required? (POLITICA:18), legal basis of the HMAC email hash (POLITICA:32), IP-retention commitment (POLITICA:34)." },
    { "ac": 3, "met": true, "evidence": "README lines 13-28 changes vs GDPR-002, line 32 owner inputs, lines 36-41 order incl. GDPR-002 endpoint and Brevo SMTP; diff --stat 4 added files under staged/GDPR-003/; nothing in public/." }
  ],
  "defects": [
    { "severity": "medium", "verified": true, "file": "docs/autonomous/reports/staged/GDPR-003/INTREBARI_JURIST.md", "line": 6, "description": "Question list incomplete (AC2 'every open legal question'): no question for DPO (art. 37, P section 1), HMAC email hash legal basis (P section 2), IP-retention commitment (P section 2).", "reproduction": "POLITICA:18, :32, :34 markers vs the 26 questions; Q10 covers only IP legal basis." },
    { "severity": "low", "verified": true, "file": "docs/autonomous/reports/staged/GDPR-003/POLITICA_CONFIDENTIALITATE_DRAFT_RO.md", "line": 28, "description": "Says the recovery Auth user stays 'while the subscription exists'; code keeps it indefinitely until a deletion request (delete-my-data.js:98).", "reproduction": "verify-access.js:103 creates; only removal path delete-my-data.js:98." }
  ],
  "tests_run": [
    { "command": "npm test", "exit": 0 },
    { "command": "node scripts/factory/gate.mjs --level full", "exit": 0 },
    { "command": "node scripts/factory/factory.mjs diff GDPR-003 --json", "exit": 0 }
  ],
  "notes": "Fingerprint matches; docs-only, in scope, full gate passes. AC2 not met because three open markers lack a question."
}

</details>

### Gate 2026-11-30T08:02:52.584Z — PASS (full) @ wt:adf5f195bb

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
| ✅ PASS | node --check api/**/*.js + factory scripts | 2.1s |
| ⚠️ WARN | CI node --check list covers every api file (CLAUDE.md invariant 6) | 0.1s |
| ✅ PASS | no secrets committed | 5.7s |
| ✅ PASS | npm test | 180.1s |
| ✅ PASS | task test: npm test | 179.0s |
| ✅ PASS | build (MENU_WEEK=150) | 38.9s |
| ✅ PASS | npm run validate:plans | 1.2s |
| ✅ PASS | verify-corpus-counts | 3.8s |
| ✅ PASS | validate:budget | 0.6s |
| ✅ PASS | smoke-analytics | 6.1s |
| ✅ PASS | generated output in sync with sources | 4.9s |

## Review 2026-11-30T08:13:26.170Z — FAIL @ wt:adf5f195bb

Review-2 FAIL: POLITICA states verified-only Premium recovery (and a recovery session in localStorage) as current fact; legacy unverified path still active and no recovery UI exists.

<details><summary>Reviewer report</summary>

{
  "task": "GDPR-003",
  "head": "wt:adf5f195bb",
  "verdict": "FAIL",
  "acceptance": [
    {
      "ac": 1,
      "met": false,
      "evidence": "D10 values correctly marked as proposals (POLITICA:26-33,:50); recovery Auth-user row matches verify-access.js:102-103 / delete-my-data.js:98; SF-004 wording matches diet-filter.js. But POLITICA:74 and :38 state verified-only Premium recovery as current fact while api/check-access.js:50-117 legacy path still grants active for a typed email (evidence/AC-003.md:25); recovery session in localStorage (POLITICA:67,:86) has no client code."
    },
    {
      "ac": 2,
      "met": true,
      "evidence": "30 questions A-G incl. D20 deletion form, D18 lifetime 409; reviewer script: 0 untraced of 41 marker lines; B8/B12/B14 present."
    },
    {
      "ac": 3,
      "met": true,
      "evidence": "README:13-28 changes, :30-32 owner inputs, :34-41 order; diff only 4 files under staged/GDPR-003/; nothing in public/."
    }
  ],
  "defects": [
    {
      "severity": "medium",
      "verified": true,
      "file": "docs/autonomous/reports/staged/GDPR-003/POLITICA_CONFIDENTIALITATE_DRAFT_RO.md",
      "line": 74,
      "description": "States as current fact (no marker/qualifier) that Premium on a new device is granted only after email-code confirmation; line 38 likewise. Legacy unverified body-email path still grants Premium.",
      "reproduction": "api/check-access.js:50-117 without Bearer returns active from tokens rows for any typed email; evidence/AC-003.md:25."
    },
    {
      "severity": "low",
      "verified": true,
      "file": "docs/autonomous/reports/staged/GDPR-003/POLITICA_CONFIDENTIALITATE_DRAFT_RO.md",
      "line": 86,
      "description": "localStorage list (also line 67) includes recovery session as current behaviour; no client code exists.",
      "reproduction": "grep verify-access / refresh_token in public/**/*.js: no matches."
    }
  ],
  "tests_run": [
    {
      "command": "node scripts/factory/factory.mjs diff GDPR-003 --json",
      "exit": 0
    },
    {
      "command": "npm test",
      "exit": 0
    },
    {
      "command": "node scripts/factory/gate.mjs --level full",
      "exit": 0
    },
    {
      "command": "node scratch_phase2/review/gdpr003-markers.mjs",
      "exit": 0
    }
  ],
  "notes": "Fingerprint matches; docs-only, in scope; review-1 defects fixed. Remaining blocker: AC-003 security claims in POLITICA describe the planned verified-only state as current fact."
}

</details>

### Gate 2026-11-30T08:24:03.470Z — PASS (full) @ wt:09b1fdba6a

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
| ✅ PASS | node --check api/**/*.js + factory scripts | 2.0s |
| ⚠️ WARN | CI node --check list covers every api file (CLAUDE.md invariant 6) | 0.1s |
| ✅ PASS | no secrets committed | 5.8s |
| ✅ PASS | npm test | 179.5s |
| ✅ PASS | task test: npm test | 180.1s |
| ✅ PASS | build (MENU_WEEK=150) | 39.3s |
| ✅ PASS | npm run validate:plans | 1.2s |
| ✅ PASS | verify-corpus-counts | 3.5s |
| ✅ PASS | validate:budget | 0.7s |
| ✅ PASS | smoke-analytics | 6.3s |
| ✅ PASS | generated output in sync with sources | 4.8s |

## Review 2026-11-30T08:33:38.870Z — PASS @ wt:09b1fdba6a

Review-3 PASS 3/3 after 2 repairs; 1 low note (non-standard [DE CONFIRMAT]/[DE VERIFICAT] markers, all traced).

<details><summary>Reviewer report</summary>

{
  "task": "GDPR-003",
  "head": "wt:09b1fdba6a",
  "verdict": "PASS",
  "acceptance": [
    {
      "ac": 1,
      "met": true,
      "evidence": "POLITICA lines 28-35 and 52: every D10 retention and Brevo only as propunere D10 ... [DE VALIDAT JURIDIC]; P:30 AC-003 row matches verify-access.js:8-11,102-103 and delete-my-data.js:98; code limits P:76-79 match verify-access.js:38-40; AC-003 statements state the legacy unverified path still grants Premium (P:40, P:79) and carry [LA LANSARE AC-003]; T section 2 allergen/vegan wording matches diet-filter.js:75-84; no invented company data, bases or periods."
    },
    {
      "ac": 2,
      "met": true,
      "evidence": "31 questions A-G; deletion form D20, lifetime 409 D18 (delete-my-data.js:21,149); reviewer trace script: 44 marker lines, 44 traced, 0 unmapped, no stale rows, all referenced questions exist."
    },
    {
      "ac": 3,
      "met": true,
      "evidence": "README:13-28 changes, :30-32 owner inputs, :34-42 order incl. step 0 integration; diff only 4 files under staged/GDPR-003/, nothing in public/."
    }
  ],
  "defects": [
    {
      "severity": "low",
      "verified": true,
      "file": "docs/autonomous/reports/staged/GDPR-003/POLITICA_CONFIDENTIALITATE_DRAFT_RO.md",
      "line": 36,
      "description": "Non-standard markers [DE CONFIRMAT] (P:36, P:43) and [DE VERIFICAT] (T:32) besides the three AC1 kinds; all still traced (B14, A7, A5).",
      "reproduction": "node scratch_phase2/review/gdpr003_trace.mjs marker kinds."
    }
  ],
  "tests_run": [
    {
      "command": "node scripts/factory/factory.mjs diff GDPR-003 --json",
      "exit": 0
    },
    {
      "command": "npm test",
      "exit": 0
    },
    {
      "command": "node scripts/factory/gate.mjs --level full",
      "exit": 0
    },
    {
      "command": "node scratch_phase2/review/gdpr003_trace.mjs",
      "exit": 0
    }
  ],
  "notes": "Fingerprint matches; docs-only, in scope; review-2 defects fixed. Pre-existing CI node --check WARN unrelated."
}

</details>
