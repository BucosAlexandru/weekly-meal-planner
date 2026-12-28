// V3-CAT1 — the professional catalogue in the database: who sees what, what may
// enter a plan, what may reach a client, who may approve, and that none of it can
// be forged. Runs the STAGED migrations on an in-memory PostgreSQL (PGlite) with
// FICTITIOUS records and synthetic accounts. No network, no Supabase project.
//   node --test tests/account/pro-catalog-db.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { proDb, addPro, addUser } from './helpers/household-pg.mjs';
import { catalogTeam, approve, decide, review, admin, enrol, importItems, as, val, h, CHECKS } from './helpers/catalog-team.mjs';
import { syntheticItems } from '../../scripts/dev/pro-catalog-synthetic.mjs';
import { totals, planFigure, qtyValid, CHECKS as CORE_CHECKS } from '../../public/js/pro-catalog-core.js';

const DIR = new URL('../../docs/autonomous/reports/staged/V3-CAT1/', import.meta.url);
const file = f => fs.readFileSync(new URL(f, DIR), 'utf8').replace(/\r\n/g, '\n');
const pc = code => new RegExp(`pc:${code}\\b`);
const denied = /permission denied/;
const setup = async opts => { const db = await proDb({ catalog: true }); return { db, ...(await catalogTeam(db, opts)) }; };
const ALPHA = 'test-food-alpha@v1', BETA = 'test-food-beta@v1', GAMMA = 'test-recipe-gamma@v1';
const put = (db, ids, slot, items, who = ids.pro.id, label = 'TEST masă') => val(db, who, `select public.pc_cat_put($1::uuid, $2::date, $3, $4, $5::jsonb)`, [ids.link, ids.week, slot, label, JSON.stringify(items)]);
const save = (db, ids, meals, who = ids.pro.id) => as(db, who, `select public.pc_save_plan($1::uuid, $2::date, $3::jsonb, null)`, [ids.link, ids.week, JSON.stringify(meals)]);
const publish = (db, ids, who = ids.pro.id) => as(db, who, `select public.pc_publish($1::uuid, $2::date)`, [ids.link, ids.week]);
const plan = (db, ids, who) => val(db, who, `select public.pc_cat_plan($1::uuid, $2::date)`, [ids.link, ids.week]);
const card = (db, ids) => val(db, ids.pro.id, `select public.pc_client($1::uuid, $2::date)`, [ids.link, ids.week]);
const search = (db, who, f = {}) => val(db, who, `select public.pc_cat_search($1::jsonb)`, [JSON.stringify(f)]);
const item = (db, who, id, v = null) => val(db, who, `select public.pc_cat_item($1, $2::int)`, [id, v]);
const journal = (db, who) => val(db, who, `select public.pc_cat_journal()`);

test('migration, checks and rollback: every step can run twice; the rollback leaves the Pro planner working', async () => {
  const db = await proDb({ pastDueCap: true });
  const before = (await db.query(`select proname, pg_get_functiondef(oid) d, proacl::text a from pg_proc where pronamespace = 'public'::regnamespace and proname in ('pc_valid_meals','pc_save_plan','pc_publish') order by 1`)).rows;
  const pre = async () => (await db.exec(file('01-precheck-readonly.sql'))).at(-1).rows[0];
  assert.deepEqual(await pre(), { already_applied: false, plans: 0, plans_with_items: 0, plain_meals_that_would_be_refused: 0, postgres_ok: true });
  for (let i = 0; i < 2; i++) await db.exec(file('02-migration.sql'));
  const post = (await db.exec(file('03-postcheck-readonly.sql'))).at(-1).rows[0];
  assert.deepEqual(Object.entries(post).filter(([, v]) => v !== true), []);
  assert.deepEqual((await db.query(`select environment, enabled from public.pro_catalog_settings`)).rows, [{ environment: 'production', enabled: false }], 'off and "production" until someone says otherwise');
  for (let i = 0; i < 2; i++) await db.exec(file('04-rollback.sql'));
  const after = (await db.query(`select proname, pg_get_functiondef(oid) d, proacl::text a from pg_proc where pronamespace = 'public'::regnamespace and proname in ('pc_valid_meals','pc_save_plan','pc_publish') order by 1`)).rows;
  assert.deepEqual(after.map(x => x.d), before.map(x => x.d), 'the three functions are back, word for word');
  assert.equal((await db.query(`select count(*)::int n from pg_proc where pronamespace = 'public'::regnamespace and proname like 'pc\\_cat\\_%'`)).rows[0].n, 0);
  assert.equal((await db.query(`select count(*)::int n from pg_tables where schemaname = 'public' and tablename like 'pro\\_catalog%'`)).rows[0].n, 0);
  await db.exec(file('02-migration.sql'));
});

