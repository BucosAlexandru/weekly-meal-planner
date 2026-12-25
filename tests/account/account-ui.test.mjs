// V3 accounts — the browser side: public/js/account.js (box, dialog,
// controller), public/js/account-strings.js (14 languages), and the homepage
// switch in scripts/generate-content.mjs. Offline: fetch and storage are fakes.
//   node --test tests/account/account-ui.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ACCT_LANGS, ACCT_STRINGS, acctT } from '../../public/js/account-strings.js';
import {
  renderBox, renderDialog, boxSectionHtml, createAccount, answersFrom, checkAnswers, statusLine,
  ACCT_SESSION_KEY, PREMIUM_VISIBLE,
} from '../../public/js/account.js';

const ROOT = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, ROOT), 'utf8').split('\r\n').join('\n');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const tick = () => new Promise(r => setImmediate(r));

// ── strings ─────────────────────────────────────────────────────────────────
test('14 languages, every key, nothing empty, same placeholders as Romanian', () => {
  assert.deepEqual(ACCT_LANGS, LANGS);
  const keys = Object.keys(ACCT_STRINGS.ro);
  const ph = s => (s.match(/\{\w+\}/g) || []).sort().join(',');
  for (const l of LANGS) {
    assert.deepEqual(Object.keys(ACCT_STRINGS[l]).sort(), [...keys].sort(), `${l}: same keys`);
    for (const k of keys) {
      const s = ACCT_STRINGS[l][k];
      assert.ok(typeof s === 'string' && s.trim(), `${l}.${k} empty`);
      assert.equal(ph(s), ph(ACCT_STRINGS.ro[k]), `${l}.${k} placeholders`);
      assert.doesNotMatch(s, /[<>]/, `${l}.${k} no markup`);
    }
  }
  assert.equal(acctT('xx', 'title'), ACCT_STRINGS.en.title, 'unknown language → English');
  assert.equal(acctT('ro', 'stepOf', { n: 2, m: 4 }), 'Pasul 2 din 4');
});

test('Pro price is stated as an estimate (~10 €), never as a fixed charge, in every language', () => {
  for (const l of LANGS) {
    assert.match(ACCT_STRINGS[l].r5Lead, /10\s?€|€\s?10/, `${l}: r5Lead mentions 10 €`);
    assert.match(ACCT_STRINGS[l].payLead, /10\s?€|€\s?10/, `${l}: payLead mentions 10 €`);
  }
});

// ── markup ──────────────────────────────────────────────────────────────────
test('first paint for every language: #access-card with data-acct-root, lang/dir right', () => {
  for (const l of LANGS) {
    const h = boxSectionHtml(l);
    assert.equal((h.match(/id="access-card"/g) || []).length, 1);
    assert.match(h, /data-acct-root/);
    assert.match(h, new RegExp(`lang="${l}" dir="${l === 'ar' ? 'rtl' : 'ltr'}"`));
    assert.match(h, /data-acct-form="email"/);
    assert.ok(h.includes(ACCT_STRINGS[l].send));
    assert.doesNotMatch(h, /undefined|\{\w+\}/);
  }
});

test('everything coming from people or the server is escaped', () => {
  const evil = '"><img src=x onerror=alert(1)>';
  const box = renderBox({ view: 'in', account: { email: evil, profile: { display_name: evil, kind: 'premium' }, premium: {}, next: { screen: 'dashboard-user' } } }, 'en');
  assert.doesNotMatch(box, /<img/);
  const code = renderBox({ view: 'code', email: evil, code: evil, resendAt: 0 }, 'en');
  assert.doesNotMatch(code, /<img/);
  const dlg = renderDialog({ screen: 'dashboard-user' }, { profile: { kind: 'premium', display_name: evil, city: evil, for_whom: 'self' }, premium: { active: true } }, 'en');
  assert.doesNotMatch(dlg, /<img/);
  const rej = renderDialog({ screen: 'pro-rejected' }, { profile: { kind: 'pro' }, next: { screen: 'pro-rejected', reason: evil } }, 'en');
  assert.doesNotMatch(rej, /<img/);
});

