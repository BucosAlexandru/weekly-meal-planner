#!/usr/bin/env node
// Runs cypress/pro/catalog.cy.js in each browser and size at the same time, each
// against its own pro-local-server (own in-memory database). No network, no secrets.
//   node scripts/dev/run-catalog-e2e.mjs [chrome:1280x900 chrome:390x844 edge:1280x900]
import { spawn } from 'node:child_process';
const runs = process.argv.slice(2).length ? process.argv.slice(2) : ['chrome:1280x900', 'chrome:390x844', 'edge:1280x900'];
const one = async (spec, i) => {
  const [, browser, w, h] = /^(\w+):(\d+)x(\d+)$/.exec(spec), port = 4401 + i;
  const server = spawn(process.execPath, ['scripts/dev/pro-local-server.mjs', String(port)], { stdio: 'ignore' });
  try {
    await new Promise(r => setTimeout(r, i * 4000));   // Cypress locks a shared file while it starts
    for (let n = 0; ; n++) { try { await fetch(`http://127.0.0.1:${port}/robots.txt`); break; } catch (e) { if (n > 100) throw e; await new Promise(r => setTimeout(r, 200)); } }
    const args = ['node_modules/cypress/bin/cypress', 'run', '--browser', browser, '--spec', 'cypress/pro/catalog.cy.js', '--env', `width=${w},height=${h}`];
    const env = { ...process.env, PORT: String(port), CY_RETRIES: '0', CY_SHOTS: `cypress/results/catalog/${browser}-${w}x${h}` }; delete env.ELECTRON_RUN_AS_NODE;
    let out = '';
    const code = await new Promise(done => { const p = spawn(process.execPath, args, { env }); p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; }); p.on('close', done); });
    if (code !== 0) (await import('node:fs')).writeFileSync(`cypress/results/catalog-${browser}-${w}.log`, out);
    console.log(`\n== ${spec}: ${code === 0 ? 'PASS' : `FAIL (${code})`}\n${out.replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter(l => /[√✓✗]|^\s+\d+\) |Error|expected|Timed out|passing|failing|Browser:/i.test(l)).join('\n')}`);
    return code;
  } finally { server.kill(); }
};
const codes = await Promise.all(runs.map(one));
process.exit(codes.every(c => c === 0) ? 0 : 1);
