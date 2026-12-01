// End-to-end for NO-COMMIT mode (state.config.noCommit): drives factory.mjs +
// gate.mjs in a throwaway git repo and proves, with ZERO commits made by the
// factory:
//   1. a task runs start → gate → submit → review FAIL → repair → review PASS →
//      resubmit → review PASS → done on uncommitted files;
//   2. pre-existing uncommitted work (another task's) is never touched and a
//      task that edits it fails the ownership check;
//   3. an interrupted run (stale lock + deleted / corrupted text and binary
//      files) is recovered: preflight snapshots and reports, restore brings the
//      files back byte-identical, the old gate fingerprint matches again;
//   4. checkpoint tampering is detected and restore refuses;
//   5. block keeps the work in place and checkpoints it;
//   6. a task started before the mode was switched on is adopted, not lost.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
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
const META = p => `area=1 · priority=${p} · risk=low · deps=none · gate=quick · autonomy=auto`;

function setupRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-nc-'));
  const g = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim();
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 'factory@test.local');
  g('config', 'user.name', 'Factory Test');
  g('config', 'commit.gpgsign', 'false');
  g('config', 'core.autocrlf', 'false');
  const w = (rel, s) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), s); };
  w('package.json', JSON.stringify({ name: 'e2e', private: true, scripts: { test: 'node -e ""' } }));
  w('public/js/recipes.js', 'export const recipes = [];\n');
  w('.github/workflows/build-check.yml', 'name: ci\n');
  w('src/shared.js', 'export const shared = 1;\n');
  w('src/old.js', 'export const old = true;\n');
  w('check-b.mjs', "import fs from 'node:fs'; process.exit(fs.existsSync('src/b-fixed.js') ? 0 : 1);\n");
  w('docs/autonomous/AUTONOMOUS_PROGRESS.md', '# Progress\n\n');
  w('docs/autonomous/IMPLEMENTATION_BACKLOG.md', [
    '# Backlog', '', '## Demo', '',
    task('DM-001', META('P0'), '`src/**`', 'node -e "process.exit(0)"'),
    task('DM-002', META('P1'), '`src/**`', 'node check-b.mjs'),
    task('DM-003', META('P2'), '`src/**`', 'node -e ""'),
    task('DM-004', META('P3'), '`src/**`', 'node -e ""'),
  ].join('\n'));
  // fixture setup (before the factory exists) — the only commits in this repo
  g('add', '-A'); g('commit', '-q', '-m', 'init');
  g('checkout', '-q', '-b', 'factory/test');
  return { dir, g, w, abs: rel => path.join(dir, rel) };
}

function runner(dir) {
  return (script, args, env = {}) => {
    const r = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env } });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
}

const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');
const state = dir => JSON.parse(fs.readFileSync(path.join(dir, 'docs/autonomous/AUTONOMOUS_STATE.json'), 'utf8'));
const runIdOf = out => (/RUN_ID=(\S+)/.exec(out) || [])[1];
function markAcs(dir, id) {
  const p = path.join(dir, `docs/autonomous/evidence/${id}.md`);
  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/AC(\d) ⏳/g, 'AC$1 ✅ demo proof'));
}
function gitFootprint(g) {
  return { commits: g('rev-list', '--all', '--count'), head: g('rev-parse', 'HEAD'), refs: g('for-each-ref', '--format=%(refname) %(objectname)'), stash: g('stash', 'list') };
}

function bootstrap() {
  const repo = setupRepo();
  const { dir, g } = repo;
  const run = runner(dir);
  const T = iso => ({ FACTORY_NOW: iso });
  const f = (args, env = T('2026-11-22T10:00:00Z')) => run(FACTORY, args, env);
  const gate = (args, env = T('2026-11-22T10:00:00Z')) => run(GATE, args, env);
  assert.equal(f(['init']).code, 0);
  assert.equal(f(['bind', '--branch', 'factory/test']).code, 0);
  const sp = path.join(dir, 'docs/autonomous/AUTONOMOUS_STATE.json');
  const s0 = JSON.parse(fs.readFileSync(sp, 'utf8')); s0.config.pilotMode = false; fs.writeFileSync(sp, JSON.stringify(s0, null, 2));
  return { ...repo, run, f, gate, T };
}