test('every dialog screen renders in every language without gaps', () => {
  const acc = {
    profile: { kind: 'premium', for_whom: 'family', adults: 2, children: 1, goals: ['save', 'kids'], max_minutes: 30, weekly_budget: 400, budget_currency: 'RON', city: 'Iași', display_name: 'Ana' },
    pro: { profession: 'dietitian', full_name: 'Ana Pop' }, premium: { active: true, found: true, until: 1893456000000 }, features: { pro: true },
    next: { screen: 'pro-rejected', reason: 'x' },
  };
  const screens = [
    { screen: 'choose' },
    ...PREMIUM_VISIBLE.map(step => ({ screen: 'onboarding', kind: 'premium', step })),
    ...[1, 2, 3, 4, 5].map(step => ({ screen: 'onboarding', kind: 'pro', step })),
    ...['pro-pending', 'pro-rejected', 'pro-pay', 'pro-renew', 'renew', 'dashboard-user', 'dashboard-household', 'dashboard-dietitian', 'dashboard-trainer'].map(screen => ({ screen })),
  ];
  for (const l of LANGS) for (const d of screens) {
    const h = renderDialog(d, acc, l);
    assert.doesNotMatch(h, /undefined|NaN|\{\w+\}|>null</, `${l} ${JSON.stringify(d)}`);
    assert.match(h, /data-acct-act="close"/, 'every screen can be closed');
    assert.match(h, /id="acct-dlg-title"|class="pr-steps"/, 'every screen has a title');
  }
  // the Pro choice appears only when the pro switch is on
  assert.match(renderDialog({ screen: 'choose' }, acc, 'ro'), /data-kind="pro"/);
  assert.doesNotMatch(renderDialog({ screen: 'choose' }, { ...acc, features: { pro: false } }, 'ro'), /data-kind="pro"/);
  // allergies (art. 9) never appear while tier C3 is off
  for (const l of LANGS) assert.doesNotMatch(PREMIUM_VISIBLE.map(step => renderDialog({ screen: 'onboarding', kind: 'premium', step }, acc, l)).join(''), /allerg|alerg/i);
});

test('status line follows the account state', () => {
  assert.equal(statusLine({ premium: { found: false } }, 'ro'), ACCT_STRINGS.ro.free);
  assert.equal(statusLine({ premium: { active: true, found: true, until: null } }, 'ro'), ACCT_STRINGS.ro.premiumLife);
  assert.equal(statusLine({ premium: { active: false, found: true } }, 'ro'), ACCT_STRINGS.ro.premiumExpired);
  assert.equal(statusLine({ profile: { kind: 'pro' }, next: { screen: 'pro-pending' }, premium: {} }, 'ro'), ACCT_STRINGS.ro.proPending);
  // an expired Pro is not a "free account" (seen on Preview, 22.12.2026)
  for (const L of ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko']) {
    const line = statusLine({ profile: { kind: 'pro' }, next: { screen: 'pro-renew' }, premium: { found: false } }, L);
    assert.equal(line, ACCT_STRINGS[L].proRenewTitle, L);
    assert.notEqual(line, ACCT_STRINGS[L].free, L);
  }
});

// ── form → answers ──────────────────────────────────────────────────────────
const fd = obj => ({ get: k => (k in obj ? (Array.isArray(obj[k]) ? obj[k][0] : obj[k]) : null), getAll: k => [].concat(obj[k] ?? []) });
test('answersFrom + checkAnswers mirror the server rules', () => {
  assert.deepEqual(answersFrom('p1', fd({ for_whom: 'self', display_name: ' ' })), { step: 1, answers: { for_whom: 'self', display_name: null } });
  const fam = answersFrom('p1', fd({ for_whom: 'family', adults: '2', children: '1' }));
  assert.deepEqual(fam.answers, { for_whom: 'family', display_name: null, adults: 2, children: 1 });
  assert.equal(checkAnswers('p1', answersFrom('p1', fd({ for_whom: 'family', adults: '1', children: '0' }))), 'familyMin');
  assert.equal(checkAnswers('p2', answersFrom('p2', fd({ goals: [] }))), 'required');
  assert.equal(checkAnswers('p2', answersFrom('p2', fd({ goals: ['save', 'quick', 'kids'] }))), 'max2');
  assert.deepEqual(answersFrom('p4', fd({ max_minutes: '', weekly_budget: '', city: '' })).answers, { max_minutes: null, city: null, weekly_budget: null });
  assert.deepEqual(answersFrom('p4', fd({ max_minutes: '30', weekly_budget: '400', budget_currency: 'RON', city: 'Iași' })).answers, { max_minutes: 30, city: 'Iași', weekly_budget: 400, budget_currency: 'RON' });
  assert.equal(checkAnswers('r2', answersFrom('r2', fd({ full_name: 'Ana' })), { profession: 'dietitian' }), 'regRequired');
  assert.equal(checkAnswers('r2', answersFrom('r2', fd({ full_name: 'Ion' })), { profession: 'trainer' }), null);
  assert.equal(checkAnswers('r3', answersFrom('r3', fd({}))), 'required');
  assert.deepEqual(answersFrom('r3', fd({ declaration: '1' })).answers, { declaration: true });
});

