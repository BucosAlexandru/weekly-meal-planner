// V3 household page (/cont/gospodarie/, plan phase E): the 14-language texts
// (public/js/household-strings.js), the page model and every state it renders
// (public/js/household-dash.js), the pure helpers it leans on
// (public/js/household-core.js) and the link from the user dashboard.
//   node --test tests/account/household-ui.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { HH_STRINGS, hhT } from '../../public/js/household-strings.js';
import { DASH_STRINGS } from '../../public/js/dashboard-strings.js';
import { hhPageState, buildHh, renderHousehold, pickCandidates, relTime } from '../../public/js/household-dash.js';
import { portionsFor, portionFactor, planPayload, standings, listGroups, inviteFromHash, inviteLink, slotMap } from '../../public/js/household-core.js';
import { renderPage, buildModel } from '../../public/js/dashboard.js';

const ROOT = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, ROOT), 'utf8').split('\r\n').join('\n');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];

// ── fixtures ────────────────────────────────────────────────────────────────
const R = (id, en, extra = {}) => ({ id, servings: 4, name: { en, ro: `${en} RO`, ar: `${en} AR` }, time: 30, costRon: 40,
  ingredients: { en: ['200g rice', '1 onion'], ro: ['200g orez', '1 ceapă'] }, ...extra });
const CORPUS = [R(1, 'Spaghetti Carbonara'), R(2, 'Lentil Soup', { costRon: 20 }), R(3, 'Tacos'), R(4, 'Risotto', { costRon: null }),
  R(5, 'Apple Pie', { tipType: 'dessert' }), R(6, 'Pancakes', { category: { en: 'Breakfast' } })];
const ANA = '00000000-0000-4000-8000-00000000000a';
const BOGDAN = '00000000-0000-4000-8000-00000000000b';
const IOANA = '00000000-0000-4000-8000-00000000000c';
const THU = new Date(2026, 11, 17, 12);   // Thursday 17 Dec 2026 (local) → day 4
const WEEK = '2026-12-14';
const HH = (over = {}) => ({
  household: { id: 'h1', name: 'Familia Popescu', children: 1, rev: 7, active: true, my_role: 'admin', me: ANA, ...(over.household || {}) },
  week: WEEK,
  members: [
    { user_id: ANA, display_name: 'Ana Popescu', role: 'admin', joined_at: '2026-12-01T10:00:00Z' },
    { user_id: BOGDAN, display_name: 'Bogdan', role: 'member', joined_at: '2026-12-02T10:00:00Z' },
    { user_id: IOANA, display_name: 'Ioana', role: 'member', joined_at: '2026-12-03T10:00:00Z' },
  ],
  invites: [{ id: 'i1', email: 'bunica@test.local', created_at: '2026-12-15T10:00:00Z', expires_at: '2026-12-22T10:00:00Z' }],
  slots: [
    { slot: 'd4l', recipe_ref: '2', label: 'Lentil Soup', cook_id: null, absent: [] },
    { slot: 'd4c', recipe_ref: '1', label: 'Spaghetti Carbonara', cook_id: BOGDAN, absent: [IOANA] },
    { slot: 'd5c', recipe_ref: null, label: 'Ciorbă <b>de</b> casă', cook_id: ANA, absent: [] },
    { slot: 'd6c', recipe_ref: '4', label: 'Risotto', cook_id: null, absent: [] },
  ],
  polls: [],
  list: [
    { id: 1, label: 'Lapte', qty: '1 l', aisle: 'Lactate', source: 'manual', checked: true, checked_by: BOGDAN, checked_at: '2026-12-17T11:55:00Z' },
    { id: 2, label: 'Ouă', qty: '10', aisle: 'Lactate', source: 'plan', checked: false, checked_by: null, checked_at: null },
    { id: 3, label: 'Pâine <script>x</script>', qty: null, aisle: null, source: 'manual', checked: false, checked_by: null, checked_at: null },
  ],
  ...over,
  ...(over.household ? { household: { id: 'h1', name: 'Familia Popescu', children: 1, rev: 7, active: true, my_role: 'admin', me: ANA, ...over.household } } : {}),
});
const ACCOUNT = (over = {}) => ({ email: 'ana@test.local', profile: { display_name: 'Ana', lang: 'ro', for_whom: 'family', adults: 3, children: 1 },
  premium: { active: true, found: true }, features: { pro: false, household: true }, next: { screen: 'dashboard-household' }, ...over });
