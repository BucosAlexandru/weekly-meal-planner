#!/usr/bin/env node
// Local V2 test server — serves public/ like Vercel does for the static site,
// so Cypress can run the same specs against local V2 and production V1.
//
//   node scripts/dev/static-server.mjs [port]     (default 4173)
//
// - Applies the `redirects` of vercel.json (Vercel source syntax: regex groups,
//   :param and :param*; `has` host conditions are skipped — they only match
//   www.meal-planner.ro). Status 308/307 like Vercel for permanent/temporary.
// - Directory URLs serve index.html; a directory URL without the trailing
//   slash gets the same treatment as on Vercel (served directly).
// - /api/* is NEVER executed: it returns 503 {error:"api-disabled-locally"}.
//   Specs stub the endpoints they need with cy.intercept (isolated test data).
//   No secrets, no Supabase, no Stripe, no network.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.argv[2] || process.env.PORT || 4173);

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json', '.pdf': 'application/pdf',
};

// Vercel source → RegExp. ":name*" = rest of path, ":name" = one segment.
export function compileRedirects(list) {
  return (list || []).filter(r => !r.has).map(r => {
    const names = [];
    let src = r.source.replace(/:([A-Za-z_][A-Za-z0-9_]*)(\*)?/g, (_, n, star) => { names.push(n); return star ? '(?<' + n + '>.*)' : '(?<' + n + '>[^/]+)'; });
    return { re: new RegExp('^' + src + '$'), dest: r.destination, status: r.permanent === false ? 307 : 308 };
  });
}
export function matchRedirect(rules, pathname) {
  for (const r of rules) {
    const m = r.re.exec(pathname);
    if (!m) continue;
    let dest = r.dest.replace(/\$(\d+)/g, (_, i) => m[Number(i)] ?? '');
    if (m.groups) dest = dest.replace(/:([A-Za-z_][A-Za-z0-9_]*)\*?/g, (s, n) => (n in m.groups ? m.groups[n] ?? '' : s));
    if (dest !== pathname) return { location: dest, status: r.status };
  }
  return null;
}

const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
const RULES = compileRedirects(vercel.redirects);

function resolveFile(pathname) {
  const safe = path.normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
  let p = path.join(PUBLIC, safe);
  if (!p.startsWith(PUBLIC)) return null;
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
  return fs.existsSync(p) && fs.statSync(p).isFile() ? p : null;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    res.writeHead(503, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ error: 'api-disabled-locally', path: url.pathname }));
  }
  const red = matchRedirect(RULES, url.pathname);
  if (red) { res.writeHead(red.status, { location: red.location + url.search }); return res.end(); }
  const file = resolveFile(url.pathname);
  if (!file) {
    const nf = path.join(PUBLIC, '404.html');
    res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(fs.existsSync(nf) ? fs.readFileSync(nf) : 'Not found');
  }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) server.listen(PORT, '127.0.0.1', () => console.log(`V2 static server on http://127.0.0.1:${PORT} (api disabled, ${RULES.length} redirects)`));
