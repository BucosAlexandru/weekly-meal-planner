// V3-F3 — a professional's clients (plan phase F, packages F2–F5). The rules
// live in the database; these tests run the STAGED migrations V3-C1, V3-F1,
// V3-F2 and V3-F3 (and the F3 rollback) on an in-memory PostgreSQL (PGlite)
// with a minimal stand-in for Supabase's auth schema and roles. No network,
// no Supabase project touched. The plan's "Teste noi" for phase F:
//   * an unverified professional sees no client;
//   * a withdrawn consent hides the data at once;
//   * a professional never sees another professional's clients;
// plus invitations, plans published to the client, marks, adherence and the
// access log the client sees.
//   node --test tests/account/pro-clients-db.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { proDb, addPro, addUser } from './helpers/household-pg.mjs';

const ROOT = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, ROOT), 'utf8');
const F3 = read('docs/autonomous/reports/staged/V3-F3/02-migration.sql');
const F3_ROLLBACK = read('docs/autonomous/reports/staged/V3-F3/04-rollback.sql');
const h = n => String(n).repeat(64).slice(0, 64);           // a fake SHA-256 (hex)
const ALL = ['targets', 'restrictions', 'training_days', 'feedback', 'adherence'];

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
const pcErr = code => new RegExp(`pc:${code}\\b`);
const monday = async db => (await db.query(`select date_trunc('week', current_date)::date::text d`)).rows[0].d;
const plusDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const home = async (db, who, week) => (await one(db, who, `select public.pc_home($1::date) s`, [week])).s;
const card = async (db, who, link, week) => (await one(db, who, `select public.pc_client($1::uuid, $2::date) s`, [link, week])).s;
const mine = async (db, who, week) => (await one(db, who, `select public.pc_mine($1::date) s`, [week])).s;
const MEALS = { d1l: { ref: '12', label: 'Ciorbă rădăuțeană', kcal: 420, protein: 28 }, d1c: { ref: '40', label: 'Mușchi la cuptor', kcal: 610, protein: 44 } };

// Maria (verified dietitian, Pro paid) invites Radu with every category but weight.
async function setup({ granted = ['targets', 'restrictions', 'feedback', 'adherence'] } = {}) {
  const db = await proDb();
  const MA = await addPro(db, 'maria@example.org');
  const RA = await addUser(db, 'radu@example.org');
  const link = (await one(db, MA, `select public.pc_invite('Radu@Example.org ', 'Radu T.', $1::text[], $2, 7) id`,
    [['targets', 'restrictions', 'feedback', 'adherence'], h('a')])).id;
  await as(db, RA, `select public.pc_accept($1, $2::text[])`, [h('a'), granted]);
  return { db, MA, RA, link, week: await monday(db) };
}

test('migration is idempotent; post-check facts; the rollback removes exactly what it added', async () => {
  const db = await proDb();
  await db.exec(F3);
  const t = await db.query(`select count(*)::int n from pg_tables where schemaname='public' and rowsecurity
                             and tablename in ('pro_links','pro_link_consents','pro_plans','pro_marks','pro_access_log')`);
  assert.equal(t.rows[0].n, 5, 'all 5 tables have RLS');
  const g = await db.query(`select count(*)::int n from information_schema.role_table_grants where table_schema='public'
                             and grantee in ('anon','authenticated') and table_name like 'pro\\_%' and table_name <> 'pro_documents'`);
  assert.equal(g.rows[0].n, 0, 'nobody but the server may touch the tables');
  const f = await db.query(`select count(*)::int total,
                                   count(*) filter (where has_function_privilege('anon', oid, 'execute'))::int anon,
                                   count(*) filter (where has_function_privilege('authenticated', oid, 'execute'))::int auth
                              from pg_proc where pronamespace = 'public'::regnamespace and proname like 'pc\\_%'`);
  assert.deepEqual(f.rows[0], { total: 29, anon: 0, auth: 18 });   // + pc_export (GDPR export, 18.12.2026)
  await db.exec(F3_ROLLBACK);
  const left = await db.query(`select count(*)::int n from pg_tables where schemaname='public'
                                and tablename in ('pro_links','pro_link_consents','pro_plans','pro_marks','pro_access_log')`);
  assert.equal(left.rows[0].n, 0);
  const fl = await db.query(`select count(*)::int n from pg_proc where pronamespace = 'public'::regnamespace and proname like 'pc\\_%'`);
  assert.equal(fl.rows[0].n, 0);
  assert.equal((await db.query(`select to_regclass('public.professional_profiles') t`)).rows[0].t, 'professional_profiles', 'V3-C1 untouched');
  await db.exec(F3);   // and it can be applied again
});

