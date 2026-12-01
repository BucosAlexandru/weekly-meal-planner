// PL-005 (owner approval 2026-12-01): no removal without data — plan_generated
// carries the mode so D15 can be applied on real data, and O masă / O zi use
// the same cards as the week (one "Azi" card) instead of the legacy table.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { i18n } from '../../public/js/i18n.js';

const APP = fs.readFileSync(new URL('../../public/js/app.js', import.meta.url), 'utf8');
const CSS = fs.readFileSync(new URL('../../public/css/style.css', import.meta.url), 'utf8');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const RENDER = APP.slice(APP.indexOf('function renderTable()'), APP.indexOf('function ensurePlanCardsContainer()'));
const CARD = APP.slice(APP.indexOf('function renderWeekCards()'), APP.indexOf('function updateWeekOverview()'));

test('AC1: the generator plan_generated carries the planner mode; deep links keep their pinned props (always a week)', () => {
  const calls = [...APP.matchAll(/window\.mpTrack\('plan_generated', \{([^}]*)\}\)/g)].map(m => m[1]);
  assert.equal(calls.length, 4, 'generator button + 3 deep links');
  const gen = calls.filter(c => c.includes("source: 'generator_button'"));
  assert.equal(gen.length, 1);
  assert.match(gen[0], /mode: window\._planMode \|\| 'week'/);
  for (const c of calls.filter(c => !c.includes('generator_button'))) assert.match(c, /^ source: '(autoplan_deeplink|meal_deeplink)' $/, 'deep-link props unchanged (smoke-analytics)');
});

test('AC2: O masă / O zi render the cards (no legacy table rows)', () => {
  assert.match(RENDER, /renderWeekCards\(\); \/\/ PL-005: one card UI for week, day and meal/);
  assert.doesNotMatch(RENDER, /planner-row/);
  assert.match(RENDER, /if \(tableWrap\) tableWrap\.classList\.add\('pw-hidden'\);/);
  assert.doesNotMatch(RENDER, /tableWrap\.classList\.remove\('pw-hidden'\)/);
  // one "Azi" card; meal mode = a single slot labelled as the suggested meal, no ⇄
  assert.match(CARD, /const weekdays = pwMode === 'week' \? [^:]+ : \[t\('today'\)\];/);
  assert.match(CARD, /\$\{pwMode === 'meal' \? '' : mealSlot\(idx, 'dinner'\)\}/);
  assert.match(CARD, /const label {3}= pwMode === 'meal' \? t\('mode\.col\.meal'\)/);
  assert.match(CARD, /\$\{pwMode === 'meal' \? '' : `<button type="button" class="pw-btn pw-btn-swap"/);
  // mode-specific empty-state copy (text only) + the right CTA label
  assert.match(CARD, /t\(pwMode === 'day' \? 'pw\.emptyLeadDay' : 'pw\.emptyLeadMeal'\)/);
  assert.match(CARD, /cta\.textContent = pwMode === 'meal' \? t\('mode\.btn\.meal'\) : `✨ \$\{t\('mode\.btn\.day'\)\}`/);
  // the bar's own Generate is hidden in every card mode (the card owns it)
  assert.match(APP, /classList\.add\('pw-bar-cards'\)/);
  assert.match(CSS, /\.auto-menu-bar\.pw-bar-cards button#auto-menu-btn \{ display: none; \}/);
});

test('AC3: the saved week plan is untouched by day / meal; week-only parts stay week-only', () => {
  assert.match(CARD, /\(pwMode === 'week' \? restorePlanFromStorage\(\) : Promise\.resolve\(\)\)/);
  const save = APP.slice(APP.indexOf('function savePlanToStorage()'), APP.indexOf('function collectWeekSlots()'));
  assert.match(save, /if \(\(window\._planMode \|\| 'week'\) !== 'week'\) return;/, 'existing guard kept');
  assert.match(APP, /\(window\._planMode \|\| 'week'\) === 'week' \? readPlanHistory\(\)\.filter/);
  assert.match(CSS, /#plan-cards:not\(\.pw-mode-week\) \.pw-overview,/);
  assert.match(CSS, /#plan-cards:not\(\.pw-mode-week\) \.pw-history-btn,/);
  for (const k of ['pw.emptyLeadDay', 'pw.emptyLeadMeal']) for (const l of LANGS) {
    const v = i18n[l]?.[k];
    assert.ok(typeof v === 'string' && /[:：]$/.test(v.trim()), `${k}.${l}`);
  }
});
