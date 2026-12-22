// V3-E1 — the household rules live in the database (plan phase E, tests in
// "Teste noi": expired / reused / other-email invitations, a removed member
// sees nothing, two members ticking the same item at once, RLS).
// Runs the STAGED migrations V3-C1 + V3-E1 (and the E1 rollback) on an
// in-memory PostgreSQL (PGlite) with a minimal stand-in for Supabase's auth
// schema and roles. No network, no Supabase project touched.
//   node --test tests/account/household-db.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const ROOT = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, ROOT), 'utf8');
const C1 = read('docs/autonomous/reports/staged/V3-C1/02-migration.sql');
const E1 = read('docs/autonomous/reports/staged/V3-E1/02-migration.sql');
const E1_ROLLBACK = read('docs/autonomous/reports/staged/V3-E1/04-rollback.sql');

// Mihai (admin, Premium), Ana, Elena, Dan (another household), Ion (no household)
const MI = '11111111-1111-4111-8111-111111111111';
const AN = '22222222-2222-4222-8222-222222222222';
const EL = '33333333-3333-4333-8333-333333333333';
const DA = '44444444-4444-4444-8444-444444444444';
const IO = '55555555-5555-4555-8555-555555555555';
const h = n => String(n).repeat(64).slice(0, 64);           // a fake SHA-256 (hex)

const STUB = `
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
grant all on public.tokens to service_role;
-- like Supabase: new functions are executable by everyone unless revoked
alter default privileges in schema public grant execute on functions to anon, authenticated;
insert into auth.users values ('${MI}', 'mihai@example.org'), ('${AN}', 'ana@example.org'), ('${EL}', 'elena@example.org'),
                              ('${DA}', 'dan@example.org'), ('${IO}', 'ion@example.org');
-- Mihai: lifetime Premium (mixed-case email in tokens, as old rows have); Dan: Premium in ms; Ana: expired (seconds)
insert into public.tokens (email, expires_at) values ('Mihai@Example.org ', null), ('dan@example.org', 4102444800000), ('ana@example.org', 1700000000);
`;

async function freshDb() {
  const db = new PGlite();
  await db.exec(STUB);
  await db.exec(C1);
  await db.exec(E1);
  return db;
}
async function as(db, who, sql, params = []) {
  const claims = who === 'anon' ? { role: 'anon' } : who === 'service' ? { role: 'service_role' } : { sub: who, role: 'authenticated' };
  const role = who === 'anon' ? 'anon' : who === 'service' ? 'service_role' : 'authenticated';
  return db.transaction(async tx => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    await tx.exec(`set local role ${role}`);
    return tx.query(sql, params);
  });
}
const one = async (db, who, sql, params) => (await as(db, who, sql, params)).rows[0];
const hhErr = code => new RegExp(`hh:${code}\\b`);
// Weeks relative to the day the tests run (UTC, like current_date in the
// database), so the calendar rules hold on any date: a vote closes on its
// week's Friday 20:00 Bucharest, plans only for weeks from 13 days back to 70 ahead.
const DAY = 86400e3;
const isoDay = t => new Date(t).toISOString().slice(0, 10);
const TODAY = Date.parse(isoDay(Date.now()));
const THIS_MONDAY = TODAY - ((new Date(TODAY).getUTCDay() + 6) % 7) * DAY;
const WEEK = isoDay(THIS_MONDAY + 7 * DAY);        // next week: its Friday 20:00 is always ahead
const WEEK_AFTER = isoDay(THIS_MONDAY + 14 * DAY);
const WEEK_PAST = isoDay(THIS_MONDAY - 7 * DAY);    // last week: its Friday 20:00 has passed
const NOT_MONDAY = isoDay(THIS_MONDAY + 8 * DAY);
// Friday 20:00 in Bucharest of the week that starts on the given Monday, in ms
function fridayEvening(monday) {
  const friday = isoDay(Date.parse(monday) + 4 * DAY);
  const off = new Intl.DateTimeFormat('en', { timeZone: 'Europe/Bucharest', timeZoneName: 'longOffset' })
    .formatToParts(new Date(friday + 'T18:00:00Z')).find(x => x.type === 'timeZoneName').value.replace('GMT', '');
  return Date.parse(friday + 'T20:00:00' + off);
}
const state = async (db, who, week = WEEK) => (await one(db, who, `select public.hh_state($1::date) s`, [week])).s;

