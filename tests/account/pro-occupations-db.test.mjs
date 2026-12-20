// V3-P2 — local proof of the invariants I-1…I-7 (docs/ai/PRO_V3_EXTENDED_SPEC.md §3.1)
// and of the fixes after the independent review (B1–B3, N1–N4, N12;
// docs/ai/pro-v3/REVIEW_P1.md), on an in-memory PostgreSQL (PGlite).
// No network, no Supabase project touched.
//   node --test tests/account/pro-occupations-db.test.mjs
//
// Roles as in Supabase: 'service' = the API (service_role), a uuid = a signed-in
// user (authenticated), db.query without a role = the database owner (used only
// to simulate time passing and to remove guards in the mutation tests).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { proDb, addPro, addUser } from './helpers/household-pg.mjs';

const STAGED = new URL('../../docs/autonomous/reports/staged/', import.meta.url);
const sqlFile = f => fs.readFileSync(new URL(f, STAGED), 'utf8').replace(/\r\n/g, '\n');
const P2 = sqlFile('V3-P2/02-migration.sql');
const P2_ROLLBACK = sqlFile('V3-P2/04-rollback.sql');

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
const pvErr = code => new RegExp(`pv:${code}\\b`);
const monday = async db => (await db.query(`select date_trunc('week', current_date)::date::text d`)).rows[0].d;
const inAYear = () => new Date(Date.now() + 360 * 864e5).toISOString();
const MEALS = { d1l: { ref: '12', label: 'Ciorbă', kcal: 420, protein: 28 } };

async function base() {
  const db = await proDb();          // V3-C1 + F1 + F2 + F3 (staged, from the V3 worktree)
  await db.exec(P2);
  return db;
}
// the API (service role) declares an occupation for a professional
async function declare(db, user, occupation, { country = 'RO', status = 'pending', specs = [] } = {}) {
  return (await one(db, 'service', `insert into public.pro_occupations (user_id, occupation, practice_country, status, specializations)
                                    values ($1, $2, $3, $4, $5::text[]) returning id`, [user, occupation, country, status, specs])).id;
}
// the professional's evidence (API), accepted by the administrator (v3_cred_review)
async function credential(db, occ, { accept = true, validUntil = null } = {}) {
  const id = (await one(db, 'service', `insert into public.pro_credentials (occupation_id, kind, issuer, valid_until)
                                        values ($1, 'certificate', 'Emitent de test', $2) returning id`, [occ, validUntil])).id;
  await one(db, 'service', `select public.v3_cred_review($1, $2, $3, 'owner@example.org')`, [id, accept, accept ? null : 'Nelizibil']);
  return id;
}
async function review(db, occ, action, { tier = null, right = 'not_applicable', reason = null, reg = null, until = inAYear() } = {}) {
  return (await one(db, 'service', `select public.v3_occ_review($1, $2, $3, $4, $5, $6, $7, $8, 'owner@example.org', $9::timestamptz) r`,
    [occ, action, tier, right, reg, reg ? 'D-1' : null, reg ? 'https://example.org/registru' : null, reason, until])).r;
}
// declare + evidence + verify, as the full flow does
async function verified(db, user, occupation, tier, right = 'not_applicable', opts = {}) {
  const occ = await declare(db, user, occupation, opts);
  if (right !== 'confirmed') await credential(db, occ);
  assert.equal(await review(db, occ, 'verify', { tier, right, reg: right === 'confirmed' ? 'Registrul de test' : null }), 'ok');
  return occ;
}
// a professional whose verified profile existed when V3-P2 first ran (the A1 snapshot)
async function legacyPro(db, email, opts) {
  const id = await addPro(db, email, opts);
  await db.query(`insert into public.pro_legacy_a1 (user_id) values ($1)`, [id]);   // owner, as the migration's snapshot
  return id;
}
const cats = async (db, user) => (await one(db, 'service', `select public.pv_categories($1) c`, [user])).c;
const invite = (db, pro, email, requested, n) =>
  as(db, pro, `select public.pc_invite($1, 'Client', $2::text[], $3, 7) id`, [email, requested, h(n)]);
async function client(db, pro, email, requested, n) {
  const C = await addUser(db, email);
  const link = (await invite(db, pro, email, requested, n)).rows[0].id;
  await as(db, C, `select public.pc_accept($1, $2::text[])`, [h(n), requested]);
  return { C, link };
}

test('transitional rule A1: a verified V3-F3 profile from the snapshot keeps its V3-F3 behaviour; nobody joins it later', async () => {
  const db = await base();
  const MA = await legacyPro(db, 'maria@example.org', { profession: 'dietitian' });
  const TR = await legacyPro(db, 'tudor@example.org', { profession: 'trainer' });
  const LATE = await addPro(db, 'late@example.org', { profession: 'dietitian' });   // verified after the migration
  assert.deepEqual(await cats(db, LATE), [], 'not in the snapshot: needs an occupation review');
  assert.deepEqual(await cats(db, MA), ['adherence', 'feedback', 'restrictions', 'targets', 'training_days']);
  assert.deepEqual(await cats(db, TR), ['adherence', 'feedback', 'restrictions', 'targets', 'training_days']);
  await invite(db, MA, 'radu@example.org', ['targets', 'restrictions', 'feedback', 'adherence'], 'a');
  const UN = await addPro(db, 'ion@example.org', { status: 'pending' });
  assert.deepEqual(await cats(db, UN), [], 'an unverified profile has nothing');
});

test('B2: rule A1 ends for good at the first occupation row; deleting the row does not bring it back', async () => {
  const db = await base();
  const MA = await legacyPro(db, 'maria@example.org', { profession: 'dietitian' });
  const occ = await declare(db, MA, 'dietitian', { status: 'declared' });
  assert.deepEqual(await cats(db, MA), []);
  await as(db, 'service', `delete from public.pro_occupations where id = $1`, [occ]);   // a never-decided row may be withdrawn
  assert.deepEqual(await cats(db, MA), [], 'still nothing: the durable marker keeps A1 off');
});

test('I-1 / I-5: a paid Pro with no verified occupation is in the sandbox: no invitation, no client functions', async () => {
  const db = await base();
  const MA = await legacyPro(db, 'maria@example.org', { profession: 'dietitian' });   // profile verified, Pro paid
  await declare(db, MA, 'dietitian');
  assert.deepEqual(await cats(db, MA), []);
  await assert.rejects(invite(db, MA, 'radu@example.org', ['feedback'], 'a'), pcErr('pro_not_verified'));
  await assert.rejects(as(db, MA, `select public.pc_home($1::date)`, [await monday(db)]), pcErr('pro_not_verified'));
  // paid but verified occupation and NOT paid → no client functions either (V3-F3 rule kept)
  const NP = await addPro(db, 'np@example.org', { paidUntil: null });
  await verified(db, NP, 'personal_trainer', 'sport', 'document_only');
  await assert.rejects(invite(db, NP, 'x@example.org', ['feedback'], 'b'), pcErr('pro_inactive'));
});

