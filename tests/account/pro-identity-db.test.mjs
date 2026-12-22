// V3-P3B — D-PRO-9, points 4A and 6A (owner's decision 22.12.2026):
//   4A  a professional who deletes their account: the collaborations CLOSE
//       (reason 'pro_deleted'); the client keeps the published plans, their
//       marks and the access log; every permission is revoked at once; the
//       professional's internal working material (drafts, their private label
//       for the client) is not handed to the client; the professional's own
//       data (profile, documents, occupations) goes with the account.
//   6A  Pro access belongs to the ACCOUNT (tokens.user_id), never to an email
//       address: changing the email cannot move a subscription to another
//       person, reopen a closed collaboration, skip the 60 days or grant Pro.
//       Before an email changes, what is already due is reconciled.
// Runs the STAGED migrations V3-C1 → F1 → F2 → F3 → P2 → P3 → P3B (and the
// P3B rollback) on an in-memory PostgreSQL (PGlite). No network, no Supabase
// project touched.
//   node --test tests/account/pro-identity-db.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { proDb, addPro, addUser } from './helpers/household-pg.mjs';

const STAGED = new URL('../../docs/autonomous/reports/staged/', import.meta.url);
const sqlFile = f => fs.readFileSync(new URL(f, STAGED), 'utf8').replace(/\r\n/g, '\n');
const P3B = sqlFile('V3-P3B/02-migration.sql');
const P3B_PRE = sqlFile('V3-P3B/01-precheck-readonly.sql');
const P3B_POST = sqlFile('V3-P3B/03-postcheck-readonly.sql');
const P3B_ROLLBACK = sqlFile('V3-P3B/04-rollback.sql');

const DAY = 864e5;
const h = n => String(n).repeat(64).slice(0, 64);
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
const plusDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const MEALS = { d1l: { ref: '12', label: 'Ciorbă', kcal: 420, protein: 28 }, d1c: { ref: '40', label: 'Mușchi la cuptor', kcal: 610, protein: 44 } };
const DRAFT = { d2l: { ref: '77', label: 'Ciornă internă', kcal: 500, protein: 30 } };
const CATS = ['targets', 'restrictions', 'feedback', 'adherence'];

const home = async (db, who, week) => (await one(db, who, `select public.pc_home($1::date) s`, [week])).s;
const mine = async (db, who, week) => (await one(db, who, `select public.pc_mine($1::date) s`, [week])).s;
const lapse = async (db, who) => (await one(db, who, `select public.pc_pro_lapse() s`)).s;
const exportOf = async (db, who) => (await one(db, who, `select public.pc_export() s`)).s;
const stateOf = async (db, RA, week, link) => (await mine(db, RA, week)).pros.find(p => p.id === link);
// the Stripe webhook's writes, as the server (service role)
const setPaidUntil = (db, uid, ms) => as(db, 'service', `update public.tokens set expires_at = $2 where user_id = $1 and tier = 'pro'`, [uid, ms]);
// the account deletion (api/delete-my-data.js → auth.admin.deleteUser), as Supabase Auth does it
const deleteAccount = (db, uid) => db.query(`delete from auth.users where id = $1`, [uid]);
const changeEmail = (db, uid, email) => db.query(`update auth.users set email = $2 where id = $1`, [uid, email]);
const linkRow = async (db, link) => (await db.query(`select * from public.pro_links where id = $1`, [link])).rows[0];