// Mihai creates "Familia N." and Ana joins with an email invitation.
async function family(db) {
  await as(db, MI, `select public.hh_create('Familia N.', 'Mihai', 2)`);
  await as(db, MI, `select public.hh_invite('ana@example.org', $1, 7)`, [h('a')]);
  await as(db, AN, `select public.hh_accept($1, 'Ana')`, [h('a')]);
}

test('migration is idempotent; the rollback removes exactly what it added', async () => {
  const db = await freshDb();
  await db.exec(E1);
  const t = await db.query(`select count(*)::int n from pg_tables where schemaname='public' and rowsecurity and tablename like 'household%'`);
  assert.equal(t.rows[0].n, 7, 'all 7 tables have RLS');
  await db.exec(E1_ROLLBACK);
  const left = await db.query(`select count(*)::int n from pg_tables where schemaname='public' and tablename like 'household%'`);
  assert.equal(left.rows[0].n, 0);
  const fns = await db.query(`select count(*)::int n from pg_proc where pronamespace='public'::regnamespace and proname like 'hh\\_%'`);
  assert.equal(fns.rows[0].n, 0);
  const rows = await db.query(`select count(*)::int n from public.tokens`);
  assert.equal(rows.rows[0].n, 3, 'purchases untouched');
  assert.equal((await db.query(`select to_regclass('public.profiles') r`)).rows[0].r, 'profiles', 'V3-C1 untouched');
  await db.exec(E1); // and it can be applied again after a rollback
});

test('privileges: anon has nothing; users only read, never write directly; the preview is server-only', async () => {
  const db = await freshDb();
  await family(db);
  await assert.rejects(as(db, 'anon', `select * from public.households`), /permission denied/);
  await assert.rejects(as(db, 'anon', `select public.hh_state('${WEEK}')`), /permission denied/);
  await assert.rejects(as(db, MI, `insert into public.household_list (household_id, label) select id, 'x' from public.households`), /permission denied/);
  await assert.rejects(as(db, MI, `update public.households set name='x'`), /permission denied/);
  await assert.rejects(as(db, MI, `delete from public.household_members`), /permission denied/);
  await assert.rejects(as(db, MI, `select public.hh_invite_preview($1)`, [h('a')]), /permission denied/);
  await assert.rejects(as(db, MI, `select public.hh_finalize(gen_random_uuid(), '${WEEK}')`), /permission denied/);
  const p = await one(db, 'service', `select public.hh_invite_preview($1) p`, [h('a')]);
  assert.deepEqual(p.p, { status: 'used', household_name: 'Familia N.', inviter: 'Mihai', for_email: true });
});

test('create: Premium needed; one household per person; database checks', async () => {
  const db = await freshDb();
  await assert.rejects(as(db, AN, `select public.hh_create('Casa', 'Ana', 0)`), hhErr('premium_needed'), 'expired Premium');
  await assert.rejects(as(db, IO, `select public.hh_create('Casa', 'Ion', 0)`), hhErr('premium_needed'), 'never paid');
  await assert.rejects(as(db, MI, `select public.hh_create('', 'Mihai', 0)`), /check constraint/);
  await assert.rejects(as(db, MI, `select public.hh_create('Casa', 'Mihai', 13)`), /check constraint/);
  await as(db, MI, `select public.hh_create('Familia N.', 'Mihai', 2)`);
  await assert.rejects(as(db, MI, `select public.hh_create('Alta', 'Mihai', 0)`), hhErr('already_in_household'));
  const s = await state(db, MI);
  assert.equal(s.household.name, 'Familia N.');
  assert.equal(s.household.my_role, 'admin');
  assert.equal(s.household.active, true);
  assert.equal(s.household.children, 2);
  assert.deepEqual(s.members.map(m => m.display_name), ['Mihai']);
  assert.deepEqual((await state(db, IO)), { household: null }, 'no household: nothing, no error');
});