test('I-2: a commercial title (general) cannot ask for targets or training days; the union of occupations applies', async () => {
  const db = await base();
  const CO = await addPro(db, 'coach@example.org', { profession: 'nutritionist' });
  await verified(db, CO, 'yoga_instructor', 'general');
  assert.deepEqual(await cats(db, CO), ['adherence', 'feedback', 'restrictions']);
  await assert.rejects(invite(db, CO, 'radu@example.org', ['targets', 'feedback'], 'a'), pcErr('category_not_allowed'));
  await assert.rejects(invite(db, CO, 'radu@example.org', ['training_days'], 'b'), pcErr('category_not_allowed'));
  await invite(db, CO, 'radu@example.org', ['feedback', 'adherence'], 'c');
  await verified(db, CO, 'personal_trainer', 'sport', 'document_only');
  await invite(db, CO, 'dana@example.org', ['targets', 'training_days', 'feedback'], 'd');
});

test('I-3 / I-4: the tier never exceeds the ceiling; clinical can never be granted', async () => {
  const db = await base();
  const P = await addPro(db, 'p@example.org');
  const yoga = await declare(db, P, 'yoga_instructor'); await credential(db, yoga);
  await assert.rejects(review(db, yoga, 'verify', { tier: 'nutrition' }), pvErr('tier_above_ceiling'));
  await assert.rejects(review(db, yoga, 'verify', { tier: 'sport' }), pvErr('tier_above_ceiling'));
  const pt = await declare(db, P, 'personal_trainer'); await credential(db, pt);
  await assert.rejects(review(db, pt, 'verify', { tier: 'nutrition', right: 'document_only' }), pvErr('tier_above_ceiling'), 'lateral tiers do not mix');
  const md = await declare(db, P, 'physician_specialist');
  await assert.rejects(review(db, md, 'verify', { tier: 'clinical', right: 'confirmed', reg: 'Colegiul Medicilor' }), pvErr('tier_not_allowed'));
  assert.equal(await review(db, md, 'verify', { tier: 'nutrition', right: 'confirmed', reg: 'Colegiul Medicilor' }), 'ok');
  // even the database owner cannot store 'clinical': first the guard, then — guard removed — the column
  await assert.rejects(db.query(`update public.pro_occupations set granted_tier = 'clinical' where id = $1`, [md]), pvErr('tier_above_ceiling'));
  await db.exec(`alter table public.pro_occupations disable trigger pro_occupations_guard`);
  await assert.rejects(db.query(`update public.pro_occupations set granted_tier = 'clinical' where id = $1`, [md]), /check constraint/);
  await db.exec(`alter table public.pro_occupations enable trigger pro_occupations_guard`);
  const hc = await declare(db, P, 'health_coach'); await credential(db, hc);
  await assert.rejects(review(db, hc, 'verify', { tier: 'general', right: 'confirmed', reg: 'X' }), pvErr('invalid_field'), 'commercial = not_applicable only');
  await assert.rejects(db.query(`insert into public.pro_occupation_catalog (code, domain, title_kind, max_tier) values ('fake_title', 'wellness', 'commercial', 'nutrition')`), /check constraint/);
  await declare(db, P, 'pilates_instructor');                                      // the 5th
  await assert.rejects(declare(db, P, 'mobility_coach'), pvErr('too_many_occupations'), 'at most 5');
});

test('N1–N3: specializations from the catalog; pilot, country and evidence rules; nutrition needs a right to practise', async () => {
  const db = await base();
  const P = await addPro(db, 'p@example.org');
  await assert.rejects(declare(db, P, 'dietitian', { specs: ['invented_thing'] }), pvErr('invalid_specialization'));
  await assert.rejects(declare(db, P, 'personal_trainer', { specs: ['clinical_nutrition'] }), pvErr('invalid_specialization'), 'not applicable to this occupation');
  const cl = await declare(db, P, 'dietitian', { specs: ['clinical_nutrition'] });
  await assert.rejects(review(db, cl, 'verify', { tier: 'nutrition', right: 'confirmed', reg: 'CDR' }), pvErr('specialization_blocked'));
  const Q = await addPro(db, 'q@example.org');
  const ped = await declare(db, Q, 'nutritionist', { specs: ['pediatric_nutrition'] }); await credential(db, ped);
  await assert.rejects(review(db, ped, 'verify', { tier: 'nutrition', right: 'document_only' }), pvErr('specialization_blocked'), 'minors: disabled');
  const nat = await declare(db, Q, 'naturopath'); await credential(db, nat);
  await assert.rejects(review(db, nat, 'verify', { tier: 'general', right: 'document_only' }), pvErr('not_in_pilot'));
  const fr = await declare(db, Q, 'dietitian', { country: 'FR' });
  await assert.rejects(review(db, fr, 'verify', { tier: 'nutrition', right: 'confirmed', reg: 'RPPS' }), pvErr('country_not_open'));
  const nu = await declare(db, Q, 'personal_trainer');
  await assert.rejects(review(db, nu, 'verify', { tier: 'sport', right: 'document_only' }), pvErr('evidence_missing'));
  const R = await addPro(db, 'r@example.org');
  const di = await declare(db, R, 'dietitian'); await credential(db, di);
  await assert.rejects(review(db, di, 'verify', { tier: 'nutrition', right: 'not_applicable' }), pvErr('invalid_field'), 'nutrition needs a right to practise');
  // a rejected credential is no evidence; an expired one neither
  const ex = await declare(db, R, 'fitness_instructor'); await credential(db, ex, { accept: false });
  await assert.rejects(review(db, ex, 'verify', { tier: 'sport', right: 'document_only' }), pvErr('evidence_missing'));
  // re-verification ends no later than the credential's expiry
  const soon = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const pt = await declare(db, R, 'personal_trainer'); await credential(db, pt, { validUntil: soon });
  assert.equal(await review(db, pt, 'verify', { tier: 'sport', right: 'document_only' }), 'ok');
  const rb = (await db.query(`select reverify_by::date::text d from public.pro_occupations where id = $1`, [pt])).rows[0].d;
  assert.equal(rb, soon);
  await assert.rejects(review(db, pt, 'verify', { tier: 'sport', right: 'document_only', until: new Date(Date.now() + 400 * 864e5).toISOString() }), pvErr('invalid_field'), 'max 12 months');
});