// Maria (verified dietitian, Pro paid for 30 days) and her client Radu: a plan
// published last week, Radu's mark on it, an unpublished draft for this week,
// one access-log entry, and an invitation to Ioana not yet accepted.
async function setup() {
  const db = await proDb({ identity: true });
  const MA = await addPro(db, 'maria@example.org', { paidUntil: Date.now() + 30 * DAY });
  await db.query(`insert into public.pro_legacy_a1 (user_id) values ($1)`, [MA]);   // verified before V3-P2: all categories
  const RA = await addUser(db, 'radu@example.org');
  const link = (await one(db, MA, `select public.pc_invite('radu@example.org', 'Radu — anxios, cântar zilnic', $1::text[], $2, 7) id`, [CATS, h('a')])).id;
  await as(db, RA, `select public.pc_accept($1, $2::text[])`, [h('a'), CATS]);
  const week = await monday(db);
  const last = plusDays(week, -7);
  await as(db, MA, `select public.pc_set_targets($1::uuid, 1400, 90, null, null)`, [link]);
  await as(db, MA, `select public.pc_save_plan($1::uuid, $2::date, $3::jsonb, null)`, [link, last, JSON.stringify(MEALS)]);
  await as(db, MA, `select public.pc_publish($1::uuid, $2::date)`, [link, last]);
  await as(db, MA, `select public.pc_save_plan($1::uuid, $2::date, $3::jsonb, null)`, [link, last, JSON.stringify({ ...MEALS, ...DRAFT })]);   // edits after publishing
  await as(db, MA, `select public.pc_save_plan($1::uuid, $2::date, $3::jsonb, null)`, [link, week, JSON.stringify(DRAFT)]);                 // never published
  await as(db, RA, `select public.pc_mark($1::uuid, $2::date, 'd1l', 'cooked', 5, true, 'Foarte bună')`, [link, last]);
  await home(db, MA, week);                                                     // one access-log entry
  const invite = (await one(db, MA, `select public.pc_invite('ioana@example.org', 'Ioana', $1::text[], $2, 7) id`, [CATS, h('b')])).id;
  return { db, MA, RA, link, invite, week, last };
}

// ── migration ───────────────────────────────────────────────────────────────
test('migration: idempotent, post-check all true; existing Pro rows get their owner from the account that has the email today', async () => {
  const db = await proDb({ lapse: true });
  const MA = await addPro(db, 'Maria@Example.org', { paidUntil: Date.now() + 30 * DAY });   // a row written before V3-P3B: no owner
  await db.query(`insert into public.tokens (email, expires_at, tier) values ('nobody@example.org', $1, 'pro')`, [Date.now() + 30 * DAY]);
  await db.query(`insert into public.tokens (email, expires_at) values ('maria@example.org', $1)`, [Date.now() + 30 * DAY]);   // her Premium row
  // review 22.12.2026: a household (non-Pro) account that has the address of a Pro row does not get it
  const HO = await addUser(db, 'household@example.org');
  await db.query(`insert into public.profiles (user_id, kind, display_name, onboarding_done) values ($1, 'premium', 'Casa', true)`, [HO]);
  await db.query(`insert into public.tokens (email, expires_at, tier) values ('household@example.org', $1, 'pro')`, [Date.now() + 30 * DAY]);
  const pre = (await db.exec(P3B_PRE)).at(-1).rows[0];   // the last statement: the counts
  assert.equal(pre.pro_rows_without_account, 1, 'the precheck counts the Pro rows no account can own');
  assert.equal(pre.pro_rows_of_non_pro_account, 1, 'and the Pro rows whose address a non-professional account has');
  assert.equal(pre.tokens_required_unfilled, 0);
  await db.exec(P3B);
  await db.exec(P3B);                                                    // second run changes nothing
  const rows = (await db.query(`select email, tier, user_id from public.tokens order by id`)).rows;
  assert.deepEqual(rows.map(r => [r.tier, r.user_id]), [['pro', MA], ['pro', null], ['premium', null], ['pro', null]],
    'only Pro rows of a PROFESSIONAL account get an owner; no matching account, or a household one, stays without (no access); Premium rows are untouched');
  const post = (await db.query(P3B_POST)).rows[0];
  for (const [k, v] of Object.entries(post)) assert.equal(v, true, k);
});

