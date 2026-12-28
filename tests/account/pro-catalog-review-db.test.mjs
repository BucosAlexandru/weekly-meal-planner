// V3-CAT1 — professional review in the database: roles, points to confirm, versions,
// withdrawal, enrolment by two people, privacy. Runs the STAGED migrations on an in-memory PostgreSQL (PGlite) with
// FICTITIOUS records and synthetic accounts. No network, no Supabase project.
//   node --test tests/account/pro-catalog-review-db.test.mjs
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

test('approval: three different roles, every point confirmed, in order; no other account can do it', async () => {
  const { db, ids } = await setup();
  const id = 'test-recipe-gamma';
  for (const who of [ids.pro.id, ids.founder.id, ids.registrar.id, ids.reader.id]) await assert.rejects(decide(db, who, id, 'approval'), pc('verifier_required'));
  await assert.rejects(decide(db, ids.client.id, id, 'approval'), pc('not_pro'));
  await assert.rejects(decide(db, ids.expert.id, id, 'approval'), pc('gates_missing'));
  await assert.rejects(decide(db, ids.reader.id, id, 'text_reading', 'approved', { checks: { names_ok: true, meaning_ok: true } }), pc('checks_missing'));
  await assert.rejects(decide(db, ids.reader.id, id, 'text_reading', 'approved', { checks: { ...CHECKS.text_reading, extra: true } }), pc('invalid_field'));
  await decide(db, ids.reader.id, id, 'text_reading');
  for (const w of [[400], [400, 500], [0, 0]]) await assert.rejects(decide(db, ids.tester.id, id, 'kitchen_report', 'approved', { checks: { ...CHECKS.kitchen_report, final_grams: w } }), pc('kitchen_weights'));
  await decide(db, ids.tester.id, id, 'kitchen_report');
  assert.equal((await item(db, ids.pro.id, id)).status, 'unreviewed', 'two of three is not approved');
  assert.equal((await decide(db, ids.expert.id, id, 'approval')).status, 'approved');
  await assert.rejects(decide(db, ids.expert.id, 'test-food-omega', 'approval'), pc('catalog_not_validated'));
  assert.deepEqual(Object.fromEntries(Object.entries(CHECKS).map(([k, v]) => [k, Object.keys(v).filter(x => x !== 'final_grams')])), { ...CORE_CHECKS }, 'the page shows the same points');
});

test('texts are approved only when people have read all 14 languages', async () => {
  const { db, ids } = await setup();
  const A = await addUser(db, 'cat-citeste-a@example.test'), B = await addUser(db, 'cat-citeste-b@example.test');
  await enrol(db, ids, 'cat-citeste-a@example.test', 'reader', { languages: 'ro,en,es,fr,de,pt,ru' });
  await enrol(db, ids, 'cat-citeste-b@example.test', 'reader', { languages: 'ar,zh,ja,hi,tr,it,ko' });
  assert.equal((await decide(db, A, 'test-food-alpha', 'text_reading')).gates.text_reading, false);
  assert.equal((await decide(db, B, 'test-food-alpha', 'text_reading')).gates.text_reading, true);
});

test('changes requested, rejection and observations: a reason is needed, the professional sees it, a later yes by the same person replaces it', async () => {
  const { db, ids } = await setup();
  const id = 'test-food-alpha';
  await assert.rejects(decide(db, ids.expert.id, id, 'approval', 'rejected', { checks: {} }), pc('reason_required'));
  assert.equal((await decide(db, ids.expert.id, id, 'approval', 'changes_requested', { checks: {}, note: 'TEST: corectează denumirea' })).status, 'changes');
  const seen = await item(db, ids.pro.id, id);
  assert.equal(seen.reasons[0].note, 'TEST: corectează denumirea'); assert.ok(!JSON.stringify(seen).includes('cat-expert'), 'the reason, not who wrote it');
  const cur = seen;
  await as(db, ids.reader.id, `select public.pc_cat_note($1, 1, $2, 'TEST observație')`, [id, cur.hash]);
  await assert.rejects(as(db, ids.pro.id, `select public.pc_cat_note($1, 1, $2, 'TEST observație')`, [id, cur.hash]), pc('verifier_required'));
  assert.equal((await review(db, ids.expert.id, id)).notes[0].body, 'TEST observație');
  await assert.rejects(review(db, ids.pro.id, id), pc('verifier_required'));
  await decide(db, ids.reader.id, id, 'text_reading');
  assert.equal((await decide(db, ids.expert.id, id, 'approval')).status, 'approved');
});

