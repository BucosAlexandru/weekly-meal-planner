// Parser + validator for docs/autonomous/IMPLEMENTATION_BACKLOG.md.
//
// The backlog is human-edited Markdown; each task is a block of this shape
// (see the "Task block format" section of the backlog itself):
//
//   ### FD-001 — Title
//   **Meta:** area=1 · priority=P1 · risk=low · deps=none · gate=quick · autonomy=auto
//   **Scope:** `scripts/foo/**`, `tests/foo/**`
//   **Acceptance criteria:**
//   1. ...
//   **Test commands:**
//   - `node --test tests/foo/x.test.mjs`
//
// Optional meta keys: blocker=SB-01[,SB-02] (unresolved SPEC BLOCKERs), pilot=yes.

export const TASK_HEADING = /^### ([A-Z][A-Z0-9]{1,5}-\d{3}) — (.+?)\s*$/;
const ENUMS = {
  priority: ['P0', 'P1', 'P2', 'P3'],
  risk: ['low', 'medium', 'high'],
  gate: ['quick', 'full'],
  autonomy: ['auto', 'human'],
};
const REQUIRED = ['area', 'priority', 'risk', 'deps', 'gate', 'autonomy'];

function parseMeta(line) {
  const meta = {};
  const body = line.replace(/^\*\*Meta:\*\*\s*/, '');
  for (const part of body.split(/\s*[·|]\s*/)) {
    const m = /^([a-z]+)=(.*)$/.exec(part.trim());
    if (m) meta[m[1]] = m[2].trim();
  }
  return meta;
}

const list = v => (!v || v === 'none' || v === '—' || v === '-') ? [] : v.split(',').map(s => s.trim()).filter(Boolean);

function section(body, label) {
  const start = body.findIndex(l => l.startsWith(`**${label}:**`));
  if (start < 0) return null;
  const out = [];
  for (let i = start + 1; i < body.length; i++) {
    if (/^\*\*[^*]+:\*\*/.test(body[i]) || /^\*\*[^*]+\.\*\*/.test(body[i])) break;
    out.push(body[i]);
  }
  return out;
}

function finishTask(t) {
  const errors = [];
  const metaLine = t.body.find(l => l.startsWith('**Meta:**'));
  const meta = metaLine ? parseMeta(metaLine) : {};
  if (!metaLine) errors.push('missing **Meta:** line');
  for (const k of REQUIRED) if (!meta[k]) errors.push(`meta.${k} missing`);
  for (const [k, vals] of Object.entries(ENUMS)) {
    if (meta[k] && !vals.includes(meta[k])) errors.push(`meta.${k}=${meta[k]} not in ${vals.join('|')}`);
  }
  const scopeLine = t.body.find(l => l.startsWith('**Scope:**')) || '';
  const scope = [...scopeLine.matchAll(/`([^`]+)`/g)].map(m => m[1]);
  if (!scope.length) errors.push('missing **Scope:** globs');

  const acLines = section(t.body, 'Acceptance criteria') || [];
  const acceptance = acLines.map(l => /^\d+\.\s+(.*)$/.exec(l.trim())).filter(Boolean).map(m => m[1]);
  if (!acceptance.length) errors.push('no numbered **Acceptance criteria:**');

  const testLines = section(t.body, 'Test commands') || [];
  const tests = testLines.map(l => /^-\s+`([^`]+)`/.exec(l.trim())).filter(Boolean).map(m => m[1]);
  if (!tests.length) errors.push('no **Test commands:**');

  return {
    id: t.id,
    title: t.title,
    line: t.line,
    order: t.order,
    area: meta.area,
    priority: meta.priority,
    risk: meta.risk,
    gate: meta.gate,
    autonomy: meta.autonomy,
    deps: list(meta.deps),
    blockers: list(meta.blocker),
    pilot: meta.pilot === 'yes',
    scope,
    acceptance,
    tests,
    text: [`### ${t.id} — ${t.title}`, ...t.body].join('\n').trim(),
    errors,
  };
}

export function parseBacklog(md) {
  const lines = md.split('\n');
  const tasks = [];
  let cur = null;
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^```/.test(line)) inFence = !inFence;
    if (inFence) { if (cur) cur.body.push(line); continue; }
    const m = TASK_HEADING.exec(line);
    if (m) {
      if (cur) tasks.push(finishTask(cur));
      cur = { id: m[1], title: m[2], line: i + 1, order: tasks.length, body: [] };
      continue;
    }
    if (cur && /^#{1,3} /.test(line)) { tasks.push(finishTask(cur)); cur = null; continue; }
    if (cur) cur.body.push(line);
  }
  if (cur) tasks.push(finishTask(cur));
  return tasks;
}

// Structural checks across the whole backlog: duplicates, unknown deps, cycles.
export function validateBacklog(tasks) {
  const errors = [];
  const byId = new Map();
  for (const t of tasks) {
    if (byId.has(t.id)) errors.push(`${t.id}: duplicate task id (lines ${byId.get(t.id).line} and ${t.line})`);
    byId.set(t.id, t);
    for (const e of t.errors) errors.push(`${t.id} (line ${t.line}): ${e}`);
  }
  for (const t of tasks) for (const d of t.deps) if (!byId.has(d)) errors.push(`${t.id}: unknown dependency ${d}`);
  const state = new Map();
  const visit = (id, trail) => {
    if (state.get(id) === 'done') return;
    if (state.get(id) === 'visiting') { errors.push(`dependency cycle: ${[...trail, id].join(' -> ')}`); return; }
    state.set(id, 'visiting');
    for (const d of byId.get(id)?.deps || []) if (byId.has(d)) visit(d, [...trail, id]);
    state.set(id, 'done');
  };
  for (const t of tasks) visit(t.id, []);
  return errors;
}
