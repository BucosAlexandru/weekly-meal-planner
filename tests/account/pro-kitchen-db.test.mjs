// V3-CAT2 — the professional's kitchen in the database: own meals, templates, recipes
// with versions, own ingredients with their source, goals and allergens per client.
// Runs the STAGED migrations on an in-memory PostgreSQL (PGlite) with FICTITIOUS
// records and synthetic accounts. No network, no Supabase project.
//   node --test tests/account/pro-kitchen-db.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { proDb, addPro } from './helpers/household-pg.mjs';
import { catalogTeam, approve, decide, importItems, as, val, h } from './helpers/catalog-team.mjs';
import { syntheticItems } from '../../scripts/dev/pro-catalog-synthetic.mjs';
import { totals } from '../../public/js/pro-catalog-core.js';

const DIR = new URL('../../docs/autonomous/reports/staged/V3-CAT2/', import.meta.url);
const file = f => fs.readFileSync(new URL(f, DIR), 'utf8').replace(/\r\n/g, '\n');
const pc = code => new RegExp(`pc:${code}\\b`);
const denied = /permission denied/;
const ALPHA = 'test-food-alpha@v1', BETA = 'test-food-beta@v1', DELTA = 'test-food-delta@v1', OMEGA = 'test-food-omega@v1', GAMMA = 'test-recipe-gamma@v1';

async function setup() {
  const db = await proDb({ kitchen: true });
  const { ids } = await catalogTeam(db);
  // a second professional with their own client
  ids.pro2 = { id: await addPro(db, 'cat-pro2@example.test', { name: 'TEST Dietetician 2' }) };
  await db.query(`insert into public.pro_legacy_a1 (user_id) values ($1)`, [ids.pro2.id]);
  ids.link2 = await val(db, ids.pro2.id, `select public.pc_invite('cat-client@example.test', 'TEST Client 2', '{targets,restrictions}', $1, 7)`, [h('d')]);
  await as(db, ids.client.id, `select public.pc_accept($1, '{targets,restrictions}'::text[])`, [h('d')]);
  return { db, ids };
}
const content = (items, extra = {}) => ({ items, lang: 'ro', ...extra });
const keep = (db, who, { id = null, base = null, kind = 'meal', name = 'TEST masa mea', link = null, items, ...extra }) =>
  val(db, who, `select public.pc_cat_kitchen_save($1::uuid, $2::int, $3, $4, $5::uuid, $6::jsonb)`, [id, base, kind, name, link, JSON.stringify(content(items, extra))]);
const kitchen = (db, who, f = {}) => val(db, who, `select public.pc_cat_kitchen($1::jsonb)`, [JSON.stringify(f)]);
const history = (db, who, id) => val(db, who, `select public.pc_cat_kitchen_history($1::uuid)`, [id]);
const put = (db, ids, slot, items, who = ids.pro.id, link = ids.link) => val(db, who, `select public.pc_cat_put($1::uuid, $2::date, $3, 'TEST masă', $4::jsonb)`, [link, ids.week, slot, JSON.stringify(items)]);
const publish = (db, ids) => as(db, ids.pro.id, `select public.pc_publish($1::uuid, $2::date)`, [ids.link, ids.week]);
const plan = (db, ids, who) => val(db, who, `select public.pc_cat_plan($1::uuid, $2::date)`, [ids.link, ids.week]);
const item = (db, who, id, v = null) => val(db, who, `select public.pc_cat_item($1, $2::int)`, [id, v]);
const search = (db, who, f = {}) => val(db, who, `select public.pc_cat_search($1::jsonb)`, [JSON.stringify(f)]);
const goalsSet = (db, ids, goals, avoid = [], who = ids.pro.id) => as(db, who, `select public.pc_cat_goals_set($1::uuid, $2::jsonb, $3::jsonb)`, [ids.link, JSON.stringify(goals), JSON.stringify(avoid)]);
const goals = (db, ids, who) => val(db, who, `select public.pc_cat_goals($1::uuid)`, [ids.link]);
const OWN = { name: 'TEST ingredient propriu', lang: 'ro', group: 'ingredient', category: 'cereals', form: 'raw', facts: { energy_kcal: 350, protein_g: 12, carbs_available_g: 65, fat_g: 4 },
  allergens: { contains: ['gluten'] }, diets: ['vegan', 'vegetarian'], source: { type: 'composition_table', text: 'TEST tabel fictiv, fișa 1', date: '2026-12-01', url: '' }, search: 'test ingredient propriu' };
