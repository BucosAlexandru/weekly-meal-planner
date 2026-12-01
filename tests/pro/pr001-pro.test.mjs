// PR-001 (owner approval 2026-12-01, SB-11): unlisted local /pro/ prototype —
// client → targets → 7 days → swap → PDF (print). No server, no payment.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PRO_KEY, normalizeClient, parseClients, serializeClients, proPool, planWeek, dayTotals, dayError, swapOptions, swapMeal, pctDiff } from '../../public/js/pro.js';
import { recipes } from '../../public/js/recipe-packs/ro.js';
import { applyHardConstraints } from '../../public/js/diet-filter.js';

const ROOT = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, ROOT), 'utf8');
const HTML = read('public/pro/index.html');
const PAGE = read('public/pro/pro-page.js');
const CORE = read('public/js/pro.js');
const R = (id, cal, prot, tags = []) => ({ id, nutrition: { cal, prot }, tags, ingredients: { en: ['rice'] } });

test('AC1: unlisted page — noindex, not in the sitemap, not linked from any page', () => {
  assert.match(HTML, /<meta name="robots" content="noindex,nofollow">/);
  assert.ok(!read('public/sitemap.xml').includes('/pro/'), 'sitemap has no /pro/ URL');
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(x => (x.isDirectory() ? (x.name === 'pro' && d.endsWith('public') ? [] : walk(`${d}/${x.name}`)) : [`${d}/${x.name}`]));
  const pub = fileURLToPath(new URL('public', ROOT));
  const linked = walk(pub).filter(f => /\.(html|js)$/.test(f) && !f.includes('recipe-packs') && !/recipes(-meta|-budget)?\.js$/.test(f))
    .filter(f => /href=["']\/pro\/|["']\/pro\/["']/.test(fs.readFileSync(f, 'utf8')));
  assert.deepEqual(linked, [], 'no page or script links to /pro/');
});

test('AC1: client storage — validated, malformed ignored, local key', () => {
  assert.equal(PRO_KEY, 'mp:pro-clients');
  assert.deepEqual(normalizeClient({ id: 'c-1', name: '  Ana ', kcal: '1400', protein: 90, diets: ['vegan', 'keto', 'vegan'] }),
    { id: 'c-1', name: 'Ana', kcal: 1400, protein: 90, diets: ['vegan'] });
  for (const bad of [{ name: '', kcal: 1400, protein: 90 }, { name: 'A', kcal: 100, protein: 90 }, { name: 'A', kcal: 1400, protein: 0 }, null]) assert.equal(normalizeClient(bad), null);
  for (const bad of [null, '', 'x', '{}']) assert.deepEqual(parseClients(bad), []);
  const list = [{ id: 'c-1', name: 'Ana', kcal: 1400, protein: 90, diets: [] }, { id: 'BAD ID', name: 'X', kcal: 1400, protein: 90 }];
  assert.deepEqual(parseClients(serializeClients(list)).map(c => c.id), ['c-1']);
});

test('AC2: 7 days, no repeats, deterministic, day totals near the targets', () => {
  const client = { name: 'Test', kcal: 1300, protein: 80, diets: [] };
  const pool = proPool(recipes, client);
  assert.ok(pool.length > 100, 'real corpus has nutrition for most main meals');
  const w1 = planWeek(pool, client), w2 = planWeek(pool, client);
  assert.equal(w1.length, 7);
  const ids = w1.flatMap(d => [d.lunch.id, d.dinner.id]);
  assert.equal(new Set(ids).size, 14, 'every recipe at most once a week');
  assert.deepEqual(ids, w2.flatMap(d => [d.lunch.id, d.dinner.id]), 'same input → same plan');
  for (const d of w1) {
    const t = dayTotals(d);
    assert.ok(dayError(t.kcal, t.protein, client) < 0.3, `day ${t.kcal} kcal / ${t.protein} g is close to 1300 / 80`);
  }
  // better than a naive pick of the first 14 recipes
  const naive = [0, 1, 2, 3, 4, 5, 6].map(i => ({ lunch: pool[2 * i], dinner: pool[2 * i + 1] }));
  const sum = w => w.reduce((s, d) => { const t = dayTotals(d); return s + dayError(t.kcal, t.protein, client); }, 0);
  assert.ok(sum(w1) < sum(naive));
  assert.equal(pctDiff(1170, 1300), -10);
});

test('AC2: hard constraints reuse the SF-004 engine and are never relaxed', () => {
  const veg = proPool(recipes, { diets: ['vegetarian'] });
  assert.ok(veg.length > 0);
  assert.deepEqual(veg.map(r => r.id), applyHardConstraints(veg, { diets: ['vegetarian'] }, { tagsOf: r => r.tags || [], verifiedOf: () => null }).map(r => r.id));
  assert.ok(veg.every(r => (r.tags || []).includes('vegetarian')));
  // vegan has no verified records in the browser → nothing eligible → empty slots, not a violation
  const vegan = proPool(recipes, { diets: ['vegan'] });
  assert.equal(vegan.length, 0);
  const w = planWeek(vegan, { kcal: 1300, protein: 80 });
  assert.ok(w.every(d => d.lunch === null && d.dinner === null));
  // a tiny pool fills what it can and leaves the rest empty
  const tiny = [R(1, 600, 40), R(2, 700, 40), R(3, 650, 30)];
  const wt = planWeek(tiny, { kcal: 1300, protein: 80 });
  assert.equal(wt.flatMap(d => [d.lunch, d.dinner]).filter(Boolean).length, 3);
});

test('AC2: swap offers unused recipes, best fit for that day first', () => {
  const client = { kcal: 1300, protein: 80 };
  const pool = [R(1, 650, 40), R(2, 650, 40), R(3, 300, 10), R(4, 640, 39), R(5, 1200, 90)];
  const week = [{ lunch: pool[0], dinner: pool[1] }];
  const opts = swapOptions(pool, week, 0, 'dinner', client, 3);
  assert.deepEqual(opts.map(r => r.id), [4, 3, 5]);
  const w2 = swapMeal(week, 0, 'dinner', opts[0]);
  assert.equal(w2[0].dinner.id, 4);
  assert.equal(week[0].dinner.id, 2, 'original week untouched');
});

test('AC3: local only — no API, Stripe or Supabase; PDF through the print stylesheet', () => {
  for (const src of [CORE, PAGE, HTML]) {
    assert.doesNotMatch(src, /fetch\(|XMLHttpRequest|sendBeacon|\/api\/|stripe|supabase/i);
  }
  assert.match(PAGE, /window\.print\(\)/);
  assert.match(read('public/css/pro.css'), /@media print/);
  assert.match(PAGE, /localStorage\.setItem\(PRO_KEY, serializeClients\(clients\)\)/);
});
