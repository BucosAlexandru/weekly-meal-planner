// V3-CAT2 — the meal builder, the library, own ingredients, day and week totals,
// limits: the pure code, the page rendering in 14 languages and the API's own checks.
//   node --test tests/account/pro-kitchen-ui.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CAT_LANGS, CAT_STRINGS, catT } from '../../public/js/pro-catalog-strings.js';
import * as core from '../../public/js/pro-catalog-core.js';
import { renderCatalog, tabsFor } from '../../public/js/pro-catalog.js';
import { emptySave, saveBody, saveFrom, readOwn, parseValue } from '../../public/js/pro-catalog-kitchen.js';
import { nutritionHtml, goalText, tagsHtml } from '../../public/js/pro-catalog-view.js';
import { renderPro } from '../../public/js/pro-dash.js';
import { renderClient } from '../../public/js/pro-client.js';
import { planRead, planAction, mapDbError } from '../../api/_lib/proCatalog.js';
import { syntheticItems, syntheticPantry } from '../../scripts/dev/pro-catalog-synthetic.mjs';

const U = '11111111-1111-4111-8111-111111111111', E1 = '22222222-2222-4222-8222-222222222222';
const PANTRY = syntheticPantry(), ALL = Object.fromEntries([...syntheticItems(), ...PANTRY].map(i => [i.id, i]));
const P = x => `test-food-p-${x}`, ref = id => `${id}@v1`;
const info = Object.fromEntries(Object.values(ALL).map(item => [ref(item.id), { status: 'approved', synthetic: true, old: false, item }]));
const ME = { environment: 'test', values: true, roles: [], registrar: false, founder: false, test_account: true, kitchen: true };
const OWN = { ...ALL['test-food-beta'], id: 'test-own-1', own: true, group: 'product', brand: 'TEST <b>', category: 'dairy', form: 'as_sold', data_state: 'DECLARED', names: { ro: 'TEST produs' }, warnings: ['energy_differs', 'salt_sodium_differ'], measures: [{ key: 'slice', grams: 30 }],
  sources: [{ id: 'own', type: 'label', record: 'label', version: '2026-12-01', accessed: '2026-12-01', line: 'TEST etichetă', url: null }] };
const entries = [
  { id: E1, kind: 'meal', client: U, version: 2, name: 'TEST <masă>', updated_at: '2026-12-29T10:00:00Z', content: { items: [{ ref: ref(P('poultry')), qty: 150 }], lang: 'ro' } },
  { id: E1.replace('2', '3'), kind: 'recipe', client: null, version: 1, name: 'TEST rețetă', updated_at: '2026-12-29T10:00:00Z', content: { items: [{ ref: ref(P('fish')), qty: 200 }], servings: 2, steps: ['Pas 1'], lang: 'ro' } }];
const basket = (...xs) => xs.map(([id, qty]) => ({ ref: ref(id), qty, text: String(qty), item: ALL[id], status: 'approved', old: false }));
const model = (o = {}) => ({ L: 'ro', state: 'ok', tab: 'kitchen', pro: true, me: ME, account: { features: { catalog: true, pro: true }, profile: {} }, home: { pro: {}, clients: [{ id: U, label: 'TEST Client' }] }, filter: {}, basket: [], ui: {}, label: null, edit: null, save: emptySave(), avoid: {},
  target: { client: U, week: '2026-12-28', day: 1, slot: 'l' }, list: { items: [], total: 0, unknown: 0 }, kitchen: { entries, info }, ownList: [{ ref: 'test-own-1@v1', id: 'test-own-1', version: 1, status: 'unreviewed', ...OWN }], ...o });

test('without V3-CAT2 in the database the page is the old one; with it, products and the library appear', () => {
  const { kitchen, ...old } = ME;
  assert.deepEqual(tabsFor({ me: old, pro: true }), ['food', 'recipe']);
  assert.deepEqual(tabsFor({ me: ME, pro: true }), ['food', 'product', 'recipe', 'kitchen']);
  assert.deepEqual(tabsFor({ me: ME, pro: false }), ['food', 'product', 'recipe']);
  const html = renderCatalog(model({ me: old, tab: 'food', basket: basket([P('oil'), 10]) }));
  assert.doesNotMatch(html, /cat-save|cat-mine|id="cat-form"/);
});