test('nobody reads the tables directly: not the client, not the professional, not anon', async () => {
  const { db, MA, RA } = await setup();
  for (const who of [MA, RA, 'anon']) {
    for (const tbl of ['pro_links', 'pro_link_consents', 'pro_plans', 'pro_marks', 'pro_access_log']) {
      await assert.rejects(as(db, who, `select * from public.${tbl}`), /permission denied/, `${who} ${tbl}`);
    }
  }
  await assert.rejects(as(db, 'anon', `select public.pc_mine(current_date)`), /permission denied/);
  await assert.rejects(as(db, RA, `select public.pc_invite_preview($1)`, [h('a')]), /permission denied/, 'the preview is for the server only');
});

test('an unverified, rejected, lapsed or unpaid professional sees no client and cannot invite', async () => {
  const { db, link } = await setup();
  const week = await monday(db);
  const cases = [
    [await addPro(db, 'pending@example.org', { status: 'pending' }), 'pro_not_verified'],
    [await addPro(db, 'rejected@example.org', { status: 'rejected' }), 'pro_not_verified'],
    [await addPro(db, 'old@example.org', { reverifyBy: '2026-01-01T00:00:00Z' }), 'pro_not_verified'],   // D-6: past re-verification
    [await addPro(db, 'unpaid@example.org', { paidUntil: null }), 'pro_inactive'],
    [await addPro(db, 'expired@example.org', { paidUntil: 1700000000 }), 'pro_inactive'],                  // seconds, in the past
    [await addUser(db, 'plain@example.org'), 'not_pro'],
  ];
  for (const [who, code] of cases) {
    await assert.rejects(home(db, who, week), pcErr(code), code);
    await assert.rejects(as(db, who, `select public.pc_invite('x@example.org', 'X', $1::text[], $2, 7)`, [['targets'], h('f')]), pcErr(code));
    await assert.rejects(card(db, who, link, week), pcErr(code), 'not even a link id of someone else opens');
  }
  // a Premium purchase is not Pro (separate tiers, 17.12.2026)
  const prem = await addPro(db, 'premium-only@example.org', { paidUntil: null });
  await db.query(`insert into public.tokens (email, expires_at, tier) values ('premium-only@example.org', null, 'premium')`);
  await assert.rejects(home(db, prem, week), pcErr('pro_inactive'));
});

