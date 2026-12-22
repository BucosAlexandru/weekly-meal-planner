// Pro V3 extended — the API from end to end: api/account.js, api/pro-occupations.js,
// api/pro-documents.js, api/admin-pro.js, api/pro-checkout.js, api/pro-clients.js,
// unchanged handlers against the staged migrations V3-C1 + F1 + F2 + F3 + P2 on
// in-memory PostgreSQL (helpers/supa-local.mjs). Synthetic people only. No network.
//   node --test tests/account/pro-occupations-api.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { proDb, addUser, addPro } from './helpers/household-pg.mjs';
import { supaLocal } from './helpers/supa-local.mjs';
import { weekOf } from '../../public/js/household-core.js';

const BASE = 'http://127.0.0.1:9';
Object.assign(process.env, { SUPABASE_URL: BASE, SUPABASE_SERVICE_ROLE_KEY: 'offline-test-placeholder', MP_FEATURES: 'accounts,pro,occupations', ADMIN_EMAILS: 'owner@example.org', STRIPE_PRICE_PRO: 'price_PROtest12345' });
let local;
globalThis.fetch = (url, init) => local.fetch(url, init);
const { default: account } = await import('../../api/account.js');
const { createProOccupations } = await import('../../api/pro-occupations.js');
const { createProDocuments } = await import('../../api/pro-documents.js');
const { createAdminPro, planOccupation } = await import('../../api/admin-pro.js');
const { createProCheckout } = await import('../../api/pro-checkout.js');
const { default: proClients } = await import('../../api/pro-clients.js');
const { professionFor, tiersFor, mapPvError } = await import('../../api/_lib/proOccupations.js');
const { mapDbError } = await import('../../api/_lib/proClients.js');
const { parseFeatures } = await import('../../api/_lib/features.js');
const { accountRoute } = await import('../../api/_lib/accountRoute.js');

