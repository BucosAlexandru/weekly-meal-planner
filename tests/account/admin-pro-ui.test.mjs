// V3 — the owner's Pro verification page (public/admin/pro/, public/js/admin-pro-page.js).
// Offline: fetch, storage and confirm are fakes.
//   node --test tests/account/admin-pro-ui.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ADMIN_STRINGS } from '../../public/js/admin-pro-strings.js';
import { pageHtml, cardHtml, createPanel, t, TABS } from '../../public/js/admin-pro-page.js';

const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const A = '11111111-1111-4111-8111-111111111111';
const ITEM = { user_id: A, email: 'pro@example.org', profession: 'dietitian', full_name: 'Ana Pop', registration_no: 'CDR-1', organization: 'CDR', city: 'Iași', practice_name: 'Cabinet', practice_lang: 'ro', client_count: '11-30', declaration_at: '2026-12-10T10:00:00Z', updated_at: '2026-12-11T10:00:00Z', status: 'pending', history: [] };

test('14 languages, same keys and placeholders as Romanian, nothing empty', () => {
  const keys = Object.keys(ADMIN_STRINGS.ro);
  const ph = s => (s.match(/\{\w+\}/g) || []).sort().join(',');
  assert.deepEqual(Object.keys(ADMIN_STRINGS).sort(), [...LANGS].sort());
  for (const l of LANGS) for (const k of keys) {
    assert.ok(ADMIN_STRINGS[l][k]?.trim(), `${l}.${k}`);
    assert.equal(ph(ADMIN_STRINGS[l][k]), ph(ADMIN_STRINGS.ro[k]), `${l}.${k} placeholders`);
  }
});