test('the invitation: preview, the right email only, chosen categories only, single use, expiry, replacement, cancel', async () => {
  const db = await proDb();
  const MA = await addPro(db, 'maria@example.org');
  const RA = await addUser(db, 'radu@example.org');
  const EL = await addUser(db, 'elena@example.org');
  await assert.rejects(as(db, MA, `select public.pc_invite('maria@example.org', 'Eu', $1::text[], $2, 7)`, [['targets'], h('0')]), pcErr('invite_self'));
  await assert.rejects(as(db, MA, `select public.pc_invite('radu@example.org', 'R', $1::text[], $2, 7)`, [['weight'], h('0')]), pcErr('invalid_field'));
  await assert.rejects(as(db, MA, `select public.pc_invite('radu@example.org', 'R', $1::text[], $2, 7)`, [['feedback', 'feedback'], h('0')]), pcErr('invalid_field'));
  await as(db, MA, `select public.pc_invite('radu@example.org', 'Radu', $1::text[], $2, 7)`, [['targets', 'feedback'], h('1')]);
  // a new invitation for the same email replaces the open one
  await as(db, MA, `select public.pc_invite('radu@example.org', 'Radu T.', $1::text[], $2, 7)`, [['targets', 'feedback', 'adherence'], h('2')]);
  assert.equal((await one(db, 'service', `select public.pc_invite_preview($1) p`, [h('1')])).p.status, 'unknown');
  const pv = (await one(db, 'service', `select public.pc_invite_preview($1) p`, [h('2')])).p;
  assert.equal(pv.status, 'ok');
  assert.deepEqual(pv.requested, ['targets', 'feedback', 'adherence']);
  assert.equal(pv.pro.full_name, 'Maria Popescu');
  assert.equal(pv.pro.profession, 'dietitian');
  assert.equal(pv.pro.registration_no, 'D-1234');
  assert.equal(pv.pro.documents, 1);
  assert.equal(pv.pro.still_verified, true);
  assert.ok(pv.pro.verified_at.startsWith('2026-12-08'));
  assert.equal(JSON.stringify(pv).includes('radu@'), false, 'the preview names no client');
  // only Radu's verified email may accept; only categories that were asked
  await assert.rejects(as(db, EL, `select public.pc_accept($1, $2::text[])`, [h('2'), ['targets']]), pcErr('invite_other_email'));
  await assert.rejects(as(db, RA, `select public.pc_accept($1, $2::text[])`, [h('2'), ['restrictions']]), pcErr('invalid_field'));
  await assert.rejects(as(db, RA, `select public.pc_accept($1, $2::text[])`, [h('9'), []]), pcErr('invite_unknown'));
  const id = (await one(db, RA, `select public.pc_accept($1, $2::text[]) id`, [h('2'), ['targets']])).id;
  assert.equal((await one(db, RA, `select public.pc_accept($1, $2::text[]) id`, [h('2'), ['targets']])).id, id, 'double click: same answer');
  await assert.rejects(as(db, EL, `select public.pc_accept($1, $2::text[])`, [h('2'), []]), pcErr('invite_used'));
  assert.equal((await one(db, 'service', `select public.pc_invite_preview($1) p`, [h('2')])).p.status, 'used');
  const w = await monday(db);
  const me = (await mine(db, RA, w)).pros[0];
  assert.deepEqual(me.consents.map(c => c.category), ['targets'], 'only what Radu ticked');
  assert.deepEqual(me.requested, ['targets', 'feedback', 'adherence']);
  await assert.rejects(as(db, MA, `select public.pc_invite('radu@example.org', 'Radu', $1::text[], $2, 7)`, [['targets'], h('3')]), pcErr('already_client'));
  // expired and cancelled invitations
  await as(db, MA, `select public.pc_invite('elena@example.org', 'Elena', $1::text[], $2, 7)`, [['targets'], h('4')]);
  await db.query(`update public.pro_links set expires_at = now() - interval '1 minute' where token_hash = $1`, [h('4')]);
  assert.equal((await one(db, 'service', `select public.pc_invite_preview($1) p`, [h('4')])).p.status, 'expired');
  await assert.rejects(as(db, EL, `select public.pc_accept($1, $2::text[])`, [h('4'), []]), pcErr('invite_expired'));
  const inv = (await home(db, MA, w)).invites;
  assert.equal(inv.length, 1);
  assert.equal(inv[0].expired, true);
  await as(db, MA, `select public.pc_revoke($1::uuid)`, [inv[0].id]);
  assert.equal((await one(db, 'service', `select public.pc_invite_preview($1) p`, [h('4')])).p.status, 'unknown');
  await assert.rejects(as(db, MA, `select public.pc_revoke($1::uuid)`, [id]), pcErr('not_found'), 'an accepted client is ended, not revoked');
});

test('a client may accept with no category at all, and a professional who lapsed cannot be accepted', async () => {
  const db = await proDb();
  const MA = await addPro(db, 'maria@example.org');
  const RA = await addUser(db, 'radu@example.org');
  await as(db, MA, `select public.pc_invite('radu@example.org', 'Radu', $1::text[], $2, 7)`, [['targets'], h('1')]);
  await db.query(`update public.tokens set expires_at = 1700000000 where email = 'maria@example.org'`);
  await assert.rejects(as(db, RA, `select public.pc_accept($1, $2::text[])`, [h('1'), []]), pcErr('pro_unavailable'));
  await db.query(`update public.tokens set expires_at = null where email = 'maria@example.org'`);
  await as(db, RA, `select public.pc_accept($1, $2::text[])`, [h('1'), []]);
  const w = await monday(db);
  const c = (await home(db, MA, w)).clients[0];
  assert.deepEqual(c.consents, []);
  for (const k of ['targets', 'diets', 'training_days', 'feedback_new', 'adherence', 'seen_at']) assert.equal(k in c, false, k);
  await assert.rejects(as(db, MA, `select public.pc_set_targets($1::uuid, 1800, 120, null, null)`, [c.id]), pcErr('consent_missing'));
});