const ownSave = (db, who, p, id = null, base = null) => val(db, who, `select public.pc_cat_own_save($1, $2::int, $3::jsonb)`, [id, base, JSON.stringify(p)]);

test('generated files are up to date with their parts', () => {
  const now = ['02-migration.sql', '04-rollback.sql'].map(file);
  execFileSync(process.execPath, [fileURLToPath(new URL('build.mjs', DIR))]);
  assert.deepEqual(['02-migration.sql', '04-rollback.sql'].map(file), now);
});

test('migration, checks and rollback run twice; the rollback leaves V3-CAT1 word for word', async () => {
  const db = await proDb({ catalog: true });
  const { ids } = await catalogTeam(db);
  const snap = async () => ({
    fns: (await db.query(`select oid::regprocedure::text f, pg_get_functiondef(oid) d, (select string_agg(x::text, ',' order by x::text) from unnest(proacl) x) a from pg_proc where pronamespace = 'public'::regnamespace order by 1`)).rows,
    cols: (await db.query(`select table_name, column_name, data_type from information_schema.columns where table_schema = 'public' order by 1, 2`)).rows,
    cons: (await db.query(`select conrelid::regclass::text t, conname, pg_get_constraintdef(oid) d from pg_constraint where connamespace = 'public'::regnamespace order by 1, 2`)).rows,
    trg: (await db.query(`select tgrelid::regclass::text t, tgname from pg_trigger where not tgisinternal order by 1, 2`)).rows,
    items: (await db.query(`select id, version, content_hash from public.pro_catalog_items order by 1, 2`)).rows });
  const before = await snap();
  const pre = (await db.exec(file('01-precheck-readonly.sql'))).at(-1).rows[0];
  assert.deepEqual(pre, { already_applied: false, environment: 'test', records: 5, records_with_reserved_ids: 0, postgres_ok: true });
  for (let i = 0; i < 2; i++) await db.exec(file('02-migration.sql'));
  const post = (await db.exec(file('03-postcheck-readonly.sql'))).at(-1).rows[0];
  assert.deepEqual(Object.entries(post).filter(([, v]) => v !== true), []);
  // content of every new kind, then back
  await approve(db, ids, 'test-food-alpha');
  const own = await ownSave(db, ids.pro.id, OWN);
  const r = await keep(db, ids.pro.id, { kind: 'recipe', servings: 2, items: [{ ref: ALPHA, qty: 200 }] });
  await put(db, ids, 'd1l', [{ ref: `mine-${r.id}@v1`, qty: 1 }]);
  await put(db, ids, 'd2l', [{ ref: ALPHA, qty: 100 }]);
  await publish(db, ids);
  await put(db, ids, 'd3l', [{ ref: `${own.id}@v1`, qty: 50 }]);
  for (let i = 0; i < 2; i++) await db.exec(file('04-rollback.sql'));
  assert.deepEqual(await snap(), before);
  const p = (await db.query(`select meals, published from public.pro_plans`)).rows[0];
  assert.deepEqual(Object.keys(p.meals), ['d2l'], 'drafts lose only the meals made of own content');
  assert.equal(p.published.d1l.kcal, 100); assert.equal(p.published.d1l.items, undefined); assert.ok(p.published.d2l.items);
  await db.exec(file('02-migration.sql'));
});