test('the rollback with catalogue meals in plans: drafts lose them, clients keep names and totals', async () => {
  const { db, ids } = await setup();
  await approve(db, ids, 'test-food-alpha');
  await save(db, ids, { d2l: { ref: '12', label: 'Ciorbă', kcal: 420, protein: 28 } });
  await put(db, ids, 'd1l', [{ ref: ALPHA, qty: 150 }]);
  await publish(db, ids);
  await db.exec(file('04-rollback.sql'));
  const p = (await db.query(`select meals, published from public.pro_plans`)).rows[0];
  assert.deepEqual(Object.keys(p.meals), ['d2l']);
  assert.equal(p.published.d1l.kcal, 150); assert.equal(p.published.d1l.items, undefined);
});

test('05-TEST-only refuses a database with collaborations of real accounts', async () => {
  const db = await proDb({ pastDueCap: true });
  await db.exec(file('02-migration.sql'));
  await assert.rejects(db.exec(file('05-TEST-only.sql')), /cat-founder@example\.test/);
  await db.exec('rollback').catch(() => {});
  await addUser(db, 'cat-founder@example.test');
  const MA = await addPro(db, 'maria@clinica.ro');
  await db.query(`insert into public.pro_legacy_a1 (user_id) values ($1)`, [MA]);
  await as(db, MA, `select public.pc_invite('x@clinica.ro', 'X', '{targets}', $1, 7)`, [h('a')]);
  await assert.rejects(db.exec(file('05-TEST-only.sql')), /not TEST/);
  await db.query(`update auth.users set email = 'maria@example.test' where id = $1`, [MA]);
  assert.deepEqual((await db.exec(file('05-TEST-only.sql'))).at(-1).rows[0], { environment: 'test', enabled: true, founders: 1, records: 0 });
});

test('nobody reads or writes the tables directly; anon runs nothing; internal functions are closed', async () => {
  const { db, ids } = await setup();
  const tables = ['settings', 'items', 'requests', 'notes', 'decision_objects', 'journal', 'verifier_identity', 'founder'].map(t => `public.pro_catalog_${t}`);
  for (const t of tables) for (const who of ['anon', ids.pro.id, ids.expert.id, ids.founder.id]) {
    await assert.rejects(as(db, who, `select * from ${t}`), denied, t);
    await assert.rejects(as(db, who, `delete from ${t}`), denied, t);
  }
  await assert.rejects(as(db, 'service', `insert into public.pro_catalog_journal (seq, prev_hash, payload, hash) values (99, '', '', '')`), denied, 'not even the server writes the journal');
  await assert.rejects(as(db, 'service', `update public.pro_catalog_items set version = 9`), denied);
  await assert.rejects(as(db, 'service', `insert into public.pro_catalog_founder (user_id) values (gen_random_uuid())`), denied);
  for (const who of [ids.expert.id, ids.founder.id, 'service']) {
    await assert.rejects(as(db, who, `select public.pc_journal_append('{"event":"decision"}')`), denied);
    await assert.rejects(as(db, who, `select * from public.pc_events()`), denied);
  }
  for (const who of [ids.pro.id, ids.founder.id]) {
    await assert.rejects(as(db, who, `select public.pc_cat_import('[]')`), denied);
    await assert.rejects(as(db, who, `select public.pc_cat_switch(true)`), denied);
  }
  for (const fn of ['pc_cat_me()', `pc_cat_search('{}')`, `pc_cat_plan(gen_random_uuid(), current_date)`, 'pc_cat_queue()', 'pc_cat_export()']) await assert.rejects(as(db, 'anon', `select public.${fn}`), denied, fn);
});