test('a professional never sees nor changes another professional’s clients', async () => {
  const { db, link, week } = await setup();
  const AN = await addPro(db, 'andrei@example.org', { profession: 'trainer', name: 'Andrei Ionescu' });
  assert.deepEqual((await home(db, AN, week)).clients, []);
  await assert.rejects(card(db, AN, link, week), pcErr('not_found'));
  for (const sql of [
    `select public.pc_set_targets($1::uuid, 1800, 120, null, null)`, `select public.pc_set_diets($1::uuid, '{vegetarian}')`,
    `select public.pc_rename($1::uuid, 'X')`, `select public.pc_publish($1::uuid, current_date)`, `select public.pc_end($1::uuid)`,
    `select public.pc_save_plan($1::uuid, date_trunc('week', current_date)::date, '{}'::jsonb, null)`]) {
    await assert.rejects(as(db, AN, sql, [link]), pcErr('not_found'), sql);
  }
  // nor may the client act as the professional on their own link
  const RA = (await db.query(`select id from auth.users where email = 'radu@example.org'`)).rows[0].id;
  await assert.rejects(card(db, RA, link, week), pcErr('not_pro'));
  // and a stranger is not the client
  const IO = await addUser(db, 'ion@example.org');
  await assert.rejects(as(db, IO, `select public.pc_consent($1::uuid, 'targets', false)`, [link]), pcErr('not_found'));
  await assert.rejects(as(db, IO, `select public.pc_leave($1::uuid)`, [link]), pcErr('not_found'));
});

test('withdrawing a category hides it at once; what the professional wrote under it is deleted', async () => {
  const { db, MA, RA, link, week } = await setup();
  await as(db, MA, `select public.pc_set_targets($1::uuid, 1800, 120, null, null)`, [link]);
  await as(db, MA, `select public.pc_set_diets($1::uuid, '{vegetarian,vegetarian}')`, [link]);
  let c = (await home(db, MA, week)).clients[0];
  assert.deepEqual(c.targets, { kcal: 1800, protein: 120, rest_kcal: null, rest_protein: null });
  assert.deepEqual(c.diets, ['vegetarian']);
  assert.deepEqual((await mine(db, RA, week)).pros[0].targets.kcal, 1800, 'the client sees what was set about them');
  await as(db, RA, `select public.pc_consent($1::uuid, 'targets', false)`, [link]);
  c = (await home(db, MA, week)).clients[0];
  assert.equal('targets' in c, false, 'hidden at once');
  assert.deepEqual(c.diets, ['vegetarian'], 'the other categories stay');
  assert.equal((await card(db, MA, link, week)).targets, undefined);
  await assert.rejects(as(db, MA, `select public.pc_set_targets($1::uuid, 1700, 110, null, null)`, [link]), pcErr('consent_missing'));
  // given again: nothing comes back (it was deleted, not hidden)
  await as(db, RA, `select public.pc_consent($1::uuid, 'targets', true)`, [link]);
  assert.deepEqual((await home(db, MA, week)).clients[0].targets, { kcal: null, protein: null, rest_kcal: null, rest_protein: null });
  // the evidence keeps both events
  const ev = await db.query(`select category, withdrawn_at is not null w from public.pro_link_consents where link_id = $1 and category = 'targets' order by id`, [link]);
  assert.deepEqual(ev.rows.map(r => r.w), [true, false]);
  // only categories that were asked may be given
  await assert.rejects(as(db, RA, `select public.pc_consent($1::uuid, 'training_days', true)`, [link]), pcErr('invalid_field'));
  // restrictions withdrawn: the diet list is emptied
  await as(db, RA, `select public.pc_consent($1::uuid, 'restrictions', false)`, [link]);
  assert.deepEqual((await one(db, 'service', `select diets from public.pro_links where id = $1`, [link])).diets, []);
});