test('invitations: email-bound, single use, expiry, revocation, other email, other household', async () => {
  const db = await freshDb();
  await as(db, MI, `select public.hh_create('Familia N.', 'Mihai', 0)`);
  await as(db, DA, `select public.hh_create('Casa D.', 'Dan', 0)`);
  await assert.rejects(as(db, AN, `select public.hh_invite(null, $1, 7)`, [h('z')]), hhErr('no_household'));
  await as(db, MI, `select public.hh_invite('Ana@Example.org', $1, 7)`, [h('a')]);
  // sent to someone else: Ion cannot use Ana's invitation
  await assert.rejects(as(db, IO, `select public.hh_accept($1, 'Ion')`, [h('a')]), hhErr('invite_other_email'));
  await assert.rejects(as(db, AN, `select public.hh_accept($1, 'Ana')`, [h('f')]), hhErr('invite_unknown'));
  await as(db, AN, `select public.hh_accept($1, 'Ana')`, [h('a')]);
  // double click: same answer, no error, no second row
  await as(db, AN, `select public.hh_accept($1, 'Ana')`, [h('a')]);
  // reused by someone else
  await assert.rejects(as(db, IO, `select public.hh_accept($1, 'Ion')`, [h('a')]), hhErr('invite_used'));
  // a link without email: anyone, once
  await as(db, MI, `select public.hh_invite(null, $1, 7)`, [h('b')]);
  await assert.rejects(as(db, DA, `select public.hh_accept($1, 'Dan')`, [h('b')]), hhErr('already_in_household'));
  await as(db, IO, `select public.hh_accept($1, 'Ion')`, [h('b')]);
  await assert.rejects(as(db, EL, `select public.hh_accept($1, 'Elena')`, [h('b')]), hhErr('invite_used'));
  // expired
  await as(db, MI, `select public.hh_invite('elena@example.org', $1, 1)`, [h('c')]);
  await db.query(`update public.household_invites set expires_at = now() - interval '1 minute' where token_hash = $1`, [h('c')]);
  await assert.rejects(as(db, EL, `select public.hh_accept($1, 'Elena')`, [h('c')]), hhErr('invite_expired'));
  // revoked; and a new invitation for the same email replaces the open one
  await as(db, MI, `select public.hh_invite('elena@example.org', $1, 7)`, [h('d')]);
  await as(db, MI, `select public.hh_invite('elena@example.org', $1, 7)`, [h('e')]);
  await assert.rejects(as(db, EL, `select public.hh_accept($1, 'Elena')`, [h('d')]), hhErr('invite_revoked'));
  const inv = (await state(db, MI)).invites;
  assert.equal(inv.length, 1, 'only the newest open invitation is listed');
  await as(db, MI, `select public.hh_revoke($1)`, [inv[0].id]);
  await assert.rejects(as(db, EL, `select public.hh_accept($1, 'Elena')`, [h('e')]), hhErr('invite_revoked'));
  // only administrators invite, and only for their own household
  await assert.rejects(as(db, AN, `select public.hh_invite('x@example.org', $1, 7)`, [h('9')]), hhErr('admin_only'));
  await assert.rejects(as(db, DA, `select public.hh_revoke($1)`, [inv[0].id]), hhErr('not_found'));
  await assert.rejects(as(db, MI, `select public.hh_invite('ana@example.org', $1, 7)`, [h('8')]), hhErr('already_member'));
  await assert.rejects(as(db, MI, `select public.hh_invite(null, 'not-a-hash', 7)`), /check constraint/);
  await assert.rejects(as(db, MI, `select public.hh_invite(null, $1, 30)`, [h('7')]), hhErr('invalid_field'));
  // members never see invitations (emails stay with the administrators)
  assert.deepEqual((await state(db, AN)).invites, []);
  assert.equal((await as(db, AN, `select * from public.household_invites`)).rows.length, 0);
});

test('isolation: other households and removed members see nothing', async () => {
  const db = await freshDb();
  await family(db);
  await as(db, DA, `select public.hh_create('Casa D.', 'Dan', 0)`);
  await as(db, MI, `select public.hh_list_add('Cartofi', '3 kg', 'Legume')`);
  for (const t of ['households', 'household_members', 'household_slots', 'household_list', 'household_polls', 'household_votes']) {
    const dan = await as(db, DA, `select * from public.${t} where household_id is distinct from public.hh_my_household()`.replace('household_id', t === 'households' ? 'id' : 'household_id'));
    assert.equal(dan.rows.length, 0, `Dan reads nothing of Mihai's ${t}`);
  }
  assert.equal((await as(db, IO, `select * from public.household_list`)).rows.length, 0);
  assert.equal((await as(db, AN, `select * from public.household_list`)).rows.length, 1, 'Ana reads her household');
  // Mihai removes Ana: from then on she sees nothing and can change nothing
  await as(db, MI, `select public.hh_remove($1)`, [AN]);
  assert.deepEqual(await state(db, AN), { household: null });
  assert.equal((await as(db, AN, `select * from public.household_list`)).rows.length, 0);
  assert.equal((await as(db, AN, `select * from public.household_members`)).rows.length, 0);
  await assert.rejects(as(db, AN, `select public.hh_list_add('x', null, null)`), hhErr('no_household'));
  await assert.rejects(as(db, AN, `select public.hh_accept($1, 'Ana')`, [h('a')]), hhErr('invite_used'), 'the old link does not bring her back');
  // Dan cannot remove Mihai's members
  await assert.rejects(as(db, DA, `select public.hh_remove($1)`, [MI]), hhErr('not_found'));
});

