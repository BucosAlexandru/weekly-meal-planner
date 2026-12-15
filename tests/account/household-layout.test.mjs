// Household page, owner's notes of 2026-12-15:
//  - the shared list must end somewhere: it scrolls inside its own box;
//  - "a câștigat Sisig, ce este?": the closed vote says what was voted, shows
//    the winning dish (photo, origin, one line, recipe link) and the results;
//  - the person arranges the page: fold, move up / down / other column, drag.
//   node --test tests/account/household-layout.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { HH_STRINGS, hhT } from '../../public/js/household-strings.js';
import { buildHh, renderHousehold } from '../../public/js/household-dash.js';
import {
  LAYOUT_KEY, MOVABLE, DEFAULT_LAYOUT, normalizeLayout, moveSection, dropSection, toggleFold, canMove, flatOrder, readLayout, saveLayout, isDefault,
} from '../../public/js/household-layout.js';

const ROOT = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, ROOT), 'utf8').split('\r\n').join('\n');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const ALL = ['hh-today', 'hh-plan', 'hh-vote', 'hh-list', 'hh-members', 'hh-invite'];

// ── fixtures (same shape as household-ui.test.mjs) ──────────────────────────
const R = (id, en, extra = {}) => ({ id, servings: 4, name: { en, ro: `${en} RO`, ar: `${en} AR` }, time: 30, costRon: 40, ...extra });
const CORPUS = [
  R(1, 'Spaghetti Carbonara', { origin: { en: 'Italy', ro: 'Italia' } }),
  R(2, 'Sisig', { origin: { en: 'Philippines', ro: 'Filipine' }, originText: { en: 'Sisig is the spicy, sizzling dish from Angeles in Pampanga provin', ro: 'Sisig este felul picant și sfârâind din Angeles, Pampanga.' } }),
  R(3, 'Tacos'),
];
const ANA = '00000000-0000-4000-8000-00000000000a';
const BOGDAN = '00000000-0000-4000-8000-00000000000b';
const THU = new Date(2026, 11, 17, 12);
const WEEK = '2026-12-14';
const LIST = Array.from({ length: 60 }, (_, i) => ({ id: i + 1, label: `Item ${i + 1}`, qty: null, aisle: i < 30 ? 'Legume' : 'Lactate', source: 'plan', checked: false, checked_by: null, checked_at: null }));
const HH = (over = {}) => ({
  household: { id: 'h1', name: 'Familia', children: 0, rev: 1, active: true, my_role: 'admin', me: ANA, ...(over.household || {}) },
  week: WEEK,
  members: [{ user_id: ANA, display_name: 'Ana', role: 'admin' }, { user_id: BOGDAN, display_name: 'Bogdan', role: 'member' }],
  invites: [], slots: [{ slot: 'd6c', recipe_ref: '2', label: 'Sisig', cook_id: null, absent: [] }], polls: [], list: LIST,
  ...over,
  ...(over.household ? { household: { id: 'h1', name: 'Familia', children: 0, rev: 1, active: true, my_role: 'admin', me: ANA, ...over.household } } : {}),
});
const ACCOUNT = { email: 'ana@test.local', profile: { display_name: 'Ana' }, premium: { active: true }, features: { household: true } };
const model = (L, hh, extra = {}) => {
  const m = { L, state: 'ok', account: ACCOUNT, hh, now: THU, week: WEEK, origin: 'https://meal-planner.ro', corpus: CORPUS, images: { 2: 'https://img.test/sisig.jpg' },
    localPlanCount: 0, canShare: false, offline: false, ui: {}, ...extra };
  m.hhv = buildHh({ L, hh, corpus: CORPUS, now: THU });
  return m;
};
const order = html => [...html.matchAll(/data-hh-sec="([^"]+)"/g)].map(x => x[1]);
const colOf = (html, c) => { const s = html.indexOf(`data-hh-col="${c}"`); const e = c === 'a' ? html.indexOf('data-hh-col="b"') : html.length; return order(html.slice(s, e)); };
const POLL = { week: WEEK, candidates: ['1', '2', '3'], labels: ['Spaghetti Carbonara', 'Sisig', 'Tacos'], closes_at: '2026-12-18T18:00:00Z', closed_at: '2026-12-18T18:00:00Z', winner: '2', counts: { 2: 2, 1: 1 }, voters: 3, mine: '2' };