test('I-6 / B3: only the review functions write decided fields; the API role cannot, whatever session flag it sets', async () => {
  const db = await base();
  const P = await addPro(db, 'p@example.org');
  const occ = await declare(db, P, 'dietitian');
  for (const sql of [
    `update public.pro_occupations set status = 'verified', granted_tier = 'nutrition' where id = $1`,
    `update public.pro_occupations set practice_right = 'confirmed' where id = $1`,
    `update public.pro_occupations set register_no = '123' where id = $1`]) {
    await assert.rejects(as(db, 'service', sql, [occ]), pvErr('not_allowed'), sql);
  }
  await assert.rejects(db.transaction(async tx => {                     // the old session-flag bypass is gone
    await tx.query(`select set_config('mp.occ_review', 'on', true)`);
    await tx.exec(`set local role service_role`);
    await tx.query(`update public.pro_occupations set status = 'verified', granted_tier = 'nutrition', practice_right = 'document_only',
                    verified_at = now(), reverify_by = now() + interval '6 months' where id = $1`, [occ]);
  }), pvErr('not_allowed'));
  await assert.rejects(as(db, 'service', `insert into public.pro_occupations (user_id, occupation, practice_country, status, granted_tier)
                                          values ($1, 'nutritionist', 'RO', 'verified', 'nutrition')`, [P]), pvErr('not_allowed'));
  // the service role has only the privileges it needs
  await assert.rejects(as(db, 'service', `update public.pro_occupation_catalog set max_tier = 'nutrition' where code = 'yoga_instructor'`), /permission denied/);
  await assert.rejects(as(db, 'service', `insert into public.pro_occupation_reviews (user_id, occupation, practice_country, action, admin_email) values ($1, 'x', 'RO', 'verify', 'a@b.c')`, [P]), /permission denied/);
  await assert.rejects(as(db, 'service', `truncate public.pro_occupation_reviews`), /permission denied|cannot be truncated/);
  await assert.rejects(db.query(`truncate public.pro_occupation_reviews`), /cannot be truncated/, 'not even the owner, by mistake');
  await assert.rejects(as(db, 'service', `insert into public.pro_legacy_a1 (user_id) values ($1)`, [P]), /permission denied/);
  await assert.rejects(as(db, 'service', `delete from public.pro_legacy_a1`), /permission denied/);
  // credential decisions are the administrator's
  const cr = (await one(db, 'service', `insert into public.pro_credentials (occupation_id, kind, issuer) values ($1, 'degree', 'Universitate') returning id`, [occ])).id;
  await assert.rejects(as(db, 'service', `update public.pro_credentials set status = 'accepted' where id = $1`, [cr]), pvErr('not_allowed'));
  await assert.rejects(as(db, 'service', `insert into public.pro_credentials (occupation_id, kind, issuer, status) values ($1, 'degree', 'U', 'accepted')`, [occ]), pvErr('not_allowed'));
  // users and anonymous visitors see none of it
  for (const t of ['pro_occupations', 'pro_occupation_catalog', 'pro_specialization_catalog', 'pro_practice_countries', 'pro_credentials', 'pro_occupation_reviews', 'pro_legacy_a1']) {
    await assert.rejects(as(db, P, `select * from public.${t}`), /permission denied/, `${t}: authenticated`);
    await assert.rejects(as(db, 'anon', `select * from public.${t}`), /permission denied/, `${t}: anon`);
  }
  await assert.rejects(as(db, P, `select public.v3_occ_review($1, 'verify', 'nutrition', 'confirmed', 'R', '1', null, null, 'x@example.org', now() + interval '6 months')`, [occ]), /permission denied/);
  await assert.rejects(as(db, P, `select public.pv_categories($1)`, [P]), /permission denied/);
  const Q = await addPro(db, 'q@example.org');
  const qdoc = (await db.query(`select id from public.pro_documents where user_id = $1 limit 1`, [Q])).rows[0].id;
  await assert.rejects(as(db, 'service', `insert into public.pro_credentials (occupation_id, kind, issuer, document_id) values ($1, 'registration', 'CDR', $2)`, [occ, qdoc]), pvErr('document_not_own'));
});

test('B2: decided rows cannot be deleted; the append-only log survives; an account deletion still removes everything', async () => {
  const db = await base();
  const P = await addPro(db, 'p@example.org');
  const occ = await verified(db, P, 'personal_trainer', 'sport', 'document_only');
  assert.equal(await review(db, occ, 'suspend', { reason: 'Plângere în analiză' }), 'ok');
  await assert.rejects(as(db, 'service', `delete from public.pro_occupations where id = $1`, [occ]), pvErr('not_allowed'));
  assert.deepEqual(await cats(db, P), [], 'suspended stays suspended');
  await assert.rejects(db.query(`delete from public.pro_occupation_reviews`), /append-only/);
  await assert.rejects(db.query(`update public.pro_occupation_reviews set reason = 'x'`), /append-only/);
  // the only way out of 'suspended' is the administrator's 'reopen' (→ pending, nothing granted)
  assert.equal(await review(db, occ, 'reopen'), 'ok');
  const o = (await db.query(`select status, granted_tier, practice_right, verified_at, reverify_by from public.pro_occupations where id = $1`, [occ])).rows[0];
  assert.deepEqual(o, { status: 'pending', granted_tier: null, practice_right: 'unchecked', verified_at: null, reverify_by: null }, 'NB-6: like an edit');
  const n = async () => (await db.query(`select count(*)::int n from public.pro_occupation_reviews where user_id = $1`, [P])).rows[0].n;
  assert.equal(await n(), 4, 'credential_accept, verify, suspend, reopen');
  // account deletion (auth.users cascade): everything goes, no guard blocks it
  await db.query(`delete from auth.users where id = $1`, [P]);
  assert.equal(await n(), 0);
  assert.equal((await db.query(`select count(*)::int n from public.pro_occupations where user_id = $1`, [P])).rows[0].n, 0);
});

test('I-7 (partial): suspending one occupation hides its categories at once; the client side keeps working', async () => {
  const db = await base();
  const MA = await addPro(db, 'maria@example.org');
  const diet = await verified(db, MA, 'dietitian', 'nutrition', 'confirmed');
  await verified(db, MA, 'yoga_instructor', 'general');
  const { C: RA, link } = await client(db, MA, 'radu@example.org', ['targets', 'feedback', 'adherence'], 'a');
  await as(db, MA, `select public.pc_set_targets($1, 1400, 90, null, null)`, [link]);
  const week = await monday(db);
  let c = (await one(db, MA, `select public.pc_client($1::uuid, $2::date) s`, [link, week])).s;
  assert.equal(c.targets.kcal, 1400);
  assert.equal(await review(db, diet, 'suspend', { reason: 'Radiată din registru', right: 'not_found' }), 'ok');
  c = (await one(db, MA, `select public.pc_client($1::uuid, $2::date) s`, [link, week])).s;
  assert.equal(c.targets, undefined, 'targets hidden at once');
  assert.deepEqual(c.consents, ['adherence', 'feedback']);
  await assert.rejects(as(db, MA, `select public.pc_set_targets($1, 1500, 90, null, null)`, [link]), pcErr('consent_missing'));
  await as(db, RA, `select public.pc_consent($1, 'targets', false)`, [link]);
  await as(db, RA, `select public.pc_consent($1, 'targets', true)`, [link]);
  await as(db, RA, `select public.pc_consent($1, 'targets', true)`, [link]);
  const open = await db.query(`select count(*)::int n from public.pro_link_consents where link_id = $1 and category = 'targets' and withdrawn_at is null`, [link]);
  assert.equal(open.rows[0].n, 1);
  const card = (await one(db, 'service', `select public.pc_pro_card($1) c`, [MA])).c;
  assert.deepEqual(card.occupations.map(o => o.occupation), ['yoga_instructor']);
  assert.deepEqual(card.allows, ['adherence', 'feedback', 'restrictions']);
  assert.equal(card.still_verified, true);
});