test('migration: no Pro access is ever decided by an email any more (the email functions are gone)', async () => {
  const { db } = await setup();
  const fns = (await db.query(`select p.oid::regprocedure::text f from pg_proc p where p.pronamespace = 'public'::regnamespace
                                 and p.proname in ('pc_pro_paid', 'pc_pro_paid_until', 'pc_settle_lapsed')`)).rows.map(r => r.f).sort();
  assert.deepEqual(fns, ['pc_pro_paid(uuid)', 'pc_pro_paid_until(uuid)', 'pc_settle_lapsed(uuid)']);
  for (const f of fns) assert.equal((await db.query(`select has_function_privilege('authenticated', $1, 'execute') x`, [f])).rows[0].x, false, f);
});

// ── 1. the professional deletes the account; the client keeps their data ───
test('1. the professional deletes the account: the collaboration closes and the client keeps plans, marks and access log', async () => {
  const { db, MA, RA, link, invite, week, last } = await setup();
  await deleteAccount(db, MA);
  const l = await linkRow(db, link);
  assert.equal(l.pro_id, null, 'no longer tied to a deleted account');
  assert.ok(l.closed_at, 'closed');
  assert.equal(l.closed_reason, 'pro_deleted');
  assert.equal(l.client_id, RA);
  // the client's page
  const x = await stateOf(db, RA, last, link);
  assert.equal(x.state, 'closed');
  assert.equal(x.closed_reason, 'pro_deleted');
  assert.equal(x.pro, null, 'nothing of the professional\'s personal data is left to show');
  assert.deepEqual(Object.keys(x.plan).sort(), ['d1c', 'd1l'], 'the published plan stays, exactly as published');
  assert.equal(x.marks.length, 1, 'the client\'s mark stays');
  assert.equal(x.access.length, 1, 'the access log stays (the client\'s evidence)');
  assert.deepEqual(x.consents, [], 'every permission is revoked at once');
  assert.deepEqual(x.targets, { kcal: 1400, protein: 90, rest_kcal: null, rest_protein: null }, 'what was set for the client stays theirs');
  // the professional's internal material is NOT handed over
  assert.equal(l.label, null, 'the professional\'s private label for the client is erased');
  const plans = (await db.query(`select week::text, meals, published from public.pro_plans where link_id = $1 order by week`, [link])).rows;
  assert.deepEqual(plans.map(p => p.week), [last], 'a draft never published is erased');
  assert.deepEqual(plans[0].meals, {}, 'the working copy edited after publishing is erased');
  assert.ok(!JSON.stringify(await exportOf(db, RA)).includes('Ciornă internă'), 'no draft reaches the client');
  // consent history is kept as legal evidence, every row closed
  const cs = (await db.query(`select count(*)::int n, count(withdrawn_at)::int w from public.pro_link_consents where link_id = $1`, [link])).rows[0];
  assert.deepEqual([cs.n, cs.w], [CATS.length, CATS.length]);
  // the professional's own data goes with the account; an unaccepted invitation (only Ioana's address) too
  assert.equal((await db.query(`select count(*)::int n from public.pro_links where id = $1`, [invite])).rows[0].n, 0);
  for (const t of ['professional_profiles', 'pro_documents', 'profiles']) {
    assert.equal((await db.query(`select count(*)::int n from public.${t} where user_id = $1`, [MA])).rows[0].n, 0, t);
  }
  void week;
});

test('1b. a collaboration already closed (60 days after Pro ended) keeps its own closure when the account is deleted', async () => {
  const { db, MA, RA, link, last } = await setup();
  await setPaidUntil(db, MA, Date.now() - 61 * DAY);
  await as(db, MA, `select public.pc_pro_lapse()`);                        // nothing recorded yet …
  await db.query(`select public.pc_settle_lapsed($1::uuid)`, [MA]);       // … the server records it
  const before = await linkRow(db, link);
  assert.equal(before.closed_reason, 'pro_lapsed');
  await deleteAccount(db, MA);
  const after = await linkRow(db, link);
  assert.deepEqual([after.closed_reason, after.closed_at.toISOString(), after.pro_id, after.label],
    ['pro_lapsed', before.closed_at.toISOString(), null, null]);
  assert.equal((await stateOf(db, RA, last, link)).marks.length, 1);
});