test('every new screen renders in 14 languages, escaped, without a missing text', () => {
  const history = { id: E1, info, versions: [{ version: 2, name: 'b', at: '2026-12-29T10:00:00Z', content: entries[0].content }, { version: 1, name: 'a', at: '2026-12-29T09:00:00Z', content: entries[0].content }] };
  const own = { ref: 'test-own-1@v1', latest: 1, hash: 'a'.repeat(64), status: 'unreviewed', gates: { text_reading: false, approval: false }, approved_at: null, values: true, item: OWN, reasons: [] };
  for (const L of CAT_LANGS) for (const m of [model(), model({ history }), model({ own: { id: null, base: null, item: null } }), model({ own: { id: OWN.id, base: 1, item: OWN } }), model({ item: own }), model({ kitchen: { entries: [], info: {} }, ownList: [] }), model({ kitchen: null }),
    model({ tab: 'product' }), model({ basket: basket([P('egg'), 110], [P('herb'), 0.5]), save: { ...emptySave(), kind: 'recipe' }, ui: { replace: true } }),
    model({ basket: basket([P('egg'), 110]).map(x => ({ ...x, old: true })), edit: { id: E1, kind: 'meal', version: 2, name: 'x', lang: 'ro' }, avoid: { [U]: ['eggs', 'milk'] } })]) {
    const html = renderCatalog({ ...m, L });
    assert.doesNotMatch(html, /undefined|\bNaN\b|\[object|<masă>|TEST <b>|>\s*(?:st|n|a|c|g|o|k|w|r|why|conf|fm|grp|ms|s|kind|gl|wn)_\w+\s*</, `${L} ${m.tab}`);
  }
  for (const f of ['fm', 'ms', 's', 'kind', 'grp']) for (const k of { fm: core.FORMS, ms: core.MEASURES, s: core.SOURCE_TYPES, kind: core.KITCHEN_KINDS, grp: core.GROUPS }[f]) assert.ok(`${f}_${k}` in CAT_STRINGS.ro, `${f}_${k}`);
});

test('quantities: from 0.1 g only with V3-CAT2; the household measure is offered', () => {
  assert.equal(core.qtyValid('food', 0.5), false); assert.equal(core.qtyValid('food', 0.5, core.MIN_GRAMS), true); assert.equal(core.qtyValid('food', 0.05, core.MIN_GRAMS), false);
  assert.match(renderCatalog(model({ basket: basket([P('egg'), 55]) })), /data-cat-act="measure"[^>]*data-grams="55"[^>]*>Adaugă bucată \(55 g\)/);
});

test('an allergen to avoid blocks the plan button; one not confirmed only warns', () => {
  const hit = renderCatalog(model({ basket: basket([P('egg'), 55]), avoid: { [U]: ['eggs'] } }));
  assert.match(hit, /data-avoid="hit"/); assert.match(hit, /data-cat-act="put" disabled/);
  const maybe = renderCatalog(model({ basket: basket([P('bread'), 60]), avoid: { [U]: ['sesame'] } }));
  assert.match(maybe, /data-avoid="maybe"/); assert.doesNotMatch(maybe, /data-cat-act="put" disabled/);
});

test('saving: what is sent for a meal, a recipe, a copy; bad servings are refused before the call', () => {
  const b = basket([P('poultry'), 150]);
  assert.deepEqual(saveBody(model({ basket: b, save: { ...emptySave(), only: true } }), { defaultName: 'N' }).body, { action: 'kitchen_save', id: null, base: null, kind: 'meal', name: 'N', link: U, content: { items: [{ ref: ref(P('poultry')), qty: 150 }], lang: 'ro' } });
  const r = { ...entries[1] }, m = model({ basket: b, edit: { id: r.id, kind: 'recipe', version: 1, name: r.name, lang: 'en' }, save: saveFrom(r) });
  const v = saveBody(m, { defaultName: 'N' }).body;
  assert.deepEqual([v.id, v.base, v.name, v.link, v.content.servings, v.content.steps, v.content.lang], [r.id, 1, r.name, null, 2, ['Pas 1'], 'en']);
  const c = saveBody(m, { copy: true, defaultName: 'N' }).body;
  assert.deepEqual([c.id, c.base, c.name], [null, null, 'TEST rețetă (copie)']);
  assert.equal(saveBody({ ...m, save: { ...m.save, servings: '0' } }, { defaultName: 'N' }).error, 'kitchen_servings');
  planAction(v); planAction(c);
});

test('own ingredient form: an empty value is unknown, never zero; what it reads passes the API check', () => {
  assert.equal(parseValue(''), null); assert.equal(parseValue('12,5'), 12.5); assert.ok(Number.isNaN(parseValue('1e3'))); assert.ok(Number.isNaN(parseValue('-1')));
  const f = { 'cat-own-name': 'TEST ceva', 'cat-own-group': 'ingredient', 'cat-own-category': 'legumes', 'cat-own-form': 'raw', 'cat-own-energy_kcal': '100', 'cat-own-fat_g': '0', 'cat-own-al-milk': 'to_confirm', 'cat-own-srctype': 'laboratory', 'cat-own-srctext': 'TEST raport', 'cat-own-srcdate': '2026-12-01' };
  const { data } = readOwn(id => f[id] ?? '', id => id === 'cat-own-vegan', 'ro');
  assert.equal(data.facts.protein_g, null); assert.equal(data.facts.fat_g, 0); assert.deepEqual(data.allergens.to_confirm, ['milk']); assert.deepEqual(data.diets, ['vegetarian', 'vegan']);
  const a = planAction({ action: 'own_save', id: null, base: null, data });
  assert.equal(a.fn, 'pc_cat_own_save'); assert.equal(a.args.p.facts.salt_g, null); assert.equal(a.args.p.search, 'test ceva');
  assert.equal(readOwn(id => ({ ...f, 'cat-own-salt_g': 'abc' })[id] ?? '', () => false, 'ro').error, 'own_values');
});

test('the API refuses what does not belong; reads and codes', () => {
  const ok = { action: 'kitchen_save', id: null, base: null, kind: 'meal', name: 'x', link: null, content: { items: [{ ref: ref(P('oil')), qty: 0.1 }], lang: 'ro' } };
  planAction(ok);
  for (const bad of [{ ...ok, owner: U }, { ...ok, kind: 'breakfast' }, { ...ok, name: '<b>' }, { ...ok, content: { ...ok.content, items: [] } }, { ...ok, content: { ...ok.content, items: Array(21).fill(ok.content.items[0]) } }, { ...ok, content: { ...ok.content, kcal: 1 } }, { ...ok, id: U },
    { action: 'goals_set', id: U, goals: { energy_kj: { max: 1 } }, avoid: [] }, { action: 'goals_set', id: U, goals: { salt_g: { max: '5' } }, avoid: [] }, { action: 'goals_set', id: U, goals: {}, avoid: ['pollen'] },
    { action: 'own_save', id: null, base: null, data: { name: 'x', approved: true } }]) assert.throws(() => planAction(bad), JSON.stringify(bad).slice(0, 80));
  assert.deepEqual(planAction({ action: 'goals_set', id: U, goals: { salt_g: { max: 5 } }, avoid: ['milk'] }).args, { p_link: U, p_goals: { salt_g: { min: null, max: 5 } }, p_avoid: ['milk'] });
  assert.deepEqual(planRead({ view: 'search', kind: 'food', group: 'product', form: 'raw', own: '1' }).args.p_filter, { kind: 'food', group: 'product', form: 'raw', own: true });
  const sql = fs.readFileSync(new URL('../../docs/autonomous/reports/staged/V3-CAT2/main.part.sql', import.meta.url), 'utf8');
  assert.deepEqual([...sql.match(/p->>'form' in \(([^)]+)\)/)[1].matchAll(/'(\w+)'/g)].map(m => m[1]), [...core.FORMS]); assert.ok(core.FORMS.includes('processed'));
  assert.throws(() => planRead({ view: 'search', group: 'x' })); assert.throws(() => planRead({ view: 'kitchen', kind: 'x' })); assert.throws(() => planRead({ view: 'history', id: '1' }));
  for (const [c, s] of [['catalog_allergen', 409], ['consent_renew', 409], ['kitchen_changed', 409], ['own_source', 400], ['own_values', 400], ['goals_range', 400], ['own_not_reviewed_by_author', 403]]) {
    assert.deepEqual(mapDbError({ message: `pc:${c}` }), { status: s, error: c }); assert.ok(c in CAT_STRINGS.ro, c);
  }
});

