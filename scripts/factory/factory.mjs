#!/usr/bin/env node
// Meal-Planner autonomous factory — state machine + lock CLI.
// Protocol: docs/autonomous/AGENT_WORKFLOW.md. Run `node scripts/factory/factory.mjs help`.
import fs from 'node:fs';
import { git, gitTry, head, commitsSince, isAncestor, changedFilesBetween } from './lib/git.mjs';
import { validateBacklog } from './lib/backlog.mjs';
import { matchesAny } from './lib/glob.mjs';
import {
  emptyState, syncTasks, validateState, eligibleTasks, ineligibility, startTask, submitTask,
  recordReview, completeTask, blockTask, unblockTask, recoverInterrupted, addRun, resubmitTask, STATUSES, isRunApproved,
} from './lib/state.mjs';
import { acquire, heartbeat, release, forceRelease, readLock, lockPaths, lockAgeMinutes } from './lib/lock.mjs';
import {
  loadContext, saveState, appendProgress, appendEvidence, evidencePath, dirtyWork, operationInProgress, now,
  STATE_REL, PROGRESS_REL, EVIDENCE_REL, BOOKKEEPING, PROTECTED_BRANCHES, isCheckpointPath,
} from './lib/context.mjs';
import {
  isNoCommit, captureBaseline, writeBaseline, writeCheckpoint, taskChanges, listCheckpoints, verifyCheckpoint,
  compareToWorktree, pickCheckpoint, restoreCheckpoint, taskPatch, shortFp, ownCarryForward, ownedByOthers, activeOwnedByOthers,
} from './lib/nocommit.mjs';

const TRAILER = 'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>';

function parseArgs(argv) {
  const pos = []; const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
      flags[k] = v;
    } else pos.push(a);
  }
  return { pos, flags };
}

class Exit extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const fail = (msg, code = 1) => { throw new Exit(code, msg); };
const iso = () => now().toISOString();
const short = sha => (sha || '').slice(0, 10);

function requireState(ctx) {
  if (!ctx.state) fail(`no ${STATE_REL} — run: node scripts/factory/factory.mjs init`);
}

function requireBranch(ctx) {
  const want = ctx.state.config.branch;
  if (!ctx.branch) fail('detached HEAD — the factory only runs on its bound branch');
  if (PROTECTED_BRANCHES.includes(ctx.branch)) fail(`refusing to run on protected branch "${ctx.branch}"`);
  if (!want) fail('no factory branch bound — a human runs: factory bind --branch <name>');
  if (ctx.branch !== want) fail(`on branch "${ctx.branch}" but the factory is bound to "${want}"`);
}

function requireRun(ctx, flags) {
  const runId = flags.run;
  if (!runId || runId === true) fail('--run <RUN_ID> is required (printed by preflight)');
  heartbeat({ commonDir: ctx.common, runId, now: now() });
  return runId;
}

function taskById(ctx, id) {
  const t = ctx.tasks.find(x => x.id === id);
  if (!t) fail(`unknown task ${id}`);
  return t;
}

// The commit review/done act on. Normally HEAD. When only checkpoint files
// (state, progress, evidence, owner journal — isCheckpointPath) were committed
// on top of the submitted commit — e.g. the checkpoint a 'finish' writes when a
// run ends with the task still in REVIEW — the gated and reviewed code is
// unchanged, so the submitted commit stands. Any other change (source, report,
// backlog) means HEAD is used and the checks refuse as before.
function reviewedCommit(root, ts) {
  const h = head(root);
  if (!ts?.commit || h === ts.commit || !isAncestor(ts.commit, h, root)) return { commit: h, viaCheckpoints: false };
  const files = changedFilesBetween(ts.commit, h, root);
  if (files.length && files.every(isCheckpointPath)) return { commit: ts.commit, viaCheckpoints: true, files };
  return { commit: h, viaCheckpoints: false };
}

function currentRun(ctx, runId) {
  return ctx.state.runs.find(r => r.runId === runId);
}

// No-commit mode: the task's working-tree changes. HEAD must not move while a
// task runs (nothing may be committed), and the fingerprint stands in for the
// commit sha everywhere a commit used to be pinned.
function wtChanges(ctx, ts) {
  const ch = taskChanges(ctx, ts);
  if (ch.headMoved) fail(`HEAD moved since task start (${short(ts.baseline.head)} → ${short(ch.headNow)}) — no-commit mode forbids commits; a human must sort this out`);
  return ch;
}

// In no-commit mode the "checkpoint" of a state transition is a file
// checkpoint of the task (lib/nocommit.mjs) instead of a commit.
function commitBookkeeping(ctx, message, runId, cp = null) {
  if (isNoCommit(ctx.state)) {
    const ts = cp && ctx.state.tasks[cp.id];
    if (!ts?.baseline) return null;
    return `cp#${writeCheckpoint(ctx, cp.id, ts, { label: cp.label, runId }).seq}`;
  }
  gitTry(['add', '--', STATE_REL, PROGRESS_REL, EVIDENCE_REL], ctx.root);
  const staged = gitTry(['diff', '--cached', '--quiet'], ctx.root);
  if (staged.ok) return null; // nothing staged
  git(['commit', '-q', '--no-verify', '-m', `factory: ${message}`, '-m', `Factory-Run: ${runId || 'manual'}\n\n${TRAILER}`], ctx.root);
  return head(ctx.root);
}

// Moves uncommitted work (and optionally commits since `resetTo`) onto a side
// branch so nothing is lost, then returns the factory branch to a clean state.
// Bookkeeping files keep their current (possibly uncommitted) content.
function preserveWork(ctx, { ref, message, resetTo = null }) {
  const evDir = ctx.abs(EVIDENCE_REL);
  const evidenceFiles = fs.existsSync(evDir) ? fs.readdirSync(evDir).map(f => `${EVIDENCE_REL}/${f}`) : [];
  const saved = [...BOOKKEEPING, ...evidenceFiles].map(f => [f, fs.existsSync(ctx.abs(f)) ? fs.readFileSync(ctx.abs(f)) : null]);
  const branch = ctx.branch;
  // Stage exactly the work files — never `add -A .`, which would also pick up
  // NFD phantoms and the node_modules symlink (and deleting a phantom on the way
  // back would delete the real, normalization-twin file on APFS).
  const work = dirtyWork(ctx).map(e => e.file);
  gitTry(['reset', '-q', '--', ...BOOKKEEPING, EVIDENCE_REL], ctx.root);
  git(['checkout', '-q', '-b', ref], ctx.root);
  if (work.length) {
    for (let i = 0; i < work.length; i += 200) git(['add', '-A', '--', ...work.slice(i, i + 200)], ctx.root);
    git(['commit', '-q', '--no-verify', '-m', message, '-m', TRAILER], ctx.root);
  }
  git(['checkout', '-q', branch], ctx.root);
  if (resetTo) {
    git(['reset', '-q', '--hard', resetTo], ctx.root);
    for (const [f, buf] of saved) if (buf) fs.writeFileSync(ctx.abs(f), buf);
  }
  return ref;
}