test('the plan reaches the client only when published; editing keeps the published copy; republishing drops stale marks', async () => {
  const { db, MA, RA, link, week } = await setup();
  await assert.rejects(as(db, MA, `select public.pc_publish($1::uuid, $2::date)`, [link, week]), pcErr('plan_empty'));
  await as(db, MA, `select public.pc_save_plan($1::uuid, $2::date, $3::jsonb, null)`, [link, week, JSON.stringify(MEALS)]);
  let m = (await mine(db, RA, week)).pros[0];
  assert.equal(m.plan, null, 'a draft is never shown to the client');
  let c = await card(db, MA, link, week);
  assert.deepEqual(c.meals, MEALS);
  assert.equal(c.published, null);
  assert.equal(c.plan.has_draft, true);
  await as(db, MA, `select public.pc_publish($1::uuid, $2::date)`, [link, week]);
  m = (await mine(db, RA, week)).pros[0];
  assert.deepEqual(m.plan, MEALS);
  assert.ok(m.published_at);
  assert.deepEqual(m.weeks_published, [week]);
  // Radu marks Monday's two meals
  await as(db, RA, `select public.pc_mark($1::uuid, $2::date, 'd1l', 'cooked', 5, true, 'Foarte bună')`, [link, week]);
  await as(db, RA, `select public.pc_mark($1::uuid, $2::date, 'd1c', 'cooked', 3, null, null)`, [link, week]);
  // Maria changes dinner in her working copy: Radu still sees the published plan
  const edited = { ...MEALS, d1c: { ref: '77', label: 'Sarmale', kcal: 650, protein: 30 } };
  await as(db, MA, `select public.pc_save_plan($1::uuid, $2::date, $3::jsonb, null)`, [link, week, JSON.stringify(edited)]);
  assert.deepEqual((await mine(db, RA, week)).pros[0].plan, MEALS);
  assert.equal((await card(db, MA, link, week)).plan.changed, true);
  await as(db, MA, `select public.pc_publish($1::uuid, $2::date)`, [link, week]);
  m = (await mine(db, RA, week)).pros[0];
  assert.deepEqual(m.plan, edited);
  assert.deepEqual(m.marks.map(x => x.slot), ['d1l'], 'the mark on the replaced dinner went; lunch kept its mark');
  assert.equal((await card(db, MA, link, week)).plan.changed, false);
});

test('plan validation: week window, meal shape, day types only with the training-days consent', async () => {
  const { db, MA, link, week } = await setup();
  const save = (w, meals, types = null) => as(db, MA, `select public.pc_save_plan($1::uuid, $2::date, $3::jsonb, $4)`, [link, w, JSON.stringify(meals), types]);
  await assert.rejects(save(plusDays(week, 1), MEALS), pcErr('invalid_week'), 'not a Monday');
  await assert.rejects(save(plusDays(week, -28), MEALS), pcErr('invalid_week'), 'too far back');
  await assert.rejects(save(plusDays(week, 84), MEALS), pcErr('invalid_week'), 'too far ahead');
  for (const bad of [[], { d8l: MEALS.d1l }, { d1l: { ref: '1' } }, { d1l: { ...MEALS.d1l, kcal: 'mult' } }, { d1l: { ...MEALS.d1l, extra: 1 } },
    { d1l: { ...MEALS.d1l, kcal: 99999 } }, { d1l: { ...MEALS.d1l, label: 'x'.repeat(121) } }]) {
    await assert.rejects(save(week, bad), pcErr('invalid_field'), JSON.stringify(bad));
  }
  await assert.rejects(save(week, MEALS, 'TRTRTRR'), pcErr('consent_missing'), 'Radu was not asked for training days');
  await assert.rejects(save(week, MEALS, 'TXTRTRR'), pcErr('invalid_field'));
  await save(week, { d1l: { ref: '1', label: 'Supă', kcal: null, protein: null } });
});

