// Lock: exclusivity, stale takeover, ownership checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { acquire, heartbeat, release, readLock, lockPaths, forceRelease } from '../../scripts/factory/lib/lock.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'factory-lock-'));
const at = iso => new Date(iso);

test('second worker cannot acquire a fresh lock', () => {
  const dir = tmp();
  const a = acquire({ commonDir: dir, ttlMinutes: 60, worktree: '/w', now: at('2026-10-14T10:00:00Z') });
  assert.ok(a.acquired);
  const b = acquire({ commonDir: dir, ttlMinutes: 60, worktree: '/w2', now: at('2026-10-14T10:30:00Z') });
  assert.equal(b.acquired, false);
  assert.equal(b.holder.runId, a.runId);
});

test('heartbeat keeps the lock fresh; stale lock is taken over and kept as evidence', () => {
  const dir = tmp();
  const a = acquire({ commonDir: dir, ttlMinutes: 60, worktree: '/w', now: at('2026-10-14T10:00:00Z') });
  heartbeat({ commonDir: dir, runId: a.runId, now: at('2026-10-14T10:50:00Z') });
  assert.equal(acquire({ commonDir: dir, ttlMinutes: 60, worktree: '/w', now: at('2026-10-14T11:40:00Z') }).acquired, false);
  const c = acquire({ commonDir: dir, ttlMinutes: 60, worktree: '/w', now: at('2026-10-14T12:00:00Z') });
  assert.ok(c.acquired);
  assert.equal(c.takenOver.runId, a.runId);
  const { dir: ldir, lock } = lockPaths(dir);
  assert.equal(readLock(lock).runId, c.runId);
  assert.ok(fs.readdirSync(ldir).some(f => f.startsWith('stale-')));
  assert.throws(() => heartbeat({ commonDir: dir, runId: a.runId }), /lost its lock/);
});

test('release only by owner; corrupt lock counts as stale; force-release', () => {
  const dir = tmp();
  const a = acquire({ commonDir: dir, ttlMinutes: 60, worktree: '/w' });
  assert.throws(() => release({ commonDir: dir, runId: 'someone-else' }), /held by/);
  assert.ok(release({ commonDir: dir, runId: a.runId }));
  assert.equal(readLock(lockPaths(dir).lock), null);
  fs.writeFileSync(lockPaths(dir).lock, '{not json');
  const b = acquire({ commonDir: dir, ttlMinutes: 60, worktree: '/w' });
  assert.ok(b.acquired);
  assert.equal(forceRelease({ commonDir: dir }).runId, b.runId);
  assert.equal(readLock(lockPaths(dir).lock), null);
});
