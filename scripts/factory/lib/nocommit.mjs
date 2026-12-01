// NO-COMMIT mode (state.config.noCommit = true): the factory works on
// uncommitted working-tree files instead of commits.
//
// - At `start` the task records a BASELINE: HEAD plus the content hash of every
//   file that is already dirty (other tasks' or the owner's uncommitted work).
//   Copies of those files go to a baseline checkpoint.
// - The task's change set = every file whose content now differs from the
//   baseline (HEAD content for files that were clean at start).
// - The FINGERPRINT (wt:<sha256>) of that change set replaces the commit sha in
//   lastGate.head / commit / lastReview.head, so gate → submit → review → done
//   still all have to agree on exactly the same content.
// - OWNERSHIP: a task may not change a file that was already dirty at its start
//   (it belongs to other work); the gate fails if it does, and restore never
//   writes such a file without --force.
// - CHECKPOINTS live outside the working tree, in <git-common-dir>/factory/
//   checkpoints/<ID>/<NNN>-<label>/: manifest.json (paths, sha256, deleted,
//   binary, base blob, manifest self-hash), full copies of every file (binary
//   safe) under files/, and a readable task.patch. `verify` checks integrity,
//   `restore` writes a checkpoint back (after snapshotting what it overwrites).
// Nothing here runs `git commit`, `git add`, `git stash`, `git reset` or
// `git checkout`; git is only read.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { git, gitTry, head, statusEntries } from './git.mjs';
import { STATE_REL, PROGRESS_REL, EVIDENCE_REL, ALWAYS_IN_SCOPE, isBookkeeping, isPhantomUntracked } from './context.mjs';
import { matchesAny } from './glob.mjs';

// Owner ownership grants (state.config.ownershipGrants[ID].paths, copied into
// the task baseline at start as baseline.granted): baseline files matching
// them may be changed by THIS task without counting as foreign.
const isGranted = (bl, p) => Array.isArray(bl?.granted) && bl.granted.length > 0 && matchesAny(p, bl.granted);

export const isNoCommit = state => !!state?.config?.noCommit;
export const FP_PREFIX = 'wt:';
// Snapshots taken for safety, never picked as the default restore point.
const SAFETY_LABELS = new Set(['recovery', 'pre-restore']);

const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
const isBinary = buf => buf.subarray(0, 8000).includes(0);

export function checkpointsRoot(ctx) {
  return path.join(ctx.common, 'factory', 'checkpoints');
}
function taskDir(ctx, id) {
  if (!/^[A-Z0-9][A-Z0-9-]*$/i.test(id)) throw new Error(`bad task id ${id}`);
  return path.join(checkpointsRoot(ctx), id);
}

// A repo-relative path that stays inside the worktree and outside .git.
export function safeRel(rel) {
  if (typeof rel !== 'string' || !rel || rel.includes('\0') || path.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) return false;
  const parts = rel.split(/[\\/]/);
  return !parts.some(x => x === '..' || x === '') && parts[0].toLowerCase() !== '.git';
}

function readWorkFile(ctx, rel) {
  const p = ctx.abs(rel);
  try { return fs.statSync(p).isFile() ? fs.readFileSync(p) : null; } catch { return null; }
}

// git blob ids of working-tree files (clean filters applied, so CRLF checkouts
// hash like the committed blob); null for a missing file.
export function workBlobs(ctx, rels) {
  const out = new Map();
  const present = rels.filter(r => readWorkFile(ctx, r) !== null);
  for (const r of rels) out.set(r, null);
  for (let i = 0; i < present.length; i += 500) {
    const chunk = present.slice(i, i + 500);
    const res = execFileSync('git', ['hash-object', '--stdin-paths'], { cwd: ctx.root, input: chunk.join('\n') + '\n', encoding: 'utf8' });
    res.trim().split(/\r?\n/).forEach((h, k) => out.set(chunk[k], h.trim()));
  }
  return out;
}

