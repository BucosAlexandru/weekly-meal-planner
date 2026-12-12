// V3 — the owner's Pro verification panel API (api/admin-pro.js). Offline:
// Supabase Auth + PostgREST through a fetch stub limited to 127.0.0.1.
// The database side (atomic decision + audit) is tested on PostgreSQL in
// tests/account/pro-review-db.test.mjs.
//   node --test tests/account/admin-pro.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

const BASE = { SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: 'offline-test-placeholder', MP_FEATURES: 'accounts,pro', ADMIN_EMAILS: ' Owner@Example.org , not-an-email ' };
const A = '11111111-1111-4111-8111-111111111111';
const sessions = new Map([['at_owner', { id: 'u-owner', email: 'owner@example.org' }], ['at_pro', { id: A, email: 'pro@example.org' }]]);
const rows = [{ user_id: A, profession: 'dietitian', full_name: 'Ana Pop', registration_no: 'CDR-1', status: 'pending', updated_at: '2026-12-12' }];
const calls = [];
let rpcAnswer = 'verified';
const json = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.origin !== 'http://127.0.0.1:9') throw new Error('blocked non-local fetch');
  const h = new Headers(init.headers);
  const body = init.body ? JSON.parse(init.body) : null;
  calls.push({ path: u.pathname, method: init.method || 'GET', query: decodeURIComponent(u.search), body });
  if (u.pathname === '/auth/v1/user') {
    const s = sessions.get((h.get('authorization') || '').replace(/^Bearer /, ''));
    return s ? json(200, { ...s, aud: 'authenticated' }) : json(401, { msg: 'bad jwt' });
  }
  if (u.pathname.startsWith('/auth/v1/admin/users/')) return json(200, { id: A, email: 'pro@example.org' });
  if (u.pathname === '/rest/v1/professional_profiles') return json(200, rows.filter(r => u.searchParams.get('status') === `eq.${r.status}`));
  if (u.pathname === '/rest/v1/pro_reviews') return json(200, []);
  if (u.pathname === '/rest/v1/pro_documents') return json(200, u.searchParams.get('user_id') === `eq.${A}` ? [{ original_name: 'atestat.pdf', mime: 'application/pdf', size_bytes: 2048, created_at: '2026-12-12', object_path: `${A}/x.pdf` }] : []);
  if (u.pathname.startsWith('/storage/v1/object/sign/pro-documents/')) return json(200, { signedURL: `/object/sign/pro-documents/${A}/x.pdf?token=t&e=${body.expiresIn}` });
  if (u.pathname === '/rest/v1/rpc/v3_pro_review') return json(200, rpcAnswer);
  return json(404, {});
};

const { createAdminPro, adminEmails, addMonths, REVERIFY_MONTHS } = await import('../../api/admin-pro.js');
const quiet = async fn => { const e = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = e; } };
const mkRes = () => ({ statusCode: 200, headers: {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, setHeader(k, v) { this.headers[k] = v; } });
async function call(token, { method = 'GET', body, query = {}, env = BASE, now } = {}) {
  const res = mkRes();
  await quiet(() => createAdminPro({ env, now })({ method, body, query, headers: token ? { authorization: `Bearer ${token}` } : {} }, res));
  return res;
}

test('ADMIN_EMAILS: trimmed, lowercased, invalid entries dropped', () => {
  assert.deepEqual([...adminEmails(BASE)], ['owner@example.org']);
  assert.equal(adminEmails({}).size, 0);
});

test('the panel does not exist for anyone but the owner (same 404 everywhere)', async () => {
  for (const [token, env] of [[null, BASE], ['at_pro', BASE], ['at_unknown', BASE], ['at_owner', { ...BASE, MP_FEATURES: 'accounts' }], ['at_owner', { ...BASE, ADMIN_EMAILS: '' }]]) {
    const r = await call(token, { env });
    assert.equal(r.statusCode, 404, `${token} ${env.MP_FEATURES} ${env.ADMIN_EMAILS}`);
    assert.deepEqual(r.body, { error: 'not_enabled' });
  }
  const before = calls.filter(c => c.path.startsWith('/rest/')).length;
  await call('at_pro', { method: 'POST', body: { action: 'verify', user_id: A } });
  assert.equal(calls.filter(c => c.path.startsWith('/rest/')).length, before, 'a Pro cannot verify anyone (no database call)');
});

test('owner: lists pending requests with the account email and history; never cached or indexed', async () => {
  const r = await call('at_owner', { query: { status: 'pending' } });
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.items.length, 1);
  assert.equal(r.body.items[0].email, 'pro@example.org');
  assert.deepEqual(r.body.items[0].history, []);
  assert.equal(r.headers['Cache-Control'], 'no-store'); assert.equal(r.headers['X-Robots-Tag'], 'noindex');
  assert.equal((await call('at_owner', { query: { status: 'bogus' } })).body.status, 'pending', 'unknown filter → pending');
});

