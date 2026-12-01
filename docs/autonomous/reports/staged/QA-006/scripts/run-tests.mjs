#!/usr/bin/env node
// `npm test` — every headless suite that runs without a build or network.
//   1. node:test files: tests/**/*.test.mjs
//   2. legacy standalone suites (exit code 0 = green)
// Suites that need a fresh build (verify-corpus-counts, smoke-analytics) run in
// the full factory gate instead: node scripts/factory/gate.mjs --level full
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const LEGACY = [
  'tests/shopping-list-regressions.mjs',
  'scripts/validate-budget-recipes.mjs',
  'scripts/validate-open-in-app.mjs',
  'scripts/migrate/test-precision.mjs',
  'scripts/migrate/validate-full.mjs',
  'scripts/test-search.mjs',
  'scripts/test-full-search.mjs',
];

function findTests(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return findTests(p);
    return e.name.endsWith('.test.mjs') ? [p] : [];
  });
}

let failed = 0;
const run = (label, args) => {
  const r = spawnSync(process.execPath, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  const ok = r.status === 0;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`);
  if (!ok) console.log(`${r.stdout || ''}${r.stderr || ''}`.trim().split('\n').slice(-25).map(l => `     ${l}`).join('\n'));
};

const unit = findTests(path.join(ROOT, 'tests')).map(p => path.relative(ROOT, p).split(path.sep).join('/')).sort();
const UNIT_ARGS = ['--test', '--test-reporter=dot'];
const RUN_ARGS = [...UNIT_ARGS, ...unit]; // exactly what is executed below
// QA-006: `--list` prints what npm test would run (no execution), so the CI
// guard tests/ci/security-suite-wired.test.mjs can check the real discovery.
if (process.argv.includes('--list')) {
  console.log(JSON.stringify({ unit, unitArgs: UNIT_ARGS, runArgs: RUN_ARGS, legacy: LEGACY }));
  process.exit(0);
}
if (unit.length) run(`node --test (${unit.length} files)`, RUN_ARGS);
for (const f of LEGACY) run(f, [f]);

console.log(failed ? `\n${failed} suite(s) failed` : '\nall suites green');
process.exit(failed ? 1 : 0);
