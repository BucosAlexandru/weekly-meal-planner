// End-to-end (throwaway git repo): a task in REVIEW survives checkpoint-only
// commits on top of the reviewed commit (finish/journal), but any source or
// report change on top is refused; `resubmit` is the only way back to RUNNING
// for a builder repair, and it costs a repair.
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

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-resubmit-'));
  const g = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim();
  const w = (rel, s) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), s); };
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 'factory@test.local'); g('config', 'user.name', 'Factory Test'); g('config', 'commit.gpgsign', 'false');
  w('package.json', JSON.stringify({ name: 'e2e', private: true, scripts: { test: 'node -e ""' } }));
  w('public/js/recipes.js', 'export const recipes = [];\n');
  w('.github/workflows/build-check.yml', 'name: ci\n');
  w('docs/autonomous/AUTONOMOUS_PROGRESS.md', '# Progress\n\n');
  w('docs/autonomous/OWNER_DECISIONS.md', '# Owner decisions\n');
  w('docs/autonomous/IMPLEMENTATION_BACKLOG.md', `# Backlog

## Demo

### DM-001 — Demo task

**Meta:** area=1 · priority=P1 · risk=low · deps=none · gate=quick · autonomy=auto
**Scope:** \`src/**\`

**Acceptance criteria:**
1. The file exists.

**Test commands:**
- \`node -e "process.exit(0)"\`
`);
  g('add', '-A'); g('commit', '-q', '-m', 'init');
  g('checkout', '-q', '-b', 'factory/test');
  const env = { FACTORY_NOW: '2026-11-21T10:00:00Z' };
  const run = (script, args) => { const r = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env } }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
  const f = args => run(FACTORY, args);
  assert.equal(f(['init']).code, 0);
  assert.equal(f(['bind', '--branch', 'factory/test']).code, 0);
  const sp = path.join(dir, 'docs/autonomous/AUTONOMOUS_STATE.json');
  const s0 = JSON.parse(fs.readFileSync(sp, 'utf8')); s0.config.pilotMode = false; fs.writeFileSync(sp, JSON.stringify(s0, null, 2));
  g('add', '-A'); g('commit', '-q', '-m', 'factory state');
  return { dir, g, w, f, gate: args => run(GATE, args), state: () => JSON.parse(fs.readFileSync(sp, 'utf8')) };
}

function toReview({ g, w, f, gate }, src = 'export const a = 1;\n') {
  const R = /RUN_ID=(\S+)/.exec(f(['preflight']).out)[1];
  assert.match(f(['next', '--run', R]).out, /NEXT DM-001/);
  assert.equal(f(['start', 'DM-001', '--run', R]).code, 0);
  w('src/a.js', src); g('add', 'src/a.js'); g('commit', '-q', '-m', 'DM-001: add a');
  const gr = gate(['--task', 'DM-001', '--run', R]);
  assert.equal(gr.code, 0, gr.out);
  assert.equal(f(['submit', 'DM-001', '--run', R]).code, 0);
  return R;
}
const fillEvidence = dir => {
  const ev = path.join(dir, 'docs/autonomous/evidence/DM-001.md');
  fs.writeFileSync(ev, fs.readFileSync(ev, 'utf8').replace('- AC1 ⏳', '- AC1 ✅ src/a.js —'));
};

test('checkpoint-only commits on top of the reviewed commit are tolerated by review and done', () => {
  const ctx = setup();
  const { dir, g, w, f } = ctx;
  const R = toReview(ctx);
  const reviewed = g('rev-parse', 'HEAD');
  // the run ends with the task still in REVIEW → finish writes a checkpoint commit
  assert.equal(f(['finish', '--run', R, '--force', '--outcome', 'left in review']).code, 0);
  // the owner appends to the journal between runs
  w('docs/autonomous/OWNER_DECISIONS.md', '# Owner decisions\n| x | y |\n');
  g('add', 'docs/autonomous/OWNER_DECISIONS.md'); g('commit', '-q', '-m', 'owner journal');
  assert.notEqual(g('rev-parse', 'HEAD'), reviewed);
  const R2 = /RUN_ID=(\S+)/.exec(f(['preflight']).out)[1];
  assert.match(f(['next', '--run', R2]).out, /RESUME DM-001 \(REVIEW\)/);
  const r = f(['review', 'DM-001', '--run', R2, '--verdict', 'PASS', '--summary', 'ok']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /only checkpoint commits on top of/);
  fillEvidence(dir);
  const d = f(['done', 'DM-001', '--run', R2]);
  assert.equal(d.code, 0, d.out);
  assert.equal(ctx.state().tasks['DM-001'].status, 'DONE');
  assert.equal(ctx.state().tasks['DM-001'].commit, reviewed, 'the reviewed commit is what is recorded');
});

