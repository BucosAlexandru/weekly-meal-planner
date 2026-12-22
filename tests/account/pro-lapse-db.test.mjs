// V3-P3 — D-PRO-9 (owner's decision 22.12.2026, option A, conditions 1–7):
// what happens to collaborations when the professional's Pro access ends.
// Runs the STAGED migrations V3-C1 → F1 → F2 → F3 → P2 → P3 (and the P3
// rollback) on an in-memory PostgreSQL (PGlite). No network, no Supabase
// project touched. Time is simulated through tokens.expires_at (the end of the
// paid access), exactly what the Stripe webhook writes.
//   node --test tests/account/pro-lapse-db.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { proDb, addPro, addUser } from './helpers/household-pg.mjs';

const STAGED = new URL('../../docs/autonomous/reports/staged/', import.meta.url);
const sqlFile = f => fs.readFileSync(new URL(f, STAGED), 'utf8').replace(/\r\n/g, '\n');
const P2 = sqlFile('V3-P2/02-migration.sql');
const P3 = sqlFile('V3-P3/02-migration.sql');
const P3_POST = sqlFile('V3-P3/03-postcheck-readonly.sql');
const P3_ROLLBACK = sqlFile('V3-P3/04-rollback.sql');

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
const CATS = ['targets', 'restrictions', 'feedback', 'adherence'];

const home = async (db, who, week) => (await one(db, who, `select public.pc_home($1::date) s`, [week])).s;
const mine = async (db, who, week) => (await one(db, who, `select public.pc_mine($1::date) s`, [week])).s;
const lapse = async (db, who) => (await one(db, who, `select public.pc_pro_lapse() s`)).s;
const exportOf = async (db, who) => (await one(db, who, `select public.pc_export() s`)).s;
// the Stripe webhook's writes, as the server (service role): the end of the paid access
const setPaidUntil = (db, email, ms) => as(db, 'service', `update public.tokens set expires_at = $2 where lower(email) = $1 and tier = 'pro'`, [email, ms]);
const newPayment = (db, email, ms) => as(db, 'service', `insert into public.tokens (email, expires_at, tier) values ($1, $2, 'pro')`, [email, ms]);

// Maria (verified dietitian, Pro paid for 30 days) and her client Radu, with a
// plan published last week and Radu's mark on Monday's lunch.
async function setup() {
  const db = await proDb();
  await db.exec(P2);
  await db.exec(P3);
  const MA = await addPro(db, 'maria@example.org', { paidUntil: Date.now() + 30 * DAY });
  await db.query(`insert into public.pro_legacy_a1 (user_id) values ($1)`, [MA]);   // verified before V3-P2: all categories
  const RA = await addUser(db, 'radu@example.org');
  const link = (await one(db, MA, `select public.pc_invite('radu@example.org', 'Radu T.', $1::text[], $2, 7) id`, [CATS, h('a')])).id;
  await as(db, RA, `select public.pc_accept($1, $2::text[])`, [h('a'), CATS]);
  const week = await monday(db);
  const last = plusDays(week, -7);
  await as(db, MA, `select public.pc_set_targets($1::uuid, 1400, 90, null, null)`, [link]);
  await as(db, MA, `select public.pc_save_plan($1::uuid, $2::date, $3::jsonb, null)`, [link, last, JSON.stringify(MEALS)]);
  await as(db, MA, `select public.pc_publish($1::uuid, $2::date)`, [link, last]);
  await as(db, RA, `select public.pc_mark($1::uuid, $2::date, 'd1l', 'cooked', 5, true, 'Foarte bună')`, [link, last]);
  return { db, MA, RA, link, week, last };
}
const stateOf = async (db, RA, week, link) => (await mine(db, RA, week)).pros.find(p => p.id === link);
const counts = async (db, link) => (await db.query(`select (select count(*)::int from public.pro_plans where link_id = $1) plans,
  (select count(*)::int from public.pro_marks where link_id = $1) marks,
  (select count(*)::int from public.pro_link_consents where link_id = $1) consents,
  (select count(*)::int from public.pro_access_log where link_id = $1) log`, [link])).rows[0];