test('B1 / I-7 (total): with no usable category left, the professional loses every client function at once', async () => {
  const db = await base();
  const MA = await addPro(db, 'maria@example.org');
  const diet = await verified(db, MA, 'dietitian', 'nutrition', 'confirmed');
  const { C: RA, link } = await client(db, MA, 'radu@example.org', ['feedback', 'adherence'], 'a');
  const week = await monday(db);
  await as(db, MA, `select public.pc_save_plan($1, $2::date, $3::jsonb, null)`, [link, week, JSON.stringify(MEALS)]);
  const logs = async () => (await db.query(`select count(*)::int n from public.pro_access_log where link_id = $1`, [link])).rows[0].n;
  assert.equal(await review(db, diet, 'suspend', { reason: 'Radiată din registru', right: 'not_found' }), 'ok');
  const before = await logs();
  for (const [sql, params] of [[`select public.pc_home($1::date)`, [week]], [`select public.pc_client($1::uuid, $2::date)`, [link, week]],
                               [`select public.pc_publish($1, $2::date)`, [link, week]], [`select public.pc_save_plan($1, $2::date, '{}'::jsonb, null)`, [link, week]],
                               [`select public.pc_rename($1, 'X')`, [link]]]) {
    await assert.rejects(as(db, MA, sql, params), pcErr('pro_not_verified'), sql);
  }
  assert.equal(await logs(), before, 'nothing logged: nothing was shown');
  const card = (await one(db, 'service', `select public.pc_pro_card($1) c`, [MA])).c;
  assert.equal(card.still_verified, false, 'the client sees the suspended state');
  // ending the collaboration stays possible; the client keeps their side
  const mine = (await one(db, RA, `select public.pc_mine($1::date) s`, [week])).s;
  assert.ok(mine);
  await as(db, MA, `select public.pc_end($1)`, [link]);
});

test('B1: an occupation whose re-verification date passes stops working by itself (no job)', async () => {
  const db = await base();
  const MA = await addPro(db, 'maria@example.org');
  const occ = await verified(db, MA, 'personal_trainer', 'sport', 'document_only');
  await client(db, MA, 'radu@example.org', ['targets'], 'a');
  await db.query(`update public.pro_occupations set reverify_by = now() - interval '1 minute' where id = $1`, [occ]);   // time passes (owner)
  assert.deepEqual(await cats(db, MA), []);
  await assert.rejects(as(db, MA, `select public.pc_home($1::date)`, [await monday(db)]), pcErr('pro_not_verified'));
  // renewal: 'verify' from 'verified' (N4) restores it without passing through 'pending'
  assert.equal(await review(db, occ, 'verify', { tier: 'sport', right: 'document_only' }), 'ok');
  assert.ok((await cats(db, MA)).includes('targets'));
});

test('an invitation cannot be accepted while the professional has no category; an edit drops the grant at once', async () => {
  const db = await base();
  const MA = await addPro(db, 'maria@example.org');
  const RA = await addUser(db, 'radu@example.org');
  const diet = await verified(db, MA, 'dietitian', 'nutrition', 'confirmed');
  await invite(db, MA, 'radu@example.org', ['feedback'], 'a');
  await as(db, 'service', `update public.pro_occupations set status = 'pending', specializations = '{sport_nutrition}' where id = $1`, [diet]);
  const o = (await db.query(`select status, granted_tier, practice_right from public.pro_occupations where id = $1`, [diet])).rows[0];
  assert.deepEqual(o, { status: 'pending', granted_tier: null, practice_right: 'unchecked' });
  assert.deepEqual(await cats(db, MA), []);
  await assert.rejects(as(db, RA, `select public.pc_accept($1, $2::text[])`, [h('a'), ['feedback']]), pcErr('pro_unavailable'));
});

// the API (service_role) deletes a verified profile and inserts the very same row again
async function recreateProfile(db, user) {
  const row = (await db.query(`select to_jsonb(p) j from public.professional_profiles p where user_id = $1`, [user])).rows[0].j;
  await as(db, 'service', `delete from public.professional_profiles where user_id = $1`, [user]);
  await as(db, 'service', `insert into public.professional_profiles select * from jsonb_populate_record(null::public.professional_profiles, $1::jsonb)`, [row]);
  assert.equal((await db.query(`select status from public.professional_profiles where user_id = $1`, [user])).rows[0].status, 'verified');
}

test('BLK-1: deleting and re-creating the profile (API) never brings rule A1 back', async () => {
  const db = await base();
  const MA = await legacyPro(db, 'maria@example.org', { profession: 'dietitian' });
  assert.equal((await cats(db, MA)).length, 5);
  await recreateProfile(db, MA);
  assert.deepEqual(await cats(db, MA), [], 'the snapshot lost the row with the profile; nothing re-adds it');
  // a suspended occupation wiped by deleting the profile does not come back either
  const P = await addPro(db, 'p@example.org');
  const occ = await verified(db, P, 'personal_trainer', 'sport', 'document_only');
  await review(db, occ, 'suspend', { reason: 'Test' });
  await assert.rejects(as(db, 'service', `delete from public.professional_profiles where user_id = $1`, [P]), pvErr('not_allowed'),
    'R3-NB-2: a profile with decided rows goes only with the account');
  assert.deepEqual(await cats(db, P), []);
  assert.equal((await db.query(`select count(*)::int n from public.pro_occupation_reviews where user_id = $1`, [P])).rows[0].n, 3, 'the log survived');
});

test('BLK-2: decided evidence is frozen for the API; pending evidence can still change', async () => {
  const db = await base();
  const P = await addPro(db, 'p@example.org');
  const occ = await declare(db, P, 'personal_trainer');
  const soon = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const acc = await credential(db, occ, { validUntil: soon });
  for (const sql of [`update public.pro_credentials set valid_until = null where id = $1`,
                     `update public.pro_credentials set issuer = 'Altul', credential_no = 'FAKE' where id = $1`,
                     `update public.pro_credentials set kind = 'licence' where id = $1`,
                     `delete from public.pro_credentials where id = $1`]) {
    await assert.rejects(as(db, 'service', sql, [acc]), pvErr('not_allowed'), sql);
  }
  const pen = (await one(db, 'service', `insert into public.pro_credentials (occupation_id, kind, issuer) values ($1, 'degree', 'Universitatea Y') returning id`, [occ])).id;
  await as(db, 'service', `update public.pro_credentials set issuer = 'Universitatea X' where id = $1`, [pen]);
  await as(db, 'service', `delete from public.pro_credentials where id = $1`, [pen]);
  assert.equal(await review(db, occ, 'verify', { tier: 'sport', right: 'document_only' }), 'ok');
  const rb = (await db.query(`select reverify_by::date::text d from public.pro_occupations where id = $1`, [occ])).rows[0].d;
  assert.equal(rb, soon, 'the expiry cap holds');
});

test('NB-1: only valid evidence caps the date; NB-2: a suspended professional can still cancel an invitation', async () => {
  const db = await base();
  const P = await addPro(db, 'p@example.org');
  const occ = await declare(db, P, 'personal_trainer');
  const later = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
  await credential(db, occ, { validUntil: later });
  const old = (await one(db, 'service', `insert into public.pro_credentials (occupation_id, kind, issuer, valid_until) values ($1, 'certificate', 'Vechi', '2020-01-01') returning id`, [occ])).id;
  await one(db, 'service', `select public.v3_cred_review($1, true, null, 'owner@example.org')`, [old]);
  assert.equal(await review(db, occ, 'verify', { tier: 'sport', right: 'document_only' }), 'ok');
  const rb = (await db.query(`select reverify_by::date::text d from public.pro_occupations where id = $1`, [occ])).rows[0].d;
  assert.equal(rb, later, 'the expired certificate does not kill the verification');
  const inv = (await invite(db, P, 'radu@example.org', ['feedback'], 'a')).rows[0].id;
  await review(db, occ, 'suspend', { reason: 'Test' });
  await as(db, P, `select public.pc_revoke($1)`, [inv]);
  assert.equal((await db.query(`select count(*)::int n from public.pro_links where id = $1`, [inv])).rows[0].n, 0);
});

