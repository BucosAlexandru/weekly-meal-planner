// The factory's pre-approved permission template must cover every protocol
// command and deny every forbidden one (static approximation of the matcher).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { check, decide } from '../../scripts/factory/check-permissions.mjs';

const template = JSON.parse(fs.readFileSync(new URL('../../scripts/factory/factory-settings.local.json', import.meta.url), 'utf8'));

test('template pre-approves the whole protocol and denies every forbidden command', () => {
  const r = check(template);
  assert.deepEqual(r.protocolGaps, []);
  assert.deepEqual(r.forbiddenLeaks, []);
  assert.deepEqual(r.missingTools, []);
  assert.deepEqual(r.missingDeny, [], 'Windows: PowerShell tool and secret folders must be denied');
});

test('removing the PowerShell deny is reported', () => {
  const r = check({ permissions: { allow: template.permissions.allow, deny: template.permissions.deny.filter(d => d !== 'PowerShell') } });
  assert.deepEqual(r.missingDeny, ['PowerShell']);
});

test('matcher: deny beats allow, compound commands need every part, gaps surface', () => {
  const s = { permissions: { allow: ['Bash(git:*)', 'Bash(npm test:*)'], deny: ['Bash(git push:*)'] } };
  assert.equal(decide(s, 'git status'), 'allow');
  assert.equal(decide(s, 'git push origin x'), 'deny');
  assert.equal(decide(s, 'npm test && git push'), 'deny');
  assert.equal(decide(s, 'npm test && curl x'), 'prompt');
  const r = check({ permissions: { allow: template.permissions.allow.filter(a => a !== 'Bash(git commit:*)'), deny: template.permissions.deny } });
  assert.ok(r.protocolGaps.some(g => g.cmd.startsWith('git commit')));
});
