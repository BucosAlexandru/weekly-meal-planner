# NO-COMMIT mode — independent review record (2026-11-22)

Owner request: make the existing factory work without any git commit (adapt, not rebuild), with recoverable checkpoints, gate + reviewer on uncommitted changes, demonstrated restore after interruption, no overwriting of other work.

Implementation (uncommitted on `factory/v3`): `scripts/factory/lib/nocommit.mjs` (new), `scripts/factory/factory.mjs`, `scripts/factory/gate.mjs`, `scripts/factory/lib/state.mjs`, `tests/factory/nocommit-e2e.test.mjs` (new, 3 e2e tests), `docs/autonomous/AGENT_WORKFLOW.md` §3a, `docs/autonomous/REVIEWER_PROMPT.md`.

| Round | Verdict | Verified defects | Action |
|---|---|---|---|
| 1 | FAIL | 3 medium: restore could overwrite another task's file / a DONE task's evidence; adopting a pre-switch task skipped its unreviewed commits; a blocked task could not be resumed after unblock. 4 low: path traversal via forged manifest, CRLF rewrite invisible to fingerprint, ignored/evidence files invisible, staged-rename source missing from baseline | all 3 medium fixed + traversal + CRLF fixed; other lows documented as known limits; regression test 3 added |
| 2 | FAIL | 1 medium: restore could overwrite an owner edit sitting in a RUNNING task's baseline. 2 low | fixed (running tasks also own their baseline), lows fixed, test extended |
| 3 | **PASS** | 2 low (restore of a blocked task can overwrite a later owner edit when no other task is open — a pre-restore backup is kept; `.md` under evidence/ in the adoption check — documented blind spot) | accepted as known limits |

Round-3 evidence (reviewer, reproduced in throwaway repos): zero factory commits in every experiment; restore-owner-edit, restore-blocked, restore-other (DONE refused), unblock carry-forward, carry-other-edit, legacy-commit / legacy-cponly / legacy-sneaky, traversal, CRLF all behave as specified; `node --test tests/factory/` 26/26.

## Ownership grant (owner decision 2026-11-22: FD-004 may edit FD-003's uncommitted files)

| Round | Verdict | Verified defects | Action |
|---|---|---|---|
| 4 | FAIL | 1 medium: restore dropped granted paths from every owner's protection, including a RUNNING task's baseline, so a later owner edit could be overwritten and a running task's gate broken. 2 low: `..` accepted in grant globs; globs not tied to the source task | Grant overrides only the frozen ownership of stopped (DONE/BLOCKED) tasks; new `activeOwnedByOthers` always wins; path validation; §3a advises narrow globs; regression test 5 |
| 5 | **PASS** | 1 low by design: restoring a RUNNING grantee with no other active task may overwrite a later edit to a granted file (pre-restore backup kept) | accepted |

`node --test tests/factory/` → 28/28.

## Round 7 (2026-11-23): carry-forward limited to the task scope

Found while restarting PDF-002: the adopted attempt recorded out-of-scope factory files (REVIEWER_PROMPT.md, gate.mjs) as task work, so carry-forward would make them PDF-002 work and fail its scope gate. Fix: `ownCarryForward(..., scope)` now carries only files matching `[...task.scope, ...ALWAYS_IN_SCOPE]`, the same rule the scope gate uses. The carried set can only shrink. New test `tests/factory/carry-forward-scope.test.mjs`: the independent reviewer mutation-tested it (it fails without the filter). The factory suite passes 31/31.

**Independent review: PASS.** Three lows: `scope=null` keeps the old behaviour for a hypothetical future caller (the only caller always passes the scope); a granted out-of-scope file is still refused by the scope gate (unchanged); PDF-002 checkpoint #5 still names the two files until it is replaced. Predicted for PDF-002: 7 in-scope files carried, the 2 factory files stay foreign.