// ── 2. the former professional has no way back to the client's data ───────
test('2. the former professional (a session still valid for the deleted id) reaches nothing', async () => {
  const { db, MA, link, week, last } = await setup();
  await deleteAccount(db, MA);
  await assert.rejects(home(db, MA, week), pcErr('not_pro'));
  await assert.rejects(as(db, MA, `select public.pc_client($1::uuid, $2::date)`, [link, last]), pcErr('not_pro'));
  await assert.rejects(as(db, MA, `select public.pc_end($1::uuid)`, [link]), pcErr('not_found'));
  await assert.rejects(as(db, MA, `select public.pc_set_targets($1::uuid, 1500, 90, null, null)`, [link]), pcErr('not_pro'));
  await assert.rejects(as(db, MA, `select public.pc_rename($1::uuid, 'X')`, [link]), pcErr('not_pro'));
  const ex = await exportOf(db, MA);
  assert.deepEqual([ex.as_client, ex.as_professional], [[], []]);
  for (const t of ['pro_links', 'pro_plans', 'pro_marks', 'pro_link_consents', 'pro_access_log']) {
    await assert.rejects(as(db, MA, `select count(*) from public.${t}`), /permission denied/, t);
  }
  // a new account that happens to get the same address does not inherit anything
  const NEW = await addPro(db, 'maria@example.org', { paidUntil: Date.now() + 30 * DAY });
  await db.query(`insert into public.pro_legacy_a1 (user_id) values ($1)`, [NEW]);
  const hm = await home(db, NEW, week);
  assert.deepEqual([hm.clients.length, hm.closed, hm.invites.length], [0, 0, 0]);
  await assert.rejects(as(db, NEW, `select public.pc_client($1::uuid, $2::date)`, [link, last]), pcErr('not_found'));
  // nobody can tie the link to an account again, not even the server
  await assert.rejects(as(db, 'service', `update public.pro_links set pro_id = $2 where id = $1`, [link, NEW]), pcErr('link_closed'));
});

// ── 3. the client exports and deletes their own data ───────────────────────
test('3. the client exports everything of a collaboration whose professional is gone, then deletes it', async () => {
  const { db, MA, RA, link, last } = await setup();
  await deleteAccount(db, MA);
  const ex = (await exportOf(db, RA)).as_client;
  assert.equal(ex.length, 1);
  assert.deepEqual([ex[0].state, ex[0].closed_reason, ex[0].professional], ['closed', 'pro_deleted', null]);
  assert.deepEqual([ex[0].published_plans.length, ex[0].your_marks.length, ex[0].access_log.length, ex[0].consent_history.length], [1, 1, 1, CATS.length]);
  assert.ok(ex[0].consent_history.every(c => c.withdrawn_at), 'the history shows every permission revoked');
  await as(db, RA, `select public.pc_unmark($1::uuid, $2::date, 'd1l')`, [link, last]);
  await as(db, RA, `select public.pc_leave($1::uuid)`, [link]);                // "end": everything of this link goes
  const left = (await db.query(`select (select count(*)::int from public.pro_links where id = $1) l,
    (select count(*)::int from public.pro_plans where link_id = $1) p, (select count(*)::int from public.pro_link_consents where link_id = $1) c,
    (select count(*)::int from public.pro_access_log where link_id = $1) a`, [link])).rows[0];
  assert.deepEqual(left, { l: 0, p: 0, c: 0, a: 0 });
  // the client deleting their own account takes the rest too
  const s2 = await setup();
  await deleteAccount(s2.db, s2.MA);
  await deleteAccount(s2.db, s2.RA);
  assert.equal((await s2.db.query(`select count(*)::int n from public.pro_links`)).rows[0].n, 0);
});

