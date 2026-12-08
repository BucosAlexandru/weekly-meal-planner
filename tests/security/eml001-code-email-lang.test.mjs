// EML-001 (OP-13 code part) — the 6-digit code email arrives in the page language.
//   api/verify-access.js / api/delete-my-data.js: `lang` from the body or the
//     X-MP-Lang header → validated (14 codes, else 'en') → signInWithOtp
//     options.data.lang (Supabase Auth user metadata, read by the templates).
//   public/js/pro-recovery.js: X-MP-Lang header on the `request` step only;
//     JSON bodies unchanged (REC-001 tests pin them).
//   docs/autonomous/reports/staged/OP-13/*.html: Go-template blocks for all 14.
// Offline: in-memory `tokens` + a fake Supabase Auth /otp in the same fetch.
//   node --test tests/security/eml001-code-email-lang.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fakeTokens } from './_lib/offline-backends.mjs';

let ROOT = path.dirname(fileURLToPath(import.meta.url));
while (!fs.existsSync(path.join(ROOT, 'node_modules/@supabase/supabase-js')) && path.dirname(ROOT) !== ROOT) ROOT = path.dirname(ROOT);
Object.assign(process.env, { SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: 'offline-test-placeholder', ANALYTICS_HASH_SALT: 'offline-salt' });

const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const db = fakeTokens();
const dbFetch = globalThis.fetch;
const otp = []; // bodies received by the fake /auth/v1/otp
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.pathname === '/auth/v1/otp') {
    otp.push(JSON.parse(init.body));
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (u.pathname.startsWith('/auth/v1/')) return new Response('{"msg":"not faked"}', { status: 404, headers: { 'content-type': 'application/json' } });
  return dbFetch(url, init);
};
for (const k of ['log', 'info', 'warn', 'error']) console[k] = () => {};

const imp = p => import(pathToFileURL(path.join(ROOT, p)).href);
const { default: verifyAccess } = await imp('api/verify-access.js');
const { default: deleteMyData } = await imp('api/delete-my-data.js');
const { createProRecovery, mountProRecovery, ENDPOINT } = await imp('public/js/pro-recovery.js');

const mkRes = () => ({ statusCode: 200, headers: {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; },
  end(b) { this.body = b; return this; }, setHeader(k, v) { this.headers[k.toLowerCase()] = v; } });
let n = 0;
// Node lowercases incoming header names, so handlers read req.headers['x-mp-lang'].
const call = async (handler, body, headers = {}) => {
  const res = mkRes();
  await handler({ method: 'POST', body, query: {}, headers: { 'x-forwarded-for': `10.9.${Math.floor(++n / 200)}.${n % 200}`, ...headers } }, res);
  return res;
};
const buyer = () => { const email = `eml${++n}@example.test`; db.tables.tokens.push({ id: 9000 + n, email, expires_at: Date.now() + 86400e3 }); return email; };
const lastOtpFor = email => otp.filter(b => b.email === email).pop();

const HANDLERS = [
  ['verify-access', verifyAccess, buyer],
  ['delete-my-data', deleteMyData, () => `del${++n}@example.test`],
];

