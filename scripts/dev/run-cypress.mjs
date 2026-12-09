#!/usr/bin/env node
// Runs the Cypress suite against one target and writes a JSON summary.
//
//   node scripts/dev/run-cypress.mjs local [--spec cypress/e2e/02-*.cy.js]
//   node scripts/dev/run-cypress.mjs prod  [--spec …]
//   … [--retries 0] [--label run1]   (QA-007: retries override; summary also copied to summary-<label>.json)
//
// local: starts scripts/dev/static-server.mjs on PORT (4173), runs, stops it.
// prod:  read-only run against https://meal-planner.ro (all /api/* stubbed).
// Summary: cypress/results/<target>/summary.json (per test: spec, title, state, error).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const target = process.argv[2] === 'prod' ? 'prod' : 'local';
const extra = process.argv.slice(3);
const opt = k => { const i = extra.indexOf(`--${k}`); return i >= 0 ? extra[i + 1] : undefined; };
const specArg = opt('spec');
const retriesArg = opt('retries');
const label = opt('label');
if (label !== undefined && !/^[A-Za-z0-9_-]+$/.test(label)) throw new Error(`bad --label ${label}`);
const retries = retriesArg === undefined ? undefined : Number(retriesArg);
if (retries !== undefined && !(Number.isInteger(retries) && retries >= 0)) throw new Error(`bad --retries ${retriesArg}`);
if (retries !== undefined) process.env.CY_RETRIES = String(retries); // read by cypress.config.mjs (the e2e block wins over a run-API override)
const PORT = process.env.PORT || '4173';
process.env.TARGET = target; // read by cypress.config.mjs for baseUrl

const waitFor = async (url, ms = 15000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const r = await fetch(url); if (r.status < 500) return; } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error(`server did not start: ${url}`);
};

let server;
if (target === 'local') {
  server = spawn(process.execPath, ['scripts/dev/static-server.mjs', PORT], { cwd: ROOT, stdio: 'ignore' });
  await waitFor(`http://127.0.0.1:${PORT}/en/`);
}

const { default: cypress } = await import('cypress');
const res = await cypress.run({ project: ROOT, configFile: 'cypress.config.mjs', browser: 'electron', quiet: false,
  ...(specArg ? { spec: specArg } : {}),
  env: { target } }).catch(e => ({ failures: 1, message: String(e) }));

if (server) server.kill();

const outDir = path.join(ROOT, 'cypress', 'results', target);
fs.mkdirSync(outDir, { recursive: true });
const tests = (res.runs || []).flatMap(run => run.tests.map(t => ({
  spec: path.basename(run.spec.relative), title: t.title.join(' › '), state: t.state, attempts: (t.attempts || []).length || 1,
  error: t.displayError ? t.displayError.split('\n').slice(0, 6).join('\n') : null,
})));
const summary = { target, baseUrl: res.config?.baseUrl, at: new Date().toISOString(),
  retries: res.config?.retries ?? null, spec: specArg || 'all',
  attempts: (res.runs || []).flatMap(run => run.tests).reduce((n, t) => n + ((t.attempts || []).length || 1), 0),
  totals: { tests: res.totalTests, passed: res.totalPassed, failed: res.totalFailed, pending: res.totalPending, skipped: res.totalSkipped },
  message: res.message || null, tests };
fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));
if (label) fs.writeFileSync(path.join(outDir, `summary-${label}.json`), JSON.stringify(summary, null, 2));
console.log(`\n[${target}] ${summary.totals.passed ?? 0} passed, ${summary.totals.failed ?? 0} failed, ${summary.totals.pending ?? 0} pending → cypress/results/${target}/summary.json`);
process.exit(res.totalFailed || res.failures ? 1 : 0);
