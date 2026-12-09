#!/usr/bin/env node
// Quality gate for factory tasks (and for humans: `node scripts/factory/gate.mjs --level full`).
//
//   node scripts/factory/gate.mjs --task FD-001 --run <RUN_ID>   # level from the task's meta
//   node scripts/factory/gate.mjs --level quick|full             # standalone, records nothing
//
// In task mode the gate checks the COMMITTED HEAD (tree must be clean apart from
// factory bookkeeping), records PASS/FAIL in AUTONOMOUS_STATE.json and appends a
// summary to docs/autonomous/evidence/<ID>.md. Full mode runs the real build and
// fails if it changes any tracked file (generated output out of sync), then
// restores everything the build touched.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { git, gitTry, head, changedFilesSince, statusEntries } from './lib/git.mjs';
import { validateBacklog } from './lib/backlog.mjs';
import { validateState, recordGate } from './lib/state.mjs';
import { heartbeat, lockPaths } from './lib/lock.mjs';
import { matchesAny } from './lib/glob.mjs';
import {
  loadContext, saveState, appendProgress, appendEvidence, dirtyWork, now,
  ALWAYS_IN_SCOPE, BOOKKEEPING, PROTECTED_BRANCHES,
} from './lib/context.mjs';
import { isNoCommit, taskChanges, writeCheckpoint, snapshotBuffers, restoreBuffers, dirtyPaths, shortFp } from './lib/nocommit.mjs';
import { cypressCommand, clearSummary, readSummary, judgeCypress } from './lib/cypress.mjs';

const args = process.argv.slice(2);
const flag = k => { const i = args.indexOf(`--${k}`); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : null; };

const ctx = loadContext();
const taskId = flag('task');
const runId = flag('run');
const task = taskId ? ctx.tasks.find(t => t.id === taskId) : null;
if (taskId && !task) { console.error(`unknown task ${taskId}`); process.exit(2); }
if (taskId && (!runId || runId === true)) { console.error('--run <RUN_ID> required with --task'); process.exit(2); }
const level = flag('level') || task?.gate || 'quick';
if (!['quick', 'full'].includes(level)) { console.error(`bad --level ${level}`); process.exit(2); }

// No-commit mode: the gate judges the task's uncommitted change set (vs its
// start baseline) and records its fingerprint instead of HEAD.
const nc = isNoCommit(ctx.state);
const ncTs = task && nc ? ctx.state.tasks[task.id] : null;
const ncStart = ncTs?.baseline ? taskChanges(ctx, ncTs) : null;
const startedAt = now();
const logDir = path.join(lockPaths(ctx.common).logs, runId && runId !== true ? runId : 'manual');
fs.mkdirSync(logDir, { recursive: true });
const logFile = path.join(logDir, `gate-${taskId || 'standalone'}-${startedAt.toISOString().replace(/[:.]/g, '')}.log`);
const results = [];

function sh(cmd, env = {}) {
  const r = spawnSync(cmd, { cwd: ctx.root, shell: true, encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 64 * 1024 * 1024 });
  const out = `${r.stdout || ''}${r.stderr || ''}`;
  fs.appendFileSync(logFile, `\n$ ${cmd}\n${out}\n[exit ${r.status}]\n`);
  return { ok: r.status === 0, out, code: r.status };
}

function check(name, fn, { warnOnly = false } = {}) {
  const t0 = Date.now();
  let res;
  try { res = fn(); } catch (e) { res = { ok: false, detail: e.message }; }
  const status = res.ok ? 'PASS' : (warnOnly ? 'WARN' : 'FAIL');
  results.push({ name, status, ms: Date.now() - t0, detail: (res.detail || '').trim() });
  console.log(`${status.padEnd(4)} ${name}${res.detail && !res.ok ? `\n       ${res.detail.trim().split('\n').slice(-8).join('\n       ')}` : ''}`);
  if (runId && runId !== true) { try { heartbeat({ commonDir: ctx.common, runId, now: now() }); } catch { /* reported by caller commands */ } }
}

const tail = s => s.trim().split('\n').slice(-12).join('\n');

// MENU_WEEK the committed plan pages were generated for, so a rebuild is
// byte-identical instead of rotating the weekly menus as a side effect.
function menuWeek() {
  if (ctx.state?.config?.menuWeekPin != null) return ctx.state.config.menuWeekPin;
  const when = gitTry(['log', '-1', '--format=%cI', '--', 'public/js/plan-meals.generated.js'], ctx.root).out;
  const d = when ? new Date(when) : new Date();
  const s = new Date(d.getTime() + 6 * 3600 * 1000);
  const day = Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate());
  return Math.floor((day - Date.UTC(2024, 0, 1)) / (7 * 86400000));
}