test('NB-3: no access-log row when nothing allowed is shown; NB-7: closing a country stops it at once', async () => {
  const db = await base();
  const MA = await addPro(db, 'maria@example.org');
  const diet = await verified(db, MA, 'dietitian', 'nutrition', 'confirmed');
  await verified(db, MA, 'yoga_instructor', 'general');
  const { link } = await client(db, MA, 'radu@example.org', ['targets'], 'a');
  await review(db, diet, 'suspend', { reason: 'Test' });
  const week = await monday(db);
  await as(db, MA, `select public.pc_home($1::date)`, [week]);
  await as(db, MA, `select public.pc_client($1::uuid, $2::date)`, [link, week]);
  assert.equal((await db.query(`select count(*)::int n from public.pro_access_log where link_id = $1 and at > now() - interval '1 second'`, [link])).rows[0].n,
    0, 'only targets were consented, and targets are no longer allowed');
  const before = await cats(db, MA);
  assert.ok(before.length > 0);
  await db.query(`update public.pro_occupation_catalog set in_pilot = false where code = 'yoga_instructor'`);   // taken out of the pilot
  assert.deepEqual(await cats(db, MA), [], 'the only verified, unsuspended occupation is out of the pilot');
  await db.query(`update public.pro_occupation_catalog set in_pilot = true where code = 'yoga_instructor'`);
  assert.deepEqual(await cats(db, MA), before);
  await db.query(`delete from public.pro_practice_countries where country = 'RO'`);   // the owner closes the country
  assert.deepEqual(await cats(db, MA), []);
});

// the API runs several statements in one transaction (to plant a trigger of its own)
async function asMany(db, who, sqls) {
  const claims = who === 'service' ? { role: 'service_role' } : { sub: who, role: 'authenticated' };
  return db.transaction(async tx => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    await tx.exec(`set local role ${who === 'service' ? 'service_role' : 'authenticated'}`);
    const out = [];
    for (const [q, p] of sqls) out.push((await tx.query(q, p || [])).rows);
    return out;
  });
}
const docOf = async (db, user) => (await db.query(`select id from public.pro_documents where user_id = $1 order by id limit 1`, [user])).rows[0].id;

test('R3-BLK-1: the document behind decided evidence cannot be deleted by the API; pending evidence does not hold it', async () => {
  const db = await base();
  const P = await addPro(db, 'p@example.org');
  const doc = await docOf(db, P);
  const occ = await declare(db, P, 'personal_trainer');
  const k = (await one(db, 'service', `insert into public.pro_credentials (occupation_id, kind, issuer, document_id) values ($1, 'certificate', 'Emitent', $2) returning id`, [occ, doc])).id;
  await one(db, 'service', `select public.v3_cred_review($1, true, null, 'owner@example.org')`, [k]);
  await assert.rejects(as(db, 'service', `delete from public.pro_documents where id = $1`, [doc]), pvErr('not_allowed'));
  assert.deepEqual((await db.query(`select status, document_id from public.pro_credentials where id = $1`, [k])).rows[0], { status: 'accepted', document_id: doc });
  // a pending credential does not hold its document: replacing a file keeps working
  const Q = await addPro(db, 'q@example.org');
  const docQ = await docOf(db, Q);
  const occQ = await declare(db, Q, 'personal_trainer');
  const kq = (await one(db, 'service', `insert into public.pro_credentials (occupation_id, kind, issuer, document_id) values ($1, 'certificate', 'Emitent', $2) returning id`, [occQ, docQ])).id;
  await as(db, 'service', `delete from public.pro_documents where id = $1`, [docQ]);
  assert.equal((await db.query(`select document_id from public.pro_credentials where id = $1`, [kq])).rows[0].document_id, null);
});

test('R3-NB-1: a trigger planted by the API cannot delete decided rows (who deletes, not the trigger depth)', async () => {
  const db = await base();
  const P = await addPro(db, 'p@example.org');
  const occ = await declare(db, P, 'personal_trainer');
  const acc = await credential(db, occ);
  assert.equal(await review(db, occ, 'verify', { tier: 'sport', right: 'document_only' }), 'ok');
  for (const del of [`delete from public.pro_credentials where id = '${acc}'`, `delete from public.pro_occupations where id = '${occ}'`]) {
    await assert.rejects(asMany(db, 'service', [
      [`create function pg_temp.x() returns trigger language plpgsql as $f$ begin ${del}; return null; end $f$`],
      [`create trigger zz after insert on public.pro_links for each statement execute function pg_temp.x()`],
      [`insert into public.pro_links (pro_id, label, email, requested, token_hash, expires_at) values ($1, 'x', 'z@example.org', '{feedback}', repeat('9', 64), now() + interval '1 day')`, [P]],
    ]), pvErr('not_allowed'), del);
  }
  assert.equal((await db.query(`select count(*)::int n from public.pro_credentials where id = $1`, [acc])).rows[0].n, 1);
  // account deletion (cascade, as the owner) still removes everything
  await db.query(`delete from auth.users where id = $1`, [P]);
  assert.equal((await db.query(`select count(*)::int n from public.pro_occupations where user_id = $1`, [P])).rows[0].n, 0);
});

test('R3-NB-3: the administrator accepts exactly what was looked at; the log keeps it. R3-NB-4: the card lists only what counts', async () => {
  const db = await base();
  const P = await addPro(db, 'p@example.org');
  const occ = await declare(db, P, 'personal_trainer');
  const k = (await one(db, 'service', `insert into public.pro_credentials (occupation_id, kind, issuer, credential_no, valid_until) values ($1, 'certificate', 'Emitent real', 'C-1', '2030-01-01') returning id`, [occ])).id;
  const seen = { kind: 'certificate', issuer: 'Emitent real', credential_no: 'C-1', issued_on: null, valid_until: '2030-01-01', document_id: null };
  await as(db, 'service', `update public.pro_credentials set issuer = 'Fals', valid_until = null where id = $1`, [k]);   // swapped meanwhile
  assert.equal((await one(db, 'service', `select public.v3_cred_review($1, true, null, 'owner@example.org', $2::jsonb) r`, [k, JSON.stringify(seen)])).r, 'status_changed');
  assert.equal((await db.query(`select status from public.pro_credentials where id = $1`, [k])).rows[0].status, 'pending');
  await as(db, 'service', `update public.pro_credentials set issuer = 'Emitent real', valid_until = '2030-01-01' where id = $1`, [k]);
  assert.equal((await one(db, 'service', `select public.v3_cred_review($1, true, null, 'owner@example.org', $2::jsonb) r`, [k, JSON.stringify(seen)])).r, 'ok');
  assert.equal((await one(db, 'service', `select public.v3_cred_review($1, false, 'Din nou', 'owner@example.org') r`, [k])).r, 'status_changed', 'decided once');
  const ev = (await db.query(`select evidence from public.pro_occupation_reviews where action = 'credential_accept' and occupation_id = $1`, [occ])).rows[0].evidence;
  assert.deepEqual(ev, { ...seen, document_path: null, document_bytes: null });
  assert.equal(await review(db, occ, 'verify', { tier: 'sport', right: 'document_only' }), 'ok');
  const card = async () => (await one(db, 'service', `select public.pc_pro_card($1) c`, [P])).c;
  assert.equal((await card()).occupations.length, 1);
  await db.query(`update public.pro_occupation_catalog set in_pilot = false where code = 'personal_trainer'`);
  assert.deepEqual([(await card()).occupations.length, (await card()).still_verified], [0, false]);
  await db.query(`update public.pro_occupation_catalog set in_pilot = true where code = 'personal_trainer'`);
  await db.query(`delete from public.pro_practice_countries where country = 'RO'`);
  assert.equal((await card()).occupations.length, 0);
});

