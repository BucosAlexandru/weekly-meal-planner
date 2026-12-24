// V3-P3D — cap on the past_due grace for Pro (owner's decision 24.12.2026:
// "Da, 30 de zile"). A Pro row with a payment outstanding (tokens.paid_until,
// V3-P3C) gives access at most 30 days past its paid end, whatever the Stripe
// retry settings; the collaborations are then suspended and close 60 days after
// the last paid period (unchanged). A recovered payment restores the access.
// Runs the STAGED migrations V3-C1 → … → P3C → P3D (and the P3D rollback) on
// an in-memory PostgreSQL (PGlite). No network, no Supabase project touched.
//   node --test tests/account/pro-pastdue-cap-db.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { proDb, addPro, addUser } from './helpers/household-pg.mjs';

const STAGED = new URL('../../docs/autonomous/reports/staged/', import.meta.url);
const sqlFile = f => fs.readFileSync(new URL(f, STAGED), 'utf8').replace(/\r\n/g, '\n');

const DAY = 864e5;
const h = n => String(n).repeat(64).slice(0, 64);
async function as(db, who, sql, params = []) {
  const claims = who === 'service' ? { role: 'service_role' } : { sub: who, role: 'authenticated' };
  return db.transaction(async tx => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    await tx.exec(`set local role ${who === 'service' ? 'service_role' : 'authenticated'}`);
    return tx.query(sql, params);
  });
}
const one = async (db, who, sql, params) => (await as(db, who, sql, params)).rows[0];
const monday = async db => (await db.query(`select date_trunc('week', current_date)::date::text d`)).rows[0].d;
const mine = async (db, who, week) => (await one(db, who, `select public.pc_mine($1::date) s`, [week])).s;
const lapse = async (db, who) => (await one(db, who, `select public.pc_pro_lapse() s`)).s;
const home = async (db, who, week) => (await one(db, who, `select public.pc_home($1::date) s`, [week])).s;
const stateOf = async (db, RA, week, link) => (await mine(db, RA, week)).pros.find(p => p.id === link);
const paid = async (db, uid) => (await one(db, 'service', `select public.pc_pro_paid($1) p`, [uid])).p;
const CATS = ['targets', 'restrictions', 'feedback', 'adherence'];
const webhookWrites = (db, uid, cols) => as(db, 'service',
  `update public.tokens set ${Object.keys(cols).map((k, i) => `${k} = $${i + 2}`).join(', ')} where user_id = $1 and tier = 'pro'`,
  [uid, ...Object.values(cols)]);
const linkRow = async (db, link) => (await db.query(`select closed_at, closed_reason from public.pro_links where id = $1`, [link])).rows[0];

async function setup(opts = { pastDueCap: true }) {
  const db = await proDb(opts);
  const MA = await addPro(db, 'maria@example.org', { paidUntil: Date.now() + 30 * DAY });
  await db.query(`insert into public.pro_legacy_a1 (user_id) values ($1)`, [MA]);
  const RA = await addUser(db, 'radu@example.org');
  const link = (await one(db, MA, `select public.pc_invite('radu@example.org', 'Radu', $1::text[], $2, 7) id`, [CATS, h('a')])).id;
  await as(db, RA, `select public.pc_accept($1, $2::text[])`, [h('a'), CATS]);
  return { db, MA, RA, link, week: await monday(db) };
}

test('past_due within 30 days of the last paid period: access stays (Stripe is retrying)', async () => {
  const { db, MA, RA, link, week } = await setup();
  const P = Date.now() - 29 * DAY;
  await webhookWrites(db, MA, { subscription_status: 'past_due', expires_at: Date.now() + 20 * DAY, paid_until: P });
  assert.equal(await paid(db, MA), true);
  assert.equal((await stateOf(db, RA, week, link)).state, 'active');
  assert.equal((await home(db, MA, week)).clients.length, 1);
  const lp = await lapse(db, MA);
  assert.equal(lp.active, true);
  assert.equal(Date.parse(lp.paid_until), P + 30 * DAY, "the access runs to the cap, not to the end of the Stripe retries");
});