test('roles: last administrator protected; leaving; empty household deleted; account deletion', async () => {
  const db = await freshDb();
  await family(db);
  await assert.rejects(as(db, MI, `select public.hh_leave()`), hhErr('last_admin'));
  await assert.rejects(as(db, MI, `select public.hh_set_role($1, 'member')`, [MI]), hhErr('last_admin'));
  await assert.rejects(as(db, AN, `select public.hh_set_role($1, 'admin')`, [AN]), hhErr('admin_only'));
  await assert.rejects(as(db, MI, `select public.hh_remove($1)`, [MI]), hhErr('use_leave'));
  await as(db, MI, `select public.hh_set_role($1, 'admin')`, [AN]);
  await as(db, MI, `select public.hh_leave()`);
  let s = await state(db, AN);
  assert.deepEqual(s.members.map(m => [m.display_name, m.role]), [['Ana', 'admin']]);
  assert.equal(s.household.active, false, 'Ana has no Premium of her own: the household is read-only now');
  await assert.rejects(as(db, AN, `select public.hh_list_add('x', null, null)`), hhErr('premium_needed'));
  // a member can always leave, even without Premium; the last one out deletes the household
  await as(db, AN, `select public.hh_leave()`);
  assert.equal((await db.query(`select count(*)::int n from public.households`)).rows[0].n, 0);
  // account deletion of the only admin: the longest-standing member becomes admin
  await family(db);
  await as(db, MI, `select public.hh_invite('elena@example.org', $1, 7)`, [h('c')]);
  // Elena would need Premium to... no: accepting needs the HOUSEHOLD to be active, not her
  await as(db, EL, `select public.hh_accept($1, 'Elena')`, [h('c')]);
  await as(db, AN, `select public.hh_set_cook('${WEEK}', 'd1c', $1)`, [AN]);
  await db.query(`delete from auth.users where id = $1`, [MI]);
  s = await state(db, AN);
  assert.deepEqual(s.members.map(m => [m.display_name, m.role]), [['Ana', 'admin'], ['Elena', 'member']]);
});