test('marks: only on published meals of days already reached; "not cooked" carries no rating', async () => {
  const { db, MA, RA, link, week } = await setup();
  const next = plusDays(week, 7);
  await as(db, MA, `select public.pc_save_plan($1::uuid, $2::date, $3::jsonb, null)`, [link, week, JSON.stringify(MEALS)]);
  await assert.rejects(as(db, RA, `select public.pc_mark($1::uuid, $2::date, 'd1l', 'cooked', null, null, null)`, [link, week]), pcErr('not_found'), 'not published yet');
  await as(db, MA, `select public.pc_publish($1::uuid, $2::date)`, [link, week]);
  await assert.rejects(as(db, RA, `select public.pc_mark($1::uuid, $2::date, 'd2l', 'cooked', null, null, null)`, [link, week]), pcErr('not_found'), 'no such meal');
  await assert.rejects(as(db, RA, `select public.pc_mark($1::uuid, $2::date, 'd1l', 'skipped', 4, null, null)`, [link, week]), pcErr('invalid_field'));
  await assert.rejects(as(db, RA, `select public.pc_mark($1::uuid, $2::date, 'd1l', 'eaten', null, null, null)`, [link, week]), pcErr('invalid_field'));
  await assert.rejects(as(db, RA, `select public.pc_mark($1::uuid, $2::date, 'd1l', 'cooked', 6, null, null)`, [link, week]), /check constraint|pc:invalid_field/);
  await as(db, MA, `select public.pc_save_plan($1::uuid, $2::date, $3::jsonb, null)`, [link, next, JSON.stringify(MEALS)]);
  await as(db, MA, `select public.pc_publish($1::uuid, $2::date)`, [link, next]);
  await assert.rejects(as(db, RA, `select public.pc_mark($1::uuid, $2::date, 'd1l', 'cooked', null, null, null)`, [link, next]), pcErr('too_early'));
  await as(db, RA, `select public.pc_mark($1::uuid, $2::date, 'd1l', 'skipped', null, null, '')`, [link, week]);
  assert.deepEqual((await mine(db, RA, week)).pros[0].marks, [{ slot: 'd1l', status: 'skipped', stars: null, recommend: null, note: null }]);
  await as(db, RA, `select public.pc_unmark($1::uuid, $2::date, 'd1l')`, [link, week]);
  assert.deepEqual((await mine(db, RA, week)).pros[0].marks, []);
  // the professional cannot mark for the client
  await assert.rejects(as(db, MA, `select public.pc_mark($1::uuid, $2::date, 'd1l', 'cooked', null, null, null)`, [link, week]), pcErr('not_found'));
});

test('feedback and adherence reach the professional only while given; the client’s marks are kept, only hidden', async () => {
  const { db, MA, RA, link, week } = await setup();
  await as(db, MA, `select public.pc_save_plan($1::uuid, $2::date, $3::jsonb, null)`, [link, week, JSON.stringify(MEALS)]);
  await as(db, MA, `select public.pc_publish($1::uuid, $2::date)`, [link, week]);
  await as(db, RA, `select public.pc_mark($1::uuid, $2::date, 'd1l', 'cooked', 4, true, 'Porția a fost prea mare.')`, [link, week]);
  await as(db, RA, `select public.pc_mark($1::uuid, $2::date, 'd1c', 'skipped', null, null, null)`, [link, week]);
  let c = await card(db, MA, link, week);
  assert.deepEqual(c.weeks.at(-1), { week, planned: 2, cooked: 1 }, 'Monday reached: 2 planned, 1 cooked');
  assert.equal(c.feedback.length, 1);
  assert.equal(c.feedback[0].label, 'Ciorbă rădăuțeană');
  assert.equal(c.feedback[0].note, 'Porția a fost prea mare.');
  assert.equal((await home(db, MA, week)).clients[0].feedback_new, 1);
  assert.equal((await home(db, MA, week)).clients[0].seen_at, null, 'Radu has not opened his page yet');
  await mine(db, RA, week);
  assert.ok((await home(db, MA, week)).clients[0].seen_at, 'Radu opened his plan (adherence given)');
  await as(db, RA, `select public.pc_consent($1::uuid, 'feedback', false)`, [link]);
  await as(db, RA, `select public.pc_consent($1::uuid, 'adherence', false)`, [link]);
  c = await card(db, MA, link, week);
  for (const k of ['feedback', 'weeks', 'marks', 'adherence', 'seen_at', 'feedback_new']) assert.equal(k in c, false, k);
  assert.equal((await mine(db, RA, week)).pros[0].marks.length, 2, 'Radu keeps his own marks');
  await as(db, RA, `select public.pc_consent($1::uuid, 'feedback', true)`, [link]);
  assert.equal((await card(db, MA, link, week)).feedback.length, 1, 'given again: the marks are visible again');
});

