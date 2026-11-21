// CLAUDE.md invariant 6: build-check.yml step 5 runs `node --check` over a
// hard-coded file list, so a new api/*.js handler goes unchecked until it is
// added there. This test fails as soon as an API file is missing from it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const WORKFLOW = path.join(ROOT, '.github/workflows/build-check.yml');

// Files listed in the `for file in \ … ; do` loop of the syntax-check step.
export function syntaxCheckList(yaml) {
  const step = yaml.split(/\n\s*- name: /).find(s => s.startsWith('Check JavaScript syntax (API files)'));
  if (!step) throw new Error('syntax-check step not found in build-check.yml');
  const loop = /for file in \\([\s\S]*?); do/.exec(step);
  if (!loop) throw new Error('`for file in … ; do` loop not found in the syntax-check step');
  return loop[1].split(/\\?\s+/).map(s => s.trim()).filter(Boolean);
}

function apiFiles() {
  return execFileSync('git', ['ls-files', 'api/*.js', 'api/_lib/*.js'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n').filter(Boolean);
}

test('every tracked api/*.js and api/_lib/*.js is syntax-checked in CI', () => {
  const listed = new Set(syntaxCheckList(fs.readFileSync(WORKFLOW, 'utf8')));
  const missing = apiFiles().filter(f => !listed.has(f));
  assert.deepEqual(missing, [], `add to build-check.yml step "Check JavaScript syntax (API files)": ${missing.join(', ')}`);
});

test('the list contains no stale entries', () => {
  const stale = syntaxCheckList(fs.readFileSync(WORKFLOW, 'utf8')).filter(f => !fs.existsSync(path.join(ROOT, f)));
  assert.deepEqual(stale, []);
});

test('parser detects a missing file', () => {
  const yaml = fs.readFileSync(WORKFLOW, 'utf8').replace(/\n\s*api\/check-token\.js \\/, '');
  assert.ok(!syntaxCheckList(yaml).includes('api/check-token.js'));
  assert.ok(syntaxCheckList(yaml).includes('api/check-access.js'));
});