test('a saved meal: kept, read back, edited with versions, put away; nothing is recalculated by the page', async () => {
  const { db, ids } = await setup(), me = ids.pro.id;
  const a = await keep(db, me, { items: [{ ref: ALPHA, qty: 150.5 }, { ref: BETA, qty: 0.5 }] });
  assert.equal(a.version, 1);
  const k = await kitchen(db, me);
  assert.deepEqual(k.entries[0].content.items, [{ ref: ALPHA, qty: 150.5 }, { ref: BETA, qty: 0.5 }]);
  assert.equal(k.info[ALPHA].item.facts.energy_kcal.v, 100); assert.equal(k.info[BETA].item.facts.protein_g.v, null);
  const b = await keep(db, me, { id: a.id, base: 1, name: 'TEST alt nume', items: [{ ref: ALPHA, qty: 200 }] });
  assert.equal(b.version, 2);
  assert.equal((await keep(db, me, { id: a.id, base: 2, name: 'TEST alt nume', items: [{ ref: ALPHA, qty: 200 }] })).unchanged, true, 'saving the same thing makes no version');
  await assert.rejects(keep(db, me, { id: a.id, base: 1, items: [{ ref: ALPHA, qty: 1 }] }), pc('kitchen_changed'), 'an old window does not overwrite');
  assert.deepEqual((await history(db, me, a.id)).versions.map(v => [v.version, v.name]), [[2, 'TEST alt nume'], [1, 'TEST masa mea']]);
  await assert.rejects(db.query(`update public.pro_kitchen_versions set name = 'x'`), /never changed/);
  await val(db, me, `select public.pc_cat_kitchen_archive($1::uuid, true)`, [a.id]);
  assert.equal((await kitchen(db, me)).entries.length, 0);
  await val(db, me, `select public.pc_cat_kitchen_archive($1::uuid, false)`, [a.id]);
  assert.equal((await kitchen(db, me, { kind: 'meal' })).entries.length, 1); assert.equal((await kitchen(db, me, { kind: 'template' })).entries.length, 0);
});

test('what the kitchen refuses', async () => {
  const { db, ids } = await setup(), me = ids.pro.id;
  const no = (o, code) => assert.rejects(keep(db, me, { items: [{ ref: ALPHA, qty: 100 }], ...o }), pc(code), JSON.stringify(o));
  await no({ items: [] }, 'invalid_field'); await no({ items: Array(21).fill({ ref: ALPHA, qty: 1 }) }, 'invalid_field'); await no({ items: [{ ref: ALPHA, qty: 1 }, { ref: ALPHA, qty: 2 }] }, 'invalid_field');
  await no({ items: [{ ref: ALPHA, qty: '5' }] }, 'invalid_field'); await no({ items: [{ ref: ALPHA, qty: 5, kcal: 1 }] }, 'invalid_field');
  await no({ items: [{ ref: ALPHA, qty: 0 }] }, 'catalog_quantity'); await no({ items: [{ ref: ALPHA, qty: 1.25 }] }, 'catalog_quantity'); await no({ items: [{ ref: ALPHA, qty: 2001 }] }, 'catalog_quantity'); await no({ items: [{ ref: GAMMA, qty: 0.3 }] }, 'catalog_quantity');
  await no({ items: [{ ref: 'test-food-nimic@v1', qty: 1 }] }, 'catalog_unknown'); await no({ items: [{ ref: 'test-food-alpha@v7', qty: 1 }] }, 'catalog_unknown');
  await no({ items: [{ ref: OMEGA, qty: 100 }] }, 'catalog_not_eligible');
  await no({ name: '<b>x</b>' }, 'invalid_field'); await no({ name: ' ' }, 'invalid_field'); await no({ kind: 'altceva' }, 'invalid_field'); await no({ steps: ['x'] }, 'invalid_field');
  await no({ kind: 'template', link: ids.link }, 'invalid_field'); await no({ link: ids.link2 }, 'not_found');
  await no({ kind: 'recipe' }, 'kitchen_servings'); await no({ kind: 'recipe', servings: 1.5 }, 'kitchen_servings'); await no({ kind: 'recipe', servings: 2, items: [{ ref: GAMMA, qty: 1 }] }, 'catalog_unknown');
  await assert.rejects(kitchen(db, ids.client.id), pc('not_pro')); await assert.rejects(kitchen(db, ids.expert.id), pc('not_pro'), 'the review team has no kitchen');
  await val(db, 'service', `select public.pc_cat_switch(false)`);
  await no({}, 'catalog_off'); await assert.rejects(kitchen(db, me), pc('catalog_off'));
});

