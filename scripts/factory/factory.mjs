#!/usr/bin/env node
// Meal-Planner autonomous factory — state machine + lock CLI.
// Protocol: docs/autonomous/AGENT_WORKFLOW.md. Run `node scripts/factory/factory.mjs help`.
import fs from 'node:fs';
import { git, gitTry, head, commitsSince, isAncestor, changedFilesBetween } from './lib/git.mjs';
import { validateBacklog } from './lib/backlog.mjs';
import {
  emptyState, syncTasks, validateState, eligibleTasks, ineligibility, startTask, submitTask,
  recordReview, completeTask, blockTask, unblockTask, recoverInterrupted, addRun, resubmitTask, STATUSES,
} from './lib/state.mjs';
import { acquire, heartbeat, release, forceRelease, readLock, lockPaths, lockAgeMinutes } from './lib/lock.mjs';
import {
  loadContext, saveState, appendProgress, appendEvidence, evidencePath, dirtyWork, operationInProgress, now,
  STATE_REL, PROGRESS_REL, EVIDENCE_REL, BOOKKEEPING, PROTECTED_BRANCHES, isCheckpointPath,
} from './lib/context.mjs';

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

function commitBookkeeping(ctx, message, runId) {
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
human-only:
  init | sync | bind --branch B | unblock <ID> --note "…" [--keep-budget] | lock-status | force-release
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
      const dirty = dirtyWork(ctx);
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
        commitsSinceBase: base => commitsSince(base, ctx.root),
        headCommit: head(ctx.root),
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
    const dirty = dirtyWork(ctx);
    if (dirty.length) fail(`working tree not clean (${dirty.map(d => d.file).slice(0, 5).join(', ')}) — commit or recover first`);
    startTask(ctx.state, t, { runId, baseCommit: head(ctx.root), now: iso() });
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
      commitBookkeeping(ctx, `${t.id} BLOCKED (repair budget)`, runId);
      console.log(`BLOCKED ${t.id}: ${ts.blockedReason}`);
      return;
    }
    console.log(`RESUBMIT ${t.id} — back to RUNNING (repairs ${ts.repairs}/${ctx.state.config.maxRepairAttempts}); commit the repair, gate, submit, review again`);
  },

  submit(ctx, { pos, flags }) {
    requireState(ctx); requireBranch(ctx);
    const runId = requireRun(ctx, flags);
    const t = taskById(ctx, pos[0]);
    submitTask(ctx.state, t.id, { head: head(ctx.root), now: iso() });
    saveState(ctx);
    appendProgress(ctx, { runId, task: t.id, event: 'REVIEW', detail: `submitted ${short(head(ctx.root))}` });
    console.log(`SUBMITTED ${t.id} @ ${short(head(ctx.root))} — now run the independent reviewer (REVIEWER_PROMPT.md)`);
  },

  review(ctx, { pos, flags }) {
    requireState(ctx); requireBranch(ctx);
    const runId = requireRun(ctx, flags);
    const t = taskById(ctx, pos[0]);
    const verdict = String(flags.verdict || '').toUpperCase();
    const summary = flags.summary && flags.summary !== true ? flags.summary : '';
    if (!summary) fail('--summary "…" required');
    const rc = reviewedCommit(ctx.root, ctx.state.tasks[t.id]);
    if (rc.viaCheckpoints) console.log(`note: HEAD carries only checkpoint commits on top of ${short(rc.commit)} (${rc.files.join(', ')}); reviewing ${short(rc.commit)}`);
    recordReview(ctx.state, t.id, { verdict, head: rc.commit, summary, now: iso() });
    const report = flags.report && flags.report !== true && fs.existsSync(flags.report) ? fs.readFileSync(flags.report, 'utf8').trim() : '';
    appendEvidence(ctx, t.id, `\n## Review ${iso()} — ${verdict} @ ${short(rc.commit)}\n\n${summary}\n${report ? `\n<details><summary>Reviewer report</summary>\n\n${report}\n\n</details>\n` : ''}`);
    const ts = ctx.state.tasks[t.id];
    saveState(ctx);
    appendProgress(ctx, { runId, task: t.id, event: `REVIEW ${verdict}`, detail: summary.slice(0, 160) });
    if (ts.status === 'BLOCKED') {
      commitBookkeeping(ctx, `${t.id} BLOCKED after review`, runId);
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
    const dirty = dirtyWork(ctx);
    if (dirty.length) fail(`uncommitted work outside factory bookkeeping: ${dirty.map(d => d.file).join(', ')}`);
    const rc = reviewedCommit(ctx.root, ctx.state.tasks[t.id]);
    if (rc.viaCheckpoints) console.log(`note: HEAD carries only checkpoint commits on top of ${short(rc.commit)} (${rc.files.join(', ')}); completing ${short(rc.commit)}`);
    completeTask(ctx.state, t, { head: rc.commit, evidenceText, evidencePath: evRel, now: iso() });
    saveState(ctx);
    appendProgress(ctx, { runId, task: t.id, event: 'DONE', detail: `commit ${short(ctx.state.tasks[t.id].commit)}, gate ${ctx.state.tasks[t.id].lastGate.level} PASS, review PASS` });
    const sha = commitBookkeeping(ctx, `${t.id} DONE`, runId);
    console.log(`DONE ${t.id} — checkpoint ${short(sha)}`);
  },

  block(ctx, { pos, flags }) {
    requireState(ctx); requireBranch(ctx);
    const runId = requireRun(ctx, flags);
    const t = taskById(ctx, pos[0]);
    const reason = flags.reason && flags.reason !== true ? flags.reason : fail('--reason "…" required');
    const ts = ctx.state.tasks[t.id];
    let parked = null;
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
    const sha = commitBookkeeping(ctx, `run ${runId} end — ${outcome}`, runId);
    release({ commonDir: ctx.common, runId });
    console.log(`FINISHED ${runId}${sha ? ` — checkpoint ${short(sha)}` : ''}; lock released`);
  },

  'set-batch'(ctx, { flags }) {
    requireState(ctx);
    const lock = readLock(lockPaths(ctx.common).lock);
    if (lock && lockAgeMinutes(lock, now().getTime()) < ctx.state.config.lockTtlMinutes) fail(`run ${lock.runId} holds the lock; try later`, 3);
    const name = flags.name && flags.name !== true ? flags.name : fail('--name required');
    const ids = flags.tasks && flags.tasks !== true ? flags.tasks.split(',').map(s => s.trim()).filter(Boolean) : fail('--tasks A,B,… required');
    for (const id of ids) {
      const t = taskById(ctx, id);
      if (t.autonomy !== 'auto' || t.blockers.length || t.risk === 'high') fail(`${id} cannot be batched (autonomy=${t.autonomy}, blockers=${t.blockers.join(',') || 'none'}, risk=${t.risk})`);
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
