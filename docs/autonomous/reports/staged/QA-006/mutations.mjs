// QA-006 guard mutation loop (runs in scratch_phase2/sec002; restores each file).
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
const M = 'C:/meal-planner/weekly-meal-planner-factory/scratch_phase2/sec002/';
const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
const guard = () => {
  const r = spawnSync(process.execPath, ['--test', 'tests/ci/security-suite-wired.test.mjs'], { cwd: M, encoding: 'utf8', env });
  return Number((/ℹ fail (\d+)/.exec(r.stdout) || [])[1] ?? -1);
};
const mut = (file, fn) => { const p = M + file; const orig = fs.readFileSync(p, 'utf8'); try { fn(p, orig); return guard(); } finally { fs.writeFileSync(p, orig); } };
const rep = (a, b) => (p, s) => { if (!s.includes(a)) throw new Error('mutation anchor missing in ' + p + ': ' + a); fs.writeFileSync(p, s.replace(a, b)); };
const results = {
  'M0 baseline (expect 0)': guard(),
  'M1 delete a security file': (() => { const p = M + 'tests/security/rate-limiter.test.mjs'; const s = fs.readFileSync(p); fs.rmSync(p); try { return guard(); } finally { fs.writeFileSync(p, s); } })(),
  'M2 test.skip': mut('tests/security/stripe-webhook.test.mjs', rep("test('non-POST", "test.skip('non-POST")),
  'M3 skip expression': mut('tests/security/stripe-webhook.test.mjs', rep("test('non-POST → 405', async", "test('non-POST → 405', { skip: !!process.env.CI }, async")),
  'M4 runner filters security out': mut('scripts/run-tests.mjs', rep(".sort();\nconst UNIT_ARGS", ".filter(p => !p.includes('security')).sort();\nconst UNIT_ARGS")),
  'M5 runner ignores failures': mut('scripts/run-tests.mjs', rep('if (!ok) failed++;', '')),
  'M6 gate check removed': mut('scripts/factory/gate.mjs', (p, s) => fs.writeFileSync(p, s.split('\n').filter(l => !l.startsWith("check('npm test'")).join('\n'))),
  'M7 CI step if: false': mut('.github/workflows/build-check.yml', rep('      - name: Regression suites (npm test)\n', '      - name: Regression suites (npm test)\n        if: false\n')),
  'M8 npm test || true': mut('.github/workflows/build-check.yml', rep('run: npm test\n', 'run: npm test || true\n')),
  'M9 --test-name-pattern': mut('scripts/run-tests.mjs', rep("const UNIT_ARGS = ['--test', '--test-reporter=dot'];", "const UNIT_ARGS = ['--test', '--test-reporter=dot', '--test-name-pattern=zzz'];")),
  'M10 t.skip() in body': mut('tests/security/stripe-webhook.test.mjs', rep("test('non-POST → 405', async () => {", "test('non-POST → 405', async (t) => { t.skip();")),
  'M11 continue-on-error on step': mut('.github/workflows/build-check.yml', rep('      - name: Regression suites (npm test)\n', '      - name: Regression suites (npm test)\n        continue-on-error: true\n')),
  'M12 delete npm test CI step': mut('.github/workflows/build-check.yml', rep('        run: npm test\n', '        run: echo skipped\n')),
  'M13 runner drops security on the RUN line only': mut('scripts/run-tests.mjs', rep("const RUN_ARGS = [...UNIT_ARGS, ...unit];", "const RUN_ARGS = [...UNIT_ARGS, ...unit.filter(p => !p.includes('security'))];")),
  'M13c run line drops security/stripe only': mut('scripts/run-tests.mjs', rep("run(`node --test (${unit.length} files)`, RUN_ARGS);", "run(`node --test (${unit.length} files)`, RUN_ARGS.filter(p => !p.includes('security/stripe')));")),
  'M13d RUN_ARGS drops security/stripe only': mut('scripts/run-tests.mjs', rep("const RUN_ARGS = [...UNIT_ARGS, ...unit];", "const RUN_ARGS = [...UNIT_ARGS, ...unit.filter(p => !p.includes('security/stripe'))];")),
  'M14 job-level if: false': mut('.github/workflows/build-check.yml', rep('    runs-on: ubuntu-latest\n', '    if: false\n    runs-on: ubuntu-latest\n')),
  'M15 paths filter on push': mut('.github/workflows/build-check.yml', rep('  push:\n    branches: [main]\n', "  push:\n    branches: [main]\n    paths: ['docs/**']\n")),
};
for (const [k, v] of Object.entries(results)) console.log(k.padEnd(36), v === 0 && !k.startsWith('M0') ? 'NOT DETECTED' : `guard fails: ${v}`);