test('one professional never sees, uses or changes what another one made', async () => {
  const { db, ids } = await setup(), me = ids.pro.id, other = ids.pro2.id;
  const meal = await keep(db, me, { items: [{ ref: ALPHA, qty: 100 }] });
  const rec = await keep(db, me, { kind: 'recipe', servings: 2, items: [{ ref: ALPHA, qty: 200 }] });
  const own = await ownSave(db, me, OWN);
  const R = `mine-${rec.id}`;
  assert.equal((await kitchen(db, other)).entries.length, 0);
  await assert.rejects(history(db, other, meal.id), pc('not_found'));
  await assert.rejects(keep(db, other, { id: meal.id, base: 1, items: [{ ref: ALPHA, qty: 1 }] }), pc('not_found'));
  await assert.rejects(val(db, other, `select public.pc_cat_kitchen_archive($1::uuid, true)`, [meal.id]), pc('not_found'));
  for (const id of [R, own.id]) {
    await assert.rejects(item(db, other, id), pc('not_found'), id);
    await assert.rejects(keep(db, other, { items: [{ ref: `${id}@v1`, qty: 1 }] }), pc('catalog_unknown'), id);
    await assert.rejects(put(db, ids, 'd1l', [{ ref: `${id}@v1`, qty: 1 }], other, ids.link2), pc('catalog_unknown'), id);
  }
  assert.equal((await search(db, other, { q: 'propriu' })).total, 0); assert.equal((await search(db, me, { q: 'propriu' })).total, 1);
  await assert.rejects(ownSave(db, other, OWN, own.id, 1), pc('not_found'));
  await assert.rejects(val(db, other, `select public.pc_cat_own_archive($1, true)`, [own.id]), pc('not_found'));
  await assert.rejects(goalsSet(db, ids, {}, [], other), pc('not_found')); await assert.rejects(goals(db, ids, other), pc('not_found'));
  for (const who of [me, other, 'anon', 'service']) for (const t of ['pro_kitchen', 'pro_kitchen_versions', 'pro_catalog_goals']) await assert.rejects(as(db, who, `select * from public.${t}`), denied);
  for (const f of [`pc_cat_mine('${R}', 1)`, `pc_cat_info(array['${R}@v1'])`, `pc_cat_plan_records('${ids.link}', current_date)`]) await assert.rejects(as(db, other, `select public.${f}`), denied);
});

test('own recipe: per serving from its ingredients, unknown stays unknown, versions, and the same figures as the page', async () => {
  const { db, ids } = await setup(), me = ids.pro.id;
  const items = [{ ref: ALPHA, qty: 300 }, { ref: BETA, qty: 100 }];
  const r = await keep(db, me, { kind: 'recipe', name: 'TEST rețeta mea', servings: 4, steps: ['TEST pas'], items });
  const x = (await item(db, me, `mine-${r.id}`)).item;
  assert.equal(x.facts.energy_kcal.v, 125);                                       // (300 + 200) / 4
  assert.equal(x.facts.protein_g.v, null); assert.equal(x.facts.protein_g.lo, 7.5); assert.equal(x.facts.protein_g.hi, null, 'beta has no protein value: the total is unknown, not 7.5');
  assert.equal(x.facts.sugars_g.v, null); assert.equal(x.facts.sugars_g.hi, 3.875);
  assert.deepEqual(x.allergens.contains, ['milk']); assert.deepEqual(x.diets, ['vegetarian']);
  assert.equal(x.owner, undefined, 'no account ids in answers');
  const by = Object.fromEntries(syntheticItems().map(i => [`${i.id}@v${i.version}`, i]));
  const page = totals(items.map(i => ({ item: by[i.ref], qty: i.qty / 4 })));
  for (const [k, f] of Object.entries(x.facts)) { assert.equal(Number(f.lo), page[k].lo, k); assert.equal(f.hi === null ? null : Number(f.hi), page[k].hi, k); assert.equal(f.v === null, page[k].unknown.length > 0, k); }
  const m = await put(db, ids, 'd1l', [{ ref: `mine-${r.id}@v1`, qty: 2 }]);
  assert.equal(m.kcal, 250); assert.equal(m.protein, null);
  await keep(db, me, { id: r.id, base: 1, kind: 'recipe', name: 'TEST rețeta mea', servings: 2, items });
  assert.equal((await item(db, me, `mine-${r.id}`, 1)).item.facts.energy_kcal.v, 125, 'version 1 is still what it was');
  assert.equal((await item(db, me, `mine-${r.id}`)).item.facts.energy_kcal.v, 250);
  await assert.rejects(put(db, ids, 'd2l', [{ ref: `mine-${r.id}@v1`, qty: 1 }]), pc('catalog_old_version'));
  assert.equal((await val(db, me, `select public.pc_client($1::uuid, $2::date)`, [ids.link, ids.week])).meals.d1l.kcal, 250, 'a saved plan keeps its version');
});

