// Unit tests for the factory backlog parser and state machine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBacklog, validateBacklog } from '../../scripts/factory/lib/backlog.mjs';
import {
  emptyState, syncTasks, eligibleTasks, startTask, recordGate, submitTask, recordReview,
  completeTask, blockTask, unblockTask, recoverInterrupted, validateState, missingAcceptanceEvidence, resubmitTask,
} from '../../scripts/factory/lib/state.mjs';
import { globToRegExp, matchesAny } from '../../scripts/factory/lib/glob.mjs';

const block = (id, meta, extra = '') => `### ${id} — Task ${id}

**Meta:** ${meta}
**Scope:** \`scripts/${id.toLowerCase()}/**\`, \`tests/${id.toLowerCase()}/*.test.mjs\`

**Goal.** Something.

**Acceptance criteria:**
1. First criterion.
2. Second criterion.

**Test commands:**
- \`node -e "process.exit(0)"\`
${extra}`;

const MD = [
  '# Backlog', '', '## Area', '',
  block('AA-001', 'area=1 · priority=P2 · risk=low · deps=none · gate=quick · autonomy=auto'),
  block('AA-002', 'area=1 · priority=P1 · risk=low · deps=AA-001 · gate=full · autonomy=auto'),
  block('AA-003', 'area=2 · priority=P0 · risk=medium · deps=none · gate=quick · autonomy=auto · blocker=SB-01'),
  block('AA-004', 'area=2 · priority=P0 · risk=high · deps=none · gate=quick · autonomy=human'),
  block('AA-005', 'area=2 · priority=P1 · risk=low · deps=none · gate=quick · autonomy=auto · pilot=yes'),
  '```', '### ZZ-999 — inside a code fence, not a task', '```',
].join('\n');

const NOW = '2026-10-14T10:00:00.000Z';

test('parses task blocks, ignores fenced examples', () => {
  const tasks = parseBacklog(MD);
  assert.deepEqual(tasks.map(t => t.id), ['AA-001', 'AA-002', 'AA-003', 'AA-004', 'AA-005']);
  const t2 = tasks[1];
  assert.equal(t2.priority, 'P1');
  assert.deepEqual(t2.deps, ['AA-001']);
  assert.deepEqual(t2.scope, ['scripts/aa-002/**', 'tests/aa-002/*.test.mjs']);
  assert.equal(t2.acceptance.length, 2);
  assert.deepEqual(t2.tests, ['node -e "process.exit(0)"']);
  assert.deepEqual(tasks[2].blockers, ['SB-01']);
  assert.deepEqual(validateBacklog(tasks), []);
});

test('reports malformed blocks, unknown deps and cycles', () => {
  const bad = parseBacklog([
    '### BB-001 — no meta', '', 'text',
    block('BB-002', 'area=1 · priority=P9 · risk=low · deps=BB-404 · gate=quick · autonomy=auto'),
    block('BB-003', 'area=1 · priority=P1 · risk=low · deps=BB-004 · gate=quick · autonomy=auto'),
    block('BB-004', 'area=1 · priority=P1 · risk=low · deps=BB-003 · gate=quick · autonomy=auto'),
  ].join('\n'));
  const errs = validateBacklog(bad).join('\n');
  assert.match(errs, /BB-001.*missing \*\*Meta:\*\* line/);
  assert.match(errs, /BB-002.*priority=P9/);
  assert.match(errs, /BB-002: unknown dependency BB-404/);
  assert.match(errs, /dependency cycle: BB-003 -> BB-004 -> BB-003/);
});

test('sync blocks human/spec-blocked tasks; eligibility honours priority, deps, blockers', () => {
  const tasks = parseBacklog(MD);
  const s = emptyState();
  syncTasks(s, tasks, NOW);
  assert.equal(s.tasks['AA-003'].status, 'BLOCKED');
  assert.match(s.tasks['AA-003'].blockedReason, /SPEC BLOCKER: SB-01/);
  assert.equal(s.tasks['AA-004'].status, 'BLOCKED');
  assert.match(s.tasks['AA-004'].blockedReason, /APPROVAL REQUIRED/);
  // pilot mode (default on): only pilot=yes tasks are eligible
  assert.deepEqual(eligibleTasks(s, tasks).map(t => t.id), ['AA-005']);
  s.config.pilotMode = false;
  // AA-005 (P1) before AA-001 (P2); AA-002 waits on AA-001.
  assert.deepEqual(eligibleTasks(s, tasks).map(t => t.id), ['AA-005', 'AA-001']);
  s.tasks['AA-001'].status = 'DONE';
  assert.deepEqual(eligibleTasks(s, tasks).map(t => t.id), ['AA-002', 'AA-005']);
  // sync never overwrites runtime status
  syncTasks(s, tasks, NOW);
  assert.equal(s.tasks['AA-001'].status, 'DONE');
});

const fresh = tasks => { const s = emptyState(); s.config.pilotMode = false; syncTasks(s, tasks, NOW); return s; };

