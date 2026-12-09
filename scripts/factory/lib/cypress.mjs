// QA-008: the full gate runs the Cypress E2E suite and judges its result.
//
// The runner is `npm run cy:local` (scripts/dev/run-cypress.mjs), which writes
// cypress/results/local/summary.json. Tests (tests/factory/cypress-gate.test.mjs)
// replace the command with FACTORY_CYPRESS_CMD (a stub that writes a summary).
import fs from 'node:fs';
import path from 'node:path';

export const CYPRESS_CMD_DEFAULT = 'npm run cy:local';
export const SUMMARY_REL = 'cypress/results/local/summary.json';

export function cypressCommand(env = process.env) {
  return env.FACTORY_CYPRESS_CMD && env.FACTORY_CYPRESS_CMD.trim() ? env.FACTORY_CYPRESS_CMD : CYPRESS_CMD_DEFAULT;
}

/** Remove a summary left by an earlier run, so a runner that never starts can't pass on stale results. */
export function clearSummary(root) {
  fs.rmSync(path.join(root, SUMMARY_REL), { force: true });
}

export function readSummary(root) {
  try { return JSON.parse(fs.readFileSync(path.join(root, SUMMARY_REL), 'utf8')); } catch { return null; }
}

const lastLines = (s, n = 6) => String(s || '').trim().split('\n').slice(-n).join('\n');

/**
 * Verdict for one Cypress run.
 *   exitCode — the runner's exit status; summary — parsed summary.json or null; out — runner output.
 * FAIL when the runner could not start (no summary, no tests), on any failed,
 * skipped or pending test, or on a non-zero exit. Never passes silently.
 */
export function judgeCypress({ exitCode, summary, out = '' }) {
  if (!summary || typeof summary !== 'object' || !summary.totals) {
    return { ok: false, started: false, detail: `Cypress did not start or wrote no summary (${SUMMARY_REL}); exit ${exitCode}\n${lastLines(out)}` };
  }
  const t = summary.totals;
  const tests = Array.isArray(summary.tests) ? summary.tests : [];
  if (!(t.tests > 0) || !tests.length) {
    return { ok: false, started: false, detail: `Cypress ran no tests${summary.message ? `: ${summary.message}` : ''}; exit ${exitCode}\n${lastLines(out)}` };
  }
  const bad = tests.filter(x => x.state !== 'passed');
  const problems = [];
  if (t.failed > 0) problems.push(`${t.failed} failed`);
  if (t.skipped > 0) problems.push(`${t.skipped} skipped`);
  if (t.pending > 0) problems.push(`${t.pending} pending`);
  if (!problems.length && bad.length) problems.push(`${bad.length} not passed`);
  if (!problems.length && exitCode !== 0) problems.push(`runner exit ${exitCode}`);
  const specs = [...new Set(bad.map(x => x.spec))];
  const retried = tests.filter(x => (x.attempts || 1) > 1).map(x => `${x.spec} › ${x.title} (${x.attempts} attempts)`);
  if (problems.length) {
    const lines = bad.slice(0, 20).map(x => `${x.spec} | ${x.state} | ${x.title}${x.error ? ` | ${String(x.error).split('\n')[0].slice(0, 160)}` : ''}`);
    return { ok: false, started: true, specs, retried, detail: `Cypress ${t.passed}/${t.tests} passed — ${problems.join(', ')}; failing specs: ${specs.join(', ') || '(none listed)'}\n${lines.join('\n')}` };
  }
  return { ok: true, started: true, specs: [], retried, detail: `Cypress ${t.passed}/${t.tests} passed` };
}
