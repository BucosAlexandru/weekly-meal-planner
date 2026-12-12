// V3-F2 — Pro documents API (api/pro-documents.js). Offline: Supabase Auth,
// PostgREST and Storage behind a fetch stub limited to 127.0.0.1; files are
// in-memory byte arrays. The database rules are tested on PostgreSQL in
// tests/account/pro-documents-db.test.mjs.
//   node --test tests/account/pro-documents.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

const ENV = { SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: 'offline-test-placeholder', MP_FEATURES: 'accounts,pro' };
const U1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', U2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const sessions = new Map([['at1', { id: U1, email: 'pro1@example.org' }], ['at2', { id: U2, email: 'pro2@example.org' }]]);
const db = { profiles: [], professional_profiles: [], pro_documents: [] };
const objects = new Map(); // path → Uint8Array
const storageCalls = [];
let nextId = 1;
const json = (s, b, h = {}) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json', ...h } });

globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.origin !== 'http://127.0.0.1:9') throw new Error('blocked non-local fetch ' + u.origin);
  const h = new Headers(init.headers);
  const method = (init.method || 'GET').toUpperCase();
  if (u.pathname === '/auth/v1/user') {
    const s = sessions.get((h.get('authorization') || '').replace(/^Bearer /, ''));
    return s ? json(200, { ...s, aud: 'authenticated' }) : json(401, {});
  }
  if (u.pathname.startsWith('/storage/v1/')) {
    storageCalls.push(`${method} ${u.pathname}`);
    const m = /\/object\/upload\/sign\/pro-documents\/(.+)$/.exec(u.pathname);
    if (m && method === 'POST') return json(200, { url: `/object/upload/sign/pro-documents/${m[1]}?token=tok-${m[1].length}` });
    const d = /\/object\/(?:authenticated\/)?pro-documents\/(.+)$/.exec(u.pathname);
    if (d && method === 'GET') {
      const bytes = objects.get(decodeURIComponent(d[1]));
      return bytes ? new Response(bytes, { status: 200, headers: { 'content-type': 'application/octet-stream' } }) : json(400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
    }
    if (u.pathname.endsWith('/object/pro-documents') && method === 'DELETE') {
      const { prefixes } = JSON.parse(init.body); prefixes.forEach(p => objects.delete(p));
      return json(200, prefixes.map(name => ({ name })));
    }
    return json(404, { message: 'fake storage: ' + u.pathname });
  }
  const table = u.pathname.split('/').pop();
  const rows = db[table];
  const filters = [...u.searchParams.entries()].filter(([k]) => !['select', 'order', 'limit'].includes(k));
  const match = r => filters.every(([k, v]) => v.startsWith('eq.') && String(r[k]) === v.slice(3));
  if (method === 'GET') {
    const out = rows.filter(match);
    if ((h.get('accept') || '').includes('vnd.pgrst.object')) return out.length ? json(200, out[0]) : json(406, { code: 'PGRST116' });
    return json(200, out);
  }
  if (method === 'POST') {
    const b = JSON.parse(init.body);
    if (rows.some(r => r.object_path === b.object_path)) return json(409, { code: '23505', message: 'dup' });
    rows.push({ id: nextId++, created_at: new Date().toISOString(), ...b }); return json(201, []);
  }
  if (method === 'DELETE') { for (const r of rows.filter(match)) rows.splice(rows.indexOf(r), 1); return json(200, []); }
  return json(400, {});
};

