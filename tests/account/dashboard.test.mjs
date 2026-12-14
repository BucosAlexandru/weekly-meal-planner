// V3 user dashboard (/cont/, plan package D4): the pure numbers
// (public/js/dashboard-core.js), the 14-language texts
// (public/js/dashboard-strings.js), every page state and the HTML it renders
// (public/js/dashboard.js), plus the two entry points it adds: the account
// box link and the planner's ?history= / ?acct=edit deep links.
//   node --test tests/account/dashboard.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DASH_STRINGS, dashT } from '../../public/js/dashboard-strings.js';
import { ACCT_STRINGS } from '../../public/js/account-strings.js';
import {
  dayOfWeek, parsePlan, resolveWeek, weekStats, budgetUse, toRate, recentWeeks, weekRecipes, recipeHref, slugOf,
  money, recipeCostRon, shoppingPairs, parseSkips, addSkip, withBudgetDefaults, needsBudget, safeTags, weekDates,
} from '../../public/js/dashboard-core.js';
import { pageState, renderPage, buildModel, rangeLabel } from '../../public/js/dashboard.js';
import { renderDialog, dashboardHref } from '../../public/js/account.js';

const ROOT = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, ROOT), 'utf8').split('\r\n').join('\n');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];

// a tiny corpus with the fields the recipe packs carry
const R = (id, en, extra = {}) => ({ id, servings: 4, name: { en, ro: `${en} RO`, ar: `${en} AR` }, time: 30, costRon: 20, tags: ['quick'], desc: { en: `${en} desc`, ro: `${en} desc RO` },
  ingredients: { en: ['200g rice', '1 onion'], ro: ['200g orez', '1 ceapă'] }, ...extra });
const CORPUS = [R(1, 'Spaghetti Carbonara'), R(2, 'Lentil Soup', { time: 50, costRon: 12 }), R(3, 'Tacos', { tags: ['vegan', 'spicy'] }), R(4, 'Risotto', { costRon: null, time: 0 })];
const planText = slots => JSON.stringify({ v: 1, savedAt: 1, slots });
const THU = new Date(2026, 11, 17, 12); // Thursday 17 Dec 2026 → day 4
const ACCOUNT = (over = {}) => ({ email: 'ana@test.local', profile: { kind: 'premium', display_name: 'Ana', for_whom: 'self', goals: ['quick'], max_minutes: 45, weekly_budget: 400, budget_currency: 'RON', city: 'Iași', lang: 'ro' },
  premium: { active: true, found: true, until: Date.UTC(2027, 0, 15) }, next: { screen: 'dashboard-user' }, ...over });

// ── strings ─────────────────────────────────────────────────────────────────
test('dashboard texts: 14 languages, every key, nothing empty, same placeholders, no markup', () => {
  const keys = Object.keys(DASH_STRINGS.ro);
  const ph = s => (s.match(/\{\w+\}/g) || []).sort().join(',');
  assert.deepEqual(Object.keys(DASH_STRINGS).sort(), [...LANGS].sort());
  for (const l of LANGS) {
    assert.deepEqual(Object.keys(DASH_STRINGS[l]).sort(), [...keys].sort(), `${l}: same keys`);
    for (const k of keys) {
      const s = DASH_STRINGS[l][k];
      assert.ok(typeof s === 'string' && s.trim(), `${l}.${k} empty`);
      assert.equal(ph(s), ph(DASH_STRINGS.ro[k]), `${l}.${k} placeholders`);
      assert.doesNotMatch(s, /[<>]/, `${l}.${k} no markup`);
    }
  }
  assert.equal(dashT('xx', 'pageTitle'), DASH_STRINGS.en.pageTitle, 'unknown language → English');
  assert.equal(dashT('ro', 'min', { n: 30 }), '30 min');
});

test('costs are always labelled as an estimate, never as a guarantee, in every language', () => {
  for (const l of LANGS) {
    assert.notEqual(DASH_STRINGS[l].kCostEst, DASH_STRINGS[l].kCost, `${l}: estimate note differs from the title`);
    assert.ok(DASH_STRINGS[l].kCostBudget.includes(DASH_STRINGS[l].kCostEst), `${l}: the budget line carries the estimate note`);
  }
});

test('account box: the "open my dashboard" label exists in 14 languages (dashSoon is gone)', () => {
  for (const l of LANGS) {
    assert.ok(ACCT_STRINGS[l].dashOpen && ACCT_STRINGS[l].dashOpen.trim(), `${l}.dashOpen`);
    assert.equal(ACCT_STRINGS[l].dashSoon, undefined, `${l}: no dead dashSoon`);
  }
});