// ── controller against a fake server ───────────────────────────────────────
function memoryStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), map: m };
}
function env({ answers = [], storage = memoryStorage(), lang = 'ro' } = {}) {
  const calls = []; const queue = [...answers]; const events = []; const draws = []; const dialogs = [];
  const fetch = async (url, opts) => {
    calls.push({ url, method: opts.method, body: typeof opts.body === 'string' ? JSON.parse(opts.body) : opts.body, auth: opts.headers.Authorization || null, lang: opts.headers['X-MP-Lang'] || null });
    const a = queue.shift();
    if (!a || a === 'offline') throw new TypeError('Failed to fetch');
    return { status: a[0], json: async () => a[1] };
  };
  const ctl = createAccount({ lang, fetch, storage, now: () => 1_800_000_000_000, ui: { render: s => draws.push(JSON.parse(JSON.stringify(s))), renderDialog: d => dialogs.push(d && { ...d }) },
    hooks: { onAccess: i => events.push(['access', i]), onSessionEnded: () => events.push(['ended']), onSignedIn: () => events.push(['in']), onRedirect: u => events.push(['redirect', u]) } });
  return { ctl, calls, events, draws, dialogs, storage, queue };
}
const SESSION = { access_token: 'at1', refresh_token: 'rt1', expires_at: 1 };
const ACC = (next, extra = {}) => ({ email: 'ana@example.org', profile: null, pro: null, premium: { active: false, found: false, until: null }, proAccess: { active: false, found: false }, features: { pro: true }, next, ...extra });

test('sign-in: bad email stays local; good email asks the server with purpose account and the page language', async () => {
  const e = env({ answers: [[200, { sent: true }]] });
  await e.ctl.request('nu-e-email');
  assert.equal(e.calls.length, 0); assert.equal(e.ctl.state.msg.key, 'badEmail');
  await e.ctl.request('  Ana@Example.org ');
  assert.deepEqual(e.calls[0].body, { step: 'request', email: 'ana@example.org', purpose: 'account', lang: 'ro' });
  assert.equal(e.calls[0].lang, 'ro');
  assert.equal(e.ctl.state.view, 'code');
});

test('sign-in: wrong code, then right code → session stored, account loaded, questionnaire opens', async () => {
  const e = env({ answers: [[200, { sent: true }], [400, { error: 'invalid_code' }], [200, { verified: true, session: SESSION }], [200, ACC({ screen: 'choose' })]] });
  await e.ctl.request('ana@example.org');
  await e.ctl.confirm('12');
  assert.equal(e.calls.length, 1, 'short code refused locally');
  await e.ctl.confirm('111111');
  assert.equal(e.ctl.state.msg.key, 'badCode');
  await e.ctl.confirm('123456');
  assert.equal(JSON.parse(e.storage.getItem(ACCT_SESSION_KEY)).access_token, 'at1');
  assert.equal(e.calls[3].url, '/api/account'); assert.equal(e.calls[3].auth, 'Bearer at1');
  assert.equal(e.ctl.state.view, 'in');
  assert.deepEqual(e.events, [['access', { active: false, email: 'ana@example.org' }], ['in']]);
  assert.equal(e.dialogs.at(-1).screen, 'choose');
});

test('an existing buyer is switched to Premium only by the server answer', async () => {
  const e = env({ storage: memoryStorage({ [ACCT_SESSION_KEY]: JSON.stringify(SESSION) }), answers: [[200, ACC({ screen: 'dashboard-user' }, { premium: { active: true, found: true, until: null } })]] });
  await e.ctl.init();
  assert.deepEqual(e.events, [['access', { active: true, email: 'ana@example.org' }]]);
});

test('expired access token: one refresh, then the call is retried with the new token', async () => {
  const e = env({ storage: memoryStorage({ [ACCT_SESSION_KEY]: JSON.stringify(SESSION) }),
    answers: [[401, { error: 'invalid_session' }], [200, { session: { access_token: 'at2', refresh_token: 'rt2' } }], [200, ACC({ screen: 'choose' })]] });
  await e.ctl.init();
  assert.deepEqual(e.calls.map(c => [c.url, c.auth]), [['/api/account', 'Bearer at1'], ['/api/verify-access', null], ['/api/account', 'Bearer at2']]);
  assert.equal(e.ctl.state.view, 'in');
});

test('refresh refused → signed out locally, storage cleared, nothing unlocked', async () => {
  const e = env({ storage: memoryStorage({ [ACCT_SESSION_KEY]: JSON.stringify(SESSION) }), answers: [[401, {}], [401, { error: 'invalid_session' }]] });
  await e.ctl.init();
  assert.equal(e.storage.getItem(ACCT_SESSION_KEY), null);
  assert.equal(e.ctl.state.view, 'email');
  assert.deepEqual(e.events, []);
});