test('shared plan: set, keep cook and presence, validation, portions inputs', async () => {
  const db = await freshDb();
  await family(db);
  const W = WEEK;
  await as(db, AN, `select public.hh_set_plan($1, $2)`, [W, JSON.stringify({ d1l: { ref: '12', label: 'Minestrone' }, d3c: { ref: '40', label: 'Gnocchi' } })]);
  await as(db, MI, `select public.hh_set_cook($1, 'd3c', $2)`, [W, AN]);       // admin assigns Ana
  await as(db, MI, `select public.hh_set_present($1, 'd3c', $2, false)`, [W, MI]);
  await as(db, MI, `select public.hh_set_present($1, 'd3c', $2, false)`, [W, MI]); // twice: once in the list
  // replacing the recipe keeps who cooks and who is away
  await as(db, MI, `select public.hh_set_plan($1, $2)`, [W, JSON.stringify({ d3c: { ref: '41', label: 'Gnocchi cu sos' } })]);
  let s = await state(db, AN, W);
  const d3c = s.slots.find(x => x.slot === 'd3c');
  assert.deepEqual([d3c.recipe_ref, d3c.label, d3c.cook_id, d3c.absent], ['41', 'Gnocchi cu sos', AN, [MI]]);
  assert.equal(s.slots.find(x => x.slot === 'd1l').recipe_ref, '12');
  // a member takes a meal for themself, gives it up; cannot assign or mark others
  await as(db, AN, `select public.hh_set_cook($1, 'd1l', $2)`, [W, AN]);
  await as(db, AN, `select public.hh_set_cook($1, 'd1l', null)`, [W]);
  await assert.rejects(as(db, AN, `select public.hh_set_cook($1, 'd1l', $2)`, [W, MI]), hhErr('admin_only'));
  await as(db, AN, `select public.hh_set_cook($1, 'd3c', null)`, [W]);         // she gives up the meal she was given
  await as(db, MI, `select public.hh_set_cook($1, 'd3c', $2)`, [W, MI]);
  await assert.rejects(as(db, AN, `select public.hh_set_cook($1, 'd3c', null)`, [W]), hhErr('admin_only'), 'not someone else\'s meal');
  await assert.rejects(as(db, AN, `select public.hh_set_cook($1, 'd3c', $2)`, [W, AN]), hhErr('admin_only'), 'a member does not take a meal someone else cooks');
  await assert.rejects(as(db, AN, `select public.hh_set_present($1, 'd3c', $2, true)`, [W, MI]), hhErr('admin_only'));
  await assert.rejects(as(db, AN, `select public.hh_set_cook($1, 'd3c', $2)`, [W, DA]), hhErr('not_found'), 'only members cook');
  await as(db, AN, `select public.hh_set_present($1, 'd3c', $2, false)`, [W, AN]);
  await as(db, MI, `select public.hh_set_present($1, 'd3c', $2, true)`, [W, MI]);
  s = await state(db, MI, W);
  assert.deepEqual(s.slots.find(x => x.slot === 'd3c').absent, [AN]);
  // clearing a meal keeps the row (cook and presence)
  await as(db, MI, `select public.hh_set_plan($1, $2)`, [W, JSON.stringify({ d3c: null })]);
  s = await state(db, MI, W);
  assert.deepEqual([s.slots.find(x => x.slot === 'd3c').recipe_ref, s.slots.find(x => x.slot === 'd3c').cook_id], [null, MI]);
  // validation
  for (const bad of [{ d8l: { ref: '1' } }, { d1x: { ref: '1' } }, { d1l: 'x' }, { d1l: {} }, []]) {
    await assert.rejects(as(db, MI, `select public.hh_set_plan($1, $2)`, [W, JSON.stringify(bad)]), hhErr('invalid_field'), JSON.stringify(bad));
  }
  await assert.rejects(as(db, MI, `select public.hh_set_plan('${NOT_MONDAY}', '{}')`), hhErr('invalid_week'), 'not a Monday');
  await assert.rejects(as(db, MI, `select public.hh_set_plan($1, $2)`, [W, JSON.stringify({ d1l: { ref: 'x'.repeat(65) } })]), /check constraint/);
  await assert.rejects(as(db, MI, `select public.hh_set_present($1, 'd9c', $2, true)`, [W, MI]), hhErr('invalid_field'));
});

