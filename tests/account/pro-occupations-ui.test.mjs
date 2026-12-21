// Pro V3 extended — the screens: sign-up and "Your occupations" (account.js,
// pro-occupations.js), the owner's panel, the professional's and the client's
// pages. The controllers run against the REAL API handlers and the staged
// migrations (helpers/supa-local.mjs), the HTML is rendered in Node.
//   node --test tests/account/pro-occupations-ui.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { proDb } from './helpers/household-pg.mjs';
import { supaLocal } from './helpers/supa-local.mjs';
import { OCC_STRINGS, OCC_LANGS, occT } from '../../public/js/pro-occupations-strings.js';
import * as O from '../../public/js/pro-occupations.js';
import { createAccount, renderBox, renderDialog } from '../../public/js/account.js';
import { createPanel, pageHtml, occupationsHtml, OCC_TAB } from '../../public/js/admin-pro-page.js';
import { renderPro } from '../../public/js/pro-dash.js';
import { renderClient } from '../../public/js/pro-client.js';
import { generatePlan, trainerView, allowsCat, requestDefault, swapChoices } from '../../public/js/pro-dash-core.js';
import { recipes as PACK } from '../../public/js/recipe-packs/ro.js';

const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const BASE = 'http://127.0.0.1:9';
Object.assign(process.env, { SUPABASE_URL: BASE, SUPABASE_SERVICE_ROLE_KEY: 'offline-test-placeholder', MP_FEATURES: 'accounts,pro,occupations', ADMIN_EMAILS: 'owner@example.org' });
let local;
globalThis.fetch = (url, init) => local.fetch(url, init);
const API = Object.fromEntries(await Promise.all(['account', 'pro-occupations', 'pro-documents', 'admin-pro'].map(async n => [`/api/${n}`, (await import(`../../api/${n}.js`)).default])));
/** fetch() as the browser has it: /api/* → the real handler; the upload link → storage. */
async function browserFetch(url, o = {}) {
  if (!url.startsWith('/api/')) return local.fetch(url, o);
  const u = new URL(url, 'http://x');
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, setHeader() {}, end() { return this; } };
  const headers = Object.fromEntries(Object.entries(o.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
  const err = console.error; console.error = () => {};
  try { await API[u.pathname]({ method: o.method || 'GET', headers: { ...headers, 'x-forwarded-for': '10.0.0.1' }, query: Object.fromEntries(u.searchParams), body: o.body ? JSON.parse(o.body) : undefined }, res); } finally { console.error = err; }
  return { status: res.statusCode, ok: res.statusCode < 400, json: async () => JSON.parse(JSON.stringify(res.body)) };
}
const store = s => { const m = new Map([['mp:acctSession', JSON.stringify({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at })]]); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }; };
const form = o => { const f = new FormData(); for (const [k, v] of Object.entries(o)) for (const x of [].concat(v)) f.append(k, x); return f; };
const pdf = () => new File([new TextEncoder().encode('%PDF-1.7\n%x')], 'diplomă.pdf', { type: 'application/pdf' });
const settle = async () => { for (let i = 0; i < 40; i++) await new Promise(r => setTimeout(r, 5)); };
async function person(email, L = 'ro') {
  let html = '';
  const box = {};
  const ctl = createAccount({ lang: L, fetch: browserFetch, storage: store(await local.login(email)), ui: { render: s => { box.html = renderBox(s, L); }, renderDialog: (d, a) => { html = d ? renderDialog(d, a, L) : ''; } } });
  await ctl.init();
  await settle();
  return { ctl, dlg: () => html, box: () => box.html };
}
const clean = (h, at) => { assert.doesNotMatch(h, /undefined|\[object|NaN|>null</, at); assert.doesNotMatch(h, /\{\w+\}/, at); };

// ── texts ───────────────────────────────────────────────────────────────────
test('14 languages: every text present, same placeholders, every occupation, specialization, error and state named', async () => {
  assert.deepEqual([...OCC_LANGS].sort(), [...LANGS].sort());
  const ph = s => (s.match(/\{\w+\}/g) || []).sort().join();
  for (const [k, row] of Object.entries(OCC_STRINGS)) {
    assert.equal(row.length, 14, k);
    row.forEach((s, i) => { assert.ok(typeof s === 'string' && s.trim(), `${k} ${OCC_LANGS[i]}`); assert.equal(ph(s), ph(row[0]), `${k} ${OCC_LANGS[i]}`); });
  }
  // Latin-script languages must not carry another language's sentence untranslated
  for (const [k, row] of Object.entries(OCC_STRINGS)) if (row[0].split(' ').length > 5) assert.equal(new Set(row).size, 14, `${k}: the same sentence twice`);
  const db = await proDb({ occupations: true });
  for (const { code } of (await db.query('select code from public.pro_occupation_catalog')).rows) assert.ok(OCC_STRINGS[`o_${code}`], code);
  for (const { code } of (await db.query('select code from public.pro_specialization_catalog')).rows) assert.ok(OCC_STRINGS[`s_${code}`], code);
  for (const s of ['declared', 'pending', 'verified', 'rejected', 'suspended', 'expired']) assert.ok(OCC_STRINGS[`st_${s}`], s);
});

test('every error the API can answer has a text of its own', () => {
  const src = ['api/pro-occupations.js', 'api/_lib/proOccupations.js'].map(f => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')).join('\n');
  const codes = new Set([...src.matchAll(/(?:stop\(\d+, |new Invalid\(|fail\(res, \d+, )'([a-z_]+)'/g)].map(m => m[1]));
  assert.ok(codes.size > 10, [...codes].join());
  const general = new Set(['method_not_allowed', 'not_enabled', 'missing_session', 'invalid_session', 'not_pro', 'unavailable', 'rate_limited', 'internal_error', 'invalid_action', 'invalid_request', 'unknown_field', 'invalid_id', 'locked',
    'profile_first' /* the page never offers it: the occupation goes with the profile */]);
  for (const c of codes) if (!general.has(c)) assert.ok(O.occErrorKey(c), `no text for ${c}`);
});

// ── the professional ────────────────────────────────────────────────────────
test('sign-up, evidence, review, notices: the professional’s and the owner’s screens against the real API', async () => {
  const db = await proDb({ occupations: true });
  local = supaLocal(db, { base: BASE });
  const p = await person('pro@example.org');
  p.ctl.openDialog(); await p.ctl.start('pro'); await settle();
  assert.match(p.dlg(), /data-acct-form="o1"/); assert.match(p.dlg(), /Antrenor personal/); clean(p.dlg(), 'step 1');
  // nothing chosen → a clear message, nothing sent
  await p.ctl.save('o1', form({})); await settle();
  assert.match(p.dlg(), /role="alert"/);
  await p.ctl.save('o1', form({ occ: ['personal_trainer', 'yoga_instructor'], country: 'RO', 'spec:personal_trainer': 'weight_management' })); await settle();
  assert.equal(p.ctl.getDialog().step, 2, p.dlg().slice(0, 600));
  await p.ctl.save('r2', form({ full_name: 'Persoană Sintetică', city: 'Iași', registration_no: '', organization: '' })); await settle();
  assert.equal(p.ctl.getDialog().step, 3);
  const occs = p.ctl.getDialog().occ.occupations; const [a, b] = ['personal_trainer', 'yoga_instructor'].map(c => occs.find(o => o.occupation === c));
  clean(p.dlg(), 'step 3'); assert.match(p.dlg(), /data-acct-form="cred"/);
  // no evidence yet → cannot go on
  await p.ctl.save('r3', form({ declaration: '1' })); await settle();
  assert.equal(p.ctl.getDialog().step, 3); assert.ok(p.dlg().includes(occT('ro', 'e_evidence_required')));
  for (const o of [a, b]) {
    p.ctl.occOpen(`cred:${o.id}`); p.ctl.occDraft(o.id, 'issuer', 'Federația Sintetică');
    await p.ctl.uploadDoc(pdf(), o.id); await settle();
    const doc = p.ctl.getDialog().occUi.drafts[o.id].document_id;
    assert.ok(doc, 'the uploaded document is chosen'); assert.match(p.dlg(), /Federația Sintetică/, 'typed text survives the upload');
    await p.ctl.saveOccForm('cred', form({ kind: 'certificate', issuer: 'Federația Sintetică', credential_no: 'S-1', issued_on: '2024-05-01', valid_until: '', document_id: doc }), o.id); await settle();
  }
  await p.ctl.save('r3', form({ declaration: '1' })); await settle();
  assert.equal(p.ctl.getDialog().step, 4, p.dlg());
  await p.ctl.save('r4', form({ practice_name: 'Sala Test', practice_lang: 'ro', client_count: '1-10' })); await settle();
  if (p.ctl.getDialog()?.step === 5) { assert.ok(p.ctl.submitPro, 'submit'); await p.ctl.submitPro(); await settle(); }
  assert.equal(p.ctl.state.account.pro.status, 'pending', p.dlg());

  // the owner: the extra tab, the decisions, the version check
  let panelState; const asked = [];
  const panel = createPanel({ lang: 'ro', fetch: browserFetch, storage: store(await local.login('owner@example.org')), confirm: m => { asked.push(m); return true; }, render: s => { panelState = s; } });
  await panel.init(); await settle();
  const st = () => panelState || panel.state;
  assert.equal(st().extended, true);
  for (const L of LANGS) { const h = pageHtml(st(), L); clean(h, `owner ${L}`); assert.match(h, new RegExp(`data-ap-tab="${OCC_TAB}"`)); assert.doesNotMatch(h, /value="clinical"/); }
  const pid = st().items[0].user_id;
  await panel.decide('verify', pid); await settle();
  await panel.tab(OCC_TAB); await settle();
  let it = st().items[0]; const occOf = c => st().items[0].occupations.find(o => o.occupation === c);
  for (const c of it.occupations.flatMap(o => o.credentials)) { await panel.decideOcc('cred_accept', c.id); await settle(); }
  // "confirmed" without a register is refused before anything is sent, with the typed values kept
  await panel.decideOcc('occ_verify', a.id, { tier: 'sport', practice_right: 'confirmed', register_name: '', register_no: 'X-77' }); await settle();
  assert.ok(pageHtml(st(), 'ro').includes(occT('ro', 'e_register_required'))); assert.match(pageHtml(st(), 'ro'), /X-77/);
  await panel.decideOcc('occ_verify', a.id, { tier: 'sport', practice_right: 'document_only' }); await settle();
  assert.match(asked.at(-1), /Antrenor personal/);
  assert.equal(st().error, null, st().error);
  await panel.decideOcc('occ_reject', b.id, { reason: 'x' }); assert.equal(st().error, 'reasonShort');
  await panel.decideOcc('occ_reject', b.id, { reason: 'Diploma & foaia nu se citesc' }); await settle();
  assert.deepEqual([st().error, st().msg?.key], [null, 'done']);

  // the professional sees both decisions, in every language, escaped
  const q = await person('pro@example.org');
  assert.ok(q.box().includes('data-acct-act="occupations"')); assert.match(q.box(), /acct-notices/);
  q.ctl.openOccupations(); await settle();
  for (const L of LANGS) { const h = renderDialog(q.ctl.getDialog(), q.ctl.state.account, L); clean(h, `manage ${L}`); assert.ok(h.includes(occT(L, 'st_verified'))); assert.ok(h.includes(occT(L, 'st_rejected')), L + JSON.stringify(q.ctl.getDialog().occ?.occupations.map(o => [o.occupation, o.status]))); assert.ok(h.includes('Diploma &amp; foaia')); assert.doesNotMatch(h, /owner@example/); }
  assert.equal(st().items.length, 0, 'the queue is empty after the decisions');
  await panel.tab('verified'); await settle();
  // a verified occupation is edited only after saying yes; it goes back to review
  q.ctl.occOpen(`edit:${a.id}`); assert.ok(q.dlg().includes(occT('ro', 'editWarn')));
  await q.ctl.saveOccForm('specs', form({}), a.id, 'personal_trainer'); await settle();
  assert.equal(q.ctl.getDialog().occ.occupations.find(o => o.id === a.id).status, 'pending', q.ctl.getDialog().occUi.error);
  // the owner still looks at the old version → nothing is decided, the panel reloads and says so
  await panel.decideOcc('occ_suspend', a.id, { reason: 'Verificare veche' }); await settle();
  assert.equal(st().msg?.key, 'changed'); assert.equal(occOf('personal_trainer').status, 'pending');
});

test('review 1: choices kept through an error, double submit, a dialog reopened meanwhile, safe links, reopening only from suspended', async () => {
  const db = await proDb({ occupations: true }); local = supaLocal(db, { base: BASE });
  const p = await person('r1@example.org');
  p.ctl.openDialog(); await p.ctl.start('pro'); await settle();
  await p.ctl.save('o1', form({ occ: ['sports_coach'], country: 'RO' })); await settle();
  const o = p.ctl.getDialog().occ.occupations[0];
  p.ctl.openOccupations(); await settle(); p.ctl.occOpen(`edit:${o.id}`);
  const spec = (await db.query(`select code from public.pro_specialization_catalog where 'sports_coach' = any(applies_to) and enabled and requires_tier is null and code <> 'other_sport' limit 1`)).rows[0].code;
  await p.ctl.saveOccForm('specs', form({ 'spec:sports_coach': [spec, 'other_sport'] }), o.id, 'sports_coach'); await settle();
  assert.match(p.dlg(), /role="alert"/); assert.match(p.dlg(), new RegExp(`value="${spec}"[^>]* checked`));
  // two clicks → one request
  let posts = 0; const real = globalThis.fetch;
  globalThis.fetch = (u, i) => { if (i?.method === 'POST' && /pro_credentials|pro_occupations(\?|$)/.test(String(u))) posts++; return real(u, i); };
  try {
    const a = p.ctl.saveOccForm('occ-add', form({ pick: 'yoga_instructor/RO' })); const b = p.ctl.saveOccForm('occ-add', form({ pick: 'yoga_instructor/RO' }));
    // closed and opened again while the answer is on its way: no crash, not stuck
    p.ctl.closeDialog(); p.ctl.openOccupations();
    await Promise.all([a, b]); await settle();
  } finally { globalThis.fetch = real; }
  assert.equal(posts, 1); assert.equal(p.ctl.getDialog().busy, false); assert.equal(p.ctl.getDialog().occ.occupations.length, 2);
  const item = (status, url) => ({ user_id: 'u', occupations: [{ id: 'o', occupation: 'yoga_instructor', practice_country: 'RO', status, specializations: [], credentials: [{ id: 'c', kind: 'certificate', issuer: 'X', status: 'accepted', document_id: 1 }] }], documents: [{ id: 1, name: 'a.pdf', url }], occupation_history: [] });
  assert.match(occupationsHtml(item('suspended', 'https://x/y'), 'ro'), /occ_reopen[\s\S]*|href="https:/); assert.doesNotMatch(occupationsHtml(item('rejected', 'https://x/y'), 'ro'), /occ_reopen/);
  assert.match(occupationsHtml(item('suspended', 'https://x/y'), 'ro'), /occ_reopen/); assert.match(occupationsHtml(item('rejected', 'https://x/y'), 'ro'), /href="https:\/\/x\/y"/);
  assert.doesNotMatch(occupationsHtml(item('rejected', 'javascript:alert(1)'), 'ro'), /href=/);
  // a professional verified before occupations existed is told what adding the first one does
  const view = { ...p.ctl.getDialog().occ, occupations: [], allows: ['targets'], canAdd: true };
  assert.ok(O.manageHtml('ro', view, { open: 'add', drafts: {} }).includes(occT('ro', 'firstWarn')));
  assert.ok(!O.manageHtml('ro', { ...view, allows: [] }, { open: 'add', drafts: {} }).includes(occT('ro', 'firstWarn')));
});

// ── the pages follow what the owner allowed ─────────────────────────────────
const ROW = (occupation, domain, extra = {}) => ({ occupation, domain, title_kind: 'regulated_in_some_countries', specializations: [], country: 'RO', tier: 'sport', practice_right: 'document_only', register_name: null, register_no: null, verified_at: '2026-12-08T10:00:00Z', ...extra });
const GENERAL = ['adherence', 'feedback', 'restrictions'];
const PRO = (extra = {}) => ({ full_name: 'Ana Test', profession: 'other', status: 'verified', verified_at: '2026-12-08T10:00:00Z', still_verified: true, documents: 1, reverify_by: '2027-12-08T00:00:00Z',
  occupations: [ROW('yoga_instructor', 'wellness', { tier: 'general', title_kind: 'commercial' })], allows: GENERAL, ...extra });
const ID = '00000000-0000-4000-8000-0000000000c1';
const model = (L, pro, card = {}) => ({ L, state: 'ok', now: new Date('2026-12-18T12:00:00'), corpus: PACK, ui: {},
  account: { email: 'a@example.org', profile: { kind: 'pro' }, proAccess: { active: true }, features: { pro: true, occupations: true }, occSummary: { total: 2, declared: 0, pending: 0, rejected: 0, suspended: 1, verified: 1, expiring: 0 } },
  home: { week: '2026-12-14', pro, invites: [], clients: [{ id: ID, label: 'Radu', requested: GENERAL, consents: GENERAL, diets: ['vegetarian'], adherence: [], plan: {} }] },
  card: { id: ID, label: 'Radu', requested: GENERAL, consents: GENERAL, diets: ['vegetarian'], week: '2026-12-14', meals: {}, weeks: [], feedback: [], ...card } });

test('general tier: no targets anywhere, a plan without targets, only its own categories; 14 languages', () => {
  for (const L of LANGS) {
    const h = renderPro(model(L, PRO())); clean(h, L);
    assert.doesNotMatch(h, /id="pd-kcal"|data-pd-ask="targets"|data-pd-ask="training_days"/);
    assert.match(h, /data-pd-ask="restrictions" checked/);
    assert.ok(h.includes(occT(L, 'planFree'))); assert.ok(h.includes(occT(L, 'o_yoga_instructor')) || h.includes(occT(L, 'o_yoga_instructor').replace(/'/g, '&#39;')), L);
    assert.match(h, /data-pd-act="generate">/); assert.match(h, /pd-occ-alert/);
  }
  const s = renderPro(model('ro', PRO({ allows: [...GENERAL, 'targets', 'training_days'], occupations: [ROW('personal_trainer', 'fitness')] })));
  assert.match(s, /data-pd-ask="targets" checked/);
});

test('the training view: movement occupations only; V3-F3 profiles as before', () => {
  assert.equal(trainerView({ profession: 'trainer' }), true); assert.equal(trainerView({ profession: 'dietitian' }), false);
  assert.equal(trainerView(PRO({ occupations: [ROW('personal_trainer', 'fitness'), ROW('dietitian', 'nutrition')] })), false);
  assert.equal(trainerView(PRO({ occupations: [ROW('health_coach', 'wellness')] })), false);
  assert.equal(allowsCat({ profession: 'trainer' }, 'targets'), true); assert.equal(allowsCat(PRO(), 'targets'), false);
  assert.deepEqual(requestDefault(PRO()).filter(c => !GENERAL.includes(c)), []);
});

test('a plan without targets: 14 different recipes, the diet always respected, another week differs, swaps work', () => {
  const name = r => r.name.ro;
  const g = w => generatePlan(PACK, { targets: undefined, diets: ['vegetarian'], free: true, week: w }, name);
  const a = g('2026-12-14'), b = g('2026-12-21');
  const refs = Object.values(a.meals).map(m => m.ref);
  assert.equal(refs.length, 14); assert.equal(new Set(refs).size, 14); assert.equal(a.empty, 0);
  assert.deepEqual(g('2026-12-14').meals, a.meals); assert.notDeepEqual(b.meals, a.meals);
  const veg = new Set(Object.values(swapChoices(PACK, { targets: undefined, diets: ['vegetarian'] }, {}, 'd1l', 10000)).map(r => String(r.id)));
  for (const r of refs) assert.ok(veg.has(String(r)), `${r} is vegetarian`);
  const sw = swapChoices(PACK, { targets: undefined, diets: [] }, a.meals, 'd2c', 5);
  assert.equal(sw.length, 5); assert.ok(sw.every(r => r && !refs.includes(String(r.id)))); assert.equal(new Set(sw.map(r => r.id)).size, 5);
  assert.equal(generatePlan(PACK, { targets: {}, diets: [] }, name).noTargets, true, 'without the flag nothing changes');
});

test('the client: verified occupations on the card; a clear banner when the verification does not hold', () => {
  const mine = pro => ({ week: '2026-12-14', pros: [{ id: ID, accepted_at: '2026-12-10T10:00:00Z', pro, requested: GENERAL, consents: [], diets: [], training_days: [], week: '2026-12-14', plan: {}, published_at: null, weeks_published: [], marks: [], access: [] }] });
  const m = (L, pro) => ({ L, state: 'ok', now: new Date('2026-12-18T12:00:00'), corpus: PACK, ui: {}, account: { email: 'c@example.org', profile: { kind: 'premium' }, features: { pro: true } }, mine: mine(pro), week: {}, weeks: {} });
  for (const L of LANGS) {
    const good = renderClient(m(L, PRO({ full_name: '<img src=x>' }))); clean(good, L);
    assert.doesNotMatch(good, /pc-susp|<img src=x>/);
    const bad = renderClient(m(L, PRO({ still_verified: false, occupations: [], allows: [] }))); clean(bad, L);
    assert.match(bad, /pc-susp/);
    // one occupation stopped, another still counts: no full banner, a note where consent no longer works
    const part = m(L, PRO()); Object.assign(part.mine.pros[0], { requested: ['targets', ...GENERAL], consents: [{ category: 'targets' }, { category: 'feedback' }] });
    const h = renderClient(part); clean(h, L);
    assert.doesNotMatch(h, /pc-susp/); assert.equal(h.split('class="pc-off"').length, 2); assert.ok(h.includes(occT(L, 'catStopped')));
  }
});

// ── found while testing on the Preview (21.12.2026) ─────────────────────────
test('a refused profile is corrected: the verified occupation stays chosen, locked, and is not declared again', async () => {
  const db = await proDb({ occupations: true });
  local = supaLocal(db, { base: BASE });
  const p = await person('pro@example.org');
  p.ctl.openDialog(); await p.ctl.start('pro'); await settle();
  await p.ctl.save('o1', form({ occ: ['personal_trainer', 'yoga_instructor'], country: 'RO' })); await settle();
  await p.ctl.save('r2', form({ full_name: 'Persoană Sintetică', city: '', registration_no: '', organization: '' })); await settle();
  for (const o of p.ctl.getDialog().occ.occupations) {
    p.ctl.occOpen(`cred:${o.id}`); await p.ctl.uploadDoc(pdf(), o.id); await settle();
    await p.ctl.saveOccForm('cred', form({ kind: 'certificate', issuer: 'Federația Sintetică', credential_no: '', issued_on: '2024-05-01', valid_until: '', document_id: p.ctl.getDialog().occUi.drafts[o.id].document_id }), o.id); await settle();
  }
  await p.ctl.save('r3', form({ declaration: '1' })); await settle();
  await p.ctl.save('r4', form({ practice_name: '', practice_lang: 'ro', client_count: '1-10' })); await settle();
  await p.ctl.submitPro(); await settle();
  assert.equal(p.ctl.state.account.pro.status, 'pending');

  const panel = createPanel({ lang: 'ro', fetch: browserFetch, storage: store(await local.login('owner@example.org')), confirm: () => true, render: () => {} });
  await panel.init(); await settle();
  const pid = panel.state.items[0].user_id;
  const a = panel.state.items[0].occupations.find(o => o.occupation === 'personal_trainer');
  await panel.decideOcc('cred_accept', a.credentials[0].id); await settle();
  await panel.decideOcc('occ_verify', a.id, { tier: 'sport', practice_right: 'document_only' }); await settle();

  // verified occupation, profile still waiting: the screen says what is missing, not "you need a verified occupation"
  const w = await person('pro@example.org');
  w.ctl.openOccupations(); await settle();
  for (const L of LANGS) { const h = renderDialog(w.ctl.getDialog(), w.ctl.state.account, L); assert.ok(h.includes(occT(L, 'canWait').replace(/'/g, '&#39;')), L); assert.ok(!h.includes(occT(L, 'canNone')), L); }

  await panel.decide('reject', pid, 'Lipsește adresa'); await settle();
  const q = await person('pro@example.org');
  assert.equal(q.ctl.state.account.pro.status, 'rejected');
  q.ctl.openDialog(); await q.ctl.fix(); await settle();
  const h = q.dlg(); clean(h, 'fix');
  assert.match(h, /id="occ-c-personal_trainer" data-occ-fixed checked disabled/);
  assert.match(h, /<input type="hidden" name="occ" value="personal_trainer">/);
  assert.match(h, /name="occ" value="yoga_instructor" id="occ-c-yoga_instructor" checked/);
  assert.ok(h.includes(occT('ro', 'chosen', { n: 2, m: 5 })));
  // what the browser sends: the hidden fields and the ticked box; then the other one unticked
  await q.ctl.save('o1', form({ occ: ['personal_trainer'], country: 'RO', 'country:personal_trainer': 'RO' })); await settle();
  assert.equal(q.ctl.getDialog().step, 2, q.dlg().slice(0, 400));
  const row = q.ctl.getDialog().occ.occupations.find(o => o.occupation === 'personal_trainer');
  assert.deepEqual([row.id, row.status, row.granted_tier], [a.id, 'verified', 'sport']);
});

test('client page: a stopped professional shows no unverified profession; the sign-up questions do not cover the invitation', () => {
  const x = { week: '2026-12-14', pros: [{ id: ID, accepted_at: '2026-12-10T10:00:00Z', pro: PRO({ still_verified: false, occupations: [], allows: [], profession: 'trainer' }), requested: GENERAL, consents: [], diets: [], training_days: [], week: '2026-12-14', plan: {}, published_at: null, weeks_published: [], marks: [], access: [] }] };
  const h = renderClient({ L: 'ro', state: 'ok', now: new Date('2026-12-18T12:00:00'), corpus: PACK, ui: {}, account: { email: 'c@example.org', profile: null, features: { pro: true } }, mine: x, week: {}, weeks: {} });
  assert.doesNotMatch(h, /Antrenor fitness/);
  const src = fs.readFileSync(new URL('../../public/js/pro-client.js', import.meta.url), 'utf8');
  assert.match(src, /onSignedIn: \(\) => \{[^\n]*closeDialog/);
});

test('Portuguese speaks to the person as "tu" everywhere in the account and Pro screens', async () => {
  const { ACCT_STRINGS } = await import('../../public/js/account-strings.js');
  const { PD_STRINGS } = await import('../../public/js/pro-dash-strings.js');
  // "a sua prova" (its evidence) is third person and right in the Pro texts: the possessives are checked in the account texts only
  for (const [k, v] of Object.entries(ACCT_STRINGS.pt)) if (typeof v === 'string') assert.doesNotMatch(v, /(^|[^\p{L}])(o seu|a sua|os seus|as suas)(?![\p{L}])/iu, k);
  const formal = /(^|[^\p{L}])(enviamos-lhe|pedimos-lhe|escreva|escolha|carregue|assinale|peça|tente)(?![\p{L}])/iu;
  const own = { ...ACCT_STRINGS.pt, ...Object.fromEntries(Object.entries(OCC_STRINGS).map(([k, r]) => [`occ_${k}`, r[OCC_LANGS.indexOf('pt')]])), ...PD_STRINGS.pt };
  for (const [k, v] of Object.entries(own)) if (typeof v === 'string') assert.doesNotMatch(v, formal, k);
});

test('a dead invitation link is shown once; on the next visit the client sees their own page', async () => {
  const { mountClient, PC_INVITE_KEY } = await import('../../public/js/pro-client.js');
  const kept = new Map(); const sent = [];
  const visit = async (hash, status, httpStatus = 200) => {
    const root = { innerHTML: '', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], contains: () => false };
    const doc = { getElementById: id => (id === 'pc-root' ? root : null), documentElement: {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], activeElement: null, body: {}, head: { appendChild() {} }, createElement: () => ({ setAttribute() {}, dataset: {}, style: {} }) };
    const tab = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: k => kept.delete(k) };
    const session = JSON.stringify({ access_token: 'synthetic', refresh_token: 'synthetic', expires_at: 4102444800, user: { email: 'c@example.org' } });
    const fetch = async (url, o = {}) => {
      const body = o.body ? JSON.parse(o.body) : null; if (body?.action === 'preview') sent.push(body.token);
      const [st, b] = body?.action === 'preview' ? [httpStatus, { status }] : String(url).includes('view=mine') ? [200, { week: '2026-12-21', pros: [] }] : [200, { email: 'c@example.org', profile: { lang: 'ro' }, features: { pro: true } }];
      return { ok: st < 400, status: st, json: async () => b, text: async () => JSON.stringify(b), headers: { get: () => 'application/json' } };
    };
    const win = { sessionStorage: tab, localStorage: { getItem: () => session, setItem() {}, removeItem() {} }, location: { search: '?lang=ro', hash, pathname: '/cont/specialist/', origin: 'http://localhost' }, history: { replaceState() {} }, addEventListener() {}, setTimeout, clearTimeout, fetch, document: doc, navigator: { onLine: true } };
    const real = globalThis.fetch; globalThis.fetch = fetch;
    try { mountClient({ win, doc }); await settle(); } finally { globalThis.fetch = real; }
    return root.innerHTML;
  };
  const TOKEN = 'A'.repeat(43);
  for (const status of ['unknown', 'used', 'expired']) {
    assert.match(await visit(`#i=${TOKEN}`, status), /role="alert"/, status);
    assert.equal(kept.has(PC_INVITE_KEY), false, status);
    const before = sent.length;
    assert.doesNotMatch(await visit('', status), /role="alert"/, status);
    assert.equal(sent.length, before, 'the dead link is not asked about again');
  }
  // a server problem or the hourly limit says nothing about the link: keep it
  await visit(`#i=${TOKEN}`, null, 500); assert.equal(kept.get(PC_INVITE_KEY), TOKEN);
  await visit(`#i=${TOKEN}`, null, 429); assert.equal(kept.get(PC_INVITE_KEY), TOKEN);
});