const PDF = new TextEncoder().encode('%PDF-1.7\n% synthetic');
const quiet = async fn => { const e = console.error; console.error = () => {}; if (process.env.SHOW) return fn(); try { return await fn(); } finally { console.error = e; } };
async function call(h, token, method = 'GET', body, query = {}) {
  const res = { statusCode: 200, headers: {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, setHeader(k, v) { this.headers[k] = v; } };
  await quiet(() => h({ method, body, query, headers: { 'x-forwarded-for': '10.0.0.9', ...(token ? { authorization: `Bearer ${token}` } : {}) } }, res));
  return { status: res.statusCode, body: res.body, headers: res.headers };
}
let created;
const stripe = { checkout: { sessions: { create: async a => { created.push(a); return { url: 'https://checkout.stripe.com/c/test' }; } } } };
const occ = (t, body) => call(createProOccupations(), t, body ? 'POST' : 'GET', body);
const acc = (t, body) => call(account, t, body ? 'POST' : 'GET', body);
const docs = (t, body) => call(createProDocuments(), t, body ? 'POST' : 'GET', body);
const admin = (t, body, query) => call(createAdminPro(), t, body ? 'POST' : 'GET', body, query);
const clients = (t, body, query) => call(proClients, t, body ? 'POST' : 'GET', body, query);
const pay = t => call(createProCheckout({ stripe }), t, 'POST', {});
const ok = r => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const refused = (r, status, error) => assert.deepEqual([r.status, r.body?.error], [status, error]);

async function setup() {
  const db = await proDb({ identity: true });   // the target schema: V3-P2 + V3-P3 + V3-P3B
  local = supaLocal(db, { base: BASE });
  created = [];
  return { db, owner: (await local.login('owner@example.org')).access_token };
}
async function upload(t, extra = {}, bytes = PDF) {
  const u = ok(await docs(t, { action: 'upload_url', name: 'dovada.pdf', mime: 'application/pdf', size: bytes.length, ...extra }));
  assert.equal((await fetch(u.signedUrl, { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: bytes })).status, 200);
  return ok(await docs(t, { action: 'register', path: u.path, name: 'dovada.pdf', ...extra })).documents.at(-1).id;
}
/** Sign up through the real steps, up to (not including) submit_pro. */
async function signUp(email, items, { regno = null } = {}) {
  const t = (await local.login(email)).access_token;
  ok(await acc(t, { action: 'start', kind: 'pro', lang: 'ro' }));
  ok(await occ(t, { action: 'declare', items }));
  ok(await acc(t, { action: 'save', step: 1, answers: { occupations: true } }));
  ok(await acc(t, { action: 'save', step: 2, answers: { full_name: 'Persoană Sintetică', registration_no: regno, organization: null, city: 'Iași' } }));
  const doc = await upload(t);
  ok(await acc(t, { action: 'save', step: 3, answers: { declaration: true } }));
  ok(await acc(t, { action: 'save', step: 4, answers: { practice_name: 'Cabinet Test', practice_lang: 'ro', client_count: null } }));
  return { t, doc };
}
const evidence = (t, id, document_id, extra = {}) => occ(t, { action: 'cred_add', id, kind: 'certificate', issuer: 'Emitent sintetic', credential_no: 'S-1', document_id, ...extra });
async function item(owner, status, email) { return ok(await admin(owner, undefined, { status })).items.find(i => i.email === email); }
const seen = c => ({ kind: c.kind, issuer: c.issuer, credential_no: c.credential_no, issued_on: c.issued_on, valid_until: c.valid_until, document_id: c.document_id });
async function approveOcc(owner, email, code, tier, right = 'document_only', extra = {}) {
  const it = await item(owner, 'occupations', email);
  const o = it.occupations.find(x => x.occupation === code);
  for (const c of o.credentials.filter(x => x.status === 'pending')) ok(await admin(owner, { action: 'cred_accept', credential_id: c.id, expected: seen(c) }));
  return admin(owner, { action: 'occ_verify', occupation_id: o.id, updated_at: o.updated_at, tier, practice_right: right, ...extra });
}
const userId = async (db, email) => (await db.query(`select id from auth.users where email = $1`, [email])).rows[0].id;
async function verifiedPro(db, owner, email, code, tier, right) {
  const { t, doc } = await signUp(email, [{ occupation: code, country: 'RO' }], { regno: code === 'dietitian' ? 'D-1' : null });
  ok(await evidence(t, ok(await occ(t)).occupations[0].id, doc));
  ok(await acc(t, { action: 'submit_pro' }));
  ok(await admin(owner, { action: 'verify', user_id: await userId(db, email) }));
  ok(await approveOcc(owner, email, code, tier, right));
  await db.query(`insert into public.tokens (email, expires_at, tier, user_id) values ($1, null, 'pro', $2)`, [email, await userId(db, email)]);
  return t;
}

test('switch: occupations needs pro; off → 404 and the F2–F5 answers are unchanged', async () => {
  assert.deepEqual([...parseFeatures('accounts,occupations')], ['accounts']);
  assert.ok(parseFeatures('accounts,pro,occupations').has('occupations'));
  const { db, owner } = await setup();
  await addPro(db, 'veche@example.org');
  const t = (await local.login('veche@example.org')).access_token;
  process.env.MP_FEATURES = 'accounts,pro';
  try {
    refused(await occ(t), 404, 'not_enabled');
    const a = ok(await acc(t));
    assert.equal('proAllows' in a, false); assert.equal('occupations' in a.features, false);
    assert.equal(a.next.screen, 'dashboard-dietitian');
    const l = ok(await admin(owner, undefined, { status: 'occupations' }));
    assert.equal(l.status, 'pending', 'the occupations queue does not exist');
    refused(await admin(owner, { action: 'occ_verify', occupation_id: 'x' }), 400, 'invalid_user');
  } finally { process.env.MP_FEATURES = 'accounts,pro,occupations'; }
});

test('who may call: no session, a dead session, a Premium account, an account without a profile, other methods', async () => {
  const { db } = await setup();
  refused(await occ(null), 401, 'invalid_session');
  refused(await occ('dead'), 401, 'invalid_session');
  const c = await addUser(db, 'client@example.org');
  const t = (await local.login('client@example.org')).access_token;
  refused(await occ(t), 403, 'not_pro');
  await db.query(`insert into public.profiles (user_id, kind) values ($1, 'premium')`, [c]);
  refused(await occ(t, { action: 'add', occupation: 'dietitian', country: 'RO' }), 403, 'not_pro');
  assert.equal((await call(createProOccupations(), t, 'DELETE')).status, 405);
});

test('declaring: several occupations, specializations and countries are checked; nothing is written when one is wrong', async () => {
  const { db } = await setup();
  const t = (await local.login('ana@example.org')).access_token;
  ok(await acc(t, { action: 'start', kind: 'pro', lang: 'ro' }));
  refused(await acc(t, { action: 'save', step: 1, answers: { occupations: true } }), 400, 'occupation_required');
  const bad = [
    [[], 'occupation_required'], [Array(6).fill({ occupation: 'dietitian', country: 'RO' }), 'too_many_occupations'],
    [[{ occupation: 'dietitian', country: 'RO' }, { occupation: 'dietitian', country: 'RO' }], 'invalid_field'],
    [[{ occupation: 'wizard', country: 'RO' }], 'unknown_occupation'], [[{ occupation: 'dietitian', country: 'DE' }], 'country_not_open'],
    [[{ occupation: 'naturopath', country: 'RO' }], 'not_in_pilot'], [[{ occupation: 'holistic_nutrition_practitioner', country: 'RO' }], 'not_in_pilot'],
    [[{ occupation: 'personal_trainer', country: 'RO' }, { occupation: 'dietitian', country: 'RO', specializations: ['football'] }], 'invalid_specialization'],
    [[{ occupation: 'dietitian', country: 'RO', specializations: ['clinical_nutrition'] }], 'specialization_blocked'],
    [[{ occupation: 'dietitian', country: 'RO', specializations: ['pediatric_nutrition'] }], 'specialization_blocked'],
    [[{ occupation: 'sports_coach', country: 'RO', specializations: ['other_sport'] }], 'other_sport_required'],
    [[{ occupation: 'dietitian', country: 'RO', status: 'verified' }], 'unknown_field'], [[{ occupation: 'dietitian', country: 'RO', granted_tier: 'nutrition' }], 'unknown_field'],
    [[{ occupation: 'sports_coach', country: 'RO', specializations: ['other_sport'], other_sport: '<b>x</b>' }], 'invalid_field'],
  ];
  for (const [items, error] of bad) refused(await occ(t, { action: 'declare', items }), 400, error);
  assert.equal((await db.query(`select count(*)::int n from public.pro_occupations`)).rows[0].n, 0);
  let v = ok(await occ(t, { action: 'declare', items: [{ occupation: 'dietitian', country: 'RO', specializations: ['sport_nutrition'] }, { occupation: 'personal_trainer', country: 'RO' }] }));
  assert.deepEqual(v.occupations.map(o => [o.occupation, o.country, o.status, o.specializations, o.decided]).sort(), [['dietitian', 'RO', 'declared', ['sport_nutrition'], false], ['personal_trainer', 'RO', 'declared', [], false]]);
  assert.equal(v.profile.profession, 'dietitian');
  assert.deepEqual(v.allows, [], 'a declaration gives nothing');
  // the catalog offers only what may be chosen today
  assert.deepEqual(v.catalog.countries, ['RO']);
  assert.ok(!v.catalog.occupations.some(o => ['naturopath', 'holistic_nutrition_practitioner'].includes(o.code)));
  assert.ok(!v.catalog.specializations.some(s => ['clinical_nutrition', 'pediatric_nutrition'].includes(s.code)));
  assert.ok(!v.catalog.occupations.some(o => o.max_tier === 'clinical'));
  // the list is replaced: one kept with its id, one removed, one new; the profession follows
  const keep = v.occupations.find(o => o.occupation === 'personal_trainer').id;
  v = ok(await occ(t, { action: 'declare', items: [{ occupation: 'personal_trainer', country: 'RO' }, { occupation: 'yoga_instructor', country: 'RO' }] }));
  assert.deepEqual(v.occupations.map(o => o.occupation).sort(), ['personal_trainer', 'yoga_instructor']);
  assert.equal(v.occupations.find(o => o.occupation === 'personal_trainer').id, keep);
  assert.equal(v.profile.profession, 'trainer');
  v = ok(await occ(t, { action: 'declare', items: [{ occupation: 'physiotherapist', country: 'RO' }] }));
  assert.equal(v.profile.profession, 'other', 'never stored under a title the person did not declare');
  assert.equal(ok(await acc(t, { action: 'save', step: 1, answers: { occupations: true } })).next.step, 2);
});

test('another professional’s occupations, evidence and documents are out of reach', async () => {
  await setup();
  const a = await signUp('ana@example.org', [{ occupation: 'personal_trainer', country: 'RO' }]);
  const b = await signUp('bob@example.org', [{ occupation: 'personal_trainer', country: 'RO' }]);
  const ao = ok(await occ(a.t)).occupations[0].id, bo = ok(await occ(b.t)).occupations[0].id;
  ok(await evidence(a.t, ao, a.doc));
  const ac = ok(await occ(a.t)).occupations[0].credentials[0].id;
  for (const body of [{ action: 'update', id: ao, specializations: [] }, { action: 'withdraw', id: ao }, { action: 'remove', id: ao }, { action: 'cred_remove', id: ac }]) refused(await occ(b.t, body), 404, 'not_found');
  refused(await evidence(b.t, ao, b.doc), 404, 'not_found');
  refused(await evidence(b.t, bo, a.doc), 400, 'document_not_own');
  assert.equal(ok(await occ(a.t)).occupations.length, 1);
  assert.equal(JSON.stringify(ok(await occ(b.t))).includes(ao), false);
});

test('a decided occupation survives a new declaration and does not block re-submission; more than 5 besides the refused ones is refused before any write', async () => {
  const { db, owner } = await setup();
  const { t, doc } = await signUp('rej@example.org', [{ occupation: 'personal_trainer', country: 'RO' }, { occupation: 'yoga_instructor', country: 'RO' }]);
  for (const o of ok(await occ(t)).occupations) ok(await evidence(t, o.id, doc));
  ok(await acc(t, { action: 'submit_pro' }));
  const it = await item(owner, 'pending', 'rej@example.org');
  const tr = it.occupations.find(o => o.occupation === 'personal_trainer');
  ok(await admin(owner, { action: 'occ_reject', occupation_id: tr.id, updated_at: tr.updated_at, reason: 'Document nelizibil' }));
  ok(await admin(owner, { action: 'reject', user_id: await userId(db, 'rej@example.org'), reason: 'Document nelizibil' }));
  // the trainer is given up: kept (the decision stays on record), never deleted
  const v = ok(await occ(t, { action: 'declare', items: [{ occupation: 'yoga_instructor', country: 'RO' }] }));
  assert.deepEqual(v.occupations.map(o => o.occupation).sort(), ['personal_trainer', 'yoga_instructor']);
  const many = ['yoga_instructor', 'dietitian', 'physiotherapist', 'fitness_instructor', 'sports_coach', 'pilates_instructor'].map(occupation => ({ occupation, country: 'RO' }));
  refused(await occ(t, { action: 'declare', items: many }), 400, 'too_many_occupations');
  assert.equal(ok(await occ(t)).occupations.length, 2, 'nothing written');
  // the refused one can never be deleted, so it does not use up one of the 5 places;
  // a refused profile that becomes a dietitian without a number is a draft again (V3-C1)
  ok(await occ(t, { action: 'declare', items: many.slice(0, 5) }));
  const now = ok(await occ(t)); assert.deepEqual([now.occupations.length, now.canAdd, now.profile.status, now.profile.profession], [6, false, 'draft', 'dietitian']);
  refused(await occ(t, { action: 'add', occupation: 'pilates_instructor', country: 'RO' }), 409, 'too_many_occupations');
  ok(await acc(t, { action: 'save', step: 3, answers: { declaration: true } }));
  refused(await acc(t, { action: 'submit_pro' }), 400, 'registration_required');
  ok(await occ(t, { action: 'declare', items: [{ occupation: 'yoga_instructor', country: 'RO' }] }));
  ok(await acc(t, { action: 'save', step: 3, answers: { declaration: true } }));
  ok(await acc(t, { action: 'submit_pro' }));
});

test('what changed is counted for the in-app notices; documents: 20 with occupations, 5 without', async () => {
  const { db, owner } = await setup();
  const t = await verifiedPro(db, owner, 'note@example.org', 'personal_trainer', 'sport');
  assert.deepEqual(ok(await acc(t)).occSummary, { total: 1, declared: 0, pending: 0, rejected: 0, suspended: 0, verified: 1, expiring: 0 });
  const o = (await item(owner, 'verified', 'note@example.org')).occupations[0];
  ok(await admin(owner, { action: 'occ_verify', occupation_id: o.id, updated_at: o.updated_at, tier: 'sport', practice_right: 'document_only', reverify_by: new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10) }));
  assert.equal(ok(await acc(t)).occSummary.expiring, 1);
  for (let i = 0; i < 5; i++) await upload(t, { occupation_id: o.id });
  assert.equal(ok(await docs(t)).documents.length, 6); assert.equal(ok(await docs(t)).max, 21, 'the accepted one does not use up the 20');
  process.env.MP_FEATURES = 'accounts,pro';
  try {
    assert.equal(ok(await docs(t)).max, 5);
    assert.equal('occSummary' in ok(await acc(t)), false);
  } finally { process.env.MP_FEATURES = 'accounts,pro,occupations'; }
});