test('a source or report commit on top of the reviewed commit is still refused', () => {
  for (const rel of ['src/b.js', 'docs/autonomous/reports/DM-001.md', 'docs/autonomous/IMPLEMENTATION_BACKLOG.md']) {
    const ctx = setup();
    const { g, f } = ctx;
    const R = toReview(ctx);
    const abs = path.join(ctx.dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.appendFileSync(abs, `\nchanged ${rel}\n`); // append: the task block must stay parseable
    g('add', rel); g('commit', '-q', '-m', `touch ${rel}`);
    const r = f(['review', 'DM-001', '--run', R, '--verdict', 'PASS', '--summary', 'ok']);
    assert.notEqual(r.code, 0, `${rel}: review must refuse`);
    assert.match(r.out, /review must target the submitted commit/);
  }
});

test('moving a reviewed source file into evidence/ after review is refused (renames list both paths)', () => {
  // review round 1 counter-example: `git mv src/a.js docs/autonomous/evidence/a.js`
  // used to show up as one checkpoint path and let done complete the old commit.
  for (const dest of ['docs/autonomous/evidence/a.js', 'docs/autonomous/OWNER_DECISIONS-copy.md']) {
    const ctx = setup();
    const { dir, g, f } = ctx;
    const R = toReview(ctx);
    assert.equal(f(['review', 'DM-001', '--run', R, '--verdict', 'PASS', '--summary', 'ok']).code, 0);
    g('mv', 'src/a.js', dest); g('commit', '-q', '-m', `move to ${dest}`);
    fillEvidence(dir);
    const d = f(['done', 'DM-001', '--run', R]);
    assert.notEqual(d.code, 0, `${dest}: done must refuse`);
    assert.match(d.out, /is not the reviewed commit/);
  }
});

test('gate scope sees both sides of a move (out-of-scope file moved into an allowed folder)', () => {
  const ctx = setup();
  const { g, w, f, gate } = ctx;
  w('lib/secret.js', 'export const s = 1;\n'); g('add', 'lib/secret.js'); g('commit', '-q', '-m', 'outside scope, before the task');
  const R = /RUN_ID=(\S+)/.exec(f(['preflight']).out)[1];
  assert.equal(f(['start', 'DM-001', '--run', R]).code, 0);
  fs.mkdirSync(path.join(ctx.dir, 'src'), { recursive: true });
  g('mv', 'lib/secret.js', 'src/secret.js'); g('commit', '-q', '-m', 'DM-001: move a file into scope');
  const r = gate(['--task', 'DM-001', '--run', R]);
  assert.notEqual(r.code, 0, r.out);
  assert.match(r.out, /FAIL\s+scope[\s\S]*lib\/secret\.js/);
});

test('resubmit: builder repair after a PASS review goes through gate + submit + a new review, and costs a repair', () => {
  const ctx = setup();
  const { dir, g, w, f, gate } = ctx;
  const R = toReview(ctx);
  assert.equal(f(['review', 'DM-001', '--run', R, '--verdict', 'PASS', '--summary', 'ok, one low note']).code, 0);
  assert.match(f(['resubmit', 'DM-001', '--run', R]).out, /--reason/);
  const rs = f(['resubmit', 'DM-001', '--run', R, '--reason', 'fix the low note']);
  assert.equal(rs.code, 0, rs.out);
  assert.equal(ctx.state().tasks['DM-001'].status, 'RUNNING');
  assert.equal(ctx.state().tasks['DM-001'].repairs, 1);
  w('src/a.js', 'export const a = 2;\n'); g('add', 'src/a.js'); g('commit', '-q', '-m', 'DM-001: repair');
  fillEvidence(dir);
  assert.notEqual(f(['done', 'DM-001', '--run', R]).code, 0, 'done refuses before a new gate/submit/review');
  assert.equal(gate(['--task', 'DM-001', '--run', R]).code, 0);
  assert.equal(f(['submit', 'DM-001', '--run', R]).code, 0);
  assert.equal(f(['review', 'DM-001', '--run', R, '--verdict', 'PASS', '--summary', 'round 2']).code, 0);
  const d = f(['done', 'DM-001', '--run', R]);
  assert.equal(d.code, 0, d.out);
  assert.equal(ctx.state().tasks['DM-001'].commit, g('rev-parse', 'HEAD~1'), 'repair commit recorded (HEAD is the DONE checkpoint)');
});