// blob ids at a commit; null where the path does not exist there.
export function commitBlobs(ctx, commit, rels) {
  const out = new Map(rels.map(r => [r, null]));
  for (let i = 0; i < rels.length; i += 200) {
    const chunk = rels.slice(i, i + 200);
    const res = git(['--literal-pathspecs', 'ls-tree', '-r', '-z', '--full-tree', commit, '--', ...chunk], ctx.root);
    for (const rec of res.split('\0').filter(Boolean)) {
      const [meta, file] = rec.split('\t');
      const [, type, sha] = meta.split(' ');
      if (type === 'blob' && out.has(file)) out.set(file, sha);
    }
  }
  return out;
}

// Dirty paths that can be task work: not bookkeeping, not the node_modules
// symlink, not NFD phantoms.
export function dirtyPaths(ctx) {
  return statusEntries(ctx.root)
    .filter(e => !isBookkeeping(e.file) && e.file !== 'node_modules' && !isPhantomUntracked(ctx, e))
    .map(e => e.file);
}

export function captureBaseline(ctx) {
  const h = head(ctx.root);
  const paths = dirtyPaths(ctx).sort();
  const blobs = workBlobs(ctx, paths);
  return { head: h, files: Object.fromEntries(paths.map(p => [p, blobs.get(p)])) };
}

export function fingerprintOf(baseHead, changed) {
  // blob id (what git would store) AND sha256 of the raw bytes: an LF↔CRLF
  // rewrite under core.autocrlf keeps the blob id but changes the bytes.
  const lines = [...changed].sort((a, b) => (a.path < b.path ? -1 : 1)).map(c => `${c.path}\0${c.now ?? '-'}\0${c.raw ?? '-'}`);
  return FP_PREFIX + sha256(`${baseHead}\n${lines.join('\n')}`);
}

// What the task changed since its baseline.
export function taskChanges(ctx, ts) {
  const bl = ts?.baseline;
  if (!bl?.head) throw new Error('task has no no-commit baseline (was it started in no-commit mode?)');
  const candidates = [...new Set([...dirtyPaths(ctx), ...Object.keys(bl.files)])].sort();
  const now = workBlobs(ctx, candidates);
  const atHead = commitBlobs(ctx, bl.head, candidates.filter(p => !(p in bl.files)));
  const changed = [];
  for (const p of candidates) {
    const base = p in bl.files ? bl.files[p] : atHead.get(p);
    const cur = now.get(p);
    if (base !== cur) {
      const buf = cur === null ? null : readWorkFile(ctx, p);
      const inBase = p in bl.files;
      changed.push({ path: p, base, now: cur, raw: buf === null ? null : sha256(buf), foreign: inBase && !isGranted(bl, p), granted: inBase && isGranted(bl, p) });
    }
  }
  const headNow = head(ctx.root);
  return {
    changed,
    files: changed.map(c => c.path),
    foreign: changed.filter(c => c.foreign).map(c => c.path),
    fingerprint: fingerprintOf(bl.head, changed),
    headMoved: headNow !== bl.head,
    headNow,
  };
}

// When a task is (re)started after an earlier attempt (block → unblock →
// start), its own uncommitted files are still on disk. Paths that the task's
// latest checkpoint recorded as ITS changes, and whose current content is
// byte-identical to that checkpoint (nobody touched them since), stay the
// task's own work instead of becoming off-limits in the new baseline.
// Only files inside the task's Scope (or the factory's always-in-scope
// bookkeeping) are carried: an out-of-scope file recorded by an earlier attempt
// (e.g. factory edits made while an adopted task was open) stays foreign —
// off-limits — instead of becoming this task's work and failing its scope gate.
export function ownCarryForward(ctx, id, baseline, scope = null) {
  // not 'recovery': for an adopted task that snapshot holds every file that
  // was uncommitted at adoption, not only the task's reviewed-shape work
  const last = listCheckpoints(ctx, id).filter(c => !SAFETY_LABELS.has(c.label) && c.label !== 'baseline').at(-1);
  if (!last) return [];
  const v = verifyCheckpoint(last);
  if (!v.ok) return [];
  return v.manifest.files
    .filter(f => f.kind === 'task' && f.path in baseline.files && matchesCheckpoint(ctx, last, f))
    .filter(f => !scope || matchesAny(f.path, [...scope, ...ALWAYS_IN_SCOPE]))
    .map(f => f.path);
}

