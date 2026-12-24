// V3-P3C — D-PRO-9, condition 2 (owner's decision 24.12.2026): the 60 days a
// suspended collaboration is kept count from the end of the last PAID period.
// A failed renewal is not the end of the access (Stripe retries, past_due keeps
// Pro), but the retries' days are not paid: when Stripe finally cancels, the
// collaborations close 60 days after the last paid period, never later, and
// never before the access itself ended.
// tokens.paid_until (ms, set by the webhook while a payment is outstanding) is
// that end; null = the row is paid up to expires_at.
// Runs the STAGED migrations V3-C1 → … → P3B → P3C (and the P3C rollback) on an
// in-memory PostgreSQL (PGlite). No network, no Supabase project touched.
//   node --test tests/account/pro-paid-base-db.test.mjs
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
const CATS = ['targets', 'restrictions', 'feedback', 'adherence'];
// what the Stripe webhook writes on the Pro row, as the server
const webhookWrites = (db, uid, cols) => as(db, 'service',
  `update public.tokens set ${Object.keys(cols).map((k, i) => `${k} = $${i + 2}`).join(', ')} where user_id = $1 and tier = 'pro'`,
  [uid, ...Object.values(cols)]);
const linkRow = async (db, link) => (await db.query(`select closed_at, closed_reason from public.pro_links where id = $1`, [link])).rows[0];

async function setup(opts = {}) {
  const db = await proDb({ paidBase: true, ...opts });
  const MA = await addPro(db, 'maria@example.org', { paidUntil: Date.now() + 30 * DAY });
  await db.query(`insert into public.pro_legacy_a1 (user_id) values ($1)`, [MA]);
  const RA = await addUser(db, 'radu@example.org');
  const link = (await one(db, MA, `select public.pc_invite('radu@example.org', 'Radu', $1::text[], $2, 7) id`, [CATS, h('a')])).id;
  await as(db, RA, `select public.pc_accept($1, $2::text[])`, [h('a'), CATS]);
  return { db, MA, RA, link, week: await monday(db) };
}

test('while Stripe retries a failed renewal (past_due) the access stays: nothing is suspended', async () => {
  const { db, MA, RA, link, week } = await setup();
  const P = Date.now() - 10 * DAY;   // last paid period ended 10 days ago; Stripe moved the period on, unpaid
  await webhookWrites(db, MA, { subscription_status: 'past_due', expires_at: Date.now() + 20 * DAY, paid_until: P });
  assert.equal((await stateOf(db, RA, week, link)).state, 'active');
  assert.equal((await home(db, MA, week)).clients.length, 1);
  assert.equal((await lapse(db, MA)).active, true);
});

test('Stripe cancels after the retries: suspended at once, closes 60 days after the last PAID period (not after the cancellation)', async () => {
  const { db, MA, RA, link, week } = await setup();
  const P = Date.now() - 35 * DAY, cancelled = Date.now() - 5 * DAY;
  await webhookWrites(db, MA, { subscription_status: 'past_due', expires_at: Date.now() + 20 * DAY, paid_until: P });
  await webhookWrites(db, MA, { subscription_status: 'canceled', expires_at: cancelled });
  const s = await stateOf(db, RA, week, link);
  assert.equal(s.state, 'suspended');
  assert.equal(Date.parse(s.closes_at), P + 60 * DAY, 'closes 60 days after the last paid period');
  const lp = await lapse(db, MA);
  assert.equal(lp.active, false);
  assert.equal(Date.parse(lp.closes_at), P + 60 * DAY);
  await assert.rejects(home(db, MA, week), /pc:pro_inactive\b/, "professional features suspended");
});

test('the retries outlast the 60 days (Stripe left it past_due): it closes when the access ends, never before', async () => {
  const { db, MA, RA, link, week } = await setup();
  const P = Date.now() - 70 * DAY, ended = Date.now() - DAY;
  await webhookWrites(db, MA, { subscription_status: 'past_due', expires_at: Date.now() + 5 * DAY, paid_until: P });
  assert.equal((await stateOf(db, RA, week, link)).state, 'active', 'still in the retries: active');
  await webhookWrites(db, MA, { subscription_status: 'unpaid', expires_at: ended });
  const s = await stateOf(db, RA, week, link);
  assert.equal(s.state, 'closed');
  assert.equal(Date.parse(s.closed_at), ended, 'closed at the end of the access, not at a moment it was still active');
  const row = await linkRow(db, link);
  assert.equal(row.closed_reason, 'pro_lapsed', 'the closure is recorded by the write itself');
  assert.equal(row.closed_at.getTime(), ended);
});