// ── pure numbers ────────────────────────────────────────────────────────────
test('day of week: Monday = 1 … Sunday = 7', () => {
  assert.equal(dayOfWeek(new Date(2026, 11, 14)), 1);
  assert.equal(dayOfWeek(THU), 4);
  assert.equal(dayOfWeek(new Date(2026, 11, 20)), 7);
  const d = weekDates(THU);
  assert.equal(d.length, 7);
  assert.equal(d[0].getDate(), 14);
  assert.equal(d[6].getDate(), 20);
});

test('parsePlan: garbage, wrong version and foreign slot ids give nothing; valid slots kept', () => {
  assert.deepEqual(parsePlan(null), {});
  assert.deepEqual(parsePlan('{oops'), {});
  assert.deepEqual(parsePlan(JSON.stringify({ v: 2, slots: { d1l: { en: 'x' } } })), {});
  const p = parsePlan(planText({ d1l: { en: 'Tacos', recipeId: 3 }, d9l: { en: 'x' }, d2c: {}, d3c: { raw: 'my soup' } }));
  assert.deepEqual(Object.keys(p).sort(), ['d1l', 'd3c']);
});

test('resolveWeek: identity first, page-language name, free text kept, budget id not guessed', () => {
  const slots = parsePlan(planText({ d1l: { en: 'Lentil Soup', recipeId: 2 }, d1c: { en: 'tacos' }, d2l: { raw: 'Ciorbă de-a mamei' }, d2c: { recipeId: 'budget_007', en: 'Tacos' } }));
  const w = resolveWeek(slots, CORPUS, 'ro');
  assert.equal(w.length, 14);
  assert.equal(w[0].recipe.id, 2); assert.equal(w[0].text, 'Lentil Soup RO'); assert.equal(w[0].meal, 'lunch'); assert.equal(w[0].day, 1);
  assert.equal(w[1].recipe.id, 3, 'EN name match, case-insensitive');
  assert.equal(w[2].recipe, null); assert.equal(w[2].text, 'Ciorbă de-a mamei');
  assert.equal(w[3].recipe, null, 'a budget id that is not loaded is never matched by name');
  assert.equal(w[4].slot, null); assert.equal(w[4].text, '');
});

test('weekStats: planned, mean time over timed recipes, household-scaled cost, unpriced meals counted', () => {
  const slots = parsePlan(planText({ d1l: { recipeId: 1 }, d1c: { recipeId: 2 }, d2l: { recipeId: 4 }, d2c: { raw: 'free text' } }));
  const w = resolveWeek(slots, CORPUS, 'en');
  const s = weekStats(w, null);
  assert.equal(s.planned, 4); assert.equal(s.total, 14);
  assert.equal(s.avgTime, 40, '(30 + 50) / 2 — a 0-minute recipe is not a time');
  assert.equal(s.costRon, 32);
  assert.equal(s.unpriced, 2, 'Risotto without a cost + the free-text meal');
  assert.equal(weekStats(w, 8).costRon, 64, '8 people = twice the 4 servings');
  assert.equal(weekStats(resolveWeek({}, CORPUS, 'en'), null).avgTime, null);
});

test('budgetUse: only when honest (same currency, every meal priced, something planned)', () => {
  const full = resolveWeek(parsePlan(planText({ d1l: { recipeId: 1 }, d1c: { recipeId: 2 } })), CORPUS, 'ro');
  const s = weekStats(full, null);
  const p = { weekly_budget: 400, budget_currency: 'RON' };
  assert.deepEqual(budgetUse(s, p, 'ro'), { spent: 32, budget: 400, cur: 'RON', pct: 8, over: false });
  assert.equal(budgetUse(s, p, 'en'), null, 'RON budget vs € display → no claim');
  assert.equal(budgetUse(s, { weekly_budget: 6, budget_currency: 'EUR' }, 'en').over, false);
  assert.equal(budgetUse(s, { weekly_budget: 5, budget_currency: 'EUR' }, 'en').over, true, '€6 spent vs €5 budget');
  assert.equal(budgetUse(s, { weekly_budget: null, budget_currency: 'RON' }, 'ro'), null);
  const partial = weekStats(resolveWeek(parsePlan(planText({ d1l: { recipeId: 4 } })), CORPUS, 'ro'), null);
  assert.equal(budgetUse(partial, p, 'ro'), null, 'an unpriced meal makes the total a floor → no bar');
  assert.equal(budgetUse(weekStats(resolveWeek({}, CORPUS, 'ro'), null), p, 'ro'), null);
  assert.equal(budgetUse({ ...s, costRon: 1000 }, { weekly_budget: 400, budget_currency: 'RON' }, 'ro').pct, 100, 'bar capped at 100%');
});