// Paths owned by any OTHER task: path → task id. activeOwnedByOthers() is the
// subset owned by RUNNING/REVIEW tasks (their baseline + live change set):
// an owner grant never overrides those. An active task (RUNNING /
// REVIEW — at most one runs at a time) owns its live change set; a stopped task
// (BLOCKED / DONE) owns what its last checkpoint recorded as its changes — a
// frozen list, so files other tasks create later are never attributed to it.
export function ownedByOthers(ctx, state, id) {
  const out = new Map();
  for (const [oid, ots] of Object.entries(state.tasks)) {
    if (oid === id || !ots.baseline || ots.status === 'READY') continue;
    let files = [];
    try {
      // An active task also depends on its BASELINE staying as it was: those
      // files are off-limits to it, so changing them would break its gate.
      if (['RUNNING', 'REVIEW'].includes(ots.status)) files = [...taskChanges(ctx, ots).files, ...Object.keys(ots.baseline.files)];
      else {
        const last = listCheckpoints(ctx, oid).filter(c => !SAFETY_LABELS.has(c.label) && c.label !== 'baseline').at(-1);
        const v = last && verifyCheckpoint(last);
        if (v?.ok) files = v.manifest.files.filter(f => f.kind === 'task').map(f => f.path);
      }
    } catch { /* unreadable baseline: skip */ }
    for (const f of files) if (!out.has(f)) out.set(f, oid);
  }
  return out;
}
export function activeOwnedByOthers(ctx, state, id) {
  // computed independently of ownedByOthers (which keeps only the FIRST owner
  // per path): a running task's claim must be seen even if a stopped task
  // also lists the same path
  const out = new Map();
  for (const [oid, ots] of Object.entries(state.tasks)) {
    if (oid === id || !ots.baseline || !['RUNNING', 'REVIEW'].includes(ots.status)) continue;
    let files = [];
    try { files = [...taskChanges(ctx, ots).files, ...Object.keys(ots.baseline.files)]; } catch { /* unreadable */ }
    for (const f of files) if (!out.has(f)) out.set(f, oid);
  }
  return out;
}

// ── checkpoints ──────────────────────────────────────────────────────────────

export function listCheckpoints(ctx, id) {
  const dir = taskDir(ctx, id);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .map(name => /^(\d{3,})-(.+)$/.exec(name))
    .filter(Boolean)
    .map(m => ({ seq: Number(m[1]), label: m[2], dir: path.join(dir, m[0]) }))
    .sort((a, b) => a.seq - b.seq);
}

function manifestHash(m) {
  const { manifestHash: _, ...rest } = m;
  return sha256(JSON.stringify(rest));
}

// Low-level: copies the given entries ({path, kind, base}) into a new
// checkpoint directory. Missing files are recorded as deleted.
function snapshot(ctx, id, { label, runId, entries, meta = {} }) {
  const seq = (listCheckpoints(ctx, id).at(-1)?.seq || 0) + 1;
  const dir = path.join(taskDir(ctx, id), `${String(seq).padStart(3, '0')}-${label}`);
  const filesDir = path.join(dir, 'files');
  fs.mkdirSync(filesDir, { recursive: true });
  const files = [];
  for (const e of entries) {
    const buf = readWorkFile(ctx, e.path);
    const rec = { path: e.path, kind: e.kind, deleted: buf === null, base: e.base ?? null, blob: e.blob ?? null };
    if (buf !== null) {
      const dest = path.join(filesDir, e.path);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, buf);
      Object.assign(rec, { sha256: sha256(buf), size: buf.length, binary: isBinary(buf) });
    }
    files.push(rec);
  }
  const manifest = { format: 'factory-nocommit-checkpoint/1', task: id, seq, label, runId: runId || null, createdAt: new Date().toISOString(), ...meta, files };
  manifest.manifestHash = manifestHash(manifest);
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  return { seq, label, dir, manifest };
}

