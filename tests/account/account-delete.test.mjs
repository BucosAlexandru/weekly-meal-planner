// V3 + GDPR-002 — account deletion (api/delete-my-data.js) and export
// (api/account.js { action:'export' }). Offline: Supabase Auth, PostgREST and
// Storage behind a fetch stub limited to 127.0.0.1.
//   node --test tests/account/account-delete.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

Object.assign(process.env, { SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: 'offline-test-placeholder', ANALYTICS_HASH_SALT: 'test-salt', MP_FEATURES: 'accounts,pro' });

const json = (s, b, h = {}) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json', ...h } });
const auth = { codes: new Map(), users: new Map(), sessions: new Map(), deleted: [] };
let db, objects, order, fail, rpcs;
function reset() {
  db = { tokens: [], events: [], profiles: [], professional_profiles: [], pro_documents: [], consents: [], subscriptions: [], pro_reviews: [],
    // V3-D3 sync tables (the real tables exist only after that migration)
    sync_plan: [], sync_weeks: [], sync_versions: [], sync_items: [], sync_imports: [] };
  objects = new Set(); order = []; fail = {}; rpcs = {};
}
reset();
const user = email => { if (!auth.users.has(email)) auth.users.set(email, { id: crypto.randomUUID(), email }); return auth.users.get(email); };

globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.origin !== 'http://127.0.0.1:9') throw new Error('blocked non-local fetch');
  const h = new Headers(init.headers);
  const method = (init.method || 'GET').toUpperCase();
  const body = init.body ? JSON.parse(init.body) : null;
  if (u.pathname === '/auth/v1/otp') { user(body.email); auth.codes.set(body.email, '123456'); return json(200, {}); }
  if (u.pathname === '/auth/v1/verify') {
    if (auth.codes.get(body.email) !== body.token) return json(403, { code: 403, msg: 'invalid' });
    const usr = user(body.email); const at = 'at_' + crypto.randomBytes(6).toString('hex'); auth.sessions.set(at, body.email);
    return json(200, { access_token: at, token_type: 'bearer', expires_in: 3600, refresh_token: 'r' + at, user: { ...usr, aud: 'authenticated' } });
  }
  if (u.pathname === '/auth/v1/user') { const e = auth.sessions.get((h.get('authorization') || '').replace(/^Bearer /, '')); return e ? json(200, { ...user(e), aud: 'authenticated' }) : json(401, {}); }
  const del = /^\/auth\/v1\/admin\/users\/(.+)$/.exec(u.pathname);
  if (del && method === 'DELETE') {
    if (fail.authDelete) return json(500, { code: 'unexpected_failure', msg: 'auth down' });
    order.push('auth.deleteUser'); auth.deleted.push(del[1]);
    for (const t of ['profiles', 'professional_profiles', 'pro_documents', 'consents', 'subscriptions', 'pro_reviews']) db[t] = db[t].filter(r => r.user_id !== del[1]); // ON DELETE CASCADE
    return json(200, {});
  }
  if (u.pathname === '/storage/v1/object/pro-documents' && method === 'DELETE') {
    order.push('storage.remove');
    if (fail.storage) return json(500, { statusCode: '500', error: 'boom', message: 'storage down' });
    body.prefixes.forEach(p => objects.delete(p)); return json(200, body.prefixes.map(name => ({ name })));
  }
  // a database function: answered only if the test installed it, else what PostgREST says for a missing one
  const rpc = /^\/rest\/v1\/rpc\/(.+)$/.exec(u.pathname);
  if (rpc) {
    if (!rpcs[rpc[1]]) return json(404, { code: 'PGRST202', message: 'Could not find the function' });
    try { return json(200, rpcs[rpc[1]](h, body)); } catch (e) { return json(500, { code: 'XX000', message: e.message }); }
  }
  const table = u.pathname.split('/').pop();
  if (fail[table]) return json(404, { code: fail[table], message: 'relation does not exist' });
  const rows = db[table];
  // V3-P2 not installed here: what PostgREST says for a table it does not know
  if (!rows && /^pro_(occupations|occupation_reviews|credentials|document_access_log)$/.test(table)) return json(404, { code: 'PGRST205', message: `Could not find the table 'public.${table}' in the schema cache` });
  const filters = [...u.searchParams.entries()].filter(([k]) => !['select', 'order', 'limit'].includes(k));
  const match = r => filters.every(([k, v]) => {
    if (v.startsWith('eq.')) return String(r[k]) === v.slice(3);
    if (v.startsWith('neq.')) return String(r[k]) !== v.slice(4);
    if (v.startsWith('in.(')) return v.slice(4, -1).split(',').includes(String(r[k]));
    if (v.startsWith('not.is.null')) return r[k] != null;
    const own = /^\(user_id\.is\.null,user_id\.eq\.([0-9a-f-]+)\)$/.exec(v);
    if (k === 'or' && own) return r.user_id == null || r.user_id === own[1];   // V3-P3B: not another account's row
    return true; // other or=() filters: not needed for these tests
  });
  if (method === 'GET') { const out = rows.filter(match); return (h.get('accept') || '').includes('vnd.pgrst.object') ? (out.length ? json(200, out[0]) : json(406, {})) : json(200, out); }
  if (method === 'POST') { rows.push(...[].concat(body)); return json(201, []); }
  if (method === 'DELETE') { order.push(`delete ${table}`); db[table] = rows.filter(r => !match(r)); return json(200, []); }
  return json(200, []);
};