test('asking for a review: once per version, closed by the decision', async () => {
  const { db, ids } = await setup();
  const { hash } = await item(db, ids.pro.id, 'test-food-alpha');
  const ask = who => as(db, who, `select public.pc_cat_request('test-food-alpha', 1, $1, 'TEST rog verificare')`, [hash]);
  await ask(ids.pro.id);
  await assert.rejects(ask(ids.pro.id), pc('already_requested'));
  assert.equal((await item(db, ids.pro.id, 'test-food-alpha')).status, 'requested');
  const q = await val(db, ids.expert.id, `select public.pc_cat_queue()`);
  assert.equal(q[0].id, 'test-food-alpha', 'requested first'); assert.equal(q[0].request_note, 'TEST rog verificare');
  await assert.rejects(as(db, ids.pro.id, `select public.pc_cat_queue()`), pc('verifier_required'));
  await approve(db, ids, 'test-food-alpha');
  assert.equal((await val(db, ids.expert.id, `select public.pc_cat_queue()`)).find(x => x.id === 'test-food-alpha').request_note, null);
});

test('a new version starts unapproved; the old one leaves the search, stays in published plans and cannot be added again', async () => {
  const { db, ids } = await setup();
  await approve(db, ids, 'test-food-alpha');
  await put(db, ids, 'd1l', [{ ref: ALPHA, qty: 100 }]); await publish(db, ids);
  const stale = await item(db, ids.expert.id, 'test-food-alpha');
  assert.deepEqual(await importItems(db, syntheticItems({ alphaV2: true })), { added: 1, unchanged: 5 });
  assert.equal((await search(db, ids.pro.id, { q: 'alfa', kind: 'food' })).items[0].ref, 'test-food-alpha@v2');
  assert.equal((await item(db, ids.pro.id, 'test-food-alpha')).status, 'unreviewed', 'the approval does not carry over');
  await assert.rejects(put(db, ids, 'd1c', [{ ref: ALPHA, qty: 100 }]), pc('catalog_old_version'));
  await assert.rejects(decide(db, ids.expert.id, 'test-food-alpha', 'approval', 'approved', { version: 1, hash: stale.hash }), pc('catalog_changed'), 'nobody signs what they no longer see');
  assert.equal((await plan(db, ids, ids.client.id))[ALPHA].status, 'approved');
  await assert.rejects(importItems(db, [{ ...syntheticItems()[0], category: 'fruits' }]), pc('catalog_version_conflict'), 'a version never changes its content');
});

test('revocation: at once out of new plans, the client is told, the reviewer or the registrar may do it, others may not', async () => {
  const { db, ids } = await setup();
  await approve(db, ids, 'test-food-alpha');
  await put(db, ids, 'd1l', [{ ref: ALPHA, qty: 100 }]); await publish(db, ids);
  const d = (await review(db, ids.registrar.id, 'test-food-alpha')).decisions.find(x => x.kind === 'approval');
  const rev = who => as(db, who, `select public.pc_cat_revoke($1::bigint, 'error')`, [d.seq]);
  await assert.rejects(rev(ids.pro.id), pc('verifier_required'));
  await assert.rejects(rev(ids.reader.id), /nepermis/);
  await rev(ids.registrar.id);
  await assert.rejects(rev(ids.registrar.id), /decizie/, 'only once');
  assert.equal((await item(db, ids.pro.id, 'test-food-alpha')).status, 'withdrawn');
  await assert.rejects(publish(db, ids), pc('catalog_not_approved'));
  await assert.rejects(put(db, ids, 'd2l', [{ ref: ALPHA, qty: 100 }]), pc('catalog_refused'));
  const seen = (await plan(db, ids, ids.client.id))[ALPHA];
  assert.equal(seen.status, 'withdrawn'); assert.deepEqual(Object.keys(seen.item).sort(), ['kind', 'names', 'per']);
});

