// RT-002 (owner decision 2026-12-01): recipe-page rating block + planner chip,
// 14-language strings and the RT-001 review follow-ups. NOT activated.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RATINGS_URL, ratingChipHtml, ratingBlockHtml, bindRatingBlock, loadRatings } from '../../public/js/recipe-rating-widget.js';
import { validRecipeId } from '../../public/js/recipe-ratings.js';
import { RATINGS_SALT_ENV, ratingUserKey, eraseRatingsFor } from '../../api/_lib/recipeRatings.js';
import { i18n } from '../../public/js/i18n.js';

const ROOT = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, ROOT), 'utf8');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const KEYS = ['rt.title', 'rt.beFirst', 'rt.rateThis', 'rt.star', 'rt.aria', 'rt.signIn', 'rt.saved'];
const tr = lang => k => i18n[lang][k];
const MAP = { 1: { count: 4, avg: 5 }, 2: { count: 23, avg: 4.6 }, 3: { count: 7, avg: 3.9 } };

test('14 languages: every rt.* string present, placeholders kept', () => {
  for (const l of LANGS) for (const k of KEYS) assert.ok(typeof i18n[l]?.[k] === 'string' && i18n[l][k].trim(), `${k}.${l}`);
  for (const l of LANGS) {
    assert.ok(i18n[l]['rt.star'].includes('{n}'), `rt.star.${l}`);
    assert.ok(i18n[l]['rt.aria'].includes('{avg}') && i18n[l]['rt.aria'].includes('{count}'), `rt.aria.${l}`);
  }
});

test('planner chip: read-only, nothing below 5 ratings, accessible label', () => {
  assert.equal(ratingChipHtml(MAP, 1, 'ro', tr('ro')), '', '★5.0 (4) is never shown');
  assert.equal(ratingChipHtml(MAP, 99, 'ro', tr('ro')), '');
  const chip = ratingChipHtml(MAP, 2, 'ro', tr('ro'));
  assert.equal(chip, '<span class="rmeta-chip rt-chip" role="img" aria-label="4,6 din 5 stele, 23 evaluări">★ 4,6 (23)</span>');
  assert.doesNotMatch(chip, /<button|data-rt-v/, 'no rating control in the planner');
  assert.match(ratingChipHtml(MAP, 2, 'en', tr('en')), /aria-label="4\.6 out of 5 stars, 23 ratings">★ 4\.6 \(23\)</);
});

test('recipe page: invitation below 5, average from 5; sign-in prompt without a verified session', () => {
  const low = ratingBlockHtml({ map: MAP, id: 1, lang: 'ro', t: tr('ro') });
  assert.match(low, /<p class="rt-first">Fii printre primii care notează această rețetă\.<\/p>/);
  assert.doesNotMatch(low, /rt-avg/);
  assert.match(low, /<button type="button" class="rt-signin">Confirmă-ți e-mailul ca să notezi<\/button>/);
  assert.doesNotMatch(low, /data-rt-v/, 'no stars without a verified session');
  const hi = ratingBlockHtml({ map: MAP, id: 3, lang: 'de', t: tr('de') });
  assert.match(hi, /<p class="rt-avg" role="img" aria-label="3,9 von 5 Sternen, 7 Bewertungen">★ 3,9 \(7\)<\/p>/);
});

test('recipe page: verified session gets 5 labelled stars with its own rating pressed', () => {
  const html = ratingBlockHtml({ map: MAP, id: 2, lang: 'en', t: tr('en'), canRate: true, myStars: 4 });
  const stars = [...html.matchAll(/<button type="button" class="rt-star( rt-on)?" data-rt-v="(\d)" aria-pressed="(true|false)" aria-label="([^"]+)">★<\/button>/g)];
  assert.equal(stars.length, 5);
  assert.deepEqual(stars.map(m => [m[2], !!m[1], m[3]]), [['1', true, 'false'], ['2', true, 'false'], ['3', true, 'false'], ['4', true, 'true'], ['5', false, 'false']]);
  assert.equal(stars[0][4], '1 out of 5 stars');
  assert.match(html, /role="group" aria-label="Rate this recipe"/);
  assert.doesNotMatch(ratingBlockHtml({ map: MAP, id: 2, lang: 'en', t: tr('en'), canRate: true, myStars: 9 }), /rt-on/, 'invalid own rating ignored');
});

test('output is escaped', () => {
  const t = k => (k === 'rt.title' ? '<img src=x onerror=alert(1)>' : 'x');
  const html = ratingBlockHtml({ map: {}, id: '"><b', lang: 'en', t });
  assert.doesNotMatch(html, /<img|"><b/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test('click delegation: valid stars and sign-in only', () => {
  let handler; const root = { addEventListener: (ev, fn) => { assert.equal(ev, 'click'); handler = fn; } };
  const got = [];
  bindRatingBlock(root, { onRate: v => got.push(['rate', v]), onSignIn: () => got.push(['signin']) });
  const el = (sel, data) => ({ closest: s => (s === sel ? { dataset: data || {} } : null) });
  handler({ target: el('[data-rt-v]', { rtV: '5' }) });
  handler({ target: el('[data-rt-v]', { rtV: '7' }) });
  handler({ target: el('.rt-signin') });
  handler({ target: { closest: () => null } });
  assert.deepEqual(got, [['rate', 5], ['signin']]);
});

test('not activated: no request while RATINGS_PUBLIC is false; nothing imports the widget', async () => {
  let called = 0;
  assert.deepEqual(await loadRatings(async () => { called++; return { ok: true, text: async () => '{}' }; }), {});
  assert.equal(called, 0);
  assert.equal(RATINGS_URL, '/data/ratings.json');
  for (const p of ['public/js/app.js', 'scripts/generate-content.mjs']) assert.ok(!read(p).includes('recipe-rating-widget'), `${p} not wired`);
  assert.ok(!fs.existsSync(new URL('public/data/ratings.json', ROOT)), 'no ratings file published');
});

test('RT-001 follow-ups: safe-integer ids, dedicated salt, erasure helper', async () => {
  for (const bad of [1e21, 2 ** 53, Number.MAX_VALUE]) assert.ok(!validRecipeId(bad), String(bad));
  assert.ok(validRecipeId(2 ** 53 - 1));
  assert.equal(RATINGS_SALT_ENV, 'RATINGS_HASH_SALT');
  assert.doesNotMatch(read('api/_lib/recipeRatings.js'), /ANALYTICS_HASH_SALT \)|process\.env\.ANALYTICS_HASH_SALT/, 'ratings never use the analytics salt');
  const removed = [];
  const deps = { salt: 's', db: { removeAllFor: async k => removed.push(k) } };
  assert.equal(await eraseRatingsFor('Ana@Example.com', deps), true);
  assert.deepEqual(removed, [ratingUserKey('ana@example.com', 's')]);
  assert.equal(await eraseRatingsFor('a@b.c', { salt: '', db: deps.db }), false, 'not configured → nothing erased');
});