test('owner: verify goes through the atomic database function with a 12-month re-check', async () => {
  const now = () => new Date('2026-12-12T10:00:00Z');
  const r = await call('at_owner', { method: 'POST', body: { action: 'verify', user_id: A.toUpperCase(), reason: 'ignored' }, now });
  assert.equal(r.statusCode, 200); assert.equal(r.body.status, 'verified');
  const rpc = calls.filter(c => c.path === '/rest/v1/rpc/v3_pro_review').at(-1);
  assert.deepEqual(rpc.body, { p_user_id: A, p_action: 'verify', p_reason: null, p_admin_email: 'owner@example.org', p_reverify_by: '2027-12-12T10:00:00.000Z' });
  assert.equal(REVERIFY_MONTHS, 12);
});

test('owner: reject / revoke need a real reason; bad input refused before the database', async () => {
  const before = calls.filter(c => c.path.includes('/rpc/')).length;
  for (const body of [
    { action: 'reject', user_id: A }, { action: 'reject', user_id: A, reason: 'no' }, { action: 'revoke', user_id: A, reason: '<b>x</b>' },
    { action: 'reject', user_id: A, reason: 'x'.repeat(501) }, { action: 'delete', user_id: A }, { action: 'verify', user_id: 'not-a-uuid' }, { action: 'verify' },
  ]) {
    assert.equal((await call('at_owner', { method: 'POST', body })).statusCode, 400, JSON.stringify(body).slice(0, 80));
  }
  assert.equal(calls.filter(c => c.path.includes('/rpc/')).length, before);
  rpcAnswer = 'rejected';
  const r = await call('at_owner', { method: 'POST', body: { action: 'reject', user_id: A, reason: '  Document   illegible ' } });
  assert.equal(r.statusCode, 200);
  assert.equal(calls.at(-1).body.p_reason, 'Document illegible');
});

test('owner: a decision already taken elsewhere → 409, nothing claimed', async () => {
  rpcAnswer = 'status_changed';
  const r = await call('at_owner', { method: 'POST', body: { action: 'verify', user_id: A } });
  assert.equal(r.statusCode, 409); assert.equal(r.body.error, 'status_changed');
  rpcAnswer = 'verified';
});

test('addMonths keeps month ends valid', () => {
  assert.equal(addMonths(new Date('2027-01-31T00:00:00Z'), 1).toISOString().slice(0, 10), '2027-02-28');
  assert.equal(addMonths(new Date('2028-02-29T00:00:00Z'), 12).toISOString().slice(0, 10), '2029-02-28');
  assert.equal(addMonths(new Date('2026-12-12T00:00:00Z'), 12).toISOString().slice(0, 10), '2027-12-12');
});

test('owner: each request lists its documents with a signed link valid 5 minutes', async () => {
  const r = await call('at_owner', { query: { status: 'pending' } });
  const docs = r.body.items[0].documents;
  assert.equal(docs.length, 1);
  assert.equal(docs[0].name, 'atestat.pdf'); assert.equal(docs[0].size, 2048);
  assert.match(docs[0].url, /^http:\/\/127\.0\.0\.1:9\/storage\/v1\/object\/sign\/pro-documents\/.+&e=300$/);
  assert.equal('object_path' in docs[0], false, 'the storage path is never sent to the browser');
});