test('migration: idempotent, post-check all true, rollback restores V3-F3/P2 exactly and can be re-applied', async () => {
  const { db, link } = await setup();
  await db.exec(P3);                                                 // second run changes nothing
  const post = (await db.query(P3_POST)).rows[0];
  for (const [k, v] of Object.entries(post)) if (k !== 'closed_now') assert.equal(v, true, k);
  const authFns = async () => (await db.query(`select count(*)::int n from pg_proc where pronamespace = 'public'::regnamespace
                                 and proname like 'pc\\_%' and has_function_privilege('authenticated', oid, 'execute')`)).rows[0].n;
  assert.equal(await authFns(), 19, 'the 18 of V3-F3 + pc_pro_lapse');
  await db.exec(P3_ROLLBACK);
  assert.equal(await authFns(), 18);
  assert.equal((await db.query(`select count(*)::int n from information_schema.columns where table_name = 'pro_links' and column_name in ('closed_at','closed_reason')`)).rows[0].n, 0);
  assert.equal((await db.query(`select count(*)::int n from pg_trigger where tgname in ('tokens_pro_settle','pro_links_closed_guard')`)).rows[0].n, 0);
  for (const fn of ['pc_my_link', 'pc_end', 'pc_home', 'pc_invite', 'pc_accept', 'pc_mine', 'pc_consent', 'pc_mark', 'pc_export'])
    assert.ok(!/closed|pc_link_state/.test((await db.query(`select pg_get_functiondef(oid) d from pg_proc where proname = $1 and pronamespace = 'public'::regnamespace`, [fn])).rows[0].d), `${fn} restored`);
  assert.equal((await counts(db, link)).plans, 1, 'no data lost by the rollback');
  await db.exec(P3);
  for (const [k, v] of Object.entries((await db.query(P3_POST)).rows[0])) if (k !== 'closed_now') assert.equal(v, true, `after re-apply: ${k}`);
});

test('the end of paid access suspends at once in the database: the professional is stopped, the client keeps everything', async () => {
  const { db, MA, RA, link, week, last } = await setup();
  assert.equal((await stateOf(db, RA, week, link)).state, 'active');
  const paidUntil = Date.now() - 1000;                               // canceled now: the webhook writes "now"
  await setPaidUntil(db, 'maria@example.org', paidUntil);
  await assert.rejects(home(db, MA, week), pcErr('pro_inactive'));
  await assert.rejects(as(db, MA, `select public.pc_client($1::uuid, $2::date)`, [link, week]), pcErr('pro_inactive'));
  await assert.rejects(as(db, MA, `select public.pc_set_targets($1::uuid, 1500, 90, null, null)`, [link]), pcErr('pro_inactive'));
  await assert.rejects(as(db, MA, `select public.pc_invite('ana@example.org', 'Ana', $1::text[], $2, 7)`, [CATS, h('b')]), pcErr('pro_inactive'));
  const before = await counts(db, link);
  // the client: state and the date it closes, data readable, own actions work
  const s = await stateOf(db, RA, week, link);
  assert.equal(s.state, 'suspended');
  assert.equal(Date.parse(s.closes_at), paidUntil + 60 * DAY, 'closes 60 days after the paid access ended');
  assert.equal((await mine(db, RA, last)).pros[0].plan.d1l.label, 'Ciorbă', 'the published plan stays readable');
  assert.equal((await exportOf(db, RA)).as_client[0].state, 'suspended');
  await as(db, RA, `select public.pc_mark($1::uuid, $2::date, 'd1c', 'skipped', null, null, null)`, [link, last]);
  await as(db, RA, `select public.pc_consent($1::uuid, 'feedback', false)`, [link]);
  await as(db, RA, `select public.pc_consent($1::uuid, 'feedback', true)`, [link]);
  // the professional's own information (works unpaid, no client data)
  const lp = await lapse(db, MA);
  assert.deepEqual([lp.active, lp.suspended, lp.closed], [false, 1, 0]);
  assert.equal(Date.parse(lp.closes_at), Date.parse(s.closes_at));
  assert.ok(!JSON.stringify(lp).includes('radu'), 'no client data in the lapse information');
  assert.deepEqual((await counts(db, link)).plans, before.plans);
  // the client may end it at any time
  await as(db, RA, `select public.pc_leave($1::uuid)`, [link]);
  assert.equal((await mine(db, RA, week)).pros.length, 0);
});

