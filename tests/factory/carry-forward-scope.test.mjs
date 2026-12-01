// No-commit carry-forward: on restart, only files inside the task's Scope are
// carried as its own work. An out-of-scope file recorded by the earlier attempt
// stays foreign (off-limits) instead of failing the restarted task's scope gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const FACTORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts/factory/factory.mjs');

test('restart carries in-scope work only; out-of-scope edits from the earlier attempt stay foreign', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-carry-'));
  const g = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim();
  g('init', '-q', '-b', 'main'); g('config', 'user.email', 't@t.local'); g('config', 'user.name', 'T'); g('config', 'commit.gpgsign', 'false');
  const w = (rel, s) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), s); };
  w('package.json', '{"name":"t","private":true,"scripts":{"test":"node -e \\"\\""}}');
  w('public/js/recipes.js', 'export const recipes = [];\n');
  w('.github/workflows/build-check.yml', 'name: ci\n');
  w('docs/autonomous/AUTONOMOUS_PROGRESS.md', '# P\n');
  w('docs/autonomous/IMPLEMENTATION_BACKLOG.md', '# B\n\n### CF-001 — Demo\n\n**Meta:** area=1 · priority=P1 · risk=low · deps=none · gate=quick · autonomy=auto\n**Scope:** `src/**`\n\n**Acceptance criteria:**\n1. ok\n\n**Test commands:**\n- `node -e ""`\n');
  w('src/a.js', 'a\n'); w('tools/infra.js', 'infra\n');
  g('add', '-A'); g('commit', '-q', '-m', 'init'); g('checkout', '-q', '-b', 'factory/test');
  const env = { FACTORY_NOW: '2026-11-23T10:00:00Z' };
  const f = (args) => { const r = spawnSync(process.execPath, [FACTORY, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env } }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
  const runId = out => (/RUN_ID=(\S+)/.exec(out) || [])[1];
  assert.equal(f(['init']).code, 0); assert.equal(f(['bind', '--branch', 'factory/test']).code, 0);
  const sp = path.join(dir, 'docs/autonomous/AUTONOMOUS_STATE.json');
  const s0 = JSON.parse(fs.readFileSync(sp, 'utf8')); s0.config.pilotMode = false; fs.writeFileSync(sp, JSON.stringify(s0, null, 2));
  g('add', '-A'); g('commit', '-q', '-m', 'state');
  assert.equal(f(['mode', '--no-commit', 'on', '--note', 'owner approved']).code, 0);

  // attempt 1: an in-scope edit plus an out-of-scope edit made while the task was open
  const R1 = runId(f(['preflight']).out);
  assert.equal(f(['start', 'CF-001', '--run', R1]).code, 0);
  w('src/a.js', 'a work\n'); w('tools/infra.js', 'infra edited meanwhile\n');
  assert.match(f(['block', 'CF-001', '--run', R1, '--reason', 'parked']).out, /BLOCKED CF-001/);
  assert.equal(f(['finish', '--run', R1]).code, 0);

  // attempt 2: only src/a.js is carried; tools/infra.js stays a foreign baseline file
  assert.equal(f(['unblock', 'CF-001', '--note', 'owner']).code, 0);
  const R2 = runId(f(['preflight']).out);
  const st = f(['start', 'CF-001', '--run', R2]);
  assert.equal(st.code, 0, st.out);
  assert.match(st.out, /stay this task's work: src\/a\.js(\s|$)/);
  assert.doesNotMatch(st.out, /tools\/infra\.js/);
  const bl = JSON.parse(fs.readFileSync(sp, 'utf8')).tasks['CF-001'].baseline;
  assert.ok(!('src/a.js' in bl.files), 'own in-scope work is carried');
  assert.ok('tools/infra.js' in bl.files, 'out-of-scope file is off-limits (foreign)');
  assert.deepEqual(bl.carried, ['src/a.js']);
  const d = f(['diff', 'CF-001', '--stat']).out;
  assert.match(d, /src\/a\.js/);
  assert.doesNotMatch(d, /tools\/infra\.js/);
});
