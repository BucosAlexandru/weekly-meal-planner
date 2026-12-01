// PDF-002 — render HTML to PDF (and dump the laid-out DOM) through a local
// Chromium-family browser in headless mode. Local/offline only: no network,
// no new npm dependency. Browser: env CHROME_PATH, else Microsoft Edge or
// Google Chrome in their default Windows/Linux/macOS locations.
// Production would need a server-side Chromium (e.g. @sparticuz/chromium on
// Vercel) — a separate owner decision; nothing here is wired into the API.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const CANDIDATES = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

export function findBrowser(env = process.env) {
  if (env.CHROME_PATH && fs.existsSync(env.CHROME_PATH)) return env.CHROME_PATH;
  return CANDIDATES.find(p => fs.existsSync(p)) || null;
}

function withTempHtml(html, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf002-'));
  try {
    const file = path.join(dir, 'plan.html');
    fs.writeFileSync(file, html);
    return fn(dir, pathToFileURL(file).href);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

const BASE = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--allow-file-access-from-files'];

export function renderHtmlPdf(html, { browser = findBrowser(), timeoutMs = 60000 } = {}) {
  if (!browser) throw new Error('no Chromium-family browser found (set CHROME_PATH)');
  return withTempHtml(html, (dir, url) => {
    const out = path.join(dir, 'plan.pdf');
    const r = spawnSync(browser, [...BASE, `--user-data-dir=${path.join(dir, 'profile')}`, '--no-pdf-header-footer', `--print-to-pdf=${out}`, url], { timeout: timeoutMs, encoding: 'utf8' });
    if (!fs.existsSync(out)) throw new Error(`browser produced no PDF (exit ${r.status}${r.error ? `, ${r.error.message}` : ''})`);
    return fs.readFileSync(out);
  });
}

export function dumpDom(html, { browser = findBrowser(), timeoutMs = 60000 } = {}) {
  if (!browser) throw new Error('no Chromium-family browser found (set CHROME_PATH)');
  return withTempHtml(html, (dir, url) => {
    const r = spawnSync(browser, [...BASE, `--user-data-dir=${path.join(dir, 'profile')}`, '--virtual-time-budget=5000', '--window-size=794,1123', '--dump-dom', url], { timeout: timeoutMs, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    return r.stdout || '';
  });
}