test('the payment recovers: paid again, nothing left outstanding; a later normal end counts from its own period end', async () => {
  const { db, MA, RA, link, week } = await setup();
  await webhookWrites(db, MA, { subscription_status: 'past_due', expires_at: Date.now() + 20 * DAY, paid_until: Date.now() - 10 * DAY });
  await webhookWrites(db, MA, { subscription_status: 'active', expires_at: Date.now() + 20 * DAY, paid_until: null });
  assert.equal((await stateOf(db, RA, week, link)).state, 'active');
  const end = Date.now() - 3 * DAY;   // later: cancelled at the end of a paid period
  await webhookWrites(db, MA, { subscription_status: 'canceled', expires_at: end });
  assert.equal(Date.parse((await stateOf(db, RA, week, link)).closes_at), end + 60 * DAY);
});

test('no payment outstanding (paid_until null): unchanged, 60 days after the access ended', async () => {
  const { db, MA, RA, link, week } = await setup();
  const end = Date.now() - 20 * DAY;
  await webhookWrites(db, MA, { expires_at: end });
  const s = await stateOf(db, RA, week, link);
  assert.deepEqual([s.state, Date.parse(s.closes_at)], ['suspended', end + 60 * DAY]);
});

test('a write of paid_until alone records what is already due', async () => {
  const { db, MA, link } = await setup();
  const ended = Date.now() - 5 * DAY;
  await webhookWrites(db, MA, { subscription_status: 'canceled', expires_at: ended });
  assert.equal((await linkRow(db, link)).closed_at, null, 'suspended, not closed');
  await webhookWrites(db, MA, { paid_until: Date.now() - 80 * DAY });   // a late invoice.payment_failed
  const row = await linkRow(db, link);
  assert.equal(row.closed_reason, 'pro_lapsed');
  assert.equal(row.closed_at.getTime(), ended, 'never before the access ended');
});

test('outstanding across two periods: the paid end stays the FIRST unpaid period start, then the cancellation closes 60 days after it', async () => {
  const { db, MA, RA, link, week } = await setup();
  const P = Date.now() - 45 * DAY;
  await webhookWrites(db, MA, { subscription_status: 'past_due', expires_at: Date.now() - 15 * DAY + 30 * DAY, paid_until: P });
  // Stripe moved the period on again, still unpaid: the webhook writes the new period start
  await webhookWrites(db, MA, { subscription_status: 'past_due', expires_at: Date.now() + 15 * DAY, paid_until: P + 30 * DAY });
  assert.equal(Number((await db.query(`select paid_until from public.tokens where user_id = $1 and tier = 'pro'`, [MA])).rows[0].paid_until), P, 'kept the earliest');
  await webhookWrites(db, MA, { subscription_status: 'canceled', expires_at: Date.now() - DAY });
  assert.equal(Date.parse((await stateOf(db, RA, week, link)).closes_at), P + 60 * DAY);
  // paid again later: cleared, a new outstanding payment starts fresh
  await webhookWrites(db, MA, { subscription_status: 'active', expires_at: Date.now() + 30 * DAY, paid_until: null });
  assert.equal((await db.query(`select paid_until from public.tokens where user_id = $1 and tier = 'pro'`, [MA])).rows[0].paid_until, null);
});

test('a deleted Pro row records what is due at once', async () => {
  const { db, MA, link } = await setup();
  const ended = Date.now() - 2 * DAY;
  await as(db, 'service', `insert into public.tokens (email, user_id, expires_at, paid_until, tier) values ('maria@example.org', $1, $2, $3, 'pro')`, [MA, ended, Date.now() - 90 * DAY]);
  await as(db, 'service', `delete from public.tokens where user_id = $1 and tier = 'pro' and paid_until is null`, [MA]);   // the paid-up row goes
  const row = await linkRow(db, link);
  assert.equal(row.closed_reason, 'pro_lapsed');
  assert.equal(row.closed_at.getTime(), ended);
});

test('a Pro -> Premium switch keeps what was outstanding on the ended Pro row', async () => {
  const { db, MA, RA, link, week } = await setup();
  const P = Date.now() - 50 * DAY;
  await webhookWrites(db, MA, { subscription_status: 'past_due', expires_at: Date.now() + 10 * DAY, paid_until: P });
  await webhookWrites(db, MA, { tier: 'premium', subscription_status: 'active' });   // portal plan switch
  const s = await stateOf(db, RA, week, link);
  assert.equal(s.state, 'suspended');
  assert.equal(Date.parse(s.closes_at), P + 60 * DAY);
  // switched after the 60 days: recorded by the switch itself
  const { db: db2, MA: MB, link: l2 } = await setup();
  await webhookWrites(db2, MB, { subscription_status: 'past_due', expires_at: Date.now() + 10 * DAY, paid_until: Date.now() - 70 * DAY });
  await webhookWrites(db2, MB, { tier: 'premium', subscription_status: 'active' });
  assert.equal((await linkRow(db2, l2)).closed_reason, 'pro_lapsed');
});