test('evidence rules; nothing is sent to the owner without evidence for every occupation', async () => {
  await setup();
  const { t, doc } = await signUp('ana@example.org', [{ occupation: 'dietitian', country: 'RO' }, { occupation: 'personal_trainer', country: 'RO' }], { regno: 'D-9' });
  const v = ok(await occ(t));
  const [di, pt] = ['dietitian', 'personal_trainer'].map(c => v.occupations.find(o => o.occupation === c).id);
  const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  for (const [x, error] of [[{ kind: 'magic' }, 'invalid_field'], [{ issuer: '' }, 'missing_field'], [{ issuer: 'X' }, 'invalid_field'], [{ kind: 'registration', credential_no: null }, 'credential_no_required'],
    [{ issued_on: day(3) }, 'invalid_dates'], [{ issued_on: '2020-02-31' }, 'invalid_field'], [{ issued_on: '2020-01-02', valid_until: '2019-01-01' }, 'invalid_dates'], [{ valid_until: day(-1) }, 'evidence_expired'],
    [{ document_id: null }, 'document_required'], [{ status: 'accepted' }, 'unknown_field'], [{ checked_by: 'me' }, 'unknown_field']]) refused(await evidence(t, di, doc, x), 400, error);
  refused(await acc(t, { action: 'submit_pro' }), 400, 'evidence_required');
  ok(await evidence(t, di, doc, { kind: 'registration', valid_until: day(200) }));
  refused(await acc(t, { action: 'submit_pro' }), 400, 'evidence_required');
  refused(await occ(t, { action: 'submit', id: pt }), 409, 'profile_first');
  ok(await evidence(t, pt, doc));
  assert.equal(ok(await acc(t, { action: 'submit_pro' })).next.screen, 'pro-pending');
  const after = ok(await occ(t));
  assert.deepEqual(after.occupations.map(o => o.status), ['pending', 'pending']);
  // frozen while the owner looks
  refused(await evidence(t, di, doc), 409, 'locked');
  refused(await occ(t, { action: 'update', id: di, specializations: [] }), 409, 'locked');
  refused(await occ(t, { action: 'cred_remove', id: after.occupations[0].credentials[0].id }), 409, 'locked');
  refused(await occ(t, { action: 'declare', items: [{ occupation: 'dietitian', country: 'RO' }] }), 409, 'profile_submitted');
  refused(await docs(t, { action: 'delete', id: doc }), 409, 'locked');
});

