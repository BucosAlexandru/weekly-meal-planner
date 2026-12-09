// QA-008: the full gate runs Cypress and FAILS on any failed/skipped/pending
// test or when the runner cannot start; the quick gate does not run it and says so.
// Unit tests on judgeCypress + end-to-end gate runs in a throwaway git repo with a
// stubbed Cypress runner (FACTORY_CYPRESS_CMD), so no browser is needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { judgeCypress, cypressCommand, CYPRESS_CMD_DEFAULT } from '../../scripts/factory/lib/cypress.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FACTORY = path.resolve(HERE, '../../scripts/factory/factory.mjs');
const GATE = path.resolve(HERE, '../../scripts/factory/gate.mjs');

const t = (spec, title, state, extra = {}) => ({ spec, title, state, error: state === 'failed' ? 'AssertionError: boom' : null, ...extra });
const summary = (tests) => ({
  target: 'local', totals: {
    tests: tests.length, passed: tests.filter(x => x.state === 'passed').length, failed: tests.filter(x => x.state === 'failed').length,
    pending: tests.filter(x => x.state === 'pending').length, skipped: tests.filter(x => x.state === 'skipped').length,
  }, tests,
});

// ── unit: judgeCypress ───────────────────────────────────────────────────────
test('all passed → ok', () => {
  const v = judgeCypress({ exitCode: 0, summary: summary([t('01.cy.js', 'a', 'passed'), t('02.cy.js', 'b', 'passed')]) });
  assert.equal(v.ok, true);
  assert.match(v.detail, /2\/2 passed/);
});
test('a failed test → FAIL naming the spec', () => {
  const v = judgeCypress({ exitCode: 1, summary: summary([t('01.cy.js', 'a', 'passed'), t('08-user-flows.cy.js', 'checkout', 'failed')]) });
  assert.equal(v.ok, false);
  assert.deepEqual(v.specs, ['08-user-flows.cy.js']);
  assert.match(v.detail, /1 failed/);
  assert.match(v.detail, /08-user-flows\.cy\.js \| failed \| checkout/);
});
test('a skipped test → FAIL even with exit 0', () => {
  const v = judgeCypress({ exitCode: 0, summary: summary([t('02.cy.js', 'a', 'passed'), t('02.cy.js', 'b', 'skipped')]) });
  assert.equal(v.ok, false);
  assert.match(v.detail, /1 skipped/);
});
test('a pending test → FAIL', () => {
  assert.equal(judgeCypress({ exitCode: 0, summary: summary([t('02.cy.js', 'a', 'passed'), t('02.cy.js', 'b', 'pending')]) }).ok, false);
});
test('no summary (runner could not start) → FAIL with a clear reason', () => {
  const v = judgeCypress({ exitCode: 1, summary: null, out: 'Error: Cypress binary is missing' });
  assert.equal(v.ok, false);
  assert.equal(v.started, false);
  assert.match(v.detail, /did not start/);
  assert.match(v.detail, /binary is missing/);
});
test('zero tests → FAIL', () => {
  assert.equal(judgeCypress({ exitCode: 0, summary: { totals: { tests: 0, passed: 0, failed: 0, pending: 0, skipped: 0 }, tests: [], message: 'no display' } }).ok, false);
});
test('all passed but non-zero exit → FAIL', () => {
  assert.equal(judgeCypress({ exitCode: 3, summary: summary([t('01.cy.js', 'a', 'passed')]) }).ok, false);
});
test('a pass that needed a retry is reported', () => {
  const v = judgeCypress({ exitCode: 0, summary: summary([t('01.cy.js', 'a', 'passed', { attempts: 2 })]) });
  assert.equal(v.ok, true);
  assert.deepEqual(v.retried, ['01.cy.js › a (2 attempts)']);
});
test('default runner is npm run cy:local; FACTORY_CYPRESS_CMD overrides it', () => {
  assert.equal(CYPRESS_CMD_DEFAULT, 'npm run cy:local');
  assert.equal(cypressCommand({}), 'npm run cy:local');
  assert.equal(cypressCommand({ FACTORY_CYPRESS_CMD: 'node stub.mjs' }), 'node stub.mjs');
});