test('records and journal cannot be changed or deleted, even by the database owner', async () => {
  const { db, ids } = await setup();
  await approve(db, ids, 'test-food-alpha');
  for (const sql of [`update public.pro_catalog_items set content_text = content_text`, `delete from public.pro_catalog_items`, `update public.pro_catalog_journal set payload = payload`, `delete from public.pro_catalog_journal`,
    `update public.pro_catalog_decision_objects set object_text = '{}'`, `update public.pro_catalog_founder set user_id = gen_random_uuid()`, `truncate public.pro_catalog_journal cascade`]) await assert.rejects(db.query(sql), /never changed|nu se modific/, sql);
  // someone with full power removes the guard and edits: the chain and the object hashes show it
  await db.exec(`alter table public.pro_catalog_decision_objects disable trigger user; update public.pro_catalog_decision_objects set object_text = replace(object_text, 'approved', 'rejected') where seq = (select max(seq) from public.pro_catalog_decision_objects)`);
  const j = await journal(db, ids.founder.id);
  assert.equal(j.ok, false); assert.ok(j.broken_at > 1);
});

test('who may open the catalogue: verified paying professionals and the review team; not clients, not others, nobody while it is off', async () => {
  const { db, ids } = await setup();
  assert.equal((await val(db, ids.pro.id, `select public.pc_cat_me()`)).values, true);
  assert.deepEqual((await val(db, ids.expert.id, `select public.pc_cat_me()`)).roles, ['professional']);
  await assert.rejects(search(db, ids.client.id), pc('not_pro'));
  const unpaid = await addPro(db, 'neplatit@example.test', { paidUntil: null });
  await assert.rejects(search(db, unpaid), pc('(pro_inactive|pro_not_verified)'));
  await val(db, 'service', `select public.pc_cat_switch(false)`);
  for (const who of [ids.pro.id, ids.expert.id, ids.founder.id]) await assert.rejects(search(db, who), pc('catalog_off'));
  await assert.rejects(put(db, ids, 'd1l', [{ ref: ALPHA, qty: 100 }]), pc('catalog_off'));
  await save(db, ids, { d1l: { ref: '12', label: 'Ciorbă', kcal: 420, protein: 28 } });
  await publish(db, ids);   // the rest of Pro does not depend on it
});

test('search: names in any language without accents, category, status, nutrient limits; unknown values are counted, never treated as zero', async () => {
  const { db, ids } = await setup();
  const names = r => r.items.map(i => i.id).sort();
  assert.equal((await search(db, ids.pro.id)).total, 5);
  assert.deepEqual(names(await search(db, ids.pro.id, { q: 'beta' })), ['test-food-beta']);
  assert.deepEqual(names(await search(db, ids.pro.id, { q: 'reteta gamma' })), ['test-recipe-gamma']);
  assert.deepEqual(names(await search(db, ids.pro.id, { kind: 'food', category: 'dairy' })), ['test-food-beta']);
  const low = await search(db, ids.pro.id, { kind: 'food', nutrient: 'protein_g', op: 'max', value: 5 });
  assert.deepEqual(names(low), ['test-food-delta']); assert.equal(low.unknown, 1, 'beta has no protein value: hidden and counted');
  assert.deepEqual((await search(db, ids.pro.id, { kind: 'food', nutrient: 'energy_kcal', op: 'min', value: 100 })).items.map(i => i.id), ['test-food-omega', 'test-food-beta', 'test-food-alpha'], 'highest first');
  await approve(db, ids, 'test-food-alpha');
  assert.deepEqual(names(await search(db, ids.pro.id, { status: 'approved' })), ['test-food-alpha']);
  for (const f of [{ nutrient: 'protein_g', op: 'x', value: 1 }, { q: 'a b c d e f g h i' }]) await assert.rejects(search(db, ids.pro.id, f), pc('invalid_field'));
});

test('a real account never sees synthetic records; in production they cannot even be stored', async () => {
  const { db, ids } = await setup();
  const real = await addPro(db, 'maria@clinica.ro');
  await db.query(`insert into public.pro_legacy_a1 (user_id) values ($1)`, [real]);
  assert.equal((await search(db, real)).total, 0);
  await assert.rejects(item(db, real, 'test-food-alpha'), pc('not_found'));
  const extra = { ...syntheticItems()[0], id: 'test-food-nou' };
  await assert.rejects(importItems(db, [{ ...extra, id: 'food-nou' }]), /violates check/, 'a synthetic record cannot take a real id');
  await assert.rejects(importItems(db, [{ ...extra, synthetic: false }]), /violates check/, 'nor pass for a real one');
  await db.query(`update public.pro_catalog_settings set environment = 'production'`);
  assert.equal((await search(db, ids.pro.id)).total, 0, 'nor does anyone in production');
  await assert.rejects(importItems(db, [extra]), pc('synthetic_not_allowed'));
  await assert.rejects(admin(db, ids.founder.id, 'name_registrar', { email: 'cat-client@example.test' }), pc('synthetic_not_allowed'));
});