console.log(`gate level=${level}${task ? ` task=${task.id}` : ''} head=${head(ctx.root).slice(0, 10)}${ncStart ? ` no-commit fingerprint=${shortFp(ncStart.fingerprint)} (${ncStart.files.length} file(s))` : ''} log=${logFile}`);

// ── structural ───────────────────────────────────────────────────────────────
check('factory state valid', () => {
  if (!ctx.state) return { ok: !task, detail: 'no AUTONOMOUS_STATE.json' };
  const errs = [...validateBacklog(ctx.tasks), ...validateState(ctx.state, ctx.tasks)];
  return { ok: !errs.length, detail: errs.join('\n') };
});

check('branch guard', () => {
  if (PROTECTED_BRANCHES.includes(ctx.branch)) return { ok: false, detail: `on protected branch ${ctx.branch}` };
  if (task && ctx.state.config.branch !== ctx.branch) return { ok: false, detail: `bound to ${ctx.state.config.branch}, on ${ctx.branch}` };
  return { ok: true };
});

if (task) {
  const ts = ctx.state.tasks[task.id];
  check('task is RUNNING or REVIEW in this run', () => ({
    ok: ['RUNNING', 'REVIEW'].includes(ts.status) && ts.runId === runId,
    detail: `status ${ts.status}, owner ${ts.runId}`,
  }));
  if (nc) {
    check('no-commit baseline recorded at task start', () => ({ ok: !!ncStart, detail: 'task was not started in no-commit mode' }));
    check('HEAD unchanged since task start (no commits in no-commit mode)', () => ({ ok: !!ncStart && !ncStart.headMoved, detail: ncStart ? `HEAD ${ncStart.headNow.slice(0, 10)} ≠ baseline ${ts.baseline.head.slice(0, 10)}` : 'no baseline' }));
    check('task has uncommitted changes since start', () => ({ ok: !!ncStart?.files.length, detail: 'no file differs from the task baseline' }));
    check('ownership: no edits to files that were already modified at task start', () => ({
      ok: !!ncStart && !ncStart.foreign.length,
      detail: `belong to other work (dirty before ${task.id} started): ${(ncStart?.foreign || []).join(', ')}`,
    }));
  } else {
    check('clean tree (gate checks committed HEAD)', () => {
      const d = dirtyWork(ctx);
      return { ok: !d.length, detail: `uncommitted: ${d.map(e => e.file).join(', ')}` };
    });
    check('has commits since task start', () => ({ ok: !!ts.baseCommit && ts.baseCommit !== head(ctx.root), detail: 'no commit since task start' }));
  }
  check('scope', () => {
    const files = nc ? (ncStart?.files || []) : ts.baseCommit ? changedFilesSince(ts.baseCommit, ctx.root) : [];
    const out = files.filter(f => !matchesAny(f, [...task.scope, ...ALWAYS_IN_SCOPE]));
    return { ok: !out.length, detail: `outside scope [${task.scope.join(', ')}]: ${out.slice(0, 20).join(', ')}${out.length > 20 ? ` …(+${out.length - 20})` : ''}` };
  });
}

// ── invariants from CLAUDE.md / CI ──────────────────────────────────────────
check('no curly quotes in public/js/recipes.js', () => {
  const s = fs.readFileSync(ctx.abs('public/js/recipes.js'), 'utf8');
  const n = (s.match(/[‘’]/g) || []).length;
  return { ok: n === 0, detail: `${n} curly quote(s)` };
});

check('node --check api/**/*.js + factory scripts', () => {
  const files = git(['ls-files', ...(nc ? ['--cached', '--others', '--exclude-standard'] : []), 'api/*.js', 'api/**/*.js', 'scripts/factory/*.mjs', 'scripts/factory/**/*.mjs'], ctx.root).split('\n').filter(Boolean)
    .filter(f => fs.existsSync(ctx.abs(f)));
  const bad = [];
  for (const f of [...new Set(files)]) { const r = sh(`node --check "${f}"`); if (!r.ok) bad.push(`${f}: ${tail(r.out)}`); }
  return { ok: !bad.length, detail: bad.join('\n') };
});

check('CI node --check list covers every api file (CLAUDE.md invariant 6)', () => {
  const wf = fs.readFileSync(ctx.abs('.github/workflows/build-check.yml'), 'utf8');
  const files = git(['ls-files', 'api/*.js', 'api/_lib/*.js'], ctx.root).split('\n').filter(Boolean);
  const missing = files.filter(f => !wf.includes(f));
  return { ok: !missing.length, detail: `missing from build-check.yml: ${missing.join(', ')}` };
}, { warnOnly: true });

