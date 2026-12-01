// Runtime state for the factory (docs/autonomous/AUTONOMOUS_STATE.json).
// Pure functions only — the CLI does the I/O, the tests exercise these directly.

export const STATUSES = ['READY', 'RUNNING', 'REVIEW', 'DONE', 'BLOCKED'];

export const DEFAULT_CONFIG = {
  branch: null,            // the only branch a worker may run on (never main)
  lockTtlMinutes: 60,      // heartbeat older than this ⇒ lock is stale
  maxRepairAttempts: 2,    // failed gate/review cycles before a task is BLOCKED
  maxInterruptions: 2,     // interrupted runs before a task is BLOCKED
  maxTasksPerRun: 3,       // `next` answers STOP after this many tasks in one run
  maxRunMinutes: 120,      // `next` answers STOP after this much wall-clock
  menuWeekPin: null,       // null ⇒ derive MENU_WEEK from git (see gate.mjs)
  pilotMode: true,         // only tasks with pilot=yes are eligible until a human turns this off
  batch: null,             // { name, tasks: [ids] } — after the pilot, only these tasks, in this order
  noCommit: false,         // owner switch: work on uncommitted files (lib/nocommit.mjs), never git commit
  pushAllowed: false,
  deployAllowed: false,
};

const PRIORITY_RANK = { P0: 0, P1: 1, P2: 2, P3: 3 };
const HISTORY_CAP = 40;
const RUNS_CAP = 60;

export function emptyState() {
  return { schemaVersion: 1, config: { ...DEFAULT_CONFIG }, tasks: {}, runs: [] };
}

export function newTaskState() {
  return {
    status: 'READY', attempts: 0, repairs: 0, interruptions: 0,
    runId: null, baseCommit: null, commit: null,
    lastGate: null, lastReview: null, blockedReason: null,
    startedAt: null, completedAt: null, history: [],
  };
}

export function log(ts, event, data = {}) {
  ts.history.push({ at: data.now || new Date().toISOString(), event, ...Object.fromEntries(Object.entries(data).filter(([k]) => k !== 'now')) });
  if (ts.history.length > HISTORY_CAP) ts.history.splice(0, ts.history.length - HISTORY_CAP);
}

function initialBlock(task) {
  const parts = [];
  if (task.autonomy === 'human') parts.push('APPROVAL REQUIRED: autonomy=human');
  if (task.blockers.length) parts.push(`SPEC BLOCKER: ${task.blockers.join(', ')} unresolved`);
  return parts.length ? parts.join('; ') : null;
}

// Adds backlog tasks missing from state. Never rewrites an existing status.
export function syncTasks(state, tasks, now) {
  const added = [];
  for (const t of tasks) {
    if (state.tasks[t.id]) continue;
    const ts = newTaskState();
    const reason = initialBlock(t);
    if (reason) { ts.status = 'BLOCKED'; ts.blockedReason = reason; }
    log(ts, 'created', { now, status: ts.status });
    state.tasks[t.id] = ts;
    added.push(t.id);
  }
  const ids = new Set(tasks.map(t => t.id));
  const orphans = Object.keys(state.tasks).filter(id => !ids.has(id));
  return { added, orphans };
}

export function validateState(state, tasks) {
  const errors = [];
  if (state.schemaVersion !== 1) errors.push(`unsupported schemaVersion ${state.schemaVersion}`);
  const byId = new Map(tasks.map(t => [t.id, t]));
  let running = 0;
  for (const [id, ts] of Object.entries(state.tasks)) {
    if (!STATUSES.includes(ts.status)) errors.push(`${id}: invalid status ${ts.status}`);
    if (!byId.has(id)) errors.push(`${id}: in state but not in backlog`);
    if (ts.status === 'RUNNING') running++;
    if (ts.status === 'DONE') {
      for (const d of byId.get(id)?.deps || []) {
        if (state.tasks[d]?.status !== 'DONE') errors.push(`${id}: DONE but dependency ${d} is ${state.tasks[d]?.status}`);
      }
      if (!ts.lastGate || ts.lastGate.result !== 'PASS') errors.push(`${id}: DONE without a passing gate`);
      if (!ts.lastReview || ts.lastReview.verdict !== 'PASS') errors.push(`${id}: DONE without a passing review`);
    }
    if (ts.status === 'BLOCKED' && !ts.blockedReason) errors.push(`${id}: BLOCKED without blockedReason`);
  }
  for (const t of tasks) if (!state.tasks[t.id]) errors.push(`${t.id}: in backlog but not in state (run: factory sync)`);
  if (running > 1) errors.push(`${running} tasks RUNNING at once (max 1)`);
  for (const id of state.config.batch?.tasks || []) if (!byId.has(id)) errors.push(`batch ${state.config.batch.name}: unknown task ${id}`);
  return errors;
}

// Owner approval for running one risk=high task (state.config.approvedRuns[id]).
export function isRunApproved(state, id) {
  const a = state.config?.approvedRuns?.[id];
  return !!(a && typeof a.note === 'string' && a.note.trim());
}