test('money: RON for Romanian, € at the planner rate elsewhere', () => {
  assert.deepEqual(money(49.7, 'ro'), { amount: 50, cur: 'RON' });
  assert.deepEqual(money(49.7, 'de'), { amount: 10, cur: 'EUR' });
  assert.equal(recipeCostRon({ costRon: 20, servings: 4 }, 2), 10);
  assert.equal(recipeCostRon({ costRon: null, servings: 4 }, 2), 0);
});

test('toRate: past days only, unique, rated and "not cooked" excluded, oldest first', () => {
  const w = resolveWeek(parsePlan(planText({ d1l: { recipeId: 1 }, d1c: { recipeId: 2 }, d2l: { recipeId: 1 }, d3c: { recipeId: 3 }, d4l: { recipeId: 4 } })), CORPUS, 'en');
  assert.deepEqual(toRate(w, 4, {}).map(r => r.id), [1, 2, 3], 'today (Thursday) and later are not asked');
  assert.deepEqual(toRate(w, 4, { 2: 5 }).map(r => r.id), [1, 3]);
  assert.deepEqual(toRate(w, 4, {}, new Set(['1'])).map(r => r.id), [2, 3]);
  assert.deepEqual(toRate(w, 1, {}), [], 'Monday: nothing cooked yet this week');
});

test('"not cooked" storage: per week, bounded, garbage-safe', () => {
  assert.deepEqual([...parseSkips('nope', '2026-12-14')], []);
  let t = addSkip(null, '2026-12-14', 7);
  t = addSkip(t, '2026-12-14', 7);
  t = addSkip(t, '2026-12-14', 'budget_002');
  assert.deepEqual([...parseSkips(t, '2026-12-14')], ['7', 'budget_002']);
  assert.deepEqual([...parseSkips(t, '2026-12-21')], [], 'a new week starts empty');
  assert.deepEqual([...parseSkips(addSkip(t, '2026-12-21', 9), '2026-12-21')], ['9'], 'old week dropped');
  let big = null;
  for (let i = 0; i < 80; i++) big = addSkip(big, 'w', i);
  assert.equal(parseSkips(big, 'w').size, 50);
});

test('recentWeeks: past weeks only, newest first, meal count and the mean of my own stars', () => {
  const history = [
    { week: '2026-12-14', slots: { d1l: { recipeId: 1 } } },
    { week: '2026-12-07', slots: { d1l: { recipeId: 1 }, d2l: { recipeId: 2 }, d3l: { raw: 'x' } } },
    { week: '2026-11-30', slots: { d1l: { recipeId: 3 } } },
  ];
  const r = recentWeeks(history, CORPUS, { 1: 5, 2: 4 }, THU);
  assert.deepEqual(r.map(x => x.week), ['2026-12-07', '2026-11-30']);
  assert.equal(r[0].meals, 3); assert.equal(r[0].stars, 4.5);
  assert.equal(r[1].stars, null, 'no rated recipe → no average shown');
  assert.equal(r[0].from.getDate(), 7); assert.equal(r[0].to.getDate(), 13);
});

test('recipe links and tags: same slug as the page generator; budget recipes have no page; vegan hidden', () => {
  assert.equal(slugOf('Açaí Bowl'), 'a-a-bowl', 'same rule as generate-content.mjs');
  assert.equal(recipeHref(CORPUS[0], 'ro'), '/ro/retete/spaghetti-carbonara/');
  assert.equal(recipeHref(CORPUS[0], 'ko'), '/ko/recipes/spaghetti-carbonara/');
  assert.equal(recipeHref({ id: 'budget_001', name: { en: 'x' } }, 'en'), null);
  assert.ok(fs.existsSync(new URL('public/ro/retete/spaghetti-carbonara/index.html', ROOT)), 'the linked page exists');
  assert.deepEqual(safeTags(CORPUS[2]), ['spicy'], 'unverified "vegan" never displayed');
});