test('every opening of a client’s data is logged and the client sees the log', async () => {
  const { db, MA, RA, link, week } = await setup();
  await home(db, MA, week);
  await home(db, MA, week);   // the list is logged once an hour per client
  await card(db, MA, link, week);
  await card(db, MA, link, week);
  const log = (await mine(db, RA, week)).pros[0].access;
  assert.deepEqual(log.map(x => x.what).sort(), ['card', 'card', 'list']);
  // a client who gave nothing: opening shows nothing of them, so nothing to log
  const db2 = await setup({ granted: [] });
  await home(db2.db, db2.MA, db2.week);
  await card(db2.db, db2.MA, db2.link, db2.week);
  assert.deepEqual((await mine(db2.db, db2.RA, db2.week)).pros[0].access, []);
});

test('trainer: training days and day types need their consent; withdrawing clears them everywhere', async () => {
  const db = await proDb();
  const AN = await addPro(db, 'andrei@example.org', { profession: 'trainer', name: 'Andrei Ionescu', docs: 2 });
  const BO = await addUser(db, 'bogdan@example.org');
  const link = (await one(db, AN, `select public.pc_invite('bogdan@example.org', 'Bogdan P.', $1::text[], $2, 7) id`,
    [['targets', 'training_days', 'adherence'], h('b')])).id;
  await as(db, BO, `select public.pc_accept($1, $2::text[])`, [h('b'), ['targets', 'training_days', 'adherence']]);
  const week = await monday(db);
  await as(db, AN, `select public.pc_set_targets($1::uuid, 2600, 160, 2200, 140)`, [link]);
  await assert.rejects(as(db, AN, `select public.pc_set_targets($1::uuid, 2600, 160, 2200, null)`, [link]), pcErr('invalid_field'));
  await assert.rejects(as(db, AN, `select public.pc_set_training($1::uuid, '{1,8}')`, [link]), pcErr('invalid_field'));
  await as(db, AN, `select public.pc_set_training($1::uuid, '{5,1,3,3}')`, [link]);
  let c = (await home(db, AN, week)).clients[0];
  assert.deepEqual(c.training_days, [1, 3, 5]);
  assert.deepEqual(c.targets, { kcal: 2600, protein: 160, rest_kcal: 2200, rest_protein: 140 });
  await as(db, AN, `select public.pc_save_plan($1::uuid, $2::date, $3::jsonb, 'TRTRTRR')`, [link, week, JSON.stringify(MEALS)]);
  await as(db, AN, `select public.pc_publish($1::uuid, $2::date)`, [link, week]);
  assert.equal((await mine(db, BO, week)).pros[0].day_types, 'TRTRTRR');
  assert.equal((await mine(db, BO, week)).pros[0].pro.documents, 2);
  await as(db, BO, `select public.pc_consent($1::uuid, 'training_days', false)`, [link]);
  c = await card(db, AN, link, week);
  assert.equal('training_days' in c, false);
  assert.equal(c.day_types, null);
  assert.equal((await mine(db, BO, week)).pros[0].day_types, null, 'cleared on the published plan too');
  assert.deepEqual((await mine(db, BO, week)).pros[0].training_days, []);
});

test('the client keeps the published plan when the professional’s Pro lapses; either side can end everything', async () => {
  const { db, MA, RA, link, week } = await setup();
  await as(db, MA, `select public.pc_save_plan($1::uuid, $2::date, $3::jsonb, null)`, [link, week, JSON.stringify(MEALS)]);
  await as(db, MA, `select public.pc_publish($1::uuid, $2::date)`, [link, week]);
  await db.query(`update public.tokens set expires_at = 1700000000 where email = 'maria@example.org'`);
  await assert.rejects(home(db, MA, week), pcErr('pro_inactive'));
  const m = (await mine(db, RA, week)).pros[0];
  assert.deepEqual(m.plan, MEALS, 'the client keeps their plan (rollback rule of phase F)');
  assert.equal(m.pro.still_verified, true);
  // ending never needs a payment
  await as(db, MA, `select public.pc_end($1::uuid)`, [link]);
  assert.deepEqual((await mine(db, RA, week)).pros, []);
  for (const tbl of ['pro_links', 'pro_link_consents', 'pro_plans', 'pro_marks', 'pro_access_log']) {
    assert.equal((await db.query(`select count(*)::int n from public.${tbl}`)).rows[0].n, 0, tbl);
  }
  // the client ends: same
  const s = await setup();
  await card(s.db, s.MA, s.link, s.week);
  await as(s.db, s.RA, `select public.pc_leave($1::uuid)`, [s.link]);
  assert.deepEqual((await home(s.db, s.MA, s.week)).clients, []);
  assert.equal((await s.db.query(`select count(*)::int n from public.pro_access_log`)).rows[0].n, 0);
});