test('the owner decides per occupation; the professional gets exactly that; payment only once something is usable', async () => {
  const { db, owner } = await setup();
  const email = 'ana@example.org';
  const { t, doc } = await signUp(email, [{ occupation: 'dietitian', country: 'RO' }, { occupation: 'yoga_instructor', country: 'RO' }], { regno: 'D-9' });
  for (const o of ok(await occ(t)).occupations) ok(await evidence(t, o.id, doc));
  ok(await acc(t, { action: 'submit_pro' }));
  // the panel is the owner's only
  assert.equal((await admin(t, undefined, { status: 'occupations' })).status, 404);
  const first = await item(owner, 'occupations', email);
  const di = first.occupations.find(o => o.occupation === 'dietitian'), yo = first.occupations.find(o => o.occupation === 'yoga_instructor');
  assert.equal((await admin(t, { action: 'occ_verify', occupation_id: di.id, updated_at: di.updated_at, tier: 'nutrition', practice_right: 'confirmed', register_name: 'Eu' })).status, 404);
  assert.deepEqual([di.tiers, yo.tiers], [['general', 'nutrition'], ['general']], 'clinical is never offered');
  assert.match(first.documents[0].url, /\/object\/sign\/pro-documents\//);
  // the link was recorded, once per hour
  await item(owner, 'occupations', email);
  assert.deepEqual((await db.query(`select admin_email, document_id::int d from public.pro_document_access_log`)).rows, [{ admin_email: 'owner@example.org', d: doc }]);
  // the profile alone is not enough
  ok(await admin(owner, { action: 'verify', user_id: first.user_id }));
  let a = ok(await acc(t));
  assert.deepEqual([a.next.screen, a.proAllows], ['pro-occupations', []]);
  refused(await pay(t), 403, 'occupations_not_verified'); assert.equal(created.length, 0);
  // limits of a decision
  const verify = (o, x) => admin(owner, { action: 'occ_verify', occupation_id: o.id, updated_at: o.updated_at, tier: 'general', practice_right: 'document_only', ...x });
  refused(await verify(yo, { tier: 'nutrition' }), 409, 'tier_above_ceiling');
  refused(await verify(di, { tier: 'clinical' }), 400, 'tier_not_allowed');
  refused(await verify(di, { tier: 'nutrition' }), 409, 'evidence_missing');                      // nothing accepted yet
  refused(await verify(di, { tier: 'nutrition', practice_right: 'confirmed' }), 400, 'register_required');
  refused(await verify(di, { practice_right: 'confirmed', register_name: 'Registru', register_url: 'javascript:alert(1)' }), 400, 'invalid_url');
  refused(await verify(di, { reverify_by: '2099-01-01' }), 400, 'invalid_dates');
  refused(await verify(di, { updated_at: undefined }), 400, 'invalid_field');
  ok(await approveOcc(owner, email, 'dietitian', 'nutrition', 'confirmed', { register_name: 'Registru sintetic', register_no: 'D-9', register_url: 'https://example.org/registru' }));
  a = ok(await acc(t));
  assert.deepEqual([a.next.screen, a.proAllows], ['pro-pay', ['adherence', 'feedback', 'restrictions', 'targets', 'training_days']]);
  assert.equal((await pay(t)).status, 200); assert.equal(created.length, 1);
  // a rejected one does not touch the verified one, and can be corrected and sent again
  refused(await admin(owner, { action: 'occ_reject', occupation_id: yo.id, updated_at: yo.updated_at, reason: 'x' }), 400, 'reason_required');
  ok(await admin(owner, { action: 'occ_reject', occupation_id: yo.id, updated_at: yo.updated_at, reason: 'Document ilizibil' }));
  let v = ok(await occ(t));
  const y2 = v.occupations.find(o => o.occupation === 'yoga_instructor');
  assert.deepEqual([y2.status, y2.reason, v.allows.length], ['rejected', 'Document ilizibil', 5]);
  assert.equal(JSON.stringify(v).includes('owner@example.org'), false, 'who decided stays internal');
  refused(await occ(t, { action: 'remove', id: y2.id }), 409, 'occupation_decided');
  const d2 = await upload(t, { occupation_id: y2.id });
  ok(await evidence(t, y2.id, d2, { issuer: 'Alt emitent' }));
  v = ok(await occ(t, { action: 'submit', id: y2.id }));
  assert.equal(v.occupations.find(o => o.id === y2.id).status, 'pending');
  assert.equal((await item(owner, 'occupations', email)).occupation_history.length, 3);
});

test('what the owner saw is what is decided: an edit, another tab or a deletion in between → 409', async () => {
  const { db, owner } = await setup();
  const email = 'ana@example.org';
  const { t, doc } = await signUp(email, [{ occupation: 'sports_coach', country: 'RO', specializations: ['tennis'] }]);
  const id = ok(await occ(t)).occupations[0].id;
  ok(await evidence(t, id, doc));
  ok(await acc(t, { action: 'submit_pro' }));
  ok(await admin(owner, { action: 'verify', user_id: await userId(db, email) }));
  const shown = (await item(owner, 'occupations', email)).occupations[0];
  const c = shown.credentials[0];
  refused(await admin(owner, { action: 'cred_accept', credential_id: c.id }), 400, 'invalid_field');                            // what was shown is required
  refused(await admin(owner, { action: 'cred_accept', credential_id: c.id, expected: { ...seen(c), issuer: 'Altul' } }), 409, 'status_changed');
  ok(await admin(owner, { action: 'cred_accept', credential_id: c.id, expected: seen(c) }));
  refused(await admin(owner, { action: 'cred_accept', credential_id: c.id, expected: seen(c) }), 409, 'status_changed');
  // the professional withdraws, edits and sends again while the old page is open
  ok(await occ(t, { action: 'withdraw', id }));
  ok(await occ(t, { action: 'update', id, specializations: ['football'] }));
  ok(await occ(t, { action: 'submit', id }));
  const decide = (o, x) => admin(owner, { occupation_id: o.id, updated_at: o.updated_at, ...x });
  refused(await decide(shown, { action: 'occ_verify', tier: 'sport', practice_right: 'document_only' }), 409, 'status_changed');
  const fresh = (await item(owner, 'occupations', email)).occupations[0];
  ok(await decide(fresh, { action: 'occ_verify', tier: 'sport', practice_right: 'document_only' }));
  refused(await decide(fresh, { action: 'occ_reject', reason: 'Prea târziu' }), 409, 'status_changed');
  // decided evidence and its document stay
  refused(await occ(t, { action: 'cred_remove', id: c.id }), 409, 'evidence_decided');
  assert.equal((await item(owner, 'verified', email)).occupations[0].status, 'verified');
});

test('editing a verified occupation needs a confirmation and drops what it allows until it is looked at again', async () => {
  const { db, owner } = await setup();
  const t = await verifiedPro(db, owner, 'ana@example.org', 'sports_coach', 'sport');
  const o = ok(await occ(t)).occupations[0];
  refused(await occ(t, { action: 'update', id: o.id, specializations: ['tennis'] }), 409, 'confirm_required');
  assert.equal(ok(await occ(t)).allows.length, 5);
  const v = ok(await occ(t, { action: 'update', id: o.id, specializations: ['tennis'], confirm: true }));
  assert.deepEqual([v.occupations[0].status, v.allows], ['pending', []]);
  refused(await clients(t, undefined, { view: 'home', week: weekOf(new Date()) }), 403, 'pro_not_verified');
});

test('renewal: new evidence on a verified occupation reaches the owner’s queue; documents can be added and removed after verification', async () => {
  const { db, owner } = await setup();
  const email = 'ana@example.org';
  const t = await verifiedPro(db, owner, email, 'personal_trainer', 'sport');
  const o = ok(await occ(t)).occupations[0];
  assert.equal(await item(owner, 'occupations', email), undefined, 'nothing waits');
  refused(await docs(t, { action: 'upload_url', name: 'x.pdf', mime: 'application/pdf', size: 10 }), 409, 'locked');
  refused(await docs(t, { action: 'upload_url', name: 'x.pdf', mime: 'application/pdf', size: 10, occupation_id: '00000000-0000-4000-8000-000000000000' }), 409, 'locked');
  const spare = await upload(t, { occupation_id: o.id });
  ok(await docs(t, { action: 'delete', id: spare }));                       // supports nothing
  const d2 = await upload(t, { occupation_id: o.id });
  ok(await evidence(t, o.id, d2, { issuer: 'Reînnoire' }));
  refused(await docs(t, { action: 'delete', id: d2 }), 409, 'in_use');
  refused(await docs(t, { action: 'delete', id: ok(await occ(t)).documents[0].id }), 409, 'locked');   // the reviewed one
  assert.equal(ok(await occ(t)).allows.length, 5, 'nothing stops while the renewal waits');
  ok(await approveOcc(owner, email, 'personal_trainer', 'sport'));
  assert.equal(await item(owner, 'occupations', email), undefined);
});

test('a document behind decided evidence answers in_use, not "try again" (R4-NB-5)', async () => {
  const { db, owner } = await setup();
  const email = 'ana@example.org';
  const { t, doc } = await signUp(email, [{ occupation: 'personal_trainer', country: 'RO' }]);
  ok(await evidence(t, ok(await occ(t)).occupations[0].id, doc));
  ok(await acc(t, { action: 'submit_pro' }));
  const c = (await item(owner, 'occupations', email)).occupations[0].credentials[0];
  ok(await admin(owner, { action: 'cred_accept', credential_id: c.id, expected: seen(c) }));
  ok(await admin(owner, { action: 'reject', user_id: await userId(db, email), reason: 'Nume diferit' }));
  refused(await docs(t, { action: 'delete', id: doc }), 409, 'in_use');
  assert.equal(local.objects.size, 1, 'the file is still there');
});

test('professional → client → administrator: general tier without targets, suspension hides everything, reopening', async () => {
  const { db, owner } = await setup();
  const email = 'coach@example.org';
  const t = await verifiedPro(db, owner, email, 'nutrition_coach', 'general', 'not_applicable');
  const W = weekOf(new Date());
  assert.deepEqual(ok(await clients(t, undefined, { view: 'home', week: W })).pro.allows, ['adherence', 'feedback', 'restrictions']);
  refused(await clients(t, { action: 'invite', email: 'radu@example.org', label: 'Radu', requested: ['targets'] }), 403, 'category_not_allowed');
  const inv = ok(await clients(t, { action: 'invite', email: 'radu@example.org', label: 'Radu', requested: ['restrictions', 'feedback'] }));
  const c = (await local.login('radu@example.org')).access_token;
  const link = ok(await clients(c, { action: 'accept', token: inv.token, granted: ['restrictions', 'feedback'] })).result;
  const pro = async () => ok(await clients(c, undefined, { view: 'mine', week: W })).pros[0].pro;
  let p = await pro();
  assert.deepEqual([p.still_verified, p.occupations.map(o => [o.occupation, o.domain, o.tier, o.title_kind])], [true, [['nutrition_coach', 'nutrition', 'general', 'commercial']]]);
  refused(await clients(t, { action: 'targets', id: link, kcal: 1800, protein: 100 }), 403, 'consent_missing');
  ok(await clients(t, { action: 'diets', id: link, diets: ['vegetarian'] }));
  const o = (await item(owner, 'verified', email)).occupations[0];
  ok(await admin(owner, { action: 'occ_suspend', occupation_id: o.id, updated_at: o.updated_at, reason: 'Reclamație în verificare' }));
  refused(await clients(t, undefined, { view: 'client', id: link, week: W }), 403, 'pro_not_verified');
  p = await pro();
  assert.deepEqual([p.still_verified, p.occupations, p.allows], [false, [], []]);
  assert.equal(JSON.stringify(p).includes('Reclamație'), false, 'the client is not told the reason');
  const v = ok(await occ(t));
  assert.deepEqual([v.occupations[0].status, v.occupations[0].reason], ['suspended', 'Reclamație în verificare']);
  for (const body of [{ action: 'update', id: o.id, specializations: [] }, { action: 'submit', id: o.id }, { action: 'withdraw', id: o.id }]) refused(await occ(t, body), 409, 'locked');
  refused(await occ(t, { action: 'remove', id: o.id }), 409, 'occupation_decided');
  assert.equal(ok(await acc(t)).next.screen, 'pro-occupations');
  const s = (await item(owner, 'verified', email)).occupations[0];
  ok(await admin(owner, { action: 'occ_reopen', occupation_id: s.id, updated_at: s.updated_at }));
  ok(await approveOcc(owner, email, 'nutrition_coach', 'general', 'not_applicable'));
  assert.equal((await pro()).still_verified, true);
  ok(await clients(c, { action: 'leave', id: link }));
});

// ── independent review 1 (B-1, B-2, N-2, N-6, N-7, N-10) ────────────────────
test('B-1: registering a path again never touches the stored file; a refused file of an unregistered path is removed', async () => {
  const { db, owner } = await setup();
  const t = await verifiedPro(db, owner, 'b1@example.org', 'personal_trainer', 'sport');
  const o = ok(await occ(t)).occupations[0];
  const path = (await db.query('select object_path from public.pro_documents')).rows[0].object_path;
  const size = local.objects.size;
  refused(await docs(t, { action: 'register', path, name: 'x.pdf', occupation_id: o.id }), 409, 'already_registered');
  assert.ok(local.objects.has(path)); assert.equal(local.objects.size, size);
  // the row appears only between the check and the insert (two tabs): still kept
  const real = globalThis.fetch; let hidden = 1;
  globalThis.fetch = (u, i) => (/pro_documents\?select=id%2C/.test(String(u)) && /object_path/.test(String(u)) && !/object_path=eq/.test(String(u)) && hidden-- > 0 ? Promise.resolve(new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } })) : real(u, i));
  try { refused(await docs(t, { action: 'register', path, name: 'x.pdf', occupation_id: o.id }), 409, 'already_registered'); } finally { globalThis.fetch = real; }
  assert.equal(hidden < 1, true, 'the race was simulated'); assert.ok(local.objects.has(path), 'still there');
  // the file was swapped for a bad one while its row already exists (same race): the row's file is kept
  const good = local.objects.get(path); local.objects.set(path, { ...good, bytes: new TextEncoder().encode('not a pdf') }); hidden = 1;
  globalThis.fetch = (u, i) => (/pro_documents\?select=id%2C/.test(String(u)) && hidden-- > 0 ? Promise.resolve(new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } })) : real(u, i));
  try { refused(await docs(t, { action: 'register', path, name: 'x.pdf', occupation_id: o.id }), 400, 'bad_file'); } finally { globalThis.fetch = real; }
  assert.ok(local.objects.has(path), 'never removed while a row refers to it'); local.objects.set(path, good);
  const u = ok(await docs(t, { action: 'upload_url', name: 'a.pdf', mime: 'application/pdf', size: 9, occupation_id: o.id }));
  await fetch(u.signedUrl, { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: new TextEncoder().encode('not a pdf') });
  refused(await docs(t, { action: 'register', path: u.path, name: 'a.pdf', occupation_id: o.id }), 400, 'bad_file');
  assert.equal(local.objects.has(u.path), false);
});