test('R4-NB-1…4: a decision cannot outlive a deleted profile; p_expected is normalised; no EXECUTE on trigger functions; one owner', async () => {
  const db = await base();
  // NB-1: the API deletes a profile and, in the same statement, asks for a decision: 'not_found', nothing decided
  const P = await addPro(db, 'p@example.org');
  const occ = await declare(db, P, 'personal_trainer');
  const k = (await one(db, 'service', `insert into public.pro_credentials (occupation_id, kind, issuer) values ($1, 'certificate', 'Emitent') returning id`, [occ])).id;
  const r = await one(db, 'service', `delete from public.professional_profiles where user_id = $1
                                      returning public.v3_cred_review($2, true, null, 'owner@example.org') a`, [P, k]);
  assert.equal(r.a, 'not_found');
  assert.equal((await db.query(`select count(*)::int n from public.pro_occupation_reviews where user_id = $1`, [P])).rows[0].n, 0);
  // NB-3: the same evidence written differently is still the same evidence; the log names the file
  const Q = await addPro(db, 'q@example.org');
  const doc = (await db.query(`select id, object_path, size_bytes from public.pro_documents where user_id = $1 order by id limit 1`, [Q])).rows[0];
  const oq = await declare(db, Q, 'personal_trainer');
  const kq = (await one(db, 'service', `insert into public.pro_credentials (occupation_id, kind, issuer, valid_until, document_id) values ($1, 'certificate', 'Emitent', '2030-01-01', $2) returning id`, [oq, doc.id])).id;
  const loose = { kind: 'certificate', issuer: 'Emitent', valid_until: '2030-01-01', document_id: String(doc.id), shown_at: 'x' };
  assert.equal((await one(db, 'service', `select public.v3_cred_review($1, true, null, 'owner@example.org', $2::jsonb) r`, [kq, JSON.stringify(loose)])).r, 'ok');
  const ev = (await db.query(`select evidence from public.pro_occupation_reviews where occupation_id = $1 and action = 'credential_accept'`, [oq])).rows[0].evidence;
  assert.deepEqual([ev.document_path, ev.document_bytes], [doc.object_path, doc.size_bytes]);
  const odd = (await one(db, 'service', `insert into public.pro_credentials (occupation_id, kind, issuer) values ($1, 'degree', 'Universitatea Z') returning id`, [oq])).id;
  for (const bad of ['null', '"text"', '[1]']) {
    assert.equal((await one(db, 'service', `select public.v3_cred_review($1, true, null, 'owner@example.org', $2::jsonb) r`, [odd, bad])).r, 'status_changed', bad);
  }
  // NB-4: the API cannot execute a trigger function directly (it would not need to)
  const ex = (await db.query(`select bool_or(has_function_privilege('service_role', p.oid, 'execute')) x from pg_proc p
                              where p.pronamespace = 'public'::regnamespace and p.prorettype = 'trigger'::regtype and p.proname like 'pv\_%'`)).rows[0].x;
  assert.equal(ex, false);
  // NB-2: a second owner stops the migration
  const db2 = await base();
  await db2.exec(`create role other_owner; alter table public.pro_legacy_a1 owner to other_owner`);
  await assert.rejects(db2.exec(P2), /different owners/);
});