test('limits: three professionals per client, fifty open clients per professional; deleting an account removes its links', async () => {
  const db = await proDb();
  const RA = await addUser(db, 'radu@example.org');
  for (let i = 0; i < 4; i++) {
    const p = await addPro(db, `p${i}@example.org`);
    await as(db, p, `select public.pc_invite('radu@example.org', 'Radu', $1::text[], $2, 7)`, [['feedback'], h(i)]);
    if (i < 3) await as(db, RA, `select public.pc_accept($1, '{}'::text[])`, [h(i)]);
    else await assert.rejects(as(db, RA, `select public.pc_accept($1, '{}'::text[])`, [h(i)]), pcErr('too_many_pros'));
  }
  const MA = await addPro(db, 'maria@example.org');
  for (let i = 0; i < 50; i++) {
    await as(db, MA, `select public.pc_invite($1, 'C', $2::text[], $3, 7)`, [`c${i}@example.org`, ['feedback'], (i + 1000).toString(16).padStart(64, '0')]);
  }
  await assert.rejects(as(db, MA, `select public.pc_invite('c50@example.org', 'C', $1::text[], $2, 7)`, [['feedback'], 'f'.repeat(64)]), pcErr('too_many_clients'));
  await db.query(`delete from auth.users where id = $1`, [RA]);
  assert.equal((await db.query(`select count(*)::int n from public.pro_links where client_id is not null`)).rows[0].n, 0);
});

test('GDPR export (pc_export): both sides get their own data, nothing is logged, no secret leaves, nobody sees others', async () => {
  const { db, MA, RA, link, week } = await setup();
  const IO = await addUser(db, 'ion@example.org');
  await as(db, MA, `select public.pc_set_targets($1::uuid, 1500, 95, null, null)`, [link]);
  await as(db, MA, `select public.pc_save_plan($1::uuid, $2::date, $3::jsonb, null)`, [link, week, JSON.stringify(MEALS)]);
  await as(db, MA, `select public.pc_publish($1::uuid, $2::date)`, [link, week]);
  await card(db, MA, link, week);                                            // one real access: 'card'
  await as(db, RA, `select public.pc_consent($1::uuid, 'restrictions', false)`, [link]);
  const before = await db.query(`select (select count(*)::int from public.pro_access_log) n, (select client_seen_at from public.pro_links where id = $1) seen`, [link]);
  const ex = async who => (await one(db, who, `select public.pc_export() s`)).s;
  const r = await ex(RA), m = await ex(MA), i = await ex(IO);
  const after = await db.query(`select (select count(*)::int from public.pro_access_log) n, (select client_seen_at from public.pro_links where id = $1) seen`, [link]);
  assert.deepEqual(after.rows[0], before.rows[0], 'an export writes nothing: no access-log entry, no "last opened"');
  // the client
  assert.equal(r.as_professional.length, 0);
  assert.equal(r.as_client.length, 1);
  const c = r.as_client[0];
  assert.equal(c.professional.full_name, 'Maria Popescu');
  assert.equal(c.set_for_you.kcal, 1500);
  assert.deepEqual(c.published_plans.map(p => p.week), [week]);
  assert.deepEqual(c.published_plans[0].meals, MEALS);
  const withdrawn = c.consent_history.find(x => x.category === 'restrictions');
  assert.ok(withdrawn && withdrawn.withdrawn_at, 'the consent history keeps the withdrawal');
  assert.deepEqual(c.access_log.map(a => a.what), ['card']);
  // the professional
  assert.equal(m.as_client.length, 0);
  assert.equal(m.as_professional.length, 1);
  assert.equal(m.as_professional[0].label, 'Radu T.');
  assert.deepEqual(m.as_professional[0].consents_now, ['adherence', 'feedback', 'targets']);
  assert.equal(m.as_professional[0].expires_at, null, 'accepted: no expiry shown');
  // someone else
  assert.deepEqual(i, { as_client: [], as_professional: [] });
  for (const out of [r, m]) assert.doesNotMatch(JSON.stringify(out), /token_hash|a{64}/, 'invitation secrets never leave');
  await assert.rejects(one(db, 'anon', `select public.pc_export() s`), /permission denied/);
});
