#!/usr/bin/env node
// Runs cypress/pro/catalog.cy.js in each browser and size at the same time, each
// against its own pro-local-server (own in-memory database). No network, no secrets.
//   node scripts/dev/run-catalog-e2e.mjs [chrome:1280x900 chrome:390x844 edge:1280x900]
import { spawn } from 'node:child_process';
// --preview <url> --sessions <file>: against a deployed Preview and the TEST database (one run at a
// time: the records and the journal are shared). The file holds sessions of synthetic accounts; never commit it.
const argv = process.argv.slice(2);
const opt = n => { const i = argv.indexOf(n); return i < 0 ? null : argv.splice(i, 2)[1]; };
// --spec kitchen: cypress/pro/kitchen.cy.js (V3-CAT2) instead of catalog.cy.js
const spec = opt('--spec') || 'catalog';
const preview = opt('--preview'), sessions = opt('--sessions');
const runs = argv.length ? argv : ['chrome:1280x900', 'chrome:390x844', 'edge:1280x900'];
const one = async (run, i) => {
  const [, browser, w, h] = /^(\w+):(\d+)x(\d+)$/.exec(run), port = (spec === 'catalog' ? 4401 : 4421) + i;
  const server = preview ? null : spawn(process.execPath, ['scripts/dev/pro-local-server.mjs', String(port)], { stdio: 'ignore' });
  try {
    await new Promise(r => setTimeout(r, i * 4000));   // Cypress locks a shared file while it starts
    for (let n = 0; !preview; n++) { try { await fetch(`http://127.0.0.1:${port}/robots.txt`); break; } catch (e) { if (n > 100) throw e; await new Promise(r => setTimeout(r, 200)); } }
    const args = ['node_modules/cypress/bin/cypress', 'run', '--browser', browser, '--spec', `cypress/pro/${spec}.cy.js`, '--env', `width=${w},height=${h}${sessions ? `,sessions=${sessions}` : ''}`];
    const env = { ...process.env, PORT: String(port), ...(preview ? { CY_BASE_URL: preview } : {}), CY_RETRIES: '0', CY_SHOTS: `cypress/results/${spec}/${browser}-${w}x${h}` }; delete env.ELECTRON_RUN_AS_NODE;
    let out = '';
    const code = await new Promise(done => { const p = spawn(process.execPath, args, { env }); p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; }); p.on('close', done); });
    if (code !== 0) (await import('node:fs')).writeFileSync(`cypress/results/${spec}-${browser}-${w}.log`, out);
    console.log(`\n== ${run}: ${code === 0 ? 'PASS' : `FAIL (${code})`}\n${out.replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter(l => /[√✓✗]|^\s+\d+\) |Error|expected|Timed out|passing|failing|Browser:/i.test(l)).join('\n')}`);
    return code;
  } finally { server?.kill(); }
};
const codes = await Promise.all(runs.map(one));
process.exit(codes.every(c => c === 0) ? 0 : 1);