test('Premium questionnaire walks 1 → 2 → 4 → 5; Back goes 4 → 2; server errors are shown', async () => {
  const e = env({ storage: memoryStorage({ [ACCT_SESSION_KEY]: JSON.stringify(SESSION) }), answers: [
    [200, ACC({ screen: 'choose' })],
    [200, ACC({ screen: 'onboarding', kind: 'premium', step: 1 }, { profile: { kind: 'premium' } })],
    [200, ACC({ screen: 'onboarding', kind: 'premium', step: 2 }, { profile: { kind: 'premium' } })],
    [400, { error: 'invalid_field' }],
    [200, ACC({ screen: 'onboarding', kind: 'premium', step: 4 }, { profile: { kind: 'premium' } })],
    [200, ACC({ screen: 'onboarding', kind: 'premium', step: 5 }, { profile: { kind: 'premium' } })],
  ] });
  await e.ctl.init(); e.ctl.openDialog();
  await e.ctl.start('premium');
  assert.equal(e.ctl.getDialog().step, 1);
  await e.ctl.save('p1', fd({ for_whom: 'self' }));
  assert.deepEqual(e.calls.at(-1).body, { action: 'save', step: 1, answers: { for_whom: 'self', display_name: null } });
  assert.equal(e.ctl.getDialog().step, 2);
  await e.ctl.save('p2', fd({ goals: ['save'] }));
  assert.equal(e.ctl.getDialog().error, 'required', 'server 400 shown, step kept');
  await e.ctl.save('p2', fd({ goals: ['save'] }));
  assert.equal(e.ctl.getDialog().step, 4);
  e.ctl.back(); assert.equal(e.ctl.getDialog().step, 2);
  e.ctl.back(); assert.equal(e.ctl.getDialog().step, 1);
  e.ctl.back(); assert.equal(e.ctl.getDialog().step, 1, 'no step before 1');
});

test('regression (found in the browser, 12.12): an error never wipes what the person ticked or typed', async () => {
  const e = env({ storage: memoryStorage({ [ACCT_SESSION_KEY]: JSON.stringify(SESSION) }), answers: [
    [200, ACC({ screen: 'onboarding', kind: 'premium', step: 2 }, { profile: { kind: 'premium', goals: [] } })],
    [400, { error: 'invalid_field' }],
  ] });
  await e.ctl.init(); e.ctl.openDialog();
  await e.ctl.save('p2', fd({ goals: ['save', 'quick', 'kids'] }));
  let h = renderDialog(e.ctl.getDialog(), e.ctl.state.account, 'ro');
  for (const g of ['save', 'quick', 'kids']) assert.match(h, new RegExp(`value="${g}" checked`), `${g} still ticked after the local error`);
  e.ctl.getDialog().step = 4;
  await e.ctl.save('p4', fd({ max_minutes: '30', weekly_budget: '400', budget_currency: 'EUR', city: 'Cluj' }));
  h = renderDialog(e.ctl.getDialog(), e.ctl.state.account, 'ro');
  assert.match(h, /value="Cluj"/); assert.match(h, /value="400"/); assert.match(h, /value="EUR" selected/);
  assert.equal(e.ctl.getDialog().error, 'required', 'server error shown');
});

test('a buyer finishing step 4 lands on the dashboard the server returns, not on payment', async () => {
  const e = env({ storage: memoryStorage({ [ACCT_SESSION_KEY]: JSON.stringify(SESSION) }), answers: [
    [200, ACC({ screen: 'onboarding', kind: 'premium', step: 4 }, { profile: { kind: 'premium' } })],
    [200, ACC({ screen: 'dashboard-household' }, { profile: { kind: 'premium', onboarding_done: true }, premium: { active: true, found: true } })],
  ] });
  await e.ctl.init(); e.ctl.openDialog();
  await e.ctl.save('p4', fd({}));
  assert.equal(e.ctl.getDialog().screen, 'dashboard-household');
});

test('Pro: 1 → 2 (dietitian needs a registration number, checked before sending) → 3 → 4 → submit', async () => {
  const proAcc = (next, pro = {}) => ACC(next, { profile: { kind: 'pro' }, pro: { status: 'draft', ...pro } });
  const e = env({ storage: memoryStorage({ [ACCT_SESSION_KEY]: JSON.stringify(SESSION) }), answers: [
    [200, proAcc({ screen: 'onboarding', kind: 'pro', step: 1 })],
    [200, proAcc({ screen: 'onboarding', kind: 'pro', step: 2 }, { profession: 'dietitian' })],
    [200, proAcc({ screen: 'onboarding', kind: 'pro', step: 3 }, { profession: 'dietitian' })],
    [200, proAcc({ screen: 'onboarding', kind: 'pro', step: 4 }, { profession: 'dietitian' })],
    [200, proAcc({ screen: 'onboarding', kind: 'pro', step: 5 }, { profession: 'dietitian' })],
    [200, proAcc({ screen: 'pro-pending' }, { profession: 'dietitian', status: 'pending' })],
  ] });
  await e.ctl.init(); e.ctl.openDialog();
  await e.ctl.save('r1', fd({ profession: 'dietitian' }));
  const before = e.calls.length;
  await e.ctl.save('r2', fd({ full_name: 'Ana Pop' }));
  assert.equal(e.calls.length, before, 'not sent'); assert.equal(e.ctl.getDialog().error, 'regRequired');
  await e.ctl.save('r2', fd({ full_name: 'Ana Pop', registration_no: 'CDR-1' }));
  await e.ctl.save('r3', fd({ declaration: '1' }));
  await e.ctl.save('r4', fd({ practice_lang: 'ro' }));
  assert.equal(e.ctl.getDialog().step, 5);
  await e.ctl.save('r5', fd({}));
  assert.deepEqual(e.calls.at(-1).body, { action: 'submit_pro' });
  assert.equal(e.ctl.getDialog().screen, 'pro-pending');
});

