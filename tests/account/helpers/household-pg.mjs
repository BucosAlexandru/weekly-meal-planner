// Test helper (not a test file): an in-memory PostgreSQL (PGlite) with a
// minimal stand-in for Supabase's auth schema and roles, the STAGED
// migrations V3-C1 + V3-E1 applied, and the two things api/household.js needs
// from Supabase (getUser, rpc as the user / as the server) implemented on it.
// Used by tests/account/household-api.test.mjs and by the local test server,
// so the page is exercised against the real database rules. No network.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

const ROOT = new URL('../../../', import.meta.url);
// (line endings normalised: a Windows checkout may have CRLF)
const read = p => fs.readFileSync(new URL(p, ROOT), 'utf8').replace(/\r\n/g, '\n');

export const STUB = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claims', true)::json->>'sub', '')::uuid $$;
create function auth.role() returns text language sql stable as
  $$ select current_setting('request.jwt.claims', true)::json->>'role' $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
create table public.tokens (id bigint generated always as identity primary key, email text, expires_at bigint, token text,
  subscription_status text, current_period_start timestamptz, current_period_end timestamptz, cancel_at_period_end boolean, canceled_at timestamptz);
alter table public.tokens enable row level security;
grant usage on schema public to anon, authenticated, service_role;
grant all on public.tokens to service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated;
`;

// argument types for named-notation calls (jsonb and arrays need a cast)
// per-function casts where a name means different types (p_id: list item number vs import uuid)
const FN_CASTS = { sync_undo_import: { p_id: 'uuid' }, pc_set_training: { p_days: 'int[]' }, pc_accept: { p_granted: 'text[]' }, pc_cat_kitchen_save: { p_id: 'uuid' }, pc_cat_kitchen_archive: { p_id: 'uuid' }, pc_cat_kitchen_history: { p_id: 'uuid' } };
const CASTS = { p_requested: 'text[]', p_diets: 'text[]', p_meals: 'jsonb', p_link: 'uuid', p_plan: 'jsonb', p_weeks: 'jsonb', p_since: 'bigint', p_import: 'boolean', p_slots: 'jsonb', p_items: 'jsonb', p_candidates: 'text[]', p_labels: 'text[]', p_week: 'date', p_closes_at: 'timestamptz', p_user: 'uuid', p_invite: 'uuid', p_filter: 'jsonb', p_checks: 'jsonb', p: 'jsonb', p_version: 'integer', p_seq: 'bigint', p_rows: 'jsonb', p_base: 'integer', p_content: 'jsonb', p_goals: 'jsonb', p_avoid: 'jsonb' };

export async function householdDb() {
  const db = new PGlite();
  await db.exec(STUB);
  await db.exec(read('docs/autonomous/reports/staged/V3-C1/02-migration.sql'));
  await db.exec(read('docs/autonomous/reports/staged/V3-E1/02-migration.sql'));
  return db;
}

/** V3-C1 + V3-D3 (+ V3-E1 when `household` is true), for the sync API tests and the local server. */
export async function syncDb({ household = false } = {}) {
  const db = new PGlite();
  await db.exec(STUB);
  await db.exec(read('docs/autonomous/reports/staged/V3-C1/02-migration.sql'));
  if (household) await db.exec(read('docs/autonomous/reports/staged/V3-E1/02-migration.sql'));
  await db.exec(read('docs/autonomous/reports/staged/V3-D3/02-migration.sql'));
  return db;
}

/**
 * V3-C1 + V3-F1 + V3-F2 + V3-F3: a professional's clients (plan phase F,
 * packages F2–F5), for tests/account/pro-clients-*.test.mjs and the local
 * test server. Storage gets a one-table stand-in (V3-F2 creates a bucket row).
 * `occupations`: also V3-P2 (several verified occupations per professional).
 * `lapse`: also V3-P2 + V3-P3 (D-PRO-9: collaborations when Pro access ends).
 * `identity`: also V3-P3B (Pro access owned by the account; a deleted professional's
 * collaborations close instead of taking the client's data with them).
 * `paidBase`: also V3-P3C (the 60 days count from the end of the last PAID period).
 * `pastDueCap`: also V3-P3D (a Pro row with a payment outstanding gives access at most 30 days past its paid end).
 * `catalog`: everything above + V3-CAT1 (the professional catalogue), switched on in a 'test' environment.
 * `kitchen`: also V3-CAT2 (own meals, templates, recipes and ingredients; goals and allergens per client).
 */
export async function proDb({ occupations = false, lapse = false, identity = false, paidBase = false, pastDueCap = false, catalog = false, kitchen = false } = {}) {
  catalog = catalog || kitchen;
  pastDueCap = pastDueCap || catalog;
  paidBase = paidBase || pastDueCap;
  identity = identity || paidBase;
  const db = new PGlite();
  await db.exec(STUB);
  await db.exec(`create schema storage; create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);`);
  for (const f of ['V3-C1', 'V3-F1', 'V3-F2', 'V3-F3', ...(occupations || lapse || identity ? ['V3-P2'] : []), ...(lapse || identity ? ['V3-P3'] : []), ...(identity ? ['V3-P3B'] : []), ...(paidBase ? ['V3-P3C'] : []), ...(pastDueCap ? ['V3-P3D'] : []), ...(catalog ? ['V3-CAT1'] : []), ...(kitchen ? ['V3-CAT2'] : [])]) await db.exec(read(`docs/autonomous/reports/staged/${f}/02-migration.sql`));
  if (catalog) await db.exec(`update public.pro_catalog_settings set environment = 'test', enabled = true`);
  return db;
}

/**
 * A professional, as the owner's admin panel leaves them: profile submitted and
 * verified (status set by the server, as api/admin-pro.js does), Pro paid.
 * Options: status, reverifyBy (ISO), paidUntil (null = not paid, 0 = lifetime, ms).
 */
export async function addPro(db, email, { profession = 'dietitian', name = 'Maria Popescu', status = 'verified', reverifyBy = null, paidUntil = 0, docs = 1 } = {}) {
  const id = await addUser(db, email);
  await db.query(`insert into public.profiles (user_id, kind, display_name, onboarding_done) values ($1, 'pro', $2, true)`, [id, name]);
  await db.transaction(async tx => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: 'service_role' })]);
    await tx.exec('set local role service_role');
    await tx.query(`insert into public.professional_profiles (user_id, profession, full_name, organization, registration_no, city, practice_name, declaration_at, status, verified_by, verified_at, reverify_by)
                    values ($1, $2, $3, 'Colegiul Dieteticienilor din România', $4, 'Iași', 'Cabinet Nutriție Popescu', now(), $5, $6, $7, $8)`,
    [id, profession, name, profession === 'dietitian' ? 'D-1234' : null, status, status === 'verified' ? 'owner@example.org' : null,
      status === 'verified' ? '2026-12-08T10:00:00Z' : null, reverifyBy]);
    for (let i = 0; i < docs; i++) {
      await tx.query(`insert into public.pro_documents (user_id, object_path, original_name, mime, size_bytes) values ($1, $2, 'atestat.pdf', 'application/pdf', 1000)`,
        [id, `${id}/${crypto.randomUUID()}.pdf`]);
    }
  });
  if (paidUntil !== null) {
    // V3-P3B: Pro access belongs to the account (tokens.user_id), as the webhook writes it
    const owner = (await db.query(`select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tokens' and column_name = 'user_id'`)).rows.length;
    if (owner) await db.query(`insert into public.tokens (email, expires_at, tier, user_id) values ($1, $2, 'pro', $3)`, [email, paidUntil === 0 ? null : paidUntil, id]);
    else await db.query(`insert into public.tokens (email, expires_at, tier) values ($1, $2, 'pro')`, [email, paidUntil === 0 ? null : paidUntil]);
  }
  return id;
}

