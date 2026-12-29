// V3-CAT1 — the API's own checks and the pages (pure rendering), 14 languages.
//   node --test tests/account/pro-catalog-ui.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CAT_LANGS, CAT_STRINGS, catT } from '../../public/js/pro-catalog-strings.js';
import * as core from '../../public/js/pro-catalog-core.js';
import { renderCatalog, tabsFor, pageState, parseQty } from '../../public/js/pro-catalog.js';
import { mealPartsHtml, planNoteHtml, allergensHtml, factsTable, catalogHref } from '../../public/js/pro-catalog-view.js';
import { renderPro } from '../../public/js/pro-dash.js';
import { renderClient } from '../../public/js/pro-client.js';
import { mealsPayloadValid } from '../../public/js/pro-dash-core.js';
import { planRead, planAction, mapDbError } from '../../api/_lib/proCatalog.js';
import { createHandler } from '../../api/pro-catalog.js';
import { syntheticItems } from '../../scripts/dev/pro-catalog-synthetic.mjs';

const ITEMS = Object.fromEntries(syntheticItems().map(i => [i.id, i]));
const rec = (id, status = 'unreviewed', more = {}) => ({ ref: `${id}@v1`, latest: 1, hash: 'a'.repeat(64), status, gates: ITEMS[id].kind === 'recipe' ? { text_reading: true, kitchen_report: false, approval: false } : { text_reading: true, approval: false }, approved_at: null, values: true, item: ITEMS[id], reasons: [], ...more });
const row = (id, status = 'unreviewed') => { const { id: _, version, kind, category, synthetic, data_state, names, name_status, facts } = ITEMS[id]; return { ref: `${id}@v1`, id, version, kind, category, synthetic, data_state, status, names, name_status, facts }; };
const ME = { environment: 'test', values: true, roles: [], registrar: false, founder: false, test_account: true };
const model = (o = {}) => ({ L: 'ro', state: 'ok', tab: 'food', pro: true, me: ME, account: { features: { catalog: true, pro: true }, profile: {} }, home: { pro: {}, clients: [{ id: '11111111-1111-4111-8111-111111111111', label: 'TEST Client' }] }, filter: {}, basket: [], ui: {}, label: null,
  target: { client: '11111111-1111-4111-8111-111111111111', week: '2026-12-28', day: 1, slot: 'l' }, list: { items: Object.keys(ITEMS).filter(i => i.startsWith('test-food')).map(i => row(i)), total: 4, unknown: 0 }, ...o });
const basket = (...xs) => xs.map(([id, qty]) => ({ ref: `${id}@v1`, qty, text: String(qty), item: ITEMS[id], status: 'unreviewed' }));

