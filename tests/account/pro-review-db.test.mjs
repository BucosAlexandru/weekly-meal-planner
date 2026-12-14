// V3-F1 — Pro verification audit log, on real PostgreSQL in memory (PGlite).
// Runs the staged V3-C1 and V3-F1 migrations; no Supabase project touched.
//   node --test tests/account/pro-review-db.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const read = p => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const C1 = read('docs/autonomous/reports/staged/V3-C1/02-migration.sql');
const F1 = read('docs/autonomous/reports/staged/V3-F1/02-migration.sql');
const F1_ROLLBACK = read('docs/autonomous/reports/staged/V3-F1/04-rollback.sql');
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const STUB = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claims', true)::json->>'sub', '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select current_setting('request.jwt.claims', true)::json->>'role' $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
create table public.tokens (id bigint generated always as identity primary key, email text, expires_at bigint);
grant usage on schema public to anon, authenticated, service_role;
-- like the preview project (API auto-grant OFF): no default privileges; tokens readable by the server only
grant all on public.tokens to service_role;
insert into auth.users values ('${A}', 'a@example.org'), ('${B}', 'b@example.org');`;

async function fresh() {
  const db = new PGlite();
  await db.exec(STUB); await db.exec(C1); await db.exec(F1);
  for (const [id, status] of [[A, 'pending'], [B, 'verified']]) {
    // fixtures written as the server (the guard trigger refuses 'verified' from anyone else)
    await as(db, 'service', `insert into public.professional_profiles (user_id, profession, full_name, declaration_at, status) values ($1, 'trainer', 'X', now(), $2)`, [id, status]);
  }
  return db;
}
async function as(db, who, sql, params = []) {
  const claims = who === 'service' ? { role: 'service_role' } : who === 'anon' ? { role: 'anon' } : { sub: who, role: 'authenticated' };
  const role = who === 'service' ? 'service_role' : who === 'anon' ? 'anon' : 'authenticated';
  return db.transaction(async tx => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    await tx.exec(`set local role ${role}`);
    return tx.query(sql, params);
  });
}
const review = (db, who, id, action, reason = null) =>
  as(db, who, `select public.v3_pro_review($1, $2, $3, 'owner@example.org', now() + interval '12 months') as r`, [id, action, reason]);

test('verify: status + audit row written together; reverify date set', async () => {
  const db = await fresh();
  const r = await review(db, 'service', A, 'verify');
  assert.equal(r.rows[0].r, 'verified');
  const p = await db.query(`select status, verified_by, reverify_by > now() + interval '11 months' as later from public.professional_profiles where user_id = $1`, [A]);
  assert.deepEqual(p.rows[0], { status: 'verified', verified_by: 'owner@example.org', later: true });
  const log = await db.query(`select action, reason, admin_email from public.pro_reviews where user_id = $1`, [A]);
  assert.deepEqual(log.rows, [{ action: 'verify', reason: null, admin_email: 'owner@example.org' }]);
});

test('a second decision on the same request changes nothing and logs nothing', async () => {
  const db = await fresh();
  await review(db, 'service', A, 'verify');
  assert.equal((await review(db, 'service', A, 'reject', 'too late')).rows[0].r, 'status_changed');
  assert.equal((await db.query(`select count(*)::int n from public.pro_reviews`)).rows[0].n, 1);
  assert.equal((await db.query(`select status from public.professional_profiles where user_id=$1`, [A])).rows[0].status, 'verified');
});

test('reject and revoke need a reason; the reason reaches the Pro', async () => {
  const db = await fresh();
  await assert.rejects(review(db, 'service', A, 'reject', null), /pro_reviews_reason_required/);
  assert.equal((await db.query(`select status from public.professional_profiles where user_id=$1`, [A])).rows[0].status, 'pending', 'rolled back together');
  assert.equal((await review(db, 'service', A, 'reject', 'Document illegible')).rows[0].r, 'rejected');
  assert.equal((await db.query(`select rejection_reason from public.professional_profiles where user_id=$1`, [A])).rows[0].rejection_reason, 'Document illegible');
  assert.equal((await review(db, 'service', B, 'revoke', 'Licence expired')).rows[0].r, 'rejected');
  assert.equal((await review(db, 'service', A, 'revoke', 'x x x')).rows[0].r, 'status_changed', 'revoke only from verified');
});

test('users cannot call the review function nor read or write the audit log', async () => {
  const db = await fresh();
  await assert.rejects(review(db, A, A, 'verify'), /permission denied/);
  await assert.rejects(review(db, 'anon', A, 'verify'), /permission denied/);
  await review(db, 'service', A, 'verify');
  await assert.rejects(as(db, A, `select * from public.pro_reviews`), /permission denied/);
  await assert.rejects(as(db, A, `insert into public.pro_reviews (user_id, action, admin_email) values ($1, 'verify', 'me@x.y')`, [A]), /permission denied/);
});

test('the audit log is append-only, even for the server; account deletion still removes it', async () => {
  const db = await fresh();
  await review(db, 'service', A, 'verify');
  // refused twice over: no UPDATE/DELETE privilege for the server, and the append-only trigger
  await assert.rejects(as(db, 'service', `update public.pro_reviews set reason = 'edited'`), /append-only|permission denied/);
  await assert.rejects(as(db, 'service', `delete from public.pro_reviews`), /append-only|permission denied/);
  await assert.rejects(db.query(`update public.pro_reviews set reason = 'edited'`), /append-only/, 'even the table owner hits the trigger');
  await db.query(`delete from auth.users where id = $1`, [A]);
  assert.equal((await db.query(`select count(*)::int n from public.pro_reviews`)).rows[0].n, 0, 'GDPR erasure cascades');
});

test('rollback removes V3-F1 and leaves V3-C1 intact', async () => {
  const db = await fresh();
  await db.exec(F1_ROLLBACK);
  const t = await db.query(`select tablename from pg_tables where schemaname='public' and tablename in ('pro_reviews','professional_profiles') order by 1`);
  assert.deepEqual(t.rows.map(r => r.tablename), ['professional_profiles']);
  await db.exec(F1); // and re-applies cleanly
});
