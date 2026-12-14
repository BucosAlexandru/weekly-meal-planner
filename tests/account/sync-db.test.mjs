// V3-D3 — the sync rules live in the database (plan phase D, "Teste noi":
// the same plan changed on two devices, a repeated import without duplicates,
// undoing an import; spec CA-1.3, CA-1.9, CA-2.4, CA-2.5; RLS).
// Runs the STAGED migrations V3-C1 + V3-D3 (and the D3 rollback) on an
// in-memory PostgreSQL (PGlite) with a minimal stand-in for Supabase's auth
// schema and roles. No network, no Supabase project touched.
//   node --test tests/account/sync-db.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { STUB } from './helpers/household-pg.mjs';

const ROOT = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, ROOT), 'utf8');
const C1 = read('docs/autonomous/reports/staged/V3-C1/02-migration.sql');
const D3 = read('docs/autonomous/reports/staged/V3-D3/02-migration.sql');
const D3_ROLLBACK = read('docs/autonomous/reports/staged/V3-D3/04-rollback.sql');
const E1 = read('docs/autonomous/reports/staged/V3-E1/02-migration.sql');

// Mihai (Premium, lifetime), Ana (Premium expired), Ion (never paid)
const MI = '11111111-1111-4111-8111-111111111111';
const AN = '22222222-2222-4222-8222-222222222222';
const IO = '55555555-5555-4555-8555-555555555555';

