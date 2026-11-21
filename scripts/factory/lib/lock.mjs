// Single-writer lock with stale-lock recovery.
//
// Lives in <git-common-dir>/factory/lock.json, i.e. outside every worktree and
// outside version control, so all worktrees of the repo contend for the same
// lock. Creation uses O_EXCL ('wx'), so two workers can never both hold it.
// Liveness is a heartbeat timestamp (a Claude session has no long-lived pid).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export function newRunId(now = new Date()) {
  const ts = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, '').replace('T', '-');
  return `r-${ts}-${crypto.randomBytes(2).toString('hex')}`;
}

export function lockPaths(commonDir) {
  const dir = path.join(commonDir, 'factory');
  return { dir, lock: path.join(dir, 'lock.json'), logs: path.join(dir, 'logs') };
}

export function readLock(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { return e.code === 'ENOENT' ? null : { corrupt: true }; }
}

export function lockAgeMinutes(lock, nowMs) {
  const hb = Date.parse(lock?.heartbeatAt || lock?.acquiredAt || '');
  return Number.isFinite(hb) ? (nowMs - hb) / 60000 : Infinity;
}

export function isStale(lock, ttlMinutes, nowMs) {
  return !lock || lock.corrupt || lockAgeMinutes(lock, nowMs) > ttlMinutes;
}

function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

export function acquire({ commonDir, ttlMinutes, worktree, branch, runId = newRunId(), now = new Date() }) {
  const { dir, lock } = lockPaths(commonDir);
  fs.mkdirSync(dir, { recursive: true });
  const body = JSON.stringify({
    runId, pid: process.pid, host: os.hostname(), worktree, branch,
    acquiredAt: now.toISOString(), heartbeatAt: now.toISOString(),
  }, null, 2) + '\n';
  let takenOver = null;
  for (let i = 0; i < 3; i++) {
    try {
      fs.writeFileSync(lock, body, { flag: 'wx' });
      return { acquired: true, runId, takenOver };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
    const cur = readLock(lock);
    if (!isStale(cur, ttlMinutes, now.getTime())) return { acquired: false, holder: cur };
    // Stale: move it aside (kept as evidence), then retry the exclusive create.
    const aside = path.join(dir, `stale-${now.getTime()}-${crypto.randomBytes(2).toString('hex')}.json`);
    try {
      fs.renameSync(lock, aside);
      const moved = readLock(aside);
      if (moved && !moved.corrupt && cur && moved.runId !== cur.runId && !isStale(moved, ttlMinutes, now.getTime())) {
        // Lost a race: we moved someone's fresh lock. Put it back and yield.
        try { fs.linkSync(aside, lock); fs.unlinkSync(aside); } catch { /* another worker re-created it */ }
        return { acquired: false, holder: moved };
      }
      takenOver = cur;
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }
  return { acquired: false, holder: readLock(lock) };
}

export function heartbeat({ commonDir, runId, now = new Date() }) {
  const { lock } = lockPaths(commonDir);
  const cur = readLock(lock);
  if (!cur || cur.runId !== runId) throw new Error(`lock not held by ${runId} (holder: ${cur?.runId || 'none'}) — stop work, the run lost its lock`);
  cur.heartbeatAt = now.toISOString();
  writeAtomic(lock, JSON.stringify(cur, null, 2) + '\n');
  return cur;
}

export function release({ commonDir, runId }) {
  const { lock } = lockPaths(commonDir);
  const cur = readLock(lock);
  if (!cur) return false;
  if (cur.runId !== runId) throw new Error(`lock held by ${cur.runId}, not ${runId}`);
  fs.unlinkSync(lock);
  return true;
}

// Human escape hatch (`factory force-release`): removes whatever lock exists.
export function forceRelease({ commonDir }) {
  const { lock, dir } = lockPaths(commonDir);
  const cur = readLock(lock);
  if (!cur) return null;
  fs.renameSync(lock, path.join(dir, `forced-${Date.now()}.json`));
  return cur;
}