test('no-commit: lifecycle with repair + resubmit, ownership guard, block — zero commits', () => {
  const { dir, g, w, abs, f, gate } = bootstrap();
  assert.match(f(['mode', '--no-commit', 'on']).out, /--note/);
  assert.match(f(['mode', '--no-commit', 'on', '--note', 'owner approved']).out, /no-commit mode on/);
  assert.match(f(['mode']).out, /no-commit mode: on/);

  // Other work already uncommitted before the factory runs (must never be touched).
  w('src/shared.js', 'export const shared = 2; // owner WIP\n');
  w('notes/owner-draft.md', 'owner draft\n');
  const foreign = { 'src/shared.js': sha(fs.readFileSync(abs('src/shared.js'))), 'notes/owner-draft.md': sha(fs.readFileSync(abs('notes/owner-draft.md'))) };
  const before = gitFootprint(g);

  const pf = f(['preflight']);
  assert.equal(pf.code, 0, pf.out);
  const R = runIdOf(pf.out);
  assert.doesNotMatch(pf.out, /moved .* uncommitted/);
  assert.match(f(['next', '--run', R]).out, /NEXT DM-001/);

  // start is allowed on a dirty tree; the dirty files become the baseline
  const st = f(['start', 'DM-001', '--run', R]);
  assert.equal(st.code, 0, st.out);
  assert.deepEqual(Object.keys(state(dir).tasks['DM-001'].baseline.files).sort(), ['notes/owner-draft.md', 'src/shared.js']);
  assert.match(fs.readFileSync(abs('docs/autonomous/evidence/DM-001.md'), 'utf8'), /2 pre-existing uncommitted file\(s\) are off-limits/);

  let gr;
  // implement: new text file, a binary file, a modified tracked file and a deleted one
  w('src/a.js', 'export const a = 1;\n');
  fs.writeFileSync(abs('src/logo.bin'), Buffer.from([0, 1, 2, 255, 0, 10, 13, 0]));
  fs.rmSync(abs('src/old.js'));
  gr = gate(['--task', 'DM-001', '--run', R]);
  assert.equal(gr.code, 0, gr.out);
  assert.match(gr.out, /PASS ownership/);
  assert.match(gr.out, /no-commit checkpoint #\d+ \(3 file\(s\)/);
  const fp1 = state(dir).tasks['DM-001'].lastGate.head;
  assert.match(fp1, /^wt:[0-9a-f]{64}$/);

  // the reviewer's view of the uncommitted change
  const stat = f(['diff', 'DM-001', '--stat']).out;
  assert.match(stat, /added\s+src\/a\.js/); assert.match(stat, /added\s+src\/logo\.bin/); assert.match(stat, /deleted\s+src\/old\.js/);
  assert.doesNotMatch(stat, /shared\.js|owner-draft/);
  const patch = f(['diff', 'DM-001']).out;
  assert.match(patch, /diff --git a\/src\/a\.js b\/src\/a\.js/);
  assert.match(patch, /\+export const a = 1;/);
  assert.match(patch, /GIT binary patch|Binary files/);

  // an edit after the gate → submit refuses (gate ran on other content)
  w('src/a.js', 'export const a = 11;\n');
  assert.match(f(['submit', 'DM-001', '--run', R]).out, /gate ran on wt:/);
  w('src/a.js', 'export const a = 1;\n');
  assert.equal(f(['submit', 'DM-001', '--run', R]).code, 0);
  assert.equal(state(dir).tasks['DM-001'].commit, fp1);

  // edits after submit → review refuses to record a verdict for other content
  w('src/a.js', 'export const a = 99;\n');
  assert.match(f(['review', 'DM-001', '--run', R, '--verdict', 'PASS', '--summary', 'x']).out, /working files changed since submit/);
  w('src/a.js', 'export const a = 1;\n');

  // review FAIL → back to RUNNING, repair, gate, submit, review PASS
  let rv = f(['review', 'DM-001', '--run', R, '--verdict', 'FAIL', '--summary', 'a must be 2']);
  assert.equal(rv.code, 0, rv.out);
  assert.equal(state(dir).tasks['DM-001'].status, 'RUNNING');
  w('src/a.js', 'export const a = 2;\n');
  assert.equal(gate(['--task', 'DM-001', '--run', R]).code, 0);
  assert.equal(f(['submit', 'DM-001', '--run', R]).code, 0);
  assert.equal(f(['review', 'DM-001', '--run', R, '--verdict', 'PASS', '--summary', 'ok']).code, 0);

  // builder resubmit after PASS: the old review no longer counts → full cycle again
  assert.match(f(['resubmit', 'DM-001', '--run', R, '--reason', 'tidy comment']).out, /RESUBMIT DM-001/);
  w('src/a.js', 'export const a = 2; // tidy\n');
  markAcs(dir, 'DM-001');
  assert.match(f(['done', 'DM-001', '--run', R]).out, /must be in REVIEW/);
  assert.equal(gate(['--task', 'DM-001', '--run', R]).code, 0);
  assert.equal(f(['submit', 'DM-001', '--run', R]).code, 0);
  assert.equal(f(['review', 'DM-001', '--run', R, '--verdict', 'PASS', '--summary', 'ok again']).code, 0);
  const dn = f(['done', 'DM-001', '--run', R]);
  assert.equal(dn.code, 0, dn.out);
  assert.match(dn.out, /DONE DM-001 — checkpoint cp#\d+/);
  assert.equal(state(dir).tasks['DM-001'].status, 'DONE');
  assert.equal(state(dir).tasks['DM-001'].repairs, 2); // review FAIL + resubmit
  assert.equal(f(['validate']).code, 0);

  // DM-002: ownership — DM-001's DONE (uncommitted) files and the owner WIP are off-limits
  assert.equal(f(['start', 'DM-002', '--run', R]).code, 0);
  assert.ok('src/a.js' in state(dir).tasks['DM-002'].baseline.files);
  // no changes yet → gate fails "task has uncommitted changes"
  gr = gate(['--task', 'DM-002', '--run', R]);
  assert.equal(gr.code, 1);
  assert.match(gr.out, /FAIL task has uncommitted changes since start/);
  w('src/b-fixed.js', 'export const b = 1;\n');
  w('src/a.js', 'export const a = 3; // overwrite DM-001 work\n');
  gr = gate(['--task', 'DM-002', '--run', R]);
  assert.equal(gr.code, 1);
  assert.match(gr.out, /FAIL ownership: no edits to files that were already modified at task start/);
  assert.match(gr.out, /src\/a\.js/);
  assert.match(f(['submit', 'DM-002', '--run', R]).out, /already modified before the task started \(other work\): src\/a\.js/);
  w('src/a.js', 'export const a = 2; // tidy\n'); // undo the trespass
  assert.equal(gate(['--task', 'DM-002', '--run', R]).code, 0);
  assert.match(f(['diff', 'DM-002', '--stat']).out, /added\s+src\/b-fixed\.js/);
  assert.doesNotMatch(f(['diff', 'DM-002', '--stat']).out, /a\.js/);

  // DM-002 blocked: work stays in place, checkpointed, nothing reverted
  assert.equal(f(['submit', 'DM-002', '--run', R]).code, 0);
  const bl = f(['block', 'DM-002', '--run', R, '--reason', 'owner decision needed']);
  assert.equal(bl.code, 0, bl.out);
  assert.match(bl.out, /BLOCKED DM-002 — cp#\d+ \(work left uncommitted in place\)/);
  assert.ok(fs.existsSync(abs('src/b-fixed.js')));
  assert.match(f(['checkpoints', 'DM-002']).out, /blocked\s+OK/);

  // finish: lock released, no commit
  const fin = f(['finish', '--run', R]);
  assert.equal(fin.code, 0, fin.out);
  assert.match(f(['lock-status']).out, /free/);

  // ZERO commits, no new refs, no stash, HEAD unchanged; foreign files untouched
  assert.deepEqual(gitFootprint(g), before);
  for (const [p, h] of Object.entries(foreign)) assert.equal(sha(fs.readFileSync(abs(p))), h, `${p} untouched`);
  // every checkpoint verifies
  for (const id of ['DM-001', 'DM-002']) assert.equal(f(['verify', id]).code, 0, id);
});

test('no-commit: interrupted run is restored byte-identical from checkpoint; tampering is refused; legacy task adopted', () => {
  const { dir, g, w, abs, f, gate, T } = bootstrap();
  // a task started in commit mode, interrupted, before the owner switched modes
  g('add', '-A'); g('commit', '-q', '-m', 'factory state'); // fixture
  const pf0 = f(['preflight']);
  const R0 = runIdOf(pf0.out);
  assert.equal(f(['start', 'DM-003', '--run', R0]).code, 0);
  w('src/legacy-wip.js', 'export const wip = 1;\n');
  // run dies here (no finish). Owner switches mode once the lock is stale.
  const later = T('2026-11-22T12:00:00Z');
  assert.match(f(['mode', '--no-commit', 'on', '--note', 'owner approved'], later).out, /open task\(s\) DM-003 will be adopted/);
  const before = gitFootprint(g);

  const pf1 = f(['preflight'], later);
  assert.equal(pf1.code, 0, pf1.out);
  const R1 = runIdOf(pf1.out);
  assert.match(pf1.out, /adopted DM-003 \(started before no-commit mode\)/);
  assert.match(pf1.out, /recovered DM-003 from .* → RUNNING/);
  assert.ok(fs.existsSync(abs('src/legacy-wip.js')), 'legacy work kept in place');
  assert.match(f(['diff', 'DM-003', '--stat'], later).out, /added\s+src\/legacy-wip\.js/);
  assert.match(f(['block', 'DM-003', '--run', R1, '--reason', 'legacy task parked'], later).out, /BLOCKED DM-003/);

  // DM-004 in the new run, gated, then the run dies with files damaged
  assert.equal(f(['start', 'DM-004', '--run', R1], later).code, 0);
  w('src/d.js', 'export const d = "ș中🙂";\r\n'); // CRLF + non-ASCII preserved byte-for-byte
  const bin = Buffer.alloc(4096); for (let i = 0; i < bin.length; i++) bin[i] = (i * 37) % 256;
  fs.writeFileSync(abs('src/d.bin'), bin);
  w('src/shared.js', 'export const shared = 4;\n');
  const gr = gate(['--task', 'DM-004', '--run', R1], later);
  assert.equal(gr.code, 0, gr.out);
  const fpGate = state(dir).tasks['DM-004'].lastGate.head;
  const good = Object.fromEntries(['src/d.js', 'src/d.bin', 'src/shared.js'].map(p => [p, fs.readFileSync(abs(p))]));
  const evidenceGood = fs.readFileSync(abs('docs/autonomous/evidence/DM-004.md'));

  // crash: one file deleted, binary corrupted, text file truncated, evidence lost
  fs.rmSync(abs('src/d.js'));
  const broken = Buffer.from(bin); broken[100] ^= 0xff; fs.writeFileSync(abs('src/d.bin'), broken);
  w('src/shared.js', 'export const sha');
  fs.rmSync(abs('docs/autonomous/evidence/DM-004.md'));

  // next session: stale lock taken over, snapshot + divergence report, nothing overwritten automatically
  const later2 = T('2026-11-22T14:00:00Z');
  const pf2 = f(['preflight'], later2);
  assert.equal(pf2.code, 0, pf2.out);
  const R2 = runIdOf(pf2.out);
  assert.match(pf2.out, /took over stale lock/);
  assert.match(pf2.out, /DM-004: working files differ from checkpoint #\d+-gate-pass \(missing: src\/d\.js, docs\/autonomous\/evidence\/DM-004\.md; modified: src\/d\.bin, src\/shared\.js/);
  assert.match(pf2.out, /DM-004: recovery snapshot #\d+/);
  assert.match(pf2.out, /recovered DM-004 from .* → RUNNING/);
  assert.ok(!fs.existsSync(abs('src/d.js')), 'preflight does not overwrite on its own');

  // restore from the gate-pass checkpoint (default = latest restorable)
  const rs = f(['restore', 'DM-004', '--run', R2], later2);
  assert.equal(rs.code, 0, rs.out);
  assert.match(rs.out, /restored checkpoint #\d+-gate-pass: 4 file\(s\) written \(previous content saved as #\d+-pre-restore\)/);
  assert.match(rs.out, /= last gate \(PASS\)/);
  for (const [p, buf] of Object.entries(good)) assert.ok(fs.readFileSync(abs(p)).equals(buf), `${p} byte-identical`);
  // evidence: restored content, then the restore note appended
  assert.ok(fs.readFileSync(abs('docs/autonomous/evidence/DM-004.md')).subarray(0, evidenceGood.length).equals(evidenceGood));
  assert.match(f(['verify', 'DM-004'], later2).out, /working tree matches #\d+-gate-pass/);

  // the damaged content is not lost either: it is in the pre-restore snapshot
  const cps = f(['checkpoints', 'DM-004'], later2).out;
  assert.match(cps, /pre-restore\s+OK/);
  const cpDir = (/dir: (.+)/.exec(cps) || [])[1].trim();
  const pre = fs.readdirSync(cpDir).find(d => /-pre-restore$/.test(d));
  assert.ok(fs.readFileSync(path.join(cpDir, pre, 'files/src/d.bin')).equals(broken));

  // the same content → the same fingerprint as the pre-crash gate; continue to DONE
  assert.equal(gate(['--task', 'DM-004', '--run', R2], later2).code, 0);
  assert.equal(state(dir).tasks['DM-004'].lastGate.head, fpGate);
  assert.equal(f(['submit', 'DM-004', '--run', R2], later2).code, 0);

  // REVIEW-state interruption: files edited after submit; restore the submit checkpoint
  w('src/d.js', 'tampered after submit\n');
  const later3 = T('2026-11-22T16:00:00Z');
  const pf3 = f(['preflight'], later3);
  const R3 = runIdOf(pf3.out);
  assert.match(pf3.out, /DM-004: working files differ from checkpoint #\d+-submit/);
  assert.equal(state(dir).tasks['DM-004'].status, 'REVIEW');
  assert.match(f(['review', 'DM-004', '--run', R3, '--verdict', 'PASS', '--summary', 'x'], later3).out, /working files changed since submit/);
  assert.equal(f(['restore', 'DM-004', '--run', R3], later3).code, 0);
  assert.equal(f(['review', 'DM-004', '--run', R3, '--verdict', 'PASS', '--summary', 'ok'], later3).code, 0);
  markAcs(dir, 'DM-004');
  assert.equal(f(['done', 'DM-004', '--run', R3], later3).code, 0);

  // tampering with a stored checkpoint copy is detected; restore refuses
  const list = f(['checkpoints', 'DM-004'], later3).out;
  const gatePass = (/#(\d+) gate-pass/.exec(list) || [])[1];
  const gpDir = fs.readdirSync(cpDir).find(d => d.startsWith(String(gatePass).padStart(3, '0')));
  fs.writeFileSync(path.join(cpDir, gpDir, 'files/src/d.bin'), Buffer.from('evil'));
  const vf = f(['verify', 'DM-004'], later3);
  assert.equal(vf.code, 1);
  assert.match(vf.out, /CORRUPT — src\/d\.bin: stored copy corrupted/);
  const unblockable = f(['restore', 'DM-004', '--run', R3, '--checkpoint', gatePass], later3);
  assert.equal(unblockable.code, 1);
  assert.match(unblockable.out, /DM-004 is DONE — restoring would rewrite accepted work; refused/); // integrity refusal: see the review-fixes test
  // manifest edits are detected too
  const mf = path.join(cpDir, gpDir, 'manifest.json');
  fs.writeFileSync(mf, fs.readFileSync(mf, 'utf8').replace('"gate-pass"', '"gate-pasz"'));
  assert.match(f(['verify', 'DM-004', '--checkpoint', gatePass], later3).out, /manifest self-hash mismatch/);

  assert.equal(f(['finish', '--run', R3], later3).code, 0);
  assert.deepEqual(gitFootprint(g), before, 'zero commits / refs / stash changes in no-commit mode');
});

// Regression tests for the defects found by the independent review (round 1).
test('no-commit review fixes: restore ownership, DONE refused, unblock carry-forward, legacy commits, path traversal, CRLF', () => {
  const { dir, g, w, abs, f, gate, T } = bootstrap();
  g('config', 'core.autocrlf', 'true'); // like the real Windows checkout
  g('add', '-A'); g('commit', '-q', '-m', 'factory state'); // fixture

  // (legacy) a commit-mode task with an UNREVIEWED commit, interrupted
  const R0 = runIdOf(f(['preflight']).out);
  assert.equal(f(['start', 'DM-001', '--run', R0]).code, 0);
  w('src/unreviewed.js', 'export const u = 1;\n');
  g('add', 'src/unreviewed.js'); g('commit', '-q', '-m', 'impl (never gated)'); // the legacy worker's commit (fixture)
  w('src/legacy-wip.js', 'wip\n');
  const t1 = T('2026-11-22T12:00:00Z');
  assert.equal(f(['mode', '--no-commit', 'on', '--note', 'owner approved'], t1).code, 0);
  const before = gitFootprint(g);
  const pf = f(['preflight'], t1);
  const R = runIdOf(pf.out);
  assert.match(pf.out, /DM-001: BLOCKED — commits since task start were never reviewed/);
  assert.equal(state(dir).tasks['DM-001'].status, 'BLOCKED');
  assert.match(state(dir).tasks['DM-001'].blockedReason, /never reviewed \(src\/unreviewed\.js\)/);
  assert.ok(fs.existsSync(abs('src/legacy-wip.js')), 'its uncommitted work stays in place');

  // (restore ownership) DM-002 gates x.js, removes it again, gets blocked
  assert.equal(f(['start', 'DM-002', '--run', R], t1).code, 0);
  w('src/x.js', 'DM-002 version\n');
  w('src/b-fixed.js', 'b\n');
  assert.equal(gate(['--task', 'DM-002', '--run', R], t1).code, 0);
  const cpX = (/no-commit checkpoint #(\d+)/.exec(gate(['--task', 'DM-002', '--run', R], t1).out) || [])[1];
  fs.rmSync(abs('src/x.js'));
  assert.match(f(['block', 'DM-002', '--run', R, '--reason', 'parked'], t1).out, /BLOCKED DM-002/);
  // DM-003 now creates its own src/x.js
  assert.equal(f(['start', 'DM-003', '--run', R], t1).code, 0);
  w('src/x.js', 'DM-003 WORK\n');
  const rs = f(['restore', 'DM-002', '--run', R, '--checkpoint', cpX], t1);
  assert.equal(rs.code, 0, rs.out);
  assert.match(rs.out, /skipped \(not this task's\): src\/x\.js \(owned by DM-003\)/);
  assert.equal(fs.readFileSync(abs('src/x.js'), 'utf8'), 'DM-003 WORK\n', 'another task\'s file is never overwritten');
  assert.doesNotMatch(rs.out, /docs\/autonomous\/evidence\/DM-002\.md/); // grew append-only → matches, untouched
  assert.match(fs.readFileSync(abs('docs/autonomous/evidence/DM-002.md'), 'utf8'), /## BLOCKED/, 'evidence not rolled back');

  // (CRLF) DM-003: an LF→CRLF rewrite after submit is detected under autocrlf=true
  assert.equal(gate(['--task', 'DM-003', '--run', R], t1).code, 0);
  assert.equal(f(['submit', 'DM-003', '--run', R], t1).code, 0);
  fs.writeFileSync(abs('src/x.js'), 'DM-003 WORK\r\n');
  assert.match(f(['review', 'DM-003', '--run', R, '--verdict', 'PASS', '--summary', 'x'], t1).out, /working files changed since submit/);
  fs.writeFileSync(abs('src/x.js'), 'DM-003 WORK\n');
  assert.equal(f(['review', 'DM-003', '--run', R, '--verdict', 'PASS', '--summary', 'ok'], t1).code, 0);
  markAcs(dir, 'DM-003');
  assert.equal(f(['done', 'DM-003', '--run', R], t1).code, 0);
  // (DONE) restoring a DONE task is refused outright
  const rd = f(['restore', 'DM-003', '--run', R], t1);
  assert.equal(rd.code, 1);
  assert.match(rd.out, /DM-003 is DONE — restoring would rewrite accepted work; refused/);

  // (path traversal) a tampered manifest with a recomputed self-hash cannot escape the repo
  const cps = f(['checkpoints', 'DM-002'], t1).out;
  const cpDir = (/dir: (.+)/.exec(cps) || [])[1].trim();
  const gd = fs.readdirSync(cpDir).find(d => d.startsWith(String(cpX).padStart(3, '0')));
  const mf = path.join(cpDir, gd, 'manifest.json');
  const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
  const evil = Buffer.from('escaped\n');
  m.files.push({ path: '../escaped-by-restore.txt', kind: 'task', deleted: false, base: null, blob: null, sha256: sha(evil), size: evil.length, binary: false });
  fs.mkdirSync(path.join(cpDir, gd, 'files'), { recursive: true });
  fs.writeFileSync(path.join(cpDir, gd, 'escaped-by-restore.txt'), evil);
  delete m.manifestHash;
  m.manifestHash = sha(JSON.stringify(m));
  fs.writeFileSync(mf, JSON.stringify(m, null, 2));
  const vf = f(['verify', 'DM-002', '--checkpoint', cpX], t1);
  assert.equal(vf.code, 1);
  assert.match(vf.out, /path escapes the repository/);
  const rt = f(['restore', 'DM-002', '--run', R, '--checkpoint', cpX], t1);
  assert.equal(rt.code, 1);
  assert.match(rt.out, /failed integrity check — not restoring/);
  // (evidence edited in place, e.g. ✅ lines) is kept, never rolled back
  const ev = abs('docs/autonomous/evidence/DM-002.md');
  fs.writeFileSync(ev, fs.readFileSync(ev, 'utf8').replace('AC1 ⏳', 'AC1 ✅ edited in place'));
  const cpList = f(['checkpoints', 'DM-002'], t1).out;
  const blockedCp = (/#(\d+) blocked/.exec(cpList) || [])[1];
  const rk = f(['restore', 'DM-002', '--run', R, '--checkpoint', blockedCp], t1);
  assert.equal(rk.code, 0, rk.out);
  assert.match(rk.out, /kept current evidence \(edited after the checkpoint\): docs\/autonomous\/evidence\/DM-002\.md/);
  assert.match(fs.readFileSync(ev, 'utf8'), /AC1 ✅ edited in place/);
  assert.ok(!fs.existsSync(path.join(dir, '..', 'escaped-by-restore.txt')));

  // (unblock carry-forward) DM-002 restarted after unblock can repair its own work
  assert.equal(f(['finish', '--run', R], t1).code, 0);
  assert.equal(f(['unblock', 'DM-002', '--note', 'owner decided'], t1).code, 0);
  const R2 = runIdOf(f(['preflight'], t1).out);
  const st = f(['start', 'DM-002', '--run', R2], t1);
  assert.equal(st.code, 0, st.out);
  assert.match(st.out, /file\(s\) from the previous attempt stay this task's work: src\/b-fixed\.js/);
  assert.ok(!('src/b-fixed.js' in state(dir).tasks['DM-002'].baseline.files));
  assert.ok('src/x.js' in state(dir).tasks['DM-002'].baseline.files, "DM-003's DONE file stays off-limits");
  w('src/b-fixed.js', 'b repaired\n');
  const gr = gate(['--task', 'DM-002', '--run', R2], t1);
  assert.equal(gr.code, 0, gr.out);
  assert.match(gr.out, /PASS ownership/);

  // (round 2) restore never touches a file in a RUNNING task's baseline:
  // DM-002 blocked again, the owner edits its file, DM-004 starts (the owner's
  // version is in DM-004's baseline), then DM-002 is restored.
  assert.match(f(['block', 'DM-002', '--run', R2, '--reason', 'parked again'], t1).out, /BLOCKED DM-002/);
  w('src/b-fixed.js', 'OWNER edit\n');
  assert.equal(f(['start', 'DM-004', '--run', R2], t1).code, 0);
  w('src/d4.js', 'd4\n');
  const r4 = f(['restore', 'DM-002', '--run', R2], t1);
  assert.equal(r4.code, 0, r4.out);
  assert.match(r4.out, /skipped \(not this task's\): src\/b-fixed\.js \(owned by DM-004\)/);
  assert.equal(fs.readFileSync(abs('src/b-fixed.js'), 'utf8'), 'OWNER edit\n');
  assert.equal(gate(['--task', 'DM-004', '--run', R2], t1).code, 0, 'DM-004 unaffected');
  assert.equal(f(['finish', '--run', R2, '--force'], t1).code, 0);

  assert.deepEqual(gitFootprint(g), before, 'zero commits in no-commit mode');
});

// Owner ownership grant: one task may change another task's DONE-but-uncommitted
// files, explicitly, inside its own Scope; nothing else changes.
test('no-commit ownership grant: granted edits pass, grants are scoped, restore honours them, zero commits', () => {
  const { dir, g, w, abs, f, gate } = bootstrap();
  assert.equal(f(['mode', '--no-commit', 'on', '--note', 'owner approved']).code, 0);
  const before = gitFootprint(g);
  // DM-001 creates src/x.js and is DONE (uncommitted)
  const R1 = runIdOf(f(['preflight']).out);
  assert.equal(f(['start', 'DM-001', '--run', R1]).code, 0);
  w('src/x.js', 'export const x = 1;\n');
  assert.equal(gate(['--task', 'DM-001', '--run', R1]).code, 0);
  assert.equal(f(['submit', 'DM-001', '--run', R1]).code, 0);
  assert.equal(f(['review', 'DM-001', '--run', R1, '--verdict', 'PASS', '--summary', 'ok']).code, 0);
  markAcs(dir, 'DM-001');
  assert.equal(f(['done', 'DM-001', '--run', R1]).code, 0);
  // a grant needs the lock to be free, a note, and paths inside the task's Scope
  assert.match(f(['grant', 'DM-002', '--paths', 'src/x.js', '--note', 'x']).out, /holds the lock/);
  assert.equal(f(['finish', '--run', R1]).code, 0);
  assert.match(f(['grant', 'DM-002', '--paths', 'src/x.js']).out, /--note/);
  assert.match(f(['grant', 'DM-002', '--paths', 'docs/**', '--note', 'x']).out, /must lie inside DM-002's Scope/);
  assert.match(f(['grant', 'DM-002', '--paths', 'src/../api/**', '--note', 'x']).out, /no "\.\.", "\.", empty segments/);
  assert.match(f(['grant', 'DM-002', '--paths', 'src/x.js', '--note', 'owner: DM-002 may edit DM-001 output']).out, /DM-002 may change pre-existing files matching src\/x\.js/);
  // DM-002 edits DM-001's file under the grant
  const R2 = runIdOf(f(['preflight']).out);
  const st = f(['start', 'DM-002', '--run', R2]);
  assert.match(st.out, /owner grant — may change pre-existing files matching: src\/x\.js/);
  assert.equal(f(['grant', 'DM-002', '--revoke', '--note', 'x']).code, 3, 'no grant changes while a run holds the lock');
  w('src/x.js', 'export const x = 2; // extended by DM-002\n');
  w('src/b-fixed.js', 'b\n');
  const gr = gate(['--task', 'DM-002', '--run', R2]);
  assert.equal(gr.code, 0, gr.out);
  assert.match(gr.out, /PASS ownership/);
  assert.match(f(['diff', 'DM-002', '--stat']).out, /modified src\/x\.js {3}← pre-existing, owner GRANT/);
  // restore may write the granted file (it is DM-001's frozen output, but granted to DM-002)
  const good = fs.readFileSync(abs('src/x.js'));
  w('src/x.js', 'broken');
  const rs = f(['restore', 'DM-002', '--run', R2]);
  assert.equal(rs.code, 0, rs.out);
  assert.match(rs.out, /src\/x\.js/);
  assert.doesNotMatch(rs.out, /skipped/);
  assert.ok(fs.readFileSync(abs('src/x.js')).equals(good));
  // an ungranted task still cannot touch it: DM-003 has no grant
  assert.equal(f(['submit', 'DM-002', '--run', R2]).code, 0);
  assert.equal(f(['review', 'DM-002', '--run', R2, '--verdict', 'PASS', '--summary', 'ok']).code, 0);
  markAcs(dir, 'DM-002');
  assert.equal(f(['done', 'DM-002', '--run', R2]).code, 0);
  assert.equal(f(['finish', '--run', R2]).code, 0);
  const R3 = runIdOf(f(['preflight']).out);
  assert.equal(f(['start', 'DM-003', '--run', R3]).code, 0);
  w('src/x.js', 'export const x = 3; // DM-003 trespass\n');
  assert.match(gate(['--task', 'DM-003', '--run', R3]).out, /FAIL ownership/);
  w('src/x.js', 'export const x = 2; // extended by DM-002\n');
  assert.equal(f(['finish', '--run', R3, '--force']).code, 0);
  assert.deepEqual(gitFootprint(g), before, 'zero commits');
});

// Review round 4: a grant must never let restore override a RUNNING task's
// baseline (only the frozen ownership of stopped tasks).
test('no-commit grant + restore: a running task\'s baseline stays protected', () => {
  const { dir, w, abs, f, gate, g } = bootstrap();
  assert.equal(f(['mode', '--no-commit', 'on', '--note', 'owner approved']).code, 0);
  const before = gitFootprint(g);
  const R1 = runIdOf(f(['preflight']).out);
  assert.equal(f(['start', 'DM-001', '--run', R1]).code, 0);
  w('src/fd3.js', 'DM-001 v1\n');
  assert.equal(gate(['--task', 'DM-001', '--run', R1]).code, 0);
  assert.equal(f(['submit', 'DM-001', '--run', R1]).code, 0);
  assert.equal(f(['review', 'DM-001', '--run', R1, '--verdict', 'PASS', '--summary', 'ok']).code, 0);
  markAcs(dir, 'DM-001');
  assert.equal(f(['done', 'DM-001', '--run', R1]).code, 0);
  assert.equal(f(['finish', '--run', R1]).code, 0);
  assert.equal(f(['grant', 'DM-002', '--paths', 'src/fd3.js', '--note', 'owner']).code, 0);
  const R2 = runIdOf(f(['preflight']).out);
  assert.equal(f(['start', 'DM-002', '--run', R2]).code, 0);
  w('src/fd3.js', 'DM-002 v2\n');
  w('src/b-fixed.js', 'b\n');
  assert.equal(gate(['--task', 'DM-002', '--run', R2]).code, 0);
  assert.equal(f(['block', 'DM-002', '--run', R2, '--reason', 'parked']).code, 0);
  assert.equal(f(['finish', '--run', R2]).code, 0);
  w('src/fd3.js', 'OWNER v3\n'); // owner edit after DM-002's checkpoint
  const R3 = runIdOf(f(['preflight']).out);
  assert.equal(f(['start', 'DM-003', '--run', R3]).code, 0); // fd3.js (owner v3) in DM-003's baseline
  w('src/c.js', 'c\n');
  assert.equal(gate(['--task', 'DM-003', '--run', R3]).code, 0);
  const rs = f(['restore', 'DM-002', '--run', R3, '--checkpoint', String((/#(\d+) gate-pass/.exec(f(['checkpoints', 'DM-002']).out) || [])[1])]);
  assert.equal(rs.code, 0, rs.out);
  assert.match(rs.out, /skipped \(not this task's\): src\/fd3\.js \(owned by DM-003\)/);
  assert.equal(fs.readFileSync(abs('src/fd3.js'), 'utf8'), 'OWNER v3\n', 'owner edit kept');
  assert.equal(gate(['--task', 'DM-003', '--run', R3]).code, 0, 'running task unaffected');
  assert.equal(f(['finish', '--run', R3, '--force']).code, 0);
  assert.deepEqual(gitFootprint(g), before, 'zero commits');
});
