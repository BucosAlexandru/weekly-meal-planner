// V3 account menu (owner, 2026-12-15): one profile button; the dashboard,
// plan, list, history, household, profile, data and sign-out open from it.
//   node --test tests/account/profile-menu.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { profileMenuHtml, menuItems, siteLinksHtml, SITE_LINKS, MENU_LABEL, initials, pmFocusKey } = await import('../../public/js/profile-menu.js');
const { renderPage, buildModel } = await import('../../public/js/dashboard.js');
const { renderHousehold } = await import('../../public/js/household-dash.js');

const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const ACC = (over = {}) => ({ email: 'ana@example.test', profile: { kind: 'premium', display_name: 'Ana Test' }, premium: { active: true, found: true },
  features: { pro: false, household: true, sync: true }, next: { screen: 'dashboard-household' }, ...over });

test('every language: menu label, site links that exist on disk, and every item has its own text', () => {
  for (const L of LANGS) {
    assert.ok(MENU_LABEL[L]?.includes('{name}'), `${L} label`);
    const [plans, , recipes] = SITE_LINKS[L];
    for (const href of [plans, recipes]) assert.ok(readFileSync(new URL(`../../public${href}index.html`, import.meta.url)), `${L} ${href}`);
    const it = menuItems({ L, account: ACC() });
    for (const x of [...it.mine, ...it.site, ...it.acct, it.out]) assert.ok(typeof x.label === 'string' && x.label.trim() && !/undefined|\{/.test(x.label), `${L}.${x.id}`);
    if (L !== 'en') assert.notEqual(it.mine[0].label, menuItems({ L: 'en', account: ACC() }).mine[0].label, `${L} is translated`);
  }
  // the generated homepages carry exactly these links (one source of truth with the site header)
  for (const L of LANGS) {
    const home = readFileSync(new URL(`../../public/${L}/index.html`, import.meta.url), 'utf8');
    assert.match(home, new RegExp(`id="nav-plans" href="${SITE_LINKS[L][0]}">📅 ${SITE_LINKS[L][1]}<`), `${L} plans link`);
    assert.match(home, new RegExp(`id="nav-recipes" href="${SITE_LINKS[L][2]}">🍽️ ${SITE_LINKS[L][3]}<`), `${L} recipes link`);
  }
});

test('the panel: the account links in order, household only when switched on, profile hidden for Pro, sign-out last', () => {
  const ids = a => [...a.mine, ...a.site, ...a.acct, a.out].map(x => x.id);
  assert.deepEqual(ids(menuItems({ L: 'ro', account: ACC() })), ['dashboard', 'plan', 'list', 'history', 'household', 'menus', 'recipes', 'profile', 'data', 'signout']);
  assert.ok(!ids(menuItems({ L: 'ro', account: ACC({ features: { household: false } }) })).includes('household'));
  assert.ok(!ids(menuItems({ L: 'ro', account: ACC({ profile: { kind: 'pro', display_name: 'Dr. Ion' } }) })).includes('profile'));
  const it = menuItems({ L: 'ro', account: ACC(), current: 'household' });
  assert.equal(it.mine.find(x => x.current)?.id, 'household');
  assert.equal(it.out.href, '/ro/?acct=signout#access-card');
  assert.equal(it.acct.find(x => x.id === 'data').href, '/ro/?acct=data#access-card');
  assert.equal(it.mine.find(x => x.id === 'dashboard').href, '/cont/?lang=ro');
});

test('the button: closed by default, accessible name, escaped, open state survives a re-render', () => {
  const html = profileMenuHtml({ L: 'ro', account: ACC(), name: 'Ana <b>', status: 'Premium activ', badge: '⭐ Premium' });
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /aria-haspopup="true" aria-expanded="false" aria-controls="pm-panel"/);
  assert.match(html, /aria-label="Meniul contului: Ana &lt;b&gt;"/);
  assert.doesNotMatch(html, /<b>Ana <b>/);
  assert.match(html, /class="pm-panel" id="pm-panel" hidden>/);
  assert.match(html, /ana@example\.test/);
  const open = profileMenuHtml({ L: 'ro', account: ACC(), name: 'Ana', open: true });
  assert.match(open, /data-open/);
  assert.match(open, /aria-expanded="true"/);
  assert.doesNotMatch(open, /id="pm-panel" hidden/);
  assert.equal(profileMenuHtml({ L: 'ro', account: null }), '', 'signed out: no button');
  assert.equal(initials('Ana Test'), 'AT');
  assert.equal(initials('ana@example.test'), 'AN');
  assert.equal(initials(''), '★');
});

