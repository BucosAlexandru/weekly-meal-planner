// TIER-SEP — owner decision 17.12.2026: Premium (3 EUR: household, allergens,
// everything not professional) and Pro (only professional features) are
// SEPARATE subscriptions. A Pro row in `tokens` must never unlock Premium in
// any Premium gate: api/check-access.js (both paths), requirePremium and
// isPremiumEmail. Rows without a tier (pre-V3 / production shape) stay Premium.
// Offline: in-memory `tokens` (fetch, 127.0.0.1 only), placeholder keys.
//   node --test tests/security/tier-separation.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fakeTokens } from './_lib/offline-backends.mjs';

let ROOT = path.dirname(fileURLToPath(import.meta.url));
while (!fs.existsSync(path.join(ROOT, 'node_modules/stripe')) && path.dirname(ROOT) !== ROOT) ROOT = path.dirname(ROOT);
const db = fakeTokens();
Object.assign(process.env, { SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: 'offline-test-placeholder' });
const imp = p => import(pathToFileURL(path.join(ROOT, p)).href);
const { default: checkAccess } = await imp('api/check-access.js');
const { requirePremium, isPremiumEmail } = await imp('api/_lib/requirePremium.js');
const { premiumRowsOnly } = await imp('api/_lib/verifiedIdentity.js');

const mkRes = () => ({ statusCode: 200, headers: {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; },
  end(b) { this.body = b; return this; }, setHeader(k, v) { this.headers[k.toLowerCase()] = v; } });
const access = async email => { const res = mkRes(); await checkAccess({ method: 'POST', body: { email }, query: {}, headers: {} }, res); return res; };
const gate = async email => { const res = mkRes(); const out = await requirePremium({ method: 'POST', body: { email }, headers: {} }, res); return { out, status: out ? 200 : res.statusCode }; };
const FUTURE = Date.now() + 30 * 86400e3;
let id = 1;
const row = (email, extra = {}) => db.tables.tokens.push({ id: id++, email, expires_at: FUTURE, ...extra });
const reset = () => { db.tables.tokens.length = 0; };

test('premiumRowsOnly keeps untiered and premium rows, drops pro rows', () => {
  const rows = [{ expires_at: 1 }, { expires_at: 2, tier: null }, { expires_at: 3, tier: 'premium' }, { expires_at: 4, tier: 'pro' }];
  assert.deepEqual(premiumRowsOnly(rows).map(r => r.expires_at), [1, 2, 3]);
  assert.deepEqual(premiumRowsOnly(null), []);
});

test('a Pro-only subscriber does NOT get Premium (check-access, requirePremium, isPremiumEmail)', async () => {
  reset(); row('pro.only@example.test', { tier: 'pro' });
  const a = await access('pro.only@example.test');
  assert.equal(a.statusCode, 200);
  assert.equal(a.body.active, false);
  assert.equal(a.body.found, false);
  const g = await gate('pro.only@example.test');
  assert.equal(g.out, null);
  assert.equal(g.status, 401);
  assert.equal(await isPremiumEmail('pro.only@example.test'), false);
});

test('a Premium subscriber keeps Premium (tier premium and legacy rows without tier)', async () => {
  reset(); row('premium@example.test', { tier: 'premium' }); row('legacy@example.test');
  for (const e of ['premium@example.test', 'legacy@example.test']) {
    assert.equal((await access(e)).body.active, true, e);
    assert.equal((await gate(e)).out, e);
    assert.equal(await isPremiumEmail(e), true, e);
  }
});

test('someone with both subscriptions has Premium; an expired Premium is not rescued by an active Pro', async () => {
  reset(); row('both@example.test', { tier: 'pro' }); row('both@example.test', { tier: 'premium' });
  assert.equal((await access('both@example.test')).body.active, true);
  assert.equal(await isPremiumEmail('both@example.test'), true);
  reset(); row('mix@example.test', { tier: 'pro' }); row('mix@example.test', { tier: 'premium', expires_at: Date.now() - 86400e3 });
  assert.equal((await access('mix@example.test')).body.active, false);
  assert.equal((await gate('mix@example.test')).status, 403);
  assert.equal(await isPremiumEmail('mix@example.test'), false);
});