test('page is unlisted: noindex, no referrer, not in the sitemap, not linked from the homepages', () => {
  const html = fs.readFileSync(new URL('../../public/admin/pro/index.html', import.meta.url), 'utf8');
  assert.match(html, /<meta name="robots" content="noindex,nofollow">/);
  assert.match(html, /<meta name="referrer" content="no-referrer">/);
  assert.doesNotMatch(fs.readFileSync(new URL('../../public/sitemap.xml', import.meta.url), 'utf8'), /\/admin\//);
  for (const l of ['ro', 'en']) assert.doesNotMatch(fs.readFileSync(new URL(`../../public/${l}/index.html`, import.meta.url), 'utf8'), /\/admin\/pro/);
});

test('cards: actions per tab, every server value escaped, in every language', () => {
  const evil = '"><img src=x onerror=alert(1)>';
  for (const l of LANGS) {
    const p = cardHtml({ ...ITEM, full_name: evil, city: evil, history: [{ action: 'reject', reason: evil, admin_email: evil, created_at: '2026-12-01' }] }, 'pending', l);
    assert.doesNotMatch(p, /<img/);
    assert.match(p, /data-ap-act="verify"/); assert.match(p, /data-ap-form="reject"/); assert.doesNotMatch(p, /data-ap-form="revoke"/);
    const v = cardHtml({ ...ITEM, status: 'verified', verified_by: 'owner@example.org', verified_at: '2026-12-12', reverify_by: '2027-12-12' }, 'verified', l);
    assert.doesNotMatch(v, /data-ap-act="verify"/); assert.match(v, /data-ap-form="revoke"/);
    const r = cardHtml({ ...ITEM, status: 'rejected', rejection_reason: 'Illegible' }, 'rejected', l);
    assert.doesNotMatch(r, /data-ap-act="verify"|data-ap-form=/); assert.match(r, /Illegible/);
    assert.doesNotMatch(p + v + r, /undefined|\{\w+\}/);
  }
});

test('page states render in every language; RTL handled by the mount', () => {
  for (const l of LANGS) for (const s of [{ view: 'email' }, { view: 'code', email: 'a@b.co' }, { view: 'denied' }, { view: 'list', tab: 'pending', items: [ITEM] }, { view: 'list', tab: 'draft', items: [] }]) {
    const h = pageHtml({ items: [], ...s }, l);
    assert.doesNotMatch(h, /undefined|\{\w+\}/, `${l} ${s.view}`);
  }
  assert.equal(TABS.length, 4);
});

function memoryStorage(init = {}) { const m = new Map(Object.entries(init)); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; }
function env(answers, { confirm = () => true, session = true } = {}) {
  const calls = []; const q = [...answers];
  const fetch = async (url, o) => { calls.push({ url, method: o.method, body: o.body ? JSON.parse(o.body) : undefined, auth: o.headers.Authorization || null }); const a = q.shift(); if (!a) throw new TypeError('offline'); return { status: a[0], json: async () => a[1] }; };
  const storage = memoryStorage(session ? { 'mp:acctSession': JSON.stringify({ access_token: 'at1', refresh_token: 'rt1' }) } : {});
  const asked = [];
  const panel = createPanel({ lang: 'ro', fetch, storage, confirm: m => { asked.push(m); return confirm(m); } });
  return { panel, calls, asked, storage };
}

test('non-owner: the server says 404 → "no access", nothing listed', async () => {
  const e = env([[404, { error: 'not_enabled' }], [400, {}]]);
  await e.panel.init();
  assert.equal(e.panel.state.view, 'denied');
  assert.equal(e.calls[0].url, '/api/admin-pro?status=pending'); assert.equal(e.calls[0].auth, 'Bearer at1');
});

test('owner: verify asks for confirmation first; cancel sends nothing', async () => {
  const e = env([[200, { items: [ITEM] }]], { confirm: () => false });
  await e.panel.init();
  await e.panel.decide('verify', A, '', 'Ana Pop');
  assert.equal(e.calls.length, 1, 'nothing sent after cancel');
  assert.match(e.asked[0], /Ana Pop/);
});

test('owner: verify → POST, list reloaded, "saved"', async () => {
  const e = env([[200, { items: [ITEM] }], [200, { ok: true, status: 'verified' }], [200, { items: [] }]]);
  await e.panel.init();
  await e.panel.decide('verify', A, '', 'Ana Pop');
  assert.deepEqual(e.calls[1].body, { action: 'verify', user_id: A });
  assert.equal(e.panel.state.msg.key, 'done'); assert.equal(e.panel.state.items.length, 0);
});

test('owner: reject needs a reason (kept on screen); 409 reloads and explains', async () => {
  const e = env([[200, { items: [ITEM] }], [409, { error: 'status_changed' }], [200, { items: [] }]]);
  await e.panel.init();
  await e.panel.decide('reject', A, 'no');
  assert.equal(e.calls.length, 1); assert.equal(e.panel.state.error, 'reasonShort');
  assert.match(cardHtml(ITEM, 'pending', 'ro', e.panel.state), /value="no"/, 'typed reason kept');
  await e.panel.decide('reject', A, '  Document illegible ');
  assert.deepEqual(e.calls[1].body, { action: 'reject', user_id: A, reason: 'Document illegible' });
  assert.equal(e.panel.state.msg.key, 'changed');
});

test('expired token: one refresh, then the call is retried', async () => {
  const e = env([[404, {}], [200, { session: { access_token: 'at2', refresh_token: 'rt2' } }], [200, { items: [ITEM] }]]);
  await e.panel.init();
  assert.deepEqual(e.calls.map(c => [c.url, c.auth]), [['/api/admin-pro?status=pending', 'Bearer at1'], ['/api/verify-access', null], ['/api/admin-pro?status=pending', 'Bearer at2']]);
  assert.equal(e.panel.state.items.length, 1);
});

test('sign-in from the panel uses the normal account code flow', async () => {
  const e = env([[200, { sent: true }], [200, { session: { access_token: 'at9', refresh_token: 'rt9' } }], [200, { items: [] }]], { session: false });
  await e.panel.init();
  await e.panel.request('Owner@Example.org');
  assert.deepEqual(e.calls[0].body, { step: 'request', email: 'owner@example.org', purpose: 'account', lang: 'ro' });
  await e.panel.confirm('123456');
  assert.equal(e.calls[2].auth, 'Bearer at9');
  assert.equal(t('xx', 'title'), ADMIN_STRINGS.en.title);
});

import { docsList } from '../../public/js/admin-pro-page.js';
test('owner panel: documents open only http(s) links, in a new tab without opener; names escaped', () => {
  const h = docsList([
    { name: '"><img src=x>', size: 2048, url: 'https://proj.supabase.co/storage/v1/object/sign/pro-documents/a.pdf?token=t' },
    { name: 'evil.pdf', size: 10, url: 'javascript:alert(1)' },
  ], 'ro');
  assert.doesNotMatch(h, /<img|javascript:/);
  assert.equal((h.match(/<a /g) || []).length, 1);
  assert.match(h, /target="_blank" rel="noopener noreferrer"/);
  for (const l of LANGS) assert.doesNotMatch(docsList([], l), /undefined|\{\w+\}/);
});
