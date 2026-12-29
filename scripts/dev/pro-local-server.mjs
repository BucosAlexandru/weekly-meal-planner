#!/usr/bin/env node
// Local test of the professional side, from end to end: public/ plus the REAL
// /api handlers, against the staged migrations V3-C1 … P3D + CAT1 on an
// in-memory PostgreSQL. No Supabase project, no Stripe, no secrets, no network;
// everything disappears when it stops. Binds to 127.0.0.1 only.
//
//   node scripts/dev/pro-local-server.mjs [port]     (default 4390)
//
// Sign-in codes are never emailed: GET /__test/code?email=… returns the last
// one. GET /__test/pay?email=… marks a synthetic account as paid (Pro).
// GET /__test/catalog prepares the professional catalogue with FICTITIOUS records and
// synthetic accounts (professional, client, review team) and returns their sessions;
// /__test/catalog-off and -on are the owner's switch. All of it only here, in memory.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.argv[2] || 4390);
const ORIGIN = `http://localhost:${PORT}`;
const SUPA = `${ORIGIN}/__supa`;
// set before any handler is imported; a real key in the shell is never used
Object.assign(process.env, { SUPABASE_URL: SUPA, SUPABASE_SERVICE_ROLE_KEY: 'offline-test-placeholder', ANALYTICS_HASH_SALT: 'local', MP_FEATURES: 'accounts,pro,occupations,catalog', ADMIN_EMAILS: 'owner@example.org' });
for (const k of Object.keys(process.env)) if (/^(STRIPE|OPENAI|RESEND|SMTP)/.test(k)) delete process.env[k];

const imp = p => import(pathToFileURL(path.join(ROOT, p)));
const { proDb } = await imp('tests/account/helpers/household-pg.mjs');
const { supaLocal } = await imp('tests/account/helpers/supa-local.mjs');
const { boxSectionHtml } = await imp('public/js/account.js');
const db = await proDb({ occupations: true, catalog: true, kitchen: true });
const local = supaLocal(db, { base: SUPA });
globalThis.fetch = (url, init) => local.fetch(url, init);   // anything else is refused

const API = ['verify-access', 'account', 'pro-occupations', 'pro-documents', 'admin-pro', 'pro-clients', 'pro-catalog', 'check-access', 'delete-my-data'];
const handlers = Object.fromEntries(await Promise.all(API.map(async n => [n, (await imp(`api/${n}.js`)).default])));
let catalogReady = null;
async function prepareCatalog() {
  const { catalogTeam } = await imp('tests/account/helpers/catalog-team.mjs');
  const { ids } = await catalogTeam(db);
  const sessions = {};
  for (const [k, v] of Object.entries(ids)) if (v.email) sessions[k] = await local.login(v.email);
  return { sessions, link: ids.link, ids };
}
/** The wider fictitious pantry (V3-CAT2), approved by the synthetic team except two records. */
async function preparePantry() {
  const { ids } = await (catalogReady ??= prepareCatalog());
  const { importItems, approve } = await imp('tests/account/helpers/catalog-team.mjs');
  const { syntheticPantry, PANTRY_UNAPPROVED } = await imp('scripts/dev/pro-catalog-synthetic.mjs');
  const items = syntheticPantry();
  await importItems(db, items);
  for (const i of items) if (!PANTRY_UNAPPROVED.includes(i.id)) await approve(db, ids, i.id);
  return { records: items.length };
}
let pantryReady = null;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

http.createServer(async (req, res) => {
  const u = new URL(req.url, ORIGIN);
  const json = (s, b) => { res.writeHead(s, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(b)); };
  try {
    const chunks = []; for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    if (u.pathname === '/__test/code') return json(200, { code: local.codes.get(String(u.searchParams.get('email')).toLowerCase()) ?? null });
    if (u.pathname === '/__test/pay') { await db.query(`insert into public.tokens (email, expires_at, tier) values ($1, null, 'pro')`, [String(u.searchParams.get('email')).toLowerCase()]); return json(200, { ok: true }); }
    if (u.pathname === '/__test/demo') {   // a finished example: names that say they are fictitious, no organisation and no registration number
      const t = await (catalogReady ??= prepareCatalog());
      await db.transaction(async tx => {
        await tx.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', true)`);
        await tx.query(`update public.professional_profiles set profession = 'nutritionist', full_name = 'Specialist Exemplu (fictiv)', organization = null, registration_no = null, practice_name = 'Cabinet Exemplu', city = null where user_id = $1`, [t.ids.pro.id]);
        await tx.query(`insert into public.profiles (user_id, kind, display_name, onboarding_done) values ($1, 'premium', 'Client Exemplu (fictiv)', true) on conflict (user_id) do update set display_name = excluded.display_name`, [t.ids.client.id]);
      });
      return json(200, t);
    }
    if (u.pathname === '/__test/catalog') return json(200, await (catalogReady ??= prepareCatalog()));
    if (u.pathname === '/__test/pantry') return json(200, await (pantryReady ??= preparePantry()));
    if (/^\/__test\/catalog-(on|off)$/.test(u.pathname)) { await db.query('select public.pc_cat_switch($1)', [u.pathname.endsWith('on')]); return json(200, { ok: true }); }
    if (u.pathname.startsWith('/__supa/')) {                     // the browser's one-time upload and the owner's document link
      const r = await local.fetch(ORIGIN + req.url, { method: req.method, headers: req.headers, body: raw.length ? raw : undefined });
      res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(Buffer.from(await r.arrayBuffer()));
    }
    if (u.pathname.startsWith('/api/')) {
      const h = handlers[u.pathname.slice(5)];
      if (!h) return json(503, { error: 'api-disabled-locally' });
      const out = { statusCode: 200, setHeader: (k, v) => res.setHeader(k, v), status(c) { this.statusCode = c; return this; }, json(b) { json(this.statusCode, b); return this; }, end(b) { res.statusCode = this.statusCode; res.end(b); return this; } };
      return await h({ method: req.method, url: req.url, headers: { ...req.headers, 'x-forwarded-for': '127.0.0.1' }, query: Object.fromEntries(u.searchParams), body: raw.length ? JSON.parse(raw) : undefined }, out);
    }
    let p = path.join(PUBLIC, path.normalize(decodeURIComponent(u.pathname)));
    if (p !== PUBLIC && !p.startsWith(PUBLIC + path.sep)) return json(403, {});
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
    if (!fs.existsSync(p)) return json(404, { error: 'not_found' });
    const home = /^\/(?:([a-z]{2})\/)?(?:index\.html)?$/.exec(u.pathname);
    if (home) {   // the account box, as the build writes it when MP_FEATURES has `accounts` (the files stay untouched)
      const html = fs.readFileSync(p, 'utf8').replace(/<section[^>]*id="access-card"[\s\S]*?<\/section>/, () => boxSectionHtml(home[1] || 'ro'));
      res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' }); return res.end(html);
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(p).pipe(res);
  } catch (e) { console.error(req.method, req.url, e); if (!res.headersSent) json(500, { error: 'local_server' }); else res.end(); }
}).listen(PORT, '127.0.0.1', () => console.log(`pro-local: ${ORIGIN}`)).keepAliveTimeout = 65000;   // a reused connection is not closed under a request