test('a failed payment is not the end of the access: while Stripe retries (past_due) the period end stays and nothing is suspended', async () => {
  const { db, MA, RA, link, week } = await setup();
  // invoice.payment_failed → the webhook re-reads the subscription: past_due is a live state, expires_at = the period end (future)
  await as(db, 'service', `update public.tokens set subscription_status = 'past_due' where lower(email) = 'maria@example.org'`);
  assert.equal((await stateOf(db, RA, week, link)).state, 'active');
  assert.equal((await home(db, MA, week)).clients.length, 1);
  assert.equal((await lapse(db, MA)).active, true);
});

test('renewing within the 60 days resumes only what is still valid: consents withdrawn meanwhile stay withdrawn; an expired verification blocks', async () => {
  const { db, MA, RA, link, week } = await setup();
  await setPaidUntil(db, 'maria@example.org', Date.now() - 20 * DAY);
  assert.equal((await stateOf(db, RA, week, link)).state, 'suspended');
  await as(db, RA, `select public.pc_consent($1::uuid, 'targets', false)`, [link]);         // withdrawn while suspended
  await newPayment(db, 'maria@example.org', Date.now() + 30 * DAY);                       // renews on day 20
  assert.equal((await stateOf(db, RA, week, link)).state, 'active');
  const c = (await home(db, MA, week)).clients[0];
  assert.equal(c.id, link);
  assert.ok(!c.consents.includes('targets') && c.targets === undefined, 'a withdrawn consent is not given back by the renewal');
  assert.equal((await db.query(`select kcal from public.pro_links where id = $1`, [link])).rows[0].kcal, null, 'what she wrote under it was deleted');
  // verification past its date during the suspension: renewing the payment is not enough
  await db.transaction(async tx => {
    await tx.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', true)`);
    await tx.query(`update public.professional_profiles set reverify_by = now() - interval '1 day' where user_id = $1`, [MA]);
  });
  await assert.rejects(home(db, MA, week), pcErr('pro_not_verified'));
  await assert.rejects(as(db, MA, `select public.pc_client($1::uuid, $2::date)`, [link, week]), pcErr('pro_not_verified'));
});

test('after 60 days the collaboration closes: nothing is deleted, the client keeps reading, exporting and deciding; no new consent or mark', async () => {
  const { db, MA, RA, link, week, last } = await setup();
  const before = await counts(db, link);
  const paidUntil = Date.now() - 61 * DAY;
  await setPaidUntil(db, 'maria@example.org', paidUntil);
  const s = await stateOf(db, RA, week, link);
  assert.equal(s.state, 'closed');
  assert.equal(Date.parse(s.closed_at), paidUntil + 60 * DAY);
  assert.deepEqual(await counts(db, link), before, 'plans, marks, consent history and access log are all kept');
  assert.equal((await mine(db, RA, last)).pros[0].plan.d1c.label, 'Mușchi la cuptor');
  const ex = (await exportOf(db, RA)).as_client[0];
  assert.deepEqual([ex.state, ex.published_plans.length, ex.your_marks.length], ['closed', 1, 1]);
  await assert.rejects(as(db, RA, `select public.pc_consent($1::uuid, 'restrictions', true)`, [link]), pcErr('link_closed'));
  await as(db, RA, `select public.pc_consent($1::uuid, 'restrictions', false)`, [link]);   // withdrawing always works
  await assert.rejects(as(db, RA, `select public.pc_mark($1::uuid, $2::date, 'd1c', 'cooked', null, null, null)`, [link, last]), pcErr('link_closed'));
  await as(db, RA, `select public.pc_unmark($1::uuid, $2::date, 'd1l')`, [link, last]);    // removing her own mark works
  const lp = await lapse(db, MA);
  assert.deepEqual([lp.active, lp.suspended, lp.closed], [false, 0, 1]);
  await as(db, RA, `select public.pc_leave($1::uuid)`, [link]);                             // and she can delete it all
  assert.equal((await counts(db, link)).plans, 0);
});