test('shared list: add, tick by two people at once, untick, remove, clear, from plan, limits', async () => {
  const db = await freshDb();
  await family(db);
  const id = (await one(db, AN, `select public.hh_list_add('Cartofi', '3 kg', 'Legume') id`)).id;
  // Ana and Mihai tick the same item "at the same time": both ask for ticked; it stays ticked, Ana keeps the credit
  const a = (await one(db, AN, `select public.hh_list_check($1, true) r`, [id])).r;
  const m = (await one(db, MI, `select public.hh_list_check($1, true) r`, [id])).r;
  assert.equal(a.checked, true); assert.equal(m.checked, true);
  assert.equal(m.checked_by, AN, 'second tick does not steal the credit');
  // the list keeps one row, ticked once
  let s = await state(db, MI);
  assert.deepEqual(s.list.map(l => [l.label, l.checked, l.checked_by]), [['Cartofi', true, AN]]);
  const u = (await one(db, MI, `select public.hh_list_check($1, false) r`, [id])).r;
  assert.deepEqual([u.checked, u.checked_by], [false, null]);
  // from the plan: replaces unbought plan items, keeps bought and hand-added ones
  await as(db, MI, `select public.hh_list_from_plan($1)`, [JSON.stringify([{ label: 'Roșii', qty: '2 conserve', aisle: 'Conserve' }, { label: 'Kale', qty: '300 g' }])]);
  const tomato = (await state(db, MI)).list.find(l => l.label === 'Roșii').id;
  await as(db, AN, `select public.hh_list_check($1, true)`, [tomato]);
  const n = (await one(db, MI, `select public.hh_list_from_plan($1) n`, [JSON.stringify([{ label: 'Roșii', qty: '2 conserve' }, { label: 'Gnocchi', qty: '500 g' }])])).n;
  assert.equal(n, 1, 'the bought tomatoes are not added again');
  s = await state(db, MI);
  assert.deepEqual(s.list.map(l => [l.label, l.source, l.checked]).sort(), [['Cartofi', 'manual', false], ['Gnocchi', 'plan', false], ['Roșii', 'plan', true]]);
  assert.equal((await one(db, MI, `select public.hh_list_clear_checked() n`)).n, 1);
  await as(db, AN, `select public.hh_list_remove($1)`, [id]);
  await assert.rejects(as(db, AN, `select public.hh_list_remove($1)`, [id]), hhErr('not_found'));
  // someone else's item: not found (no leak whether it exists)
  await as(db, DA, `select public.hh_create('Casa D.', 'Dan', 0)`);
  const dans = (await one(db, DA, `select public.hh_list_add('Lapte', null, null) id`)).id;
  await assert.rejects(as(db, MI, `select public.hh_list_check($1, true)`, [dans]), hhErr('not_found'));
  await assert.rejects(as(db, MI, `select public.hh_list_remove($1)`, [dans]), hhErr('not_found'));
  await assert.rejects(as(db, MI, `select public.hh_list_add('', null, null)`), /check constraint/);
  await assert.rejects(as(db, MI, `select public.hh_list_add($1, null, null)`, ['x'.repeat(81)]), /check constraint/);
  await assert.rejects(as(db, MI, `select public.hh_list_from_plan($1)`, [JSON.stringify(Array.from({ length: 201 }, (_, i) => ({ label: 'p' + i })))]), hhErr('invalid_field'));
  await as(db, MI, `select public.hh_list_from_plan($1)`, [JSON.stringify(Array.from({ length: 200 }, (_, i) => ({ label: 'p' + i })))]);
  const have = (await state(db, MI)).list.length;
  assert.equal(have, 200);
  for (let i = have; i < 300; i++) await as(db, MI, `select public.hh_list_add($1, null, null)`, ['m' + i]);
  await assert.rejects(as(db, MI, `select public.hh_list_add('one more', null, null)`), hhErr('list_full'));
});

test('two real sessions tick the same item concurrently: one row, ticked, no error', async () => {
  const db = await freshDb();
  await family(db);
  const id = (await one(db, AN, `select public.hh_list_add('Mușchi de porc', '1,2 kg', null) id`)).id;
  const results = await Promise.all([
    one(db, AN, `select public.hh_list_check($1, true) r`, [id]),
    one(db, MI, `select public.hh_list_check($1, true) r`, [id]),
  ]);
  assert.ok(results.every(r => r.r.checked === true));
  assert.equal(results[0].r.checked_by, results[1].r.checked_by, 'both see the same person credited');
  const rows = await db.query(`select count(*)::int n from public.household_list where id = $1 and checked`, [id]);
  assert.equal(rows.rows[0].n, 1);
});

