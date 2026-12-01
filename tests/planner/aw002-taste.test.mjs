// AW-002 (owner approval 2026-12-01, SB-09): local 👍/👎; 👎 recipes are never
// generated or rerolled; 👍 gets a deterministic preference; "because you
// liked it" appears only where that preference actually picked the meal.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TASTE_KEY, MAX_LIKED_PER_WEEK, parseTaste, serializeTaste, setTaste, tasteOf, withoutDisliked, preferLiked } from '../../public/js/taste.js';
import { i18n } from '../../public/js/i18n.js';

const APP = fs.readFileSync(new URL('../../public/js/app.js', import.meta.url), 'utf8');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const R = (id, time) => ({ id, time });

test('AC1: local storage shape; malformed ignored; toggle like/dislike/clear', () => {
  assert.equal(TASTE_KEY, 'mp:taste');
  assert.deepEqual(parseTaste('{"likes":[1,"2",2],"dislikes":["2","3",null]}'), { likes: ['1', '2'], dislikes: ['3'] }, 'like wins, dupes removed');
  for (const bad of [null, '', 'x', '[]']) assert.deepEqual(parseTaste(bad), { likes: [], dislikes: [] });
  let t = { likes: [], dislikes: [] };
  t = setTaste(t, 5, 1); assert.equal(tasteOf(t, 5), 1);
  t = setTaste(t, 5, -1); assert.equal(tasteOf(t, '5'), -1, 'switch to dislike');
  t = setTaste(t, 5, -1); assert.equal(tasteOf(t, 5), 0, 'pressing again clears');
  assert.equal(serializeTaste({ likes: ['9', '1'], dislikes: ['3'] }), '{"likes":["1","9"],"dislikes":["3"]}');
});

test('AC2: disliked recipes leave the generation pool', () => {
  const t = { likes: [], dislikes: ['2'] };
  assert.deepEqual(withoutDisliked([R(1), R(2), R(3)], t).map(r => r.id), [1, 3]);
});

test('AC2/AC3: deterministic liked preference; reported slots are exactly where it was used', () => {
  const t = { likes: ['L1', 'L2', 'L3'], dislikes: [] };
  const pool = [R('a'), R('b'), R('c'), R('d'), R('L1', 30), R('L2', 200), R('L3', 30)];
  const picks = [R('a'), R('b'), R('c'), R('d')];
  const max = [75, 75, Infinity, Infinity];
  const used = preferLiked(picks, pool, t, max);
  assert.ok(used.length <= MAX_LIKED_PER_WEEK);
  assert.deepEqual(used, [2, 3]);
  assert.deepEqual(picks.map(r => r.id), ['a', 'b', 'L2', 'L1'], 'from the end of the week, in id order; L2 (200 min) only on an unlimited slot');
  // a liked recipe already picked randomly is NOT reported (no invented reason)
  const picks2 = [R('L1'), R('b')];
  assert.deepEqual(preferLiked(picks2, [R('L1'), R('b')], { likes: ['L1'], dislikes: [] }, null), []);
  // never displaces another liked pick
  const picks3 = [R('L1'), R('L2')];
  assert.deepEqual(preferLiked(picks3, [R('L1'), R('L2'), R('L3')], t, null), []);
  // same input → same output (predictable)
  const p4 = [R('a'), R('b'), R('c')], p5 = [R('a'), R('b'), R('c')];
  assert.deepEqual(preferLiked(p4, pool, t, null), preferLiked(p5, pool, t, null));
  assert.deepEqual(p4, p5);
});

test('app wiring: pool filter, generator preference, reason shown only when used, picker marker', () => {
  assert.match(APP, /pool = withoutDisliked\(pool, _taste\); \/\/ AW-002/);
  assert.match(APP, /const likedSlots = preferLiked\(picks, pool, _taste, maxTimes\);/);
  assert.match(APP, /if \(likedSlots\.includes\(i\) && picks\[i\]\) inp\.dataset\.reasonLiked = String\(picks\[i\]\.id\); else delete inp\.dataset\.reasonLiked;/);
  assert.match(APP, /m\.classList\.toggle\('pw-liked-reason', !!\(rec && input\.dataset\.reasonLiked === String\(rec\.id\)\)\);/);
  assert.match(APP, /tasteOf\(_taste, r\.id\) === 1 \? '<span class="pw-pick-like-mark" aria-hidden="true">👍<\/span> '/);
  const rt = APP.slice(APP.indexOf('function rateTaste('), APP.indexOf('function updateTasteMarks('));
  assert.match(rt, /localStorage\.setItem\(TASTE_KEY, serializeTaste\(_taste\)\)/);
  assert.doesNotMatch(rt, /fetch\(|setSlotValue|markSlotRecipe/, 'local only; no slot write');
});

test('AC4: new strings in 14 languages', () => {
  for (const k of ['aw.like', 'aw.dislike', 'aw.because']) for (const l of LANGS) assert.ok(typeof i18n[l]?.[k] === 'string' && i18n[l][k].trim(), `${k}.${l}`);
});
