// RT-001 (owner decision 2026-12-01): Google-style public recipe ratings —
// built and tested offline, NOT activated (no route, no page/planner wiring,
// migration staged only).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  RATINGS_PUBLIC, MIN_RATINGS, validStars, validRecipeId, aggregate, buildRatingsFile,
  parseRatingsFile, displayFor, formatChip, ariaLabel, aggregateRatingLd,
} from '../../public/js/recipe-ratings.js';
import { handleRating, ratingUserKey, ratingsFileFromRows } from '../../api/_lib/recipeRatings.js';

const ROOT = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, ROOT), 'utf8');

test('owner rules: not public yet, threshold 5, stars 1–5 only', () => {
  assert.equal(RATINGS_PUBLIC, false);
  assert.equal(MIN_RATINGS, 5);
  for (const v of [1, 3, 5]) assert.ok(validStars(v));
  for (const v of [0, 6, 2.5, '4', null, undefined, NaN]) assert.ok(!validStars(v), String(v));
  for (const id of [12, '12', 'abc_9-x']) assert.ok(validRecipeId(id));
  for (const id of [-1, 1.5, '', 'a b', 'x'.repeat(65), null, {}]) assert.ok(!validRecipeId(id), String(id));
});

test('aggregation: count + average (1 decimal); invalid rows ignored; deterministic order', () => {
  const rows = [{ recipe_id: 7, stars: 5 }, { recipe_id: '7', stars: 4 }, { recipe_id: 7, stars: 4 }, { recipe_id: 3, stars: 2 },
    { recipe_id: 7, stars: 9 }, { recipe_id: 'bad id', stars: 5 }, null];
  const agg = aggregate(rows);
  assert.deepEqual(agg, { 3: { count: 1, avg: 2 }, 7: { count: 3, avg: 4.3 } });
  assert.deepEqual(Object.keys(agg), ['3', '7']);
});

test('static file round-trip; malformed input → {}', () => {
  const file = buildRatingsFile({ 7: { count: 23, avg: 4.6 } }, '2026-12-01T03:00:00Z');
  assert.deepEqual(file, { version: 1, generatedAt: '2026-12-01T03:00:00Z', minRatings: 5, items: { 7: [23, 4.6] } });
  assert.deepEqual(parseRatingsFile(JSON.stringify(file)), { 7: { count: 23, avg: 4.6 } });
  for (const bad of [null, '', 'x', '[]', '{"version":2,"items":{}}', '{"version":1,"items":[]}']) assert.deepEqual(parseRatingsFile(bad), {});
  assert.deepEqual(parseRatingsFile('{"version":1,"items":{"1":[0,4],"2":[3,7],"3":["3",4],"a b":[5,4],"4":[5,4.2]}}'), { 4: { count: 5, avg: 4.2 } });
});

test('threshold: nothing shown below 5 ratings; chip + screen-reader text with local digits', () => {
  const map = { 1: { count: 4, avg: 5 }, 2: { count: 5, avg: 4.6 }, 3: { count: 1234, avg: 4.25 } };
  assert.equal(displayFor(map, 1), null, '★5.0 (4) would look fake');
  assert.deepEqual(displayFor(map, 2), { count: 5, avg: 4.6 });
  assert.equal(displayFor(map, 99), null);
  assert.equal(formatChip(displayFor(map, 2), 'ro'), '★ 4,6 (5)');
  assert.equal(formatChip(displayFor(map, 2), 'en'), '★ 4.6 (5)');
  assert.equal(formatChip(null, 'ro'), '');
  assert.equal(ariaLabel(displayFor(map, 2), 'ro', '{avg} din 5, {count} evaluări'), '4,6 din 5, 5 evaluări');
  assert.equal(formatChip(displayFor(map, 3), 'en'), '★ 4.3 (1,234)', 'grouping follows the locale');
  assert.equal(formatChip(displayFor(map, 3), 'de'), '★ 4,3 (1.234)');
});