test('B-2: refused evidence never uses up the limit; six at once still do', async () => {
  const { db, owner } = await setup();
  const t = await verifiedPro(db, owner, 'b2@example.org', 'personal_trainer', 'sport');
  const o = ok(await occ(t)).occupations[0];
  const doc = ok(await docs(t)).documents[0].id;
  for (let i = 0; i < 7; i++) {
    ok(await evidence(t, o.id, doc));
    const c = (await item(owner, 'occupations', 'b2@example.org')).occupations[0].credentials.find(x => x.status === 'pending');
    ok(await admin(owner, { action: 'cred_reject', credential_id: c.id, reason: 'Nu se citește', expected: seen(c) }));
  }
  for (let i = 0; i < 6; i++) ok(await evidence(t, o.id, doc, { credential_no: `N-${i}` }));
  refused(await evidence(t, o.id, doc), 409, 'too_many_credentials');
});

test('one refused piece of evidence: the professional sees the reason, the occupation stays verified (Preview, 22.12)', async () => {
  const { db, owner } = await setup();
  const t = await verifiedPro(db, owner, 'evr@example.org', 'personal_trainer', 'sport');
  const o = ok(await occ(t)).occupations[0];
  const doc = ok(await docs(t)).documents[0].id;
  const pend = async () => (await item(owner, 'occupations', 'evr@example.org')).occupations[0].credentials.find(x => x.status === 'pending');
  ok(await evidence(t, o.id, doc, { credential_no: 'R-1' }));
  let c = await pend();
  ok(await admin(owner, { action: 'cred_reject', credential_id: c.id, reason: 'Documentul nu se poate citi', expected: seen(c) }));
  ok(await evidence(t, o.id, doc, { credential_no: 'R-2' }));
  c = await pend();
  ok(await admin(owner, { action: 'cred_reject', credential_id: c.id, reason: 'Alt titular pe document', expected: seen(c) }));
  ok(await evidence(t, o.id, doc, { credential_no: 'A-1' }));
  c = await pend();
  ok(await admin(owner, { action: 'cred_accept', credential_id: c.id, expected: seen(c) }));
  const v = ok(await occ(t));
  const mine = v.occupations[0];
  assert.equal(mine.status, 'verified', 'refusing evidence does not touch the occupation');
  const by = no => mine.credentials.find(x => x.credential_no === no);
  assert.deepEqual([by('R-1').status, by('R-1').reason], ['rejected', 'Documentul nu se poate citi']);
  assert.deepEqual([by('R-2').status, by('R-2').reason], ['rejected', 'Alt titular pe document'], 'each refusal keeps its own reason');
  assert.equal(by('A-1').reason, undefined, 'accepted evidence carries no reason');
  assert.equal(JSON.stringify(v).includes('admin_email'), false, 'who decided stays internal');
  const { manageHtml } = await import('../../public/js/pro-occupations.js');
  const html = manageHtml('ro', v, {});
  assert.match(html, /Motivul: Documentul nu se poate citi/);
  assert.match(html, /Motivul: Alt titular pe document/);
  assert.match(manageHtml('en', v, {}), /Reason: Documentul nu se poate citi/);
});

