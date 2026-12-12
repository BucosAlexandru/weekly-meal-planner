// REC-001 (OP-15, owner approval 2026-12-07, mockup v2-pro-recovery-2026-12-07):
// recover Pro on another device — email → 6-digit code → session, against the
// real POST /api/verify-access contract. Offline: fetch, storage and the clock
// are stubbed; no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  PR_LANGS, PR_STRINGS, SESSION_KEY, CODE_TIMES_KEY, RESEND_MS, ENDPOINT,
  prT, renderCard, cardSectionHtml, createProRecovery, mountProRecovery, retryMinutes,
} from '../../public/js/pro-recovery.js';

const ROOT = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, ROOT), 'utf8').split('\r\n').join('\n');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const tick = () => new Promise(r => setImmediate(r));

function memoryStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), map: m };
}

// One queued answer per request: [status, body] or 'offline'.
function env({ answers = [], storage = memoryStorage(), lang = 'en', t0 = 1_800_000_000_000 } = {}) {
  const calls = [];
  const queue = [...answers];
  const clock = { now: t0 };
  const events = [];
  let html = '';
  const fetch = async (url, opts) => {
    calls.push({ url, opts, body: JSON.parse(opts.body) });
    const a = queue.shift();
    if (!a || a === 'offline') throw new TypeError('Failed to fetch');
    const [status, body] = a;
    return { status, json: async () => body };
  };
  const hooks = {
    isPremium: () => false,
    onAccess: info => events.push(['access', info]),
    onSessionEnded: () => events.push(['ended']),
    onSignOut: () => events.push(['signout']),
    onRenew: () => events.push(['renew']),
    onPdf: () => events.push(['pdf']),
  };
  const ctl = createProRecovery({
    lang, fetch, storage, now: () => clock.now,
    setInterval: () => 1, clearInterval: () => {},
    ui: { render: (s) => { html = renderCard(s, ctl ? ctl.getLang() : lang, clock.now); } },
    hooks,
  });
  return { ctl, calls, storage, clock, events, html: () => html };
}

const SESSION = { access_token: 'at-1', refresh_token: 'rt-1', expires_at: 1_800_003_600 };
const UNTIL = Date.UTC(2027, 0, 14);

test('AC2: every key has exactly the 14 codes, none empty, none a copy of the English text outside en', () => {
  assert.deepEqual([...PR_LANGS].sort(), [...LANGS].sort());
  const keys = Object.keys(PR_STRINGS);
  for (const k of ['link', 'title', 'step', 'lead', 'emailLabel', 'send', 'sent', 'codeLabel', 'confirm', 'resendIn', 'resend',
    'changeEmail', 'hourLimit', 'invalidCode', 'rateLimited', 'unavailable', 'error', 'activeTitle', 'signOut', 'expiredTitle', 'renew']) {
    assert.ok(keys.includes(k), `missing key ${k}`);
  }
  for (const [k, row] of Object.entries(PR_STRINGS)) {
    assert.deepEqual(Object.keys(row).sort(), [...LANGS].sort(), `${k}: exactly the 14 codes`);
    for (const l of LANGS) {
      assert.ok(typeof row[l] === 'string' && row[l].trim(), `${k}.${l} empty`);
      if (l !== 'en') assert.notEqual(row[l], row.en, `${k}.${l} is the English text`);
    }
    // placeholders survive translation
    for (const ph of row.en.match(/\{\w+\}/g) || []) for (const l of LANGS) assert.ok(row[l].includes(ph), `${k}.${l} lost ${ph}`);
  }
});