function evidenceEntries(ctx, id) {
  const evDir = ctx.abs(EVIDENCE_REL);
  const out = [];
  if (!fs.existsSync(evDir)) return out;
  const walk = (abs, rel) => {
    for (const name of fs.readdirSync(abs)) {
      const a = path.join(abs, name); const r = `${rel}/${name}`;
      if (fs.statSync(a).isDirectory()) walk(a, r); else out.push(r);
    }
  };
  for (const name of fs.readdirSync(evDir)) {
    if (name !== id && !name.startsWith(`${id}.`)) continue;
    const a = path.join(evDir, name); const r = `${EVIDENCE_REL}/${name}`;
    if (fs.statSync(a).isDirectory()) walk(a, r); else out.push(r);
  }
  return out;
}

// Baseline checkpoint at task start: copies of every pre-existing dirty file
// (what the task must not touch) so the base side of the diff is recoverable.
export function writeBaseline(ctx, id, { runId, baseline }) {
  const entries = Object.entries(baseline.files).map(([p, blob]) => ({ path: p, kind: 'baseline', blob }));
  return snapshot(ctx, id, { label: 'baseline', runId, entries, meta: { baseHead: baseline.head } });
}

// Task checkpoint: the task's changed files (current content or deletion),
// its evidence, the state file and the progress log, plus a readable patch.
export function writeCheckpoint(ctx, id, ts, { label, runId }) {
  const ch = taskChanges(ctx, ts);
  const entries = [
    ...ch.changed.map(c => ({ path: c.path, kind: c.foreign ? 'foreign' : 'task', base: c.base, blob: c.now })),
    ...evidenceEntries(ctx, id).map(p => ({ path: p, kind: 'evidence' })),
    { path: STATE_REL, kind: 'state' },
    { path: PROGRESS_REL, kind: 'progress' },
  ];
  const cp = snapshot(ctx, id, {
    label, runId, entries,
    meta: { baseHead: ts.baseline.head, baselineSeq: ts.baseline.seq ?? null, fingerprint: ch.fingerprint, status: ts.status, headAtCheckpoint: ch.headNow },
  });
  fs.writeFileSync(path.join(cp.dir, 'task.patch'), taskPatch(ctx, id, ts, ch));
  return { ...cp, changes: ch };
}

