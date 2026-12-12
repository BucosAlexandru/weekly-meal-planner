// V3-C1 — the database decides who sees what (spec V3 §2.1 rule 4, CA-1.8).
// Runs the STAGED migration docs/autonomous/reports/staged/V3-C1/02-migration.sql
// (and its rollback) on an in-memory PostgreSQL (PGlite, dev dependency) with a
// minimal stand-in for Supabase's auth schema and roles. No network, no
// Supabase project touched. The same rules must be re-checked on the Preview
// project after the owner applies the migration (03-postcheck-readonly.sql).
//   node --test tests/account/rls.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const ROOT = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, ROOT), 'utf8');
const MIGRATION = read('docs/autonomous/reports/staged/V3-C1/02-migration.sql');
const ROLLBACK = read('docs/autonomous/reports/staged/V3-C1/04-rollback.sql');

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

// Supabase stand-in: roles, auth.users, auth.uid()/auth.role() from the JWT
// claims setting (same mechanism PostgREST uses), and today's `tokens`.
const SUPABASE_STUB = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claims', true)::json->>'sub', '')::uuid $$;
create function auth.role() returns text language sql stable as
  $$ select current_setting('request.jwt.claims', true)::json->>'role' $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
create table public.tokens (id bigint generated always as identity primary key, email text, expires_at bigint, token text);
alter table public.tokens enable row level security;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
insert into auth.users values ('${A}', 'a@example.org'), ('${B}', 'b@example.org');
insert into public.tokens (email, expires_at) values ('a@example.org', null), ('a@example.org', 1700000000);
`;

async function freshDb() {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  await db.exec(MIGRATION);
  return db;
}

// Run `sql` as a given Supabase role/user inside a transaction (like PostgREST).
async function as(db, who, sql, params = []) {
  const claims = who === 'anon' ? { role: 'anon' } : who === 'service' ? { role: 'service_role' } : { sub: who, role: 'authenticated' };
  const role = who === 'anon' ? 'anon' : who === 'service' ? 'service_role' : 'authenticated';
  return db.transaction(async tx => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    await tx.exec(`set local role ${role}`);
    return tx.query(sql, params);
  });
}
const rejects = (p, re) => assert.rejects(p, re);

test('migration is idempotent and the rollback restores the original schema', async () => {
  const db = await freshDb();
  await db.exec(MIGRATION); // second run: no error
  const t = await db.query(`select count(*)::int n from pg_tables where schemaname='public' and rowsecurity
    and tablename in ('profiles','professional_profiles','consents','subscriptions')`);
  assert.equal(t.rows[0].n, 4, 'all 4 new tables have RLS enabled');
  const tier = await db.query(`select tier, count(*)::int n from public.tokens group by tier`);
  assert.deepEqual(tier.rows, [{ tier: 'premium', n: 2 }], 'existing purchases default to premium');
  await db.exec(ROLLBACK);
  const left = await db.query(`select count(*)::int n from pg_tables where schemaname='public'
    and tablename in ('profiles','professional_profiles','consents','subscriptions')`);
  assert.equal(left.rows[0].n, 0);
  const cols = await db.query(`select column_name from information_schema.columns where table_name='tokens' order by ordinal_position`);
  assert.deepEqual(cols.rows.map(r => r.column_name), ['id', 'email', 'expires_at', 'token']);
  const rows = await db.query(`select count(*)::int n from public.tokens`);
  assert.equal(rows.rows[0].n, 2, 'rollback never touches purchase rows');
});

test('profiles: A reads/writes only A; B sees nothing of A; anon sees nothing', async () => {
  const db = await freshDb();
  await as(db, A, `insert into public.profiles (user_id, kind) values ($1, 'premium')`, [A]);
  await rejects(as(db, A, `insert into public.profiles (user_id, kind) values ($1, 'premium')`, [B]), /row-level security/);
  assert.equal((await as(db, A, `select * from public.profiles`)).rows.length, 1);
  assert.equal((await as(db, B, `select * from public.profiles`)).rows.length, 0);
  const upd = await as(db, B, `update public.profiles set display_name='hacked' where user_id=$1 returning 1`, [A]);
  assert.equal(upd.rows.length, 0, 'B cannot update A');
  const del = await as(db, A, `delete from public.profiles where user_id=$1 returning 1`, [A]);
  assert.equal(del.rows.length, 0, 'no direct delete, even of your own row (account deletion goes through the API)');
  await rejects(as(db, 'anon', `select * from public.profiles`), /permission denied/);
  await rejects(as(db, A, `update public.profiles set user_id=$1 where user_id=$2`, [B, A]), /row-level security/);
});

test('profiles: database checks reject impossible values', async () => {
  const db = await freshDb();
  await rejects(as(db, A, `insert into public.profiles (user_id, kind) values ($1, 'admin')`, [A]), /check constraint/);
  await as(db, A, `insert into public.profiles (user_id, kind) values ($1, 'premium')`, [A]);
  await rejects(as(db, A, `update public.profiles set goals='{save,quick,kids}' where user_id=$1`, [A]), /check constraint/);
  await rejects(as(db, A, `update public.profiles set lang='xx' where user_id=$1`, [A]), /check constraint/);
  await rejects(as(db, A, `update public.profiles set adults=0 where user_id=$1`, [A]), /check constraint/);
});

test('professional_profiles: a Pro can submit but never verify itself', async () => {
  const db = await freshDb();
  await rejects(as(db, A, `insert into public.professional_profiles (user_id, status) values ($1, 'verified')`, [A]), /admin-only/);
  await as(db, A, `insert into public.professional_profiles (user_id) values ($1)`, [A]);
  // incomplete submission refused by the database itself
  await rejects(as(db, A, `update public.professional_profiles set status='pending' where user_id=$1`, [A]), /check constraint/);
  await as(db, A, `update public.professional_profiles set profession='dietitian', full_name='Ana Pop', declaration_at=now() where user_id=$1`, [A]);
  await rejects(as(db, A, `update public.professional_profiles set status='pending' where user_id=$1`, [A]), /pro_dietitian_regno/);
  await as(db, A, `update public.professional_profiles set registration_no='CDR-123', status='pending' where user_id=$1`, [A]);
  await rejects(as(db, A, `update public.professional_profiles set status='verified' where user_id=$1`, [A]), /only the administrator/);
  await rejects(as(db, A, `update public.professional_profiles set verified_at=now() where user_id=$1`, [A]), /admin-only/);
  // the administrator (service role) verifies
  await as(db, 'service', `update public.professional_profiles set status='verified', verified_by='owner', verified_at=now() where user_id=$1`, [A]);
  // changing professional data of a verified profile sends it back to verification
  const r = await as(db, A, `update public.professional_profiles set registration_no='CDR-999' where user_id=$1 returning status, verified_at`, [A]);
  assert.deepEqual(r.rows, [{ status: 'pending', verified_at: null }]);
  // practice data alone does not
  await as(db, 'service', `update public.professional_profiles set status='verified', verified_by='owner', verified_at=now() where user_id=$1`, [A]);
  const r2 = await as(db, A, `update public.professional_profiles set practice_name='Cabinet' where user_id=$1 returning status`, [A]);
  assert.deepEqual(r2.rows, [{ status: 'verified' }]);
  // B sees nothing of A
  assert.equal((await as(db, B, `select * from public.professional_profiles`)).rows.length, 0);
});

test('professional_profiles: a rejected Pro corrects, then resubmits explicitly', async () => {
  const db = await freshDb();
  await as(db, A, `insert into public.professional_profiles (user_id, profession, full_name, declaration_at, status) values ($1, 'trainer', 'Ion', now(), 'pending')`, [A]);
  await as(db, 'service', `update public.professional_profiles set status='rejected', rejection_reason='document illegible' where user_id=$1`, [A]);
  const r = await as(db, A, `update public.professional_profiles set full_name='Ion Pop' where user_id=$1 returning status`, [A]);
  assert.deepEqual(r.rows, [{ status: 'rejected' }], 'editing alone does not resubmit');
  await rejects(as(db, A, `update public.professional_profiles set rejection_reason=null where user_id=$1`, [A]), /admin-only/);
  const r2 = await as(db, A, `update public.professional_profiles set status='pending' where user_id=$1 returning status`, [A]);
  assert.deepEqual(r2.rows, [{ status: 'pending' }]);
});

test('consents: append-only for the owner; only withdrawal, once', async () => {
  const db = await freshDb();
  const ins = await as(db, A, `insert into public.consents (user_id, kind, text_version) values ($1, 'terms', '2026-12') returning id`, [A]);
  const id = ins.rows[0].id;
  await rejects(as(db, A, `insert into public.consents (user_id, kind, text_version) values ($1, 'terms', '2026-12')`, [B]), /row-level security/);
  await rejects(as(db, A, `update public.consents set text_version='9999' where id=$1`, [id]), /can only be withdrawn/);
  assert.equal((await as(db, B, `update public.consents set withdrawn_at=now() where id=$1 returning 1`, [id])).rows.length, 0, 'B cannot withdraw A');
  await as(db, A, `update public.consents set withdrawn_at=now() where id=$1`, [id]);
  await rejects(as(db, A, `update public.consents set withdrawn_at=now() where id=$1`, [id]), /can only be withdrawn/);
  await rejects(as(db, A, `insert into public.consents (user_id, kind, text_version, withdrawn_at) values ($1, 'privacy', '1', now())`, [A]), /row-level security/);
});

test('subscriptions: users read their own, only the server writes', async () => {
  const db = await freshDb();
  await rejects(as(db, A, `insert into public.subscriptions (user_id, tier) values ($1, 'pro')`, [A]), /row-level security/);
  await as(db, 'service', `insert into public.subscriptions (user_id, tier, token_email) values ($1, 'premium', 'a@example.org')`, [A]);
  assert.equal((await as(db, A, `select * from public.subscriptions`)).rows.length, 1);
  assert.equal((await as(db, B, `select * from public.subscriptions`)).rows.length, 0);
  assert.equal((await as(db, A, `update public.subscriptions set tier='pro' returning 1`)).rows.length, 0, 'no user update');
});

test('deleting the auth user removes all of their rows (account deletion)', async () => {
  const db = await freshDb();
  await as(db, A, `insert into public.profiles (user_id, kind) values ($1, 'pro')`, [A]);
  await as(db, A, `insert into public.professional_profiles (user_id) values ($1)`, [A]);
  await as(db, A, `insert into public.consents (user_id, kind, text_version) values ($1, 'terms', '1')`, [A]);
  await as(db, 'service', `insert into public.subscriptions (user_id, tier) values ($1, 'pro')`, [A]);
  await db.query(`delete from auth.users where id=$1`, [A]);
  for (const t of ['profiles', 'professional_profiles', 'consents', 'subscriptions']) {
    const n = await db.query(`select count(*)::int n from public.${t}`);
    assert.equal(n.rows[0].n, 0, t);
  }
});