test('an own recipe reaches the client only when every ingredient is approved by people', async () => {
  const { db, ids } = await setup(), me = ids.pro.id;
  const r = await keep(db, me, { kind: 'recipe', servings: 2, items: [{ ref: ALPHA, qty: 200 }, { ref: DELTA, qty: 100 }] });
  await put(db, ids, 'd1l', [{ ref: `mine-${r.id}@v1`, qty: 1 }]);
  await assert.rejects(publish(db, ids), pc('catalog_not_approved'));
  await approve(db, ids, 'test-food-alpha');
  await assert.rejects(publish(db, ids), pc('catalog_not_approved'), 'one approved ingredient is not enough');
  const seq = await approve(db, ids, 'test-food-delta');
  await publish(db, ids);
  const seen = (await plan(db, ids, ids.client.id))[`mine-${r.id}@v1`];
  assert.equal(seen.status, 'approved'); assert.equal(seen.item.facts.energy_kcal.v, 125); assert.equal(seen.item.owner, undefined);
  await val(db, ids.expert.id, `select public.pc_cat_revoke($1::bigint, 'error')`, [seq.seq ?? seq]);
  const after = (await plan(db, ids, ids.client.id))[`mine-${r.id}@v1`];
  assert.notEqual(after.status, 'approved'); assert.equal(after.item.facts, undefined, 'a withdrawn ingredient hides the values from the client');
});

test('own ingredient: needs a source, keeps gaps as unknown, refuses impossible values', async () => {
  const { db, ids } = await setup(), me = ids.pro.id;
  const no = (o, code) => assert.rejects(ownSave(db, me, { ...OWN, ...o }), pc(code), JSON.stringify(o));
  await no({ source: undefined }, 'invalid_field'); await no({ source: { ...OWN.source, text: ' ' } }, 'own_source'); await no({ source: { ...OWN.source, type: 'internet' } }, 'own_source');
  await no({ source: { ...OWN.source, date: '2999-01-01' } }, 'own_source'); await no({ source: { ...OWN.source, url: 'javascript:alert(1)' } }, 'own_source');
  await no({ group: 'product' }, 'own_source'); await no({ group: 'product', brand: 'TEST' }, 'own_source');
  await no({ facts: {} }, 'own_values'); await no({ facts: { energy_kcal: 950 } }, 'own_values'); await no({ facts: { protein_g: -1 } }, 'own_values'); await no({ facts: { fat_g: 60, protein_g: 60 } }, 'own_values');
  await no({ facts: { carbs_available_g: 5, sugars_g: 9 } }, 'own_values'); await no({ facts: { energy_kcal: '100' } }, 'invalid_field'); await no({ facts: { vitamina: 1 } }, 'invalid_field');
  await no({ allergens: { contains: ['lapte'] } }, 'invalid_field'); await no({ name: '<i>' }, 'invalid_field'); await no({ form: 'altfel' }, 'invalid_field');
  const a = await ownSave(db, me, OWN);
  assert.match(a.id, /^test-own-/); assert.deepEqual(a.warnings, []);
  const x = await item(db, me, a.id);
  assert.equal(x.item.data_state, 'DECLARED'); assert.equal(x.item.facts.fiber_g.v, null); assert.equal(x.item.facts.fiber_g.why, 'not_declared'); assert.equal(x.item.facts.fiber_g.hi, null);
  assert.equal(x.status, 'unreviewed'); assert.equal(x.item.sources[0].line, OWN.source.text);
  assert.deepEqual((await ownSave(db, me, { ...OWN, facts: { ...OWN.facts, energy_kcal: 200 } })).warnings, ['energy_differs']);
  const b = await ownSave(db, me, { ...OWN, facts: { ...OWN.facts, salt_g: 1 } }, a.id, 1);
  assert.equal(b.version, 2); assert.equal((await item(db, me, a.id, 1)).item.facts.salt_g.v, null, 'version 1 is not changed');
  await assert.rejects(ownSave(db, me, OWN, a.id, 1), pc('kitchen_changed'));
  const p = await ownSave(db, me, { ...OWN, group: 'product', brand: 'TEST Marcă', source: { ...OWN.source, type: 'label' } });
  assert.deepEqual((await search(db, me, { group: 'product' })).items.map(i => i.id), [p.id], 'products are listed apart');
  assert.ok(!(await search(db, me, { group: 'ingredient' })).items.some(i => i.id === p.id));
  assert.equal((await search(db, me, { own: true })).total, 3); assert.equal((await search(db, me, { form: 'cooked' })).total, 1);
  await val(db, me, `select public.pc_cat_own_archive($1, true)`, [p.id]);
  assert.equal((await search(db, me, { group: 'product' })).total, 0);
});