test('past_due 31 days after the last paid period: access ends at day 30 even though Stripe still retries', async () => {
  const { db, MA, RA, link, week } = await setup();
  const P = Date.now() - 31 * DAY;
  await webhookWrites(db, MA, { subscription_status: 'past_due', expires_at: Date.now() + 20 * DAY, paid_until: P });
  assert.equal(await paid(db, MA), false, 'no Pro without payment past 30 days');
  const s = await stateOf(db, RA, week, link);
  assert.equal(s.state, 'suspended');
  assert.equal(Date.parse(s.closes_at), P + 60 * DAY, 'still closes 60 days after the last paid period');
  await assert.rejects(home(db, MA, week), /pc:pro_inactive\b/, 'professional features suspended');
  const lp = await lapse(db, MA);
  assert.equal(lp.active, false);
  assert.equal(Date.parse(lp.paid_until), P + 30 * DAY, 'the access ended at the cap');
  assert.equal(Date.parse(lp.closes_at), P + 60 * DAY);
  assert.equal(lp.suspended, 1);
});

test('the retries outlast 60 days: closed 60 days after the last payment, recorded by the write', async () => {
  const { db, MA, RA, link, week } = await setup();
  const P = Date.now() - 70 * DAY;
  await webhookWrites(db, MA, { subscription_status: 'past_due', expires_at: Date.now() + 5 * DAY, paid_until: P });
  const s = await stateOf(db, RA, week, link);
  assert.equal(s.state, 'closed');
  assert.equal(Date.parse(s.closed_at), P + 60 * DAY, 'not at the end of the Stripe retries');
  const row = await linkRow(db, link);
  assert.equal(row.closed_reason, 'pro_lapsed');
  assert.equal(row.closed_at.getTime(), P + 60 * DAY);
});

test('the payment recovers after the cap: access back at once (webhook clears paid_until)', async () => {
  const { db, MA, RA, link, week } = await setup();
  await webhookWrites(db, MA, { subscription_status: 'past_due', expires_at: Date.now() + 20 * DAY, paid_until: Date.now() - 40 * DAY });
  assert.equal(await paid(db, MA), false);
  await webhookWrites(db, MA, { subscription_status: 'active', expires_at: Date.now() + 25 * DAY, paid_until: null });
  assert.equal(await paid(db, MA), true);
  assert.equal((await stateOf(db, RA, week, link)).state, 'active');
});

test('paid up rows, lifetime rows and seconds are unaffected / read as before', async () => {
  const { db, MA } = await setup();
  await webhookWrites(db, MA, { subscription_status: 'active', expires_at: Date.now() + 200 * DAY, paid_until: null });
  assert.equal(await paid(db, MA), true, 'no payment outstanding: up to expires_at');
  await webhookWrites(db, MA, { subscription_status: 'past_due', expires_at: Math.floor((Date.now() + 20 * DAY) / 1000), paid_until: Math.floor((Date.now() - 31 * DAY) / 1000) });
  assert.equal(await paid(db, MA), false, 'seconds: capped as ms');
  await webhookWrites(db, MA, { paid_until: Math.floor((Date.now() - 10 * DAY) / 1000) });
  // the earliest paid end is kept (V3-P3C), so it stays capped
  assert.equal(await paid(db, MA), false);
  await as(db, 'service', `insert into public.tokens (email, user_id, expires_at, paid_until, tier) values ('maria@example.org', $1, null, $2, 'pro')`, [MA, Date.now() - 90 * DAY]);
  assert.equal(await paid(db, MA), true, 'a lifetime row is never capped');
});

test('a trial carries paid_until (nothing paid yet) but is not capped: only past_due / unpaid are', async () => {
  const { db, MA, RA, link, week } = await setup();
  await webhookWrites(db, MA, { subscription_status: 'trialing', expires_at: Date.now() + 20 * DAY, paid_until: Date.now() - 40 * DAY });
  assert.equal(await paid(db, MA), true);
  assert.equal((await stateOf(db, RA, week, link)).state, 'active');
  await webhookWrites(db, MA, { subscription_status: 'unpaid' });
  assert.equal(await paid(db, MA), false, 'unpaid is capped too');
});

test('the cap never extends access: expires_at earlier than paid_until + 30 days wins', async () => {
  const { db, MA } = await setup();
  await webhookWrites(db, MA, { subscription_status: 'canceled', expires_at: Date.now() - DAY, paid_until: Date.now() - 10 * DAY });
  assert.equal(await paid(db, MA), false);
});

