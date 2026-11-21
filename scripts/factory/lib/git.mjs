// Thin git helpers for the factory worker. Every call is synchronous and
// scoped to an explicit cwd so the CLI behaves the same from any checkout.
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';

export function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).replace(/\n$/, '');
}

export function gitTry(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return { ok: r.status === 0, out: (r.stdout || '').replace(/\n$/, ''), err: (r.stderr || '').trim() };
}

export function repoRoot(cwd = process.cwd()) {
  return git(['rev-parse', '--show-toplevel'], cwd);
}

// Shared by every worktree of the repository, so a lock stored here is seen
// by all of them (prevents two workers in different worktrees overlapping).
export function commonDir(cwd) {
  return path.resolve(cwd, git(['rev-parse', '--git-common-dir'], cwd));
}

export function currentBranch(cwd) {
  return gitTry(['symbolic-ref', '--quiet', '--short', 'HEAD'], cwd).out || null;
}

export function head(cwd) {
  return git(['rev-parse', 'HEAD'], cwd);
}

// Porcelain status as [{code, file}] including untracked files.
export function statusEntries(cwd) {
  const out = git(['status', '--porcelain=v1', '-z', '--untracked-files=all'], cwd);
  if (!out) return [];
  const parts = out.split('\0').filter(Boolean);
  const entries = [];
  for (let i = 0; i < parts.length; i++) {
    const code = parts[i].slice(0, 2);
    const file = parts[i].slice(3);
    entries.push({ code, file });
    if (code[0] === 'R' || code[0] === 'C') i++; // skip rename source
  }
  return entries;
}

// --no-renames: a move must list BOTH paths, otherwise moving an out-of-scope
// (or reviewed) file into an allowed folder shows up as one allowed path.
export function changedFilesSince(base, cwd) {
  const out = git(['diff', '--name-only', '--no-renames', '--no-ext-diff', '-z', `${base}..HEAD`], cwd);
  return out ? out.split('\0').filter(Boolean) : [];
}

export function isAncestor(ancestor, descendant, cwd) {
  return gitTry(['merge-base', '--is-ancestor', ancestor, descendant], cwd).ok;
}

export function changedFilesBetween(from, to, cwd) {
  const out = git(['diff', '--name-only', '--no-renames', '--no-ext-diff', '-z', `${from}..${to}`], cwd);
  return out ? out.split('\0').filter(Boolean) : [];
}

export function commitsSince(base, cwd) {
  const out = git(['rev-list', `${base}..HEAD`], cwd);
  return out ? out.split('\n').filter(Boolean) : [];
}
