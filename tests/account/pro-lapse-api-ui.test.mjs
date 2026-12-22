// D-PRO-9 (V3-P3) — the API and the pages, from end to end: the unchanged
// handler api/pro-clients.js (createHandler, as tests/account/pro-clients-api.test.mjs)
// against the staged migrations V3-C1 → F3 → P2 → P3 on in-memory PostgreSQL, and the client page /
// professional workspace rendering, in the 14 languages. Synthetic people only.
// No network.
//   node --test tests/account/pro-lapse-api-ui.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { proDb, addPro, addUser, pgDeps } from './helpers/household-pg.mjs';
import { weekOf, addWeeks } from '../../public/js/household-core.js';
import { occT } from '../../public/js/pro-occupations-strings.js';
import { pdT } from '../../public/js/pro-dash-strings.js';
import { renderPro, fmtDate } from '../../public/js/pro-dash.js';
import { renderClient } from '../../public/js/pro-client.js';
import { recipes as PACK } from '../../public/js/recipe-packs/ro.js';

process.env.MP_FEATURES = 'accounts,pro,occupations';
const { createHandler } = await import('../../api/pro-clients.js');
let H;

const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const DAY = 864e5;
const quiet = async fn => { const e = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = e; } };
async function call(token, method = 'GET', body, query = {}) {
  const res = { statusCode: 200, headers: {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, setHeader(k, v) { this.headers[k] = v; } };
  await quiet(() => H({ method, body, query, headers: { 'x-forwarded-for': '10.0.0.7', ...(token ? { authorization: `Bearer ${token}` } : {}) } }, res));
  return { status: res.statusCode, body: res.body };
}
const ok = r => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const refused = (r, status, error) => assert.deepEqual([r.status, r.body?.error], [status, error]);
const paidUntil = (db, ms) => db.query(`update public.tokens set expires_at = $1 where email = 'maria@example.org' and tier = 'pro'`, [ms]);

async function setup() {
  const db = await proDb({ identity: true });   // the target schema: V3-P2 + V3-P3 + V3-P3B
  const MA = await addPro(db, 'maria@example.org', { paidUntil: Date.now() + 30 * DAY });
  await db.query(`insert into public.pro_legacy_a1 (user_id) values ($1)`, [MA]);
  const RA = await addUser(db, 'radu@example.org');
  const pro = 'tok-ma', client = 'tok-ra';
  H = createHandler(pgDeps(db, new Map([[pro, MA], [client, RA]])));
  const inv = ok(await call(pro, 'POST', { action: 'invite', email: 'radu@example.org', label: 'Radu T.', requested: ['targets', 'restrictions', 'feedback', 'adherence'] }));
  const id = ok(await call(client, 'POST', { action: 'accept', token: inv.token, granted: ['targets', 'feedback', 'adherence'] })).result;
  const week = weekOf(new Date()), last = addWeeks(week, -1);
  ok(await call(pro, 'POST', { action: 'save_plan', id, week: last, meals: { d1l: { ref: '12', label: 'Ciorbă', kcal: 420, protein: 28 } } }));
  ok(await call(pro, 'POST', { action: 'publish', id, week: last }));
  return { db, pro, client, id, week, last };
}

test('API: the professional is stopped by the database the moment the paid access ends; the client keeps every right', async () => {
  const { db, pro, client, id, week, last } = await setup();
  assert.equal(ok(await call(pro, 'GET', undefined, { view: 'home', week })).clients.length, 1);
  await paidUntil(db, Date.now() - 1000);                                   // canceled now (the webhook writes "now")
  for (const q of [{ view: 'home', week }, { view: 'client', id, week }]) refused(await call(pro, 'GET', undefined, q), 403, 'pro_inactive');
  refused(await call(pro, 'POST', { action: 'targets', id, kcal: 1500, protein: 90 }), 403, 'pro_inactive');
  refused(await call(pro, 'POST', { action: 'invite', email: 'ana@example.org', label: 'Ana', requested: ['feedback'] }), 403, 'pro_inactive');
  const lp = ok(await call(pro, 'GET', undefined, { view: 'lapse' }));
  assert.deepEqual([lp.active, lp.suspended, lp.closed], [false, 1, 0]);
  assert.ok(lp.closes_at && !/radu|Radu/.test(JSON.stringify(lp)), 'counts and a date, no client data');
  const mine = ok(await call(client, 'GET', undefined, { view: 'mine', week: last })).pros[0];
  assert.deepEqual([mine.state, mine.plan.d1l.label], ['suspended', 'Ciorbă']);
  ok(await call(client, 'POST', { action: 'consent', id, category: 'targets', granted: false }));
  ok(await call(client, 'POST', { action: 'consent', id, category: 'targets', granted: true }));
  ok(await call(client, 'POST', { action: 'mark', id, week: last, slot: 'd1l', status: 'cooked', stars: 4 }));
  refused(await call(client, 'GET', undefined, { view: 'lapse' }), 403, 'not_pro');
  assert.equal((await call(null, 'GET', undefined, { view: 'lapse' })).status, 401, 'no session, no answer');
});

test('API: after 60 days the client gets "link_closed" for new consents and marks, keeps withdraw / unmark / leave; the professional never sees it again', async () => {
  const { db, pro, client, id, week, last } = await setup();
  ok(await call(client, 'POST', { action: 'mark', id, week: last, slot: 'd1l', status: 'cooked', stars: 5 }));
  await paidUntil(db, Date.now() - 61 * DAY);
  assert.equal(ok(await call(client, 'GET', undefined, { view: 'mine', week })).pros[0].state, 'closed');
  refused(await call(client, 'POST', { action: 'consent', id, category: 'restrictions', granted: true }), 409, 'link_closed');
  refused(await call(client, 'POST', { action: 'mark', id, week: last, slot: 'd1l', status: 'skipped' }), 409, 'link_closed');
  ok(await call(client, 'POST', { action: 'consent', id, category: 'feedback', granted: false }));
  ok(await call(client, 'POST', { action: 'unmark', id, week: last, slot: 'd1l' }));
  await db.query(`insert into public.tokens (email, expires_at, tier, user_id) values ('maria@example.org', $1, 'pro', (select id from auth.users where email = 'maria@example.org'))`, [Date.now() + 30 * DAY]);   // pays again
  const home = ok(await call(pro, 'GET', undefined, { view: 'home', week }));
  assert.deepEqual([home.clients.length, home.closed], [0, 1]);
  refused(await call(pro, 'GET', undefined, { view: 'client', id, week }), 404, 'not_found');
  refused(await call(pro, 'POST', { action: 'end', id }), 404, 'not_found');
  ok(await call(client, 'POST', { action: 'leave', id }));
  assert.equal(ok(await call(client, 'GET', undefined, { view: 'mine', week })).pros.length, 0);
});

// V3-P3B (D-PRO-9 4A, owner 22.12.2026): the professional deletes the account
test('API: the professional deletes the account → the client still reads and ends it; the old session reaches nothing', async () => {
  const { db, pro, client, id, week, last } = await setup();
  ok(await call(client, 'POST', { action: 'mark', id, week: last, slot: 'd1l', status: 'cooked', stars: 5 }));
  await db.query(`delete from auth.users where email = 'maria@example.org'`);   // api/delete-my-data.js → Supabase Auth
  const mine = ok(await call(client, 'GET', undefined, { view: 'mine', week: last })).pros[0];
  assert.deepEqual([mine.state, mine.closed_reason, mine.pro, mine.consents.length, mine.plan.d1l.label, mine.marks.length],
                   ['closed', 'pro_deleted', null, 0, 'Ciorbă', 1]);
  // a session issued before the deletion (still in the token map) reaches nothing
  for (const q of [{ view: 'home', week }, { view: 'client', id, week }, { view: 'lapse' }]) assert.equal((await call(pro, 'GET', undefined, q)).status, 403, JSON.stringify(q));
  refused(await call(client, 'POST', { action: 'consent', id, category: 'targets', granted: true }), 409, 'link_closed');
  ok(await call(client, 'POST', { action: 'unmark', id, week: last, slot: 'd1l' }));
  ok(await call(client, 'POST', { action: 'leave', id }));
  assert.equal(ok(await call(client, 'GET', undefined, { view: 'mine', week })).pros.length, 0);
});

// ── the pages ───────────────────────────────────────────────────────────────
const clean = (h, at) => { assert.doesNotMatch(h, /undefined|\[object|NaN|>null</, at); assert.doesNotMatch(h, /\{\w+\}/, at); };
const ID = '00000000-0000-4000-8000-0000000000d9';
const PRO = { full_name: 'Maria <b>Test</b>', profession: 'dietitian', status: 'verified', verified_at: '2026-12-08T10:00:00Z', still_verified: true, documents: 1, occupations: [], allows: ['feedback', 'adherence'] };
const clientModel = (L, extra) => ({ L, state: 'ok', now: new Date('2026-12-18T12:00:00'), corpus: PACK, ui: {}, account: { email: 'c@example.org', profile: { kind: 'premium' }, features: { pro: true } }, week: {}, weeks: {},
  mine: { week: '2026-12-14', pros: [{ id: ID, accepted_at: '2026-10-01T10:00:00Z', pro: PRO, requested: ['feedback', 'adherence'], consents: [{ category: 'feedback' }], diets: [], training_days: [], week: '2026-12-14',
    plan: { d1l: { ref: '12', label: 'Ciorbă', kcal: 420, protein: 28 } }, published_at: '2026-12-13T10:00:00Z', weeks_published: ['2026-12-14'], marks: [], access: [], ...extra }] } });

test('client page, 14 languages: a professional who deleted the account — no card, the reason and date, read/export/withdraw/leave stay', () => {
  for (const L of LANGS) {
    const g = renderClient(clientModel(L, { state: 'closed', closed_at: '2026-12-20T10:00:00Z', closed_reason: 'pro_deleted', pro: null, consents: [] })); clean(g, L);
    assert.ok(g.includes(occT(L, 'proGoneTitle')), `${L}: title`);
    assert.ok(g.includes(occT(L, 'proGoneText', { date: fmtDate('2026-12-20T10:00:00Z', L) })), `${L}: text with the date`);
    assert.ok(g.includes(occT(L, 'proGoneName')), `${L}: heading names no one`);
    assert.doesNotMatch(g, /Maria/, `${L}: nothing of the deleted professional`);
    assert.ok(!g.includes(occT(L, 'lapseClosedTitle')), `${L}: not the lapse message`);
    assert.doesNotMatch(g, /data-pc-act="mark-open"/, `${L}: no new marks`);
    assert.match(g, /data-pc-act="leave"/, `${L}: the client can end it (deletes the data)`);
    assert.match(g, /class="pd-days-list"/, `${L}: the published plan stays readable`);
    assert.ok(!g.includes(pdT(L, 'cNoPlan')), `${L}: the plan is shown, not "no plan"`);
  }
});

test('client page, 14 languages: active shows nothing new; suspended shows the closing date; closed shows the date, no new marks or consents, withdraw and leave stay', () => {
  for (const L of LANGS) {
    const a = renderClient(clientModel(L, { state: 'active' })); clean(a, L);
    assert.doesNotMatch(a, /pc-susp/);
    assert.match(a, /data-pc-act="mark-open"/, `${L}: marks offered while active`);
    const s = renderClient(clientModel(L, { state: 'suspended', closes_at: '2027-02-15T10:00:00Z' })); clean(s, L);
    assert.ok(s.includes(occT(L, 'suspTitle')), L);
    assert.ok(s.includes(fmtDate('2027-02-15T10:00:00Z', L)), `${L}: the closing date is shown`);
    assert.match(s, /data-pc-act="mark-open"/, `${L}: the client may still mark while suspended`);
    const c = renderClient(clientModel(L, { state: 'closed', closed_at: '2026-12-01T10:00:00Z' })); clean(c, L);
    assert.ok(c.includes(occT(L, 'lapseClosedTitle')) && c.includes(fmtDate('2026-12-01T10:00:00Z', L)), L);
    assert.doesNotMatch(c, /data-pc-act="mark-open"/, `${L}: no new marks on a closed collaboration`);
    assert.doesNotMatch(c, /data-cat="adherence" data-on="0"/, `${L}: no new consent on a closed collaboration`);
    assert.match(c, /data-cat="feedback" data-on="1"/, `${L}: withdrawing stays`);
    assert.match(c, /data-pc-act="leave"/, `${L}: leaving stays`);
    assert.ok(!c.includes('<b>Test</b>'), `${L}: the professional's name is escaped`);
  }
});

test('professional workspace, 14 languages: the lapse screen says what is suspended until when and what closed; the home notes closed ones', () => {
  const base = L => ({ L, state: 'pro_inactive', now: new Date('2026-12-18T12:00:00'), ui: {}, account: { email: 'p@example.org', profile: { kind: 'pro' }, features: { pro: true } } });
  for (const L of LANGS) {
    const h = renderPro({ ...base(L), lapse: { active: false, paid_until: '2026-12-10T10:00:00Z', closes_at: '2027-02-08T10:00:00Z', suspended: 3, closed: 1 } }); clean(h, L);
    assert.ok(h.includes(occT(L, 'lapseProLead')) && h.includes(occT(L, 'lapseProSusp', { n: 3, date: fmtDate('2027-02-08T10:00:00Z', L) })) && h.includes(occT(L, 'lapseProClosed', { n: 1 })), L);
    assert.match(h, /acct=edit#access-card/);
    const none = renderPro({ ...base(L), lapse: { active: false, paid_until: null, closes_at: null, suspended: 0, closed: 0 } }); clean(none, L);
    assert.ok(none.includes(occT(L, 'lapseProLead')) && !none.includes(occT(L, 'lapseProSusp', { n: 0, date: '' }).slice(0, 12)), L);
    const fallback = renderPro(base(L)); clean(fallback, L);        // the lapse call failed: the old message, nothing invented
    assert.ok(!fallback.includes(occT(L, 'lapseProLead')), L);
  }
});