test('batch: inactive during pilot mode, then the only queue, in batch order', () => {
  const tasks = parseBacklog(MD);
  const s = emptyState(); syncTasks(s, tasks, NOW);
  s.config.batch = { name: 'b2', tasks: ['AA-001', 'AA-002', 'AA-005'] };
  assert.deepEqual(eligibleTasks(s, tasks).map(t => t.id), ['AA-005'], 'pilot mode still restricts to pilot tasks');
  s.config.pilotMode = false;
  // batch order wins over priority (AA-005 is P1, AA-001 P2); AA-002 still waits on AA-001
  assert.deepEqual(eligibleTasks(s, tasks).map(t => t.id), ['AA-001', 'AA-005']);
  s.config.batch.tasks = ['AA-001'];
  assert.deepEqual(eligibleTasks(s, tasks).map(t => t.id), ['AA-001'], 'tasks outside the batch are not eligible');
  s.config.batch.tasks = ['AA-001', 'ZZ-404'];
  assert.match(validateState(s, tasks).join('\n'), /batch b2: unknown task ZZ-404/);
});

test('happy path RUNNING → REVIEW → DONE requires gate, review and AC evidence on HEAD', () => {
  const tasks = parseBacklog(MD);
  const t = tasks[0];
  const s = fresh(tasks);
  startTask(s, t, { runId: 'r1', baseCommit: 'base', now: NOW });
  assert.throws(() => submitTask(s, t.id, { head: 'c1', now: NOW }), /last gate did not PASS/);
  recordGate(s, t.id, { result: 'PASS', head: 'c1', level: 'quick', runId: 'r1', now: NOW });
  assert.throws(() => submitTask(s, t.id, { head: 'c2', now: NOW }), /re-run the gate/);
  submitTask(s, t.id, { head: 'c1', now: NOW });
  assert.equal(s.tasks[t.id].status, 'REVIEW');
  recordReview(s, t.id, { verdict: 'PASS', head: 'c1', summary: 'ok', now: NOW });
  const partial = '- AC1 ✅ — test x\n- AC2 ⏳ — Second criterion.';
  assert.deepEqual(missingAcceptanceEvidence(t, partial), ['AC2']);
  assert.throws(() => completeTask(s, t, { head: 'c1', evidenceText: partial, evidencePath: 'e.md', now: NOW }), /lacks AC2/);
  completeTask(s, t, { head: 'c1', evidenceText: '- AC1 ✅ — a\n- AC2 ✅ — b', evidencePath: 'e.md', now: NOW });
  assert.equal(s.tasks[t.id].status, 'DONE');
  assert.deepEqual(validateState(s, tasks), []);
});

test('repair budget: third failure blocks the task', () => {
  const tasks = parseBacklog(MD);
  const t = tasks[0];
  const s = fresh(tasks);
  startTask(s, t, { runId: 'r1', baseCommit: 'base', now: NOW });
  recordGate(s, t.id, { result: 'FAIL', head: 'c1', level: 'quick', runId: 'r1', failed: ['npm test'], now: NOW });
  assert.equal(s.tasks[t.id].status, 'RUNNING');
  recordGate(s, t.id, { result: 'PASS', head: 'c2', level: 'quick', runId: 'r1', now: NOW });
  submitTask(s, t.id, { head: 'c2', now: NOW });
  recordReview(s, t.id, { verdict: 'FAIL', head: 'c2', summary: 'AC2 unmet', now: NOW });
  assert.equal(s.tasks[t.id].status, 'RUNNING');
  assert.equal(s.tasks[t.id].repairs, 2);
  recordGate(s, t.id, { result: 'FAIL', head: 'c3', level: 'quick', runId: 'r1', failed: ['scope'], now: NOW });
  assert.equal(s.tasks[t.id].status, 'BLOCKED');
  assert.match(s.tasks[t.id].blockedReason, /repair budget exhausted/);
  s.tasks[t.id].status = 'BLOCKED'; s.tasks[t.id].blockedReason = 'x';
  unblockTask(s, t.id, { note: 'owner keeps history', now: NOW, keepBudget: true });
  assert.equal(s.tasks[t.id].status, 'READY');
  assert.equal(s.tasks[t.id].repairs, 3, 'keepBudget preserves the attempt history');
  s.tasks[t.id].status = 'BLOCKED'; s.tasks[t.id].blockedReason = 'x';
  unblockTask(s, t.id, { note: 'human fixed spec', now: NOW });
  assert.equal(s.tasks[t.id].status, 'READY');
  assert.equal(s.tasks[t.id].repairs, 0);
});

