// End-to-end: drives factory.mjs + gate.mjs in a throwaway git repo through a
// full task lifecycle, an interrupted run (stale lock + dirty tree), lock
// contention, a failing gate and a blocked task whose work gets parked.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FACTORY = path.resolve(HERE, '../../scripts/factory/factory.mjs');
const GATE = path.resolve(HERE, '../../scripts/factory/gate.mjs');

const task = (id, meta, scope, testCmd) => `### ${id} — Demo task ${id}

**Meta:** ${meta}
**Scope:** ${scope}

**Acceptance criteria:**
1. The file exists.
2. The test passes.

**Test commands:**
- \`${testCmd}\`
`;

function setupRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-e2e-'));
  const g = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim();
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 'factory@test.local');
  g('config', 'user.name', 'Factory Test');
  g('config', 'commit.gpgsign', 'false');
  const w = (rel, s) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), s); };
  w('package.json', JSON.stringify({ name: 'e2e', private: true, scripts: { test: 'node -e ""' } }));
  w('public/js/recipes.js', 'export const recipes = [];\n');
  w('.github/workflows/build-check.yml', 'name: ci\n');
  w('check-b.mjs', "import fs from 'node:fs'; process.exit(fs.existsSync('src/b-fixed.js') ? 0 : 1);\n");
  w('docs/autonomous/AUTONOMOUS_PROGRESS.md', '# Progress\n\n');
  w('docs/autonomous/IMPLEMENTATION_BACKLOG.md', [
    '# Backlog', '', '## Demo', '',
    task('DM-001', 'area=1 · priority=P1 · risk=low · deps=none · gate=quick · autonomy=auto', '`src/**`', 'node -e "process.exit(0)"'),
    task('DM-002', 'area=1 · priority=P2 · risk=low · deps=none · gate=quick · autonomy=auto', '`src/**`', 'node check-b.mjs'),
    task('DM-003', 'area=1 · priority=P0 · risk=low · deps=none · gate=quick · autonomy=auto · blocker=SB-99', '`src/**`', 'node -e ""'),
  ].join('\n'));
  g('add', '-A'); g('commit', '-q', '-m', 'init');
  g('checkout', '-q', '-b', 'factory/test');
  return { dir, g, w };
}

function runner(dir) {
  return (script, args, env = {}) => {
    const r = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env } });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
}