for (const [name, handler, mkEmail] of HANDLERS) {
  test(`AC1 ${name}: every one of the 14 body languages reaches signInWithOtp as data.lang`, async () => {
    for (const lang of LANGS) {
      const email = mkEmail();
      const r = await call(handler, { step: 'request', email, lang });
      assert.equal(r.statusCode, 200); assert.deepEqual(r.body, { sent: true });
      const b = lastOtpFor(email);
      assert.ok(b, `code requested for ${lang}`);
      assert.deepEqual(b.data, { lang });
      assert.equal(b.create_user, true, 'shouldCreateUser stays true');
    }
  });

  test(`AC1 ${name}: X-MP-Lang header used when the body has no lang; body wins over header`, async () => {
    let email = mkEmail();
    await call(handler, { step: 'request', email }, { 'x-mp-lang': 'ja' });
    assert.deepEqual(lastOtpFor(email).data, { lang: 'ja' });
    email = mkEmail();
    await call(handler, { step: 'request', email, lang: 'de' }, { 'x-mp-lang': 'ar' });
    assert.deepEqual(lastOtpFor(email).data, { lang: 'de' });
    email = mkEmail();
    await call(handler, { step: 'request', email }, { 'x-mp-lang': ' AR ' });
    assert.deepEqual(lastOtpFor(email).data, { lang: 'ar' }, 'trimmed, case-insensitive');
  });

  test(`AC1 ${name}: missing / unknown / malformed lang → en`, async () => {
    const cases = [[{}, {}], [{ lang: 'xx' }, {}], [{ lang: 'en-US' }, {}], [{ lang: 42 }, {}], [{ lang: ['ro'] }, {}],
      [{}, { 'x-mp-lang': 'klingon' }], [{}, { 'x-mp-lang': '' }], [{ lang: '<script>' }, { 'x-mp-lang': 'zz' }]];
    for (const [extra, headers] of cases) {
      const email = mkEmail();
      const r = await call(handler, { step: 'request', email, ...extra }, headers);
      assert.equal(r.statusCode, 200);
      assert.deepEqual(lastOtpFor(email).data, { lang: 'en' }, JSON.stringify([extra, headers]));
    }
  });
}

test('AC1 verify-access: a non-buyer still gets no code whatever the lang (no account probing)', async () => {
  const email = `stranger${++n}@example.test`;
  const r = await call(verifyAccess, { step: 'request', email, lang: 'ro' });
  assert.deepEqual(r.body, { sent: true });
  assert.equal(lastOtpFor(email), undefined);
});

test('AC1: both handlers pass exactly options { shouldCreateUser: true, data: { lang } }', () => {
  for (const f of ['api/verify-access.js', 'api/delete-my-data.js']) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.match(src, /signInWithOtp\(\{ email, options: \{ shouldCreateUser: true, data: \{ lang: emailLang\(req, body\) \} \} \}\)/, f);
    assert.match(src, /const EMAIL_LANGS = \['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'\];/, f);
  }
});

// ── AC2: client ─────────────────────────────────────────────────────────────
function recorder(answers) {
  const calls = [];
  const fetch = async (url, opts) => {
    calls.push({ url, headers: { ...opts.headers }, body: JSON.parse(opts.body) });
    const a = answers.shift();
    return { status: a[0], json: async () => a[1] };
  };
  return { calls, fetch };
}
const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
const SESSION = { access_token: 'at', refresh_token: 'rt', expires_at: 1 };

test('AC2 pro-recovery: X-MP-Lang = page language on request only; bodies unchanged; confirm/refresh carry no lang', async () => {
  const r = recorder([[200, { sent: true }], [200, { active: true, found: true, until: null, verified: true, session: SESSION }], [200, { active: true, found: true, until: null, verified: true, session: SESSION }]]);
  const storage = mem();
  const ctl = createProRecovery({ lang: 'ro', fetch: r.fetch, storage, ui: {}, hooks: {} });
  await ctl.requestCode('Ana@Example.test');
  ctl.codeInput('123456');
  await new Promise(res => setTimeout(res, 0));
  assert.equal(r.calls[0].url, ENDPOINT);
  assert.equal(r.calls[0].headers['X-MP-Lang'], 'ro');
  assert.equal(r.calls[0].headers['Content-Type'], 'application/json');
  assert.deepEqual(r.calls[0].body, { step: 'request', email: 'ana@example.test' }, 'request body unchanged');
  const confirm = r.calls.find(c => c.body.step === 'confirm');
  assert.ok(confirm, 'confirm call made');
  assert.equal(confirm.headers['X-MP-Lang'], undefined);
  assert.equal('lang' in confirm.body, false);
  // a new controller restores the stored session through refresh
  const ctl2 = createProRecovery({ lang: 'ro', fetch: r.fetch, storage, ui: {}, hooks: {} });
  await ctl2.restore();
  const refresh = r.calls.find(c => c.body.step === 'refresh');
  assert.ok(refresh, 'refresh call made');
  assert.deepEqual(refresh.body, { step: 'refresh', refresh_token: 'rt' });
  assert.equal(refresh.headers['X-MP-Lang'], undefined);
});