test('JSON-LD AggregateRating only for real ratings at/above the threshold', () => {
  assert.equal(aggregateRatingLd({ count: 4, avg: 5 }), null);
  assert.deepEqual(aggregateRatingLd({ count: 23, avg: 4.6 }), { '@type': 'AggregateRating', ratingValue: 4.6, ratingCount: 23, bestRating: 5, worstRating: 1 });
});

function deps(over = {}) {
  const rows = new Map();
  return {
    rows,
    identity: async () => ({ mode: 'verified', email: 'Ana@Example.com ' }),
    db: { upsert: async r => { rows.set(`${r.user_key}|${r.recipe_id}`, r); }, remove: async (u, id) => { rows.delete(`${u}|${id}`); } },
    salt: 'test-salt',
    now: () => '2026-12-01T10:00:00Z',
    ...over,
  };
}

test('API: only a verified account may rate; one editable rating per account and recipe', async () => {
  for (const mode of ['legacy', 'refused']) {
    const d = deps({ identity: async () => ({ mode }) });
    assert.equal((await handleRating({ method: 'POST', body: { recipeId: 7, stars: 5, email: 'x@y.z' } }, d)).status, 401, mode);
    assert.equal(d.rows.size, 0);
  }
  const d = deps();
  assert.equal((await handleRating({ method: 'POST', body: { recipeId: 7, stars: 5 } }, d)).status, 200);
  assert.equal((await handleRating({ method: 'POST', body: { recipeId: 7, stars: 3 } }, d)).status, 200);
  assert.equal(d.rows.size, 1, 'edit, not a second vote');
  const [row] = d.rows.values();
  assert.deepEqual(row, { user_key: ratingUserKey('ana@example.com', 'test-salt'), recipe_id: '7', stars: 3, updated_at: '2026-12-01T10:00:00Z' });
  assert.match(row.user_key, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(row).includes('example.com'), 'no plaintext email stored');
  assert.equal((await handleRating({ method: 'DELETE', body: { recipeId: 7 } }, d)).status, 200);
  assert.equal(d.rows.size, 0, 'the account can erase its rating');
});

test('API: validation and fail-closed configuration', async () => {
  const d = deps();
  assert.equal((await handleRating({ method: 'GET' }, d)).status, 405);
  assert.equal((await handleRating({ method: 'POST', body: { recipeId: 'a b', stars: 5 } }, d)).status, 400);
  assert.equal((await handleRating({ method: 'POST', body: { recipeId: 7, stars: 6 } }, d)).status, 400);
  assert.equal((await handleRating({ method: 'POST', body: null }, d)).status, 400);
  assert.equal((await handleRating({ method: 'POST', body: { recipeId: 7, stars: 5 } }, deps({ salt: '' }))).status, 503, 'no salt → refuse');
  assert.equal(ratingUserKey('a@b.c', ''), null);
});

test('nightly file from rows', () => {
  const f = ratingsFileFromRows([{ recipe_id: '9', stars: 4 }, { recipe_id: '9', stars: 5 }], '2026-12-02T03:00:00Z');
  assert.deepEqual(f.items, { 9: [2, 4.5] });
});

test('not activated: no route, no page/planner wiring, migration staged with RLS', () => {
  assert.ok(!fs.existsSync(new URL('api/recipe-ratings.js', ROOT)), 'no public route yet');
  for (const p of ['public/js/app.js', 'scripts/generate-content.mjs', 'vercel.json']) assert.ok(!read(p).includes('recipe-ratings'), `${p} not wired`);
  assert.doesNotMatch(read('public/js/recipe-ratings.js'), /fetch\(|XMLHttpRequest|document\.|window\./, 'pure module');
  const sql = read('docs/autonomous/reports/staged/RT-001/migration.sql');
  assert.match(sql, /enable row level security/);
  assert.match(sql, /primary key \(user_key, recipe_id\)/);
  assert.match(sql, /check \(stars between 1 and 5\)/);
  assert.doesNotMatch(sql, /\bdrop\b|\btruncate\b|\bdelete\b/i, 'additive only');
  assert.ok(!fs.readdirSync(new URL('supabase/migrations/', ROOT)).some(f => /rating/i.test(f)), 'nothing in the live migrations folder');
});