const quiet = async fn => { const l = console.log, w = console.warn, e = console.error; console.log = console.warn = console.error = () => {}; try { return await fn(); } finally { console.log = l; console.warn = w; console.error = e; } };
const { default: deleteMyData } = await import('../../api/delete-my-data.js');
const { default: account } = await import('../../api/account.js');
const mkRes = () => ({ statusCode: 200, headers: {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, end(b) { this.body = b; return this; }, setHeader(k, v) { this.headers[k] = v; } });
let ip = 0;
const del = async body => { const res = mkRes(); await quiet(() => deleteMyData({ method: 'POST', body, headers: { 'x-forwarded-for': `10.7.0.${++ip}` } }, res)); return res; };
async function deleteAccount(email) { await del({ step: 'request', email }); return del({ step: 'confirm', email, code: '123456' }); }
let k = 0; const fresh = () => `person${++k}@example.org`;

test('V3 account + ACTIVE subscription: refused, and the account is left completely untouched', async () => {
  reset();
  const email = fresh(); const u = user(email);
  db.tokens.push({ email, expires_at: Date.now() + 30 * 864e5 });
  db.profiles.push({ user_id: u.id, kind: 'premium' }); db.consents.push({ user_id: u.id, kind: 'terms' });
  const r = await deleteAccount(email);
  assert.equal(r.statusCode, 409); assert.equal(r.body.error, 'active_subscription');
  assert.equal(auth.deleted.includes(u.id), false, 'the account (Auth user) is NOT deleted');
  assert.equal(db.profiles.length, 1); assert.equal(db.consents.length, 1); assert.equal(db.tokens.length, 1);
});

test('legacy buyer without a V3 account + active subscription: unchanged GDPR-002 behaviour (temporary user removed)', async () => {
  reset();
  const email = fresh(); const u = user(email);
  db.tokens.push({ email, expires_at: null });
  const r = await deleteAccount(email);
  assert.equal(r.statusCode, 409);
  assert.ok(auth.deleted.includes(u.id), 'the confirmation-only user goes, as before');
});

test('Pro account, no active subscription: files deleted FIRST, then data, then the account', async () => {
  reset();
  const email = fresh(); const u = user(email);
  const paths = [`${u.id}/a.pdf`, `${u.id}/b.png`];
  paths.forEach(p => objects.add(p));
  db.profiles.push({ user_id: u.id, kind: 'pro' });
  db.pro_documents.push(...paths.map(p => ({ user_id: u.id, object_path: p })));
  db.tokens.push({ email, expires_at: Date.now() - 864e5 });
  const r = await deleteAccount(email);
  assert.equal(r.statusCode, 200); assert.deepEqual(r.body, { deleted: true });
  assert.equal(objects.size, 0, 'both files removed from Storage');
  assert.ok(order.indexOf('storage.remove') < order.indexOf('delete tokens') && order.indexOf('delete tokens') < order.indexOf('auth.deleteUser'), order.join(' → '));
  assert.equal(db.profiles.length + db.pro_documents.length + db.tokens.length, 0);
});

// V3-P3B (D-PRO-9, 6A): a Pro row belongs to the account (tokens.user_id) and
// may still carry an earlier address of it: it counts and goes with the account.
test('Pro rows owned by the account under an earlier address: an active one blocks, an ended one is deleted', async () => {
  reset();
  const email = fresh(); const u = user(email);
  db.profiles.push({ user_id: u.id, kind: 'pro' });
  db.tokens.push({ email: 'old-address@example.org', user_id: u.id, tier: 'pro', expires_at: Date.now() + 30 * 864e5 },
                 { email: 'someone@else.org', tier: 'pro', expires_at: Date.now() + 30 * 864e5 });
  let r = await deleteAccount(email);
  assert.equal(r.statusCode, 409); assert.equal(r.body.error, 'active_subscription');
  assert.equal(auth.deleted.includes(u.id), false);
  db.tokens[0].expires_at = Date.now() - 864e5;
  r = await deleteAccount(email);
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.deepEqual(db.tokens.map(t => t.email), ['someone@else.org'], 'her rows gone, nobody else\'s touched');
  assert.ok(auth.deleted.includes(u.id));
});

test('review 22.12.2026: another account\'s Pro row under my address is not mine: not counted, not deleted', async () => {
  reset();
  const email = fresh(); const u = user(email);
  db.profiles.push({ user_id: u.id, kind: 'premium' });
  const otherPro = crypto.randomUUID();
  db.tokens.push({ email, user_id: otherPro, tier: 'pro', expires_at: Date.now() + 30 * 864e5, stripe_customer_id: 'cus_other', stripe_subscription_id: 'sub_other' },
                 { email, tier: 'premium', expires_at: Date.now() - 864e5 });
  const r = await deleteAccount(email);
  assert.equal(r.statusCode, 200, 'the other account\'s active Pro does not block (and is never cancelled: no Stripe call needed)');
  assert.deepEqual(db.tokens.map(t => t.user_id), [otherPro], 'only my rows deleted');
});

test('review 22.12.2026: the account itself could not be deleted → 503, never "deleted" (the professional\'s collaborations would stay open)', async () => {
  reset();
  const email = fresh(); const u = user(email);
  db.profiles.push({ user_id: u.id, kind: 'pro' });
  fail.authDelete = true;
  const r = await deleteAccount(email);
  assert.equal(r.statusCode, 503); assert.equal(r.body.error, 'deletion_unavailable');
  assert.equal(auth.deleted.includes(u.id), false);
  fail.authDelete = false;
  assert.equal((await deleteAccount(email)).statusCode, 200, 'repeating it works');
});

test('Storage down: 503 and NOTHING deleted (the request can simply be repeated)', async () => {
  reset();
  const email = fresh(); const u = user(email);
  db.profiles.push({ user_id: u.id, kind: 'pro' }); db.pro_documents.push({ user_id: u.id, object_path: `${u.id}/a.pdf` });
  db.tokens.push({ email, expires_at: Date.now() - 864e5 });
  fail.storage = true;
  const r = await deleteAccount(email);
  assert.equal(r.statusCode, 503); assert.equal(r.body.error, 'deletion_unavailable');
  assert.equal(db.tokens.length, 1); assert.equal(db.profiles.length, 1); assert.equal(auth.deleted.includes(u.id), false);
});

test('before the V3 migrations (tables missing): deletion works exactly as before', async () => {
  reset();
  fail.profiles = '42P01'; fail.pro_documents = 'PGRST205';
  const email = fresh(); const u = user(email);
  db.tokens.push({ email, expires_at: Date.now() - 864e5 });
  const r = await deleteAccount(email);
  assert.equal(r.statusCode, 200); assert.ok(auth.deleted.includes(u.id)); assert.equal(db.tokens.length, 0);
});

test('an unexpected database error while checking for an account never deletes it', async () => {
  reset();
  fail.profiles = 'XX000';
  const email = fresh(); const u = user(email);
  db.tokens.push({ email, expires_at: Date.now() + 864e5 });
  assert.equal((await deleteAccount(email)).statusCode, 409);
  assert.equal(auth.deleted.includes(u.id), false, 'unsure → keep the user');
});

test('export: everything of THIS account, nothing of anyone else, no internal ids or admin emails', async () => {
  reset();
  const email = fresh(); const u = user(email); const other = user(fresh());
  db.profiles.push({ user_id: u.id, kind: 'pro', display_name: 'Ana', onboarding_step: 5, onboarding_done: true }, { user_id: other.id, kind: 'premium', display_name: 'Other' });
  db.professional_profiles.push({ user_id: u.id, status: 'verified', profession: 'dietitian', full_name: 'Ana Pop' });
  db.consents.push({ user_id: u.id, kind: 'terms', text_version: '2026-12', granted_at: '2026-12-12' }, { user_id: other.id, kind: 'terms' });
  db.pro_documents.push({ user_id: u.id, original_name: 'atestat.pdf', mime: 'application/pdf', size_bytes: 10, created_at: '2026-12-12' });
  db.tokens.push({ email, tier: 'pro', expires_at: 1 }, { email: 'someone@else.org', tier: 'premium', expires_at: 2 },
    { email, tier: 'pro', expires_at: 3, user_id: other.id });   // V3-P3B: another account's Pro row under this address is not in the export
  db.pro_reviews.push({ user_id: u.id, action: 'verify', reason: null, created_at: '2026-12-12' });
  db.sync_plan.push({ user_id: u.id, slots: { d1l: { en: 'Sarmale' } }, saved_at: 1, updated_at: '2026-12-13' }, { user_id: other.id, slots: { d1l: { en: 'OtherPlan' } } });
  db.sync_weeks.push({ user_id: u.id, week: '2026-12-07', slots: {}, removed: false }, { user_id: u.id, week: '2026-11-30', slots: {}, removed: true });
  db.sync_items.push({ user_id: u.id, kind: 'fav', item: 'en:tacos', val: 'v', active: true }, { user_id: u.id, kind: 'pantry', item: 'salt', val: '', active: true },
    { user_id: u.id, kind: 'taste', item: '7', val: 'like', active: false }, { user_id: other.id, kind: 'fav', item: 'en:OtherFav', val: 'v', active: true });
  // sign in through the real code flow to get a session token
  const { default: verifyAccess } = await import('../../api/verify-access.js');
  const va = async b => { const res = mkRes(); await quiet(() => verifyAccess({ method: 'POST', body: b, headers: { 'x-forwarded-for': `10.8.0.${++ip}` } }, res)); return res; };
  await va({ step: 'request', email, purpose: 'account' });
  const tok = (await va({ step: 'confirm', email, code: '123456' })).body.session.access_token;
  const res = mkRes();
  await quiet(() => account({ method: 'POST', body: { action: 'export' }, headers: { authorization: `Bearer ${tok}` } }, res));
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  const x = res.body;
  assert.equal(x.format, 'meal-planner-account-export'); assert.equal(x.account.email, email);
  assert.equal(x.profile.display_name, 'Ana'); assert.equal('user_id' in x.profile, false);
  assert.equal(x.professional_profile.full_name, 'Ana Pop');
  assert.equal(x.consents.length, 1); assert.equal(x.purchases.length, 1); assert.equal(x.purchases[0].tier, 'pro');
  assert.deepEqual(x.pro_documents.map(d => d.original_name), ['atestat.pdf']);
  assert.equal(x.pro_verification_history.length, 1);
  // V3-D3: the synced planner data, only live rows, only this account
  assert.equal(x.synced_planner.current_plan.slots.d1l.en, 'Sarmale');
  assert.deepEqual(x.synced_planner.history_weeks.map(w => w.week), ['2026-12-07']);
  assert.deepEqual(x.synced_planner.favorites.map(i => i.item), ['en:tacos']);
  assert.deepEqual(x.synced_planner.pantry.map(i => i.item), ['salt']);
  assert.deepEqual(x.synced_planner.likes_dislikes, []);
  const s = JSON.stringify(x);
  assert.doesNotMatch(s, /Other|someone@else|admin_email|object_path/);
  // V3-F3 not installed (PostgREST: PGRST202): the export still works, with no collaborations
  assert.deepEqual(x.professional_collaborations, { as_client: [], as_professional: [] });
});

test('export with V3-F3 installed: the collaborations come from pc_export (read-only, the caller\'s own session); a database error fails closed', async () => {
  reset();
  const email = fresh(); user(email);
  const seen = [];
  const sample = { as_client: [{ professional: { full_name: 'Maria Popescu' }, published_plans: [{ week: '2026-12-14' }], access_log: [{ what: 'card' }] }], as_professional: [] };
  rpcs.pc_export = h => { seen.push(h.get('authorization')); return sample; };
  const { default: verifyAccess } = await import('../../api/verify-access.js');
  const va = async b => { const res = mkRes(); await quiet(() => verifyAccess({ method: 'POST', body: b, headers: { 'x-forwarded-for': `10.9.0.${++ip}` } }, res)); return res; };
  await va({ step: 'request', email, purpose: 'account' });
  const tok = (await va({ step: 'confirm', email, code: '123456' })).body.session.access_token;
  const res = mkRes();
  await quiet(() => account({ method: 'POST', body: { action: 'export' }, headers: { authorization: `Bearer ${tok}` } }, res));
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.professional_collaborations, sample);
  assert.deepEqual(seen, [`Bearer ${tok}`], 'called once, as the user (never with the service key)');
  rpcs.pc_export = () => { throw new Error('boom'); };
  const bad = mkRes();
  await quiet(() => account({ method: 'POST', body: { action: 'export' }, headers: { authorization: `Bearer ${tok}` } }, bad));
  assert.equal(bad.statusCode, 503, 'an incomplete export is never returned as complete');
});