const meal = (...xs) => ({ ref: 'catalog', label: 'TEST', kcal: 1, protein: 1, items: xs.map(([id, qty]) => ({ ref: ref(id), qty })) });
test('day and week: sums by hand; an unknown part makes the total incomplete, never smaller or zero', () => {
  const plan = { d1l: meal([P('poultry'), 200]), d1c: meal([P('fish'), 100], [P('oil'), 10]), d3l: { ref: '12', label: 'Sarmale', kcal: 500, protein: 20 } };
  const w = core.weekNutrition(plan, info, i => i.id);
  assert.deepEqual([w.planned, w.est, w.days[0].count, w.days[1].count], [2, true, 2, 0]);
  assert.deepEqual([w.days[0].n.protein_g.lo, w.days[0].n.protein_g.hi, w.days[0].n.protein_g.unknown.length], [66, 66, 0]);   // 2×23 + 20 + 0
  assert.deepEqual([w.days[0].n.fat_g.lo, w.days[0].n.salt_g.lo], [19, 0.6]);                                                       // 4 + 5 + 10 ; 0.4 + 0.2
  assert.deepEqual([w.days[0].n.fiber_g.hi, w.days[0].n.fiber_g.unknown], [null, [P('fish')]]);
  assert.deepEqual([w.days[2].n.energy_kcal.lo, w.days[2].n.fat_g.lo, w.days[2].n.fat_g.hi, w.days[2].n.fat_g.unknown], [500, 0, null, ['Sarmale']]);
  assert.deepEqual([w.sum.protein_g.lo, w.avg.protein_g.lo, w.sum.fat_g.unknown], [86, 43, ['Sarmale']]);
  const html = nutritionHtml('ro', plan, info, { goals: { fat_g: { max: 10 }, fiber_g: { min: 5 }, salt_g: { max: 5 } }, dayNames: ['1', '2', '3', '4', '5', '6', '7'], id: 'x' });
  const cells = k => html.match(new RegExp(`data-day-nutrient="${k}">(.*?)</tr>`))[1].split('<td>').slice(1);
  assert.match(cells('fiber_g')[0], /incomplet.*nu se poate verifica/); assert.match(cells('fat_g')[0], /19.*peste maxim/); assert.match(cells('salt_g')[0], /în limite/); assert.match(cells('fat_g')[1], /^–/);
  assert.match(cells('energy_kcal')[2], /≈ 500/); assert.match(cells('fat_g')[8], /incomplet/); assert.match(html, /fără valoare: Sarmale/);
  assert.equal(nutritionHtml('ro', {}, info, { dayNames: [], id: 'x' }), '');
});
test('an own recipe is never shown as approved by a professional: only its ingredients are', () => {
  for (const L of CAT_LANGS) { const h = tagsHtml(L, { mine: true, status: 'approved' }); assert.ok(h.includes(catT(L, 'st_parts')) && !h.includes(catT(L, 'st_approved')), L); }
  assert.ok(tagsHtml('ro', { status: 'approved' }).includes(catT('ro', 'st_approved')));
});
test('limits: said only when certain', () => {
  const f = (lo, hi) => ({ lo, hi }), g = core.goalState;
  assert.equal(g(f(6, null), { max: 5 }, false), 'above'); assert.equal(g(f(4, null), { max: 5 }, true), 'unsure'); assert.equal(g(f(4, 4), { max: 5 }, true), 'ok');
  assert.equal(g(f(1, 1), { min: 5 }, false), null); assert.equal(g(f(1, 1), { min: 5 }, true), 'below'); assert.equal(g(f(1, 9), { min: 5 }, true), 'unsure'); assert.equal(g(f(6, null), { min: 5 }, true), 'ok'); assert.equal(g(f(1, 1), undefined, true), null);
  assert.equal(goalText('ro', 'salt_g', { min: 1, max: 5 }).replace(/[\u2066\u2069]/g, ''), 'Sare: Minim 1 g · Maxim 5 g');
});

