// Pro dashboards UI (plan V3 phase F: F2–F5) — the professional's page
// (/cont/pro/) and the client's page (/cont/specialist/), rendered in Node.
// The database rules (consents, isolation, publishing) are tested in
// pro-clients-db.test.mjs and the API in pro-clients-api.test.mjs; here: the
// texts, every screen, the "≈ estimated" rule (Q4), the verification wording
// (Q8), consent gating as the page shows it, and the entry points.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PD_STRINGS, PD_LANGS, pdT } from '../../public/js/pro-dash-strings.js';
import { PRO_MENU, menuItems } from '../../public/js/profile-menu.js';
import { renderPro, proPageState, planStatus, proCardHtml, cardDayTypes, practiceLabel } from '../../public/js/pro-dash.js';
import { renderClient, clientPageState, mealName } from '../../public/js/pro-client.js';
import { generatePlan, dayTotals, homeStats } from '../../public/js/pro-dash-core.js';
import { renderDialog } from '../../public/js/account.js';
import { renderPage } from '../../public/js/dashboard.js';
import { recipes as PACK_RO } from '../../public/js/recipe-packs/ro.js';

const ROOT = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, ROOT), 'utf8');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const NOW = new Date('2026-12-18T12:00:00');   // a Friday
const WEEK = '2026-12-14';

// ── fixtures ────────────────────────────────────────────────────────────────
const PRO = (extra = {}) => ({ full_name: 'Maria Popescu', profession: 'dietitian', practice_name: 'Cabinet Nutriție Popescu', city: 'Iași',
  organization: 'Colegiul Dieteticienilor din România', registration_no: 'D-1234', status: 'verified', verified_at: '2026-12-08T10:00:00Z',
  still_verified: true, documents: 1, reverify_by: '2027-12-08T00:00:00Z', ...extra });
const ALL = ['targets', 'restrictions', 'feedback', 'adherence'];
const CLIENT = (extra = {}) => ({ id: '00000000-0000-4000-8000-0000000000c1', label: 'Radu T.', requested: ALL, consents: ALL,
  targets: { kcal: 1800, protein: 110, rest_kcal: null, rest_protein: null }, diets: ['vegetarian'],
  plan: { has_draft: true, published_at: '2026-12-15T08:00:00Z', changed: false },
  adherence: [{ week: '2026-12-07', planned: 14, cooked: 10 }, { week: WEEK, planned: 10, cooked: 6 }], seen_at: '2026-12-17T09:00:00Z', feedback_new: 2, ...extra });
const MEALS = { d1l: { ref: '101', label: 'Ciorbă de legume', kcal: 410, protein: 18 }, d1c: { ref: '102', label: 'Tocăniță', kcal: 655, protein: 31 },
  d2l: { ref: '103', label: 'Fără valori', kcal: null, protein: null } };
const CARD = (extra = {}) => ({ ...CLIENT(), week: WEEK, meals: MEALS, day_types: null, published: MEALS, published_day_types: null, published_at: '2026-12-15T08:00:00Z',
  weeks: [{ week: '2026-11-23', planned: 0, cooked: 0 }, { week: '2026-11-30', planned: 14, cooked: 12 }, { week: '2026-12-07', planned: 14, cooked: 10 }, { week: WEEK, planned: 10, cooked: 6 }],
  marks: [{ slot: 'd1l', status: 'cooked' }],
  feedback: [{ week: WEEK, slot: 'd1l', label: 'Ciorbă de legume', status: 'cooked', stars: 4, recommend: true, note: 'Bună <script>alert(1)</script>', marked_at: '2026-12-15T19:00:00Z' }], ...extra });
const HOME = (extra = {}) => ({ week: WEEK, pro: PRO(), clients: [CLIENT()],
  invites: [{ id: '00000000-0000-4000-8000-0000000000e1', label: 'Ana', email: 'ana@example.com', requested: ['targets'], created_at: '2026-12-16T10:00:00Z', expires_at: '2026-12-23T10:00:00Z', expired: false }], ...extra });
