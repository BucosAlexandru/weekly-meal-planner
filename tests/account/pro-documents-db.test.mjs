// V3-F2 — Pro documents index + private bucket, on PostgreSQL in memory (PGlite)
// with a stand-in for Supabase's auth and storage schemas.
//   node --test tests/account/pro-documents-db.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const read = p => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const C1 = read('docs/autonomous/reports/staged/V3-C1/02-migration.sql');
const F2 = read('docs/autonomous/reports/staged/V3-F2/02-migration.sql');
const F2_ROLLBACK = read('docs/autonomous/reports/staged/V3-F2/04-rollback.sql');
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const STUB = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create schema storage;
create table auth.users (id uuid primary key, email text);
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claims', true)::json->>'sub', '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select current_setting('request.jwt.claims', true)::json->>'role' $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
create table public.tokens (id bigint generated always as identity primary key, email text, expires_at bigint);
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
insert into auth.users values ('${A}', 'a@example.org'), ('${B}', 'b@example.org');`;

async function fresh() { const db = new PGlite(); await db.exec(STUB); await db.exec(C1); await db.exec(F2); return db; }
async function as(db, who, sql, params = []) {
  const claims = who === 'service' ? { role: 'service_role' } : who === 'anon' ? { role: 'anon' } : { sub: who, role: 'authenticated' };
  const role = who === 'service' ? 'service_role' : who === 'anon' ? 'anon' : 'authenticated';
  return db.transaction(async tx => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    await tx.exec(`set local role ${role}`);
    return tx.query(sql, params);
  });
}
const doc = (uid, n, ext = 'pdf') => `${uid}/${String(n).padStart(8, '0')}-0000-4000-8000-000000000000.${ext}`;
const ins = (db, who, uid, path, mime = 'application/pdf') =>
  as(db, who, `insert into public.pro_documents (user_id, object_path, original_name, mime, size_bytes) values ($1, $2, 'x.pdf', $3, 100)`, [uid, path, mime]);

test('the bucket is private, 10 MB, PDF/JPEG/PNG only; re-running keeps it private', async () => {
  const db = await fresh();
  await db.query(`update storage.buckets set public = true where id = 'pro-documents'`);
  await db.exec(F2);
  const b = await db.query(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'pro-documents'`);
  assert.deepEqual(b.rows[0], { public: false, file_size_limit: 10485760, allowed_mime_types: ['application/pdf', 'image/jpeg', 'image/png'] });
});

test('only the server writes; a professional sees only their own list', async () => {
  const db = await fresh();
  await assert.rejects(ins(db, A, A, doc(A, 1)), /row-level security|permission denied/);
  await ins(db, 'service', A, doc(A, 1)); await ins(db, 'service', B, doc(B, 2));
  assert.equal((await as(db, A, `select * from public.pro_documents`)).rows.length, 1);
  assert.equal((await as(db, B, `select object_path from public.pro_documents`)).rows[0].object_path, doc(B, 2));
  assert.equal((await as(db, A, `delete from public.pro_documents returning 1`)).rows.length, 0, 'no user delete');
  await assert.rejects(as(db, 'anon', `select * from public.pro_documents`), /permission denied/);
});

test('a row can never point outside its owner’s folder, nor at another file type', async () => {
  const db = await fresh();
  await assert.rejects(ins(db, 'service', A, doc(B, 1)), /pro_documents_own_folder/);
  await assert.rejects(ins(db, 'service', A, `${A}/../x.pdf`), /check constraint/);
  await assert.rejects(ins(db, 'service', A, doc(A, 1, 'exe')), /check constraint/);
  await assert.rejects(ins(db, 'service', A, doc(A, 1), 'image/gif'), /check constraint/);
});

test('at most 5 documents per professional (database limit, in addition to the API)', async () => {
  const db = await fresh();
  for (let i = 1; i <= 5; i++) await ins(db, 'service', A, doc(A, i));
  await assert.rejects(ins(db, 'service', A, doc(A, 6)), /at most 5 documents/);
  await ins(db, 'service', B, doc(B, 7)); // other people are not affected
});

test('account deletion removes the index rows; rollback removes table and bucket', async () => {
  const db = await fresh();
  await ins(db, 'service', A, doc(A, 1));
  await db.query(`delete from auth.users where id = $1`, [A]);
  assert.equal((await db.query(`select count(*)::int n from public.pro_documents`)).rows[0].n, 0);
  await db.exec(F2_ROLLBACK);
  assert.equal((await db.query(`select count(*)::int n from storage.buckets where id = 'pro-documents'`)).rows[0].n, 0);
  assert.equal((await db.query(`select count(*)::int n from pg_tables where tablename = 'pro_documents'`)).rows[0].n, 0);
  assert.equal((await db.query(`select count(*)::int n from pg_tables where tablename = 'professional_profiles'`)).rows[0].n, 1, 'V3-C1 intact');
});