test('own ingredient: usable in drafts at once, for the client only after review by other people', async () => {
  const { db, ids } = await setup(), me = ids.pro.id;
  const a = await ownSave(db, me, OWN), ref = `${a.id}@v1`;
  assert.equal((await put(db, ids, 'd1l', [{ ref, qty: 200 }])).kcal, 700);
  await assert.rejects(publish(db, ids), pc('catalog_not_approved'));
  const queue = async () => (await val(db, ids.expert.id, `select public.pc_cat_queue()`));
  assert.ok(!JSON.stringify(await queue()).includes(a.id), 'nobody else sees it before the author asks for a review');
  await assert.rejects(item(db, ids.expert.id, a.id), pc('not_found'));
  const hash = (await item(db, me, a.id)).hash;
  await val(db, me, `select public.pc_cat_request($1, 1, $2, 'TEST')`, [a.id, hash]);
  assert.ok(JSON.stringify(await queue()).includes(a.id));
  assert.ok(await item(db, ids.expert.id, a.id));
  await assert.rejects(item(db, ids.pro2.id, a.id), pc('not_found'), 'still not for other professionals');
  // the author, even as a reviewer, does not sign it
  await db.query(`update public.pro_catalog_items set owner = null where id = $1`, [a.id]);
  await db.query(`alter table public.pro_catalog_items disable trigger pc_cat_items_guard`); await db.query(`update public.pro_catalog_items set owner = $2 where id = $1`, [a.id, ids.expert.id]);
  await assert.rejects(decide(db, ids.expert.id, a.id, 'approval'), pc('own_not_reviewed_by_author'));
  await db.query(`update public.pro_catalog_items set owner = $2 where id = $1`, [a.id, me]); await db.query(`alter table public.pro_catalog_items enable trigger pc_cat_items_guard`);
  await approve(db, ids, a.id);
  await publish(db, ids);
  assert.equal((await plan(db, ids, ids.client.id))[ref].status, 'approved');
  // a correction is a new version and starts from zero
  await ownSave(db, me, { ...OWN, facts: { ...OWN.facts, protein_g: 13 } }, a.id, 1);
  await put(db, ids, 'd1l', [{ ref: `${a.id}@v2`, qty: 200 }]);
  await assert.rejects(publish(db, ids), pc('catalog_not_approved'));
});