test('dashboard header: clean (site links + language + profile button); account links only inside the panel', () => {
  const html = renderPage(buildModel({ L: 'ro', account: ACC(), state: 'ok', now: new Date('2026-12-15T10:00:00Z'), corpus: [], store: {} }));
  const hdr = html.slice(html.indexOf('<header'), html.indexOf('</header>'));
  assert.doesNotMatch(hdr, /class="d-nav"/, 'the old row of account links is gone');
  const outside = hdr.replace(/<div class="pm-panel"[\s\S]*$/, '');
  assert.doesNotMatch(outside, /Istoric|Gospodăria|#planner-heading/, 'nothing of the account sits in the header itself');
  assert.match(outside, /\/ro\/meniu-saptamanal\/.*Meniuri/);
  assert.match(outside, /data-pm-toggle/);
  assert.match(hdr, /data-pm-item="dashboard" href="\/cont\/\?lang=ro" aria-current="page"/);
  assert.match(hdr, /data-pm-item="household"/);
});

test('household header: same button, household marked as the current page, no section links in the header', () => {
  const html = renderHousehold({ L: 'ro', state: 'needPremium', account: ACC(), ui: {} });
  const hdr = html.slice(html.indexOf('<header'), html.indexOf('</header>'));
  assert.doesNotMatch(hdr, /class="d-nav"/);
  assert.match(hdr, /data-pm-item="household" href="\/cont\/gospodarie\/\?lang=ro" aria-current="page"/);
});

test('sync switched on: the header says nothing about devices until the sync state is known (no "comes later" flash)', () => {
  const m = buildModel({ L: 'ro', account: ACC(), state: 'ok', now: new Date('2026-12-15T10:00:00Z'), corpus: [], store: {} });
  assert.doesNotMatch(renderPage(m), /vine într-o etapă următoare\.<\/p>/);
  const off = buildModel({ L: 'ro', account: ACC({ features: { household: true, sync: false } }), state: 'ok', now: new Date('2026-12-15T10:00:00Z'), corpus: [], store: {} });
  assert.match(renderPage(off), /Sincronizarea între dispozitive vine într-o etapă următoare/, 'switch off: the old note stays true');
});

test('focus key for re-renders', () => {
  const fake = (attrs, inMenu = true) => ({ closest: s => (s === '[data-pm]' && inMenu ? {} : null), hasAttribute: a => a in attrs, getAttribute: a => attrs[a] ?? null });
  assert.equal(pmFocusKey(fake({ 'data-pm-toggle': '' })), '[data-pm-toggle]');
  assert.equal(pmFocusKey(fake({ 'data-pm-item': 'list' })), '[data-pm-item="list"]');
  assert.equal(pmFocusKey(fake({}, false)), null);
  assert.equal(pmFocusKey(null), null);
});

test('site header (homepage): the box adds the button when signed in; ?acct=data / ?acct=signout are handled', () => {
  const acc = readFileSync(new URL('../../public/js/account.js', import.meta.url), 'utf8');
  assert.match(acc, /function headerMenu\(state, L\)/);
  assert.match(acc, /wants === 'data'\) ctl\.openData\(\)/);
  assert.match(acc, /wants === 'signout'\) ctl\.signOut\(\)/);
  const css = readFileSync(new URL('../../public/css/profile-menu.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(max-width: 640px\)[\s\S]*\.pm-sitenav \{ display: none; \}/, 'phone: site links move into the panel');
  assert.match(css, /inset-inline-end/, 'mirrors in Arabic');
  assert.ok(siteLinksHtml('ar').includes('/ar/wasafat/'));
});