// ── arrangement (pure) ──────────────────────────────────────────────────────
test('layout: anything stored that is broken, old or foreign falls back safely, nothing lost or doubled', () => {
  assert.deepEqual(normalizeLayout(null), { a: [...DEFAULT_LAYOUT.a], b: [...DEFAULT_LAYOUT.b], folded: [] });
  assert.deepEqual(normalizeLayout('{not json'), normalizeLayout(null));
  assert.deepEqual(normalizeLayout({ a: 'x', b: [] }), normalizeLayout(null));
  const l = normalizeLayout(JSON.stringify({ a: ['hh-list', 'hh-list', 'evil', 'hh-vote'], b: ['hh-vote', 'hh-today'], folded: ['hh-plan', 'hh-plan', '<x>'] }));
  assert.deepEqual(l.a, ['hh-list', 'hh-vote', 'hh-plan']);           // the unknown plan goes back to its own column
  assert.deepEqual(l.b, ['hh-today', 'hh-members', 'hh-invite']);
  assert.deepEqual(l.folded, ['hh-plan']);
  assert.deepEqual([...l.a, ...l.b].sort(), [...MOVABLE].sort());
  assert.ok(isDefault(null) && !isDefault(l));
});

test('layout: up / down inside a column, across the edge into the other one (one line on a phone), other column', () => {
  let l = normalizeLayout(null);
  assert.equal(canMove(l, 'hh-today', 'up'), false);
  assert.equal(canMove(l, 'hh-invite', 'down'), false);
  l = moveSection(l, 'hh-vote', 'up');
  assert.deepEqual(l.a, ['hh-today', 'hh-vote', 'hh-plan']);
  l = moveSection(l, 'hh-list', 'up');                                 // top of b → end of a
  assert.deepEqual(l.a, ['hh-today', 'hh-vote', 'hh-plan', 'hh-list']);
  assert.deepEqual(flatOrder(l), ['hh-today', 'hh-vote', 'hh-plan', 'hh-list', 'hh-members', 'hh-invite']);
  l = moveSection(l, 'hh-list', 'down');                               // end of a → top of b
  assert.deepEqual(l.b, ['hh-list', 'hh-members', 'hh-invite']);
  l = moveSection(l, 'hh-members', 'other');                           // second in b → second in a
  assert.deepEqual(l.a, ['hh-today', 'hh-members', 'hh-vote', 'hh-plan']);
  // a member has no invitation card: moves never hop over the hidden one
  const present = ALL.filter(x => x !== 'hh-invite');
  let m = normalizeLayout({ a: ['hh-today'], b: ['hh-invite', 'hh-list', 'hh-plan', 'hh-vote', 'hh-members'] });
  assert.equal(canMove(m, 'hh-members', 'down', present), false);
  m = moveSection(m, 'hh-list', 'up', present);
  assert.deepEqual(m.a, ['hh-today', 'hh-list']);
  // a column can be emptied and filled again
  let e = normalizeLayout(null);
  for (const id of ['hh-list', 'hh-members', 'hh-invite']) e = moveSection(e, id, 'other');
  assert.deepEqual(e.b, []);
  e = moveSection(e, 'hh-today', 'other');
  assert.deepEqual(e.b, ['hh-today']);
});

test('layout: drag drop, fold, storage (removed when back to default; a failing storage never breaks the page)', () => {
  let l = dropSection(null, 'hh-list', 'a', 'hh-today');
  assert.deepEqual(l.a, ['hh-list', 'hh-today', 'hh-plan', 'hh-vote']);
  l = dropSection(l, 'hh-today', 'b');
  assert.deepEqual(l.b, ['hh-members', 'hh-invite', 'hh-today']);
  assert.deepEqual(dropSection(l, 'evil', 'a'), l);
  l = toggleFold(l, 'hh-plan');
  assert.deepEqual(l.folded, ['hh-plan']);
  assert.deepEqual(toggleFold(l, 'hh-plan').folded, []);
  const mem = new Map();
  const st = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) };
  saveLayout(st, l);
  assert.deepEqual(readLayout(st), l);
  saveLayout(st, DEFAULT_LAYOUT);
  assert.equal(mem.has(LAYOUT_KEY), false);
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); }, removeItem() { throw new Error('x'); } };
  assert.doesNotThrow(() => saveLayout(broken, l));
  assert.deepEqual(readLayout(broken), normalizeLayout(null));
});