test('a closed collaboration is never reopened: not by a new payment, not by a renewed row, not by the professional', async () => {
  const { db, MA, RA, link, week } = await setup();
  await setPaidUntil(db, 'maria@example.org', Date.now() - 61 * DAY);
  await newPayment(db, 'maria@example.org', Date.now() + 30 * DAY);           // pays again on day 61
  const row = (await db.query(`select closed_at, closed_reason from public.pro_links where id = $1`, [link])).rows[0];
  assert.ok(row.closed_at, 'the closure was recorded before the new access was written');
  assert.equal(row.closed_reason, 'pro_lapsed');
  assert.equal((await stateOf(db, RA, week, link)).state, 'closed');
  const hm = await home(db, MA, week);                                          // paid and verified again
  assert.deepEqual([hm.clients.length, hm.closed], [0, 1], 'she does not see the client, only how many closed');
  await assert.rejects(as(db, MA, `select public.pc_client($1::uuid, $2::date)`, [link, week]), pcErr('not_found'));
  await assert.rejects(as(db, MA, `select public.pc_set_targets($1::uuid, 1500, 90, null, null)`, [link]), pcErr('not_found'));
  await assert.rejects(as(db, MA, `select public.pc_rename($1::uuid, 'X')`, [link]), pcErr('not_found'));
  await assert.rejects(as(db, MA, `select public.pc_end($1::uuid)`, [link]), pcErr('not_found'), 'she cannot delete the client\'s data');
  assert.ok(!JSON.stringify((await exportOf(db, MA)).as_professional).includes('Ciorbă'), 'her export never had the client\'s meals');
  // the closure cannot be undone, not even by the server
  await assert.rejects(as(db, 'service', `update public.pro_links set closed_at = null, closed_reason = null where id = $1`, [link]), pcErr('link_closed'));
  // renewing by UPDATE of the same row (the webhook's usual write) changes nothing
  await setPaidUntil(db, 'maria@example.org', Date.now() + 90 * DAY);
  assert.equal((await stateOf(db, RA, week, link)).state, 'closed');
});

test('the renewal path by UPDATE also records the closure; lifetime access never lapses; Premium rows never touch collaborations', async () => {
  const { db, RA, link, week } = await setup();
  await setPaidUntil(db, 'maria@example.org', Date.now() - 70 * DAY);
  await setPaidUntil(db, 'maria@example.org', Date.now() + 30 * DAY);         // the same row extended (customer.subscription.updated)
  assert.equal((await stateOf(db, RA, week, link)).state, 'closed');
  // lifetime
  const db2 = (await setup());
  await setPaidUntil(db2.db, 'maria@example.org', null);
  assert.equal((await stateOf(db2.db, db2.RA, db2.week, db2.link)).state, 'active');
  assert.equal(await one(db2.db, 'service', `select public.pc_settle_lapsed('maria@example.org') n`).then(r => r.n), 0);
  // a Premium row of the professional's email (tier null) is not Pro access and closes nothing
  await setPaidUntil(db2.db, 'maria@example.org', Date.now() - 61 * DAY);
  await as(db2.db, 'service', `insert into public.tokens (email, expires_at) values ('maria@example.org', $1)`, [Date.now() + 30 * DAY]);
  assert.equal((await db2.db.query(`select closed_at from public.pro_links where id = $1`, [db2.link])).rows[0].closed_at, null, 'no closure recorded by a Premium row');
  assert.equal((await stateOf(db2.db, db2.RA, db2.week, db2.link)).state, 'closed', 'still closed by the rule (Pro is what counts)');
  void RA;
});