const model = (L, hh, extra = {}) => {
  const m = { L, state: 'ok', account: ACCOUNT(), hh, now: THU, week: hh.week, origin: 'https://meal-planner.ro', corpus: CORPUS, images: null,
    localPlanCount: 3, canShare: true, offline: false, ui: {}, ...extra };
  m.hhv = buildHh({ L, hh, corpus: CORPUS, now: THU });
  return m;
};
const ids = html => [...html.matchAll(/\sid="([^"]+)"/g)].map(x => x[1]);
const noHoles = (html, where) => assert.doesNotMatch(html, /undefined|NaN|\[object |\{\w+\}/, `${where}: no holes`);

// ── strings ─────────────────────────────────────────────────────────────────
test('household texts: 14 languages, same keys, nothing empty, same placeholders, no markup', () => {
  const keys = Object.keys(HH_STRINGS.ro);
  const ph = s => (s.match(/\{\w+\}/g) || []).sort().join(',');
  assert.deepEqual(Object.keys(HH_STRINGS).sort(), [...LANGS].sort());
  for (const l of LANGS) {
    assert.deepEqual(Object.keys(HH_STRINGS[l]).sort(), [...keys].sort(), `${l}: same keys`);
    for (const k of keys) {
      const s = HH_STRINGS[l][k];
      assert.equal(typeof s, 'string', `${l}.${k}`);
      assert.ok(s.trim().length > 0, `${l}.${k} not empty`);
      assert.equal(ph(s), ph(HH_STRINGS.en[k]), `${l}.${k}: same placeholders as English`);
      assert.doesNotMatch(s, /[<>]/, `${l}.${k}: no markup`);
    }
  }
});

test('household texts: every language is really translated (not English copies)', () => {
  const same = ['minus', 'plus', 'min'];        // symbols / "{n} min" are legitimately identical in some languages
  // reviewed words that are spelled the same as in English
  const sameWord = { ro: ['roleAdmin'], fr: ['navVote', 'inviteEyebrow'] };
  for (const l of LANGS.filter(x => x !== 'en')) {
    const copies = Object.keys(HH_STRINGS.en).filter(k => !same.includes(k) && !(sameWord[l] || []).includes(k) && HH_STRINGS[l][k] === HH_STRINGS.en[k]);
    assert.deepEqual(copies, [], `${l}: keys still in English`);
  }
});

test('household page: every text key it uses exists', () => {
  const src = read('public/js/household-dash.js');
  const used = new Set();
  for (const re of [/hhT\(L, '([A-Za-z_]+)'/g, /btn\(L, '[a-z-]+', '([A-Za-z_]+)'/g, /(?:message\(m, |key: |okKey: )'([A-Za-z_]+)'/g]) {
    for (const x of src.matchAll(re)) used.add(x[1]);
  }
  const missing = [...used].filter(k => !(k in HH_STRINGS.en));
  assert.deepEqual(missing, []);
  // every error the API can answer has a text (api/_lib/household.js mapDbError + handler)
  const apiErr = new Set([...read('api/_lib/household.js').matchAll(/'([a-z_]+)'/g)].map(x => x[1]));
  for (const code of ['invite_unknown', 'invite_expired', 'invite_used', 'invite_revoked', 'invite_other_email', 'already_in_household', 'already_member',
    'premium_needed', 'admin_only', 'last_admin', 'use_leave', 'poll_exists', 'poll_closed', 'list_full', 'household_full', 'too_many_invites',
    'not_found', 'no_household', 'invalid_field', 'missing_field', 'invalid_email', 'invalid_week', 'rate_limited']) {
    assert.ok(code in HH_STRINGS.en, `${code} has a text`);
  }
  assert.ok(apiErr.size > 0);
});

test('dashboard: household link texts in 14 languages', () => {
  for (const l of LANGS) for (const k of ['navHousehold', 'hhCardText', 'hhCardBtn']) assert.ok(DASH_STRINGS[l][k]?.trim(), `${l}.${k}`);
  assert.equal(DASH_STRINGS.ar.navHousehold, 'الأسرة', 'each language got its own block');
  assert.equal(DASH_STRINGS.ko.hhCardBtn, '가족 열기');
});

test('hhT fills placeholders and falls back to English, then the key', () => {
  assert.equal(hhT('ro', 'votesN', { n: 3 }), 'Voturi: 3');
  assert.equal(hhT('xx', 'retry'), 'Try again');
  assert.equal(hhT('ro', 'no_such_key'), 'no_such_key');
  assert.equal(hhT('ro', 'votesN'), 'Voturi: {n}', 'without values the placeholder stays');
});

// ── pure helpers ────────────────────────────────────────────────────────────
test('portions: adults present + children; factor against the recipe servings', () => {
  const ms = [{ user_id: 'a' }, { user_id: 'b' }, { user_id: 'c' }];
  assert.deepEqual(portionsFor(ms, ['c'], 1), { adults: 2, children: 1, total: 3 });
  assert.deepEqual(portionsFor(ms, null, 0), { adults: 3, children: 0, total: 3 });
  assert.equal(portionFactor(3, 4), 0.75);
  assert.equal(portionFactor(6, null), 1.5, 'default 4 servings');
  assert.equal(portionFactor(0, 4), 0);
});

test('plan payload, standings, list groups, invitation links', () => {
  const p = planPayload({ d1l: { recipeId: 12, en: 'Soup' }, d2c: { raw: 'Leftovers' } }, s => s.en || '');
  assert.deepEqual(p.d1l, { ref: '12', label: 'Soup' });
  assert.deepEqual(p.d2c, { ref: null, label: 'Leftovers' });
  assert.equal(p.d7c, null);
  assert.equal(Object.keys(p).length, 14);
  assert.deepEqual(standings({ candidates: ['1', '2', '3'], labels: ['A', 'B', 'C'], counts: { 3: 2, 2: 2 } }).map(x => x.ref), ['2', '3', '1'], 'tie keeps the earlier one first');
  assert.deepEqual(listGroups([{ aisle: null }, { aisle: 'X' }]).map(g => g.aisle), ['X', '']);
  const tok = 'A'.repeat(43);
  assert.equal(inviteFromHash(`#i=${tok}`), tok);
  assert.equal(inviteFromHash('#i=short'), null);
  assert.equal(inviteFromHash(`?i=${tok}`), null, 'never from the query string');
  assert.equal(inviteLink('https://meal-planner.ro', tok, 'ro'), `https://meal-planner.ro/cont/gospodarie/?lang=ro#i=${tok}`);
  assert.equal(slotMap([{ slot: 'zz' }]).d1l.recipe_ref, null, 'unknown slots ignored');
});

test('vote suggestions: distinct main meals only', () => {
  let i = 0;
  const rnd = () => [0.01, 0.01, 0.5, 0.99, 0.3][i++ % 5];
  const out = pickCandidates(CORPUS, 3, rnd);
  assert.equal(out.length, 3);
  assert.equal(new Set(out.map(r => r.id)).size, 3);
  assert.ok(out.every(r => ![5, 6].includes(r.id)), 'no desserts or breakfasts');
  assert.deepEqual(pickCandidates(CORPUS, 1, () => 0, [1]).map(r => r.id), [2], 'exclude works');
  assert.equal(pickCandidates([R(5, 'Pie', { tipType: 'dessert' })], 3).length, 0, 'no endless loop on a tiny pool');
});

test('relative times come from Intl in the page language', () => {
  const now = Date.parse('2026-12-17T12:00:00Z');
  assert.match(relTime('2026-12-17T11:55:00Z', 'en', now), /5 minutes ago/);
  assert.match(relTime('2026-12-17T11:55:00Z', 'ro', now), /5 minute/);
  assert.equal(relTime('nope', 'en', now), '');
});

// ── page states ─────────────────────────────────────────────────────────────
test('page state: every answer leads somewhere', () => {
  const ok = { household: {} };
  assert.equal(hhPageState({ status: 404 }), 'notEnabled');
  assert.equal(hhPageState({ status: 401 }), 'signedOut');
  assert.equal(hhPageState({ status: 401, token: 't' }), 'invite');
  assert.equal(hhPageState({ status: 0 }), 'error');
  assert.equal(hhPageState({ status: 500 }), 'error');
  assert.equal(hhPageState({ status: 200, hh: { household: null }, account: ACCOUNT() }), 'create');
  assert.equal(hhPageState({ status: 200, hh: { household: null }, account: ACCOUNT({ premium: { active: false } }) }), 'needPremium');
  assert.equal(hhPageState({ status: 200, hh: ok, token: 't', preview: { status: 'ok' } }), 'invite');
  assert.equal(hhPageState({ status: 200, hh: ok }), 'ok');
});

test('model: portions, cook, cost, last tick and the week', () => {
  const v = buildHh({ L: 'ro', hh: HH(), corpus: CORPUS, now: THU });
  const dinner = v.meals.find(x => x.id === 'd4c');
  assert.equal(v.today, 4);
  assert.deepEqual(dinner.portions, { adults: 2, children: 1, total: 3 }, 'Ioana away, one child');
  assert.equal(dinner.cook.display_name, 'Bogdan');
  assert.equal(dinner.cost, 30, '40 RON for 4 → 3 portions');
  assert.equal(v.planned, 4);
  assert.equal(v.unpriced, 2, 'free text and a recipe without price');
  assert.equal(v.listDone, 1);
  assert.equal(v.lastChecked.id, 1);
  assert.equal(v.voteWeek, WEEK, 'Thursday: this Saturday');
});

test('ok page in ro, en and ar: all sections, no holes, unique ids, escaped free text', () => {
  for (const L of ['ro', 'en', 'ar']) {
    const html = renderHousehold(model(L, HH()));
    noHoles(html, L);
    const all = ids(html);
    assert.equal(new Set(all).size, all.length, `${L}: ids unique (${all.filter((x, i) => all.indexOf(x) !== i)})`);
    for (const id of ['hh-main', 'hh-plan', 'hh-list', 'hh-vote', 'hh-members', 'hh-invite']) assert.ok(all.includes(id), `${L}: #${id}`);
    assert.doesNotMatch(html, /<script>|<b>de<\/b>/, `${L}: no markup from data`);
    assert.match(html, /Ciorbă &lt;b&gt;de&lt;\/b&gt; casă/);
    assert.match(html, /Pâine &lt;script&gt;x&lt;\/script&gt;/);
    assert.match(html, /aria-current="date"/);
    assert.ok(!/<button(?![^>]*type=)/.test(html), `${L}: every button has a type`);
    assert.ok(html.includes(hhT(L, 'listProgress', { done: L === 'ar' ? (1).toLocaleString('ar') : '1', total: L === 'ar' ? (3).toLocaleString('ar') : '3' })), `${L}: list progress`);
  }
  const ro = renderHousehold(model('ro', HH()));
  assert.match(ro, /Azi la cină gătește Bogdan\./);
  assert.match(ro, /Lipsesc: Ioana/);
  assert.match(ro, /bifat de Bogdan/);
  assert.match(ro, /bunica@test\.local/, 'admin sees the open invitation');
  assert.match(ro, /Pune planul meu ca plan comun/);
  assert.match(ro, /Propune 3 rețete/);
});

test('member (not admin): no invitation card, no role tools, can mark only themself', () => {
  const html = renderHousehold(model('ro', HH({ household: { my_role: 'member', me: BOGDAN } })));
  assert.doesNotMatch(html, /id="hh-invite"/);
  assert.doesNotMatch(html, /bunica@test\.local/, 'invitations are for admins only');
  assert.doesNotMatch(html, /data-hh-act="remove-ask"/);
  assert.doesNotMatch(html, /data-hh-cook=/, 'no cook picker');
  const pres = [...html.matchAll(/<button type="button" class="hh-pres[^"]*" data-hh-act="present" data-slot="d4c" data-user="([^"]+)"[^>]*>/g)];
  assert.equal(pres.length, 3);
  for (const [tag, user] of pres) assert.equal(/ disabled/.test(tag), user !== BOGDAN, `toggle for ${user}`);
  assert.match(html, /Nu mai gătesc|Gătesc eu|Gătește:/);
});

test('read-only household (Premium lapsed): everything visible, no write controls', () => {
  const html = renderHousehold(model('ro', HH({ household: { active: false } })));
  assert.match(html, /Premium-ul gospodăriei nu mai e activ/);
  assert.match(html, /Lapte/);
  assert.doesNotMatch(html, /data-hh-form="add"|data-hh-form="invite"|data-hh-act="use-plan"|data-hh-act="suggest"/);
  assert.doesNotMatch(html, /data-hh-act="remove-item"/);
  for (const m of html.matchAll(/<button[^>]*data-hh-act="(check|present)"[^>]*>/g)) assert.match(m[0], / disabled/);
  assert.match(html, /data-hh-act="leave-ask"/, 'leaving stays possible');
});

test('offline: banner, writes disabled', () => {
  const html = renderHousehold(model('en', HH(), { offline: true }));
  assert.match(html, /You are offline/);
  assert.doesNotMatch(html, /data-hh-form="add"/);
});

test('vote: open poll with my vote, admin close; closed poll shows the winner', () => {
  const poll = { week: WEEK, candidates: ['1', '2', '3'], labels: ['Spaghetti Carbonara', 'Lentil Soup', 'Tacos'], closes_at: '2026-12-18T18:00:00Z', closed_at: null, winner: null,
    counts: { 2: 2, 1: 1 }, voters: 3, mine: '2' };
  const html = renderHousehold(model('en', HH({ polls: [poll] })));
  assert.match(html, /Lentil Soup<\/b><small>Votes: 2/);
  assert.match(html, /✓ Your vote/);
  assert.equal((html.match(/data-hh-act="vote"/g) || []).length, 2, 'can switch to the other two');
  assert.match(html, /data-hh-act="poll-close"/);
  assert.match(html, /The vote closes Friday/);
  assert.match(html, /decided by vote/);
  const closed = renderHousehold(model('en', HH({ polls: [{ ...poll, closed_at: '2026-12-18T18:00:00Z', winner: '2' }] })));
  assert.match(closed, /Lentil Soup won/);
  const none = renderHousehold(model('en', HH({ polls: [{ ...poll, closed_at: '2026-12-18T18:00:00Z', winner: null }] })));
  assert.match(none, /ended with no votes/);
  const sug = renderHousehold(model('ro', HH(), { ui: { suggest: [CORPUS[0], CORPUS[1], CORPUS[2]] } }));
  assert.equal((sug.match(/data-hh-act="suggest-one"/g) || []).length, 3);
  assert.match(sug, /data-hh-act="poll-start"/);
});

test('confirmations: use-plan, remove member, leave (last member warning)', () => {
  const up = renderHousehold(model('ro', HH(), { ui: { confirm: { kind: 'use-plan' } } }));
  assert.match(up, /Înlocuiești mesele din planul comun/);
  assert.match(up, /data-hh-act="use-plan-yes"/);
  const rm = renderHousehold(model('ro', HH(), { ui: { confirm: { kind: 'remove', user: BOGDAN } } }));
  assert.match(rm, /Scoți pe Bogdan din gospodărie\?/);
  const solo = HH({ members: [HH().members[0]] });
  const lv = renderHousehold(model('ro', solo, { ui: { confirm: { kind: 'leave' } } }));
  assert.match(lv, /se șterg definitiv/);
  const lv2 = renderHousehold(model('ro', HH(), { ui: { confirm: { kind: 'leave' } } }));
  assert.match(lv2, /Planul tău din planner rămâne/);
  const noPlan = renderHousehold(model('ro', HH(), { localPlanCount: 0 }));
  assert.match(noPlan, /<button type="button" class="d-btn o" data-hh-act="use-plan" disabled>/);
});

test('invitation created: link with the secret only after #, mailto and share', () => {
  const tok = 'Tk_' + 'a'.repeat(40);
  const html = renderHousehold(model('ro', HH(), { ui: { invite: { token: tok, email: 'bunica@test.local' } } }));
  assert.match(html, new RegExp(`value="https://meal-planner\\.ro/cont/gospodarie/\\?lang=ro#i=${tok}"`));
  assert.match(html, /href="mailto:bunica%40test\.local\?subject=/);
  assert.match(html, /data-hh-act="share-link"/);
  assert.doesNotMatch(html, new RegExp(`[?&]i=${tok}`), 'never in a query string');
  const noShare = renderHousehold(model('ro', HH(), { canShare: false, ui: { invite: { token: tok, email: null } } }));
  assert.doesNotMatch(noShare, /share-link/);
  assert.match(noShare, /href="mailto:\?subject=/);
});

test('action messages: errors are alerts, successes are status; shown in the section they came from', () => {
  const err = renderHousehold(model('en', HH(), { ui: { msg: { kind: 'err', key: 'last_admin' } } }));
  assert.match(err, /<div class="hh-live"><p class="pr-msg pr-msg--err" role="alert">The household needs at least one administrator/, 'no section: at the top');
  const ok = renderHousehold(model('en', HH(), { ui: { msg: { kind: 'ok', key: 'voteSaved', at: 'hh-vote' } } }));
  assert.match(ok, /id="hh-vote"[^]*?<div class="hh-msg"><p class="pr-msg pr-msg--ok" role="status">Your vote is saved/, 'inside the vote card');
  assert.match(ok, /<div class="hh-live"><\/div>/, 'not repeated at the top');
  assert.equal((ok.match(/Your vote is saved/g) || []).length, 1);
  for (const at of ['hh-today', 'hh-plan', 'hh-list', 'hh-members', 'hh-invite']) {
    const html = renderHousehold(model('ro', HH(), { ui: { msg: { kind: 'ok', key: 'saved', at } } }));
    assert.match(html, new RegExp(`id="${at}"[^]*?<div class="hh-msg"><p[^>]*>Salvat\\.`), at);
  }
});

test('other screens in every language: loading, off, error, signed out, create, need Premium, invite', () => {
  for (const L of LANGS) {
    const base = { L, now: THU, ui: {}, account: null };
    for (const state of ['loading', 'notEnabled', 'error', 'signedOut', 'needPremium']) {
      const html = renderHousehold({ ...base, state });
      noHoles(html, `${L}/${state}`);
      assert.match(html, /id="hh-main"/);
    }
    assert.match(renderHousehold({ ...base, state: 'error', offline: true }), new RegExp(hhT(L, 'offlineLoad').slice(0, 12).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(renderHousehold({ ...base, state: 'signedOut' }), /id="access-card"|acct-/, `${L}: the sign-in box is embedded`);
    const create = renderHousehold({ ...base, state: 'create', account: ACCOUNT() });
    noHoles(create, `${L}/create`);
    assert.match(create, /data-hh-form="create"/);
    assert.match(create, new RegExp(`value="${hhT(L, 'hhNameDefault')}"`));
    // invitation: signed out (preview + sign-in), signed in (accept form), and each dead link
    const prev = { status: 'ok', household_name: 'Casa <i>Mare</i>', inviter: 'Ana', for_email: true };
    const out = renderHousehold({ ...base, state: 'invite', preview: prev });
    noHoles(out, `${L}/invite-out`);
    assert.match(out, /Casa &lt;i&gt;Mare&lt;\/i&gt;/);
    assert.doesNotMatch(out, /<i>Mare<\/i>/);
    assert.match(out, /acct-|access-card/);
    const inn = renderHousehold({ ...base, state: 'invite', preview: prev, account: ACCOUNT() });
    assert.match(inn, /data-hh-form="accept"/);
    for (const st of ['expired', 'used', 'revoked', 'unknown', 'weird', 'limited']) {
      const dead = renderHousehold({ ...base, state: 'invite', preview: { status: st }, account: ACCOUNT() });
      const key = st === 'limited' ? 'rate_limited' : `invite_${['expired', 'used', 'revoked'].includes(st) ? st : 'unknown'}`;
      assert.ok(dead.includes(hhT(L, key).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').slice(0, 20)) || dead.includes(hhT(L, key).slice(0, 10)), `${L}/${st}`);
      assert.doesNotMatch(dead, /data-hh-form="accept"/);
    }
  }
});

test('Arabic: page language stays on the root; names isolated with dir=auto', () => {
  const html = renderHousehold(model('ar', HH()));
  assert.match(html, /<b dir="auto">Ana Popescu/);
  assert.match(html, /الأسرة/);
  assert.match(html, /Spaghetti Carbonara AR/, 'recipe names from the pack, in Arabic');
});

// ── wiring ──────────────────────────────────────────────────────────────────
test('page file: noindex, no referrer, the household script and styles', () => {
  const html = read('public/cont/gospodarie/index.html');
  assert.match(html, /<meta name="robots" content="noindex,nofollow">/);
  assert.match(html, /<meta name="referrer" content="no-referrer">/);
  assert.match(html, /src="\/js\/household-dash\.js"/);
  assert.match(html, /href="\/css\/household\.css"/);
  assert.match(html, /id="hh-root"/);
  assert.doesNotMatch(read('public/sitemap.xml'), /gospodarie/, 'not in the sitemap');
  const src = read('public/js/household-dash.js');
  assert.match(src, /history\.replaceState\(null, '', win\.location\.pathname \+ win\.location\.search\)/, 'the secret leaves the address bar');
  assert.match(src, /sessionStorage/, 'kept for this tab only');
  assert.match(src, /addEventListener\('hashchange', \(\) => \{ if \(takeToken\(\)\) load\(\); \}\)/, 'a link opened on the already-open page is taken too');
  assert.doesNotMatch(src, /localStorage\.setItem\([^)]*INVITE/, 'never in long-lived storage');
  assert.doesNotMatch(src, /recipes\.js'|recipes-meta\.js'/, 'never the 33 MB recipe file');
});

test('user dashboard: household link only when the server switched it on', () => {
  const on = renderPage(buildModel({ L: 'ro', account: ACCOUNT(), state: 'ok', now: THU, corpus: CORPUS, store: {} }));
  assert.match(on, /href="\/cont\/gospodarie\/\?lang=ro"/);
  assert.match(on, /Deschide gospodăria/);
  const off = renderPage(buildModel({ L: 'ro', account: ACCOUNT({ features: { pro: false, household: false } }), state: 'ok', now: THU, corpus: CORPUS, store: {} }));
  assert.doesNotMatch(off, /gospodarie/);
  assert.match(off, /Gospodăria comună/, 'the "coming later" line stays while the switch is off');
});

test('header: household name and badge only on the household screen (not after being removed)', () => {
  const m = model('ro', HH());
  assert.match(renderHousehold(m), /Premium pentru gospodărie/);
  const after = renderHousehold({ ...m, state: 'needPremium' });
  assert.doesNotMatch(after, /Premium pentru gospodărie|Ana Popescu/);
  assert.match(after, />Ana</, 'the account name instead');
});

test('list aisles kept as category ids are shown in each reader’s language', async () => {
  const { shoppingCategoryLabel } = await import('../../public/js/shopping-list.js');
  const hh = HH({ list: [{ id: 9, label: 'Ceapă', qty: '2', aisle: 'cat:vegetables', source: 'plan', checked: false, checked_by: null, checked_at: null }] });
  for (const L of ['ro', 'ar', 'ja']) {
    const html = renderHousehold(model(L, hh, { aisleName: id => shoppingCategoryLabel(id, L) }));
    assert.ok(html.includes(`>${shoppingCategoryLabel('vegetables', L)}</p>`), L);
    assert.doesNotMatch(html, /cat:vegetables<\/p>/);
  }
  const noLabels = renderHousehold(model('en', hh));
  assert.match(noLabels, /<p class="d-aisle" dir="auto">Other<\/p>/, 'labels not loaded yet: a neutral heading, never the raw id');
  assert.equal(shoppingCategoryLabel('nope', 'ro'), null);
});

test('review fixes: presence keeps one name (state in aria-pressed); language label translated; focus kept on selects; invitation not forced again', () => {
  const html = renderHousehold(model('ro', HH()));
  assert.match(html, /aria-pressed="true" aria-label="Ana Popescu la masă" title="Ana Popescu e la masă \(apasă dacă lipsește\)"/);
  assert.match(html, /<span class="pr-sr">Limba<\/span>/);
  assert.match(renderHousehold(model('ja', HH())), /<span class="pr-sr">言語<\/span>/);
  const src = fs.readFileSync(new URL('../../public/js/household-dash.js', import.meta.url), 'utf8');
  assert.match(src, /if \(el\.hasAttribute\('data-hh-cook'\)\) return/, 'the cook select keeps focus across polling redraws');
  assert.match(src, /if \(el\.hasAttribute\('data-hh-lang'\)\) return 'select\[data-hh-lang\]'/);
  assert.match(src, /state === 'invite' && r\.body\?\.household\) \{ try \{ tabStore && tabStore\.removeItem\(INVITE_KEY\)/);
  assert.match(src, /weekOf\(new Date\(\)\) !== model\.week\) \{ await load\(\); return; \}/, 'a new week reloads');
});