test('mutations: removing each guard lets the matching attack through (so the tests above can fail)', async () => {
  // M1 pro_links trigger (invitation ceiling)
  let db = await base(); let P = await addPro(db, 'c@example.org');
  await verified(db, P, 'yoga_instructor', 'general');
  await db.exec(`drop trigger pro_links_ceiling on public.pro_links`);
  await invite(db, P, 'radu@example.org', ['targets'], 'a');
  // M2 ceiling in pc_has (writes after a partial suspension)
  db = await base(); P = await addPro(db, 'm@example.org');
  let diet = await verified(db, P, 'dietitian', 'nutrition', 'confirmed');
  await verified(db, P, 'yoga_instructor', 'general');
  let { link } = await client(db, P, 'radu@example.org', ['targets'], 'b');
  await review(db, diet, 'suspend', { reason: 'Test' });
  await db.exec(`create or replace function public.pc_has(p_link uuid, p_category text) returns boolean language sql stable security definer
                 set search_path = public, pg_temp as $$ select exists (select 1 from public.pro_link_consents where link_id = p_link
                 and category = p_category and withdrawn_at is null) $$`);
  await as(db, P, `select public.pc_set_targets($1, 1500, 90, null, null)`, [link]);
  // M3 pc_link_view filter (reads after a partial suspension)
  db = await base(); P = await addPro(db, 'v@example.org');
  diet = await verified(db, P, 'dietitian', 'nutrition', 'confirmed');
  await verified(db, P, 'yoga_instructor', 'general');
  ({ link } = await client(db, P, 'radu@example.org', ['targets', 'feedback'], 'c'));
  await review(db, diet, 'suspend', { reason: 'Test' });
  const f3 = sqlFile('V3-F3/02-migration.sql');
  const i = f3.indexOf('create or replace function public.pc_link_view(');
  await db.exec(f3.slice(i, f3.indexOf('end $$;', i) + 7));
  const c = (await one(db, P, `select public.pc_client($1::uuid, $2::date) s`, [link, await monday(db)])).s;
  assert.ok(c.consents.includes('targets'), 'without the filter the suspended category shows');
  // M4 the B1 check in pc_pro (all occupations suspended)
  db = await base(); P = await addPro(db, 'b@example.org');
  diet = await verified(db, P, 'dietitian', 'nutrition', 'confirmed');
  await client(db, P, 'radu@example.org', ['feedback'], 'd');
  await review(db, diet, 'suspend', { reason: 'Test' });
  const j = f3.indexOf('create or replace function public.pc_pro()');
  await db.exec(f3.slice(j, f3.indexOf('end $$;', j) + 7));
  await as(db, P, `select public.pc_home($1::date)`, [await monday(db)]);
  // M5 the API-role check in the occupation guard (self-approval)
  db = await base(); P = await addPro(db, 's@example.org');
  let occ = await declare(db, P, 'yoga_instructor');
  await db.exec(`create or replace function public.pv_api_role() returns boolean language sql stable as $$ select false $$`);
  await as(db, 'service', `update public.pro_occupations set status = 'verified', granted_tier = 'general', practice_right = 'not_applicable',
                           verified_at = now(), reverify_by = now() + interval '6 months' where id = $1`, [occ]);
  // M6 the status-transition table (rejected → pending directly)
  db = await base(); P = await addPro(db, 't@example.org');
  occ = await declare(db, P, 'yoga_instructor');
  await review(db, occ, 'reject', { reason: 'Document ilizibil' });
  await assert.rejects(as(db, 'service', `update public.pro_occupations set status = 'pending' where id = $1`, [occ]), pvErr('not_allowed'));
  await db.exec(`alter table public.pro_occupations disable trigger pro_occupations_guard`);
  await as(db, 'service', `update public.pro_occupations set status = 'pending' where id = $1`, [occ]);
  // M7 the acceptance check (no category) in pv_links_guard
  db = await base(); P = await addPro(db, 'a@example.org');
  diet = await verified(db, P, 'dietitian', 'nutrition', 'confirmed');
  const R = await addUser(db, 'radu@example.org');
  await invite(db, P, 'radu@example.org', ['feedback'], 'e');
  await review(db, diet, 'suspend', { reason: 'Test' });
  await assert.rejects(as(db, R, `select public.pc_accept($1, $2::text[])`, [h('e'), ['feedback']]), pcErr('pro_unavailable'));
  await db.exec(`drop trigger pro_links_ceiling on public.pro_links`);
  // pc_accept itself checks only profile + payment (V3-F3): without the trigger the acceptance goes through
  await as(db, R, `select public.pc_accept($1, $2::text[])`, [h('e'), ['feedback']]);
  // M8 the delete guard (B2)
  db = await base(); P = await addPro(db, 'd@example.org');
  occ = await verified(db, P, 'personal_trainer', 'sport', 'document_only');
  await review(db, occ, 'suspend', { reason: 'Test' });
  await db.exec(`alter table public.pro_occupations disable trigger pro_occupations_guard`);
  await as(db, 'service', `delete from public.pro_occupations where id = $1`, [occ]);
  assert.equal((await db.query(`select count(*)::int n from public.pro_occupation_reviews where user_id = $1`, [P])).rows[0].n, 3, 'the log survived (SET NULL)');
  // M9 the evidence freeze (BLK-2)
  db = await base(); P = await addPro(db, 'e@example.org');
  occ = await declare(db, P, 'personal_trainer');
  const acc = await credential(db, occ, { validUntil: '2030-01-01' });
  await db.exec(`alter table public.pro_credentials disable trigger pro_credentials_guard`);
  await as(db, 'service', `update public.pro_credentials set valid_until = null where id = $1`, [acc]);
  // M10 the snapshot is the only way into rule A1 (BLK-1): adding a row (owner) is what would revive it
  db = await base(); P = await addPro(db, 'l@example.org');
  assert.deepEqual(await cats(db, P), []);
  await db.query(`insert into public.pro_legacy_a1 (user_id) values ($1)`, [P]);
  assert.equal((await cats(db, P)).length, 5);
  // M11 the document guard (R3-BLK-1): without it the decided evidence loses its document
  db = await base(); P = await addPro(db, 'd@example.org');
  const doc = (await db.query(`select id from public.pro_documents where user_id = $1 order by id limit 1`, [P])).rows[0].id;
  occ = await declare(db, P, 'personal_trainer');
  const kd = (await one(db, 'service', `insert into public.pro_credentials (occupation_id, kind, issuer, document_id) values ($1, 'certificate', 'Emitent', $2) returning id`, [occ, doc])).id;
  await one(db, 'service', `select public.v3_cred_review($1, true, null, 'owner@example.org')`, [kd]);
  await db.exec(`alter table public.pro_documents disable trigger pro_documents_evidence_guard`);
  await as(db, 'service', `delete from public.pro_documents where id = $1`, [doc]);
  assert.equal((await db.query(`select document_id from public.pro_credentials where id = $1`, [kd])).rows[0].document_id, null);
  // M12 the profile guard (R3-NB-2): without it the API wipes decided evidence with the profile
  await db.exec(`alter table public.professional_profiles disable trigger pro_profiles_decided_guard`);
  await as(db, 'service', `delete from public.professional_profiles where user_id = $1`, [P]);
  assert.equal((await db.query(`select count(*)::int n from public.pro_credentials where id = $1`, [kd])).rows[0].n, 0);
  // M13 the version check (R3-NB-3): without p_expected a swapped row is accepted as is
  db = await base(); P = await addPro(db, 'v@example.org');
  occ = await declare(db, P, 'personal_trainer');
  const kv = (await one(db, 'service', `insert into public.pro_credentials (occupation_id, kind, issuer) values ($1, 'certificate', 'Emitent real') returning id`, [occ])).id;
  await as(db, 'service', `update public.pro_credentials set issuer = 'Fals' where id = $1`, [kv]);
  assert.equal((await one(db, 'service', `select public.v3_cred_review($1, true, null, 'owner@example.org') r`, [kv])).r, 'ok');
});

test('P2-2…P2-5: profession other, the version the owner saw, the document access log, 20 documents', async () => {
  const db = await base();
  const P = await addPro(db, 'p5@example.org', { docs: 0 });
  await as(db, 'service', `update public.professional_profiles set profession = 'other' where user_id = $1`, [P]);
  await assert.rejects(as(db, 'service', `update public.professional_profiles set profession = 'doctor' where user_id = $1`, [P]), /check constraint/);
  // the version: anything changed after the owner looked → nothing is decided
  const occ = await declare(db, P, 'personal_trainer');
  await credential(db, occ);
  const seen = (await db.query(`select updated_at::text u from public.pro_occupations where id = $1`, [occ])).rows[0].u;
  await db.query(`update public.pro_occupations set updated_at = updated_at + interval '1 second' where id = $1`, [occ]);
  const decide = u => one(db, 'service', `select public.v3_occ_review($1, 'reject', null, null, null, null, null, 'Nelizibil', 'owner@example.org', null, $2::timestamptz) r`, [occ, u]);
  assert.notEqual((await decide(seen)).r, 'ok');
  assert.equal((await db.query(`select status from public.pro_occupations where id = $1`, [occ])).rows[0].status, 'pending');
  const now = (await db.query(`select updated_at::text u from public.pro_occupations where id = $1`, [occ])).rows[0].u;
  assert.equal((await decide(now)).r, 'ok');
  // 20 documents, not 5 (decided evidence cannot be deleted); the 21st is refused
  const add = n => as(db, 'service', `insert into public.pro_documents (user_id, object_path, original_name, mime, size_bytes) values ($1::uuid, $1::uuid::text || '/' || gen_random_uuid() || '.pdf', 'd' || $2::int || '.pdf', 'application/pdf', 10)`, [P, n]);
  for (let i = 0; i < 20; i++) await add(i);
  await assert.rejects(add(20), /at most 20 documents/);
  // back to V3-F2: the 20 stay, a new one is refused
  await db.exec(P2_ROLLBACK);
  assert.equal((await db.query(`select count(*)::int n from public.pro_documents where user_id = $1`, [P])).rows[0].n, 20);
  await assert.rejects(add(21), /at most 5 documents/);
});