test('a suspended reviewer: past approvals fall when voided, nothing new can be signed', async () => {
  const { db, ids } = await setup();
  await approve(db, ids, 'test-food-alpha');
  await assert.rejects(admin(db, ids.expert.id, 'suspend', { id: ids.reader.id, past: 'void', reason: 'error' }), pc('verifier_required'));
  await admin(db, ids.founder.id, 'suspend', { id: ids.expert.id, past: 'void', reason: 'licence_expired' });
  assert.equal((await item(db, ids.pro.id, 'test-food-alpha')).status, 'withdrawn');
  await assert.rejects(decide(db, ids.expert.id, 'test-food-alpha', 'approval'), pc('(not_pro|verifier_required)'));
});

test('enrolment needs two people: the registrar cannot confirm alone, nobody enrols themselves, the founder signs nothing', async () => {
  const { db, ids } = await setup();
  await addUser(db, 'cat-nou@example.test');
  const reg = { email: 'cat-nou@example.test', role: 'professional', method: 'id_document_seen', identity_hash: h('b'), registry_hash: h('c'), valid_until: '2099-01-01', full_name: 'TEST Nou', profession: 'x', registry_body: 'x', registry_number: 'x' };
  await assert.rejects(admin(db, ids.founder.id, 'register', reg), /nepermis/);
  const seq = Number(await admin(db, ids.registrar.id, 'register', reg));
  await assert.rejects(admin(db, ids.registrar.id, 'confirm', { of: seq }), /alta persoana/);
  await assert.rejects(admin(db, ids.registrar.id, 'register', { ...reg, email: ids.registrar.email }), /nepermis/);
  await assert.rejects(admin(db, ids.registrar.id, 'register', { ...reg, email: ids.founder.email }), /nepermis/);
  await assert.rejects(admin(db, ids.registrar.id, 'register', { ...reg, registry_number: '' }), pc('missing_field'));
  await assert.rejects(admin(db, ids.registrar.id, 'register', { ...reg, registry_hash: null }), /nevalide/);
  await assert.rejects(admin(db, ids.pro.id, 'register', reg), pc('verifier_required'));
  await addUser(db, 'om.real@clinica.ro');
  await assert.rejects(admin(db, ids.registrar.id, 'register', { ...reg, email: 'om.real@clinica.ro' }), pc('synthetic_mismatch'), 'a synthetic registrar vouches only for synthetic accounts');
});

test('synthetic reviewers cannot approve real records, and synthetic records never reach a real client', async () => {
  const { db, ids } = await setup();
  const real = { ...syntheticItems()[0], id: 'food-real', synthetic: false };
  await importItems(db, [real]);
  for (const [who, kind] of [[ids.reader.id, 'text_reading'], [ids.expert.id, 'approval']]) await assert.rejects(decide(db, who, 'food-real', kind), pc('synthetic_mismatch'));
  assert.equal((await item(db, ids.pro.id, 'food-real')).status, 'unreviewed');
  await put(db, ids, 'd1l', [{ ref: 'food-real@v1', qty: 100 }]);
  await assert.rejects(publish(db, ids), pc('catalog_not_approved'));
  await approve(db, ids, 'test-food-alpha');
  await put(db, ids, 'd1l', [{ ref: ALPHA, qty: 100 }]);
  await db.query(`update auth.users set email = 'client@clinica.ro' where id = $1`, [ids.client.id]);
  await assert.rejects(publish(db, ids), pc('synthetic_not_allowed'));
});

test('GDPR: the export holds the caller\'s own data only; deleting the account removes the identity and keeps a journal without names', async () => {
  const { db, ids } = await setup();
  await approve(db, ids, 'test-food-alpha');
  const ex = await val(db, ids.expert.id, `select public.pc_cat_export()`);
  assert.equal(ex.identity.full_name, 'TEST professional'); assert.equal(ex.journal.filter(e => e.event === 'decision').length, 1);
  const none = await val(db, ids.client.id, `select public.pc_cat_export()`);
  assert.deepEqual(none, { identity: null, journal: [], requests: [], notes: [] });
  await db.query(`delete from auth.users where id = $1`, [ids.expert.id]);
  assert.equal((await db.query(`select count(*)::int n from public.pro_catalog_verifier_identity where verifier_id = $1`, [ids.expert.id])).rows[0].n, 0);
  assert.equal((await journal(db, ids.founder.id)).ok, true);
  assert.ok(!(await db.query(`select string_agg(payload, '') t from public.pro_catalog_journal`)).rows[0].t.includes('TEST professional'));
});
