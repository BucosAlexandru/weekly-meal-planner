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

test('AC2: app — ★ row on slots (private note), rating shown in the picker, sort toggle in search and browse', () => {
  assert.match(APP, /<span class="pw-stars" role="group" aria-label="\$\{t\('rd\.rate'\)\}"/);
  assert.match(APP, /<span class="pw-stars-note">🔒 \$\{t\('rd\.private'\)\}<\/span>/);
  assert.match(APP, /if \(btn\.dataset\.act === 'rate'\) \{ rateRecipe\(btn\.dataset\.input, parseInt\(btn\.dataset\.v, 10\)\); return; \}/);
  assert.match(APP, /<span class="pw-pick-rating" title="/);
  assert.match(APP, /<input type="checkbox" id="pw-picker-sortmine">/);
  assert.match(APP, /const ordered = _pwSortMine \? sortByRating\(hits\.map\(h => h\.r\), _ratings\)/);
  assert.match(APP, /\(_pwSortMine \? sortByRating\(byTime, _ratings\) : byTime\)/);
  assert.match(APP, /updateRatingMarks\(\);   \/\/ RD-002/);
});

test('AC3: local only — no server call, nothing public', () => {
  assert.doesNotMatch(RAT, /fetch\(|XMLHttpRequest|sendBeacon|import /, 'ratings.js is pure');
  const rr = APP.slice(APP.indexOf('function rateRecipe('), APP.indexOf('function updateRatingMarks('));
  assert.match(rr, /localStorage\.setItem\(RATINGS_KEY, serializeRatings\(_ratings\)\)/);
  assert.doesNotMatch(rr, /fetch\(|track\(|setSlotValue|markSlotRecipe/, 'no network, no analytics, no slot write');
  for (const k of ['rd.rate', 'rd.star', 'rd.private', 'rd.mine', 'rd.sortMine']) for (const l of LANGS) assert.ok(typeof i18n[l]?.[k] === 'string' && i18n[l][k].trim(), `${k}.${l}`);
  for (const l of LANGS) assert.ok(i18n[l]['rd.star'].includes('{n}'), `rd.star.${l} keeps {n}`);
});