test('AC2: strings follow the page language; Arabic renders RTL, email and code stay LTR', () => {
  assert.equal(prT('de', 'send'), 'Code senden');
  assert.equal(prT('xx', 'send'), 'Send code', 'unknown language → English');
  for (const l of LANGS) {
    const html = cardSectionHtml(l);
    assert.match(html, new RegExp(`lang="${l}" dir="${l === 'ar' ? 'rtl' : 'ltr'}"`));
    assert.ok(html.includes(PR_STRINGS.title[l].replace(/'/g, '&#39;')), `${l} title`);
  }
  assert.match(cardSectionHtml('ar'), /<input id="pr-email"[^>]* dir="ltr"/);
  const s = { view: 'code', email: 'a@b.test', code: '', busy: false, msg: null, resendAt: 0, codeTimes: [] };
  assert.match(renderCard(s, 'ar', 0), /<input id="pr-code"[^>]* dir="ltr"/);
  const css = read('public/css/style.css');
  const block = css.slice(css.indexOf('/* REC-001'), css.indexOf('/* ====', css.indexOf('/* REC-001')));
  assert.ok(block.length > 200);
  assert.doesNotMatch(block, /margin-left|margin-right|padding-left|padding-right|\bleft:|\bright:|text-align: (left|right)/, 'logical properties only');
  assert.match(block, /@media \(max-width: 480px\)/, '375 px phone layout');
  assert.ok(read('public/css/style.min.css').includes('.pr-otp'), 'min.css rebuilt');
});

test('AC5: request → confirm success stores the session and switches Pro on', async () => {
  const e = env({ answers: [[200, { sent: true }], [200, { active: true, found: true, until: UNTIL, verified: true, session: SESSION }]] });
  await e.ctl.requestCode('  Ana@Example.TEST ');
  assert.equal(e.calls[0].url, ENDPOINT);
  assert.equal(e.calls[0].opts.method, 'POST');
  assert.deepEqual(e.calls[0].body, { step: 'request', email: 'ana@example.test' });
  assert.equal(e.ctl.getState().view, 'code');
  e.ctl.codeInput('481207');
  await tick();
  assert.deepEqual(e.calls[1].body, { step: 'confirm', email: 'ana@example.test', code: '481207' });
  assert.equal(e.ctl.getState().view, 'active');
  assert.deepEqual(e.events, [['access', { active: true, found: true, until: UNTIL, email: 'ana@example.test' }]]);
  const stored = JSON.parse(e.storage.getItem(SESSION_KEY));
  assert.equal(stored.refresh_token, 'rt-1');
  assert.equal(stored.email, 'ana@example.test');
  const html = e.html();
  assert.ok(html.includes(PR_STRINGS.activeTitle.en));
  assert.match(html, /valid until .*2027/);
  assert.match(html, /id="manage-subscription"/);
  assert.match(html, /data-pr-act="signout"/);
  assert.doesNotMatch(html, /at-1|rt-1/, 'the token is never rendered');
});

test('AC5 / decision 2: the text after "Send code" is the same for every address', async () => {
  const known = env({ answers: [[200, { sent: true }]] });
  const unknown = env({ answers: [[200, { sent: true }]] });
  await known.ctl.requestCode('a@b.test');
  await unknown.ctl.requestCode('a@b.test');
  assert.equal(known.html(), unknown.html());
  assert.ok(unknown.html().includes(`If <b dir="ltr">a@b.test</b> has Pro, we&#39;ve sent a 6-digit code.`));
  assert.doesNotMatch(unknown.html(), /no Pro|not found/i);
  // local validation: nothing is sent for an incomplete address
  const bad = env();
  await bad.ctl.requestCode('ana@example');
  assert.equal(bad.calls.length, 0);
  assert.ok(bad.html().includes(PR_STRINGS.badEmail.en.replace(/'/g, '&#39;')));
  assert.match(bad.html(), /aria-invalid="true"/);
});

test('AC5: wrong and expired code share one message; no session, code cleared', async () => {
  const e = env({ answers: [[200, { sent: true }], [400, { error: 'invalid_code' }], [400, { error: 'invalid_code' }]] });
  await e.ctl.requestCode('a@b.test');
  e.ctl.codeInput('111111'); await tick();
  const first = e.html();
  assert.ok(first.includes(PR_STRINGS.invalidCode.en));
  assert.equal(e.ctl.getState().code, '');
  assert.equal(e.ctl.getState().view, 'code');
  e.ctl.codeInput('222222'); await tick();
  assert.equal(e.html(), first, 'expired code: same message');
  assert.equal(e.storage.getItem(SESSION_KEY), null);
  assert.deepEqual(e.events, []);
});

test('AC5: 429 shows the wait from retryAfterSec', async () => {
  const e = env({ answers: [[429, { error: 'rate_limited', retryAfterSec: 2280 }]] });
  await e.ctl.requestCode('a@b.test');
  assert.ok(e.html().includes('Too many attempts. Try again in 38 min.'));
  assert.equal(retryMinutes(1), 1);
  assert.equal(retryMinutes(undefined), 1);
  const ro = env({ lang: 'ro', answers: [[200, { sent: true }], [429, { error: 'rate_limited', retryAfterSec: 600 }]] });
  await ro.ctl.requestCode('a@b.test');
  ro.ctl.codeInput('123456'); await tick();
  assert.ok(ro.html().includes('Prea multe încercări. Mai încearcă peste 10 min.'));
});

test('AC5: 503 verification_unavailable → "can\'t send codes now", retry re-sends; 500 / offline → generic error', async () => {
  const e = env({ answers: [[503, { error: 'verification_unavailable' }], [200, { sent: true }]] });
  await e.ctl.requestCode('a@b.test');
  assert.ok(e.html().includes(PR_STRINGS.unavailable.en.replace(/'/g, '&#39;')));
  assert.match(e.html(), /data-pr-act="retryRequest"/);
  await e.ctl.act('retryRequest');
  assert.equal(e.calls.length, 2);
  assert.equal(e.ctl.getState().view, 'code');
  for (const a of [[500, { error: 'internal_error' }], 'offline']) {
    const x = env({ answers: [a] });
    await x.ctl.requestCode('a@b.test');
    assert.ok(x.html().includes(PR_STRINGS.error.en), JSON.stringify(a));
    assert.equal(x.ctl.getState().view, 'email');
  }
});

test('AC5 / decision 5: expired Pro shows the end date and Renew (normal checkout), not an error', async () => {
  const ended = Date.UTC(2026, 10, 2);
  const e = env({ answers: [[200, { sent: true }], [200, { active: false, found: true, until: ended, verified: true, session: SESSION }]] });
  await e.ctl.requestCode('a@b.test');
  e.ctl.codeInput('123456'); await tick();
  assert.equal(e.ctl.getState().view, 'expired');
  assert.match(e.html(), /Email confirmed, but Pro ended on .*2026/);
  assert.match(e.html(), /class="btn btn-upgrade" data-pr-act="renew">Renew Pro</);
  assert.doesNotMatch(e.html(), /pr-msg--err/);
  assert.deepEqual(e.events[0], ['access', { active: false, found: true, until: ended, email: 'a@b.test' }]);
  e.ctl.act('renew');
  assert.deepEqual(e.events.at(-1), ['renew']);
});

test('AC5 / decision 4: on a later visit the stored session is refreshed; 401 clears it; offline keeps it', async () => {
  const seeded = () => memoryStorage({ [SESSION_KEY]: JSON.stringify({ ...SESSION, email: 'a@b.test' }) });
  const ok = env({ storage: seeded(), answers: [[200, { active: true, found: true, until: null, verified: true, session: { access_token: 'at-2', refresh_token: 'rt-2', expires_at: 1 } }]] });
  assert.equal(await ok.ctl.restore(), true);
  assert.deepEqual(ok.calls[0].body, { step: 'refresh', refresh_token: 'rt-1' });
  assert.equal(JSON.parse(ok.storage.getItem(SESSION_KEY)).refresh_token, 'rt-2', 'rotated token stored');
  assert.equal(ok.ctl.getState().view, 'active');
  assert.ok(ok.html().includes('no end date'));
  assert.deepEqual(ok.events, [['access', { active: true, found: true, until: null, email: 'a@b.test' }]]);

  const gone = env({ storage: seeded(), answers: [[401, { error: 'invalid_session' }]] });
  await gone.ctl.restore();
  assert.equal(gone.storage.getItem(SESSION_KEY), null);
  assert.equal(gone.ctl.getState().view, 'email');
  assert.deepEqual(gone.events, [['ended']]);

  const offline = env({ storage: seeded(), answers: ['offline'] });
  await offline.ctl.restore();
  assert.notEqual(offline.storage.getItem(SESSION_KEY), null, 'kept for the next visit');
  assert.equal(offline.ctl.getState().view, 'email');
  assert.deepEqual(offline.events, [], 'no Pro without a server answer');

  const none = env();
  assert.equal(await none.ctl.restore(), false);
  assert.equal(none.calls.length, 0);
});

test('AC5: "Sign out on this device" clears the stored session (local only)', async () => {
  const e = env({ storage: memoryStorage({ [SESSION_KEY]: JSON.stringify({ ...SESSION, email: 'a@b.test' }) }),
    answers: [[200, { active: true, found: true, until: UNTIL, verified: true, session: SESSION }]] });
  await e.ctl.restore();
  e.ctl.act('signout');
  assert.equal(e.storage.getItem(SESSION_KEY), null);
  assert.equal(e.ctl.getState().view, 'email');
  assert.equal(e.ctl.getState().email, '');
  assert.deepEqual(e.events.at(-1), ['signout']);
  assert.equal(e.calls.length, 1, 'no server call on sign-out');
});

test('AC5: the 6th digit submits on its own; non-digits are dropped', async () => {
  const e = env({ answers: [[200, { sent: true }], [400, { error: 'invalid_code' }]] });
  await e.ctl.requestCode('a@b.test');
  assert.equal(e.ctl.codeInput('48 1-2'), '4812');
  assert.equal(e.ctl.codeInput('48120'), '48120');
  await tick();
  assert.equal(e.calls.length, 1, 'no submit before 6 digits');
  e.ctl.codeInput('4812079'); // paste of more than 6 → first 6
  await tick();
  assert.equal(e.calls.length, 2);
  assert.equal(e.calls[1].body.code, '481207');
});

test('AC5 / decision 3: resend is locked for 60 s, then allowed; at most 3 codes per hour', async () => {
  const e = env({ answers: [[200, { sent: true }], [200, { sent: true }], [200, { sent: true }]] });
  await e.ctl.requestCode('a@b.test');
  assert.match(e.html(), /data-pr-timer>Resend code in 1:00</);
  assert.match(e.html(), /data-pr-act="resend" hidden/);
  e.clock.now += RESEND_MS - 1000;
  assert.equal(e.ctl.resendReady(), false);
  assert.equal(await e.ctl.resend(), false);
  assert.equal(e.calls.length, 1);
  e.clock.now += 1000;
  assert.equal(e.ctl.resendReady(), true);
  assert.equal(await e.ctl.resend(), true);
  assert.equal(e.calls.length, 2);
  assert.deepEqual(e.calls[1].body, { step: 'request', email: 'a@b.test' });
  e.clock.now += RESEND_MS;
  await e.ctl.resend();
  assert.equal(e.calls.length, 3);
  e.clock.now += RESEND_MS;
  assert.equal(e.ctl.resendReady(), false, '3 codes in the last hour');
  assert.match(e.html(), /pr-small pr-small--warn" data-pr-limit>You can ask for up to 3 codes per hour\./);
  assert.equal(JSON.parse(e.storage.getItem(CODE_TIMES_KEY)).length, 3);
});

test('AC5: DOM wiring — input of 6 digits in #pr-code submits through the mounted card', async () => {
  const listeners = {};
  const attrs = { 'data-pr-root': '' };
  const root = {
    innerHTML: '',
    hasAttribute: k => k in attrs, setAttribute: (k, v) => { attrs[k] = v; },
    addEventListener: (t, fn) => { listeners[t] = fn; },
    querySelector: () => null,
  };
  const calls = [];
  const win = {
    localStorage: memoryStorage(),
    fetch: async (url, opts) => { calls.push(JSON.parse(opts.body)); return { status: 200, json: async () => ({ sent: true }) }; },
  };
  const doc = { getElementById: id => (id === 'access-card' ? root : null), querySelector: () => null };
  const api = mountProRecovery({ lang: 'fr', doc, win, hooks: { isPremium: () => false } });
  assert.ok(api);
  assert.ok(root.innerHTML.includes(PR_STRINGS.title.fr));
  assert.equal(attrs.dir, 'ltr');
  listeners.submit({ target: { closest: () => ({ getAttribute: () => 'email', querySelector: () => ({ value: 'a@b.test' }) }) }, preventDefault() {} });
  await tick();
  assert.deepEqual(calls[0], { step: 'request', email: 'a@b.test' });
  const input = { id: 'pr-code', value: '12a3456' };
  listeners.input({ target: input });
  await tick();
  assert.equal(input.value, '123456');
  assert.deepEqual(calls[1], { step: 'confirm', email: 'a@b.test', code: '123456' });
  api.setLang('ar');
  assert.equal(attrs.dir, 'rtl');
  assert.equal(mountProRecovery({ doc: { getElementById: () => null }, win }), null, 'no card → nothing mounted');
});

test('AC4: Pro only from a verify-access answer; token stays in the module; no analytics, no logs', () => {
  const MOD = read('public/js/pro-recovery.js');
  const APP = read('public/js/app.js');
  assert.match(APP, /import \{ mountProRecovery \} from '\.\/pro-recovery\.js'; \/\/ REC-001/);
  assert.doesNotMatch(MOD, /console\.|mpTrack|sendBeacon|gtag|window\.\w+\s*=/);
  assert.equal((MOD.match(/fetchFn\(/g) || []).length, 1, 'one network call site');
  assert.match(MOD, /fetchFn\(ENDPOINT, \{ method: 'POST'/);
  assert.match(MOD, /export const ENDPOINT = '\/api\/verify-access';/);
  assert.doesNotMatch(APP, /access_token|refresh_token|mp:proSession/, 'app.js never touches the session token');
  // Pro is switched on from the module only through onAccess({active:true}) → applyProFromSession
  const block = APP.slice(APP.indexOf('// ── REC-001 (OP-15)'), APP.indexOf('if (verifyBtn && emailInput && resultDiv)'));
  assert.match(block, /onAccess: \(\{ active, email \}\) => \{ if \(active\) applyProFromSession\(email\); else dropProFromSession\(\); \}/);
  assert.equal((block.match(/window\.hasUnlimited = true/g) || []).length, 1);
  assert.doesNotMatch(block, /mpTrack\('[^']*', \{[^}]*email/);
  // a confirm answer without verified:true or without a session grants nothing
  const e = env({ answers: [[200, { sent: true }], [200, { active: true, found: true, until: null }]] });
  return (async () => {
    await e.ctl.requestCode('a@b.test');
    e.ctl.codeInput('123456'); await tick();
    assert.deepEqual(e.events, []);
    assert.notEqual(e.ctl.getState().view, 'active');
  })();
});

// AC3 superseded by the owner on 12.12.2026 (approved in chat: "Da, aprob"):
// the homepage keeps the production box until production SMTP works and the
// owner switches V3 accounts on; then the V3 account box (email + 6-digit code
// for everyone, which also covers recovery for buyers) replaces it, not this
// card. The byte-level homepage guard lives in tests/account/account-ui.test.mjs.
// Here: the generator no longer writes the REC-001 card, no REC-001/V3 box
// reaches the homepages while the switch is off, and the module still renders.
test('AC3 (superseded 12.12.2026): no REC-001 card on the homepages; #access-card exists once', () => {
  const GEN = read('scripts/generate-content.mjs');
  assert.doesNotMatch(GEN, /proRecoveryCardHtml\(/, 'generator does not write the REC-001 card');
  const pages = [...LANGS.map(l => [l, `public/${l}/index.html`]), ['ro', 'public/index.html']];
  for (const [l, p] of pages) {
    const html = read(p);
    assert.equal((html.match(/id="access-card"/g) || []).length, 1, p);
    assert.doesNotMatch(html, /REC-001:pro-recovery|data-pr-root|data-acct-root/, `${p}: no REC-001 or V3 box while the switch is off`);
    assert.match(cardSectionHtml(l), /id="access-card"[^>]*data-pr-root/, `${l}: module still renders its card`);
  }
  assert.match(read('public/index.html'), /href="#access-card"/, 'pricing "already subscribed" link still lands on the card');
});