test('N-2: renewing an occupation also renews the profile, so access does not stop earlier than shown', async () => {
  const { db, owner } = await setup();
  const t = await verifiedPro(db, owner, 'n2@example.org', 'personal_trainer', 'sport');
  await db.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', false)`);
  await db.query(`update public.professional_profiles set reverify_by = now() - interval '1 day'`);
  assert.deepEqual(ok(await occ(t)).allows, []);
  const o = (await item(owner, 'verified', 'n2@example.org')).occupations[0];
  ok(await admin(owner, { action: 'occ_verify', occupation_id: o.id, updated_at: o.updated_at, tier: 'sport', practice_right: 'document_only' }));
  assert.ok(ok(await occ(t)).allows.includes('targets'));
  assert.equal((await db.query('select p.reverify_by >= o.reverify_by g from public.professional_profiles p join public.pro_occupations o using (user_id)')).rows[0].g, true);
});

test('N-6, N-7, N-10: uploads follow the occupation’s state; the old profession field is refused; a decision in between wins', async () => {
  const { db, owner } = await setup();
  const { t, doc } = await signUp('n6@example.org', [{ occupation: 'yoga_instructor', country: 'RO' }]);
  refused(await acc(t, { action: 'save', step: 1, answers: { profession: 'nutritionist' } }), 400, 'invalid_field');
  const o = ok(await occ(t)).occupations[0]; ok(await evidence(t, o.id, doc)); ok(await acc(t, { action: 'submit_pro' }));
  const url = { action: 'upload_url', name: 'a.pdf', mime: 'application/pdf', size: 9, occupation_id: o.id };
  refused(await docs(t, url), 409, 'locked');                                   // under review
  ok(await occ(t, { action: 'withdraw', id: o.id })); ok(await docs(t, url));      // withdrawn: evidence and its file
  refused(await docs(t, { action: 'delete', id: doc }), 409, 'locked');
  ok(await occ(t, { action: 'submit', id: o.id }));
  // the owner decides between our read and our write
  const real = globalThis.fetch; let once = true;
  globalThis.fetch = async (u, i) => { if (once && i?.method === 'PATCH' && /pro_occupations/.test(String(u))) { once = false; await db.query(`update public.pro_occupations set status = 'rejected', reason = 'Refuzat' where id = $1`, [o.id]); } return real(u, i); };
  try { refused(await occ(t, { action: 'withdraw', id: o.id }), 409, 'status_changed'); } finally { globalThis.fetch = real; }
  assert.equal(ok(await occ(t)).occupations[0].status, 'rejected');
});

