// RD-002 (owner approval 2026-12-01, SB-10): personal ★1–5 ratings only —
// stored in this browser, visible only to the user, optional picker sort.
// No public reviews, no server call.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RATINGS_KEY, parseRatings, serializeRatings, ratingOf, setRating, sortByRating } from '../../public/js/ratings.js';
import { i18n } from '../../public/js/i18n.js';

const APP = fs.readFileSync(new URL('../../public/js/app.js', import.meta.url), 'utf8');
const RAT = fs.readFileSync(new URL('../../public/js/ratings.js', import.meta.url), 'utf8');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];

test('AC1: 1–5 by recipe id in mp:ratings; malformed ignored; same star again clears', () => {
  assert.equal(RATINGS_KEY, 'mp:ratings');
  assert.deepEqual(parseRatings('{"1":5,"2":0,"3":6,"4":2.5,"5":"4","6":3}'), { 1: 5, 6: 3 });
  for (const bad of [null, '', 'x', '[]', '[1,2]', '5']) assert.deepEqual(parseRatings(bad), {});
  let m = {};
  m = setRating(m, 7, 4); assert.equal(ratingOf(m, '7'), 4);
  m = setRating(m, '7', 2); assert.equal(ratingOf(m, 7), 2, 'change');
  m = setRating(m, 7, 2); assert.equal(ratingOf(m, 7), 0, 'same star again clears');
  m = setRating(m, 8, 9); assert.equal(ratingOf(m, 8), 0, 'out of range never stored');
  assert.equal(serializeRatings({ 9: 1, 1: 5, x: 7 }), '{"1":5,"9":1}');
});

test('AC2: "My ratings first" is a stable sort: rated high→low, then the original order', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }, { id: 'e' }];
  const got = sortByRating(list, { d: 5, b: 3, e: 3 }).map(r => r.id);
  assert.deepEqual(got, ['d', 'b', 'e', 'a', 'c']);
  assert.deepEqual(sortByRating(list, {}).map(r => r.id), ['a', 'b', 'c', 'd', 'e'], 'no ratings → unchanged');
});

// Owner decision 2026-12-01 (UI-001 / RT-001): the per-slot ★ row is removed —
// rating moves to the recipe page as a Google-style public average. Stored
// personal ratings keep showing in the picker and can still sort it.
test('AC2: app — no ★ row on slots; stored rating shown in the picker; sort toggle in search and browse', () => {
  assert.doesNotMatch(APP, /class="pw-stars" role="group"|data-act="rate"|function rateRecipe\(/, 'no per-slot ★ input');
  assert.match(APP, /backdrop\.querySelector\('\.pw-picker-sort'\)\.hidden = !Object\.keys\(_ratings\)\.length;/, 'toggle only with stored ratings');
  assert.match(APP, /<span class="pw-pick-rating" title="/);
  assert.match(APP, /<input type="checkbox" id="pw-picker-sortmine">/);
  assert.match(APP, /const ordered = _pwSortMine \? sortByRating\(hits\.map\(h => h\.r\), _ratings\)/);
  assert.match(APP, /\(_pwSortMine \? sortByRating\(byTime, _ratings\) : byTime\)/);
});

test('AC3: local only — no server call, nothing public', () => {
  assert.doesNotMatch(RAT, /fetch\(|XMLHttpRequest|sendBeacon|import /, 'ratings.js is pure');
  assert.doesNotMatch(APP, /localStorage\.setItem\(RATINGS_KEY/, 'the planner only reads stored ratings now');
  assert.match(APP, /_ratings = parseRatings\(localStorage\.getItem\(RATINGS_KEY\)\)/);
  for (const k of ['rd.rate', 'rd.star', 'rd.private', 'rd.mine', 'rd.sortMine']) for (const l of LANGS) assert.ok(typeof i18n[l]?.[k] === 'string' && i18n[l][k].trim(), `${k}.${l}`);
  for (const l of LANGS) assert.ok(i18n[l]['rd.star'].includes('{n}'), `rd.star.${l} keeps {n}`);
});