// Content of a path as it was at task start.
function baselineContent(ctx, id, ts, rel) {
  if (rel in ts.baseline.files) {
    if (ts.baseline.files[rel] === null) return null;
    const cp = listCheckpoints(ctx, id).find(c => c.seq === ts.baseline.seq);
    const f = cp && path.join(cp.dir, 'files', rel);
    if (f && fs.existsSync(f)) return fs.readFileSync(f);
    throw new Error(`baseline copy of ${rel} missing (checkpoint ${ts.baseline.seq})`);
  }
  const r = spawnSync('git', ['cat-file', 'blob', `${ts.baseline.head}:${rel}`], { cwd: ctx.root, maxBuffer: 512 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

// Unified diff (binary-safe) of the task's changes against its baseline.
export function taskPatch(ctx, id, ts, ch = taskChanges(ctx, ts)) {
  if (!ch.changed.length) return '';
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-diff-'));
  try {
    // One no-index diff per file between two scratch dirs (A = baseline,
    // B = now), so added/deleted files need no /dev/null; then the header block
    // (everything before the first hunk) is rewritten to a/<path> b/<path>.
    return ch.changed.map((c, i) => {
      const root = path.join(tmp, String(i));
      for (const [side, buf] of [['A', baselineContent(ctx, id, ts, c.path)], ['B', readWorkFile(ctx, c.path)]]) {
        fs.mkdirSync(path.join(root, side), { recursive: true });
        if (buf === null) continue;
        const dest = path.join(root, side, c.path);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, buf);
      }
      const r = spawnSync('git', ['-c', 'core.autocrlf=false', '-c', 'core.quotepath=false', 'diff', '--no-index', '--binary', '--no-ext-diff', '--no-color', '--no-prefix', 'A', 'B'], { cwd: root, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
      let inHeader = true;
      return (r.stdout || '').split('\n').map(l => {
        if (/^(@@ |GIT binary patch|Binary files )/.test(l)) inHeader = false;
        if (!inHeader) return l;
        if (l.startsWith('diff --git ')) return `diff --git a/${c.path} b/${c.path}`;
        if (l.startsWith('--- ') && l !== '--- /dev/null') return `--- a/${c.path}`;
        if (l.startsWith('+++ ') && l !== '+++ /dev/null') return `+++ b/${c.path}`;
        return l;
      }).join('\n');
    }).join('');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

export function verifyCheckpoint(cp) {
  const problems = [];
  let manifest = null;
  try { manifest = JSON.parse(fs.readFileSync(path.join(cp.dir, 'manifest.json'), 'utf8')); } catch (e) { return { ok: false, problems: [`manifest unreadable: ${e.message}`], manifest }; }
  if (manifest.manifestHash !== manifestHash(manifest)) problems.push('manifest self-hash mismatch (manifest edited or truncated)');
  for (const f of manifest.files) {
    if (!safeRel(f.path)) { problems.push(`${JSON.stringify(f.path)}: path escapes the repository`); continue; }
    const stored = path.join(cp.dir, 'files', f.path);
    if (f.deleted) { if (fs.existsSync(stored)) problems.push(`${f.path}: recorded as deleted but a copy exists`); continue; }
    if (!fs.existsSync(stored)) { problems.push(`${f.path}: stored copy missing`); continue; }
    const buf = fs.readFileSync(stored);
    if (buf.length !== f.size || sha256(buf) !== f.sha256) problems.push(`${f.path}: stored copy corrupted (sha256 mismatch)`);
  }
  return { ok: !problems.length, problems, manifest };
}

// Does the working copy of manifest entry f match checkpoint cp? Evidence and
// the progress log are append-only: a working copy that only grew past the
// checkpointed content still matches (restoring would drop newer notes).
function matchesCheckpoint(ctx, cp, f) {
  const buf = readWorkFile(ctx, f.path);
  if (f.deleted) return buf === null;
  if (buf === null) return false;
  if (sha256(buf) === f.sha256) return true;
  if (f.kind === 'evidence' || f.kind === 'progress') {
    const stored = fs.readFileSync(path.join(cp.dir, 'files', f.path));
    return buf.length > stored.length && buf.subarray(0, stored.length).equals(stored);
  }
  return false;
}

// Where the working tree differs from a checkpoint (for the given kinds).
export function compareToWorktree(ctx, cp, manifest, kinds = ['task', 'evidence']) {
  const missing = []; const modified = []; const reappeared = [];
  for (const f of manifest.files.filter(x => kinds.includes(x.kind))) {
    if (matchesCheckpoint(ctx, cp, f)) continue;
    const buf = readWorkFile(ctx, f.path);
    if (f.deleted) reappeared.push(f.path);
    else if (buf === null) missing.push(f.path);
    else modified.push(f.path);
  }
  return { missing, modified, reappeared, differs: missing.length + modified.length + reappeared.length > 0 };
}

export function pickCheckpoint(ctx, id, seq) {
  const all = listCheckpoints(ctx, id);
  if (seq != null) {
    const cp = all.find(c => c.seq === Number(seq));
    if (!cp) throw new Error(`${id}: no checkpoint #${seq} (have: ${all.map(c => `${c.seq}-${c.label}`).join(', ') || 'none'})`);
    return cp;
  }
  const cp = [...all].reverse().find(c => !SAFETY_LABELS.has(c.label) && c.label !== 'baseline');
  if (!cp) throw new Error(`${id}: no restorable checkpoint`);
  return cp;
}

// Writes a checkpoint back. Only the task's own files and its evidence (state
// and progress log only with includeState). Files that were dirty before the
// task started (other work) are skipped unless force. Everything about to be
// overwritten is snapshotted first ("pre-restore"), so a restore never loses data.
export function restoreCheckpoint(ctx, id, ts, { seq = null, includeState = false, force = false, runId = null, otherOwned = new Map() } = {}) {
  if (ts?.status === 'DONE') throw new Error(`${id} is DONE — restoring would rewrite accepted work; refused`);
  const cp = pickCheckpoint(ctx, id, seq);
  const v = verifyCheckpoint(cp);
  if (!v.ok) throw new Error(`checkpoint #${cp.seq} failed integrity check — not restoring:\n  ${v.problems.join('\n  ')}`);
  const kinds = ['task', 'evidence', ...(includeState ? ['state', 'progress'] : []), ...(force ? ['foreign'] : [])];
  const foreignBaseline = new Set(Object.keys(ts?.baseline?.files || {}).filter(p => !isGranted(ts.baseline, p)));
  const skipped = v.manifest.files.filter(f => !kinds.includes(f.kind) && (f.kind === 'foreign' || foreignBaseline.has(f.path))).map(f => f.path);
  // Files another task currently owns (in its change set) are never written
  // without --force, and existing evidence is never rewritten (it is edited in
  // place: ✅ AC lines, review records) — only a missing evidence file is restored.
  const blockedByOther = [];
  const keptEvidence = [];
  const targets = v.manifest.files.filter(f => {
    if (!kinds.includes(f.kind) || (!force && foreignBaseline.has(f.path))) return false;
    if (!force && otherOwned.has(f.path)) { if (!matchesCheckpoint(ctx, cp, f)) blockedByOther.push(`${f.path} (owned by ${otherOwned.get(f.path)})`); return false; }
    if (f.kind === 'evidence' && !includeState && readWorkFile(ctx, f.path) !== null) { if (!matchesCheckpoint(ctx, cp, f)) keptEvidence.push(f.path); return false; }
    return true;
  });
  const todo = targets.filter(f => !matchesCheckpoint(ctx, cp, f));
  let backup = null;
  if (todo.length) {
    backup = snapshot(ctx, id, { label: 'pre-restore', runId, entries: todo.map(f => ({ path: f.path, kind: f.kind })), meta: { restoring: cp.seq } });
    for (const f of todo) {
      if (!safeRel(f.path)) throw new Error(`refusing to write outside the repository: ${f.path}`);
      const dest = ctx.abs(f.path);
      if (f.deleted) { fs.rmSync(dest, { force: true }); continue; }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, fs.readFileSync(path.join(cp.dir, 'files', f.path)));
    }
  }
  const after = compareToWorktree(ctx, cp, { files: targets }, kinds);
  if (after.differs) throw new Error(`restore incomplete: ${JSON.stringify(after)}`);
  return { checkpoint: cp, written: todo.map(f => f.path), skipped: [...skipped, ...blockedByOther], keptEvidence, backup };
}

// Hashes of the given files (pre-existing dirty files) so the full gate can
// detect and undo build changes to them without git checkout.
export function snapshotBuffers(ctx, rels) {
  return new Map(rels.map(r => [r, readWorkFile(ctx, r)]));
}
export function restoreBuffers(ctx, buffers) {
  const restored = [];
  for (const [r, buf] of buffers) {
    const cur = readWorkFile(ctx, r);
    if (buf === null) { if (cur !== null) { fs.rmSync(ctx.abs(r), { force: true }); restored.push(r); } continue; }
    if (cur === null || !cur.equals(buf)) { fs.mkdirSync(path.dirname(ctx.abs(r)), { recursive: true }); fs.writeFileSync(ctx.abs(r), buf); restored.push(r); }
  }
  return restored;
}

export const shortFp = fp => (fp || '').startsWith(FP_PREFIX) ? fp.slice(0, FP_PREFIX.length + 10) : (fp || '').slice(0, 10);
export { gitTry };