test('isolation: another professional and another client see nothing; the state functions are not callable by users', async () => {
  const { db, MA, RA, link, week } = await setup();
  const IO = await addPro(db, 'ion@example.org', { paidUntil: Date.now() + 30 * DAY });
  await db.query(`insert into public.pro_legacy_a1 (user_id) values ($1)`, [IO]);
  const EL = await addUser(db, 'elena@example.org');
  await setPaidUntil(db, 'maria@example.org', Date.now() - 61 * DAY);
  assert.deepEqual([(await lapse(db, IO)).closed, (await lapse(db, IO)).suspended], [0, 0], 'Ion sees only his own counts');
  assert.equal((await home(db, IO, week)).clients.length, 0);
  await assert.rejects(as(db, IO, `select public.pc_client($1::uuid, $2::date)`, [link, week]), pcErr('not_found'));
  assert.equal((await mine(db, EL, week)).pros.length, 0);
  await assert.rejects(as(db, EL, `select public.pc_leave($1::uuid)`, [link]), pcErr('not_found'));
  await assert.rejects(as(db, EL, `select public.pc_consent($1::uuid, 'targets', false)`, [link]), pcErr('not_found'));
  for (const sql of [`select public.pc_settle_lapsed('maria@example.org')`, `select public.pc_pro_paid_until('maria@example.org')`,
                     `select public.pc_link_state(l) from public.pro_links l`]) {
    await assert.rejects(as(db, RA, sql), /permission denied/, sql);
  }
  await assert.rejects(as(db, 'anon', `select public.pc_pro_lapse()`), /permission denied/);
  await assert.rejects(as(db, RA, `select public.pc_pro_lapse()`), pcErr('not_pro'), 'a client is not a professional');
  void MA;
});

test('concurrency: renewal, consent changes and leaving at the same moment end in one consistent state', async () => {
  // PGlite runs one transaction at a time, so this proves the outcome of every
  // interleaving it schedules, not real parallel locking. On PostgreSQL the two
  // serialise on the link row: pc_consent takes it FOR UPDATE and the payment's
  // trigger (pc_settle_lapsed) UPDATEs it; either order ends closed, because a
  // link 60 days past due is computed as closed before the closure is recorded.
  // NOT run as a parallel test on Supabase TEST.
  for (const order of [0, 1, 2]) {
    const { db, MA, RA, link, week } = await setup();
    await setPaidUntil(db, 'maria@example.org', Date.now() - 61 * DAY);
    const ops = {
      pay: () => newPayment(db, 'maria@example.org', Date.now() + 30 * DAY),
      grant: () => as(db, RA, `select public.pc_consent($1::uuid, 'restrictions', true)`, [link]).catch(e => e),
      withdraw: () => as(db, RA, `select public.pc_consent($1::uuid, 'feedback', false)`, [link]),
    };
    const names = Object.keys(ops);
    const rotated = names.slice(order).concat(names.slice(0, order));
    const res = Object.fromEntries(await Promise.all(rotated.map(async n => [n, await ops[n]()])));
    assert.ok(res.grant instanceof Error && /pc:link_closed/.test(res.grant.message), `order ${order} (${rotated}): a grant on a closed collaboration is refused`);
    assert.equal((await stateOf(db, RA, week, link)).state, 'closed', `order ${order}`);
    assert.equal((await home(db, MA, week)).clients.length, 0, `order ${order}`);
    assert.ok((await db.query(`select closed_at from public.pro_links where id = $1`, [link])).rows[0].closed_at, `order ${order}: closure recorded`);
  }
  // two payments at once: one closure, no error
  const { db, link } = await setup();
  await setPaidUntil(db, 'maria@example.org', Date.now() - 61 * DAY);
  await Promise.all([newPayment(db, 'maria@example.org', Date.now() + 30 * DAY), newPayment(db, 'maria@example.org', Date.now() + 31 * DAY)]);
  assert.equal((await db.query(`select count(*)::int n from public.pro_links where id = $1 and closed_reason = 'pro_lapsed'`, [link])).rows[0].n, 1);
});