test('Pro payment: only a Stripe Checkout URL is followed; closed price and errors are explained', async () => {
  const verified = ACC({ screen: 'pro-pay' }, { profile: { kind: 'pro' }, pro: { status: 'verified', profession: 'trainer' } });

  const mk = answers => {
    const e = env({ storage: memoryStorage({ [ACCT_SESSION_KEY]: JSON.stringify(SESSION) }), answers });
    return e;
  };
  // 1. good answer → redirect to Stripe
  let e = mk([[200, verified], [200, { url: 'https://checkout.stripe.com/c/pay/cs_test_1' }]]);
  await e.ctl.init(); e.ctl.openDialog();

  // hooks are fixed at creation; check through the request that was made and the dialog state
  await e.ctl.proPay();
  assert.equal(e.calls.at(-1).url, '/api/pro-checkout'); assert.equal(e.calls.at(-1).auth, 'Bearer at1');
  assert.deepEqual(e.calls.at(-1).body, { locale: 'ro' });
  assert.deepEqual(e.events.at(-1), ['redirect', 'https://checkout.stripe.com/c/pay/cs_test_1']);
  // 2. a non-Stripe URL is never followed
  e = mk([[200, verified], [200, { url: 'https://evil.example/phish' }]]);
  await e.ctl.init(); e.ctl.openDialog(); await e.ctl.proPay();
  assert.equal(e.ctl.getDialog().error, 'generic');
  assert.equal(e.events.some(x => x[0] === 'redirect'), false);
  // 3. price not configured → explained, nothing else
  e = mk([[200, verified], [503, { error: 'pro_price_missing' }]]);
  await e.ctl.init(); e.ctl.openDialog(); await e.ctl.proPay();
  assert.equal(e.ctl.getDialog().error, 'proPayClosed');
  // 4. already active → dialog closes and the account is reloaded
  e = mk([[200, verified], [409, { error: 'already_active' }], [200, ACC({ screen: 'dashboard-trainer' }, { profile: { kind: 'pro' } })]]);
  await e.ctl.init(); e.ctl.openDialog(); await e.ctl.proPay();
  assert.equal(e.ctl.getDialog(), null); assert.equal(e.calls.at(-1).url, '/api/account');
  // the Pro pay screen renders a real pay button in every language
  for (const l of LANGS) assert.match(renderDialog({ screen: 'pro-pay' }, verified, l), new RegExp(`data-acct-act="pro-pay"[^>]*>${ACCT_STRINGS[l].proPayBtn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}<`));

});

test('sign out: local and everywhere; Premium switched off; storage cleared', async () => {
  const e = env({ storage: memoryStorage({ [ACCT_SESSION_KEY]: JSON.stringify(SESSION) }), answers: [
    [200, ACC({ screen: 'dashboard-user' }, { premium: { active: true, found: true } })], [200, { ok: true }],
  ] });
  await e.ctl.init();
  await e.ctl.signOutAll();
  assert.deepEqual(e.calls.at(-1).body, { action: 'logout_all' });
  assert.equal(e.storage.getItem(ACCT_SESSION_KEY), null);
  assert.equal(e.ctl.state.msg.key, 'signedOutAll');
  assert.deepEqual(e.events.at(-1), ['ended']);
});

test('offline / rate limit / service down give clear messages and never unlock', async () => {
  const e = env({ answers: ['offline', [429, { retryAfterSec: 125 }], [503, {}]] });
  await e.ctl.request('a@b.co'); assert.equal(e.ctl.state.msg.key, 'offline');
  await e.ctl.request('a@b.co'); assert.deepEqual(e.ctl.state.msg, { key: 'rate', vars: { min: 3 } });
  await e.ctl.request('a@b.co'); assert.equal(e.ctl.state.msg.key, 'unavailable');
  assert.deepEqual(e.events, []);
});

// ── homepage switch (generator) ────────────────────────────────────────────
test('homepage: switch off → the production box, byte for byte; account box only with the switch', () => {
  const GEN = read('scripts/generate-content.mjs');
  // the accounts switch, read once (BUILD_FEATURES) and shared with the V3 offers
  assert.match(GEN, /const BUILD_FEATURES = parseFeatures\(process\.env\.MP_FEATURES\);/);
  assert.match(GEN, /const V3_PUBLIC = BUILD_FEATURES\.has\('accounts'\);/);
  assert.match(GEN, /const ACCOUNTS_ON = V3_PUBLIC;/);
  assert.match(GEN, /import \{ boxSectionHtml as accountBoxHtml \} from '\.\.\/public\/js\/account\.js';/);
  const pages = [...LANGS.map(l => `public/${l}/index.html`), 'public/index.html'];
  for (const p of pages) {
    const html = read(p);
    assert.equal((html.match(/id="access-card"/g) || []).length, 1, p);
    assert.match(html, /<!-- ── Premium Access ── -->\n\s*<section class="access-section no-print" id="access-card" aria-label="Premium access">/, `${p}: production box`);
    assert.match(html, /id="verifyBtn"/); assert.match(html, /id="emailInput"/);
    assert.doesNotMatch(html, /data-acct-root|V3:account-box|REC-001:pro-recovery|data-pr-root/, `${p}: no V3/REC-001 box while the switch is off`);
  }
  assert.match(read('public/index.html'), /Ai plătit deja\? Deblochează descărcări nelimitate PDF/);
});