test('limits (revisions 8): refused occupations and documents behind decided evidence do not count; hard stops 15 and 100', async () => {
  const db = await base(); const P = await addPro(db, 'lim@example.org', { docs: 0 });
  const codes = (await db.query(`select code from public.pro_occupation_catalog order by code limit 16`)).rows.map(r => r.code);
  const ids = [];
  for (const c of codes.slice(0, 10)) { const id = await declare(db, P, c); ids.push(id); await review(db, id, 'reject', { reason: 'Nelizibil' }); }
  for (const c of codes.slice(10, 15)) await declare(db, P, c);                         // 10 refused + 5 = 15 rows
  await assert.rejects(declare(db, P, codes[15]), pvErr('too_many_occupations'));
  await assert.rejects(as(db, 'service', `update public.pro_occupations set status = 'declared', reason = null where id = $1`, [ids[0]]), pvErr('too_many_occupations'), 'a refused one coming back counts');
  await db.query(`delete from public.pro_occupations where occupation = $1`, [codes[14]]);
  await as(db, 'service', `update public.pro_occupations set status = 'declared', reason = null where id = $1`, [ids[0]]);
  const Q = await addPro(db, 'lim2@example.org', { docs: 0 }); for (const c of codes.slice(0, 15)) { const id = await declare(db, Q, c); await review(db, id, 'reject', { reason: 'Nelizibil' }); }
  await assert.rejects(declare(db, Q, codes[15]), pvErr('too_many_occupations'), '15 rows at most, even all refused');
  const add = async () => (await one(db, 'service', `insert into public.pro_documents (user_id, object_path, original_name, mime, size_bytes) values ($1::uuid, $1::uuid::text || '/' || gen_random_uuid() || '.pdf', 'd.pdf', 'application/pdf', 10) returning id`, [P])).id;
  for (let i = 0; i < 80; i++) await db.query(`insert into public.pro_credentials (occupation_id, kind, issuer, document_id, status, checked_by, checked_at) values ($1, 'certificate', 'X Y', $2, 'rejected', 'owner@example.org', now())`, [ids[1], await add()]);
  for (let i = 0; i < 20; i++) await add();
  await assert.rejects(add(), /at most 20 documents/);
  await db.query(`insert into public.pro_credentials (occupation_id, kind, issuer, document_id, status, checked_by, checked_at) select $1, 'certificate', 'X Y', max(id), 'rejected', 'owner@example.org', now() from public.pro_documents`, [ids[1]]);
  await assert.rejects(add(), /at most 20 documents/, '100 in total');
});

test('R2-1: the rollback never gives a suspended or general-tier professional full access back', async () => {
  const db = await proDb(); const old = await addPro(db, 'a1@example.org'); await db.exec(P2);
  const [good, susp, gen] = [await addPro(db, 'g@example.org'), await addPro(db, 's@example.org'), await addPro(db, 'y@example.org')];
  await verified(db, good, 'personal_trainer', 'sport', 'document_only');
  const o = await verified(db, susp, 'personal_trainer', 'sport', 'document_only'); await review(db, o, 'suspend', { reason: 'Diplomă falsă' });
  await verified(db, gen, 'yoga_instructor', 'general');
  await db.exec(P2_ROLLBACK); await db.exec(P2_ROLLBACK);
  const st = async u => (await db.query(`select status from public.professional_profiles where user_id = $1`, [u])).rows[0].status;
  assert.deepEqual([await st(old), await st(good), await st(susp), await st(gen)], ['verified', 'verified', 'pending', 'pending']);
  await db.exec(P2);
  assert.deepEqual((await db.query(`select public.pv_categories($1) c`, [susp])).rows[0].c, []);
});

test('the read-only checks run and say what they promise, before and after the migration', async () => {
  const db = await proDb();
  const run = async f => { const t = sqlFile(`V3-P2/${f}`); const out = []; for (const r of await db.exec(t)) if (r.fields?.length) out.push(r.rows); return out; };
  const before = await run('01-precheck-readonly.sql');
  assert.equal(before.flat().find(r => 'pc_functions' in r).pc_functions, 29);
  assert.equal(before.flat().find(r => 'limit_is_5' in r).limit_is_5, true);
  assert.equal(before.flat().some(r => 'tablename' in r), false);
  await db.exec(P2);
  const post = await run('03-postcheck-readonly.sql'); const all = post.flat();
  const val = k => all.find(r => k in r)?.[k];
  assert.equal(post[0].length, 8); assert.ok(post[0].every(r => r.rowsecurity));
  assert.equal(post[1].length, 0, 'nothing for anon / authenticated');
  assert.equal(all.filter(r => 'tgname' in r).length, 12);
  assert.deepEqual([val('catalog_rows'), val('not_in_pilot'), val('commercial_above_general'), val('specializations'), val('blocked')], [20, 2, 0, 20, 5]);
  assert.deepEqual([val('pc_functions'), val('owners'), val('any_execute_on_pv_triggers'), val('other_allowed'), val('reviews'), val('args'), val('limit_is_20')], [29, 1, false, true, 1, 11, true]);
  const f3 = ['pc_revoke', 'pc_home', 'pc_client'];
  for (const r of all.filter(x => 'anon' in x)) { assert.equal(r.anon, false, r.proname); assert.equal(r.authenticated, f3.includes(r.proname), r.proname); }
});

test('rollback restores the V3-F3 functions byte for byte and removes everything V3-P2 added', async () => {
  const db = await proDb();
  const defs = async () => (await db.query(`select p.proname, pg_get_functiondef(p.oid) d from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname in ('pc_pro', 'pc_has', 'pc_link_view', 'pc_pro_card', 'pc_revoke', 'pc_home', 'pc_client') order by 1`)).rows;
  const grants = async () => (await db.query(`select p.proname, has_function_privilege('authenticated', p.oid, 'execute') a,
     has_function_privilege('service_role', p.oid, 'execute') s from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname like 'pc\\_%' order by 1`)).rows;
  const before = await defs(); const gBefore = await grants();
  await db.exec(P2);
  await db.exec(P2);                         // re-runnable
  assert.notDeepEqual(await defs(), before);
  await db.exec(P2_ROLLBACK);
  assert.deepEqual(await defs(), before);
  assert.deepEqual(await grants(), gBefore, 'pc_* grants as in V3-F3');
  const left = await db.query(`select count(*)::int n from pg_tables where schemaname = 'public' and tablename in
     ('pro_occupation_catalog', 'pro_specialization_catalog', 'pro_practice_countries', 'pro_occupations', 'pro_legacy_a1', 'pro_credentials', 'pro_occupation_reviews', 'pro_document_access_log')`);
  assert.equal(left.rows[0].n, 0);
  const fns = await db.query(`select count(*)::int n from pg_proc where pronamespace = 'public'::regnamespace and (proname like 'pv\\_%' or proname like 'v3\\_occ%' or proname = 'v3_cred_review')`);
  assert.equal(fns.rows[0].n, 0);
  const trg = await db.query(`select count(*)::int n from pg_trigger where tgname = 'pro_links_ceiling'`);
  assert.equal(trg.rows[0].n, 0);
});