test('plan and client pages: limits, allergens, week table and wider consent, in 14 languages; nothing of it without the kitchen', () => {
  const cons = ['targets', 'restrictions'].map(category => ({ category })), plan = { d1l: meal([P('poultry'), 200]) }, goals = { goals: { salt_g: { max: 5 } }, avoid: ['milk'] };
  const pro = { full_name: 'TEST Dietetician', profession: 'dietitian', still_verified: true, verified_at: '2026-12-01T00:00:00Z', documents: 1, allows: ['targets', 'restrictions', 'feedback', 'adherence'] };
  const card = { id: U, label: 'TEST Client', week: '2026-12-28', requested: ['targets', 'restrictions'], consents: ['targets', 'restrictions'], meals: plan, targets: { kcal: 2000, protein: 90 }, diets: [] };
  for (const L of CAT_LANGS) {
    const p = { L, state: 'ok', account: { features: { catalog: true, pro: true }, profile: {} }, home: { pro, clients: [], invites: [], stats: {} }, card, cat: info, goals, ui: {}, now: new Date('2026-12-29T10:00:00Z') };
    const html = renderPro(p);
    for (const s of ['goalsTitle', 'goalsNote', 'avoidTitle', 'nutTitle', 'nutNote']) assert.ok(html.includes(catT(L, s)), `${L} ${s}`);
    assert.match(html, /data-pd-avoid="milk" checked/); assert.doesNotMatch(html, /undefined|\bNaN\b/);
    assert.doesNotMatch(renderPro({ ...p, goals: null }), /pd-box-goals|pd-box-avoid|cat-nutbox/);
    const c = { L, state: 'ok', account: p.account, ui: {}, now: p.now, corpus: [], cat: { [U]: info }, catGoals: { [U]: goals }, mine: { pros: [{ id: U, pro, week: card.week, requested: card.requested, consents: cons, plan, marks: [], access: [] }] } };
    const mine = renderClient(c);
    for (const s of ['clientGoals', 'nutTitle', 'consentNutrients', 'consentAllergens', 'a_milk']) assert.ok(mine.includes(catT(L, s)), `${L} client ${s}`);
    assert.doesNotMatch(mine, /undefined|\bNaN\b/);
    const off = renderClient({ ...c, account: { features: { pro: true }, profile: {} }, cat: null, catGoals: null });
    for (const s of ['consentNutrients', 'nutTitle', 'clientGoals']) assert.ok(!off.includes(catT(L, s)), `${L} off ${s}`);
  }
});

test('the pantry is fictitious by name and id; both unapproved records exist', () => {
  assert.equal(new Set(PANTRY.map(i => i.id)).size, PANTRY.length);
  for (const i of PANTRY) { assert.ok(i.synthetic && i.id.startsWith('test-')); for (const l of CAT_LANGS) assert.match(i.names[l], /^TEST · /); }
  const src = fs.readFileSync(new URL('../../public/js/pro-catalog-kitchen.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /recipes\.js|recipes-meta/);
});