test('app.js loads the account module only when the build wrote the account box', () => {
  const APP = read('public/js/app.js');
  assert.match(APP, /if \(document\.getElementById\('access-card'\)\?\.hasAttribute\('data-acct-root'\)\) \{\n\s*import\('\.\/account\.js'\)/);
  assert.doesNotMatch(APP, /^import .*account\.js/m, 'never a static import');
});

// ── Pro documents (V3-F2) ───────────────────────────────────────────────────
import { docsHtml } from '../../public/js/account.js';
test('documents box: 14 languages, names escaped, no add button at 5 documents', () => {
  const evil = '"><img src=x onerror=alert(1)>.pdf';
  for (const l of LANGS) {
    const h = docsHtml({ docs: [{ id: 1, name: evil, size: 2048 }] }, l);
    assert.doesNotMatch(h, /<img/); assert.match(h, /data-acct-file/); assert.match(h, /data-acct-act="doc-remove" data-id="1"/);
    assert.doesNotMatch(h, /undefined|\{\w+\}/);
  }
  const five = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, name: `d${i}.pdf`, size: 1 }));
  assert.doesNotMatch(docsHtml({ docs: five }, 'ro'), /data-acct-file/);
  assert.match(docsHtml({ docs: [] }, 'ro'), new RegExp(ACCT_STRINGS.ro.docsEmpty));
});