async function freshDb() {
  const db = new PGlite();
  await db.exec(STUB);
  await db.exec(`insert into auth.users values ('${MI}', 'mihai@example.org'), ('${AN}', 'ana@example.org'), ('${IO}', 'ion@example.org');
    insert into public.tokens (email, expires_at) values ('Mihai@Example.org ', null), ('ana@example.org', 1700000000);`);
  await db.exec(C1);
  await db.exec(D3);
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
const err = code => new RegExp(`sync:${code}\\b`);
const pull = async (db, who, since = 0) => (await one(db, who, `select public.sync_pull($1) p`, [since])).p;
const push = async (db, who, { plan = null, items = [], weeks = [], imp = false } = {}) =>
  (await one(db, who, `select public.sync_push($1::jsonb, $2::jsonb, $3::jsonb, $4) r`,
    [plan === null ? null : JSON.stringify(plan), JSON.stringify(items), JSON.stringify(weeks), imp])).r;
const slots = (...names) => Object.fromEntries(names.map((n, i) => [`d${i + 1}l`, { en: n, raw: n }]));

test('migration is idempotent; the rollback removes exactly what it added; works with or without E1', async () => {
  const db = await freshDb();
  await db.exec(D3);
  const t = await db.query(`select count(*)::int n from pg_tables where schemaname='public' and rowsecurity and tablename like 'sync\\_%'`);
  assert.equal(t.rows[0].n, 6, 'all 6 tables have RLS');
  await push(db, MI, { items: [{ k: 'fav', i: 'Moussaka', v: 'Musaca' }] });
  await db.exec(D3_ROLLBACK);
  const left = await db.query(`select count(*)::int n from pg_tables where schemaname='public' and tablename like 'sync\\_%'`);
  assert.equal(left.rows[0].n, 0);
  const fns = await db.query(`select count(*)::int n from pg_proc where pronamespace='public'::regnamespace and proname like 'sync\\_%'`);
  assert.equal(fns.rows[0].n, 0);
  assert.equal((await db.query(`select count(*)::int n from public.tokens`)).rows[0].n, 2, 'purchases untouched');
  assert.equal((await db.query(`select to_regclass('public.profiles') r`)).rows[0].r, 'profiles', 'V3-C1 untouched');
  await db.exec(E1);   // the household first, then sync: no clash
  await db.exec(D3);
  assert.equal((await pull(db, MI)).rev, 0);
});

test('privileges: anon has nothing; users only read their own rows, never write directly; helpers are server-only', async () => {
  const db = await freshDb();
  await push(db, MI, { plan: { slots: slots('Moussaka'), s: 1 }, items: [{ k: 'pantry', i: 'salt' }], weeks: [{ w: '2026-12-07', slots: slots('Ciorbă'), s: 1 }] });
  for (const tbl of ['sync_state', 'sync_imports', 'sync_items', 'sync_plan', 'sync_weeks', 'sync_versions']) {
    await assert.rejects(as(db, 'anon', `select * from public.${tbl}`), /permission denied/, tbl);
    await assert.rejects(as(db, MI, `delete from public.${tbl}`), /permission denied/, tbl);
    assert.equal((await as(db, AN, `select * from public.${tbl}`)).rows.length, 0, `RLS: Ana sees none of Mihai's ${tbl}`);
  }
  assert.equal((await as(db, MI, `select * from public.sync_items`)).rows.length, 1, 'Mihai reads his own row');
  await assert.rejects(as(db, MI, `insert into public.sync_items (user_id, kind, item, rev) values ('${MI}', 'fav', 'x', 1)`), /permission denied/);
  await assert.rejects(as(db, MI, `update public.sync_plan set slots = '{}'`), /permission denied/);
  await assert.rejects(as(db, 'anon', `select public.sync_pull(0)`), /permission denied/);
  await assert.rejects(as(db, 'anon', `select public.sync_push(null, '[]', '[]', false)`), /permission denied/);
  for (const helper of [`sync_premium()`, `sync_next_rev('${MI}')`, `sync_fail('x')`, `sync_slots_ok('{}')`]) {
    await assert.rejects(as(db, MI, `select public.${helper}`), /permission denied/, helper);
  }
  // nobody can read another person's data through the functions either: auth.uid() only
  const ana = await pull(db, AN);
  assert.equal(ana.plan, null);
  assert.deepEqual(ana.items, []);
  assert.deepEqual(ana.weeks, []);
});

test('saving needs active Premium; reading never does (nothing is lost when Premium ends)', async () => {
  const db = await freshDb();
  await assert.rejects(push(db, AN, { items: [{ k: 'fav', i: 'X' }] }), err('premium_needed'), 'expired');
  await assert.rejects(push(db, IO, { items: [{ k: 'fav', i: 'X' }] }), err('premium_needed'), 'never paid');
  await push(db, MI, { items: [{ k: 'fav', i: 'Moussaka', v: 'Musaca' }] });
  // Mihai's Premium ends: his data stays readable, new changes stop
  await db.exec(`delete from public.tokens where lower(trim(email)) = 'mihai@example.org'`);
  const p = await pull(db, MI);
  assert.equal(p.premium, false);
  assert.deepEqual(p.items, [{ k: 'fav', i: 'Moussaka', v: 'Musaca', on: true }]);
  await assert.rejects(push(db, MI, { items: [{ k: 'fav', i: 'Y' }] }), err('premium_needed'));
  await assert.rejects(as(db, 'anon', `select public.sync_pull(0)`), /permission denied/);
});

test('input checks: unknown kinds, bad taste values, foreign slot ids, non-Monday weeks, sizes', async () => {
  const db = await freshDb();
  await assert.rejects(push(db, MI, { items: [{ k: 'ratings', i: 'x' }] }), err('invalid_items'));
  await assert.rejects(push(db, MI, { items: [{ k: 'taste', i: '12', v: 'love' }] }), err('invalid_items'));
  await assert.rejects(push(db, MI, { items: [{ k: 'fav', i: '' }] }), err('invalid_items'));
  await assert.rejects(push(db, MI, { items: [{ k: 'fav', i: 'x'.repeat(161) }] }), err('invalid_items'));
  await assert.rejects(push(db, MI, { items: Array.from({ length: 3001 }, (_, i) => ({ k: 'fav', i: 'r' + i })) }), err('invalid_items'));
  await assert.rejects(push(db, MI, { plan: { slots: { d8l: { en: 'X' } }, s: 1 } }), err('invalid_plan'));
  await assert.rejects(push(db, MI, { plan: { slots: { d1l: { en: 'X', html: '<b>' } }, s: 1 } }), err('invalid_plan'));
  await assert.rejects(push(db, MI, { plan: { slots: { d1l: { en: 5 } }, s: 1 } }), err('invalid_plan'));
  await assert.rejects(push(db, MI, { weeks: [{ w: '2026-12-08', slots: slots('X'), s: 1 }] }), err('invalid_weeks'), 'a Tuesday');
  await assert.rejects(push(db, MI, { weeks: [{ w: '2026-13-01', slots: slots('X'), s: 1 }] }), err('invalid_weeks'));
  await assert.rejects(push(db, MI, { weeks: [{ w: '2026-12-07', slots: {}, s: 1 }] }), err('invalid_weeks'), 'an empty week');
  // a failed batch leaves nothing behind (one transaction)
  await assert.rejects(push(db, MI, { items: [{ k: 'fav', i: 'Good' }, { k: 'nope', i: 'x' }] }), err('invalid_items'));
  const p = await pull(db, MI);
  assert.equal(p.rev, 0);
  assert.deepEqual(p.items, []);
});

test('items: last change wins; removals reach other devices; incremental pulls', async () => {
  const db = await freshDb();
  const a = await push(db, MI, { items: [{ k: 'fav', i: 'Moussaka', v: 'Musaca' }, { k: 'taste', i: '42', v: 'dislike' }, { k: 'pantry', i: 'salt' }] });
  assert.equal(a.rev, 1);
  // device B starts from everything
  const full = await pull(db, MI, 0);
  assert.equal(full.full, true);
  assert.equal(full.user, MI);
  assert.equal(full.items.length, 3);
  // device A: 👎 becomes 👍, salt removed
  const b = await push(db, MI, { items: [{ k: 'taste', i: '42', v: 'like' }, { k: 'pantry', i: 'salt', on: false }] });
  const inc = await pull(db, MI, full.rev);
  assert.equal(inc.full, false);
  assert.equal(inc.rev, b.rev);
  assert.deepEqual(inc.items, [{ k: 'pantry', i: 'salt', v: null, on: false }, { k: 'taste', i: '42', v: 'like', on: true }]);
  // a full pull no longer shows the removed item
  assert.deepEqual((await pull(db, MI, 0)).items.map(x => x.i).sort(), ['42', 'Moussaka']);
  // sending the same thing again changes nothing (no new rows to pull)
  const c = await push(db, MI, { items: [{ k: 'taste', i: '42', v: 'like' }] });
  assert.deepEqual((await pull(db, MI, b.rev)).items, [], `rev ${c.rev}: nothing actually changed`);
  // an unknown cursor (from a rolled-back database, another account…) starts again from everything
  assert.equal((await pull(db, MI, 999)).full, true);
});

test('the plan changed on two devices (CA-2.5): the later change wins, the other is kept as a version', async () => {
  const db = await freshDb();
  const r0 = await push(db, MI, { plan: { slots: slots('Ciorbă'), s: 1000 } });
  assert.equal(r0.plan, 'saved');
  const seen = (await pull(db, MI)).plan;
  assert.equal(seen.rev, r0.rev);
  // device A (online) edits; device B edited offline LATER (s=3000) but saves after A
  const ra = await push(db, MI, { plan: { slots: slots('Moussaka'), s: 2000, base: seen.rev } });
  assert.equal(ra.plan, 'saved', 'no conflict: A had seen the latest plan');
  const rb = await push(db, MI, { plan: { slots: slots('Paella'), s: 3000, base: seen.rev } });
  assert.equal(rb.plan, 'saved', 'B changed it later: B wins');
  let p = await pull(db, MI);
  assert.deepEqual(p.plan.slots, slots('Paella'));
  assert.deepEqual(p.versions.map(v => [v.slots.d1l.en, v.reason]), [['Moussaka', 'conflict']], "A's plan is kept, not lost");
  // device C edited offline EARLIER (s=2500) and saves now: the account's newer plan stays, C's is kept
  const rc = await push(db, MI, { plan: { slots: slots('Sarmale'), s: 2500, base: seen.rev } });
  assert.equal(rc.plan, 'kept_account');
  p = await pull(db, MI);
  assert.deepEqual(p.plan.slots, slots('Paella'));
  assert.deepEqual(p.versions.map(v => v.slots.d1l.en), ['Moussaka', 'Sarmale']);
  // the same plan from two devices is not a conflict
  const rd = await push(db, MI, { plan: { slots: slots('Paella'), s: 9999, base: 0 } });
  assert.equal(rd.plan, 'same');
  assert.equal((await pull(db, MI)).versions.length, 2);
  // clearing the plan is a change like any other ({} = empty plan)
  const re = await push(db, MI, { plan: { slots: {}, s: 4000, base: p.plan.rev } });
  assert.equal(re.plan, 'saved');
  assert.deepEqual((await pull(db, MI)).plan.slots, {});
});

test('history (CA-2.4): every week, no limit; the newer save of a week wins; weeks are never deleted by a device', async () => {
  const db = await freshDb();
  const weeks = Array.from({ length: 30 }, (_, i) => {
    const d = new Date(Date.UTC(2026, 0, 5 + 7 * i));
    return { w: d.toISOString().slice(0, 10), slots: slots('W' + i), s: 100 + i };
  });
  await push(db, MI, { weeks });
  assert.equal((await pull(db, MI)).weeks.length, 30, 'more than the 4 weeks a browser keeps alone');
  await push(db, MI, { weeks: [{ w: '2026-01-05', slots: slots('Older'), s: 50 }] });
  assert.equal((await pull(db, MI)).weeks.find(w => w.w === '2026-01-05').slots.d1l.en, 'W0', 'an older save does not overwrite');
  await push(db, MI, { weeks: [{ w: '2026-01-05', slots: slots('Newer'), s: 500 }] });
  assert.equal((await pull(db, MI)).weeks.find(w => w.w === '2026-01-05').slots.d1l.en, 'Newer');
});

test('versions are capped at 100 per account; the oldest go first and devices learn it', async () => {
  const db = await freshDb();
  await push(db, MI, { plan: { slots: slots('Start'), s: 1 } });
  for (let i = 0; i < 102; i++) await push(db, MI, { plan: { slots: slots('Old' + i), s: 0, base: -1 } });   // each loses → a version
  const p = await pull(db, MI);
  assert.equal(p.versions.length, 100);
  assert.equal(p.versions[0].slots.d1l.en, 'Old2');
  const before = (await pull(db, MI)).rev;
  await push(db, MI, { plan: { slots: slots('Old102'), s: 0, base: -1 } });
  const inc = await pull(db, MI, before);
  assert.deepEqual(inc.versions.filter(v => v.del).map(v => v.slots.d1l.en), ['Old2'], 'a removal devices can apply');
});

test('import (Q1, CA-1.3): additive, never overwrites the account, tagged, no duplicates when repeated', async () => {
  const db = await freshDb();
  // the account already has things from another device
  await push(db, MI, { plan: { slots: slots('Paella'), s: 5000 }, items: [{ k: 'fav', i: 'Moussaka', v: 'Musaca' }, { k: 'taste', i: '7', v: 'like' }, { k: 'pantry', i: 'flour', on: false }],
    weeks: [{ w: '2026-12-07', slots: slots('Ciorbă'), s: 10 }] });
  const local = {
    plan: { slots: slots('Sarmale'), s: 6000 },
    items: [{ k: 'fav', i: 'Moussaka', v: 'Moussaka' }, { k: 'fav', i: 'Tacos', v: 'Tacos' }, { k: 'taste', i: '7', v: 'dislike' },
            { k: 'pantry', i: 'flour' }, { k: 'pantry', i: 'salt' }],
    weeks: [{ w: '2026-12-07', slots: slots('Local'), s: 999 }, { w: '2026-11-30', slots: slots('Gulaș'), s: 5 }],
    imp: true,
  };
  const r = await push(db, MI, local);
  assert.ok(r.import.id);
  assert.deepEqual(r.import.counts, { items: 3, weeks: 1, plan: false, versions: 1 }, 'Tacos, flour (was removed), salt; one new week; the local plan kept as a version');
  assert.equal(r.plan, 'kept_account');
  const p = await pull(db, MI);
  assert.deepEqual(p.plan.slots, slots('Paella'), 'the account plan is not overwritten');
  assert.equal(p.items.find(x => x.k === 'taste').v, 'like', 'an existing 👍 is not overwritten by the import');
  assert.equal(p.items.find(x => x.i === 'Moussaka').v, 'Musaca', 'an existing favorite is not changed');
  assert.equal(p.weeks.find(w => w.w === '2026-12-07').slots.d1l.en, 'Ciorbă', 'an existing week is not overwritten');
  assert.deepEqual(p.versions.map(v => [v.slots.d1l.en, v.reason]), [['Sarmale', 'import']]);
  assert.deepEqual(p.import.counts, r.import.counts);
  // the same import again: nothing new, no duplicate rows, no second version
  const again = await push(db, MI, local);
  assert.deepEqual(again.import.counts, { items: 0, weeks: 0, plan: false, versions: 0 }, 'repeat: zero new rows');
  const q = await pull(db, MI);
  assert.equal(q.items.length, 5, "Moussaka, 👍 7, flour, Tacos, salt");
  assert.equal(q.weeks.length, 2);
  assert.equal(q.versions.length, 1, 'the same local plan is not stored twice');
  // a batch without a plan leaves the plan alone
  assert.equal((await push(db, MI, { items: [{ k: 'fav', i: 'Tacos', v: 'Tacos' }] })).plan, 'none');
});

test('import into an empty account: the local plan becomes the plan', async () => {
  const db = await freshDb();
  const r = await push(db, MI, { plan: { slots: slots('Sarmale'), s: 6000 }, items: [{ k: 'fav', i: 'Tacos', v: 'Tacos' }], imp: true });
  assert.equal(r.plan, 'saved');
  assert.deepEqual(r.import.counts, { items: 1, weeks: 0, plan: true, versions: 0 });
  assert.deepEqual((await pull(db, MI)).plan.slots, slots('Sarmale'));
});

test('undo import (CA-1.9): the account returns to how it was; what changed since stays; 30 days; once', async () => {
  const db = await freshDb();
  await push(db, MI, { items: [{ k: 'fav', i: 'Moussaka', v: 'Musaca' }, { k: 'pantry', i: 'flour', on: false }], weeks: [{ w: '2026-12-07', slots: slots('Ciorbă'), s: 10 }] });
  const before = await pull(db, MI);
  const r = await push(db, MI, { plan: { slots: slots('Sarmale'), s: 1 }, imp: true,
    items: [{ k: 'fav', i: 'Tacos', v: 'Tacos' }, { k: 'fav', i: 'Pho', v: 'Pho' }, { k: 'pantry', i: 'flour' }],
    weeks: [{ w: '2026-11-30', slots: slots('Gulaș'), s: 5 }] });
  // after the import the person keeps using one imported favorite (changes it on purpose): it is theirs now
  await push(db, MI, { items: [{ k: 'fav', i: 'Pho', v: 'Phở' }] });
  const mid = (await pull(db, MI)).rev;
  await assert.rejects(as(db, AN, `select public.sync_undo_import($1)`, [r.import.id]), err('not_found'), "Ana cannot undo Mihai's import");
  await as(db, MI, `select public.sync_undo_import($1)`, [r.import.id]);
  const after = await pull(db, MI);
  assert.deepEqual(after.items.map(x => [x.i, x.v]).sort(), [['Moussaka', 'Musaca'], ['Pho', 'Phở']]);
  assert.deepEqual(after.weeks.map(w => w.w), ['2026-12-07']);
  assert.deepEqual(after.plan.slots, {}, 'the imported plan is gone (the account had none)');
  assert.equal(after.import, null, 'no open import any more');
  assert.equal(before.items.length, 1);
  // other devices learn what was removed
  const inc = await pull(db, MI, mid);
  assert.deepEqual(inc.items.filter(x => !x.on).map(x => x.i).sort(), ['Tacos', 'flour']);
  assert.deepEqual(inc.weeks.filter(w => w.del).map(w => w.w), ['2026-11-30']);
  await assert.rejects(as(db, MI, `select public.sync_undo_import($1)`, [r.import.id]), err('already_undone'));
  // older than 30 days: no longer possible
  const r2 = await push(db, MI, { items: [{ k: 'fav', i: 'Old' }], imp: true });
  await db.exec(`update public.sync_imports set created_at = now() - interval '31 days' where id = '${r2.import.id}'`);
  await assert.rejects(as(db, MI, `select public.sync_undo_import($1)`, [r2.import.id]), err('expired'));
  assert.equal((await pull(db, MI)).import, null, 'an expired import is not offered');
  // undo works even after Premium ended (it only removes data)
  const r3 = await push(db, MI, { items: [{ k: 'fav', i: 'Late' }], imp: true });
  await db.exec(`delete from public.tokens`);
  await as(db, MI, `select public.sync_undo_import($1)`, [r3.import.id]);
  assert.equal((await pull(db, MI)).items.some(x => x.i === 'Late'), false);
});

test('deleting the account removes all its sync data (cascade)', async () => {
  const db = await freshDb();
  await push(db, MI, { plan: { slots: slots('X'), s: 1 }, items: [{ k: 'fav', i: 'Y' }], weeks: [{ w: '2026-12-07', slots: slots('Z'), s: 1 }], imp: true });
  await push(db, MI, { plan: { slots: slots('W'), s: 0, base: -1 } });
  await db.exec(`delete from auth.users where id = '${MI}'`);
  for (const tbl of ['sync_state', 'sync_imports', 'sync_items', 'sync_plan', 'sync_weeks', 'sync_versions']) {
    assert.equal((await db.query(`select count(*)::int n from public.${tbl}`)).rows[0].n, 0, tbl);
  }
});