// ── rendering ───────────────────────────────────────────────────────────────
test('page follows the arrangement: columns, order, folded sections; a member never gets the invitation card', () => {
  const layout = { a: ['hh-list', 'hh-today'], b: ['hh-vote', 'hh-plan', 'hh-members', 'hh-invite'], folded: ['hh-plan'] };
  const html = renderHousehold(model('en', HH(), { layout }));
  assert.deepEqual(colOf(html, 'a'), ['hh-list', 'hh-today']);
  assert.deepEqual(colOf(html, 'b'), ['hh-vote', 'hh-plan', 'hh-members', 'hh-invite']);
  assert.match(html, /class="d-sec hh-folded" id="hh-plan"/);
  assert.match(html, /data-hh-act="fold" data-sec="hh-plan" aria-expanded="false" aria-controls="hh-plan" title="Show “Shared plan”"/);
  assert.match(html, /data-hh-act="fold" data-sec="hh-list" aria-expanded="true"/);
  assert.ok(html.indexOf('class="d-plan"') > html.indexOf('id="hh-invite"'), 'the Premium note stays last');
  const member = renderHousehold(model('en', HH({ household: { my_role: 'member', me: BOGDAN } }), { layout }));
  assert.doesNotMatch(member, /id="hh-invite"/);
  // every section heading keeps one id, labels its section
  for (const id of ALL) assert.match(html, new RegExp(`id="${id}" aria-labelledby="${id}-h"`));
});

test('arrange mode: button pressed, hint, reset; arrows on every section with edges marked; sections draggable', () => {
  const off = renderHousehold(model('ro', HH()));
  assert.match(off, /data-hh-act="arrange" aria-pressed="false">⇅ Aranjează pagina</);
  assert.doesNotMatch(off, /data-hh-act="lay-up"|draggable=/);
  const on = renderHousehold(model('ro', HH(), { ui: { arrange: true } }));
  assert.match(on, /data-hh-act="arrange" aria-pressed="true">✓ Gata</);
  assert.match(on, /Aranjarea rămâne pe acest dispozitiv/);
  assert.match(on, /data-hh-act="lay-reset"/);
  assert.match(on, /class="d-cols hh-arranging"/);
  for (const id of ALL) {
    assert.match(on, new RegExp(`data-hh-act="lay-up" data-sec="${id}"`));
    assert.match(on, new RegExp(`data-hh-act="lay-other" data-sec="${id}"`));
    assert.match(on, new RegExp(`id="${id}"[^>]*draggable="true"`));
  }
  assert.match(on, /data-hh-act="lay-up" data-sec="hh-today" aria-label="Mută „Azi” mai sus"[^>]*aria-disabled="true"/);
  assert.match(on, /data-hh-act="lay-down" data-sec="hh-invite"[^>]*aria-disabled="true"/);
  assert.doesNotMatch(on, /data-hh-act="lay-down" data-sec="hh-today"[^>]*aria-disabled/);
  const msg = renderHousehold(model('ro', HH(), { ui: { arrange: true, layMsg: { key: 'layMoved', vars: { name: 'Votul' } } } }));
  assert.match(msg, /role="status" id="hh-lay-live">„Votul” a fost mutată\.</);
});