// ── end-to-end: gate.mjs in a throwaway repo ────────────────────────────────
function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-cypress-'));
  const g = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim();
  const w = (rel, s) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), s); };
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 'factory@test.local'); g('config', 'user.name', 'Factory Test'); g('config', 'commit.gpgsign', 'false');
  const ok = 'node -e ""';
  w('package.json', JSON.stringify({ name: 'e2e', private: true, scripts: { test: ok, build: ok, 'validate:plans': ok, 'validate:budget': ok } }));
  w('scripts/verify-corpus-counts.mjs', '');
  w('scripts/smoke-analytics.mjs', '');
  w('.gitignore', 'cypress/results/\nstub-ran.txt\n'); // the marker must survive the gate's restore of build-touched files
  w('public/js/recipes.js', 'export const recipes = [];\n');
  w('.github/workflows/build-check.yml', 'name: ci\n');
  w('docs/autonomous/AUTONOMOUS_PROGRESS.md', '# Progress\n\n');
  w('docs/autonomous/OWNER_DECISIONS.md', '# Owner decisions\n');
  w('docs/autonomous/IMPLEMENTATION_BACKLOG.md', `# Backlog

## Demo

### DM-001 — Demo task

**Meta:** area=1 · priority=P1 · risk=low · deps=none · gate=full · autonomy=auto
**Scope:** \`src/**\`

**Acceptance criteria:**
1. The file exists.

**Test commands:**
- \`node -e "process.exit(0)"\`
`);
  // Stub runner: writes the summary named by STUB_MODE, or nothing (cannot start).
  w('stub-cypress.mjs', `import fs from 'node:fs';
const mode = process.env.STUB_MODE;
fs.writeFileSync('stub-ran.txt', mode || '');
if (mode === 'nostart') { console.error('Error: Cypress binary is missing'); process.exit(1); }
const tests = [{ spec: '01-homepages.cy.js', title: 'loads', state: 'passed' },
  { spec: '08-user-flows.cy.js', title: 'checkout', state: mode === 'fail' ? 'failed' : mode === 'skip' ? 'skipped' : 'passed', error: mode === 'fail' ? 'AssertionError: boom' : null }];
const totals = { tests: 2, passed: tests.filter(x => x.state === 'passed').length, failed: mode === 'fail' ? 1 : 0, pending: 0, skipped: mode === 'skip' ? 1 : 0 };
fs.mkdirSync('cypress/results/local', { recursive: true });
fs.writeFileSync('cypress/results/local/summary.json', JSON.stringify({ target: 'local', totals, tests }));
process.exit(mode === 'fail' ? 1 : 0);
`);
  g('add', '-A'); g('commit', '-q', '-m', 'init');
  g('checkout', '-q', '-b', 'factory/test');
  const env = { FACTORY_NOW: '2026-11-21T10:00:00Z', FACTORY_CYPRESS_CMD: 'node stub-cypress.mjs' };
  const run = (script, args, extra = {}) => { const r = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env, ...extra } }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
  assert.equal(run(FACTORY, ['init']).code, 0);
  assert.equal(run(FACTORY, ['bind', '--branch', 'factory/test']).code, 0);
  g('add', '-A'); g('commit', '-q', '-m', 'factory state');
  const gate = (level, mode) => {
    fs.writeFileSync(path.join(dir, 'stub-ran.txt'), '');
    const r = run(GATE, ['--level', level], { STUB_MODE: mode });
    const logs = path.join(execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: dir, encoding: 'utf8' }).trim(), 'factory', 'logs', 'manual');
    const abs = path.isAbsolute(logs) ? logs : path.join(dir, logs);
    const last = fs.readdirSync(abs).sort().pop();
    return { ...r, log: fs.readFileSync(path.join(abs, last), 'utf8'), ran: fs.readFileSync(path.join(dir, 'stub-ran.txt'), 'utf8') };
  };
  return { dir, gate };
}

test('full gate: Cypress all green → gate PASS', () => {
  const { gate } = setup();
  const r = gate('full', 'pass');
  assert.equal(r.ran, 'pass', 'the stub runner was invoked');
  assert.match(r.out, /PASS Cypress E2E \(node stub-cypress\.mjs\)/);
  assert.match(r.out, /GATE PASS \(full/);
});

test('full gate: a failing Cypress test → gate FAIL (not WARN) with the spec name in the log', () => {
  const { gate } = setup();
  const r = gate('full', 'fail');
  assert.equal(r.code, 1);
  assert.match(r.out, /FAIL Cypress E2E/);
  assert.match(r.out, /GATE FAIL \(full/);
  assert.doesNotMatch(r.out, /WARN Cypress E2E/);
  assert.match(r.log, /\[cypress\] FAIL: .*failing specs: 08-user-flows\.cy\.js/);
});

test('full gate: a skipped Cypress test → gate FAIL', () => {
  const { gate } = setup();
  const r = gate('full', 'skip');
  assert.equal(r.code, 1);
  assert.match(r.out, /FAIL Cypress E2E/);
  assert.match(r.out, /1 skipped/);
});

test('full gate: Cypress cannot start → gate FAIL with a clear reason', () => {
  const { gate } = setup();
  const r = gate('full', 'nostart');
  assert.equal(r.code, 1);
  assert.match(r.out, /FAIL Cypress E2E/);
  assert.match(r.out, /did not start or wrote no summary/);
  assert.match(r.log, /binary is missing/);
});

test('quick gate: Cypress is not run, and the log says so', () => {
  const { gate } = setup();
  const r = gate('quick', 'fail');
  assert.equal(r.ran, '', 'the stub runner was not invoked');
  assert.doesNotMatch(r.out, /Cypress E2E \(/);
  assert.match(r.out, /NOTE Cypress E2E not run: quick gate/);
  assert.match(r.log, /\[cypress\] Cypress E2E not run: quick gate/);
});