check('no secrets committed', () => {
  const ut = nc ? ['--untracked'] : []; // no-commit: uncommitted new files are scanned too
  const live = gitTry(['grep', ...ut, '-n', '-I', '-E', 'sk_live_[A-Za-z0-9]{8,}', '--', '.', ':(exclude)node_modules'], ctx.root);
  const svc = gitTry(['grep', ...ut, '-n', '-I', '-E', 'SUPABASE_SERVICE_ROLE_KEY\\s*=', '--', '*.js', '*.mjs', '*.cjs', '*.json', '*.env'], ctx.root);
  const svcBad = svc.out.split('\n').filter(l => l && !/process\.env/.test(l));
  const envFiles = git(['ls-files'], ctx.root).split('\n').filter(f => /(^|\/)\.env(\.|$)/.test(f) && !/\.example$/.test(f));
  const problems = [...(live.ok ? live.out.split('\n') : []), ...svcBad, ...envFiles.map(f => `tracked env file: ${f}`)];
  return { ok: !problems.length, detail: problems.slice(0, 10).join('\n') };
});

check('npm test', () => { const r = sh('npm test --silent'); return { ok: r.ok, detail: tail(r.out) }; });

if (task) {
  for (const cmd of task.tests) check(`task test: ${cmd}`, () => { const r = sh(cmd); return { ok: r.ok, detail: tail(r.out) }; });
}

// ── full: real build must be reproducible from committed sources ────────────
if (level === 'full') {
  const before = new Set(statusEntries(ctx.root).map(e => e.file));
  // no-commit: pre-existing uncommitted files are compared and restored by content
  const beforeBufs = nc ? snapshotBuffers(ctx, dirtyPaths(ctx)) : null;
  const week = menuWeek();
  check(`build (MENU_WEEK=${week})`, () => { const r = sh('npm run build', { MENU_WEEK: String(week) }); return { ok: r.ok, detail: tail(r.out) }; });
  check('npm run validate:plans', () => { const r = sh('npm run validate:plans'); return { ok: r.ok, detail: tail(r.out) }; });
  check('verify-corpus-counts', () => { const r = sh('node scripts/verify-corpus-counts.mjs'); return { ok: r.ok, detail: tail(r.out) }; });
  check('validate:budget', () => { const r = sh('npm run validate:budget'); return { ok: r.ok, detail: tail(r.out) }; });
  check('smoke-analytics', () => { const r = sh('node scripts/smoke-analytics.mjs'); return { ok: r.ok, detail: tail(r.out) }; });
  // PDF-004: a diff that touches a PDF input re-runs the 14-language PDF
  // regression suite explicitly (≈ 15–20 s; it also runs inside npm test).
  const PDF_INPUTS = ['api/generate-pdf.js', 'public/js/shopping-list.js', 'public/js/i18n.js'];
  const taskFiles = nc ? (ncStart?.files || []) : task && ctx.state.tasks[task.id]?.baseCommit ? changedFilesSince(ctx.state.tasks[task.id].baseCommit, ctx.root) : [];
  const pdfTouched = taskFiles.filter(f => PDF_INPUTS.includes(f));
  if (pdfTouched.length) {
    check(`PDF regression suite (diff touches ${pdfTouched.join(', ')})`, () => { const r = sh('node --test tests/pdf/regression.test.mjs'); return { ok: r.ok, detail: tail(r.out) }; });
  }
  // QA-008: the E2E suite runs on the fresh build. Any failed, skipped or
  // pending test, or a runner that cannot start, fails the gate (never a WARN).
  const cyCmd = cypressCommand();
  let cyRetried = [];
  check(`Cypress E2E (${cyCmd})`, () => {
    clearSummary(ctx.root);
    const r = sh(cyCmd);
    const v = judgeCypress({ exitCode: r.code, summary: readSummary(ctx.root), out: r.out });
    cyRetried = v.retried || [];
    fs.appendFileSync(logFile, `
[cypress] ${v.ok ? 'PASS' : 'FAIL'}: ${v.detail}
`);
    return { ok: v.ok, detail: v.detail };
  });
  // A test that only passed on a retry still passes, but it is reported.
  check('Cypress: no test needed a retry', () => ({ ok: !cyRetried.length, detail: `passed only after a retry: ${cyRetried.join('; ')}` }), { warnOnly: true });
  check('generated output in sync with sources', () => {
    const after = statusEntries(ctx.root).filter(e => !before.has(e.file) && !BOOKKEEPING.includes(e.file) && !e.file.startsWith('docs/autonomous/'));
    const drift = after.filter(e => {
      if (e.file !== 'public/sitemap.xml' || e.code.trim() !== 'M') return true;
      // sitemap <lastmod> is always "today": ignore lines that differ only there
      const d = git(['diff', '-U0', '--', e.file], ctx.root).split('\n').filter(l => /^[-+](?![-+])/.test(l) && !/<lastmod>/.test(l));
      return d.length > 0;
    });
    const changedDirty = beforeBufs ? [...beforeBufs].filter(([f, buf]) => {
      if (BOOKKEEPING.includes(f) || f.startsWith('docs/autonomous/')) return false;
      let cur = null; try { cur = fs.readFileSync(ctx.abs(f)); } catch { /* deleted */ }
      return buf === null ? cur !== null : (cur === null || !cur.equals(buf));
    }).map(([f]) => f) : [];
    const all = [...drift.map(e => e.file), ...changedDirty];
    return { ok: !all.length, detail: `build changed ${all.length} file(s) — regenerate ${nc ? 'them' : 'and commit them'}: ${all.slice(0, 15).join(', ')}` };
  });
  // Restore everything the build touched (tracked → checkout, new → delete).
  const touched = statusEntries(ctx.root).filter(e => !before.has(e.file) && !BOOKKEEPING.includes(e.file) && !e.file.startsWith('docs/autonomous/'));
  const tracked = touched.filter(e => e.code !== '??').map(e => e.file);
  for (let i = 0; i < tracked.length; i += 200) git(['checkout', '--', ...tracked.slice(i, i + 200)], ctx.root);
  for (const e of touched.filter(e => e.code === '??')) fs.rmSync(ctx.abs(e.file), { force: true });
  const restoredDirty = beforeBufs ? restoreBuffers(ctx, new Map([...beforeBufs].filter(([f]) => !BOOKKEEPING.includes(f) && !f.startsWith('docs/autonomous/')))) : [];
  if (touched.length || restoredDirty.length) console.log(`restored ${touched.length + restoredDirty.length} build-touched file(s)`);
}