test('vote for Saturday: start, vote, change vote, close on time, winner into the plan', async () => {
  const db = await freshDb();
  await family(db);
  const W = WEEK;
  const closes = new Date(Date.now() + 3600e3).toISOString();
  // a week whose Friday 20:00 has passed cannot get a vote
  await assert.rejects(as(db, AN, `select public.hh_poll_start('${WEEK_PAST}', $1, $2, $3)`, [['12', '40'], ['A', 'B'], closes]), hhErr('invalid_week'));
  await assert.rejects(as(db, AN, `select public.hh_poll_start($1, $2, $3, $4)`, [W, ['12', '12'], ['A', 'B'], closes]), hhErr('invalid_field'), 'duplicate candidates');
  await assert.rejects(as(db, AN, `select public.hh_poll_start($1, $2, $3, $4)`, [W, ['12'], ['A'], closes]), hhErr('invalid_field'), 'one candidate');
  await assert.rejects(as(db, AN, `select public.hh_poll_start($1, $2, $3, $4)`, [W, ['1', '2', '3', '4', '5', '6'], ['a', 'b', 'c', 'd', 'e', 'f'], closes]), hhErr('invalid_field'), 'six candidates');
  await assert.rejects(as(db, AN, `select public.hh_poll_start($1, $2, $3, $4)`, [W, ['12', '40'], ['A'], closes]), /hh:invalid_field|household_polls_labels/);
  // the caller asks for "in one hour" (a member shortening the vote): the database keeps Friday 20:00
  await as(db, MI, `select public.hh_poll_start($1, $2, $3, $4)`, [W, ['12', '40', '7'], ['Mușchi la cuptor', 'Ciorbă rădăuțeană', 'Mămăligă'], closes]);
  const c = (await db.query('select closes_at from public.household_polls')).rows[0].closes_at;
  assert.equal(new Date(c).getTime(), fridayEvening(W), 'always Friday 20:00 Bucharest');
  await assert.rejects(as(db, MI, `select public.hh_poll_start($1, $2, $3, $4)`, [W, ['1', '2'], ['a', 'b'], closes]), hhErr('poll_exists'));
  await as(db, MI, `select public.hh_vote($1, '40')`, [W]);
  await as(db, MI, `select public.hh_vote($1, '12')`, [W]);       // changes his mind: one vote
  await as(db, AN, `select public.hh_vote($1, '12')`, [W]);
  await assert.rejects(as(db, AN, `select public.hh_vote($1, '99')`, [W]), hhErr('invalid_field'));
  await assert.rejects(as(db, DA, `select public.hh_vote($1, '12')`, [W]), hhErr('no_household'));
  let poll = (await state(db, MI, W)).polls[0];
  assert.deepEqual([poll.counts, poll.voters, poll.mine, poll.closed_at], [{ 12: 2 }, 2, '12', null]);
  await assert.rejects(as(db, AN, `select public.hh_poll_close($1)`, [W]), hhErr('admin_only'));
  // time is up: the first person who opens the page closes it
  await db.query(`update public.household_polls set closes_at = now() - interval '1 second'`);
  await assert.rejects(as(db, AN, `select public.hh_vote($1, '40')`, [W]), hhErr('poll_closed'));
  const s = await state(db, AN, W);
  poll = s.polls[0];
  assert.equal(poll.winner, '12');
  assert.ok(poll.closed_at);
  const sat = s.slots.find(x => x.slot === 'd6c');
  assert.deepEqual([sat.recipe_ref, sat.label], ['12', 'Mușchi la cuptor']);
});

test('vote: tie goes to the earlier candidate; no votes leaves Saturday as it was; early close by admin', async () => {
  const db = await freshDb();
  await family(db);
  const ins = (week, closes) => db.query(`insert into public.household_polls (household_id, week, candidates, labels, closes_at, created_by)
      select household_id, $1, array['7','40'], array['Mămăligă','Ciorbă'], $2, $3 from public.household_members where user_id = $3`, [week, closes, MI]);
  await ins(WEEK, new Date(Date.now() + 3600e3).toISOString());
  await as(db, MI, `select public.hh_vote('${WEEK}', '40')`);
  await as(db, AN, `select public.hh_vote('${WEEK}', '7')`);
  await as(db, MI, `select public.hh_poll_close('${WEEK}')`);
  let s = await state(db, AN, WEEK);
  assert.equal(s.polls[0].winner, '7', 'tie → first candidate');
  await assert.rejects(as(db, MI, `select public.hh_poll_close('${WEEK}')`), hhErr('not_found'), 'already closed');
  await as(db, MI, `select public.hh_set_plan('${WEEK_AFTER}', $1)`, [JSON.stringify({ d6c: { ref: '99', label: 'Sarmale' } })]);
  await ins(WEEK_AFTER, new Date(Date.now() - 1000).toISOString());
  s = await state(db, AN, WEEK_AFTER);
  assert.equal(s.polls[0].winner, null);
  assert.equal(s.slots.find(x => x.slot === 'd6c').recipe_ref, '99', 'no votes: Saturday unchanged');
});

test('a member who leaves loses their open vote, cook duty and absence marks', async () => {
  const db = await freshDb();
  await family(db);
  const W = WEEK;
  await db.query(`insert into public.household_polls (household_id, week, candidates, labels, closes_at, created_by)
      select household_id, $1, array['7','40'], array['A','B'], now() + interval '1 hour', $2 from public.household_members where user_id = $2`, [W, MI]);
  await as(db, AN, `select public.hh_vote($1, '7')`, [W]);
  await as(db, AN, `select public.hh_set_cook($1, 'd2c', $2)`, [W, AN]);
  await as(db, AN, `select public.hh_set_present($1, 'd2l', $2, false)`, [W, AN]);
  await as(db, AN, `select public.hh_leave()`);
  const s = await state(db, MI, W);
  assert.equal(s.polls[0].voters, 0);
  assert.equal(s.slots.find(x => x.slot === 'd2c').cook_id, null);
  assert.deepEqual(s.slots.find(x => x.slot === 'd2l').absent, []);
  assert.deepEqual(s.members.map(m => m.display_name), ['Mihai']);
});