/** Add a user; returns its id. `premiumUntil`: null = none, 0 = lifetime, ms = until. */
export async function addUser(db, email, { premiumUntil = null } = {}) {
  const id = crypto.randomUUID();
  await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, email.toLowerCase()]);
  if (premiumUntil !== null) await db.query(`insert into public.tokens (email, expires_at) values ($1, $2)`, [email, premiumUntil === 0 ? null : premiumUntil]);
  return id;
}

/**
 * deps for createHandler(): sessions = Map(access token → user id).
 * rpc(token, fn, args): runs `select public.fn(p => $n…)` as that user (RLS and
 * auth.uid() as in PostgREST), or as service_role when token is null.
 */
export function pgDeps(db, sessions) {
  return {
    async getUser(token) { const id = sessions.get(token); return id ? { id } : null; },
    async rpc(token, fn, args) {
      if (!/^(hh|sync|pc)_[a-z_]+$/.test(fn)) throw new Error('unexpected function ' + fn);
      const uid = token ? sessions.get(token) : null;
      if (token && !uid) return { data: null, error: { code: 'PGRST301', message: 'JWT expired' } };
      const keys = Object.keys(args);
      const casts = { ...CASTS, ...(FN_CASTS[fn] || {}) };
      const params = keys.map(k => (casts[k] === 'jsonb' && args[k] !== null ? JSON.stringify(args[k]) : args[k]));
      const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}${casts[k] ? '::' + casts[k] : ''}`).join(', ')}) as r`;
      try {
        const rows = await db.transaction(async tx => {
          const claims = uid ? { sub: uid, role: 'authenticated' } : { role: 'service_role' };
          await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
          await tx.exec(`set local role ${uid ? 'authenticated' : 'service_role'}`);
          return (await tx.query(sql, params)).rows;
        });
        let data = rows[0]?.r ?? null;
        if (typeof data === 'bigint') data = Number(data);
        return { data, error: null };
      } catch (e) {
        return { data: null, error: { code: e.code, message: e.message } };
      }
    },
  };
}