if (level !== 'full') {
  const note = 'Cypress E2E not run: quick gate (it runs in every full gate)';
  console.log(`NOTE ${note}`);
  fs.appendFileSync(logFile, `
[cypress] ${note}
`);
}

// ── verdict ──────────────────────────────────────────────────────────────────
const failed = results.filter(r => r.status === 'FAIL').map(r => r.name);
const verdict = failed.length ? 'FAIL' : 'PASS';
const secs = ((Date.now() - startedAt.getTime()) / 1000).toFixed(0);
console.log(`\nGATE ${verdict} (${level}, ${results.length} checks, ${secs}s)${failed.length ? ` — failed: ${failed.join('; ')}` : ''}`);

if (task) {
  const fresh = loadContext(); // re-read: nothing above may have rewritten state, but be safe
  let h = head(fresh.root);
  if (nc && ncStart) {
    // The gate vouches only for content it saw for the whole run.
    const end = taskChanges(fresh, fresh.state.tasks[task.id]);
    if (end.fingerprint !== ncStart.fingerprint) {
      results.push({ name: 'task files unchanged during the gate', status: 'FAIL', ms: 0, detail: `${shortFp(ncStart.fingerprint)} → ${shortFp(end.fingerprint)}` });
      failed.push('task files unchanged during the gate');
      console.log(`FAIL task files unchanged during the gate (${shortFp(ncStart.fingerprint)} → ${shortFp(end.fingerprint)})`);
    }
    h = end.fingerprint;
  }
  const v2 = failed.length ? 'FAIL' : 'PASS';
  recordGate(fresh.state, task.id, { result: v2, head: h, level, runId, failed, now: now().toISOString() });
  saveState(fresh);
  const rows = results.map(r => `| ${r.status === 'PASS' ? '✅' : r.status === 'WARN' ? '⚠️' : '❌'} ${r.status} | ${r.name.replace(/\|/g, '\\|')} | ${(r.ms / 1000).toFixed(1)}s |`);
  appendEvidence(fresh, task.id, `\n### Gate ${now().toISOString()} — ${v2} (${level}) @ ${shortFp(h)}\n\n| result | check | time |\n|---|---|---|\n${rows.join('\n')}\n`);
  appendProgress(fresh, { runId, task: task.id, event: `GATE ${v2}`, detail: `${level}${failed.length ? `; failed: ${failed.join('; ')}` : ''}` });
  const ts = fresh.state.tasks[task.id];
  if (ts.status === 'BLOCKED') console.log(`TASK BLOCKED: ${ts.blockedReason}`);
  if (nc && ts.baseline) {
    const cp = writeCheckpoint(fresh, task.id, ts, { label: `gate-${v2.toLowerCase()}`, runId });
    console.log(`no-commit checkpoint #${cp.seq} (${cp.changes.files.length} file(s), ${shortFp(cp.changes.fingerprint)})`);
  }
  process.exit(v2 === 'PASS' ? 0 : 1);
}
process.exit(verdict === 'PASS' ? 0 : 1);