test('3b. the client cannot give new consents or marks on it, but can withdraw and unmark', async () => {
  const { db, MA, RA, link, last } = await setup();
  await deleteAccount(db, MA);
  await assert.rejects(as(db, RA, `select public.pc_consent($1::uuid, 'targets', true)`, [link]), pcErr('link_closed'));
  await assert.rejects(as(db, RA, `select public.pc_mark($1::uuid, $2::date, 'd1c', 'cooked', null, null, null)`, [link, last]), pcErr('link_closed'));
  await as(db, RA, `select public.pc_consent($1::uuid, 'targets', false)`, [link]);
  await as(db, RA, `select public.pc_unmark($1::uuid, $2::date, 'd1l')`, [link, last]);
});

// ── 4. a closed collaboration is never reopened automatically ──────────────
test('4. a closed collaboration is not reopened: not by a new payment, a new account, or the server', async () => {
  const { db, MA, RA, link, week } = await setup();
  await setPaidUntil(db, MA, Date.now() - 61 * DAY);
  await as(db, 'service', `insert into public.tokens (email, expires_at, tier, user_id) values ('maria@example.org', $1, 'pro', $2)`, [Date.now() + 30 * DAY, MA]);
  assert.equal((await linkRow(db, link)).closed_reason, 'pro_lapsed', 'the closure is recorded before the new access');
  assert.equal((await stateOf(db, RA, week, link)).state, 'closed');
  assert.equal((await home(db, MA, week)).clients.length, 0);
  await assert.rejects(as(db, 'service', `update public.pro_links set closed_at = null, closed_reason = null where id = $1`, [link]), pcErr('link_closed'));
  await assert.rejects(as(db, 'service', `update public.pro_links set closed_reason = 'pro_deleted' where id = $1`, [link]), pcErr('link_closed'));
  // after the deletion: the closed link stays closed, pro_id stays null
  const s = await setup();
  await deleteAccount(s.db, s.MA);
  await assert.rejects(as(s.db, 'service', `update public.pro_links set closed_at = null, closed_reason = null where id = $1`, [s.link]), pcErr('link_closed'));
  await assert.rejects(s.db.query(`insert into public.pro_links (pro_id, client_id, label, email, requested, token_hash, expires_at, accepted_at, closed_at, closed_reason)
                                   values (null, $1, 'x', 'radu@example.org', '{targets}', $2, now(), now(), null, null)`, [s.RA, h('c')]), /pro_links_owner|category_not_allowed/, 'a link without a professional is never created open');
});

// ── 5. an email change after the 60 days reopens nothing ────────────────────
test('5. changing the email after the 60 days: the due closure is recorded first, nothing reopens', async () => {
  const { db, MA, RA, link, week } = await setup();
  await setPaidUntil(db, MA, Date.now() - 61 * DAY);                       // due, not recorded yet
  assert.equal((await linkRow(db, link)).closed_at, null);
  // someone else's PAID Pro purchase under the new address (no owner, or another owner)
  await db.query(`insert into public.tokens (email, expires_at, tier) values ('new@example.org', $1, 'pro')`, [Date.now() + 365 * DAY]);
  await changeEmail(db, MA, 'new@example.org');
  const l = await linkRow(db, link);
  assert.equal(l.closed_reason, 'pro_lapsed', 'reconciled before the email changed');
  assert.equal((await stateOf(db, RA, week, link)).state, 'closed');
  await assert.rejects(home(db, MA, week), pcErr('pro_inactive'), 'the new address brings no Pro');
  assert.equal((await lapse(db, MA)).active, false);
  // and back again: still closed
  await changeEmail(db, MA, 'maria@example.org');
  assert.equal((await stateOf(db, RA, week, link)).state, 'closed');
});