const ACC = (extra = {}) => ({ email: 'maria@example.com', profile: { kind: 'pro', display_name: 'Maria' }, proAccess: { active: true }, features: { pro: true, household: true, sync: true }, ...extra });
const MINE = (extra = {}) => ({ week: WEEK, pros: [{ id: CLIENT().id, accepted_at: '2026-12-10T10:00:00Z', pro: PRO(), requested: ALL,
  consents: [{ category: 'targets', granted_at: '2026-12-10T10:00:00Z' }, { category: 'feedback', granted_at: '2026-12-10T10:00:00Z' }],
  targets: { kcal: 1800, protein: 110 }, diets: [], training_days: [], week: WEEK, plan: MEALS, day_types: null, published_at: '2026-12-15T08:00:00Z',
  weeks_published: [WEEK], marks: [{ slot: 'd1l', status: 'cooked', stars: 5, recommend: true, note: null }],
  access: [{ what: 'card', at: '2026-12-17T09:00:00Z' }, { what: 'list', at: '2026-12-16T09:00:00Z' }], ...extra }] });
const proModel = (L, extra = {}) => ({ L, state: 'ok', home: HOME(), card: CARD(), ui: {}, now: NOW, corpus: [], account: ACC(), ...extra });

// ── texts ───────────────────────────────────────────────────────────────────
test('texts: the 14 languages, the same keys and placeholders everywhere, no markup', () => {
  assert.deepEqual(PD_LANGS, LANGS);
  assert.deepEqual(Object.keys(PD_STRINGS).sort(), [...LANGS].sort());
  const keys = Object.keys(PD_STRINGS.ro);
  const ph = s => [...new Set(s.match(/\{\w+\}/g) || [])].sort().join(',');
  for (const l of LANGS) {
    assert.deepEqual(Object.keys(PD_STRINGS[l]).sort(), [...keys].sort(), `${l}: same keys`);
    for (const k of keys) {
      const s = PD_STRINGS[l][k];
      assert.equal(typeof s, 'string', `${l}.${k}`);
      assert.ok(s.trim(), `${l}.${k} not empty`);
      assert.equal(ph(s), ph(PD_STRINGS.en[k]), `${l}.${k}: same placeholders as English`);
      assert.doesNotMatch(s, /[<>]/, `${l}.${k}: no markup`);
    }
  }
  for (const l of LANGS) for (const k of ['work', 'mine', 'here']) assert.ok(PRO_MENU[l][k]?.trim(), `PRO_MENU.${l}.${k}`);
});

test('texts: every language is really translated (reviewed same-spelling words only)', () => {
  // words spelled the same as in English, checked by hand
  const same = { ro: ['diet_vegetarian', 'diet_vegan'], es: ['no', 'mNo'], it: ['no', 'mNo'], fr: ['kcal', 'dietsTitle', 'pfProfession'],
    de: ['colName', 'pfName', 'pfOrg'], tr: ['protein', 'targetsShort'] };
  for (const l of LANGS.filter(x => x !== 'en')) {
    const copies = Object.keys(PD_STRINGS.en).filter(k => PD_STRINGS[l][k] === PD_STRINGS.en[k] && !(same[l] || []).includes(k));
    assert.deepEqual(copies, [], `${l}: keys still in English`);
    for (const k of ['work', 'mine', 'here']) assert.notEqual(PRO_MENU[l][k], PRO_MENU.en[k], `PRO_MENU.${l}.${k}`);
  }
  assert.equal(pdT('xx', 'retry'), 'Try again', 'unknown language falls back to English');
  assert.equal(pdT('ro', 'hello', { name: 'Maria' }), 'Bună, Maria!');
});