test('goals and allergens: only with the consent, deleted when it is withdrawn, never a silent pass', async () => {
  const { db, ids } = await setup(), me = ids.pro.id;
  await goalsSet(db, ids, { protein_g: { min: 40, max: 80 }, salt_g: { max: 4 }, fiber_g: {} }, ['milk']);
  assert.deepEqual(await goals(db, ids, me), { goals: { protein_g: { min: 40, max: 80 }, salt_g: { max: 4 } }, avoid: ['milk'] });
  assert.deepEqual(await goals(db, ids, ids.client.id), await goals(db, ids, me), 'the client sees what was written about them');
  await assert.rejects(goals(db, ids, ids.expert.id), /pc:(not_pro|not_found)/);
  for (const [g, a, code] of [[{ protein_g: { min: 9, max: 5 } }, [], 'goals_range'], [{ protein_g: { min: -1 } }, [], 'goals_range'], [{ vitamina: { min: 1 } }, [], 'invalid_field'], [{}, ['lapte'], 'invalid_field'], [{ protein_g: { min: '4' } }, [], 'invalid_field']])
    await assert.rejects(goalsSet(db, ids, g, a), pc(code), JSON.stringify([g, a]));
  await assert.rejects(put(db, ids, 'd1l', [{ ref: BETA, qty: 100 }]), pc('catalog_allergen'));
  const r = await keep(db, me, { kind: 'recipe', servings: 1, items: [{ ref: BETA, qty: 100 }] });
  await assert.rejects(put(db, ids, 'd1l', [{ ref: `mine-${r.id}@v1`, qty: 1 }]), pc('catalog_allergen'), 'also inside an own recipe');
  // written down after the meal was already in the plan: publishing stops
  await goalsSet(db, ids, {}, []); await approve(db, ids, 'test-food-beta'); await put(db, ids, 'd1l', [{ ref: BETA, qty: 100 }]); await goalsSet(db, ids, { salt_g: { max: 4 } }, ['milk']);
  await assert.rejects(publish(db, ids), pc('catalog_allergen'));
  const consent = (c, on) => as(db, ids.client.id, `select public.pc_consent($1::uuid, $2, $3)`, [ids.link, c, on]);
  await consent('restrictions', false);
  assert.deepEqual(await goals(db, ids, me), { goals: { salt_g: { max: 4 } }, avoid: [] });
  await assert.rejects(goalsSet(db, ids, {}, ['milk']), pc('consent_missing'));
  await consent('targets', false);
  assert.deepEqual((await db.query(`select goals, avoid from public.pro_catalog_goals`)).rows, [{ goals: {}, avoid: [] }], 'deleted, not hidden');
  await assert.rejects(goalsSet(db, ids, { salt_g: { max: 4 } }), pc('consent_missing'));
  await consent('restrictions', true);
  await goalsSet(db, ids, {}, ['milk']);
  // a consent given for the old text (no allergens in it) is not enough
  await db.query(`update public.pro_catalog_settings set consents_since = now() + interval '1 hour'`);
  await assert.rejects(goalsSet(db, ids, {}, ['milk']), pc('consent_renew'));
  await consent('targets', true); await assert.rejects(goalsSet(db, ids, { salt_g: { max: 4 } }), pc('consent_renew'));
});

test('a meal made for one client goes away with that collaboration; export and account deletion cover everything', async () => {
  const { db, ids } = await setup(), me = ids.pro.id;
  await keep(db, me, { link: ids.link, items: [{ ref: ALPHA, qty: 100 }] });
  const t = await keep(db, me, { kind: 'template', name: 'TEST șablon', items: [{ ref: ALPHA, qty: 100 }] });
  const a = await ownSave(db, me, OWN);
  await goalsSet(db, ids, { salt_g: { max: 4 } }, []);
  const x = await val(db, me, `select public.pc_cat_export()`);
  assert.equal(x.kitchen.length, 2); assert.equal(x.own_ingredients[0].id, a.id);
  assert.equal((await val(db, ids.client.id, `select public.pc_cat_export()`)).goals_about_me[0].goals.salt_g.max, 4);
  assert.equal((await val(db, ids.pro2.id, `select public.pc_cat_export()`)).kitchen.length, 0);
  await db.query(`delete from public.pro_links where id = $1`, [ids.link]);
  assert.deepEqual((await kitchen(db, me)).entries.map(e => e.id), [t.id]);
  assert.equal((await db.query(`select count(*)::int n from public.pro_catalog_goals`)).rows[0].n, 0);
  await db.query(`delete from auth.users where id = $1`, [me]);
  assert.equal((await db.query(`select count(*)::int n from public.pro_kitchen`)).rows[0].n, 0);
  assert.deepEqual((await db.query(`select owner from public.pro_catalog_items where id = $1`, [a.id])).rows, [{ owner: null }], 'the record has no person attached any more');
});