test('plan totals are computed by the database from the records and match the page', async () => {
  const { db, ids } = await setup();
  const items = Object.fromEntries(syntheticItems().map(i => [`${i.id}@v${i.version}`, i]));
  for (const parts of [[{ ref: ALPHA, qty: 150 }], [{ ref: ALPHA, qty: 33.3 }, { ref: 'test-food-delta@v1', qty: 77 }], [{ ref: GAMMA, qty: 1.25 }, { ref: ALPHA, qty: 1 }], [{ ref: BETA, qty: 100 }, { ref: ALPHA, qty: 50 }]]) {
    const m = await put(db, ids, 'd1l', parts), t = totals(parts.map(p => ({ item: items[p.ref], qty: p.qty })));
    assert.equal(m.kcal, planFigure(t.energy_kcal)); assert.equal(m.protein, planFigure(t.protein_g));
    assert.deepEqual(m.items, parts);
  }
  const m = (await card(db, ids)).meals.d1l;
  assert.equal(m.kcal, 250); assert.equal(m.protein, null, 'one unknown value: the total is unknown, not smaller');
});

test('totals sent by the browser are ignored; a plain meal cannot pass for a catalogue one', async () => {
  const { db, ids } = await setup();
  await save(db, ids, { d1l: { ref: 'cat:fals', label: 'TEST', kcal: 1, protein: 299, items: [{ ref: ALPHA, qty: 200 }] } });
  const m = (await card(db, ids)).meals.d1l;
  assert.deepEqual([m.kcal, m.protein], [200, 20]); assert.match(m.ref, /^cat:[0-9a-f]{24}$/);
  for (const ref of ['cat:fals', ALPHA]) await assert.rejects(save(db, ids, { d1l: { ref, label: 'x' } }), pc('invalid_field'));
});

test('what cannot enter a plan: imported, unknown, refused, repeated, wrong quantities, against the client\'s restrictions', async () => {
  const { db, ids } = await setup();
  const no = (items, code) => assert.rejects(put(db, ids, 'd1l', items), pc(code), JSON.stringify(items));
  await no([{ ref: 'test-food-omega@v1', qty: 100 }], 'catalog_not_eligible');
  await no([{ ref: 'test-food-nimic@v1', qty: 100 }], 'catalog_unknown');
  await no([{ ref: 'test-food-alpha@v7', qty: 100 }], 'catalog_unknown');
  await no([{ ref: ALPHA, qty: 100 }, { ref: ALPHA, qty: 50 }], 'invalid_field');
  for (const [ref, qty] of [[ALPHA, 0.5], [ALPHA, 10.25], [GAMMA, 11], [GAMMA, 0.3]]) { await no([{ ref, qty }], 'catalog_quantity'); assert.equal(qtyValid(ref === GAMMA ? 'recipe' : 'food', qty), false, 'the page agrees'); }
  await no([{ ref: ALPHA, qty: 2001 }], 'invalid_field');
  await no([{ ref: ALPHA, qty: 2000 }, { ref: BETA, qty: 2000 }], 'catalog_quantity');   // over 3000 kcal
  await as(db, ids.pro.id, `select public.pc_set_diets($1::uuid, '{vegan}')`, [ids.link]);
  await no([{ ref: BETA, qty: 100 }], 'catalog_diet');
  await put(db, ids, 'd1l', [{ ref: ALPHA, qty: 100 }]);
  await decide(db, ids.expert.id, 'test-food-delta', 'approval', 'rejected', { checks: {}, note: 'TEST refuz' });
  await no([{ ref: 'test-food-delta@v1', qty: 100 }], 'catalog_refused');
  const other = await addPro(db, 'alt-pro@example.test');
  await db.query(`insert into public.pro_legacy_a1 (user_id) values ($1)`, [other]);
  await assert.rejects(put(db, ids, 'd1c', [{ ref: ALPHA, qty: 100 }], other), pc('not_found'), 'another professional');
  await assert.rejects(put(db, ids, 'd1c', [{ ref: ALPHA, qty: 100 }], ids.client.id), pc('not_pro'));
});