test('tiers stay separate: Pro never unlocks Premium, Premium never opens the professional side', async () => {
  const { db, owner } = await setup();
  const t = await verifiedPro(db, owner, 'ana@example.org', 'personal_trainer', 'sport');
  const a = ok(await acc(t));
  assert.deepEqual([a.proAccess.active, a.premium.active, a.next.screen], [true, false, 'dashboard-trainer']);
  // a paid Premium token on an unpaid professional opens nothing
  await db.query(`update public.tokens set tier = 'premium' where email = 'ana@example.org'`);
  const b = ok(await acc(t));
  // V3-P3B: the switch keeps an ENDED Pro row of her account (the 60 days of
  // D-PRO-9 stay), so she is asked to renew, not to buy a first time
  assert.deepEqual([b.proAccess.active, b.premium.active, b.next.screen], [false, true, 'pro-renew']);   // Premium is paid, the professional side stays shut
  refused(await clients(t, undefined, { view: 'home', week: weekOf(new Date()) }), 403, 'pro_inactive');
});

test('export and deletion: everything about the occupations is included, then gone', async () => {
  const { db, owner } = await setup();
  const t = await verifiedPro(db, owner, 'ana@example.org', 'personal_trainer', 'sport');
  const x = ok(await acc(t, { action: 'export' }));
  assert.equal(x.pro_occupations.length, 1);
  assert.deepEqual([x.pro_occupations[0].occupation, x.pro_occupations[0].evidence[0].issuer, x.pro_occupation_history.length, x.pro_document_views.length], ['personal_trainer', 'Emitent sintetic', 2, 1]);
  assert.equal(JSON.stringify(x).includes('owner@example.org'), false);
  await db.query(`delete from auth.users where email = 'ana@example.org'`);
  for (const tb of ['pro_occupations', 'pro_credentials', 'pro_occupation_reviews', 'pro_document_access_log', 'pro_documents']) assert.equal((await db.query(`select count(*)::int n from public.${tb}`)).rows[0].n, 0, tb);
});

