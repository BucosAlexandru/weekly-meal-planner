// QA-006 — the security regression suite (tests/security/) is part of the
// mandatory automated check and cannot silently drop out of it.
//   * npm test (scripts/run-tests.mjs) discovers every tests/**/*.test.mjs, so
//     tests/security/* run in CI (build-check.yml "npm test") and in the
//     factory gate; a failing security test fails both.
//   * This guard checks the REAL behaviour, not just source text: the runner's
//     discovery (`run-tests.mjs --list`), its exit code on a failing suite (a
//     copy run in a temp dir), the CI step and the gate check. It fails if the
//     suite disappears, shrinks below its floor, or is disabled.
// It does not run the security suite a second time (QA-003: no duplicate runs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SEC = path.join(ROOT, 'tests/security');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

// Floors only grow. Raise them when security tests are added; lowering them
// needs an owner decision (it weakens the mandatory check).
const REQUIRED_FILES = [
  'checkout-session.test.mjs',           // SEC-001: priceId allowlist, open redirect, customer binding
  'rate-limiter.test.mjs',               // SEC-001: limiter contract
  'stripe-webhook.test.mjs',             // SEC-001: signature verification, routed events
  'stripe-webhook-basil.test.mjs',       // SEC-001: Stripe API basil shapes, never a null expiry
  'stripe-webhook-insert-path.test.mjs', // SEC-001: insert path never lifetime
];
const MIN_TEST_CASES = 30;

const secFiles = () => fs.readdirSync(SEC).filter(f => f.endsWith('.test.mjs')).sort();
const cases = src => (src.match(/^\s*test\(\s*['"`]/gm) || []).length;
const runnerList = () => {
  const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, ['scripts/run-tests.mjs', '--list'], { cwd: ROOT, encoding: 'utf8', env });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};

test('tests/security contains every required security test file', () => {
  const have = new Set(secFiles());
  const missing = REQUIRED_FILES.filter(f => !have.has(f));
  assert.deepEqual(missing, [], `security test files missing: ${missing.join(', ')}`);
});

test(`the security suite keeps at least ${MIN_TEST_CASES} test cases`, () => {
  const total = secFiles().reduce((n, f) => n + cases(fs.readFileSync(path.join(SEC, f), 'utf8')), 0);
  assert.ok(total >= MIN_TEST_CASES, `only ${total} security test cases (floor ${MIN_TEST_CASES})`);
});

test('no security test is disabled or focused (skip / todo / only, in any form)', () => {
  const bad = [];
  const rules = [
    /\b(test|it|describe)\.(skip|todo|only)\s*\(/, // test.skip(…)
    /\bt\.(skip|todo)\s*\(/,                      // t.skip() inside a test body
    /\b(skip|todo|only)\s*:\s*(?!false\b)/,        // { skip: <anything but false> }
    /--test-(only|skip-pattern|name-pattern)/,
  ];
  for (const f of secFiles()) {
    fs.readFileSync(path.join(SEC, f), 'utf8').split('\n').forEach((line, i) => {
      if (rules.some(r => r.test(line))) bad.push(`${f}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(bad, []);
});

test('npm test really discovers every tests/security file, with no filtering arguments', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.scripts.test, 'node scripts/run-tests.mjs');
  const { unit, unitArgs, runArgs } = runnerList();
  const missing = secFiles().map(f => `tests/security/${f}`).filter(f => !unit.includes(f) || !runArgs.includes(f));
  assert.deepEqual(missing, [], 'security files npm test would not run');
  const filtering = unitArgs.filter(a => /^--test-(only|skip-pattern|name-pattern)|^--test-concurrency=0$/.test(a));
  assert.deepEqual(filtering, []);
  assert.ok(unitArgs.includes('--test'));
  // the executed argument list is the one --list reports
  assert.ok(read('scripts/run-tests.mjs').includes('run(`node --test (${unit.length} files)`, RUN_ARGS);'), 'npm test must execute exactly RUN_ARGS');
});

test('npm test fails when a test fails (runner exit code, checked on a copy in a temp dir)', () => {
  const { legacy } = runnerList();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qa006-'));
  try {
    fs.mkdirSync(path.join(tmp, 'scripts'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'scripts/run-tests.mjs'), path.join(tmp, 'scripts/run-tests.mjs'));
    for (const f of legacy) { fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true }); fs.writeFileSync(path.join(tmp, f), ''); }
    fs.mkdirSync(path.join(tmp, 'tests/security'), { recursive: true });
    const t = path.join(tmp, 'tests/security/probe.test.mjs');
    // a clean env: inside node --test, NODE_TEST_CONTEXT would make the nested
    // runner report to this process instead of setting its own exit code
    const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
    // A passing non-security file too: a runner that drops tests/security then
    // still has files to run (node --test with NO file arguments would fall
    // back to its own discovery and hide the drop).
    fs.writeFileSync(path.join(tmp, 'tests/other.test.mjs'), "import test from 'node:test';\ntest('other passes', () => {});\n");
    const run = () => spawnSync(process.execPath, ['scripts/run-tests.mjs'], { cwd: tmp, encoding: 'utf8', env });
    fs.writeFileSync(t, "import test from 'node:test';\ntest('passes', () => {});\n");
    let r = run();
    assert.equal(r.status, 0, 'a green suite must exit 0');
    assert.match(r.stdout, /node --test \(2 files\)/, 'both probe files must be handed to node --test');
    fs.writeFileSync(t, "import test from 'node:test';\nimport assert from 'node:assert';\ntest('fails', () => { assert.fail('SECURITY_PROBE_RAN'); });\n");
    r = run();
    assert.equal(r.status, 1, 'a failing security test must make npm test exit 1');
    assert.match(r.stdout + r.stderr, /SECURITY_PROBE_RAN/, 'the failure must come from the security probe itself');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('CI runs npm test, unconditionally and not allowed to fail, on push and pull_request to main', () => {
  const yml = read('.github/workflows/build-check.yml');
  const on = yml.split(/\njobs:/)[0];
  assert.match(on, /\n\s*push:[\s\S]*?branches:\s*\[[^\]]*\bmain\b/);
  assert.match(on, /\n\s*pull_request:[\s\S]*?branches:\s*\[[^\]]*\bmain\b/);
  const steps = yml.split(/\n\s*- (?=name:|uses:|run:)/);
  const npmStep = steps.filter(s => /\brun:\s*npm test\s*(\n|$)/.test(s));
  assert.equal(npmStep.length, 1, 'exactly one CI step runs `npm test`');
  assert.doesNotMatch(npmStep[0], /\n\s*if:/, 'the npm test step must not be conditional');
  assert.doesNotMatch(npmStep[0], /continue-on-error:\s*true/, 'the npm test step must not be allowed to fail');
  assert.doesNotMatch(npmStep[0], /run:\s*npm test[^\n]*(\|\||;\s*true|\|\s*true)/, 'npm test must not be masked');
  const job = yml.split(/\n\s*steps:/)[0];
  assert.doesNotMatch(job, /continue-on-error:\s*true/, 'the job must not be allowed to fail');
  assert.doesNotMatch(job.split(/\njobs:/)[1] || '', /\n\s*if:/, 'the job must not be conditional');
  assert.doesNotMatch(on, /\n\s*(paths|paths-ignore|branches-ignore|tags-ignore):/, 'no path / branch filter may skip CI on main');
});

test('the factory gate runs npm test as a check', () => {
  const gate = read('scripts/factory/gate.mjs');
  assert.match(gate, /^\s*check\('npm test',\s*\(\)\s*=>\s*\{[^\n]*sh\('npm test\b/m);
});