test('two rows: a paid-up later row keeps access, an outstanding one alone does not', async () => {
  const { db, MA } = await setup();
  await webhookWrites(db, MA, { subscription_status: 'past_due', expires_at: Date.now() + 20 * DAY, paid_until: Date.now() - 45 * DAY });
  assert.equal(await paid(db, MA), false);
  await as(db, 'service', `insert into public.tokens (email, user_id, expires_at, tier, subscription_status) values ('maria@example.org', $1, $2, 'pro', 'active')`, [MA, Date.now() + 30 * DAY]);
  assert.equal(await paid(db, MA), true);
});

test('Premium rows are not touched by the cap', async () => {
  const { db, MA } = await setup();
  await as(db, 'service', `insert into public.tokens (email, user_id, expires_at, paid_until, tier, subscription_status) values ('maria@example.org', null, $1, $2, 'premium', 'past_due')`, [Date.now() + 20 * DAY, Date.now() - 45 * DAY]);
  const row = (await db.query(`select expires_at from public.tokens where tier = 'premium'`)).rows[0];
  assert.ok(Number(row.expires_at) > Date.now(), 'the Premium row is unchanged');
  assert.equal(await paid(db, MA), true, 'and the Pro access is the Pro row\'s');
});

test('migration: precheck, idempotent, postcheck all true, records due closures; rollback restores V3-P3C', async () => {
  const { db, MA, RA, link, week } = await setup({ paidBase: true });
  const pre = (await db.exec(sqlFile('V3-P3D/01-precheck-readonly.sql'))).at(-1).rows[0];
  assert.equal(pre.already_applied, false);
  const P = Date.now() - 70 * DAY;
  await webhookWrites(db, MA, { subscription_status: 'past_due', expires_at: Date.now() + 5 * DAY, paid_until: P });
  assert.equal((await stateOf(db, RA, week, link)).state, 'active', 'V3-P3C: active while Stripe retries');
  assert.equal((await db.exec(sqlFile('V3-P3D/01-precheck-readonly.sql'))).at(-1).rows[0].pro_rows_shortened, 1);
  await db.exec(sqlFile('V3-P3D/02-migration.sql'));
  await db.exec(sqlFile('V3-P3D/02-migration.sql'));   // idempotent
  const post = (await db.exec(sqlFile('V3-P3D/03-postcheck-readonly.sql'))).at(-1).rows[0];
  for (const [k, v] of Object.entries(post)) assert.equal(v, true, k);
  const row = await linkRow(db, link);
  assert.equal(row.closed_reason, 'pro_lapsed', 'the migration records what the cap made due');
  assert.equal(row.closed_at.getTime(), P + 60 * DAY);
  // a second professional, within the 60 days: suspended under P3D, active again after the rollback
  const MB = await addPro(db, 'ana@example.org', { paidUntil: Date.now() + 30 * DAY });
  await db.query(`insert into public.pro_legacy_a1 (user_id) values ($1)`, [MB]);
  const RB = await addUser(db, 'ion@example.org');
  const l2 = (await one(db, MB, `select public.pc_invite('ion@example.org', 'Ion', $1::text[], $2, 7) id`, [CATS, h('b')])).id;
  await as(db, RB, `select public.pc_accept($1, $2::text[])`, [h('b'), CATS]);
  await webhookWrites(db, MB, { subscription_status: 'past_due', expires_at: Date.now() + 5 * DAY, paid_until: Date.now() - 40 * DAY });
  assert.equal((await stateOf(db, RB, week, l2)).state, 'suspended');
  await db.exec(sqlFile('V3-P3D/04-rollback.sql'));
  await db.exec(sqlFile('V3-P3D/04-rollback.sql'));    // re-runnable
  assert.equal((await db.query(`select 1 from pg_proc where proname = 'pc_pastdue_cap'`)).rows.length, 0);
  assert.equal((await stateOf(db, RB, week, l2)).state, 'active', 'V3-P3C again');
  assert.equal((await stateOf(db, RA, week, link)).state, 'closed', 'what was closed stays closed');
});

test('clients and anonymous callers cannot run the helpers', async () => {
  const { db, MA } = await setup();
  await assert.rejects(as(db, MA, `select public.pc_pro_paid_until($1)`, [MA]), /permission denied/);
  await assert.rejects(as(db, MA, `select public.pc_pastdue_cap()`), /permission denied/);
});