test('5b. changing the email inside the 60 days: still suspended, the same 60 days, no Pro', async () => {
  const { db, MA, RA, link, week } = await setup();
  const ended = Date.now() - 10 * DAY;
  await setPaidUntil(db, MA, ended);
  await db.query(`insert into public.tokens (email, expires_at, tier) values ('new@example.org', $1, 'pro')`, [Date.now() + 365 * DAY]);
  await changeEmail(db, MA, 'new@example.org');
  const x = await stateOf(db, RA, week, link);
  assert.equal(x.state, 'suspended');
  assert.ok(Math.abs(Date.parse(x.closes_at) - (ended + 60 * DAY)) < 2, 'the 60 days are counted from her own end of access');
  await assert.rejects(home(db, MA, week), pcErr('pro_inactive'));
});

// ── 6. no transfer of someone else's subscription ──────────────────────────
test('6. an email change to an address tied to another Pro subscription transfers nothing', async () => {
  const { db, MA, link, week } = await setup();
  const BO = await addPro(db, 'bogdan@example.org', { name: 'Bogdan', paidUntil: Date.now() + 365 * DAY });
  await db.query(`insert into public.pro_legacy_a1 (user_id) values ($1)`, [BO]);
  await setPaidUntil(db, MA, Date.now() - 1 * DAY);                        // Maria's Pro ended yesterday
  await changeEmail(db, BO, 'bogdan.new@example.org');                    // Bogdan moves away from his old address …
  await changeEmail(db, MA, 'bogdan@example.org');                        // … and Maria takes it
  await assert.rejects(home(db, MA, week), pcErr('pro_inactive'), 'Maria does not get Bogdan\'s Pro');
  assert.equal((await home(db, BO, week)).pro.full_name, 'Bogdan', 'Bogdan keeps his Pro under his new address');
  assert.equal((await lapse(db, MA)).active, false);
  // the rows cannot be moved to her either, not even by the server
  await assert.rejects(as(db, 'service', `update public.tokens set user_id = $1 where user_id = $2`, [MA, BO]), pcErr('pro_owner_fixed'));
  // a token row rewritten to her email still belongs to Bogdan
  await as(db, 'service', `update public.tokens set email = 'bogdan@example.org' where user_id = $1`, [BO]);
  await assert.rejects(home(db, MA, week), pcErr('pro_inactive'));
  assert.equal((await stateOf(db, (await linkRow(db, link)).client_id, week, link)).state, 'suspended');
});

test('6b. a Pro row without an owner (bought under an address, never claimed) grants nobody anything', async () => {
  const db = await proDb({ identity: true });
  const MA = await addPro(db, 'maria@example.org', { paidUntil: null });   // verified, never paid
  await db.query(`insert into public.pro_legacy_a1 (user_id) values ($1)`, [MA]);
  await db.query(`insert into public.tokens (email, expires_at, tier) values ('maria@example.org', null, 'pro')`);   // lifetime, no owner
  await assert.rejects(home(db, MA, await monday(db)), pcErr('pro_inactive'));
});

// ── 7. late or repeated webhook writes cannot reactivate access ─────────────
test('7. a late or repeated payment write cannot hand Pro or a closed collaboration back', async () => {
  const { db, MA, RA, link, week } = await setup();
  await setPaidUntil(db, MA, Date.now() - 61 * DAY);
  // the same ended period written again (a duplicate delivery)
  await setPaidUntil(db, MA, Date.now() - 61 * DAY);
  // an ownerless row arriving late for her address (a checkout without the account id)
  await as(db, 'service', `insert into public.tokens (email, expires_at, tier) values ('maria@example.org', $1, 'pro')`, [Date.now() + 30 * DAY]);
  await assert.rejects(home(db, MA, week), pcErr('pro_inactive'));
  assert.equal((await stateOf(db, RA, week, link)).state, 'closed');
  // the owner is set later on that row (the webhook's claim): the closure was recorded first
  await as(db, 'service', `update public.tokens set user_id = $1 where user_id is null and email = 'maria@example.org'`, [MA]);
  assert.equal((await linkRow(db, link)).closed_reason, 'pro_lapsed');
  assert.equal((await home(db, MA, week)).clients.length, 0, 'paid again: Pro works, the closed client stays closed');
  // a row for a deleted account cannot be claimed
  await deleteAccount(db, MA);
  await assert.rejects(as(db, 'service', `insert into public.tokens (email, expires_at, tier, user_id) values ('x@example.org', null, 'pro', $1)`, [MA]), /foreign key|violates/);
});