test('documents: upload = signed URL → PUT the file to Storage → server check; local limits first', async () => {
  const proAcc = ACC({ screen: 'onboarding', kind: 'pro', step: 3 }, { profile: { kind: 'pro' }, pro: { status: 'draft', profession: 'trainer' } });
  const e = env({ storage: memoryStorage({ [ACCT_SESSION_KEY]: JSON.stringify(SESSION) }), answers: [
    [200, proAcc], [200, { documents: [] }],                                   // init, docs list on step 3
    [200, { path: 'u/x.pdf', signedUrl: 'https://proj.supabase.co/storage/v1/object/upload/sign/pro-documents/u/x.pdf?token=t' }],
    [200, {}],                                                                 // the PUT to Storage
    [200, { documents: [{ id: 7, name: 'atestat.pdf', size: 1000 }] }],         // register
    [400, { error: 'bad_file' }],                                              // second upload: url…
  ] });
  await e.ctl.init(); e.ctl.openDialog();
  await new Promise(r => setImmediate(r));
  assert.equal(e.calls[1].url, '/api/pro-documents'); assert.equal(e.calls[1].method, 'GET');
  // local refusals: nothing sent
  const before = e.calls.length;
  await e.ctl.uploadDoc({ name: 'a.gif', type: 'image/gif', size: 10 }); assert.equal(e.ctl.getDialog().docError, 'docsBadType');
  await e.ctl.uploadDoc({ name: 'big.pdf', type: 'application/pdf', size: 11 * 1024 * 1024 }); assert.equal(e.ctl.getDialog().docError, 'docsTooBig');
  assert.equal(e.calls.length, before);
  // happy path
  await e.ctl.uploadDoc({ name: 'atestat.pdf', type: 'application/pdf', size: 1000 });
  const [urlCall, put, reg] = e.calls.slice(before);
  assert.deepEqual(urlCall.body, { action: 'upload_url', name: 'atestat.pdf', mime: 'application/pdf', size: 1000 });
  assert.equal(put.method, 'PUT'); assert.match(put.url, /\/upload\/sign\/pro-documents\//);
  assert.equal(put.auth, null, 'the Storage PUT never carries the session token');
  assert.deepEqual(reg.body, { action: 'register', path: 'u/x.pdf', name: 'atestat.pdf' });
  assert.deepEqual(e.ctl.getDialog().docs, [{ id: 7, name: 'atestat.pdf', size: 1000 }]);
  // server refusal is explained
  await e.ctl.uploadDoc({ name: 'x.pdf', type: 'application/pdf', size: 5 });
  assert.equal(e.ctl.getDialog().docError, 'docsBadFile');
});

test('documents: step 3 cannot continue without at least one document', async () => {
  const proAcc = ACC({ screen: 'onboarding', kind: 'pro', step: 3 }, { profile: { kind: 'pro' }, pro: { status: 'draft' } });
  const e = env({ storage: memoryStorage({ [ACCT_SESSION_KEY]: JSON.stringify(SESSION) }), answers: [[200, proAcc], [200, { documents: [] }]] });
  await e.ctl.init(); e.ctl.openDialog(); await new Promise(r => setImmediate(r));
  const n = e.calls.length;
  await e.ctl.save('r3', fd({ declaration: '1' }));
  assert.equal(e.ctl.getDialog().error, 'docsRequired'); assert.equal(e.calls.length, n, 'nothing sent');
});

// ── my data: export + delete (GDPR) ─────────────────────────────────────────
test('"My data" screen renders in every language; delete is a two-step, code-confirmed action', () => {
  const acc = ACC({ screen: 'dashboard-user' }, { email: 'ana@example.org' });
  for (const l of LANGS) {
    const a = renderDialog({ screen: 'data' }, acc, l);
    assert.match(a, /data-acct-act="export"/); assert.match(a, /data-acct-act="delete-send"/);
    assert.doesNotMatch(a, /data-acct-form="delete"/, 'no code field before the code was sent');
    const b = renderDialog({ screen: 'data', delStep: 'code' }, acc, l);
    assert.match(b, /data-acct-form="delete"/); assert.match(b, /ana@example\.org/);
    assert.doesNotMatch(a + b, /undefined|\{\w+\}/);
  }
  assert.match(renderBox({ view: 'in', account: acc }, 'ro'), /data-acct-act="data"/);
});

test('export: server JSON is handed to the browser as a local file; errors are explained', async () => {
  const downloads = [];
  const answers = [[200, ACC({ screen: 'dashboard-user' })], [200, { format: 'meal-planner-account-export', account: { email: 'ana@example.org' } }], [503, {}]];
  const e = env({ storage: memoryStorage({ [ACCT_SESSION_KEY]: JSON.stringify(SESSION) }), answers });
  // add the download hook to this controller
  const ctl = createAccount({ lang: 'ro', fetch: async (u, o) => { const a = answers.shift(); return { status: a[0], json: async () => a[1] }; }, storage: memoryStorage({ [ACCT_SESSION_KEY]: JSON.stringify(SESSION) }), now: () => Date.UTC(2026, 11, 12), hooks: { onDownload: (t, f) => downloads.push([JSON.parse(t), f]) } });
  await ctl.init(); ctl.openData();
  await ctl.exportData();
  assert.equal(downloads.length, 1); assert.equal(downloads[0][1], 'meal-planner-data-2026-12-12.json');
  assert.equal(downloads[0][0].account.email, 'ana@example.org');
  assert.equal(ctl.getDialog().notice, 'exportReady');
  await ctl.exportData();
  assert.equal(ctl.getDialog().error, 'unavailable'); assert.equal(downloads.length, 1);
  void e;
});

test('delete: code to the ACCOUNT email (never a typed one) → confirm → signed out with a message', async () => {
  const e = env({ storage: memoryStorage({ [ACCT_SESSION_KEY]: JSON.stringify(SESSION) }), answers: [
    [200, ACC({ screen: 'dashboard-user' }, { email: 'ana@example.org', premium: { active: false, found: true } })],
    [200, { sent: true }], [400, { error: 'invalid_code' }], [200, { deleted: true }],
  ] });
  await e.ctl.init(); e.ctl.openData();
  await e.ctl.deleteSend();
  assert.deepEqual(e.calls.at(-1).body, { step: 'request', email: 'ana@example.org', lang: 'ro' });
  assert.equal(e.calls.at(-1).url, '/api/delete-my-data');
  assert.equal(e.ctl.getDialog().delStep, 'code');
  await e.ctl.deleteConfirm('12'); assert.equal(e.ctl.getDialog().error, 'badCode'); // local
  await e.ctl.deleteConfirm('111111'); assert.equal(e.ctl.getDialog().error, 'badCode'); // server
  await e.ctl.deleteConfirm('123456');
  assert.deepEqual(e.calls.at(-1).body, { step: 'confirm', email: 'ana@example.org', code: '123456' });
  assert.equal(e.storage.getItem(ACCT_SESSION_KEY), null);
  assert.equal(e.ctl.state.view, 'email'); assert.equal(e.ctl.state.msg.key, 'deleted');
  assert.equal(e.ctl.getDialog(), null);
});

test('delete with an active subscription: explained, account kept, still signed in', async () => {
  const e = env({ storage: memoryStorage({ [ACCT_SESSION_KEY]: JSON.stringify(SESSION) }), answers: [
    [200, ACC({ screen: 'dashboard-user' }, { email: 'ana@example.org', premium: { active: true, found: true } })],
    [200, { sent: true }], [409, { error: 'active_subscription' }],
  ] });
  await e.ctl.init(); e.ctl.openData();
  await e.ctl.deleteSend(); await e.ctl.deleteConfirm('123456');
  assert.equal(e.ctl.getDialog().error, 'deleteActive');
  assert.equal(e.ctl.state.view, 'in'); assert.ok(e.storage.getItem(ACCT_SESSION_KEY));
});

// GDPR-004, owner decision 9: an active subscription no longer blocks the
// deletion; the user must tick the cancellation confirmation first.
test('delete with an active subscription: unticked confirmation → explained, nothing sent', async () => {
  const e = env({ storage: memoryStorage({ [ACCT_SESSION_KEY]: JSON.stringify(SESSION) }), answers: [
    [200, ACC({ screen: 'dashboard-user' }, { email: 'ana@example.org', premium: { active: true, found: true } })],
    [200, { sent: true }],
  ] });
  await e.ctl.init(); e.ctl.openData();
  await e.ctl.deleteSend();
  const calls = e.calls.length;
  await e.ctl.deleteConfirm('123456', false);
  assert.equal(e.ctl.getDialog().error, 'deleteNeedAck');
  assert.equal(e.calls.length, calls, 'no confirm request without the tick (the code stays usable)');
});

test('delete with an active subscription: ticked confirmation → cancelSubscription:true, account deleted', async () => {
  const e = env({ storage: memoryStorage({ [ACCT_SESSION_KEY]: JSON.stringify(SESSION) }), answers: [
    [200, ACC({ screen: 'dashboard-user' }, { email: 'ana@example.org', premium: { active: true, found: true } })],
    [200, { sent: true }], [200, { deleted: true, subscriptionCanceled: true }],
  ] });
  await e.ctl.init(); e.ctl.openData();
  await e.ctl.deleteSend(); await e.ctl.deleteConfirm('123456', true);
  assert.deepEqual(e.calls.at(-1).body, { step: 'confirm', email: 'ana@example.org', code: '123456', cancelSubscription: true });
  assert.equal(e.ctl.state.msg.key, 'deleted'); assert.equal(e.storage.getItem(ACCT_SESSION_KEY), null);
});

test('delete as a Pro-only subscriber: the cancellation tick is required too', async () => {
  const e = env({ storage: memoryStorage({ [ACCT_SESSION_KEY]: JSON.stringify(SESSION) }), answers: [
    [200, ACC({ screen: 'dashboard-dietitian' }, { email: 'pro@example.org', premium: { active: false, found: false }, proAccess: { active: true } })],
    [200, { sent: true }],
  ] });
  await e.ctl.init(); e.ctl.openData();
  await e.ctl.deleteSend(); const calls = e.calls.length;
  await e.ctl.deleteConfirm('123456', false);
  assert.equal(e.ctl.getDialog().error, 'deleteNeedAck'); assert.equal(e.calls.length, calls);
});

test('a 409 the account view did not predict: the tick appears and a new code is asked for', async () => {
  const e = env({ storage: memoryStorage({ [ACCT_SESSION_KEY]: JSON.stringify(SESSION) }), answers: [
    [200, ACC({ screen: 'dashboard-user' }, { email: 'ana@example.org', premium: { active: false, found: true } })],
    [200, { sent: true }], [409, { error: 'active_subscription' }],
  ] });
  await e.ctl.init(); e.ctl.openData();
  await e.ctl.deleteSend(); await e.ctl.deleteConfirm('123456');
  const d = e.ctl.getDialog();
  assert.equal(d.error, 'deleteActive'); assert.equal(d.needAck, true); assert.equal(d.delStep, null);
});

test('cancelled but not deleted: the user is told the subscription is already stopped', async () => {
  const e = env({ storage: memoryStorage({ [ACCT_SESSION_KEY]: JSON.stringify(SESSION) }), answers: [
    [200, ACC({ screen: 'dashboard-user' }, { email: 'ana@example.org', premium: { active: true, found: true } })],
    [200, { sent: true }], [503, { error: 'deletion_unavailable', subscriptionCanceled: true }],
  ] });
  await e.ctl.init(); e.ctl.openData();
  await e.ctl.deleteSend(); await e.ctl.deleteConfirm('123456', true);
  assert.equal(e.ctl.getDialog().error, 'deleteCanceledRetry');
});

test('a Pro-only subscriber does not switch the planner to Premium; a Premium one does (separate subscriptions)', async () => {
  const access = async (premium, proAccess) => {
    const e = env({ storage: memoryStorage({ [ACCT_SESSION_KEY]: JSON.stringify(SESSION) }), answers: [
      [200, ACC({ screen: 'dashboard-dietitian' }, { email: 'pro@example.org', premium, proAccess })],
    ] });
    await e.ctl.init();
    return e.events.filter(x => x[0] === 'access').map(x => x[1].active);
  };
  assert.deepEqual(await access({ active: false, found: false }, { active: true, found: true }), [false]);
  assert.deepEqual(await access({ active: true, found: true }, { active: false, found: false }), [true]);
  assert.deepEqual(await access({ active: true, found: true }, { active: true, found: true }), [true]);
});