// Why a task cannot be picked right now (null ⇒ eligible).
export function ineligibility(state, task) {
  const ts = state.tasks[task.id];
  if (!ts) return 'not in state';
  if (ts.status !== 'READY') return `status ${ts.status}`;
  if (task.autonomy !== 'auto') return 'autonomy=human';
  if (task.blockers.length) return `SPEC BLOCKER ${task.blockers.join(',')}`;
  // A risk=high task runs only after an explicit, per-task human approval
  // (factory approve-run <ID>); the risk rating itself is never changed.
  if (task.risk === 'high' && !isRunApproved(state, task.id)) return 'risk=high needs a human (factory approve-run)';
  if (state.config.pilotMode && !task.pilot) return 'pilot mode (only pilot=yes tasks)';
  const batch = activeBatch(state);
  if (batch && !batch.tasks.includes(task.id)) return `not in ${batch.name}`;
  const open = task.deps.filter(d => state.tasks[d]?.status !== 'DONE');
  if (open.length) return `waiting on ${open.join(',')}`;
  return null;
}

// The owner-approved batch applies once pilot mode is off.
export function activeBatch(state) {
  const b = state.config.batch;
  return !state.config.pilotMode && b?.tasks?.length ? b : null;
}

export function eligibleTasks(state, tasks) {
  const batch = activeBatch(state);
  const rank = t => batch ? batch.tasks.indexOf(t.id) : 0;
  return tasks
    .filter(t => !ineligibility(state, t))
    .sort((a, b) => (rank(a) - rank(b)) || (PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]) || (a.order - b.order));
}

function need(cond, msg) { if (!cond) throw new Error(msg); }

export function startTask(state, task, { runId, baseCommit, now }) {
  const why = ineligibility(state, task);
  need(!why, `${task.id} is not eligible: ${why}`);
  const ts = state.tasks[task.id];
  Object.assign(ts, { status: 'RUNNING', runId, baseCommit, commit: null, lastGate: null, lastReview: null, startedAt: now });
  ts.attempts++;
  log(ts, 'start', { now, runId, baseCommit });
}

function exceeded(state, ts, id, why, now) {
  if (ts.repairs > state.config.maxRepairAttempts) {
    ts.status = 'BLOCKED';
    ts.blockedReason = `${why}; repair budget exhausted (${ts.repairs - 1}/${state.config.maxRepairAttempts} repairs used) — needs a human`;
    log(ts, 'blocked', { now, reason: ts.blockedReason });
    return true;
  }
  return false;
}

export function recordGate(state, id, { result, head, level, runId, failed = [], now }) {
  const ts = state.tasks[id];
  need(ts, `unknown task ${id}`);
  ts.lastGate = { result, head, level, runId, at: now, failed };
  log(ts, 'gate', { now, result, head, level, failed });
  if (result !== 'PASS' && (ts.status === 'RUNNING' || ts.status === 'REVIEW')) {
    ts.repairs++;
    if (ts.status === 'REVIEW') ts.status = 'RUNNING';
    exceeded(state, ts, id, `gate FAIL (${failed.join(', ')})`, now);
  }
}

export function submitTask(state, id, { head, now }) {
  const ts = state.tasks[id];
  need(ts?.status === 'RUNNING', `${id} must be RUNNING to submit (is ${ts?.status})`);
  need(ts.lastGate?.result === 'PASS', `${id}: last gate did not PASS — run the gate first`);
  need(ts.lastGate.head === head, `${id}: gate ran on ${ts.lastGate.head?.slice(0, 10)} but HEAD is ${head.slice(0, 10)} — re-run the gate`);
  need(ts.baseCommit !== head, `${id}: no commit since task start — commit the implementation first`);
  ts.status = 'REVIEW';
  ts.commit = head;
  log(ts, 'submit', { now, head });
}

export function recordReview(state, id, { verdict, head, summary, now }) {
  const ts = state.tasks[id];
  need(ts?.status === 'REVIEW', `${id} must be in REVIEW to record a review (is ${ts?.status})`);
  need(['PASS', 'FAIL'].includes(verdict), `verdict must be PASS or FAIL`);
  need(head === ts.commit, `${id}: review must target the submitted commit ${ts.commit?.slice(0, 10)}`);
  ts.lastReview = { verdict, head, summary, at: now };
  log(ts, 'review', { now, verdict, head, summary });
  if (verdict === 'FAIL') {
    ts.repairs++;
    ts.status = 'RUNNING';
    exceeded(state, ts, id, `review FAIL: ${summary}`, now);
  }
}

// Builder-initiated repair of a task that is in REVIEW (e.g. a verified
// low-severity reviewer finding the builder chooses to fix before DONE).
// Counts against the repair budget exactly like a failed review, so it can
// never be used to retry indefinitely; the previous review no longer counts
// (done needs a fresh gate + review on the new commit).
export function resubmitTask(state, id, { reason, now }) {
  const ts = state.tasks[id];
  need(ts?.status === 'REVIEW', `${id} must be in REVIEW to resubmit (is ${ts?.status})`);
  need(reason && String(reason).trim(), `${id}: --reason "…" required`);
  ts.repairs++;
  ts.status = 'RUNNING';
  ts.lastReview = null;
  log(ts, 'resubmit', { now, reason, from: ts.commit });
  exceeded(state, ts, id, `resubmit: ${reason}`, now);
}