test('every text exists in all 14 languages with the same placeholders', () => {
  assert.equal(CAT_LANGS.length, 14);
  for (const k of Object.keys(CAT_STRINGS.ro)) for (const l of CAT_LANGS) {
    const s = CAT_STRINGS[l][k], ph = x => (x.match(/\{\w+\}/g) || []).sort().join();
    assert.ok(typeof s === 'string' && s.trim(), `${l}.${k}`); assert.equal(ph(s), ph(CAT_STRINGS.ro[k]), `${l}.${k}`);
  }
});
test('every key the pages build from data has its text', () => {
  const keys = [...core.NUTRIENTS.map(k => `n_${k}`), ...core.STATUSES.map(k => `st_${k}`), ...core.DECISION_KINDS.map(k => `g_${k}`), ...core.OUTCOMES.map(k => `o_${k}`), ...Object.values(core.ROLE_OF).map(k => `r_${k}`), ...Object.values(core.CHECKS).flat().map(k => `k_${k}`), ...core.REVOKE_REASONS.map(k => `w_${k}`),
    ...['gluten', 'crustaceans', 'eggs', 'fish', 'peanuts', 'soybeans', 'milk', 'nuts', 'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs'].map(k => `a_${k}`)];
  const src = fs.readFileSync(new URL('../../public/js/pro-catalog-kitchen.js', import.meta.url), 'utf8');
  for (const c of src.match(/const CATEGORIES = \[([^\]]+)\]/)[1].match(/\w+/g)) keys.push(`c_${c}`);
  for (const k of keys) assert.ok(k in CAT_STRINGS.ro, k);
  for (const f of ['pro-catalog.js', 'pro-catalog-kitchen.js', 'pro-catalog-view.js', 'pro-dash.js', 'pro-client.js']) for (const [, k] of fs.readFileSync(new URL(`../../public/js/${f}`, import.meta.url), 'utf8').matchAll(/catT\(\w+, '(\w+)'/g)) assert.ok(k in CAT_STRINGS.ro, `${f}: ${k}`);
});
test('every screen renders in 14 languages without a missing text; no claim "free from"', () => {
  const team = { people: { verifiers: [{ seq: 2, id: 'x', role: 'reader', languages: 'ro', valid_until: '2027-01-01', active: true, current: true, confirmed: true, email: 'a@example.test', identity: { full_name: 'TEST' } }], registrars: [] }, journal: { ok: false, broken_at: 3, entries: 4, last: [{ seq: 1, event: 'decision', hash: 'b'.repeat(64), at: '2026-12-28T10:00:00Z' }] } };
  const reviewer = { ...ME, roles: ['reader', 'tester', 'professional'], registrar: true, founder: true };
  for (const L of CAT_LANGS) for (const m of [model(), model({ item: rec('test-food-beta') }), model({ tab: 'recipe', item: rec('test-recipe-gamma') }), model({ basket: basket(['test-food-alpha', 100], ['test-food-beta', 50]) }),
    model({ tab: 'review', me: reviewer, queue: [{ ...row('test-food-alpha'), gates: { text_reading: true, approval: false }, request_note: 'x', requested_at: '2026-12-28T10:00:00Z' }], item: { ...rec('test-recipe-gamma'), decisions: [{ seq: 4, kind: 'approval', outcome: 'rejected', version: 1, at: '2026-12-28T10:00:00Z', note: 'nu', standing: true, mine: true }], notes: [] } }),
    model({ tab: 'team', me: reviewer, team }), ...['loading', 'notEnabled', 'signedOut', 'error', 'notPro', 'pro_not_verified', 'pro_inactive'].map(state => model({ state }))]) {
    const html = renderCatalog({ ...m, L });
    assert.doesNotMatch(html, /undefined|\bNaN\b|\[object|>\s*(?:st|n|a|c|g|o|k|w|r|why|conf)_\w+\s*</, `${L} ${m.state} ${m.tab}`);
  }
  for (const L of CAT_LANGS) assert.ok(allergensHtml(L, [ITEMS['test-food-alpha']]).includes(catT(L, 'noneKnown').slice(0, 20)));
});
test('unknown values: said in words with the reason and the bound; never 0; the meal total is unknown and names what is missing', () => {
  const t = factsTable('ro', ITEMS['test-food-beta']);
  assert.match(t, /data-nutrient="protein_g">.*?necunoscut.*?sursa nu publică/s);
  assert.match(t, /data-nutrient="sugars_g">.*?necunoscut.*?între.*?0.*?0,5/s);
  const html = renderCatalog(model({ basket: basket(['test-food-alpha', 100], ['test-food-beta', 100]) }));
  assert.match(html, /data-total="protein_g">.*?necunoscut.*?TEST · aliment fictiv Beta/s);
  assert.match(html, /data-total="energy_kcal">[^]*?300/);
});
test('buttons follow the rules: imported or refused records cannot be added; the reviewer tabs only for reviewers', () => {
  const html = renderCatalog(model());
  const add = id => html.match(new RegExp(`<button[^>]*data-cat-act="add" data-ref="${id}@v1"[^>]*>`))[0];
  assert.match(add('test-food-omega'), / disabled/); assert.doesNotMatch(add('test-food-alpha'), / disabled/);
  assert.match(renderCatalog(model({ list: { items: [row('test-food-alpha', 'withdrawn')], total: 1 } })), /data-cat-act="add"[^>]* disabled/);
  assert.deepEqual(tabsFor(model()), ['food', 'recipe']);
  assert.deepEqual(tabsFor(model({ me: { ...ME, roles: ['reader'] } })), ['food', 'recipe', 'review']);
  assert.deepEqual(tabsFor(model({ me: { ...ME, founder: true } })), ['food', 'recipe', 'review', 'team']);
  const only = renderCatalog(model({ tab: 'review', me: { ...ME, roles: ['reader'] }, queue: [], item: { ...rec('test-recipe-gamma'), decisions: [], notes: [] } }));
  assert.match(only, /data-cat-check="names_ok"/); assert.doesNotMatch(only, /data-kind="approval" data-outcome/);
});
test('the general tier sees no figures', () => {
  const bare = { ...rec('test-food-alpha'), item: { ...ITEMS['test-food-alpha'], facts: undefined } };
  const html = renderCatalog(model({ me: { ...ME, values: false }, item: bare, basket: [{ ...basket(['test-food-alpha', 100])[0], item: bare.item }] }));
  assert.doesNotMatch(html, /data-nutrient=|data-total=|cat-nutrient/);
});
test('data from records is always escaped', () => {
  const evil = { ...ITEMS['test-food-alpha'], names: { ro: '<img src=x onerror=1>' }, sources: [{ line: '<script>', url: 'javascript:alert(1)', record: '"><b>', version: 1 }], notes: { ro: ['<i>'] } };
  const html = renderCatalog(model({ item: { ...rec('test-food-alpha'), item: evil }, basket: [{ ...basket(['test-food-alpha', 100])[0], item: evil }] }));
  assert.doesNotMatch(html, /<img|<script>|javascript:|"><b>|<i>/);
});
test('quantities typed by a person', () => {
  assert.deepEqual(['100', '12,5', ' 1.25 ', '', 'a', '-5', '1e3', '99999'].map(parseQty), [100, 12.5, 1.25, null, null, null, null, null]);
  assert.equal(core.planFigure({ lo: 99.6, hi: 100.4 }), 100); assert.equal(core.planFigure({ lo: 10, hi: 12 }), null); assert.equal(core.planFigure({ lo: 10, hi: null }), null);
});
test('page states: off, signed out, not a professional', () => {
  assert.equal(pageState({ status: 404, error: 'not_enabled' }), 'notEnabled'); assert.equal(pageState({ status: 401 }), 'signedOut');
  assert.equal(pageState({ status: 403, error: 'not_pro' }), 'notPro'); assert.equal(pageState({ status: 403, error: 'pro_inactive' }), 'pro_inactive'); assert.equal(pageState({ status: 500 }), 'error');
});

// ── the plan and the client's page ──────────────────────────────────────────
const LINK = '11111111-1111-4111-8111-111111111111';
const MEAL = { ref: 'cat:' + 'a'.repeat(24), label: 'TEST masă', kcal: 100, protein: null, items: [{ ref: 'test-food-alpha@v1', qty: 100 }] };
const INFO = { 'test-food-alpha@v1': { status: 'approved', synthetic: true, item: ITEMS['test-food-alpha'] } };
const PRO = { full_name: 'TEST Dietetician', profession: 'dietitian', still_verified: true, verified_at: '2026-12-01', documents: 1 };
const dash = (features, meals, cat) => renderPro({ L: 'ro', state: 'ok', now: new Date('2026-12-28T12:00:00'), account: { features, profile: {} }, home: { pro: PRO, clients: [{ id: LINK, label: 'TEST Client', consents: ['targets'] }], invites: [] }, corpus: [], ui: {}, cat,
  card: { id: LINK, label: 'TEST Client', week: '2026-12-28', consents: ['targets'], requested: ['targets'], targets: { kcal: 2000, protein: 100 }, meals } });
test('plan: links to the catalogue only when it is on; an unknown total is not shown as a smaller one', () => {
  const on = dash({ catalog: true }, { d1l: MEAL }, INFO), off = dash({ catalog: false }, { d1l: { ref: '1', label: 'Ciorbă', kcal: 400, protein: 20 } }, null);
  assert.ok(on.includes(catalogHref('ro', { client: LINK, week: '2026-12-28', slot: 'd1l' }).replaceAll('&', '&amp;')));
  assert.match(on, /Din ce e făcută masa/); assert.match(on, /data-incomplete/);
  assert.doesNotMatch(off, /cont\/pro\/catalog|data-incomplete/);
});
test('client: parts, sources and allergens of published meals; a clear warning when the approval was withdrawn', () => {
  const page = cat => renderClient({ L: 'ro', state: 'ok', now: new Date('2026-12-28T12:00:00'), account: { features: { catalog: true } }, ui: {}, corpus: [], cat: { [LINK]: cat }, mine: { pros: [{ id: LINK, state: 'active', week: '2026-12-28', pro: PRO, consents: [], requested: ['targets'], plan: { d1l: MEAL }, marks: [], access: [] }] } });
  const ok = page(INFO);
  assert.match(ok, /Din ce e făcută masa/); assert.match(ok, /TEST · fictitious record/); assert.doesNotMatch(ok, /cat-off/);
  for (const status of ['withdrawn', 'rejected', 'changes', 'requested', 'unreviewed']) assert.match(page({ 'test-food-alpha@v1': { status, synthetic: true, item: { names: ITEMS['test-food-alpha'].names, kind: 'food', per: { amount: 100, unit: 'g' } } } }), /cat-off.*retrasă/s, status);
  assert.equal(mealPartsHtml('ro', { ref: '1', label: 'x' }, INFO), '');
  assert.match(page(null), /TEST masă/, 'with the catalogue off the plan itself is still there');
});

// ── the API ─────────────────────────────────────────────────────────────────
test('payload checks before anything reaches the database', () => {
  const put = { action: 'put', id: LINK, week: '2026-12-28', slot: 'd1l', label: 'TEST', items: [{ ref: 'test-food-alpha@v1', qty: 100 }] };
  assert.equal(planAction(put).fn, 'pc_cat_put');
  for (const bad of [{ slot: 'd8l' }, { week: '2026-12-29' }, { label: '' }, { label: '<b>' }, { items: [] }, { items: [{ ref: 'x', qty: 1 }] }, { items: [{ ref: 'test-food-alpha@v1', qty: '100' }] }, { items: [{ ref: 'test-food-alpha@v1', qty: 1, kcal: 5 }] }, { id: 'x' }, { extra: 1 }]) assert.throws(() => planAction({ ...put, ...bad }), undefined, JSON.stringify(bad));
  const d = { action: 'decide', id: 'test-food-alpha', version: 1, hash: 'a'.repeat(64), kind: 'approval', outcome: 'approved', checks: {} };
  assert.equal(planAction(d).args.p_kind, 'approval');
  for (const bad of [{ actor: 'x' }, { kind: 'ai' }, { checks: { cooked_by_me: true } }, { checks: { values_ok: 'da' } }, { hash: 'z' }]) assert.throws(() => planAction({ ...d, ...bad }));
  for (const q of [{ view: 'x' }, { view: 'search', kind: 'x' }, { view: 'search', nutrient: 'x' }, { view: 'search', nutrient: 'protein_g', op: 'min', value: '1e9' }, { view: 'item', id: '../x' }]) assert.throws(() => planRead(q));
  assert.deepEqual(planRead({ view: 'search', q: ' Făină  ȘI Apă ' }).args.p_filter, { q: 'faina si apa' });
  assert.equal(mealsPayloadValid({ d1l: MEAL }), true); assert.equal(mealsPayloadValid({ d1l: { ref: 'cat:x', label: 'x' } }), false);
});
test('database refusals become safe answers with a text for people', () => {
  for (const [msg, status] of [['pc:catalog_not_approved', 409], ['pc:verifier_required', 403], ['pc:synthetic_not_allowed', 409], ['pc:catalog_off', 404], ['pc:not_pro', 403], ['pc:not_found', 404]]) assert.equal(mapDbError({ message: msg }).status, status, msg);
  assert.deepEqual(mapDbError({ code: '42501', message: 'secret detail' }), { status: 403, error: 'not_allowed' });
  assert.equal(mapDbError({ code: 'XX000', message: 'secret detail' }).status, 500);
  const sql = fs.readFileSync(new URL('../../docs/autonomous/reports/staged/V3-CAT1/main.part.sql', import.meta.url), 'utf8');
  for (const [, c] of sql.matchAll(/pc_fail\('((?:catalog|synthetic|verifier|reason|checks|kitchen|languages|gates|already|account_u)\w*)'\)/g)) {
    assert.notEqual(mapDbError({ message: `pc:${c}` }).status, 500, c);
    if (!['catalog_version_conflict'].includes(c)) assert.ok(c in CAT_STRINGS.ro, c);
  }
});
test('switch: with `catalog` or `pro` off the API answers 404 and asks the database nothing; sessions are checked; nothing is cached', async () => {
  const run = async (features, req, deps) => {
    const old = process.env.MP_FEATURES; process.env.MP_FEATURES = features;
    const out = { headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    try { await createHandler(deps)({ headers: {}, query: {}, ...req }, out); } finally { if (old === undefined) delete process.env.MP_FEATURES; else process.env.MP_FEATURES = old; }
    return out;
  };
  const never = { getUser: () => assert.fail('asked'), rpc: () => assert.fail('asked') };
  for (const f of ['', 'accounts,pro', 'accounts,catalog']) assert.equal((await run(f, { method: 'GET', query: { view: 'me' } }, never)).code, 404, f);
  const seen = [];
  const deps = { getUser: async t => (t === 'bun' ? { id: 'u1' } : null), rpc: async (t, fn, args) => { seen.push([t, fn, args]); return { data: { a: 1 }, error: null }; } };
  const on = 'accounts,pro,catalog';
  assert.equal((await run(on, { method: 'GET', query: { view: 'me' } }, deps)).code, 401);
  assert.equal((await run(on, { method: 'GET', query: { view: 'me' }, headers: { authorization: 'Bearer rau' } }, deps)).code, 401);
  const ok = await run(on, { method: 'GET', query: { view: 'me' }, headers: { authorization: 'Bearer bun' } }, deps);
  assert.equal(ok.code, 200); assert.equal(ok.headers['cache-control'], 'no-store'); assert.match(ok.headers['x-robots-tag'], /noindex/);
  assert.deepEqual(seen, [['bun', 'pc_cat_me', {}]], "the user's own token, never the service key");
  assert.equal((await run(on, { method: 'DELETE', headers: { authorization: 'Bearer bun' } }, deps)).code, 405);
});
test('the page is not indexed, not in the sitemap, and no real record is in the public files', () => {
  const html = fs.readFileSync(new URL('../../public/cont/pro/catalog/index.html', import.meta.url), 'utf8');
  assert.match(html, /noindex,nofollow/);
  assert.ok(!fs.readFileSync(new URL('../../public/sitemap.xml', import.meta.url), 'utf8').includes('/cont/pro/catalog'));
  for (const f of ['pro-catalog.js', 'pro-catalog-core.js', 'pro-catalog-view.js', 'pro-catalog-strings.js']) assert.doesNotMatch(fs.readFileSync(new URL(`../../public/js/${f}`, import.meta.url), 'utf8'), /ciqual|content_hash|data-pro-catalog/i, f);
});

test('the note under a week: "estimated, unverified" only about pilot recipes', () => {
  const cat = { ref: 'cat:x', label: 'x', items: [{ ref: 'a@v1', qty: 1 }] }, old = { ref: '1', label: 'y' };
  assert.match(planNoteHtml('ro', { d1l: old }, 'EST'), /^<p class="pd-note">EST<\/p>$/);
  assert.match(planNoteHtml('ro', {}, 'EST'), /EST/);
  assert.doesNotMatch(planNoteHtml('ro', { d1l: cat }, 'EST'), /EST/);
  assert.match(planNoteHtml('ro', { d1l: cat }, 'EST'), /catalogul profesional/);
  assert.match(planNoteHtml('ro', { d1l: cat, d1c: old }, 'EST'), /EST.*catalogul profesional/);
});