test('AC2 pro-recovery: in-page language switch changes the header; unknown page language → en', async () => {
  const r = recorder([[200, { sent: true }], [200, { sent: true }]]);
  const ctl = createProRecovery({ lang: 'xx', fetch: r.fetch, storage: mem(), ui: {}, hooks: {} });
  await ctl.requestCode('a@b.test');
  assert.equal(r.calls[0].headers['X-MP-Lang'], 'en');
  const r2 = recorder([[200, { sent: true }]]);
  const ctl2 = createProRecovery({ lang: 'ko', fetch: r2.fetch, storage: mem(), ui: {}, hooks: {} });
  await ctl2.requestCode('c@d.test');
  assert.equal(r2.calls[0].headers['X-MP-Lang'], 'ko');
  const ctl3 = createProRecovery({ lang: 'en', fetch: r.fetch, storage: mem(), ui: {}, hooks: {} });
  ctl3.setLang('ar');
  await ctl3.requestCode('e@f.test');
  assert.equal(r.calls[1].headers['X-MP-Lang'], 'ar');
});

test('AC2 pro-recovery: the mounted card sends its page language', async () => {
  const listeners = {};
  const root = { innerHTML: '', hasAttribute: () => true, setAttribute() {}, addEventListener: (t, fn) => { listeners[t] = fn; }, querySelector: () => null };
  const calls = [];
  const win = { localStorage: mem(), fetch: async (url, opts) => { calls.push(opts); return { status: 200, json: async () => ({ sent: true }) }; } };
  const doc = { getElementById: id => (id === 'access-card' ? root : null), querySelector: () => null };
  assert.ok(mountProRecovery({ lang: 'fr', doc, win, hooks: { isPremium: () => false } }));
  listeners.submit({ target: { closest: () => ({ getAttribute: () => 'email', querySelector: () => ({ value: 'a@b.test' }) }) }, preventDefault() {} });
  await new Promise(r => setTimeout(r, 0));
  assert.equal(calls[0].headers['X-MP-Lang'], 'fr');
  assert.deepEqual(JSON.parse(calls[0].body), { step: 'request', email: 'a@b.test' });
});

// ── AC3: staged templates ───────────────────────────────────────────────────
const STAGED = path.join(ROOT, 'docs/autonomous/reports/staged/OP-13');
const strip = s => s.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

function parseBranches(html) {
  // {{ if eq .Data.lang "xx" }} … {{ else if eq .Data.lang "yy" }} … {{ else }} … {{ end }}
  const re = /\{\{\s*(if|else if)\s+eq\s+\.Data\.lang\s+"([a-z]{2})"\s*\}\}|\{\{\s*else\s*\}\}|\{\{\s*end\s*\}\}/g;
  const tags = [...html.matchAll(re)];
  const branches = {}; let elseText = null;
  for (let i = 0; i < tags.length - 1; i++) {
    const seg = html.slice(tags[i].index + tags[i][0].length, tags[i + 1].index);
    if (tags[i][2]) branches[tags[i][2]] = seg;
    else if (/else\s*\}\}$/.test(tags[i][0])) elseText = seg;
  }
  return { tags, branches, elseText };
}