test('the list scrolls in its own focusable box; adding stays above it; the week keeps its place too', () => {
  const html = renderHousehold(model('en', HH()));
  const box = html.match(/<div class="hh-scroll" id="hh-list-scroll" data-hh-scroll tabindex="0" role="region" aria-label="Items on the list">([\s\S]*?)<\/div><div class="hh-row hh-listtools">/);
  assert.ok(box, 'scroll box around the items');
  assert.equal((box[1].match(/data-hh-act="check"/g) || []).length, 60);
  assert.ok(html.indexOf('class="hh-add"') < html.indexOf('id="hh-list-scroll"'), 'add form above the box');
  assert.match(html, /<ol class="hh-week" id="hh-week" data-hh-scroll>/);
  const css = read('public/css/household.css');
  assert.match(css, /\.hh-scroll \{ max-height: min\(62vh, 560px\); overflow-y: auto; overscroll-behavior: contain;/);
  assert.match(css, /\.hh-scroll \.d-aisle \{ position: sticky; top: 0;/);
  assert.match(css, /@media print \{[\s\S]*\.hh-scroll \{ max-height: none; overflow: visible;/);
  const empty = renderHousehold(model('en', HH({ list: [] })));
  assert.doesNotMatch(empty, /hh-list-scroll/);
  assert.match(empty, /class="hh-add"/);
  // the live page saves and restores those scroll positions around every redraw
  const src = read('public/js/household-dash.js');
  assert.match(src, /querySelectorAll\('\[data-hh-scroll\]'\)\.forEach\(el => \{ if \(el\.id\) scrolls\[el\.id\] = \[el\.scrollTop, el\.scrollLeft\]; \}\);\n    root\.innerHTML = renderHousehold\(model\);/);
});

test('closed vote: what was voted, the winning dish with photo, origin, one line and recipe, then every result', () => {
  const html = renderHousehold(model('en', HH({ polls: [POLL] })));
  const vote = html.slice(html.indexOf('id="hh-vote"'), html.indexOf('</section>', html.indexOf('id="hh-vote"')));
  assert.match(vote, /The vote for Saturday dinner, December 19, is closed\./);
  assert.match(vote, /Sisig won: it is Saturday’s dinner\./);
  assert.match(vote, /<img class="hh-win-img" src="https:\/\/img\.test\/sisig\.jpg" alt=""/);
  assert.match(vote, /🏆 Vote winner/);
  assert.match(vote, /🌍 Cuisine: Philippines/);
  assert.match(vote, /Sisig is the spicy, sizzling dish from Angeles in Pampanga…</, 'a cut sentence ends on a whole word with …');
  assert.match(vote, /href="\/en\/recipes\/sisig\/">See the recipe/);
  assert.match(vote, /How the family voted/);
  const res = [...vote.matchAll(/<li class="hh-res( won)?"><span class="hh-res-n" dir="auto">(?:🏆 )?([^<]+)<\/span><span class="hh-res-v">([^<]+)<\/span><span class="hh-bar" aria-hidden="true"><i style="width:(\d+)%">/g)]
    .map(x => [x[2], x[3], Number(x[4]), !!x[1]]);
  assert.deepEqual(res, [['Sisig', 'Votes: 2', 100, true], ['Spaghetti Carbonara', 'Votes: 1', 50, false], ['Tacos', 'Votes: 0', 0, false]]);
  // the same in Romanian and Arabic, no holes
  const ro = renderHousehold(model('ro', HH({ polls: [POLL] })));
  assert.match(ro, /Votul pentru cina de sâmbătă, 19 decembrie, s-a încheiat\./);
  assert.match(ro, /Din bucătăria: Filipine/);
  assert.match(ro, /Sisig este felul picant și sfârâind din Angeles, Pampanga\.</);
  for (const L of LANGS) assert.doesNotMatch(renderHousehold(model(L, HH({ polls: [POLL] }))), /undefined|NaN|\{\w+\}/, L);
  // an open vote explains how it works
  assert.match(renderHousehold(model('ro', HH({ polls: [{ ...POLL, closed_at: null, winner: null }] }))), /Fiecare membru al familiei votează o rețetă\./);
});

test('new texts exist in all 14 languages and are not left in English', () => {
  const keys = ['voteHow', 'voteDone', 'voteWinnerBadge', 'voteResults', 'voteFrom', 'layArrange', 'layDone', 'layReset', 'layHint', 'layUp', 'layDown', 'layOther', 'layDrag', 'layFold', 'layUnfold', 'layMoved', 'layResetDone', 'listItems'];
  for (const L of LANGS) {
    for (const k of keys) {
      assert.ok(HH_STRINGS[L][k], `${L}.${k}`);
      if (L !== 'en') assert.notEqual(HH_STRINGS[L][k], HH_STRINGS.en[k], `${L}.${k} translated`);
    }
    assert.match(hhT(L, 'layUp', { name: 'X' }), /X/);
  }
});

test('CSS: folding hides everything but the title, one column hides the other-column arrow and the grip, motion respected', () => {
  const css = read('public/css/household.css');
  assert.match(css, /\.hh-folded > :not\(\.d-sh\) \{ display: none !important; \}/);
  assert.match(css, /@media \(max-width: 980px\) \{\n  \.hh-lay\[data-hh-act="lay-other"\], \.hh-grip \{ display: none; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.hh-chev \{ transition: none; \} \}/);
  assert.match(css, /\.hh-lay \{ width: 36px; height: 36px;/);
});