test('recoverInterrupted: READY when nothing committed, REVIEW when gated commit exists, BLOCKED after repeated interruptions', () => {
  const tasks = parseBacklog(MD);
  const s = fresh(tasks);
  startTask(s, tasks[0], { runId: 'dead', baseCommit: 'b0', now: NOW });
  let acts = recoverInterrupted(s, { currentRunId: 'r2', commitsSinceBase: () => [], headCommit: 'b0', now: NOW });
  assert.deepEqual(acts, [{ id: 'AA-001', fromRun: 'dead', status: 'READY' }]);

  startTask(s, tasks[0], { runId: 'dead2', baseCommit: 'b0', now: NOW });
  recordGate(s, 'AA-001', { result: 'PASS', head: 'c1', level: 'quick', runId: 'dead2', now: NOW });
  acts = recoverInterrupted(s, { currentRunId: 'r3', commitsSinceBase: () => ['c1'], headCommit: 'c1', now: NOW });
  assert.equal(s.tasks['AA-001'].status, 'REVIEW');
  assert.equal(s.tasks['AA-001'].commit, 'c1');
  assert.equal(s.tasks['AA-001'].runId, 'r3');

  s.tasks['AA-001'].runId = 'dead3';
  recoverInterrupted(s, { currentRunId: 'r4', commitsSinceBase: () => ['c1'], headCommit: 'c1', now: NOW });
  assert.equal(s.tasks['AA-001'].status, 'BLOCKED');
  assert.match(s.tasks['AA-001'].blockedReason, /interrupted 3 times/);
});

test('blockTask refuses DONE tasks and requires a reason', () => {
  const tasks = parseBacklog(MD);
  const s = emptyState(); syncTasks(s, tasks, NOW);
  assert.throws(() => blockTask(s, 'AA-001', { reason: ' ', now: NOW }), /reason is required/);
  s.tasks['AA-001'].status = 'DONE';
  assert.throws(() => blockTask(s, 'AA-001', { reason: 'x', now: NOW }), /DONE/);
});

test('scope globs', () => {
  assert.ok(matchesAny('scripts/aa/x/y.mjs', ['scripts/aa/**']));
  assert.ok(matchesAny('tests/a.test.mjs', ['tests/*.test.mjs']));
  assert.ok(!matchesAny('tests/sub/a.test.mjs', ['tests/*.test.mjs']));
  assert.ok(matchesAny('docs/autonomous/evidence/X.md', ['docs/autonomous/**']));
  assert.ok(matchesAny('a.md', ['**/*.md']));
  assert.ok(!globToRegExp('public/js/*.js').test('public/js/sub/x.js'));
});

test("resubmit: REVIEW → RUNNING for a builder repair, counts against the budget, voids the old review", () => {
  const tasks = parseBacklog(MD);
  const t = tasks[0];
  const s = fresh(tasks);
  startTask(s, t, { runId: "r1", baseCommit: "base", now: NOW });
  assert.throws(() => resubmitTask(s, t.id, { reason: "x", now: NOW }), /must be in REVIEW/);
  recordGate(s, t.id, { result: "PASS", head: "c1", level: "quick", runId: "r1", now: NOW });
  submitTask(s, t.id, { head: "c1", now: NOW });
  recordReview(s, t.id, { verdict: "PASS", head: "c1", summary: "ok with a low note", now: NOW });
  assert.throws(() => resubmitTask(s, t.id, { reason: "  ", now: NOW }), /--reason/);
  resubmitTask(s, t.id, { reason: "fix the low finding", now: NOW });
  assert.equal(s.tasks[t.id].status, "RUNNING");
  assert.equal(s.tasks[t.id].repairs, 1);
  assert.equal(s.tasks[t.id].lastReview, null, "the earlier PASS no longer counts");
  assert.equal(s.tasks[t.id].history.at(-1).event, "resubmit");
  recordGate(s, t.id, { result: "PASS", head: "c2", level: "quick", runId: "r1", now: NOW });
  submitTask(s, t.id, { head: "c2", now: NOW });
  const ev = '- AC1 ✅ — a\n- AC2 ✅ — b';
  assert.throws(() => completeTask(s, t, { head: "c2", evidenceText: ev, evidencePath: "e.md", now: NOW }), /no passing review on HEAD/);
  recordReview(s, t.id, { verdict: "PASS", head: "c2", summary: "round 2", now: NOW });
  completeTask(s, t, { head: "c2", evidenceText: ev, evidencePath: "e.md", now: NOW });
  assert.equal(s.tasks[t.id].status, "DONE");
});

test("resubmit cannot bypass the repair budget", () => {
  const tasks = parseBacklog(MD);
  const t = tasks[0];
  const s = fresh(tasks);
  startTask(s, t, { runId: "r1", baseCommit: "base", now: NOW });
  for (let i = 1; i <= 3; i++) {
    recordGate(s, t.id, { result: "PASS", head: "c" + i, level: "quick", runId: "r1", now: NOW });
    submitTask(s, t.id, { head: "c" + i, now: NOW });
    resubmitTask(s, t.id, { reason: "again " + i, now: NOW });
  }
  assert.equal(s.tasks[t.id].status, "BLOCKED");
  assert.match(s.tasks[t.id].blockedReason, /repair budget exhausted/);
});