// Every acceptance criterion n needs a line "- AC<n> ✅ — <evidence>" in the evidence file.
export function missingAcceptanceEvidence(task, evidenceText) {
  const missing = [];
  task.acceptance.forEach((_, i) => {
    const n = i + 1;
    const re = new RegExp(`^\\s*(?:[-*]\\s*)?(?:\\*\\*)?AC\\s*${n}\\b[^\\n]*✅`, 'im');
    if (!re.test(evidenceText || '')) missing.push(`AC${n}`);
  });
  return missing;
}

export function completeTask(state, task, { head, evidenceText, evidencePath, now }) {
  const ts = state.tasks[task.id];
  need(ts?.status === 'REVIEW', `${task.id} must be in REVIEW (is ${ts?.status})`);
  need(ts.commit === head, `${task.id}: HEAD ${head.slice(0, 10)} is not the reviewed commit ${ts.commit?.slice(0, 10)}`);
  need(ts.lastGate?.result === 'PASS' && ts.lastGate.head === head, `${task.id}: no passing gate on HEAD`);
  need(ts.lastReview?.verdict === 'PASS' && ts.lastReview.head === head, `${task.id}: no passing review on HEAD`);
  const missing = missingAcceptanceEvidence(task, evidenceText);
  need(!missing.length, `${task.id}: evidence ${evidencePath} lacks ${missing.join(', ')} (need "ACn … ✅" lines)`);
  ts.status = 'DONE';
  ts.completedAt = now;
  log(ts, 'done', { now, head, evidence: evidencePath });
}

export function blockTask(state, id, { reason, now }) {
  const ts = state.tasks[id];
  need(ts, `unknown task ${id}`);
  need(ts.status !== 'DONE', `${id} is DONE; cannot block`);
  need(reason && reason.trim(), 'a reason is required');
  ts.status = 'BLOCKED';
  ts.blockedReason = reason.trim();
  log(ts, 'blocked', { now, reason: ts.blockedReason });
}

// Human action. By default resets the repair budget so the worker gets a
// fresh attempt; keepBudget keeps the attempt history (repairs/interruptions)
// when the owner wants any further failure to block again.
export function unblockTask(state, id, { note, now, keepBudget = false }) {
  const ts = state.tasks[id];
  need(ts?.status === 'BLOCKED', `${id} is not BLOCKED`);
  ts.status = 'READY';
  ts.blockedReason = null;
  if (!keepBudget) { ts.repairs = 0; ts.interruptions = 0; }
  log(ts, 'unblocked', { now, note, keepBudget, repairs: ts.repairs });
}

// Tasks left RUNNING/REVIEW by a run that is no longer alive.
// commitsSinceBase(baseCommit, id, ts) → array of commit shas on the branch since task start
// (no-commit mode: the task's changed files). headCommit is a sha, or a function
// (id, ts) → sha/fingerprint (no-commit mode: per-task working-tree fingerprint).
export function recoverInterrupted(state, { currentRunId, commitsSinceBase, headCommit: headOf, recoveryRef, now }) {
  const actions = [];
  for (const [id, ts] of Object.entries(state.tasks)) {
    if (!['RUNNING', 'REVIEW'].includes(ts.status) || ts.runId === currentRunId) continue;
    const from = ts.runId;
    ts.interruptions++;
    if (ts.status === 'RUNNING') {
      const headCommit = typeof headOf === 'function' ? headOf(id, ts) : headOf;
      const commits = ts.baseCommit ? commitsSinceBase(ts.baseCommit, id, ts) : [];
      if (commits.length && ts.lastGate?.result === 'PASS' && ts.lastGate.head === headCommit) {
        // Interrupted between gate and submit: the gated commit is intact.
        ts.status = 'REVIEW';
        ts.commit = headCommit;
      } else if (commits.length) {
        // Implementation commits exist but were never gated: keep them, re-gate.
        ts.status = 'RUNNING';
      } else {
        ts.status = 'READY';
      }
    }
    ts.runId = currentRunId;
    log(ts, 'recovered', { now, fromRun: from, status: ts.status, recoveryRef });
    if (ts.interruptions > state.config.maxInterruptions) {
      ts.status = 'BLOCKED';
      ts.blockedReason = `interrupted ${ts.interruptions} times (last run ${from}) — needs a human`;
      log(ts, 'blocked', { now, reason: ts.blockedReason });
    }
    actions.push({ id, fromRun: from, status: ts.status });
  }
  return actions;
}

export function addRun(state, run) {
  state.runs.push(run);
  if (state.runs.length > RUNS_CAP) state.runs.splice(0, state.runs.length - RUNS_CAP);
}

export function serialize(state) {
  return JSON.stringify(state, null, 2) + '\n';
}
