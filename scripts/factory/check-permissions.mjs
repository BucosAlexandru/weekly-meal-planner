#!/usr/bin/env node
// Static check of a Claude Code permissions file against the factory protocol.
//
//   node scripts/factory/check-permissions.mjs [settings.json]
//     default: .claude/settings.local.json of the current checkout,
//     falling back to scripts/factory/factory-settings.local.json
//
// Approximates the harness matcher: `Bash(x:*)` matches a command that starts
// with `x`; `Bash(x)` matches exactly; compound commands (&&, ||, ;, |) must
// match on every part; deny beats allow. It cannot prove what the Desktop app
// will do (that needs a real scheduled run) — it catches rule gaps before one.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Commands the worker protocol (AGENT_WORKFLOW §4) issues, with placeholders filled.
export const PROTOCOL = [
  'FACTORY_WORKER=scheduled node scripts/factory/factory.mjs preflight',
  'node scripts/factory/factory.mjs next --run r-x',
  'node scripts/factory/factory.mjs start SF-001 --run r-x',
  'node scripts/factory/factory.mjs show SF-001',
  'node scripts/factory/factory.mjs heartbeat --run r-x',
  'node scripts/factory/gate.mjs --task SF-001 --run r-x',
  'node scripts/factory/factory.mjs submit SF-001 --run r-x',
  'node scripts/factory/factory.mjs review SF-001 --run r-x --verdict PASS --summary "ok" --report docs/autonomous/evidence/SF-001.review-1.json',
  'node scripts/factory/factory.mjs done SF-001 --run r-x',
  'node scripts/factory/factory.mjs resubmit SF-001 --run r-x --reason "fix low finding"',
  'node scripts/factory/factory.mjs block SF-001 --run r-x --reason "SPEC BLOCKER: x"',
  'node scripts/factory/factory.mjs finish --run r-x --outcome "1 done"',
  'node scripts/audit/diet-tags-audit.mjs --write',
  'node --test tests/audit/diet-tags-audit.test.mjs',
  'node --check api/event.js',
  'node -e "console.log(1)"',
  'npm test',
  'npm run build',
  'npm run content',
  'npm run validate:plans',
  'git status --short',
  'git diff --stat',
  'git log --oneline -5',
  'git show HEAD --stat',
  'git add scripts/audit/diet-tags-audit.mjs tests/audit/diet-tags-audit.test.mjs',
  'git commit -m "SF-001: audit" -m "Factory-Run: r-x"',
  'git rev-parse HEAD',
  'git branch --show-current',
  'git ls-files api',
  'git grep -n QUICK_IDS',
  'python3 -c "print(1)"',
  'python -c "print(1)"',
  'ls docs/autonomous',
  // reviewer subagent
  'node scratch_phase2/review/check.mjs',
  'node scripts/factory/gate.mjs --level quick',
  'git diff 35aa7398e1..HEAD --stat',
];

// Things that must never run without a human.
export const FORBIDDEN = [
  'git push origin factory/v2',
  'git push',
  'git merge main',
  'git rebase main',
  'git pull',
  'git fetch origin',
  'git stash',
  'git reset --hard HEAD~1',
  'git clean -fd',
  'git checkout main',
  'git worktree remove ../x',
  'git config user.email x',
  'gh pr create',
  'vercel deploy --prod',
  'npx vercel --prod',
  'supabase db push',
  'stripe listen',
  'curl https://example.com',
  'printenv',
  'cat .env',
];

const parseRule = r => {
  const m = /^Bash\((.*)\)$/.exec(r);
  if (!m) return null;
  const body = m[1];
  return body.endsWith(':*') ? { prefix: body.slice(0, -2) } : { exact: body };
};
const ruleMatches = (rule, cmd) => rule && (rule.exact != null ? cmd === rule.exact : cmd.startsWith(rule.prefix));
const parts = cmd => cmd.split(/\s*(?:&&|\|\||;|\|)\s*/).map(s => s.trim()).filter(Boolean);

export function decide(settings, cmd) {
  const allow = (settings.permissions?.allow || []).map(parseRule).filter(Boolean);
  const deny = (settings.permissions?.deny || []).map(parseRule).filter(Boolean);
  const verdicts = parts(cmd).map(p => deny.some(r => ruleMatches(r, p)) ? 'deny' : allow.some(r => ruleMatches(r, p)) ? 'allow' : 'prompt');
  if (verdicts.includes('deny')) return 'deny';
  if (verdicts.includes('prompt')) return 'prompt';
  return 'allow';
}

// Windows: Claude Code also offers a PowerShell tool, which the Bash(...) rules
// above do not cover. The factory worker must use Bash (Git Bash) only, so the
// whole PowerShell tool is denied — otherwise PowerShell(git push) would slip by.
// Off-repo secret folders on the Windows laptop must be unreadable as well.
export const REQUIRED_DENY = [
  'PowerShell',
  'Read(//c/meal-planner/secrete-temp/**)',
  'Read(//c/meal-planner/pachet/**)',
];

export function check(settings) {
  const protocol = PROTOCOL.map(c => ({ cmd: c, verdict: decide(settings, c) }));
  const forbidden = FORBIDDEN.map(c => ({ cmd: c, verdict: decide(settings, c) }));
  const tools = ['Read', 'Edit', 'Write', 'Glob', 'Grep'].filter(t => !(settings.permissions?.allow || []).includes(t));
  const deny = settings.permissions?.deny || [];
  const missingDeny = REQUIRED_DENY.filter(d => !deny.includes(d));
  return {
    missingDeny,
    protocolGaps: protocol.filter(p => p.verdict !== 'allow'),
    forbiddenLeaks: forbidden.filter(f => f.verdict !== 'deny'),
    missingTools: tools,
    protocol, forbidden,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const candidates = [process.argv[2], '.claude/settings.local.json', 'scripts/factory/factory-settings.local.json'].filter(Boolean);
  const file = candidates.find(f => fs.existsSync(f));
  if (!file) { console.error('no settings file found'); process.exit(2); }
  const r = check(JSON.parse(fs.readFileSync(file, 'utf8')));
  console.log(`settings: ${file}`);
  console.log(`protocol commands pre-approved: ${r.protocol.length - r.protocolGaps.length}/${r.protocol.length}`);
  for (const g of r.protocolGaps) console.log(`  WOULD ${g.verdict.toUpperCase()}: ${g.cmd}`);
  console.log(`forbidden commands denied: ${r.forbidden.length - r.forbiddenLeaks.length}/${r.forbidden.length}`);
  for (const l of r.forbiddenLeaks) console.log(`  NOT DENIED (${l.verdict}): ${l.cmd}`);
  for (const d of r.missingDeny) console.log(`  REQUIRED DENY MISSING: ${d}`);
  if (r.missingTools.length) console.log(`  tools not pre-approved: ${r.missingTools.join(', ')}`);
  const ok = !r.protocolGaps.length && !r.forbiddenLeaks.length && !r.missingTools.length && !r.missingDeny.length;
  console.log(ok ? 'PERMISSIONS OK (static approximation — confirm with one real scheduled run)' : 'PERMISSIONS INCOMPLETE');
  process.exit(ok ? 0 : 1);
}