for (const file of ['magic-link.html', 'confirm-signup.html']) {
  test(`AC3 ${file}: 14 non-empty language blocks, English else, {{ .Token }}, no links/images`, () => {
    const html = fs.readFileSync(path.join(STAGED, file), 'utf8');
    assert.equal((html.match(/\{\{\s*\.Token\s*\}\}/g) || []).length, 1, 'code once, outside the language blocks');
    const tokenAt = html.indexOf('{{ .Token }}');
    assert.match(html.slice(Math.max(0, tokenAt - 300), tokenAt), /font-size:(3\d|[4-9]\d)px/, 'code is large (≥30px)');
    assert.doesNotMatch(html, /href/i); assert.doesNotMatch(html, /<img/i);
    assert.doesNotMatch(html, /<style|<link|<script|src=|url\(/i, 'inline styles only, nothing external');
    const { tags, branches, elseText } = parseBranches(html);
    assert.equal(tags[0][1], 'if'); assert.match(tags.at(-1)[0], /end/);
    assert.ok(tokenAt < tags[0].index, 'code is shared, before the language switch');
    assert.deepEqual(Object.keys(branches).sort(), [...LANGS].sort(), 'one branch per language, no extras');
    for (const lc of LANGS) {
      const text = strip(branches[lc]);
      assert.ok(text.length > 40, `${lc} block has text`);
      assert.match(branches[lc], new RegExp(`lang="${lc}"`), `${lc} block marked with its lang`);
      assert.match(branches[lc], lc === 'ar' ? /dir="rtl"/ : /dir="ltr"/, `${lc} direction`);
      assert.ok(text.includes('Meal Planner'), `${lc} names the product`);
    }
    assert.ok(elseText, 'else branch present');
    const en = strip(elseText);
    assert.equal(en, strip(branches.en), 'else branch is the English block');
    assert.match(en, /Your Meal Planner verification code/);
    assert.match(en, /expires soon/); assert.match(en, /only once/); assert.match(en, /did not request it, ignore this email/);
    assert.match(branches.ar, /[؀-ۿ]/); assert.match(branches.hi, /[ऀ-ॿ]/);
    assert.match(branches.zh, /[一-鿿]/); assert.match(branches.ja, /[぀-ヿ]/);
    assert.match(branches.ko, /[가-힯]/); assert.match(branches.ru, /[Ѐ-ӿ]/);
    const texts = LANGS.filter(l => l !== 'en').map(l => strip(branches[l]));
    assert.equal(new Set(texts).size, texts.length, 'each language has its own text');
    for (const t of texts) assert.notEqual(t, en, 'no untranslated copy of English');
  });
}

test('AC3 README + subjects: paste locations, OTP 6, expiry, Mailtrap fields without credentials, first-language limit', () => {
  const readme = fs.readFileSync(path.join(STAGED, 'README.md'), 'utf8');
  const subjects = fs.readFileSync(path.join(STAGED, 'subjects.md'), 'utf8');
  assert.match(readme, /Authentication → Emails → Templates/);
  assert.match(readme, /Magic Link/); assert.match(readme, /Confirm signup/);
  assert.match(readme, /OTP length:\*\* `6`/); assert.match(readme, /600/);
  for (const f of ['Host', 'Port', 'Username', 'Password', 'Sender email', 'Sender name']) assert.match(readme, new RegExp(`\\| ${f} \\|`));
  assert.match(readme, /Mailtrap/);
  assert.match(readme, /\*\*first\*\* code request/i); assert.match(readme, /English/);
  // Patterns assembled from parts so the repo's own secret scanners (gate + CI grep for the literal
  // prefixes) do not flag this test line itself.
  const STRIPE_LIVE = ['sk', 'live', ''].join('_');
  const SERVICE_KEY_ASSIGN = ['SUPABASE', 'SERVICE', 'ROLE', 'KEY'].join('_') + '=';
  const noCreds = new RegExp(STRIPE_LIVE + '|' + ['sk', 'test', ''].join('_') + '[A-Za-z0-9]{8,}|' + SERVICE_KEY_ASSIGN + '|password:\\s*\\S{6,}', 'i');
  assert.doesNotMatch(readme + subjects, noCreds, 'no credentials');
  assert.match(subjects, /Meal Planner – verification code/);
});