const { createProDocuments, signatureOk, cleanName, MAX_BYTES } = await import('../../api/pro-documents.js');
const PDF = new TextEncoder().encode('%PDF-1.7\n%real pdf bytes');
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const EXE = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03]); // "MZ…" — a Windows program
let n = 0;
const uuid = () => `${String(++n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const quiet = async fn => { const e = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = e; } };
const mkRes = () => ({ statusCode: 200, headers: {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, setHeader(k, v) { this.headers[k] = v; } });
async function call(token, method = 'POST', body, env = ENV) {
  const res = mkRes();
  await quiet(() => createProDocuments({ env, uuid })({ method, body, headers: token ? { authorization: `Bearer ${token}` } : {} }, res));
  return res;
}
function reset(status = 'draft') {
  db.profiles = [{ user_id: U1, kind: 'pro' }, { user_id: U2, kind: 'pro' }];
  db.professional_profiles = [{ user_id: U1, status }, { user_id: U2, status: 'draft' }];
  db.pro_documents = []; objects.clear();
}
async function upload(token, uid, bytes, { mime = 'application/pdf', name = 'atestat.pdf' } = {}) {
  const r1 = await call(token, 'POST', { action: 'upload_url', mime, size: bytes.length, name });
  if (r1.statusCode !== 200) return r1;
  assert.ok(r1.body.path.startsWith(`${uid}/`), 'server-chosen path in the caller’s folder');
  assert.match(r1.body.signedUrl, /^http:\/\/127\.0\.0\.1:9\/storage\/v1\/object\/upload\/sign\/pro-documents\//);
  objects.set(r1.body.path, bytes); // what the browser PUTs
  return call(token, 'POST', { action: 'register', path: r1.body.path, name });
}

test('file signatures and names', () => {
  assert.ok(signatureOk('pdf', PDF)); assert.ok(signatureOk('jpg', JPG)); assert.ok(signatureOk('png', PNG));
  assert.ok(!signatureOk('pdf', EXE)); assert.ok(!signatureOk('jpg', PDF)); assert.ok(!signatureOk('png', JPG)); assert.ok(!signatureOk('gif', PNG));
  assert.equal(cleanName('C:\\Users\\x\\atestat <final>.pdf'), 'atestat final.pdf', 'folder dropped, markup characters removed');
  assert.equal(cleanName('/home/x/"cert"\u0007.png'), 'cert.png');
  assert.equal(cleanName(''), 'document');
  assert.equal(cleanName('a'.repeat(300)).length, 120);
});

test('switch off → 404; no session → 401; a Premium account → 403', async () => {
  reset();
  assert.equal((await call('at1', 'GET', undefined, { ...ENV, MP_FEATURES: 'accounts' })).statusCode, 404);
  assert.equal((await call(null, 'GET')).statusCode, 401);
  db.profiles[0].kind = 'premium';
  assert.equal((await call('at1', 'GET')).body.error, 'not_pro');
});

test('happy path: PDF, JPG and PNG are accepted after the server checks the real bytes', async () => {
  reset();
  for (const [bytes, mime, name] of [[PDF, 'application/pdf', 'atestat.pdf'], [JPG, 'image/jpeg', 'diploma.jpg'], [PNG, 'image/png', 'certificat.png']]) {
    const r = await upload('at1', U1, bytes, { mime, name });
    assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  }
  const list = (await call('at1', 'GET')).body;
  assert.deepEqual(list.documents.map(d => [d.name, d.mime, d.size]), [['atestat.pdf', 'application/pdf', PDF.length], ['diploma.jpg', 'image/jpeg', JPG.length], ['certificat.png', 'image/png', PNG.length]]);
  assert.equal(JSON.stringify(list).includes('storage'), false, 'the list never contains URLs or paths');
});

test('a program renamed to .pdf is refused and deleted; nothing is recorded', async () => {
  reset();
  const r = await upload('at1', U1, EXE, { name: 'atestat.pdf' });
  assert.equal(r.statusCode, 400); assert.equal(r.body.error, 'bad_file');
  assert.equal(objects.size, 0, 'the uploaded object was removed');
  assert.equal(db.pro_documents.length, 0);
});

test('type, size and count limits', async () => {
  reset();
  assert.equal((await call('at1', 'POST', { action: 'upload_url', mime: 'image/gif', size: 10 })).body.error, 'bad_type');
  assert.equal((await call('at1', 'POST', { action: 'upload_url', mime: 'application/pdf', size: MAX_BYTES + 1 })).body.error, 'too_big');
  assert.equal((await call('at1', 'POST', { action: 'upload_url', mime: 'application/pdf', size: 0 })).body.error, 'bad_size');
  for (let i = 0; i < 5; i++) assert.equal((await upload('at1', U1, PDF)).statusCode, 200);
  assert.equal((await call('at1', 'POST', { action: 'upload_url', mime: 'application/pdf', size: 10 })).body.error, 'too_many');
});

test('nobody can register a file in someone else’s folder or an invented path', async () => {
  reset();
  const theirs = await call('at2', 'POST', { action: 'upload_url', mime: 'application/pdf', size: PDF.length });
  objects.set(theirs.body.path, PDF);
  assert.equal((await call('at1', 'POST', { action: 'register', path: theirs.body.path })).body.error, 'bad_path');
  for (const path of ['../x.pdf', `${U1}/../../${U2}/a.pdf`, `${U1}/not-a-uuid.pdf`, `${U1}/00000001-0000-4000-8000-000000000000.exe`]) {
    assert.equal((await call('at1', 'POST', { action: 'register', path })).body.error, 'bad_path', path);
  }
  assert.equal((await call('at1', 'POST', { action: 'register', path: `${U1}/00000099-0000-4000-8000-000000000000.pdf` })).body.error, 'not_uploaded');
  assert.equal(db.pro_documents.length, 0);
});

test('documents are frozen while the owner reviews (pending) and after verification', async () => {
  for (const status of ['pending', 'verified']) {
    reset(status);
    assert.equal((await call('at1', 'POST', { action: 'upload_url', mime: 'application/pdf', size: 10 })).body.error, 'locked', status);
    assert.equal((await call('at1', 'POST', { action: 'delete', id: 1 })).body.error, 'locked', status);
  }
  reset('rejected');
  assert.equal((await upload('at1', U1, PDF)).statusCode, 200, 'a rejected Pro can correct the documents');
});

test('delete: own document only; the file is removed from storage too', async () => {
  reset();
  await upload('at1', U1, PDF); await upload('at2', U2, PDF);
  const mine = db.pro_documents.find(d => d.user_id === U1), theirs = db.pro_documents.find(d => d.user_id === U2);
  assert.equal((await call('at1', 'POST', { action: 'delete', id: theirs.id })).body.error, 'not_found');
  const r = await call('at1', 'POST', { action: 'delete', id: mine.id });
  assert.equal(r.statusCode, 200); assert.deepEqual(r.body.documents, []);
  assert.equal(objects.has(mine.object_path), false); assert.equal(objects.has(theirs.object_path), true);
});