test('factory lifecycle, interruption recovery, contention, gate failure, parking', () => {
  const { dir, g, w } = setupRepo();
  const run = runner(dir);
  const T1 = { FACTORY_NOW: '2026-10-14T10:00:00Z' };
  const f = (args, env = T1) => run(FACTORY, args, env);

  assert.equal(f(['init']).code, 0);
  assert.equal(f(['bind', '--branch', 'factory/test']).code, 0);
  const sp = path.join(dir, 'docs/autonomous/AUTONOMOUS_STATE.json');
  const s0 = JSON.parse(fs.readFileSync(sp, 'utf8')); s0.config.pilotMode = false; fs.writeFileSync(sp, JSON.stringify(s0, null, 2));
  assert.match(f(['validate']).out, /VALID: 3 tasks/);
  g('add', '-A'); g('commit', '-q', '-m', 'factory state');

  // never bound to / run on a protected branch, never on a branch it is not bound to
  assert.match(f(['bind', '--branch', 'main']).out, /cannot bind the factory to "main"/);
  g('checkout', '-q', '-b', 'other');
  assert.match(f(['preflight']).out, /bound to "factory\/test"/);
  g('checkout', '-q', 'factory/test');

  // macOS: a file committed under an NFD name shows up as an untracked NFC
  // "phantom" in every checkout; it must not be mistaken for dirty work.
  if (process.platform === 'darwin') {
    g('config', 'core.precomposeunicode', 'false'); // store the NFD path verbatim…
    const nfd = 'img/Ku\u0308nefe.jpeg';
    w(nfd, 'x');
    const sha = g('hash-object', '-w', nfd);
    g('update-index', '--add', '--cacheinfo', `100644,${sha},${nfd}`);
    g('commit', '-q', '-m', 'NFD upload');
    g('config', 'core.precomposeunicode', 'true'); // …then read it back as the real repo does
    assert.match(g('status', '--porcelain', '--untracked-files=all'), /\?\? "?img\//, 'phantom visible to git status');
  }

  // ── run 1: happy path for DM-001
  let r = f(['preflight']);
  assert.equal(r.code, 0, r.out);
  const R1 = /RUN_ID=(\S+)/.exec(r.out)[1];
  r = f(['next', '--run', R1]);
  assert.match(r.out, /^NEXT DM-001/m, 'P0 DM-003 is spec-blocked so P1 DM-001 comes first');
  assert.equal(f(['start', 'DM-001', '--run', R1]).code, 0);
  w('src/a.js', 'export const a = 1;\n');
  g('add', 'src/a.js'); g('commit', '-q', '-m', 'DM-001: add a');
  r = run(GATE, ['--task', 'DM-001', '--run', R1], T1);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /GATE PASS/);
  assert.equal(f(['submit', 'DM-001', '--run', R1]).code, 0);
  assert.equal(f(['review', 'DM-001', '--run', R1, '--verdict', 'PASS', '--summary', 'all ACs verified']).code, 0);
  // done refuses until the AC evidence is filled in
  r = f(['done', 'DM-001', '--run', R1]);
  assert.notEqual(r.code, 0);
  assert.match(r.out, /lacks AC1, AC2/);
  const ev = path.join(dir, 'docs/autonomous/evidence/DM-001.md');
  fs.writeFileSync(ev, fs.readFileSync(ev, 'utf8').replace('- AC1 ⏳', '- AC1 ✅ src/a.js —').replace('- AC2 ⏳', '- AC2 ✅ gate task test —'));
  r = f(['done', 'DM-001', '--run', R1]);
  assert.equal(r.code, 0, r.out);
  assert.match(g('log', '-1', '--format=%s'), /factory: DM-001 DONE/);

  // ── run 1 continues with DM-002 and "dies" with uncommitted work
  assert.match(f(['next', '--run', R1]).out, /^NEXT DM-002/m);
  assert.equal(f(['start', 'DM-002', '--run', R1]).code, 0);
  w('src/b.js', 'export const b = 2;\n');

  // a second worker 30 min later sees a fresh lock and exits quietly (code 3)
  r = f(['preflight'], { FACTORY_NOW: '2026-10-14T10:30:00Z' });
  assert.equal(r.code, 3);
  assert.match(r.out, /LOCKED by r-/);

  // ── run 2, 2h later: stale lock taken over, dirty work moved to a recovery branch
  const T2 = { FACTORY_NOW: '2026-10-14T12:00:00Z' };
  r = f(['preflight'], T2);
  assert.equal(r.code, 0, r.out);
  const R2 = /RUN_ID=(\S+)/.exec(r.out)[1];
  assert.match(r.out, /took over stale lock/);
  assert.match(r.out, /moved 1 uncommitted file\(s\) to branch factory-recovery\//);
  assert.match(r.out, /recovered DM-002 from .* → READY/);
  const recovery = /branch (factory-recovery\/\S+)/.exec(r.out)[1];
  assert.equal(g('show', `${recovery}:src/b.js`), 'export const b = 2;');
  assert.ok(!fs.existsSync(path.join(dir, 'src/b.js')), 'factory branch is clean again');
  const st = JSON.parse(fs.readFileSync(path.join(dir, 'docs/autonomous/AUTONOMOUS_STATE.json'), 'utf8'));
  assert.equal(st.tasks['DM-002'].status, 'READY');
  assert.equal(st.tasks['DM-002'].interruptions, 1);
  assert.equal(st.tasks['DM-001'].status, 'DONE');

  // ── run 2: DM-002 fails its gate, then gets blocked; its commit is parked
  assert.equal(f(['start', 'DM-002', '--run', R2], T2).code, 0);
  const base = g('rev-parse', 'HEAD');
  w('src/c.js', 'export const c = 3;\n');
  g('add', 'src/c.js'); g('commit', '-q', '-m', 'DM-002: wrong fix');
  r = run(GATE, ['--task', 'DM-002', '--run', R2], T2);
  assert.equal(r.code, 1);
  assert.match(r.out, /FAIL task test: node check-b\.mjs/);
  r = f(['submit', 'DM-002', '--run', R2], T2);
  assert.notEqual(r.code, 0, 'submit refused after a failing gate');
  r = f(['block', 'DM-002', '--run', R2, '--reason', 'needs a product decision'], T2);
  assert.equal(r.code, 0, r.out);
  const parked = /parked on (factory-parked\/\S+)/.exec(r.out)[1];
  assert.equal(g('show', `${parked}:src/c.js`), 'export const c = 3;');
  assert.ok(!fs.existsSync(path.join(dir, 'src/c.js')));
  assert.equal(g('rev-parse', 'HEAD~1'), base, 'factory branch = base + checkpoint commit');

  r = f(['next', '--run', R2], T2);
  assert.match(r.out, /^NONE/m);
  assert.match(r.out, /DM-003 SPEC BLOCKER: SB-99/);
  assert.match(r.out, /DM-002 needs a product decision/);

  r = f(['finish', '--run', R2, '--outcome', 'no eligible tasks'], T2);
  assert.equal(r.code, 0, r.out);
  assert.equal(f(['lock-status'], T2).out.trim(), 'free');
  assert.equal(g('status', '--porcelain').split('\n').filter(l => l && !l.includes('img/')).join('\n'), '', 'everything checkpointed');
  const progress = fs.readFileSync(path.join(dir, 'docs/autonomous/AUTONOMOUS_PROGRESS.md'), 'utf8');
  for (const ev2 of ['RUN START', 'START', 'GATE PASS', 'REVIEW PASS', 'DONE', 'GATE FAIL', 'BLOCKED', 'RUN END']) assert.ok(progress.includes(`**${ev2}`), `progress has ${ev2}`);
  assert.equal(f(['validate'], T2).code, 0);

  // human unblocks; DM-002 becomes eligible again with a fresh repair budget
  assert.equal(f(['unblock', 'DM-002', '--note', 'decision made'], T2).code, 0);
  assert.match(f(['status'], T2).out, /eligible now: DM-002/);
});