test('no record of the document view → no link', async () => {
  const { db, owner } = await setup();
  await signUp('ana@example.org', [{ occupation: 'personal_trainer', country: 'RO' }]);
  await db.exec(`revoke insert on public.pro_document_access_log from service_role`);
  assert.equal((await item(owner, 'draft', 'ana@example.org')).documents[0].url, null);
});

test('the tables are closed to signed-in users and visitors, including the new log', async () => {
  const { db } = await setup();
  const t = (await local.login('x@example.org')).access_token;
  for (const tb of ['pro_occupations', 'pro_credentials', 'pro_occupation_reviews', 'pro_document_access_log', 'pro_occupation_catalog', 'pro_legacy_a1']) {
    const r = await fetch(`${BASE}/rest/v1/${tb}?select=*`, { headers: { authorization: `Bearer ${t}` } });
    assert.equal(r.status, 403, tb);
  }
  await db.query(`insert into public.pro_document_access_log (user_id, admin_email) select id, 'a@b.c' from auth.users limit 1`);
  await assert.rejects(db.query(`update public.pro_document_access_log set admin_email = 'x@y.z'`), /append-only/);
  await assert.rejects(db.query(`delete from public.pro_document_access_log`), /append-only/);
});

test('pure helpers: ceilings, profession, error mapping, routing, request shape', () => {
  assert.deepEqual(['general', 'sport', 'nutrition', 'clinical', 'x'].map(tiersFor), [['general'], ['general', 'sport'], ['general', 'nutrition'], ['general', 'nutrition'], []]);
  const cat = [{ code: 'sports_coach', domain: 'sport' }, { code: 'yoga_instructor', domain: 'wellness' }];
  assert.equal(professionFor([{ occupation: 'yoga_instructor' }], cat), 'other');
  assert.equal(professionFor([{ occupation: 'yoga_instructor' }, { occupation: 'sports_coach' }], cat), 'trainer');
  assert.equal(professionFor([{ occupation: 'sports_coach' }, { occupation: 'nutritionist' }], cat), 'nutritionist');
  assert.deepEqual(mapPvError({ message: 'pv:too_many_occupations' }), { status: 409, error: 'too_many_occupations' });
  assert.deepEqual(mapPvError({ message: 'relation secret_table' }), { status: 503, error: 'unavailable' });
  assert.deepEqual(mapDbError({ message: 'pc:category_not_allowed' }), { status: 403, error: 'category_not_allowed' });
  const base = { profile: { kind: 'pro' }, pro: { status: 'verified', profession: 'other' }, premium: {}, proAccess: { active: true }, proEnabled: true };
  assert.equal(accountRoute(base).screen, 'dashboard-dietitian');
  assert.equal(accountRoute({ ...base, proAllows: [] }).screen, 'pro-occupations');
  assert.throws(() => planOccupation({ action: 'occ_reject', occupation_id: 'bad', updated_at: '2026-01-01', reason: 'motiv' }, 'a@b.c', new Date()), { code: 'invalid_field' });
});
