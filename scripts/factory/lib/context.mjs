// Shared paths, loading and persistence for factory.mjs and gate.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot, commonDir, currentBranch, statusEntries, git } from './git.mjs';
import { parseBacklog } from './backlog.mjs';
import { serialize } from './state.mjs';

export const FACTORY_DIR = 'docs/autonomous';
export const STATE_REL = `${FACTORY_DIR}/AUTONOMOUS_STATE.json`;
export const BACKLOG_REL = `${FACTORY_DIR}/IMPLEMENTATION_BACKLOG.md`;
export const PROGRESS_REL = `${FACTORY_DIR}/AUTONOMOUS_PROGRESS.md`;
export const EVIDENCE_REL = `${FACTORY_DIR}/evidence`;
// Paths every task may touch regardless of its declared scope. Deliberately
// NOT the backlog/spec/workflow: a worker must never edit its own acceptance
// criteria. Proposals go to reports/; humans edit the definitions.
export const ALWAYS_IN_SCOPE = [STATE_REL, PROGRESS_REL, `${FACTORY_DIR}/evidence/**`, `${FACTORY_DIR}/reports/**`];
// Runtime bookkeeping files: never treated as "dirty work" during recovery.
export const BOOKKEEPING = [STATE_REL, PROGRESS_REL];
export const isBookkeeping = f => BOOKKEEPING.includes(f) || f.startsWith(`${EVIDENCE_REL}/`);
// The owner's decision journal: appended by humans between runs, never task output.
export const OWNER_DECISIONS_REL = `${FACTORY_DIR}/OWNER_DECISIONS.md`;
// Files a checkpoint commit may touch on top of a reviewed commit without
// changing what was gated and reviewed: run state, progress log, evidence, and
// the owner's journal. NOT reports/ (task deliverables, reviewed with the
// code), NOT the backlog/spec/workflow, NOT any source file.
export const isCheckpointPath = f => isBookkeeping(f) || f === OWNER_DECISIONS_REL;
export const PROTECTED_BRANCHES = ['main', 'master'];

// FACTORY_NOW lets tests drive the clock (stale locks, run limits). Never set it in real runs.
export function now() {
  return process.env.FACTORY_NOW ? new Date(process.env.FACTORY_NOW) : new Date();
}

export function loadContext(cwd = process.cwd()) {
  const root = repoRoot(cwd);
  const abs = rel => path.join(root, rel);
  const backlogText = fs.existsSync(abs(BACKLOG_REL)) ? fs.readFileSync(abs(BACKLOG_REL), 'utf8') : '';
  const state = fs.existsSync(abs(STATE_REL)) ? JSON.parse(fs.readFileSync(abs(STATE_REL), 'utf8')) : null;
  return {
    root,
    abs,
    common: commonDir(root),
    branch: currentBranch(root),
    tasks: parseBacklog(backlogText),
    state,
  };
}

export function saveState(ctx) {
  fs.writeFileSync(ctx.abs(STATE_REL), serialize(ctx.state));
}

export function appendProgress(ctx, { runId, task = '—', event, detail = '' }) {
  const file = ctx.abs(PROGRESS_REL);
  const stamp = now().toISOString().replace(/:\d\d\.\d+Z$/, 'Z');
  const line = `- ${stamp} · ${runId || '—'} · ${task} · **${event}**${detail ? ` · ${detail.replace(/\n/g, ' ')}` : ''}\n`;
  fs.appendFileSync(file, line);
}

export function evidencePath(id) {
  return `${EVIDENCE_REL}/${id}.md`;
}

export function appendEvidence(ctx, id, text) {
  const file = ctx.abs(evidencePath(id));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, text.endsWith('\n') ? text : text + '\n');
}

// macOS + core.precomposeunicode: a file committed with an NFD name (e.g. via
// GitHub web upload) is listed as an untracked NFC twin in every checkout.
// Such phantoms are not work and must never trigger recovery.
let trackedNfc = null;
export function isPhantomUntracked(ctx, entry) {
  if (entry.code !== '??') return false;
  if (!trackedNfc) trackedNfc = new Set(git(['ls-files', '-z'], ctx.root).split('\0').filter(Boolean).map(f => f.normalize('NFC')));
  return trackedNfc.has(entry.file.normalize('NFC'));
}

// Uncommitted changes that are real work. Excluded: state, progress, evidence,
// NFD phantoms, and the node_modules symlink created by setup-worktree.sh.
export function dirtyWork(ctx) {
  return statusEntries(ctx.root).filter(e => !isBookkeeping(e.file) && e.file !== 'node_modules' && !isPhantomUntracked(ctx, e));
}

export function operationInProgress(ctx) {
  for (const marker of ['MERGE_HEAD', 'REBASE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply']) {
    const p = path.resolve(ctx.root, git(['rev-parse', '--git-path', marker], ctx.root));
    if (fs.existsSync(p)) return marker;
  }
  return null;
}