// ── screens ─────────────────────────────────────────────────────────────────
test('screen choice: professional and client', () => {
  assert.equal(proPageState({ status: 404, error: 'not_enabled' }), 'notEnabled');
  assert.equal(proPageState({ status: 401 }), 'signedOut');
  assert.equal(proPageState({ status: 403, error: 'not_pro' }), 'notPro');
  assert.equal(proPageState({ status: 403, error: 'pro_not_verified' }), 'pro_not_verified');
  assert.equal(proPageState({ status: 403, error: 'pro_inactive' }), 'pro_inactive');
  assert.equal(proPageState({ status: 200, home: HOME() }), 'ok');
  assert.equal(proPageState({ status: 500, error: 'server' }), 'error');
  assert.equal(proPageState({ status: 403, error: 'something_else' }), 'error');
  assert.equal(clientPageState({ status: 404 }), 'notEnabled');
  assert.equal(clientPageState({ status: 401, token: 'x'.repeat(43), preview: { status: 'ok' } }), 'invite', 'an invitation is shown before signing in');
  assert.equal(clientPageState({ status: 401 }), 'signedOut');
  assert.equal(clientPageState({ status: 200, mine: MINE() }), 'ok');
  assert.equal(clientPageState({ status: 0 }), 'error');
});

test('every screen renders in every language: landmark, heading, no holes', () => {
  const pro = ['loading', 'notEnabled', 'error', 'signedOut', 'notPro', 'pro_not_verified', 'pro_inactive', 'ok'];
  const cli = ['loading', 'notEnabled', 'error', 'signedOut', 'invite', 'ok'];
  for (const L of LANGS) {
    for (const state of pro) {
      const html = renderPro(proModel(L, { state }));
      assert.match(html, /<main id="pd-main"/, `${L}/${state}: main`);
      assert.match(html, /<h1>/, `${L}/${state}: heading`);
      assert.doesNotMatch(html, /undefined|NaN|\{\w+\}|\[object/, `${L}/${state}: no holes`);
      if (!['loading', 'ok', 'signedOut'].includes(state)) assert.match(html, /class="d-btn p"/, `${L}/${state}: a way out`);
    }
    for (const state of cli) {
      const html = renderClient({ L, state, mine: MINE(), preview: { status: 'ok', pro: PRO(), requested: ALL }, ui: {}, now: NOW, corpus: [], account: ACC({ profile: { kind: 'premium' } }) });
      assert.match(html, /<main id="pc-main"/, `${L}/${state}: main`);
      assert.match(html, /<h1>|<h2/, `${L}/${state}: heading`);
      assert.doesNotMatch(html, /undefined|NaN|\{\w+\}|\[object/, `${L}/${state}: no holes`);
    }
  }
  // the trainer's page and an empty dashboard as well
  const tr = renderPro(proModel('ro', { home: HOME({ pro: PRO({ profession: 'trainer' }), clients: [CLIENT({ requested: ['targets', 'training_days', 'adherence', 'feedback'], consents: ['targets', 'training_days', 'adherence'], training_days: [1, 3, 5] })] }), card: null }));
  assert.match(tr, /Sportivii tăi/);
  assert.match(tr, /class="pd-strip"/, 'trainer: the week strip');
  assert.match(tr, /dietetician/, 'trainer: dietitian for medical conditions');
  const empty = renderPro(proModel('en', { home: HOME({ clients: [], invites: [] }), card: null }));
  assert.match(empty, /No clients yet/);
  assert.match(empty, /No pending invitations/);
  assert.match(renderClient({ L: 'en', state: 'ok', mine: { week: WEEK, pros: [] }, ui: {}, now: NOW }), /not working with a specialist yet/);
  assert.match(renderPro(proModel('ar')), /dir="auto"/, 'names keep their own direction in Arabic');
});

// ── Q4: every nutrition value is an estimate ────────────────────────────────
const NUMS = /\d[\d\s.,\u00a0\u202f']*/;
function nutritionSpans(html) {
  return [...html.matchAll(/<(?:span|small) class="pd-nut">([^<]*)<\/span>|<small>([^<]*kcal[^<]*)<\/small>|<p class="pd-tot"><span>([^<]*)<\/span>|<p class="pd-avg"><span>([^<]*)<\/span>/g)]
    .map(x => (x[1] ?? x[2] ?? x[3] ?? x[4]))
    // "Total: ≈ …" — only the values after the label (a label may hold a digit, e.g. ja "1日の合計")
    .map(s => (s && s.includes(': ') ? s.slice(s.indexOf(': ') + 2) : s)).filter(s => s !== undefined && s !== '');
}
test('Q4: every kcal and protein value from the recipes is printed as "≈", in both pages and every language', () => {
  for (const L of LANGS) {
    const corpus = PACK_RO.filter(r => r.nutrition).slice(0, 40);
    const html = renderPro(proModel(L, { corpus, ui: { swap: 'd1c' } }));
    const spans = nutritionSpans(html);
    assert.ok(spans.length >= 10, `${L}: nutrition values found (${spans.length})`);
    for (const s of spans) {
      const numbers = s.replace(/≈\s*[\d\s.,\u00a0\u202f']+|≈ —/g, '').match(/\d+/g);
      assert.equal(numbers, null, `${L}: a value without "≈": ${s}`);
    }
    assert.match(html, /≈ —/, `${L}: a meal with no data says so`);
    const cl = renderClient({ L, state: 'ok', mine: MINE(), ui: {}, now: NOW, corpus: [] });
    const cs = nutritionSpans(cl);
    assert.ok(cs.length >= 4, `${L}: client page values`);
    for (const s of cs) assert.equal(s.replace(/≈\s*[\d\s.,\u00a0\u202f']+|≈ —/g, '').match(/\d+/g), null, `${L}: client: ${s}`);
    assert.ok(html.includes(pdT(L, 'estimateNote')) && cl.includes(pdT(L, 'estimateNote')), `${L}: the estimate notice on both pages`);
  }
});

// ── escaping ────────────────────────────────────────────────────────────────
test('everything typed by people is escaped', () => {
  const bad = '<img src=x onerror=alert(1)>';
  const html = renderPro(proModel('ro', {
    home: HOME({ clients: [CLIENT({ label: bad })], invites: [{ id: 'i', label: bad, email: `${bad}@x.ro`, requested: [], expires_at: '2026-12-23T10:00:00Z', expired: false }], pro: PRO({ full_name: bad, practice_name: bad }) }),
    card: CARD({ label: bad }),
  }));
  assert.doesNotMatch(html, /<img src=x/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/, 'the client note is shown as text');
  const cl = renderClient({ L: 'ro', state: 'ok', mine: MINE({ pro: PRO({ full_name: bad }), plan: { d1l: { ref: '9', label: bad, kcal: 1, protein: 1 } } }), ui: {}, now: NOW });
  assert.doesNotMatch(cl, /<img src=x/);
});

// ── consents, as the professional's page shows them ─────────────────────────
test('consents: what was not shared shows no form and no data, and says so', () => {
  const c = CARD({ requested: ALL, consents: ['adherence'], targets: undefined, diets: undefined, feedback: undefined, weeks: CARD().weeks });
  const html = renderPro(proModel('ro', { card: c }));
  assert.doesNotMatch(html, /id="pd-kcal"/, 'no target form without the targets consent');
  assert.doesNotMatch(html, /data-pd-diet=/, 'no restrictions form without that consent');
  assert.doesNotMatch(html, /class="pd-fb"/, 'no feedback list without that consent');
  assert.ok(html.includes(pdT('ro', 'needConsent', { name: 'Radu T.' })));
  assert.match(html, /data-pd-act="generate"[^>]*disabled/, 'no plan generation without targets');
  // the panel: yes / no / not asked / later
  const p = renderPro(proModel('ro', { card: CARD({ requested: ['targets', 'feedback'], consents: ['targets'] }) }));
  assert.match(p, /class="pd-yes"><span>Ținte de kcal și proteine<\/span><b>da<\/b>/);
  assert.match(p, /class="pd-no"><span>Feedback pe mese<\/span><b>nu<\/b>/);
  assert.match(p, /class="pd-notAsked"><span>Mese gătite \(aderență\)<\/span><b>necerut<\/b>/);
  assert.match(p, /class="pd-later"><span>Greutate și progres<\/span><b>mai târziu<\/b>/);
  assert.match(p, /jurnalizată și o vede și el/);
  // the table
  const t = renderPro(proModel('ro', { home: HOME({ clients: [CLIENT({ consents: [], targets: undefined, adherence: undefined })] }), card: null }));
  assert.equal((t.match(/nepartajat/g) || []).length, 2, 'targets and adherence: "not shared"');
});

test('the plan: status, week choice, publishing only what changed, confirm before replacing', () => {
  assert.equal(planStatus({ meals: {}, published_at: null }), 'none');
  assert.equal(planStatus({ meals: MEALS, published_at: null }), 'draft');
  assert.equal(planStatus({ meals: MEALS, published_at: 'x', plan: { changed: false } }), 'published');
  assert.equal(planStatus({ meals: MEALS, published_at: 'x', plan: { changed: true } }), 'changed');
  const pub = renderPro(proModel('ro'));
  assert.match(pub, /data-pd-act="publish"[^>]*disabled/, 'nothing new to publish');
  assert.match(pub, /data-pd-week="2026-12-14"|data-week="2026-12-14"[^>]*aria-pressed="true"/);
  assert.match(pub, /data-week="2026-12-21"/, 'next week can be prepared');
  const changed = renderPro(proModel('ro', { card: CARD({ plan: { has_draft: true, published_at: 'x', changed: true } }) }));
  assert.doesNotMatch(changed, /data-pd-act="publish"[^>]*disabled/);
  assert.match(changed, /modificări nepublicate/);
  const ask = renderPro(proModel('ro', { ui: { confirm: 'regen' } }));
  assert.match(ask, /role="alertdialog"/);
  assert.match(ask, /data-pd-act="generate" data-sure="1"/);
  const end = renderPro(proModel('ro', { ui: { confirm: 'end' } }));
  assert.match(end, /Încheiești colaborarea cu Radu T\.\?/);
  assert.match(end, /data-pd-act="end" data-sure="1"/);
  const short = renderPro(proModel('ro', { ui: { gen: { id: CLIENT().id, pool: 0, empty: 14 } } }));
  assert.match(short, /Rețete care respectă restricțiile: 0\. Mese rămase goale: 14\. Restricțiile nu se relaxează niciodată\./);
});

test('CA-4.7: the generator aims each day at its own target (training vs rest) and never relaxes a restriction', () => {
  const targets = { kcal: 2000, protein: 120, rest_kcal: 1200, rest_protein: 80 };
  const g = generatePlan(PACK_RO, { targets, diets: [], dayTypes: 'TRTRTRR' }, r => r.name.ro);
  assert.equal(g.empty, 0);
  const k = d => dayTotals(g.meals, d).kcal;
  const train = [1, 3, 5].map(k), rest = [2, 4, 6, 7].map(k);
  assert.ok(Math.min(...train) > Math.max(...rest), `training days (${train}) above rest days (${rest})`);
  assert.equal(new Set(Object.values(g.meals).map(x => x.ref)).size, 14, 'every recipe once a week');
  const veg = generatePlan(PACK_RO, { targets, diets: ['vegetarian'] }, r => r.name.ro);
  const byId = new Map(PACK_RO.map(r => [String(r.id), r]));
  for (const x of Object.values(veg.meals)) assert.ok((byId.get(x.ref).tags || []).includes('vegetarian'), `${x.label} is vegetarian`);
  assert.equal(veg.empty + Object.keys(veg.meals).length, 14);
  // the day types come from the training days only when the client shares them
  assert.equal(cardDayTypes(CARD({ consents: ['training_days'], training_days: [1, 3, 5] })), 'TRTRTRR');
  assert.equal(cardDayTypes(CARD({ consents: [], training_days: [1, 3, 5] })), null);
});

test('adherence and the dashboard figures', () => {
  const st = homeStats(HOME({ clients: [CLIENT(), CLIENT({ id: 'b', label: 'B', consents: ['targets'], adherence: undefined, feedback_new: undefined })] }), NOW);
  assert.equal(st.active, 2);
  assert.equal(st.pending, 1);
  assert.equal(st.cookedPct, 71, 'last week 10 of 14, only from who shares');
  assert.equal(st.sharing, 1);
  const html = renderPro(proModel('ro'));
  assert.match(html, /<b>86%<\/b>/, '4 weeks: 12/14');
  assert.match(html, /în curs/, 'the running week is labelled');
  assert.match(html, /fără plan/, 'a week with nothing planned');
  // the trainer's follow-up: published plan, not opened for 4+ days
  const tr = renderPro(proModel('ro', { home: HOME({ pro: PRO({ profession: 'trainer' }), clients: [CLIENT({ seen_at: '2026-12-12T09:00:00Z' })] }), card: null }));
  assert.match(tr, /Radu T\. a deschis planul ultima dată/);
});

// ── Q8: the verification says exactly what was checked ──────────────────────
test('Q8: the profile card states the manual check, its date and the documents, nothing generic', () => {
  for (const L of LANGS) {
    const own = proCardHtml(L, PRO(), { reverifyBy: '2027-12-08T00:00:00Z', own: true });
    assert.ok(own.includes(pdT(L, 'verifiedLine', { date: new Date('2026-12-08T10:00:00Z').toLocaleDateString(L === 'en' ? 'en' : L, { day: 'numeric', month: 'long', year: 'numeric' }), n: 1 })) || own.includes('✓'), `${L}: verification line`);
    assert.match(own, /D-1234/);
  }
  const ro = proCardHtml('ro', PRO(), { reverifyBy: '2027-12-08T00:00:00Z', own: true });
  assert.match(ro, /Verificare manuală pe 8 decembrie 2026\. Documente încărcate: 1\. Declarație pe propria răspundere: da\./);
  assert.match(ro, /Următoarea reverificare: 8 decembrie 2027\./);
  for (const word of [/registru(l)? public/i, /certificat/i, /garant/i, /licențiat/i, /acreditat/i, /autorizat/i]) assert.doesNotMatch(ro, word);
  for (const word of [/public regist/i, /certified/i, /guarantee/i, /licensed/i, /accredited/i]) assert.doesNotMatch(proCardHtml('en', PRO(), { own: true }), word);
  // a lapsed verification is said plainly on both sides
  assert.match(proCardHtml('ro', PRO({ still_verified: false }), { own: true }), /nu mai este verificat acum/);
  assert.match(proCardHtml('ro', PRO({ still_verified: false })), /Profilul acestui specialist nu mai este verificat acum/);
});

test('card: an expired profile does not present its in-date occupations as verified (Preview, 22.12)', () => {
  const occ = { occupation: 'personal_trainer', domain: 'sport', title_kind: 'commercial', specializations: [], country: 'RO', tier: 'sport', practice_right: 'not_applicable' };
  const ok = PRO({ still_verified: true, occupations: [occ] });
  assert.match(proCardHtml('ro', ok), /Antrenor personal/);
  for (const L of ['ro', 'en', 'ar']) {
    const lapsed = PRO({ still_verified: false, occupations: [occ], allows: [] });
    const html = proCardHtml(L, lapsed);
    assert.doesNotMatch(html, /pd-occs/, L + ': no "verified occupations" list');
    assert.doesNotMatch(html, /Antrenor personal|Personal trainer/, L + ': no occupation title');
    assert.doesNotMatch(html, /Dietetician|Dietitian/, L + ': no profession either');
  }
  // the client page heading follows the same rule
  const x = { id: '00000000-0000-4000-8000-000000000001', pro: PRO({ still_verified: false, occupations: [occ], allows: [] }) };
  assert.equal(practiceLabel('ro', x.pro), '');
  assert.equal(practiceLabel('ro', { ...x.pro, still_verified: true }), 'Antrenor personal');
});

// ── the client's page ───────────────────────────────────────────────────────
test('client: the invitation asks with nothing ticked, and only a signed-in client can accept', () => {
  const pv = { status: 'ok', pro: PRO(), requested: ALL };
  const signedIn = renderClient({ L: 'ro', state: 'invite', preview: pv, ui: {}, account: ACC({ profile: { kind: 'premium' } }) });
  assert.equal((signedIn.match(/data-pc-grant=/g) || []).length, 4);
  assert.doesNotMatch(signedIn, /data-pc-grant="[a-z_]+" checked/, 'no category ticked by default');
  assert.match(signedIn, /data-pc-act="accept"/);
  assert.match(signedIn, /Verificare manuală pe 8 decembrie 2026/);
  const out = renderClient({ L: 'ro', state: 'invite', preview: pv, ui: {}, account: null });
  assert.match(out, /data-pc-grant="targets" disabled/);
  assert.doesNotMatch(out, /data-pc-act="accept"/);
  assert.match(out, /class="pd-signin"/);
  for (const [st, txt] of [['used', /deja folosită/], ['expired', /a expirat/], ['unknown', /nu e valid/]]) {
    assert.match(renderClient({ L: 'ro', state: 'invite', preview: { status: st }, ui: {}, account: null }), txt);
  }
});

test('client: consents can be given and withdrawn, marks only from the meal\'s day, access log, leaving', () => {
  const html = renderClient({ L: 'ro', state: 'ok', mine: MINE(), ui: {}, now: NOW, corpus: [] });
  assert.match(html, /data-pc-act="consent" data-id="[^"]+" data-cat="targets" data-on="1"/);
  assert.match(html, /data-pc-act="consent" data-id="[^"]+" data-cat="adherence" data-on="0"/);
  assert.match(html, /Greutate și progres: mai târziu/);
  assert.match(html, /Ți-a deschis fișa/);
  assert.match(html, /Ți-a văzut rândul în lista clienților/);
  assert.match(html, /data-pc-act="leave"/);
  assert.match(html, /✓ Am gătit-o · ★★★★★/);
  // Friday 18.12: Monday's meals can be marked, a plan for next week cannot yet
  assert.match(html, /data-pc-act="unmark" data-id="[^"]+" data-slot="d1l"/);
  const next = renderClient({ L: 'ro', state: 'ok', mine: MINE({ week: '2026-12-21' }), ui: {}, now: NOW });
  assert.doesNotMatch(next, /data-pc-act="mark-open"/);
  // the form: stars and "would recommend" only for a cooked meal
  const f1 = renderClient({ L: 'ro', state: 'ok', mine: MINE(), ui: { mark: { id: CLIENT().id, slot: 'd1c', status: 'cooked' } }, now: NOW });
  assert.match(f1, /name="pc-stars"/);
  const f2 = renderClient({ L: 'ro', state: 'ok', mine: MINE(), ui: { mark: { id: CLIENT().id, slot: 'd1c', status: 'skipped' } }, now: NOW });
  assert.doesNotMatch(f2, /name="pc-stars"/);
  // nothing shared that carries marks: the client is told
  const quiet = renderClient({ L: 'ro', state: 'ok', mine: MINE({ consents: [] }), ui: {}, now: NOW });
  assert.match(quiet, /Marcajele tale ajung la Maria Popescu doar dacă partajezi feedbackul sau aderența\./);
  assert.match(renderClient({ L: 'ro', state: 'ok', mine: MINE(), ui: { confirm: `leave-${CLIENT().id}` }, now: NOW }), /Se șterg planurile, marcajele și acordurile/);
  // recipe names in the reader's language, by id
  assert.deepEqual(mealName({ ref: '7', label: 'Supă' }, [{ id: 7, name: { ro: 'Supă', ja: 'スープ', en: 'Soup' } }], 'ja').text, 'スープ');
  assert.equal(mealName({ ref: '8', label: 'Supă' }, [], 'ja').text, 'Supă', 'unknown id: the professional\'s label');
});

// ── entry points ────────────────────────────────────────────────────────────
test('entry points: the menu, the account box and /cont/ send a Pro to /cont/pro/ only when the Pro switch is on', () => {
  const ids = a => [...a.mine, ...a.site, ...a.acct, a.out].map(x => x.id);
  const pro = menuItems({ L: 'de', account: ACC() });
  assert.equal(pro.mine.find(x => x.id === 'dashboard').href, '/cont/pro/?lang=de');
  assert.equal(pro.mine.find(x => x.id === 'dashboard').label, 'Arbeits-Dashboard');
  assert.ok(!ids(pro).includes('specialist'), 'a Pro has no "my specialist" item');
  const proOff = menuItems({ L: 'de', account: ACC({ features: { pro: false } }) });
  assert.equal(proOff.mine.find(x => x.id === 'dashboard').href, '/cont/?lang=de');
  const user = menuItems({ L: 'ro', account: ACC({ profile: { kind: 'premium' } }), current: 'specialist' });
  assert.equal(user.mine.find(x => x.id === 'specialist').href, '/cont/specialist/?lang=ro');
  assert.equal(user.mine.find(x => x.current)?.id, 'specialist');
  assert.ok(!ids(menuItems({ L: 'ro', account: ACC({ profile: { kind: 'premium' }, features: { pro: false } }) })).includes('specialist'));
  // the account box
  const box = renderDialog({ screen: 'dashboard-dietitian' }, ACC({ next: { screen: 'dashboard-dietitian' } }), 'ro');
  assert.match(box, /href="\/cont\/pro\/\?lang=ro"/);
  assert.doesNotMatch(box, /pachetul următor/);
  const pending = renderDialog({ screen: 'pro-pending' }, ACC({ next: { screen: 'pro-pending' } }), 'ro');
  assert.doesNotMatch(pending, /pachetul următor/);
  // /cont/
  const dash = renderPage({ L: 'it', state: 'pro', account: ACC() });
  assert.match(dash, /href="\/cont\/pro\/\?lang=it"/);
  assert.match(dash, /Pannello di lavoro/);
});

test('the pages are unlisted and safe: noindex, no referrer, module script only, not in the sitemap', () => {
  for (const [p, js] of [['public/cont/pro/index.html', 'pro-dash.js'], ['public/cont/specialist/index.html', 'pro-client.js']]) {
    const html = read(p);
    assert.match(html, /<meta name="robots" content="noindex,nofollow">/);
    assert.match(html, /<meta name="referrer" content="no-referrer">/);
    assert.match(html, new RegExp(`<script type="module" src="/js/${js.replace('.', '\\.')}"></script>`));
    assert.doesNotMatch(html, /<script>(?!\s*<\/script>)/, 'no inline script');
    assert.match(html, /\/css\/pro-dash\.css/);
  }
  if (fs.existsSync(new URL('public/sitemap.xml', ROOT))) assert.doesNotMatch(read('public/sitemap.xml'), /\/cont\/(pro|specialist)\//);
  // the planner itself never loads the dashboards' texts
  assert.doesNotMatch(read('public/js/app.js'), /pro-dash/);
  assert.doesNotMatch(read('public/js/account.js'), /pro-dash-strings/);
});