test('shopping pairs: built like the planner (EN drives, page language labels, household factor, repeats counted)', () => {
  const w = resolveWeek(parsePlan(planText({ d1l: { recipeId: 1 }, d2l: { recipeId: 1 } })), CORPUS, 'ro');
  const pairs = shoppingPairs(w, 'ro', 8);
  assert.equal(pairs.length, 4);
  assert.deepEqual(pairs[0], { en: '200g rice', loc: '200g orez', factor: 2 });
  assert.deepEqual(shoppingPairs(w, 'ja', null)[0], { en: '200g rice', loc: '200g rice', factor: 1 }, 'missing locale → EN label');
  assert.deepEqual(weekRecipes(w).map(r => r.id), [1]);
});

test('budget recipes: same defaults as the planner; detection by id', () => {
  const r = withBudgetDefaults({ id: 'budget_001', ingredients: { ro: ['a', 'b', 'c'] } });
  assert.equal(r.time, 20); assert.equal(r.costRon, 12); assert.deepEqual(r.tags, ['budget']);
  assert.ok(needsBudget({ d1l: { recipeId: 'budget_001' } }));
  assert.ok(!needsBudget({ d1l: { recipeId: 3 } }));
});

// ── page states ─────────────────────────────────────────────────────────────
test('pageState: the server decides who sees the dashboard', () => {
  assert.equal(pageState(404, {}), 'notEnabled');
  assert.equal(pageState(401, {}), 'signedOut');
  assert.equal(pageState(0, {}), 'error');
  assert.equal(pageState(503, {}), 'error');
  assert.equal(pageState(200, ACCOUNT()), 'ok');
  assert.equal(pageState(200, ACCOUNT({ next: { screen: 'dashboard-household' } })), 'ok');
  assert.equal(pageState(200, ACCOUNT({ next: { screen: 'onboarding', kind: 'premium', step: 2 } })), 'finishSignup');
  assert.equal(pageState(200, ACCOUNT({ next: { screen: 'choose' } })), 'finishSignup');
  assert.equal(pageState(200, ACCOUNT({ next: { screen: 'pay' } })), 'needPremium');
  assert.equal(pageState(200, ACCOUNT({ next: { screen: 'renew' } })), 'needPremium');
  assert.equal(pageState(200, ACCOUNT({ profile: { kind: 'pro' }, next: { screen: 'dashboard-dietitian' } })), 'pro');
});

test('every non-dashboard state renders a heading, a message and a way out, in every language', () => {
  for (const L of LANGS) {
    for (const state of ['loading', 'signedOut', 'notEnabled', 'error', 'needPremium', 'finishSignup', 'pro']) {
      const html = renderPage({ L, state, account: null });
      assert.match(html, /<main id="dash-main"/, `${L}/${state}: main landmark`);
      assert.match(html, /<h1>/, `${L}/${state}: heading`);
      assert.match(html, /role="status"/, `${L}/${state}: announced`);
      if (state !== 'loading') assert.match(html, /class="d-btn p"/, `${L}/${state}: an action`);
      assert.doesNotMatch(html, /undefined|NaN|\{\w+\}/, `${L}/${state}: no holes`);
    }
  }
});

const STORE = {
  plan: planText({ d1l: { recipeId: 1 }, d1c: { recipeId: 2 }, d4l: { recipeId: 3 }, d4c: { raw: 'Ciorbă <b>de</b> casă' } }),
  history: JSON.stringify({ v: 1, weeks: [{ week: '2026-12-07', savedAt: 1, slots: { d1l: { recipeId: 2 } } }] }),
  ratings: JSON.stringify({ 2: 4 }),
};