test('after a closure only a NEW invitation, accepted by the client, starts a new collaboration; the closed one stays closed and apart', async () => {
  const { db, MA, RA, link, week } = await setup();
  await setPaidUntil(db, 'maria@example.org', Date.now() - 61 * DAY);
  await newPayment(db, 'maria@example.org', Date.now() + 30 * DAY);
  assert.equal((await home(db, MA, week)).clients.length, 0, 'nothing comes back by itself');
  const fresh = (await one(db, MA, `select public.pc_invite('radu@example.org', 'Radu T.', $1::text[], $2, 7) id`, [['feedback'], h('c')])).id;
  assert.notEqual(fresh, link);
  await as(db, RA, `select public.pc_accept($1, $2::text[])`, [h('c'), ['feedback']]);
  const pros = (await mine(db, RA, week)).pros;
  assert.deepEqual(pros.map(p => [p.id, p.state]), [[link, 'closed'], [fresh, 'active']]);
  const c = (await home(db, MA, week)).clients;
  assert.deepEqual(c.map(x => x.id), [fresh], 'she sees only the new collaboration');
  assert.deepEqual(c[0].consents, ['feedback'], 'with only the consents given now');
  assert.equal(c[0].targets, undefined, 'nothing from the closed collaboration (targets, plans) is carried over');
  await assert.rejects(as(db, MA, `select public.pc_client($1::uuid, $2::date)`, [link, week]), pcErr('not_found'));
  // a second open link for the same pair is still impossible
  const again = await one(db, MA, `select public.pc_invite('radu@example.org', 'Radu', $1::text[], $2, 7) id`, [['feedback'], h('d')]).catch(e => e);
  assert.ok(again instanceof Error && /pc:already_client/.test(again.message));
});

// ── independent review, 22.12.2026 ─────────────────────────────────────────
test('a collaboration 60 days past due cannot be deleted by the professional, even before any payment recorded the closure', async () => {
  const { db, MA, RA, link, week } = await setup();
  await setPaidUntil(db, 'maria@example.org', Date.now() - 61 * DAY);      // the trigger settled under the OLD rows: nothing recorded yet
  assert.equal((await db.query(`select closed_at from public.pro_links where id = $1`, [link])).rows[0].closed_at, null, 'precondition: not recorded');
  const before = await counts(db, link);
  await assert.rejects(as(db, MA, `select public.pc_end($1::uuid)`, [link]), pcErr('not_found'));
  assert.deepEqual(await counts(db, link), before, 'the client\'s plans, marks, consents and log are all kept');
  // (the refusal rolls its transaction back, so the closure stays computed; the next payment records it)
  assert.equal((await stateOf(db, RA, week, link)).state, 'closed');
  await newPayment(db, 'maria@example.org', Date.now() + 30 * DAY);
  assert.equal((await db.query(`select closed_reason from public.pro_links where id = $1`, [link])).rows[0].closed_reason, 'pro_lapsed');
  await assert.rejects(as(db, MA, `select public.pc_end($1::uuid)`, [link]), pcErr('not_found'), 'still refused once recorded and paid again');
  assert.deepEqual(await counts(db, link), before);
  // a suspended (not yet closed) collaboration may still be ended by the professional
  const s = await setup();
  await setPaidUntil(s.db, 'maria@example.org', Date.now() - 10 * DAY);
  await as(s.db, s.MA, `select public.pc_end($1::uuid)`, [s.link]);
  assert.equal((await mine(s.db, s.RA, s.week)).pros.length, 0);
});

test('after the closure the professional\'s export no longer shows the client\'s current consents', async () => {
  const { db, MA } = await setup();
  const open = (await exportOf(db, MA)).as_professional.find(x => x.state === 'active');
  assert.deepEqual(open.consents_now, [...CATS].sort());
  await setPaidUntil(db, 'maria@example.org', Date.now() - 61 * DAY);
  const closed = (await exportOf(db, MA)).as_professional[0];
  assert.equal(closed.state, 'closed');
  assert.equal(closed.consents_now, null);
});