test('publishing: nothing unapproved reaches the client; approved does, with its sources; the client sees only what was published', async () => {
  const { db, ids } = await setup();
  await put(db, ids, 'd1l', [{ ref: ALPHA, qty: 100 }]);
  await put(db, ids, 'd1c', [{ ref: GAMMA, qty: 1 }]);
  await assert.rejects(publish(db, ids), pc('catalog_not_approved'));
  await approve(db, ids, 'test-food-alpha');
  await assert.rejects(publish(db, ids), pc('catalog_not_approved'), 'one approved part is not enough');
  assert.deepEqual(await plan(db, ids, ids.client.id), {}, 'the client sees nothing of the draft');
  await approve(db, ids, 'test-recipe-gamma');
  await publish(db, ids);
  const seen = await plan(db, ids, ids.client.id);
  assert.deepEqual(Object.keys(seen).sort(), [ALPHA, GAMMA].sort());
  assert.equal(seen[ALPHA].item.sources[0].id, 'TEST'); assert.equal(seen[ALPHA].item.notes, undefined, 'work notes stay with the professionals');
  await assert.rejects(plan(db, ids, await addUser(db, 'strain@example.test')), pc('(not_pro|not_found)'));
  await put(db, ids, 'd2l', [{ ref: BETA, qty: 100 }]);
  assert.equal((await plan(db, ids, ids.client.id))[BETA], undefined);
  assert.ok((await plan(db, ids, ids.pro.id))[BETA]);
});

test('editing: a catalogue meal already in the plan survives changes to other meals, also with the catalogue off; its label can change', async () => {
  const { db, ids } = await setup();
  const m = await put(db, ids, 'd1l', [{ ref: ALPHA, qty: 100 }]);
  await val(db, 'service', `select public.pc_cat_switch(false)`);
  await save(db, ids, { d1l: { ...m, label: 'TEST alt nume', kcal: 1 }, d3c: { ref: '40', label: 'Mușchi', kcal: 610, protein: 44 } });
  const meals = (await card(db, ids)).meals;
  assert.deepEqual([meals.d1l.kcal, meals.d1l.label, meals.d3c.kcal], [100, 'TEST alt nume', 610]);
  await assert.rejects(save(db, ids, { d1l: { ...m, label: '<b>x</b>' } }), pc('invalid_field'));
  await assert.rejects(publish(db, ids), pc('catalog_off'), 'nothing from the catalogue goes out while it is off');
  await save(db, ids, { d3c: meals.d3c }); await publish(db, ids);
});

test('the "general" tier works without figures: no values in search, record, plan', async () => {
  const { db, ids } = await setup({ consents: ['restrictions', 'feedback'] });
  const occ = await val(db, 'service', `insert into public.pro_occupations (user_id, occupation, practice_country, status, specializations) values ($1, 'personal_trainer', 'RO', 'pending', '{}') returning id`, [ids.pro.id]);
  await db.query(`delete from public.pro_legacy_a1 where user_id = $1`, [ids.pro.id]);
  const cred = await val(db, 'service', `insert into public.pro_credentials (occupation_id, kind, issuer) values ($1, 'certificate', 'Emitent de test') returning id`, [occ]);
  await as(db, 'service', `select public.v3_cred_review($1, true, null, 'owner@example.org')`, [cred]);
  assert.equal(await val(db, 'service', `select public.v3_occ_review($1, 'verify', 'general', 'not_applicable', null, null, null, null, 'owner@example.org', now() + interval '300 days')`, [occ]), 'ok');
  assert.equal((await val(db, ids.pro.id, `select public.pc_cat_me()`)).values, false);
  assert.equal((await search(db, ids.pro.id)).items[0].facts, null);
  await assert.rejects(search(db, ids.pro.id, { nutrient: 'protein_g', op: 'min', value: 1 }), pc('category_not_allowed'));
  assert.equal((await item(db, ids.pro.id, 'test-food-alpha')).item.facts, undefined);
  const m = await put(db, ids, 'd1l', [{ ref: ALPHA, qty: 100 }]);
  assert.deepEqual([m.kcal, m.protein], [null, null]);
  assert.equal((await plan(db, ids, ids.pro.id))[ALPHA].item.facts, undefined);
});