test('full dashboard renders every section of the approved mockup, escaped, in every language', () => {
  for (const L of LANGS) {
    const m = buildModel({ L, account: ACCOUNT(), state: 'ok', now: THU, corpus: CORPUS, store: STORE, listGroups: [{ label: 'Veg', items: [{ name: 'Rice', qty: '400 g' }] }] });
    const html = renderPage(m);
    for (const id of ['d-h1', 'd-today', 'd-week', 'd-rate', 'd-hist', 'd-list', 'd-about']) assert.match(html, new RegExp(`id="${id}"`), `${L}: section ${id}`);
    assert.match(html, /class="d-kpis"/);
    assert.match(html, /\?history=2026-12-07/, `${L}: "use again" deep link`);
    assert.match(html, /\?acct=edit#access-card/, `${L}: edit profile link`);
    assert.match(html, /data-dash-rate="1"/, `${L}: unrated past recipe asked`);
    assert.doesNotMatch(html, /data-dash-rate="2"/, `${L}: already rated recipe not asked`);
    assert.match(html, /aria-current="date"/, `${L}: today marked`);
    assert.match(html, /Ciorbă &lt;b&gt;de&lt;\/b&gt; casă/, `${L}: free text escaped`);
    assert.doesNotMatch(html, /<b>de<\/b>/);
    assert.doesNotMatch(html, /undefined|NaN|\{\w+\}/, `${L}: no holes`);
    assert.ok(!/vegan/i.test(html.replace(/data-[^=]+="[^"]*"/g, '')) || L === 'en', `${L}: no unverified vegan label`);
  }
});

test('dashboard: empty plan (new account) and a family profile', () => {
  const empty = renderPage(buildModel({ L: 'ro', account: ACCOUNT(), state: 'ok', now: THU, corpus: CORPUS, store: {} }));
  assert.match(empty, /Planul săptămânii e gol/);
  assert.match(empty, /Meniurile din săptămânile trecute apar aici/);
  assert.match(empty, /Lista se face singură/);
  assert.match(empty, /După ce gătești din plan/);
  const fam = renderPage(buildModel({ L: 'ro', account: ACCOUNT({ profile: { ...ACCOUNT().profile, for_whom: 'family', adults: 2, children: 1 }, next: { screen: 'dashboard-household' } }), state: 'ok', now: THU, corpus: CORPUS, store: STORE }));
  assert.match(fam, /3 persoane la masă/);
  assert.match(fam, /Gospodăria comună/, 'the household features still to come are said, not hidden');
});

test('dashboard: hostile profile values are escaped everywhere', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const acc = ACCOUNT({ email: evil, profile: { ...ACCOUNT().profile, display_name: evil, city: evil } });
  const html = renderPage(buildModel({ L: 'en', account: acc, state: 'ok', now: THU, corpus: CORPUS, store: STORE }));
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test('Arabic: week range and dates formatted by the locale; recipe names from the pack', () => {
  const html = renderPage(buildModel({ L: 'ar', account: ACCOUNT(), state: 'ok', now: THU, corpus: CORPUS, store: STORE }));
  assert.match(html, /Tacos AR/);
  assert.ok(rangeLabel(new Date(2026, 11, 14), new Date(2026, 11, 20), 'ro').includes('14'));
});

// ── entry points ────────────────────────────────────────────────────────────
test('account box: Premium dashboards link to /cont/ in the box language; Pro keeps "comes later"', () => {
  assert.equal(dashboardHref('de'), '/cont/?lang=de');
  assert.equal(dashboardHref('xx'), '/cont/?lang=en');
  const user = renderDialog({ screen: 'dashboard-user' }, { profile: { kind: 'premium', for_whom: 'self' }, premium: { active: true } }, 'ro');
  assert.match(user, /href="\/cont\/\?lang=ro"/);
  assert.match(user, /Deschide tabloul meu/);
  const pro = renderDialog({ screen: 'dashboard-dietitian' }, { profile: { kind: 'pro' }, proAccess: { active: true }, next: { screen: 'dashboard-dietitian' } }, 'ro');
  assert.doesNotMatch(pro, /\/cont\//);
});

test('the page is unlisted and safe: noindex, no sitemap entry, module script only', () => {
  const html = read('public/cont/index.html');
  assert.match(html, /<meta name="robots" content="noindex,nofollow">/);
  assert.match(html, /<script type="module" src="\/js\/dashboard.js"><\/script>/);
  assert.doesNotMatch(html, /<script>(?!\s*<\/script>)/, 'no inline script');
  if (fs.existsSync(new URL('public/sitemap.xml', ROOT))) assert.doesNotMatch(read('public/sitemap.xml'), /\/cont\//);
});

test('planner deep links: ?history= reuses the planner path (undo, restrictions); ?acct=edit opens the questionnaire', () => {
  const app = read('public/js/app.js');
  const i = app.indexOf("get('history')");
  assert.ok(i > 0, 'history deep link present');
  const block = app.slice(i, i + 2600);
  assert.match(block, /\^\\d\{4\}-\\d\{2\}-\\d\{2\}\$/, 'week key validated');
  assert.match(block, /_pwRestorePromise/, 'waits for the stored plan (undo brings it back)');
  assert.match(block, /applyHistoryWeek\(historyParam\)/, 'same function as the planner button');
  assert.match(block, /searchParams\.delete\('history'\)/, 'URL cleaned');
  assert.match(app, /if \(mealParam \|\| autoplanParam \|\| historyParam\) return;/, 'the plan cart does not pour over it');
  const acc = read('public/js/account.js');
  assert.match(acc, /params\.get\('acct'\) === 'edit'/);
  assert.match(acc, /searchParams\.delete\('acct'\)/);
});