test('the rollback refuses to reopen recorded closures unless the operator confirms', async () => {
  const { db, link } = await setup();
  await setPaidUntil(db, 'maria@example.org', Date.now() - 61 * DAY);
  await newPayment(db, 'maria@example.org', Date.now() + 30 * DAY);   // the payment records the closure
  await assert.rejects(db.exec(P3_ROLLBACK), /V3-P3 rollback refused: 1 closed/);
  await db.exec('rollback');                                          // the script's own transaction is aborted, as in the SQL editor
  assert.equal((await db.query(`select count(*)::int n from pg_trigger where tgname = 'tokens_pro_settle'`)).rows[0].n, 1, 'nothing was changed');
  assert.ok((await db.query(`select closed_at from public.pro_links where id = $1`, [link])).rows[0].closed_at);
  await db.exec(`set mp.p3_rollback_reopen = 'yes'; ${P3_ROLLBACK}`);
  assert.equal((await db.query(`select count(*)::int n from information_schema.columns where table_name = 'pro_links' and column_name = 'closed_at'`)).rows[0].n, 0);
});

// ── final review, 22.12.2026 ───────────────────────────────────────────────
test('a Pro -> Premium plan switch (the same row rewritten) ends Pro now and keeps the 60 days; nothing closes early', async () => {
  const { db, MA, RA, link, week } = await setup();
  await db.query(`update public.pro_links set accepted_at = now() - interval '200 days' where id = $1`, [link]);  // accepted long ago
  const t0 = Date.now();
  await as(db, 'service', `update public.tokens set tier = 'premium' where lower(email) = 'maria@example.org' and tier = 'pro'`);
  const s = await stateOf(db, RA, week, link);
  assert.equal(s.state, 'suspended', 'suspended, not closed from the acceptance date');
  const closes = Date.parse(s.closes_at);
  assert.ok(closes >= t0 + 60 * DAY - 5000 && closes <= Date.now() + 60 * DAY + 5000, 'closes 60 days after the switch');
  await assert.rejects(home(db, MA, week), pcErr('pro_inactive'));
  const ended = (await db.query(`select expires_at, subscription_status from public.tokens where lower(email) = 'maria@example.org' and tier = 'pro'`)).rows;
  assert.equal(ended.length, 1, 'one ended Pro row keeps the history');
  assert.equal(ended[0].subscription_status, 'canceled', 'an ended row (no Stripe ids: the trigger sets none)');
  // switching back to Pro within the 60 days resumes it
  await newPayment(db, 'maria@example.org', Date.now() + 30 * DAY);
  assert.equal((await stateOf(db, RA, week, link)).state, 'active');
});

test('a Pro row whose email changes keeps the old email\'s Pro history (no early closure)', async () => {
  const { db, RA, link, week } = await setup();
  await db.query(`update public.pro_links set accepted_at = now() - interval '200 days' where id = $1`, [link]);
  await as(db, 'service', `update public.tokens set email = 'other@example.org' where lower(email) = 'maria@example.org' and tier = 'pro'`);
  assert.equal((await stateOf(db, RA, week, link)).state, 'suspended');
});

test('a Pro row that stays Pro (renewal, status change) adds no history row', async () => {
  const { db } = await setup();
  await setPaidUntil(db, 'maria@example.org', Date.now() + 60 * DAY);
  await as(db, 'service', `update public.tokens set subscription_status = 'active' where lower(email) = 'maria@example.org'`);
  assert.equal((await db.query(`select count(*)::int n from public.tokens where lower(email) = 'maria@example.org'`)).rows[0].n, 1);
});

test('the rollback can run twice', async () => {
  const { db } = await setup();
  await db.exec(P3_ROLLBACK);
  await db.exec(P3_ROLLBACK);
  await db.exec(P3);
  for (const [k, v] of Object.entries((await db.query(P3_POST)).rows[0])) if (k !== 'closed_now') assert.equal(v, true, k);
});

test('the plan switch is suspended at once, also inside the transaction that wrote it', async () => {
  const { db, link } = await setup();
  const r = await db.transaction(async tx => {
    await tx.exec(`set local role service_role`);
    await tx.query(`update public.tokens set tier = 'premium' where lower(email) = 'maria@example.org' and tier = 'pro'`);
    return (await tx.query(`select public.pc_link_state(l)->>'state' s from public.pro_links l where id = $1`, [link])).rows[0].s;
  });
  assert.equal(r, 'suspended');
});