// No-commit mode: file checkpoints of every task this run still has open.
function openTaskCheckpoints(ctx, runId, label) {
  const out = [];
  for (const [id, ts] of Object.entries(ctx.state.tasks)) {
    if (ts.runId !== runId || !['RUNNING', 'REVIEW'].includes(ts.status) || !ts.baseline) continue;
    out.push(`${id} cp#${writeCheckpoint(ctx, id, ts, { label, runId }).seq}`);
  }
  return out;
}

function stampRef() {
  return iso().replace(/[-:]/g, '').replace(/\.\d+Z$/, '');
}

function printTask(t, ts) {
  console.log(t.text);
  console.log(`\n[state] status=${ts.status} attempts=${ts.attempts} repairs=${ts.repairs} interruptions=${ts.interruptions}` +
    (ts.baseCommit ? ` base=${short(ts.baseCommit)}` : '') + (ts.commit ? ` commit=${short(ts.commit)}` : '') +
    (ts.blockedReason ? `\n[state] blocked: ${ts.blockedReason}` : ''));
}

const commands = {
  help() {
    console.log(`factory.mjs — commands (see docs/autonomous/AGENT_WORKFLOW.md):
  status [--json]                 overview of tasks, lock and recent runs
  validate                        backlog + state consistency (exit 1 on errors)
  show <ID>                       task block + runtime state
  preflight                       acquire lock, recover interrupted work, print RUN_ID
  next --run R                    RESUME/NEXT <ID>, or NONE / STOP
  start <ID> --run R              READY → RUNNING (creates evidence file)
  submit <ID> --run R             RUNNING → REVIEW (needs a passing gate on HEAD)
  review <ID> --run R --verdict PASS|FAIL --summary "…" [--report file]
  resubmit <ID> --run R --reason "…" REVIEW → RUNNING to repair before DONE (counts as a repair)
  done <ID> --run R               REVIEW → DONE (needs gate+review PASS on HEAD + AC evidence) + checkpoint
  block <ID> --run R --reason "…" park any work on a side branch, → BLOCKED + checkpoint
  heartbeat --run R               refresh the lock
  log --run R --message "…"       append to AUTONOMOUS_PROGRESS.md
  checkpoint --run R --message "…" commit state/progress/evidence
  finish --run R [--outcome "…"]  close the run, checkpoint, release the lock
no-commit mode (state.config.noCommit; checkpoints in <git-common-dir>/factory/checkpoints/<ID>/):
  diff <ID> [--stat|--json]       the task's uncommitted changes vs its baseline (what gate/review judge)
  checkpoints <ID>                list checkpoints with integrity status
  verify <ID> [--checkpoint N]    integrity of checkpoints + compare the latest restorable one to the tree
  restore <ID> --run R [--checkpoint N] [--include-state] [--force]
                                  write a checkpoint back (current content saved first as pre-restore)
human-only:
  init | sync | bind --branch B | unblock <ID> --note "…" [--keep-budget] | lock-status | force-release
  mode [--no-commit on|off --note "…"]  show / switch no-commit mode (zero git commits)
  grant <ID> --paths "glob,glob" --note "…" | grant <ID> --revoke --note "…"
                                  no-commit: let ONE task change pre-existing (other work's) files matching the globs
  approve-run <ID> --note "…" | approve-run <ID> --revoke --note "…"
                                  let ONE risk=high task run in the factory (its risk rating stays high)
  set-batch --name N --tasks A,B,…  stage the next batch (eligible only after activate-batch)
  activate-batch --note "…"         end pilot mode: the staged batch becomes the work queue`);
  },

  init(ctx) {
    if (ctx.state) fail(`${STATE_REL} already exists`);
    ctx.state = emptyState();
    const r = syncTasks(ctx.state, ctx.tasks, iso());
    saveState(ctx);
    console.log(`initialised state with ${r.added.length} tasks`);
  },

  sync(ctx) {
    requireState(ctx);
    const lock = readLock(lockPaths(ctx.common).lock);
    if (lock && lockAgeMinutes(lock, now().getTime()) < ctx.state.config.lockTtlMinutes) fail(`run ${lock.runId} holds the lock; sync later`, 3);
    const errs = validateBacklog(ctx.tasks);
    if (errs.length) fail(`backlog invalid:\n  ${errs.join('\n  ')}`);
    const r = syncTasks(ctx.state, ctx.tasks, iso());
    saveState(ctx);
    console.log(`added: ${r.added.join(', ') || 'none'}; orphans in state: ${r.orphans.join(', ') || 'none'}`);
  },

  bind(ctx, { flags }) {
    requireState(ctx);
    const b = flags.branch;
    if (!b || b === true) fail('--branch <name> required');
    if (PROTECTED_BRANCHES.includes(b)) fail(`cannot bind the factory to "${b}"`);
    ctx.state.config.branch = b;
    saveState(ctx);
    console.log(`factory bound to branch ${b}`);
  },

  validate(ctx) {
    requireState(ctx);
    const errs = [...validateBacklog(ctx.tasks), ...validateState(ctx.state, ctx.tasks)];
    if (errs.length) fail(`INVALID (${errs.length}):\n  ${errs.join('\n  ')}`);
    console.log(`VALID: ${ctx.tasks.length} tasks, state consistent`);
  },

  status(ctx, { flags }) {
    requireState(ctx);
    const counts = Object.fromEntries(STATUSES.map(s => [s, 0]));
    for (const ts of Object.values(ctx.state.tasks)) counts[ts.status]++;
    const lock = readLock(lockPaths(ctx.common).lock);
    const elig = eligibleTasks(ctx.state, ctx.tasks).map(t => t.id);
    if (flags.json) {
      console.log(JSON.stringify({ counts, eligible: elig, lock, branch: ctx.branch, config: ctx.state.config }, null, 2));
      return;
    }
    console.log(`branch: ${ctx.branch} (bound: ${ctx.state.config.branch})`);
    console.log(`lock: ${lock ? `${lock.runId} heartbeat ${lockAgeMinutes(lock, now().getTime()).toFixed(1)} min ago` : 'free'}`);
    console.log(`tasks: ${STATUSES.map(s => `${s}=${counts[s]}`).join(' ')}`);
    console.log(`eligible now: ${elig.join(', ') || 'none'}`);
    console.log('');
    for (const t of ctx.tasks) {
      const ts = ctx.state.tasks[t.id];
      const why = ts ? (ts.status === 'BLOCKED' ? ts.blockedReason : ineligibility(ctx.state, t)) : 'not synced';
      console.log(`${t.id.padEnd(8)} ${String(ts?.status).padEnd(8)} ${t.priority} ${t.title.slice(0, 64).padEnd(64)} ${why && ts?.status !== 'DONE' ? `— ${why}` : ''}`);
    }
    const runs = ctx.state.runs.slice(-5);
    if (runs.length) {
      console.log('\nrecent runs:');
      for (const r of runs) console.log(`  ${r.runId} ${r.worker} ${r.startedAt} → ${r.endedAt || 'open'} ${r.outcome || ''} [${(r.tasks || []).join(', ')}]`);
    }
  },

  show(ctx, { pos }) {
    requireState(ctx);
    const t = taskById(ctx, pos[0]);
    printTask(t, ctx.state.tasks[t.id] || {});
  },

  preflight(ctx) {
    requireState(ctx);
    requireBranch(ctx);
    const op = operationInProgress(ctx);
    if (op) fail(`git operation in progress (${op}) — a human must finish or abort it`);
    const res = acquire({ commonDir: ctx.common, ttlMinutes: ctx.state.config.lockTtlMinutes, worktree: ctx.root, branch: ctx.branch, now: now() });
    if (!res.acquired) {
      const age = lockAgeMinutes(res.holder, now().getTime());
      fail(`LOCKED by ${res.holder?.runId} (heartbeat ${age.toFixed(1)} min ago, worktree ${res.holder?.worktree}) — exit quietly`, 3);
    }
    const runId = res.runId;
    try {
      const errs = [...validateBacklog(ctx.tasks), ...validateState(ctx.state, ctx.tasks)];
      if (errs.length) {
        appendProgress(ctx, { runId, event: 'HALT', detail: `state invalid: ${errs.slice(0, 3).join('; ')}` });
        release({ commonDir: ctx.common, runId });
        fail(`state INVALID — human needed:\n  ${errs.join('\n  ')}`);
      }
      const notes = [];
      if (res.takenOver) notes.push(`took over stale lock of ${res.takenOver.runId || 'unknown'} (heartbeat ${res.takenOver.heartbeatAt})`);
      // Runs that never reached `finish` (crash, usage limit, lock force-released).
      const abandoned = ctx.state.runs.filter(r => !r.endedAt);
      for (const r of abandoned) { r.endedAt = iso(); r.outcome = `interrupted — recovered by ${runId}`; }
      if (abandoned.length) notes.push(`closed abandoned run(s): ${abandoned.map(r => r.runId).join(', ')}`);
      let recoveryRef = null;
      const nc = isNoCommit(ctx.state);
      if (nc) {
        // No-commit recovery: nothing is moved or reset. Interrupted tasks get a
        // "recovery" snapshot of whatever is on disk now (so nothing can be lost),
        // and the worktree is compared with their last restorable checkpoint.
        for (const [id, ts] of Object.entries(ctx.state.tasks)) {
          if (!['RUNNING', 'REVIEW'].includes(ts.status) || ts.runId === runId) continue;
          if (!ts.baseline) {
            // Started before no-commit mode: every uncommitted file is its work.
            const bl = captureBaseline(ctx);
            ts.baseline = { head: bl.head, files: {}, adoptedAt: iso(), adopted: Object.keys(bl.files) };
            ts.baseline.seq = writeBaseline(ctx, id, { runId, baseline: { head: bl.head, files: {} } }).seq;
            notes.push(`adopted ${id} (started before no-commit mode): ${ts.baseline.adopted.length} uncommitted file(s) attributed to it`);
            // Commits it made in commit mode (beyond checkpoint files) are not in
            // the no-commit change set, so they would escape gate and review.
            const committed = ts.baseCommit && ts.baseCommit !== bl.head
              ? changedFilesBetween(ts.baseCommit, bl.head, ctx.root).filter(f => !isCheckpointPath(f) || /\.(m?js|cjs|ts|jsx|tsx|html|css|py|sh|ps1|json)$/i.test(f) && !/AUTONOMOUS_STATE\.json$|\.review-\d+\.json$/.test(f)) : [];
            if (committed.length) {
              const snap = writeCheckpoint(ctx, id, ts, { label: 'recovery', runId });
              blockTask(ctx.state, id, { reason: `adopted into no-commit mode with commits since ${short(ts.baseCommit)} that were never reviewed (${committed.slice(0, 5).join(', ')}${committed.length > 5 ? ' …' : ''}) — needs a human; uncommitted work kept in place, snapshot #${snap.seq}`, now: iso() });
              notes.push(`${id}: BLOCKED — commits since task start were never reviewed (${committed.length} file(s)); snapshot #${snap.seq}`);
              continue;
            }
          }
          let latest = null;
          try { latest = pickCheckpoint(ctx, id); } catch { /* none yet */ }
          if (latest) {
            const v = verifyCheckpoint(latest);
            if (!v.ok) notes.push(`${id}: checkpoint #${latest.seq} FAILED integrity (${v.problems.slice(0, 3).join('; ')})`);
            else {
              const cmp = compareToWorktree(ctx, latest, v.manifest);
              notes.push(cmp.differs
                ? `${id}: working files differ from checkpoint #${latest.seq}-${latest.label} (missing: ${cmp.missing.join(', ') || '—'}; modified: ${cmp.modified.join(', ') || '—'}; reappeared: ${cmp.reappeared.join(', ') || '—'}) — inspect, then: factory restore ${id} --run ${runId} [--checkpoint N]`
                : `${id}: working files match checkpoint #${latest.seq}-${latest.label}`);
            }
          }
          const rec = writeCheckpoint(ctx, id, ts, { label: 'recovery', runId });
          notes.push(`${id}: recovery snapshot #${rec.seq} (${rec.changes.files.length} file(s), ${shortFp(rec.changes.fingerprint)})`);
        }
      }
      const dirty = nc ? [] : dirtyWork(ctx);
      if (dirty.length) {
        const from = res.takenOver?.runId || abandoned.map(r => r.runId).join(', ') || 'unknown';
        recoveryRef = preserveWork(ctx, {
          ref: `factory-recovery/${stampRef()}`,
          message: `WIP recovered from interrupted factory run ${from}\n\nFiles: ${dirty.map(d => d.file).slice(0, 30).join(', ')}`,
        });
        notes.push(`moved ${dirty.length} uncommitted file(s) to branch ${recoveryRef}`);
      }
      const recovered = recoverInterrupted(ctx.state, {
        currentRunId: runId,
        commitsSinceBase: nc ? (base, id, ts) => (ts.baseline ? taskChanges(ctx, ts).files : []) : base => commitsSince(base, ctx.root),
        headCommit: nc ? (id, ts) => (ts.baseline ? taskChanges(ctx, ts).fingerprint : null) : head(ctx.root),
        recoveryRef,
        now: iso(),
      });
      for (const r of recovered) notes.push(`recovered ${r.id} from ${r.fromRun} → ${r.status}`);
      addRun(ctx.state, { runId, worker: process.env.FACTORY_WORKER || 'manual', branch: ctx.branch, head: head(ctx.root), startedAt: iso(), endedAt: null, outcome: null, tasks: [], notes });
      saveState(ctx);
      appendProgress(ctx, { runId, event: 'RUN START', detail: notes.join('; ') || 'clean start' });
      console.log(`RUN_ID=${runId}`);
      for (const n of notes) console.log(`note: ${n}`);
      const elig = eligibleTasks(ctx.state, ctx.tasks);
      console.log(`eligible: ${elig.map(t => t.id).join(', ') || 'none'}`);
    } catch (e) {
      if (!(e instanceof Exit)) { try { release({ commonDir: ctx.common, runId }); } catch { /* ignore */ } }
      throw e;
    }
  },

  heartbeat(ctx, { flags }) {
    requireRun(ctx, flags);
    console.log('heartbeat ok');
  },

  next(ctx, { flags }) {
    requireState(ctx);
    const runId = requireRun(ctx, flags);
    const mine = ctx.tasks.find(t => ['RUNNING', 'REVIEW'].includes(ctx.state.tasks[t.id]?.status) && ctx.state.tasks[t.id].runId === runId);
    if (mine) {
      console.log(`RESUME ${mine.id} (${ctx.state.tasks[mine.id].status})\n`);
      printTask(mine, ctx.state.tasks[mine.id]);
      return;
    }
    const run = currentRun(ctx, runId);
    const cfg = ctx.state.config;
    if (run && run.tasks.length >= cfg.maxTasksPerRun) { console.log(`STOP max-tasks (${run.tasks.length}/${cfg.maxTasksPerRun}) — finish the run`); return; }
    if (run && (now() - new Date(run.startedAt)) / 60000 >= cfg.maxRunMinutes) { console.log(`STOP max-minutes (${cfg.maxRunMinutes}) — finish the run`); return; }
    const elig = eligibleTasks(ctx.state, ctx.tasks);
    if (!elig.length) {
      console.log('NONE — no eligible task. Reasons:');
      for (const t of ctx.tasks) {
        const ts = ctx.state.tasks[t.id];
        if (ts.status !== 'DONE') console.log(`  ${t.id} ${ts.status === 'BLOCKED' ? ts.blockedReason : ineligibility(ctx.state, t)}`);
      }
      return;
    }
    console.log(`NEXT ${elig[0].id}\n`);
    printTask(elig[0], ctx.state.tasks[elig[0].id]);
  },

  start(ctx, { pos, flags }) {
    requireState(ctx); requireBranch(ctx);
    const runId = requireRun(ctx, flags);
    const t = taskById(ctx, pos[0]);
    const nc = isNoCommit(ctx.state);
    const dirty = dirtyWork(ctx);
    // No-commit mode: pre-existing uncommitted files (other tasks, the owner)
    // are allowed; they go into the task's baseline and become off-limits.
    if (dirty.length && !nc) fail(`working tree not clean (${dirty.map(d => d.file).slice(0, 5).join(', ')}) — commit or recover first`);
    startTask(ctx.state, t, { runId, baseCommit: head(ctx.root), now: iso() });
    if (nc) {
      const bl = captureBaseline(ctx);
      // A restart (block → unblock → start) keeps the task's own earlier work
      // as its own, if it is still exactly what its last checkpoint recorded.
      const carried = ownCarryForward(ctx, t.id, bl, t.scope);
      for (const f of carried) delete bl.files[f];
      const cp = writeBaseline(ctx, t.id, { runId, baseline: bl });
      // Owner grant (factory grant): pre-existing files this task may change.
      const granted = ctx.state.config.ownershipGrants?.[t.id]?.paths || [];
      ctx.state.tasks[t.id].baseline = { ...bl, seq: cp.seq, ...(carried.length ? { carried } : {}), ...(granted.length ? { granted: [...granted] } : {}) };
      if (carried.length) console.log(`note: ${carried.length} file(s) from the previous attempt stay this task's work: ${carried.join(', ')}`);
      if (granted.length) console.log(`note: owner grant — may change pre-existing files matching: ${granted.join(', ')}`);
    } else delete ctx.state.tasks[t.id].baseline;
    const run = currentRun(ctx, runId);
    if (run && !run.tasks.includes(t.id)) run.tasks.push(t.id);
    const ev = ctx.abs(evidencePath(t.id));
    if (!fs.existsSync(ev)) {
      appendEvidence(ctx, t.id, [
        `# Evidence — ${t.id}: ${t.title}`,
        '',
        `Backlog: IMPLEMENTATION_BACKLOG.md line ${t.line} · area ${t.area} · ${t.priority} · risk ${t.risk} · gate ${t.gate}`,
        '',
        '## Acceptance criteria',
        '',
        'Replace ⏳ with ✅ and a one-line pointer to the proof (test name, command output, file:line). `done` refuses while any AC lacks ✅.',
        '',
        ...t.acceptance.map((a, i) => `- AC${i + 1} ⏳ — ${a}`),
        '',
        '## Implementation notes',
        '',
        '## Gate runs',
        '',
      ].join('\n'));
    }
    appendEvidence(ctx, t.id, `\n_Started attempt ${ctx.state.tasks[t.id].attempts} in ${runId} at ${iso()} (base ${short(head(ctx.root))})._\n`);
    if (nc) {
      const bl = ctx.state.tasks[t.id].baseline;
      const n = Object.keys(bl.files).length;
      appendEvidence(ctx, t.id, `_No-commit mode: baseline checkpoint #${bl.seq}; ${n} pre-existing uncommitted file(s) are off-limits to this task${n ? `: ${Object.keys(bl.files).slice(0, 12).join(', ')}${n > 12 ? ' …' : ''}` : ''}._\n`);
    }
    saveState(ctx);
    appendProgress(ctx, { runId, task: t.id, event: 'START', detail: `attempt ${ctx.state.tasks[t.id].attempts}, base ${short(head(ctx.root))}` });
    console.log(`STARTED ${t.id} — evidence file: ${evidencePath(t.id)}`);
  },

  resubmit(ctx, { pos, flags }) {
    requireState(ctx); requireBranch(ctx);
    const runId = requireRun(ctx, flags);
    const t = taskById(ctx, pos[0]);
    const reason = flags.reason && flags.reason !== true ? flags.reason : '';
    resubmitTask(ctx.state, t.id, { reason, now: iso() });
    const ts = ctx.state.tasks[t.id];
    saveState(ctx);
    appendEvidence(ctx, t.id, `\n## Resubmit ${iso()} — repair before DONE (repairs ${ts.repairs}/${ctx.state.config.maxRepairAttempts})\n\n${reason}\n`);
    appendProgress(ctx, { runId, task: t.id, event: 'RESUBMIT', detail: reason.slice(0, 160) });
    if (ts.status === 'BLOCKED') {
      commitBookkeeping(ctx, `${t.id} BLOCKED (repair budget)`, runId, { id: t.id, label: 'blocked' });
      console.log(`BLOCKED ${t.id}: ${ts.blockedReason}`);
      return;
    }
    if (isNoCommit(ctx.state)) commitBookkeeping(ctx, `${t.id} resubmit`, runId, { id: t.id, label: 'resubmit' });
    console.log(`RESUBMIT ${t.id} — back to RUNNING (repairs ${ts.repairs}/${ctx.state.config.maxRepairAttempts}); commit the repair, gate, submit, review again`);
  },

  submit(ctx, { pos, flags }) {
    requireState(ctx); requireBranch(ctx);
    const runId = requireRun(ctx, flags);
    const t = taskById(ctx, pos[0]);
    const ts = ctx.state.tasks[t.id];
    let h = head(ctx.root);
    if (isNoCommit(ctx.state)) {
      if (!ts?.baseline) fail(`${t.id} has no no-commit baseline — it was not started in no-commit mode`);
      const ch = wtChanges(ctx, ts);
      if (!ch.files.length) fail(`${t.id}: no changes since task start — implement first`);
      if (ch.foreign.length) fail(`${t.id}: changes files that were already modified before the task started (other work): ${ch.foreign.join(', ')}`);
      h = ch.fingerprint;
    }
    submitTask(ctx.state, t.id, { head: h, now: iso() });
    saveState(ctx);
    appendProgress(ctx, { runId, task: t.id, event: 'REVIEW', detail: `submitted ${shortFp(h)}` });
    if (isNoCommit(ctx.state)) commitBookkeeping(ctx, `${t.id} submitted`, runId, { id: t.id, label: 'submit' });
    console.log(`SUBMITTED ${t.id} @ ${shortFp(h)} — now run the independent reviewer (REVIEWER_PROMPT.md${isNoCommit(ctx.state) ? `; diff: factory diff ${t.id}` : ''})`);
  },

  review(ctx, { pos, flags }) {
    requireState(ctx); requireBranch(ctx);
    const runId = requireRun(ctx, flags);
    const t = taskById(ctx, pos[0]);
    const verdict = String(flags.verdict || '').toUpperCase();
    const summary = flags.summary && flags.summary !== true ? flags.summary : '';
    if (!summary) fail('--summary "…" required');
    const nc = isNoCommit(ctx.state);
    const rc = nc ? { commit: wtChanges(ctx, ctx.state.tasks[t.id]).fingerprint, viaCheckpoints: false } : reviewedCommit(ctx.root, ctx.state.tasks[t.id]);
    if (rc.viaCheckpoints) console.log(`note: HEAD carries only checkpoint commits on top of ${short(rc.commit)} (${rc.files.join(', ')}); reviewing ${short(rc.commit)}`);
    if (nc && rc.commit !== ctx.state.tasks[t.id].commit) fail(`${t.id}: working files changed since submit (${shortFp(ctx.state.tasks[t.id].commit)} → ${shortFp(rc.commit)}) — the review must target exactly what was submitted; restore the submitted checkpoint or resubmit`);
    recordReview(ctx.state, t.id, { verdict, head: rc.commit, summary, now: iso() });
    const report = flags.report && flags.report !== true && fs.existsSync(flags.report) ? fs.readFileSync(flags.report, 'utf8').trim() : '';
    appendEvidence(ctx, t.id, `\n## Review ${iso()} — ${verdict} @ ${shortFp(rc.commit)}\n\n${summary}\n${report ? `\n<details><summary>Reviewer report</summary>\n\n${report}\n\n</details>\n` : ''}`);
    const ts = ctx.state.tasks[t.id];
    saveState(ctx);
    appendProgress(ctx, { runId, task: t.id, event: `REVIEW ${verdict}`, detail: summary.slice(0, 160) });
    if (nc && ts.status !== 'BLOCKED') commitBookkeeping(ctx, `${t.id} review`, runId, { id: t.id, label: `review-${verdict.toLowerCase()}` });
    if (ts.status === 'BLOCKED') {
      commitBookkeeping(ctx, `${t.id} BLOCKED after review`, runId, { id: t.id, label: 'blocked' });
      console.log(`BLOCKED ${t.id}: ${ts.blockedReason}\nPark the work: factory block ${t.id} --run ${runId} --reason "review budget exhausted"`);
      return;
    }
    console.log(verdict === 'PASS' ? `REVIEW PASS — record AC evidence, then: factory done ${t.id} --run ${runId}` : `REVIEW FAIL — task back to RUNNING (repairs ${ts.repairs}/${ctx.state.config.maxRepairAttempts}); fix verified defects, commit, gate, submit again`);
  },

  done(ctx, { pos, flags }) {
    requireState(ctx); requireBranch(ctx);
    const runId = requireRun(ctx, flags);
    const t = taskById(ctx, pos[0]);
    const evRel = evidencePath(t.id);
    const evidenceText = fs.existsSync(ctx.abs(evRel)) ? fs.readFileSync(ctx.abs(evRel), 'utf8') : '';
    const nc = isNoCommit(ctx.state);
    let rc;
    if (nc) {
      // The completed content is pinned by the fingerprint: any edit after the
      // reviewed state (by anyone) makes completeTask refuse.
      rc = { commit: wtChanges(ctx, ctx.state.tasks[t.id]).fingerprint, viaCheckpoints: false };
    } else {
      const dirty = dirtyWork(ctx);
      if (dirty.length) fail(`uncommitted work outside factory bookkeeping: ${dirty.map(d => d.file).join(', ')}`);
      rc = reviewedCommit(ctx.root, ctx.state.tasks[t.id]);
    }
    if (rc.viaCheckpoints) console.log(`note: HEAD carries only checkpoint commits on top of ${short(rc.commit)} (${rc.files.join(', ')}); completing ${short(rc.commit)}`);
    completeTask(ctx.state, t, { head: rc.commit, evidenceText, evidencePath: evRel, now: iso() });
    saveState(ctx);
    appendProgress(ctx, { runId, task: t.id, event: 'DONE', detail: `${nc ? 'uncommitted ' : 'commit '}${shortFp(ctx.state.tasks[t.id].commit)}, gate ${ctx.state.tasks[t.id].lastGate.level} PASS, review PASS` });
    const sha = commitBookkeeping(ctx, `${t.id} DONE`, runId, { id: t.id, label: 'done' });
    console.log(`DONE ${t.id} — checkpoint ${short(sha)}`);
  },

  block(ctx, { pos, flags }) {
    requireState(ctx); requireBranch(ctx);
    const runId = requireRun(ctx, flags);
    const t = taskById(ctx, pos[0]);
    const reason = flags.reason && flags.reason !== true ? flags.reason : fail('--reason "…" required');
    const ts = ctx.state.tasks[t.id];
    let parked = null;
    if (isNoCommit(ctx.state)) {
      // Nothing is moved or reverted (that would touch files on disk the owner
      // may still want); the work stays uncommitted and a checkpoint records it.
      blockTask(ctx.state, t.id, { reason, now: iso() });
      appendEvidence(ctx, t.id, `\n## BLOCKED ${iso()}\n\n${reason}\n\nNo-commit mode: the task's uncommitted work stays in the working tree; a "blocked" checkpoint records it (factory checkpoints ${t.id}).\n`);
      saveState(ctx);
      appendProgress(ctx, { runId, task: t.id, event: 'BLOCKED', detail: reason });
      const cp = commitBookkeeping(ctx, `${t.id} BLOCKED`, runId, { id: t.id, label: 'blocked' });
      console.log(`BLOCKED ${t.id}${cp ? ` — ${cp}` : ''} (work left uncommitted in place). Continue with: factory next --run ${runId}`);
      return;
    }
    if (['RUNNING', 'REVIEW'].includes(ts.status) && ts.baseCommit) {
      const commits = commitsSince(ts.baseCommit, ctx.root);
      if (commits.length || dirtyWork(ctx).length) {
        parked = preserveWork(ctx, { ref: `factory-parked/${t.id}-${stampRef()}`, message: `WIP(${t.id}): parked when blocked — ${reason}`, resetTo: ts.baseCommit });
      }
    }
    blockTask(ctx.state, t.id, { reason: parked ? `${reason} (work parked on ${parked})` : reason, now: iso() });
    appendEvidence(ctx, t.id, `\n## BLOCKED ${iso()}\n\n${reason}${parked ? `\n\nWork preserved on branch \`${parked}\`; factory branch reset to ${short(ts.baseCommit)}.` : ''}\n`);
    saveState(ctx);
    appendProgress(ctx, { runId, task: t.id, event: 'BLOCKED', detail: reason + (parked ? ` (parked: ${parked})` : '') });
    const sha = commitBookkeeping(ctx, `${t.id} BLOCKED`, runId);
    console.log(`BLOCKED ${t.id}${parked ? ` — work parked on ${parked}` : ''} — checkpoint ${short(sha)}. Continue with: factory next --run ${runId}`);
  },

  log(ctx, { flags }) {
    const runId = requireRun(ctx, flags);
    const msg = flags.message && flags.message !== true ? flags.message : fail('--message required');
    appendProgress(ctx, { runId, task: flags.task && flags.task !== true ? flags.task : '—', event: 'NOTE', detail: msg });
    console.log('logged');
  },

  checkpoint(ctx, { flags }) {
    const runId = requireRun(ctx, flags);
    const msg = flags.message && flags.message !== true ? flags.message : 'checkpoint';
    if (isNoCommit(ctx.state)) {
      const cps = openTaskCheckpoints(ctx, runId, 'manual');
      console.log(cps.length ? `checkpoint ${cps.join(', ')} — ${msg}` : 'nothing to checkpoint (no open task in this run)');
      return;
    }
    const sha = commitBookkeeping(ctx, msg, runId);
    console.log(sha ? `checkpoint ${short(sha)}` : 'nothing to checkpoint');
  },

  finish(ctx, { flags }) {
    requireState(ctx);
    const runId = requireRun(ctx, flags);
    const open = Object.entries(ctx.state.tasks).filter(([, ts]) => ts.runId === runId && ['RUNNING', 'REVIEW'].includes(ts.status)).map(([id]) => id);
    if (open.length && !flags.force) fail(`tasks still open in this run: ${open.join(', ')} — finish them, block them, or pass --force (next run will recover them)`);
    const run = currentRun(ctx, runId);
    const outcome = flags.outcome && flags.outcome !== true ? flags.outcome : 'completed';
    if (run) { run.endedAt = iso(); run.outcome = outcome; }
    saveState(ctx);
    appendProgress(ctx, { runId, event: 'RUN END', detail: `${outcome}; tasks: ${run?.tasks.join(', ') || 'none'}` });
    const sha = isNoCommit(ctx.state) ? openTaskCheckpoints(ctx, runId, 'finish').join(', ') || null : commitBookkeeping(ctx, `run ${runId} end — ${outcome}`, runId);
    release({ commonDir: ctx.common, runId });
    console.log(`FINISHED ${runId}${sha ? ` — checkpoint ${isNoCommit(ctx.state) ? sha : short(sha)}` : ''}; lock released`);
  },

  // ── no-commit mode ──────────────────────────────────────────────────────────
  // Human-only: the owner's explicit approval to run ONE risk=high task in the
  // factory. The backlog keeps risk=high; gate + independent review still apply.
  'approve-run'(ctx, { pos, flags }) {
    requireState(ctx);
    const t = taskById(ctx, pos[0]);
    const lock = readLock(lockPaths(ctx.common).lock);
    if (lock && lockAgeMinutes(lock, now().getTime()) < ctx.state.config.lockTtlMinutes) fail(`run ${lock.runId} holds the lock; approve later`, 3);
    const note = typeof flags.note === 'string' && flags.note.trim() ? flags.note.trim() : fail('--note "who approved / why" required (non-blank)');
    const ts = ctx.state.tasks[t.id];
    if (['RUNNING', 'REVIEW'].includes(ts?.status)) fail(`${t.id} is ${ts.status}; approve or revoke between runs`);
    const runs = ctx.state.config.approvedRuns || (ctx.state.config.approvedRuns = {});
    if (flags.revoke) delete runs[t.id];
    else {
      if (t.risk !== 'high') fail(`${t.id} is risk=${t.risk}; approve-run is only for risk=high tasks`);
      // approve-run lifts only the risk=high check; refuse where it would have no effect
      if (t.autonomy !== 'auto' || t.blockers.length) fail(`${t.id} is not runnable for other reasons (autonomy=${t.autonomy}, blockers=${t.blockers.join(',') || 'none'}); approve-run would have no effect`);
      runs[t.id] = { note, at: iso() };
    }
    saveState(ctx);
    appendProgress(ctx, { runId: 'human', task: t.id, event: flags.revoke ? 'RUN APPROVAL REVOKED' : 'RUN APPROVED (risk=high)', detail: note });
    console.log(flags.revoke ? `run approval for ${t.id} revoked` : `${t.id} (risk=high) approved to run in the factory`);
  },

  grant(ctx, { pos, flags }) {
    requireState(ctx);
    const t = taskById(ctx, pos[0]);
    const lock = readLock(lockPaths(ctx.common).lock);
    if (lock && lockAgeMinutes(lock, now().getTime()) < ctx.state.config.lockTtlMinutes) fail(`run ${lock.runId} holds the lock; grant later`, 3);
    const note = flags.note && flags.note !== true ? flags.note : fail('--note "who approved / why" required');
    const ts = ctx.state.tasks[t.id];
    if (['RUNNING', 'REVIEW'].includes(ts?.status)) fail(`${t.id} is ${ts.status}; a grant applies from its next start`);
    const grants = ctx.state.config.ownershipGrants || (ctx.state.config.ownershipGrants = {});
    if (flags.revoke) {
      delete grants[t.id];
    } else {
      const paths = flags.paths && flags.paths !== true ? flags.paths.split(',').map(x => x.trim()).filter(Boolean) : fail('--paths "glob,…" required');
      const badSeg = paths.filter(g => g.startsWith('/') || g.split('/').some(seg => seg === '..' || seg === '.' || seg === ''));
      if (badSeg.length) fail(`grant paths must be plain repo-relative globs (no "..", ".", empty segments or leading "/"): ${badSeg.join(', ')}`);
      // each grant glob must sit inside the task's Scope (a grant never widens scope)
      const within = (g, sc) => sc === g || (sc.endsWith('/**') && g.startsWith(sc.slice(0, -2)));
      const outside = paths.filter(g => !t.scope.some(sc => within(g, sc)));
      if (outside.length) fail(`grant paths must lie inside ${t.id}'s Scope [${t.scope.join(', ')}]: ${outside.join(', ')}`);
      grants[t.id] = { paths, note, at: iso() };
    }
    saveState(ctx);
    appendProgress(ctx, { runId: 'human', task: t.id, event: flags.revoke ? 'GRANT REVOKED' : 'GRANT', detail: `${flags.revoke ? '' : grants[t.id].paths.join(', ') + ' — '}${note}` });
    console.log(flags.revoke ? `grant for ${t.id} revoked` : `${t.id} may change pre-existing files matching ${grants[t.id].paths.join(', ')} (from its next start)`);
  },

  mode(ctx, { flags }) {
    requireState(ctx);
    const v = flags['no-commit'];
    if (v !== 'on' && v !== 'off') { console.log(`no-commit mode: ${isNoCommit(ctx.state) ? 'on' : 'off'}`); return; }
    const lock = readLock(lockPaths(ctx.common).lock);
    if (lock && lockAgeMinutes(lock, now().getTime()) < ctx.state.config.lockTtlMinutes) fail(`run ${lock.runId} holds the lock; change the mode later`, 3);
    const note = flags.note && flags.note !== true ? flags.note : fail('--note "who approved / why" required');
    const open = Object.entries(ctx.state.tasks).filter(([, ts]) => ['RUNNING', 'REVIEW'].includes(ts.status)).map(([id]) => id);
    if (v === 'off' && open.some(id => ctx.state.tasks[id].baseline)) fail(`tasks started in no-commit mode are still open (${open.join(', ')}) — finish or block them first`);
    ctx.state.config.noCommit = v === 'on';
    saveState(ctx);
    appendProgress(ctx, { runId: 'human', event: `NO-COMMIT ${v.toUpperCase()}`, detail: note });
    console.log(`no-commit mode ${v}${open.length && v === 'on' ? ` — open task(s) ${open.join(', ')} will be adopted by the next preflight` : ''}`);
  },

  diff(ctx, { pos, flags }) {
    requireState(ctx);
    const t = taskById(ctx, pos[0]);
    const ts = ctx.state.tasks[t.id];
    if (!ts?.baseline) fail(`${t.id} has no no-commit baseline`);
    const ch = taskChanges(ctx, ts);
    if (flags.stat || flags.json) {
      const rows = ch.changed.map(c => ({ path: c.path, change: c.base == null ? 'added' : c.now == null ? 'deleted' : 'modified', foreign: c.foreign, granted: c.granted }));
      if (flags.json) { console.log(JSON.stringify({ task: t.id, baseHead: ts.baseline.head, headNow: ch.headNow, fingerprint: ch.fingerprint, submitted: ts.commit, files: rows }, null, 2)); return; }
      console.log(`${t.id} vs baseline (HEAD ${short(ts.baseline.head)}${ch.headMoved ? `, HEAD MOVED to ${short(ch.headNow)}` : ''}) — ${shortFp(ch.fingerprint)}${ts.commit ? ` (submitted ${shortFp(ts.commit)})` : ''}`);
      for (const r of rows) console.log(`  ${r.change.padEnd(8)} ${r.path}${r.foreign ? '   ← FOREIGN (dirty before task start)' : r.granted ? '   ← pre-existing, owner GRANT' : ''}`);
      return;
    }
    process.stdout.write(taskPatch(ctx, t.id, ts, ch));
  },

  checkpoints(ctx, { pos }) {
    requireState(ctx);
    const t = taskById(ctx, pos[0]);
    const all = listCheckpoints(ctx, t.id);
    if (!all.length) { console.log(`${t.id}: no checkpoints`); return; }
    for (const cp of all) {
      const v = verifyCheckpoint(cp);
      const m = v.manifest || {};
      const files = (m.files || []).filter(f => ['task', 'foreign', 'baseline'].includes(f.kind));
      console.log(`#${cp.seq} ${cp.label.padEnd(12)} ${v.ok ? 'OK ' : 'BAD'} ${m.createdAt || ''} ${m.runId || ''} ${m.fingerprint ? shortFp(m.fingerprint) : ''} files=${files.length}${v.ok ? '' : ` — ${v.problems.join('; ')}`}`);
    }
    console.log(`dir: ${all[0].dir.replace(/[\\/][^\\/]+$/, '')}`);
  },

  verify(ctx, { pos, flags }) {
    requireState(ctx);
    const t = taskById(ctx, pos[0]);
    const list = flags.checkpoint && flags.checkpoint !== true ? [pickCheckpoint(ctx, t.id, flags.checkpoint)] : listCheckpoints(ctx, t.id);
    if (!list.length) fail(`${t.id}: no checkpoints`);
    let bad = 0;
    for (const cp of list) {
      const v = verifyCheckpoint(cp);
      if (!v.ok) bad++;
      console.log(`#${cp.seq}-${cp.label}: ${v.ok ? 'integrity OK' : `CORRUPT — ${v.problems.join('; ')}`}`);
    }
    let target = null;
    try { target = flags.checkpoint && flags.checkpoint !== true ? list[0] : pickCheckpoint(ctx, t.id); } catch { /* none restorable */ }
    if (target) {
      const v = verifyCheckpoint(target);
      if (v.ok) {
        const cmp = compareToWorktree(ctx, target, v.manifest);
        console.log(cmp.differs
          ? `working tree DIFFERS from #${target.seq}-${target.label}: missing ${cmp.missing.join(', ') || '—'}; modified ${cmp.modified.join(', ') || '—'}; reappeared ${cmp.reappeared.join(', ') || '—'}`
          : `working tree matches #${target.seq}-${target.label}`);
      }
    }
    if (bad) fail(`${bad} checkpoint(s) failed integrity`);
  },

  restore(ctx, { pos, flags }) {
    requireState(ctx); requireBranch(ctx);
    const runId = requireRun(ctx, flags);
    const t = taskById(ctx, pos[0]);
    const ts = ctx.state.tasks[t.id];
    if (!ts?.baseline) fail(`${t.id} has no no-commit baseline — nothing to restore`);
    const includeState = !!flags['include-state'];
    const r = restoreCheckpoint(ctx, t.id, ts, {
      seq: flags.checkpoint && flags.checkpoint !== true ? flags.checkpoint : null,
      includeState, force: !!flags.force, runId, // a grant overrides only the frozen ownership of STOPPED tasks (DONE/BLOCKED),
      // never a running task's baseline or live change set
      otherOwned: (() => { const all = ownedByOthers(ctx, ctx.state, t.id); const act = activeOwnedByOthers(ctx, ctx.state, t.id); return new Map([...[...all].filter(([f]) => !matchesAny(f, ts.baseline.granted || [])), ...act]); })(),
    });
    const msg = `restored checkpoint #${r.checkpoint.seq}-${r.checkpoint.label}: ${r.written.length} file(s) written${r.backup ? ` (previous content saved as #${r.backup.seq}-pre-restore)` : ''}${r.skipped.length ? `; skipped (not this task's): ${r.skipped.join(', ')}` : ''}${r.keptEvidence.length ? `; kept current evidence (edited after the checkpoint): ${r.keptEvidence.join(', ')}` : ''}`;
    if (!includeState) {
      appendEvidence(ctx, t.id, `\n_${iso()} ${runId}: ${msg}._\n`);
    }
    appendProgress(ctx, { runId, task: t.id, event: 'RESTORE', detail: msg });
    console.log(`RESTORED ${t.id} — ${msg}`);
    for (const f of r.written) console.log(`  ${f}`);
    if (!includeState && ts.baseline) {
      const ch = taskChanges(ctx, ts);
      console.log(`fingerprint now ${shortFp(ch.fingerprint)}${ts.lastGate?.head === ch.fingerprint ? ` = last gate (${ts.lastGate.result})` : ''}${ts.commit === ch.fingerprint ? ' = submitted' : ''}`);
    }
  },

  'set-batch'(ctx, { flags }) {
    requireState(ctx);
    const lock = readLock(lockPaths(ctx.common).lock);
    if (lock && lockAgeMinutes(lock, now().getTime()) < ctx.state.config.lockTtlMinutes) fail(`run ${lock.runId} holds the lock; try later`, 3);
    const name = flags.name && flags.name !== true ? flags.name : fail('--name required');
    const ids = flags.tasks && flags.tasks !== true ? flags.tasks.split(',').map(s => s.trim()).filter(Boolean) : fail('--tasks A,B,… required');
    for (const id of ids) {
      const t = taskById(ctx, id);
      if (t.autonomy !== 'auto' || t.blockers.length || (t.risk === 'high' && !isRunApproved(ctx.state, id))) fail(`${id} cannot be batched (autonomy=${t.autonomy}, blockers=${t.blockers.join(',') || 'none'}, risk=${t.risk}${t.risk === 'high' ? ' — needs factory approve-run' : ''})`);
      if (ctx.state.tasks[id]?.status !== 'READY') fail(`${id} is ${ctx.state.tasks[id]?.status}, not READY`);
      const earlier = ids.slice(0, ids.indexOf(id));
      for (const d of t.deps) if (ctx.state.tasks[d]?.status !== 'DONE' && !earlier.includes(d)) fail(`${id} depends on ${d}, which is neither DONE nor earlier in the batch`);
    }
    ctx.state.config.batch = { name, tasks: ids, preparedAt: iso() };
    saveState(ctx);
    appendProgress(ctx, { runId: 'human', event: 'BATCH STAGED', detail: `${name}: ${ids.join(', ')}${ctx.state.config.pilotMode ? ' (inactive until activate-batch)' : ''}` });
    console.log(`staged ${name}: ${ids.join(', ')}${ctx.state.config.pilotMode ? '\npilot mode is still on — nothing is eligible until: factory activate-batch --note "…"' : ''}`);
  },

  'activate-batch'(ctx, { flags }) {
    requireState(ctx);
    const lock = readLock(lockPaths(ctx.common).lock);
    if (lock && lockAgeMinutes(lock, now().getTime()) < ctx.state.config.lockTtlMinutes) fail(`run ${lock.runId} holds the lock; try later`, 3);
    const b = ctx.state.config.batch;
    if (!b?.tasks?.length) fail('no staged batch — run set-batch first');
    const note = flags.note && flags.note !== true ? flags.note : fail('--note "who approved / why" required');
    ctx.state.config.pilotMode = false;
    b.activatedAt = iso();
    saveState(ctx);
    appendProgress(ctx, { runId: 'human', event: 'BATCH ACTIVE', detail: `${b.name}: ${note}` });
    console.log(`pilot mode off — ${b.name} is the work queue: ${b.tasks.join(', ')}`);
  },

  'lock-status'(ctx) {
    const lock = readLock(lockPaths(ctx.common).lock);
    console.log(lock ? JSON.stringify({ ...lock, ageMinutes: +lockAgeMinutes(lock, now().getTime()).toFixed(1) }, null, 2) : 'free');
  },

  'force-release'(ctx) {
    const prev = forceRelease({ commonDir: ctx.common });
    console.log(prev ? `removed lock of ${prev.runId}` : 'no lock');
  },

  unblock(ctx, { pos, flags }) {
    requireState(ctx);
    const lock = readLock(lockPaths(ctx.common).lock);
    if (lock && lockAgeMinutes(lock, now().getTime()) < ctx.state.config.lockTtlMinutes) fail(`run ${lock.runId} holds the lock; unblock later`, 3);
    const t = taskById(ctx, pos[0]);
    const note = flags.note && flags.note !== true ? flags.note : fail('--note "why it is unblocked" required');
    const keepBudget = !!flags['keep-budget'];
    unblockTask(ctx.state, t.id, { note, now: iso(), keepBudget });
    saveState(ctx);
    const ts = ctx.state.tasks[t.id];
    appendProgress(ctx, { runId: 'human', task: t.id, event: 'UNBLOCKED', detail: `${note}${keepBudget ? ` (repair budget kept: ${ts.repairs}/${ctx.state.config.maxRepairAttempts})` : ''}` });
    console.log(`UNBLOCKED ${t.id}${keepBudget ? ` — repairs kept at ${ts.repairs}/${ctx.state.config.maxRepairAttempts}` : ''}`);
  },
};

const { pos, flags } = parseArgs(process.argv.slice(2));
const cmd = pos.shift() || 'help';
try {
  if (!commands[cmd]) fail(`unknown command "${cmd}" — try: help`, 2);
  const ctx = cmd === 'help' ? null : loadContext();
  commands[cmd](ctx, { pos, flags });
} catch (e) {
  console.error(e instanceof Exit ? e.message : `ERROR: ${e.message}`);
  process.exit(e instanceof Exit ? e.code : 1);
}
