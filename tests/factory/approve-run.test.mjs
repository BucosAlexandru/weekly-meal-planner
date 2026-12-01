// approve-run: the owner's explicit, per-task approval to run a risk=high task
// in the factory. The risk rating is never changed; without the approval the
// task stays ineligible.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { emptyState, syncTasks, ineligibility, isRunApproved } from '../../scripts/factory/lib/state.mjs';

const FACTORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts/factory/factory.mjs');

const T = (id, risk) => ({ id, title: id, priority: 'P1', risk, autonomy: 'auto', blockers: [], deps: [], pilot: false, order: 1, scope: ['src/**'], acceptance: ['a'], tests: [] });

test('risk=high is ineligible until approved; approval needs a note; other tasks unaffected', () => {
  const st = emptyState(); st.config.pilotMode = false;
  const hi = T('HI-001', 'high'), lo = T('LO-001', 'low');
  syncTasks(st, [hi, lo], '2026-11-22');
  assert.match(ineligibility(st, hi), /risk=high needs a human \(factory approve-run\)/);
  assert.equal(ineligibility(st, lo), null);
  st.config.approvedRuns = { 'HI-001': { note: '' } };
  assert.equal(isRunApproved(st, 'HI-001'), false, 'empty note is not an approval');
  assert.match(ineligibility(st, hi), /risk=high/);
  st.config.approvedRuns = { 'HI-001': { note: 'owner approved', at: '2026-11-22' } };
  assert.equal(ineligibility(st, hi), null);
  assert.equal(isRunApproved(st, 'LO-001'), false);
});

test('CLI approve-run: human-only checks (note, lock, risk=high only, not while open), revoke', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-approve-'));
  const g = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim();
  g('init', '-q', '-b', 'main'); g('config', 'user.email', 't@t.local'); g('config', 'user.name', 'T'); g('config', 'commit.gpgsign', 'false');
  const w = (rel, s) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), s); };
  const task = (id, risk) => `### ${id} — Demo ${id}\n\n**Meta:** area=1 · priority=P1 · risk=${risk} · deps=none · gate=quick · autonomy=auto\n**Scope:** \`src/**\`\n\n**Acceptance criteria:**\n1. ok\n\n**Test commands:**\n- \`node -e ""\`\n`;
  w('package.json', '{"name":"t","private":true,"scripts":{"test":"node -e \\"\\""}}');
  w('public/js/recipes.js', 'export const recipes = [];\n');
  w('.github/workflows/build-check.yml', 'name: ci\n');
  w('docs/autonomous/AUTONOMOUS_PROGRESS.md', '# P\n');
  w('docs/autonomous/IMPLEMENTATION_BACKLOG.md', ['# B', '', task('HI-001', 'high'), task('LO-001', 'low'), task('HI-002', 'high').replace('autonomy=auto', 'autonomy=human')].join('\n'));
  g('add', '-A'); g('commit', '-q', '-m', 'init'); g('checkout', '-q', '-b', 'factory/test');
  const f = (args, env = { FACTORY_NOW: '2026-11-22T10:00:00Z' }) => { const r = spawnSync(process.execPath, [FACTORY, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env } }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
  assert.equal(f(['init']).code, 0); assert.equal(f(['bind', '--branch', 'factory/test']).code, 0);
  const sp = path.join(dir, 'docs/autonomous/AUTONOMOUS_STATE.json');
  const s0 = JSON.parse(fs.readFileSync(sp, 'utf8')); s0.config.pilotMode = false; fs.writeFileSync(sp, JSON.stringify(s0, null, 2));
  assert.match(f(['status']).out, /HI-001.*risk=high needs a human/);
  assert.match(f(['approve-run', 'HI-001']).out, /--note/);
  assert.match(f(['approve-run', 'LO-001', '--note', 'x']).out, /only for risk=high tasks/);
  assert.match(f(['approve-run', 'HI-001', '--note', '   ']).out, /non-blank/);
  assert.match(f(['approve-run', 'HI-002', '--note', 'owner']).out, /approve-run would have no effect/);
  const R = (/RUN_ID=(\S+)/.exec(f(['preflight']).out) || [])[1];
  assert.equal(f(['approve-run', 'HI-001', '--note', 'owner']).code, 3, 'refused while a run holds the lock');
  assert.equal(f(['finish', '--run', R]).code, 0);
  assert.match(f(['approve-run', 'HI-001', '--note', 'owner approved 2026-11-22']).out, /approved to run in the factory/);
  assert.equal(JSON.parse(fs.readFileSync(sp, 'utf8')).config.approvedRuns['HI-001'].note, 'owner approved 2026-11-22');
  const R2 = (/RUN_ID=(\S+)/.exec(f(['preflight']).out) || [])[1];
  assert.match(f(['next', '--run', R2]).out, /NEXT HI-001/);
  assert.equal(f(['start', 'HI-001', '--run', R2]).code, 0);
  assert.equal(f(['finish', '--run', R2, '--force']).code, 0);
  assert.match(f(['approve-run', 'HI-001', '--revoke', '--note', 'x']).out, /is RUNNING; approve or revoke between runs/);
  // backlog risk rating untouched
  assert.match(fs.readFileSync(path.join(dir, 'docs/autonomous/IMPLEMENTATION_BACKLOG.md'), 'utf8'), /HI-001[\s\S]*risk=high/);
});