test('revision counter moves on every change (polling clients refetch)', async () => {
  const db = await freshDb();
  await family(db);
  const rev = async who => Number((await one(db, who, `select public.hh_rev() r`)).r);
  const r0 = await rev(AN);
  await as(db, MI, `select public.hh_list_add('Pâine', null, null)`);
  const r1 = await rev(AN);
  assert.ok(r1 > r0);
  await as(db, MI, `select public.hh_update('Familia Nistor', 3)`);
  assert.ok((await rev(AN)) > r1);
  assert.equal(await rev(IO), 0 || (await rev(IO)), 'no household: null');
  assert.equal((await one(db, IO, `select public.hh_rev() r`)).r, null);
  await assert.rejects(as(db, AN, `select public.hh_update('x', 0)`), hhErr('admin_only'));
});

test('expired Premium: the household stays readable, changes stop, nothing is lost', async () => {
  const db = await freshDb();
  await family(db);
  await as(db, AN, `select public.hh_list_add('Ouă', '10', null)`);
  await db.query(`update public.tokens set expires_at = 1700000000 where lower(trim(email)) = 'mihai@example.org'`);
  const s = await state(db, AN);
  assert.equal(s.household.active, false);
  assert.equal(s.list.length, 1);
  for (const sql of [`select public.hh_list_add('x', null, null)`, `select public.hh_set_plan('${WEEK}', '{}')`,
    `select public.hh_vote('${WEEK}', '1')`, `select public.hh_list_clear_checked()`]) {
    await assert.rejects(as(db, AN, sql), hhErr('premium_needed'), sql);
  }
  await assert.rejects(as(db, MI, `select public.hh_invite(null, $1, 7)`, [h('b')]), hhErr('premium_needed'));
  await as(db, AN, `select public.hh_rename_me('Ana P.')`); // your own name: always
  await as(db, MI, `select public.hh_remove($1)`, [AN]);    // administration without Premium: allowed
});

test('invitations made by someone who is removed, leaves or stops being admin stop working', async () => {
  const db = await freshDb();
  await family(db);                                                     // Mihai admin, Ana member
  await as(db, MI, `select public.hh_set_role($1, 'admin')`, [AN]);
  // Ana (now admin) makes two link invitations, then is demoted: both die
  await as(db, AN, `select public.hh_invite(null, $1, 7)`, [h('d')]);
  await as(db, AN, `select public.hh_invite(null, $1, 7)`, [h('e')]);
  await as(db, MI, `select public.hh_set_role($1, 'member')`, [AN]);
  await assert.rejects(as(db, IO, `select public.hh_accept($1, 'Ion')`, [h('d')]), hhErr('invite_revoked'));
  // made admin again, she invites, then is removed: the link dies with her membership
  await as(db, MI, `select public.hh_set_role($1, 'admin')`, [AN]);
  await as(db, AN, `select public.hh_invite(null, $1, 7)`, [h('f')]);
  await as(db, MI, `select public.hh_remove($1)`, [AN]);
  const left = (await db.query(`select count(*)::int n from public.household_invites where created_by = $1 and revoked_at is null`, [AN])).rows[0].n;
  assert.equal(left, 0);
  await assert.rejects(as(db, IO, `select public.hh_accept($1, 'Ion')`, [h('f')]), hhErr('invite_revoked'));
  // backstop: even an invitation not marked revoked is refused when its author is no longer admin there
  await db.query(`update public.household_invites set revoked_at = null where token_hash = $1`, [h('f')]);
  await assert.rejects(as(db, IO, `select public.hh_accept($1, 'Ion')`, [h('f')]), hhErr('invite_revoked'));
  // Mihai's own invitations keep working
  await as(db, MI, `select public.hh_invite(null, $1, 7)`, [h('9')]);
  await as(db, IO, `select public.hh_accept($1, 'Ion')`, [h('9')]);
});