test('a row Stripe is retrying when the migration runs gets its paid end from current_period_start', async () => {
  const db = await proDb({ identity: true });
  const MA = await addPro(db, 'maria@example.org', { paidUntil: Date.now() + 20 * DAY });
  const start = new Date(Date.now() - 10 * DAY);
  await db.query(`update public.tokens set subscription_status = 'past_due', current_period_start = $2 where user_id = $1`, [MA, start]);
  await db.exec(sqlFile('V3-P3C/02-migration.sql'));
  assert.equal(Number((await db.query(`select paid_until from public.tokens where user_id = $1`, [MA])).rows[0].paid_until), start.getTime());
});

test('seconds in expires_at / paid_until are read as seconds', async () => {
  const { db, MA, RA, link, week } = await setup();
  const P = Math.floor((Date.now() - 30 * DAY) / 1000), ended = Math.floor((Date.now() - 2 * DAY) / 1000);
  await webhookWrites(db, MA, { expires_at: ended, paid_until: P });
  assert.equal(Date.parse((await stateOf(db, RA, week, link)).closes_at), P * 1000 + 60 * DAY);
});

test('migration: precheck, postcheck all true, rollback restores V3-P3B (60 days from the end of the access)', async () => {
  const db = await proDb({ identity: true });
  const pre = (await db.exec(sqlFile('V3-P3C/01-precheck-readonly.sql'))).at(-1).rows[0];
  assert.equal(pre.already_applied, false);
  const MA = await addPro(db, 'maria@example.org', { paidUntil: Date.now() + 30 * DAY });
  await db.query(`insert into public.pro_legacy_a1 (user_id) values ($1)`, [MA]);
  const RA = await addUser(db, 'radu@example.org');
  const link = (await one(db, MA, `select public.pc_invite('radu@example.org', 'Radu', $1::text[], $2, 7) id`, [CATS, h('a')])).id;
  await as(db, RA, `select public.pc_accept($1, $2::text[])`, [h('a'), CATS]);
  const week = await monday(db);
  await db.exec(sqlFile('V3-P3C/02-migration.sql'));
  await db.exec(sqlFile('V3-P3C/02-migration.sql'));   // idempotent
  const post = (await db.exec(sqlFile('V3-P3C/03-postcheck-readonly.sql'))).at(-1).rows[0];
  for (const [k, v] of Object.entries(post)) assert.equal(v, true, k);
  const P = Date.now() - 40 * DAY, ended = Date.now() - 5 * DAY;
  await webhookWrites(db, MA, { expires_at: ended, paid_until: P });
  assert.equal(Date.parse((await stateOf(db, RA, week, link)).closes_at), P + 60 * DAY);
  await db.exec(sqlFile('V3-P3C/04-rollback.sql'));
  await db.exec(sqlFile('V3-P3C/04-rollback.sql'));    // re-runnable
  assert.equal((await db.query(`select 1 from information_schema.columns where table_name = 'tokens' and column_name = 'paid_until'`)).rows.length, 0);
  assert.equal(Date.parse((await stateOf(db, RA, week, link)).closes_at), ended + 60 * DAY);
});

test('rollback first records what the V3-P3C rule already closed (never turned back into suspended)', async () => {
  const { db, MA, RA, link, week } = await setup();
  const ended = Date.now() - 5 * DAY;
  await webhookWrites(db, MA, { subscription_status: 'canceled', expires_at: ended });
  // due under V3-P3C (paid end 70 days ago), recorded only on the next settle: simulate a row written before the triggers saw it
  await db.query(`alter table public.tokens disable trigger user`);
  await db.query(`update public.tokens set paid_until = $2 where user_id = $1 and tier = 'pro'`, [MA, Date.now() - 70 * DAY]);
  await db.query(`alter table public.tokens enable trigger user`);
  assert.equal((await linkRow(db, link)).closed_at, null, 'not recorded yet');
  assert.equal((await stateOf(db, RA, week, link)).state, 'closed', 'but due');
  await db.exec(sqlFile('V3-P3C/04-rollback.sql'));
  const row = await linkRow(db, link);
  assert.equal(row.closed_reason, 'pro_lapsed');
  assert.equal((await stateOf(db, RA, week, link)).state, 'closed');
});
