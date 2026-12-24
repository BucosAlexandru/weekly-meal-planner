// SEC-006 — the database side of the idempotent, ordered Stripe webhook, on a real
// PostgreSQL (PGlite, in memory): the ordering ticket, the event ledger and the
// tokens_0_stripe_guard trigger, plus precheck / postcheck / rollback.
// Runs the STAGED migrations V3-C1 → … → P3C, then SEC-006. No network.
//   node --test tests/account/stripe-guard-db.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { proDb, addPro, addUser } from './helpers/household-pg.mjs';

const STAGED = new URL('../../docs/autonomous/reports/staged/', import.meta.url);
const sqlFile = f => fs.readFileSync(new URL(f, STAGED), 'utf8').replace(/\r\n/g, '\n');
const DAY = 864e5;
const h = n => String(n).repeat(64).slice(0, 64);
const CATS = ['targets', 'restrictions', 'feedback', 'adherence'];

async function as(db, who, sql, params = []) {
  const claims = who === 'service' ? { role: 'service_role' } : who === 'anon' ? { role: 'anon' } : { sub: who, role: 'authenticated' };
  return db.transaction(async tx => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    await tx.exec(`set local role ${who === 'service' ? 'service_role' : who === 'anon' ? 'anon' : 'authenticated'}`);
    return tx.query(sql, params);
  });
}
const svc = async (db, sql, params) => (await as(db, 'service', sql, params)).rows;

async function setup() {
  const db = await proDb({ paidBase: true });
  // production columns the staged chain does not create (they predate V3)
  await db.exec(`alter table public.tokens add column if not exists stripe_customer_id text, add column if not exists stripe_subscription_id text`);
  await db.exec(sqlFile('SEC-006/02-migration.sql'));
  return db;
}
const rowById = async (db, id) => (await db.query(`select * from public.tokens where id = $1`, [id])).rows[0];
async function subRow(db, cols) {
  const keys = Object.keys(cols);
  return (await db.query(`insert into public.tokens (${keys.join(',')}) values (${keys.map((_, i) => '$' + (i + 1)).join(',')}) returning id`, Object.values(cols))).rows[0].id;
}

test('precheck runs before; the migration applies twice; postcheck is all true', async () => {
  const db = await proDb({ paidBase: true });
  await db.exec(`alter table public.tokens add column if not exists stripe_customer_id text, add column if not exists stripe_subscription_id text`);
  const pre = (await db.query(sqlFile('SEC-006/01-precheck-readonly.sql'))).rows[0];
  assert.equal(pre.already_applied, false);
  assert.equal(pre.server_ok, true);
  await db.exec(sqlFile('SEC-006/02-migration.sql'));
  await db.exec(sqlFile('SEC-006/02-migration.sql'));
  assert.equal((await db.query(sqlFile('SEC-006/01-precheck-readonly.sql'))).rows[0].already_applied, true);
  const post = (await db.query(sqlFile('SEC-006/03-postcheck-readonly.sql'))).rows[0];
  for (const [k, v] of Object.entries(post)) assert.equal(v, true, k);
});

test('ticket: unique and strictly increasing; only the server can take one', async () => {
  const db = await setup();
  const t = [];
  for (let i = 0; i < 5; i++) t.push(Number((await svc(db, `select public.stripe_sync_ticket() t`))[0].t));
  for (let i = 1; i < t.length; i++) assert.ok(t[i] > t[i - 1]);
  for (const who of ['anon', '00000000-0000-4000-8000-000000000001']) {
    await assert.rejects(as(db, who, `select public.stripe_sync_ticket()`), /permission denied/);
    await assert.rejects(as(db, who, `select nextval('public.stripe_sync_seq')`), /permission denied/);
  }
});

test('ledger: new → busy while held → done once finished; a released or expired claim is retried; clients see nothing', async () => {
  const db = await setup();
  const claim = id => svc(db, `select public.stripe_event_claim($1, 'customer.subscription.updated', 1798000000) c`, [id]).then(r => r[0].c);
  assert.equal(await claim('evt_A1'), 'new');
  assert.equal(await claim('evt_A1'), 'busy');
  await svc(db, `select public.stripe_event_finish('evt_A1', 'ok')`);
  assert.equal(await claim('evt_A1'), 'done');
  await svc(db, `select public.stripe_event_release('evt_A1')`);        // a finished event stays finished
  assert.equal(await claim('evt_A1'), 'done');
  assert.equal(await claim('evt_B1'), 'new');
  await svc(db, `select public.stripe_event_release('evt_B1')`);        // the attempt failed
  assert.equal(await claim('evt_B1'), 'new');
  await db.query(`update public.stripe_webhook_events set lease_until = now() - interval '1 second' where event_id = 'evt_B1'`);   // crashed
  assert.equal(await claim('evt_B1'), 'new');
  assert.equal((await db.query(`select attempts from public.stripe_webhook_events where event_id = 'evt_B1'`)).rows[0].attempts, 3);
  await assert.rejects(claim(`evt_x'); drop table public.tokens; --`), /check constraint|violates/);
  await assert.rejects(claim('not_an_event'), /check constraint|violates/);
  assert.ok((await db.query(`select to_regclass('public.tokens') t`)).rows[0].t);
  for (const who of ['anon', '00000000-0000-4000-8000-000000000001']) {
    await assert.rejects(as(db, who, `select * from public.stripe_webhook_events`), /permission denied/);
    await assert.rejects(as(db, who, `select public.stripe_event_claim('evt_C1', 'x', null)`), /permission denied/);
  }
});