test('7b. a Pro → Premium plan switch on her row keeps her Pro history under her account (the 60 days stay)', async () => {
  const { db, MA, RA, link, week } = await setup();
  await as(db, 'service', `update public.tokens set tier = 'premium' where user_id = $1 and tier = 'pro'`, [MA]);
  const x = await stateOf(db, RA, week, link);
  assert.equal(x.state, 'suspended');
  assert.ok(Math.abs(Date.parse(x.closes_at) - (Date.now() + 60 * DAY)) < 5 * 60 * 1000);
  const ended = (await db.query(`select user_id from public.tokens where tier = 'pro' and subscription_status = 'canceled'`)).rows;
  assert.deepEqual(ended.map(r => r.user_id), [MA], 'the ended Pro row keeps the owner');
});

// ── 8. Premium and Pro stay separate ───────────────────────────────────────
test('8. Premium never grants Pro, and Pro rows carry no Premium', async () => {
  const db = await proDb({ identity: true });
  const MA = await addPro(db, 'maria@example.org', { paidUntil: null });
  await db.query(`insert into public.pro_legacy_a1 (user_id) values ($1)`, [MA]);
  await db.query(`insert into public.tokens (email, expires_at, tier, user_id) values ('maria@example.org', null, 'premium', $1)`, [MA]);   // lifetime Premium, owned
  const week = await monday(db);
  await assert.rejects(home(db, MA, week), pcErr('pro_inactive'), 'Premium is not Pro');
  await db.query(`insert into public.tokens (email, expires_at, tier, user_id) values ('maria@example.org', $1, 'pro', $2)`, [Date.now() + DAY, MA]);
  assert.ok(await home(db, MA, week));
  assert.equal((await db.query(`select count(*)::int n from public.tokens where tier = 'pro' and user_id = $1`, [MA])).rows[0].n, 1);
});

// ── rollback ───────────────────────────────────────────────────────────────
test('rollback: refused while collaborations of a deleted professional exist; otherwise restores V3-P3 and can be re-applied', async () => {
  const { db, MA, RA, link, week } = await setup();
  await deleteAccount(db, MA);
  await assert.rejects(db.exec(P3B_ROLLBACK), /V3-P3B rollback refused/);
  await db.exec('rollback').catch(() => {});
  assert.equal((await stateOf(db, RA, week, link)).closed_reason, 'pro_deleted', 'nothing changed');
  // a clean database rolls back and forward
  const s = await setup();
  await s.db.exec(P3B_ROLLBACK);
  await s.db.exec(P3B_ROLLBACK);                                          // re-runnable
  const fns = (await s.db.query(`select p.oid::regprocedure::text f from pg_proc p where p.pronamespace = 'public'::regnamespace
                                   and p.proname in ('pc_pro_paid', 'pc_pro_paid_until', 'pc_settle_lapsed')`)).rows.map(r => r.f).sort();
  assert.deepEqual(fns, ['pc_pro_paid(text)', 'pc_pro_paid_until(text)', 'pc_settle_lapsed(text)']);
  assert.equal((await s.db.query(`select count(*)::int n from information_schema.columns where table_name = 'tokens' and column_name = 'user_id'`)).rows[0].n, 0);
  assert.ok((await home(s.db, s.MA, s.week)).clients.length === 1, 'V3-P3 behaviour back (by email)');
  await s.db.exec(P3B);
  assert.equal((await home(s.db, s.MA, s.week)).clients.length, 1, 're-applied: the owner is filled again from the account');
});
