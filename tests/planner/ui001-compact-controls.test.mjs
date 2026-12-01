// UI-001 (owner 2026-12-01, frontend council + owner decision): the planner card
// keeps ONE feedback row with only 👎 ("nu mi-o mai propune", local, affects
// generation) and the 🍲 "Gătesc dublu" pill; per-slot 👍 and ★ are removed
// (rating moves to the recipe page, RT-001). The 👍 reason sits in the kind
// row clear of the ⇄ 🎲 ✕ actions; logical CSS only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = p => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8').split('\r\n').join('\n');
const APP = read('public/js/app.js');
const CSS = read('public/css/style.css');
const MIN = read('public/css/style.min.css');
const UI = CSS.slice(CSS.indexOf('/* UI-001'), CSS.indexOf('/* HH-002: "Gătesc pentru'));
const tpl = APP.slice(APP.indexOf('<div class="pw-meal">'), APP.indexOf('</div>\n        </div>`;') + 30);

test('AC1: one .pw-foot after the meta with only badge → 👎 → 🍲', () => {
  const at = s => { const i = tpl.indexOf(s); assert.ok(i > 0, `${s} in the slot template`); return i; };
  const meta = at('class="pw-meta"'), foot = at('<div class="pw-foot">');
  const badge = at('class="pw-leftover-badge"'), dislike = at('class="pw-taste-btn" data-act="dislike"');
  const dbl = at('class="pw-double" data-act="double"');
  assert.ok(meta < foot && foot < badge && badge < dislike && dislike < dbl);
  assert.equal(tpl.split('<div class="pw-foot">').length - 1, 1, 'exactly one feedback row per meal');
  assert.doesNotMatch(tpl, /data-act="like"|class="pw-stars"|data-act="rate"/, 'no per-slot 👍 or ★');
  assert.match(tpl, /data-act="dislike" data-input="\$\{inputId\}" aria-pressed="false" aria-label="\$\{t\('aw\.dislike'\)\}"/);
});

test('AC1: 👎 still filters generation; 🍲 pill has aria-pressed and a state-matching title', () => {
  assert.match(APP, /pool = withoutDisliked\(pool, _taste\); \/\/ AW-002/);
  assert.match(tpl, /class="pw-double" data-act="double" data-input="\$\{inputId\}" aria-pressed="false" title="\$\{t\('tc\.double'\)\}">/);
  assert.match(APP, /dbl\.setAttribute\('aria-pressed', String\(valid\.includes\(id\)\)\); dbl\.title = t\(valid\.includes\(id\) \? 'tc\.doubleOn' : 'tc\.double'\);/);
});

test('AC2: the reason lives in the kind row with reserved space for the actions', () => {
  assert.match(tpl, /<div class="pw-meal-kind"><span aria-hidden="true">\$\{emoji\}<\/span> \$\{label\}<span class="pw-reason">💚 \$\{t\('aw\.because'\)\}<\/span><\/div>/);
  assert.equal(tpl.split('class="pw-reason"').length - 1, 1);
  assert.match(UI, /\.pw-meal\.pw-filled \.pw-meal-kind \{ padding-inline-end: 148px; \}/);
  assert.match(UI, /@media \(hover: hover\) and \(pointer: fine\) \{\n\s*\.pw-meal\.pw-filled \.pw-meal-kind \{ padding-inline-end: 112px; \}/);
  assert.match(UI, /\.pw-meal-kind \{ flex-wrap: wrap; \}/);
  assert.match(UI, /\.pw-meal-kind \.pw-reason \{ text-transform: none; letter-spacing: normal; min-width: 0;/);
});

test('AC2: picker keeps the 👍 mark and shows the ★ sort toggle only with stored ratings; no planner legend', () => {
  assert.match(APP, /tasteOf\(_taste, r\.id\) === 1 \? '<span class="pw-pick-like-mark" aria-hidden="true">👍<\/span> '/);
  assert.match(APP, /backdrop\.querySelector\('\.pw-picker-sort'\)\.hidden = !Object\.keys\(_ratings\)\.length;/);
  assert.match(UI, /\.pw-picker-sort\[hidden\] \{ display: none; \}/);
  assert.doesNotMatch(APP, /pw-fb-legend/);
});

test('AC2: full-contrast 👎, 44px touch targets, logical properties only', () => {
  assert.match(UI, /\.pw-taste-btn \{ width: 28px; height: 28px; opacity: 1;/);
  const coarse = UI.slice(UI.indexOf('@media (pointer: coarse) {'));
  assert.match(coarse, /\.pw-taste-btn \{ width: 44px; height: 44px; \}/);
  assert.match(coarse, /\.pw-foot \.pw-double \{ min-height: 44px; \}/);
  assert.doesNotMatch(UI, /margin-left|margin-right|padding-left|padding-right|\bleft:|\bright:/);
});

test('AC4: minified CSS rebuilt; no dead slot-star CSS', () => {
  assert.ok(MIN.includes('.pw-foot{display:flex;flex-wrap:wrap'));
  assert.ok(!/\.pw-star\{|\.pw-stars\{/.test(MIN), 'slot-star rules removed');
});
