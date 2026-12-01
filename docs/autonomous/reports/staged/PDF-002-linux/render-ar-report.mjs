// PDF-002 Linux verification kit (staged, 2026-11-26). Read-only for the repo:
// renders the Arabic fixture through the browser route, then writes a JSON
// report + the PDF (+ page PNGs if pdftoppm exists) to an output directory
// OUTSIDE the repo. Run from the repo root:
//   CHROME_PATH=/usr/bin/chromium node docs/autonomous/reports/staged/PDF-002-linux/render-ar-report.mjs /tmp/pdf002-linux
// Compare the report with baseline-windows.json next to this file.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../..');
const imp = p => import(pathToFileURL(path.join(ROOT, p)).href);
const { buildFixturePlan } = await imp('scripts/pdf/fixture-plan.mjs');
const { renderPlanHtml } = await imp('scripts/pdf/html-plan.mjs');
const { findBrowser, renderHtmlPdf, dumpDom } = await imp('scripts/pdf/html-to-pdf.mjs');

const OUT = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'pdf002-report'));
if (OUT.startsWith(ROOT + path.sep)) throw new Error('write the report outside the repository');
fs.mkdirSync(OUT, { recursive: true });
const run = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); return r.error ? null : r; };

const browser = findBrowser();
if (!browser) throw new Error('no Chromium-family browser found (set CHROME_PATH)');
const plan = buildFixturePlan('ar');
const pdf = renderHtmlPdf(renderPlanHtml(plan), { browser });
const pdfPath = path.join(OUT, 'ar.pdf');
fs.writeFileSync(pdfPath, pdf);

const HARAKAT = /[ً-ٰٟ]/g;
const words = s => s.normalize('NFC').replace(HARAKAT, '').split(/[^ء-يٱ-ۓ]+/).filter(w => w.length > 1);
const norm = s => s.normalize('NFC').replace(HARAKAT, '').replace(/[‎‏‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').trim();
const meals = plan.days.flatMap(d => [d.lunch, d.dinner]).filter(Boolean);
const printed = [plan.title, ...Object.values(plan.labels).filter(v => typeof v === 'string'),
  ...meals.flatMap(m => [m.name, ...(m.ingredientsFull || [])]),
  ...plan.shoppingGroups.flatMap(g => [g.label, ...g.items.map(i => i.name)])];

const tt = run('pdftotext', ['-enc', 'UTF-8', pdfPath, path.join(OUT, 'ar.txt')]);
const text = tt && tt.status === 0 ? fs.readFileSync(path.join(OUT, 'ar.txt'), 'utf8') : null;
const fonts = run('pdffonts', [pdfPath]);
const info = run('pdfinfo', [pdfPath]);
if (run('pdftoppm', ['-v'])) run('pdftoppm', ['-r', '60', '-png', pdfPath, path.join(OUT, 'page')]);

const want = [...new Set(printed.flatMap(words))];
const have = text ? new Set(words(text)) : new Set();
const missing = want.filter(w => !have.has(w));
const names = [...new Set(meals.map(m => m.name))];
const dom = dumpDom(renderPlanHtml(plan, { probe: true }), { browser });
const m = /<pre id="layout-report">([^<]*)<\/pre>/.exec(dom);
const layout = m ? JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')) : null;

const report = {
  platform: `${os.platform()} ${os.release()} ${os.arch()}`,
  node: process.version,
  browser,
  browserVersion: (run(browser, ['--version'])?.stdout || '').trim() || 'unknown (Windows Edge does not print --version)',
  pdfBytes: pdf.length,
  pages: Number((/Pages:\s+(\d+)/.exec(info?.stdout || '') || [])[1]) || null,
  embeddedFonts: (fonts?.stdout || '').split('\n').slice(2).map(l => l.trim().split(/\s+/)[0]).filter(Boolean),
  extraction: text == null ? 'pdftotext missing' : {
    wordsFound: want.length - missing.length, wordsTotal: want.length,
    missing: missing.map(w => ({ w, cps: [...w].map(c => c.codePointAt(0).toString(16)).join(' ') })),
    recipeNamesFound: names.filter(n => norm(text).includes(norm(n))).length, recipeNamesTotal: names.length,
    titleLogicalOrder: norm(text).includes(norm(plan.title)),
    presentationForms: (text.match(/[ﭐ-﷿ﹰ-﻿]/g) || []).length,
    replacementChars: (text.match(/�/g) || []).length,
  },
  layout,
};
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ...report, layout: layout && { dir: layout.dir, overlaps: layout.overlaps?.length ?? layout.overlaps, overflow: layout.overflow } }, null, 2));
console.log('output:', OUT);
