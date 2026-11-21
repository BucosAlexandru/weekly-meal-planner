// QA-003 — CI runs `npm test` (every tests/**/*.test.mjs + legacy suites) on
// each push/PR, right after dependencies are installed, and the suites that
// npm test already covers are not run a second time by explicit steps.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const yaml = fs.readFileSync(path.join(ROOT, '.github/workflows/build-check.yml'), 'utf8');

// Steps in order: [{ name, run }] parsed from "- name:" blocks.
export function steps(src) {
  return src.split(/\n\s*- name: /).slice(1).map(block => {
    const name = block.split('\n')[0].trim();
    const run = /\n\s*run:\s*(\|[\s\S]*?(?=\n\s*(?:#|- name:)|$)|.*)/.exec('\n' + block.split('\n').slice(1).join('\n'));
    return { name, run: run ? run[1].replace(/^\|/, '').trim() : '' };
  });
}

test('an `npm test` step exists and runs right after "Install dependencies" (only poppler setup in between)', () => {
  const s = steps(yaml);
  const install = s.findIndex(x => x.name === 'Install dependencies');
  const npmTest = s.findIndex(x => /^npm test\b/.test(x.run));
  assert.ok(install >= 0, 'Install dependencies step');
  assert.ok(npmTest > install, '`npm test` step after Install dependencies');
  const between = s.slice(install + 1, npmTest).map(x => x.name);
  assert.deepEqual(between.filter(n => !/poppler/i.test(n)), [], `unexpected steps between install and npm test: ${between.join(', ')}`);
  assert.ok(npmTest < s.findIndex(x => /npm run build/.test(x.run)), 'npm test runs before the build');
});

test('suites covered by npm test are not run again by explicit steps', () => {
  const dup = steps(yaml).filter(x => /node --test\s/.test(x.run)).map(x => `${x.name}: ${x.run}`);
  assert.deepEqual(dup, []);
});

test('npm test is wired to scripts/run-tests.mjs, which needs no glob args (Node 20 in CI)', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.test, 'node scripts/run-tests.mjs');
  const runner = fs.readFileSync(path.join(ROOT, 'scripts/run-tests.mjs'), 'utf8');
  assert.ok(!/['"]--test['"][^\]]*\*\*?/.test(runner), 'no glob passed to node --test');
  assert.match(yaml, /node-version:\s*'20'/);
});