test('guard: a write with an older ticket is dropped; the same or a newer one is written', async () => {
  const db = await setup();
  const id = await subRow(db, { email: 'a@example.test', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1', subscription_status: 'active', expires_at: Date.now() + 30 * DAY, stripe_sync_seq: 10 });
  await svc(db, `update public.tokens set subscription_status = 'unpaid', expires_at = $2, stripe_sync_seq = 9 where id = $1`, [id, Date.now()]);
  assert.equal((await rowById(db, id)).subscription_status, 'active');
  await svc(db, `update public.tokens set subscription_status = 'past_due', stripe_sync_seq = 10 where id = $1`, [id]);
  assert.equal((await rowById(db, id)).subscription_status, 'past_due');
  await svc(db, `update public.tokens set subscription_status = 'active', stripe_sync_seq = 11 where id = $1`, [id]);
  assert.equal((await rowById(db, id)).subscription_status, 'active');
});

test('guard: a webhook write never gives a row without access a later end (ms and legacy seconds); an open row may end now; an admin may extend on purpose', async () => {
  const db = await setup();
  const ended = Date.now() - 5 * DAY;
  const a = await subRow(db, { email: 'a@example.test', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1', subscription_status: 'canceled', expires_at: ended });
  await svc(db, `update public.tokens set subscription_status = 'canceled', expires_at = $2, stripe_sync_seq = 1 where id = $1`, [a, Date.now()]);
  assert.equal(Number((await rowById(db, a)).expires_at), ended);
  const s = await subRow(db, { email: 'b@example.test', stripe_customer_id: 'cus_2', stripe_subscription_id: 'sub_2', subscription_status: 'unpaid', expires_at: Math.floor(ended / 1000) });
  await svc(db, `update public.tokens set expires_at = $2, stripe_sync_seq = 2 where id = $1`, [s, Date.now()]);
  assert.equal(Number((await rowById(db, s)).expires_at), Math.floor(ended / 1000));
  const open = await subRow(db, { email: 'c@example.test', stripe_customer_id: 'cus_3', stripe_subscription_id: 'sub_3', subscription_status: 'active', expires_at: Date.now() + 20 * DAY });
  const now = Date.now();
  await svc(db, `update public.tokens set subscription_status = 'canceled', expires_at = $2, stripe_sync_seq = 3 where id = $1`, [open, now]);
  assert.equal(Number((await rowById(db, open)).expires_at), now);
  const goodwill = Date.now() + 7 * DAY;                                   // an admin's deliberate extension (no ticket)
  await db.query(`update public.tokens set expires_at = $2 where id = $1`, [a, goodwill]);
  assert.equal(Number((await rowById(db, a)).expires_at), goodwill);
});
test('one row per (customer, subscription): a second insert is refused; the migration refuses to run over duplicates', async () => {
  const db = await setup();
  await subRow(db, { email: 'a@example.test', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1', subscription_status: 'active', expires_at: Date.now() + DAY });
  await assert.rejects(subRow(db, { email: 'a@example.test', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1', subscription_status: 'canceled', expires_at: Date.now() }), /duplicate key|unique/);
  // an UPDATE that would put two rows on one subscription is refused too (why a takeover writes ONE row)
  const r2 = await subRow(db, { email: 'a@example.test', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_old', subscription_status: 'canceled', expires_at: Date.now() - DAY });
  await assert.rejects(svc(db, `update public.tokens set stripe_subscription_id = 'sub_1', stripe_sync_seq = 9 where id = $1`, [r2]), /duplicate key|unique/);
  await subRow(db, { email: 'a@example.test', stripe_customer_id: 'cus_1', subscription_status: 'active', expires_at: null });   // one-time rows: no subscription id, any number
  await subRow(db, { email: 'a@example.test', stripe_customer_id: 'cus_1', subscription_status: 'active', expires_at: null });
  const fresh = await proDb({ paidBase: true });
  await fresh.exec(`alter table public.tokens add column if not exists stripe_customer_id text, add column if not exists stripe_subscription_id text`);
  for (let i = 0; i < 2; i++) await fresh.query(`insert into public.tokens (email, stripe_customer_id, stripe_subscription_id, expires_at) values ('d@example.test', 'cus_d', 'sub_d', 1)`);
  assert.equal(Number((await fresh.query(sqlFile('SEC-006/01-precheck-readonly.sql'))).rows[0].duplicate_subscription_rows), 1);
  await assert.rejects(fresh.exec(sqlFile('SEC-006/02-migration.sql')), /duplicate \(stripe_customer_id, stripe_subscription_id\)/);
  await fresh.exec('rollback');   // the SQL editor ends the failed script's transaction the same way
  assert.equal((await fresh.query(sqlFile('SEC-006/01-precheck-readonly.sql'))).rows[0].already_applied, false, 'a refused migration left something behind');
});

test('guard: an ended subscription is never written back to life by its own id; a NEW subscription may take the row over', async () => {
  const db = await setup();
  const id = await subRow(db, { email: 'a@example.test', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1', subscription_status: 'canceled', expires_at: Date.now() - DAY });
  await svc(db, `update public.tokens set subscription_status = 'active', expires_at = $2, stripe_sync_seq = 5 where id = $1`, [id, Date.now() + 30 * DAY]);
  assert.equal((await rowById(db, id)).subscription_status, 'canceled', 'a webhook write is skipped');
  await assert.rejects(svc(db, `update public.tokens set subscription_status = 'active' where id = $1`, [id]), /stripe:ended_subscription/, 'any other writer is told');
  await svc(db, `update public.tokens set stripe_subscription_id = 'sub_2', subscription_status = 'active', expires_at = $2 where id = $1`, [id, Date.now() + 30 * DAY]);
  const r = await rowById(db, id);
  assert.deepEqual([r.stripe_subscription_id, r.subscription_status], ['sub_2', 'active']);
});

test('guard: the Stripe customer of a row never changes (also for the server); filling an empty one is allowed', async () => {
  const db = await setup();
  const id = await subRow(db, { email: 'a@example.test', stripe_customer_id: 'cus_1', subscription_status: 'active', expires_at: Date.now() + DAY });
  await assert.rejects(svc(db, `update public.tokens set stripe_customer_id = 'cus_other' where id = $1`, [id]), /stripe:customer_fixed/);
  const hand = await subRow(db, { email: 'h@example.test', subscription_status: 'active', expires_at: Date.now() + DAY });
  await svc(db, `update public.tokens set stripe_customer_id = 'cus_9' where id = $1`, [hand]);
  assert.equal((await rowById(db, hand)).stripe_customer_id, 'cus_9');
});

test('Pro (D-PRO-9): a duplicate cancellation does not move the closing date of a suspended collaboration', async () => {
  const db = await setup();
  const MA = await addPro(db, 'maria@example.org', { paidUntil: Date.now() + 30 * DAY });
  await db.query(`insert into public.pro_legacy_a1 (user_id) values ($1)`, [MA]);
  const RA = await addUser(db, 'radu@example.org');
  const link = (await as(db, MA, `select public.pc_invite('radu@example.org', 'Radu', $1::text[], $2, 7) id`, [CATS, h('a')])).rows[0].id;
  await as(db, RA, `select public.pc_accept($1, $2::text[])`, [h('a'), CATS]);
  const firstEnd = Date.now() - 2 * DAY;
  await svc(db, `update public.tokens set subscription_status = 'canceled', expires_at = $2 where user_id = $1 and tier = 'pro'`, [MA, firstEnd]);
  const closes = async () => (await svc(db, `select public.pc_link_state(l) s from public.pro_links l where id = $1`, [link]))[0].s;
  const before = await closes();
  assert.equal(before.state, 'suspended');
  await svc(db, `update public.tokens set subscription_status = 'canceled', expires_at = $2, stripe_sync_seq = stripe_sync_seq + 1 where user_id = $1 and tier = 'pro'`, [MA, Date.now()]);
  assert.deepEqual(await closes(), before, 'a re-delivered cancellation moved the closing date');
});

test('rollback removes every SEC-006 object and keeps the access data; the migration can run again', async () => {
  const db = await setup();
  const id = await subRow(db, { email: 'a@example.test', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1', subscription_status: 'active', expires_at: Date.now() + DAY });
  await svc(db, `select public.stripe_event_claim('evt_R1', 'x', null)`);
  await db.exec(sqlFile('SEC-006/04-rollback.sql'));
  assert.equal((await db.query(sqlFile('SEC-006/01-precheck-readonly.sql'))).rows[0].already_applied, false);
  for (const o of ['public.stripe_webhook_events', 'public.stripe_sync_seq']) assert.equal((await db.query(`select to_regclass($1) t`, [o])).rows[0].t, null);
  assert.equal((await rowById(db, id)).subscription_status, 'active');
  await db.exec(sqlFile('SEC-006/02-migration.sql'));
  for (const [k, v] of Object.entries((await db.query(sqlFile('SEC-006/03-postcheck-readonly.sql'))).rows[0])) assert.equal(v, true, k);
});
