// AC-002 (owner approval 2026-12-01, SB-04): a plan language independent of
// the site UI — recipe names, ingredients, shopping list and PDF; stored only
// in this browser; default = the site language (nothing changes until chosen).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PLAN_LANG_KEY, PLAN_LANGS, parsePlanLang, effectivePlanLang } from '../../public/js/plan-lang.js';
import { i18n, langNames } from '../../public/js/i18n.js';

const APP = fs.readFileSync(new URL('../../public/js/app.js', import.meta.url), 'utf8');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];

test('AC1: stored value is one of the 14 codes or null; malformed ignored; local key', () => {
  assert.equal(PLAN_LANG_KEY, 'mp:plan-lang');
  assert.deepEqual([...PLAN_LANGS].sort(), [...LANGS].sort());
  for (const l of LANGS) assert.equal(parsePlanLang(l), l);
  assert.equal(parsePlanLang(' DE '), 'de');
  for (const bad of [null, undefined, '', 'xx', 'english', 42, {}]) assert.equal(parsePlanLang(bad), null, String(bad));
  assert.equal(effectivePlanLang(null, 'ro'), 'ro');
  assert.equal(effectivePlanLang('de', 'ro'), 'de');
  assert.equal(effectivePlanLang('zz', 'fr'), 'fr');
  for (const l of LANGS) assert.ok(langNames[l], `langNames.${l}`);
});

test('AC2: a "Limba planului" select in the planner bar; recipe content follows planLang()', () => {
  assert.match(APP, /function planLang\(\) \{ return _planLang && i18n\[_planLang\] \? _planLang : lang; \}/);
  assert.match(APP, /try \{ _planLang = parsePlanLang\(localStorage\.getItem\(PLAN_LANG_KEY\)\); \}/);
  // names: every getRecipeText(x, lang) call means the plan language
  assert.match(APP, /const lc = langCode === lang \? planLang\(\) : langCode;\n\s*return recipe\.name\?\.\[lc\]/);
  // ingredients / meta / picker / shopping labels
  for (const s of ['r?.name?.[planLang()]', 'r.ingredients?.[planLang()]', 'rec.ingredients?.[planLang()]', 'rec.desc?.[planLang()]', 'rec.originText?.[planLang()]', 'rec.howIsMade[planLang()]'])
    assert.ok(APP.includes(s), s);
  assert.equal(APP.split('buildShoppingFromRawIngredients(ingredientPairs, planLang())').length - 1, 2);
  // the PDF is printed entirely in the plan language (fonts/RTL match the content)
  const pdf = APP.slice(APP.indexOf('function buildPdfV2Payload() {'), APP.indexOf('function buildPdfV2Payload() {') + 300);
  assert.match(pdf, /const lang = planLang\(\);/);
  // the plan language's pack is loaded (packs hold only {lc, en, ro} per-locale fields)
  assert.match(APP, /if \(pl !== lc && i18n\[pl\]\) \{ try \{ await loadRecipePack\(pl\); \}/);
  // control: rendered with the planner (every mode), text nodes, 14 languages + "same as the site"
  const render = APP.slice(APP.indexOf('function renderTable()'), APP.indexOf('function ensurePlanCardsContainer()'));
  assert.match(render, /renderPlanLangControl\(\);/);
  const ctl = APP.slice(APP.indexOf('function renderPlanLangControl()'), APP.indexOf('async function setPlanLang('));
  assert.match(ctl, /\[''\s*,\s*`\$\{t\('pl\.same'\)\}/);
  assert.match(ctl, /\.\.\.PLAN_LANGS\.map\(c => \[c, langNames\[c\] \|\| c\]\)/);
  assert.doesNotMatch(ctl, /innerHTML/);
});

test('AC3: switching keeps identity and saved plans; no undo step; site UI strings untouched', () => {
  const sw = APP.slice(APP.indexOf('async function setPlanLang('), APP.indexOf('function setHousehold('));
  // review-1 repair: every mode (week, day, meal) keeps its meals — only the
  // display layer is refreshed; no re-render (which emptied day/meal), no slot
  // write (SF-004 inventory unchanged), no undo step, undo history kept
  assert.match(sw, /if \(input && input\.value\.trim\(\)\) syncSlotDisplay\(input\);/);
  assert.doesNotMatch(sw, /renderTable\(\)/);
  assert.doesNotMatch(sw, /markSlotRecipe|setSlotValue/);
  assert.doesNotMatch(sw, /showChangeToast|pushUndoStep/);
  assert.match(sw, /updateShoppingList\(\);/);
  // identity trust accepts the recipe's own name in any of the 14 languages
  // (still case-sensitive, PL-006), so values written in a previous plan
  // language keep resolving by id
  const stm = APP.slice(APP.indexOf('function slotTextMatches'), APP.indexOf('function slotTextMatches') + 700);
  assert.match(stm, /Object\.values\(rec\.name \|\| \{\}\)\.some\(n => typeof n === 'string'/);
  assert.doesNotMatch(stm, /toLowerCase/);
  // the PDF prints every string in the plan language (t shadowed too)
  const pdf = APP.slice(APP.indexOf('function buildPdfV2Payload() {'), APP.indexOf('function buildPdfV2Payload() {') + 400);
  assert.match(pdf, /const t = key => \(i18n\[lang\] && i18n\[lang\]\[key\]\)/);
  assert.match(APP, /READY_IN\[planLang\(\)\]/);
  // restore resolves by identity and writes the name via getRecipeText (plan language)
  const rs = APP.slice(APP.indexOf('async function restorePlanFromStorage()'), APP.indexOf('async function restorePlanFromStorage()') + 3000);
  assert.match(rs, /findRecipeByStoredRef\(slot, allSrc, \{ strictId: true \}\)/);
  assert.match(rs, /getRecipeText\(rec, lang\)/);
  // name matching accepts both languages, so saved values in either resolve
  assert.match(APP, /const candidates = \[r\.name\[lang\], r\.name\[planLang\(\)\], r\.name\.en, r\.name\.ro\];/);
  // UI strings keep the site language (t() is unchanged)
  assert.match(APP, /function t\(key\) \{\n\s*return \(i18n\[lang\] && i18n\[lang\]\[key\]\)/);
});

test('AC4: new strings in 14 languages', () => {
  for (const k of ['pl.label', 'pl.same']) for (const l of LANGS) assert.ok(typeof i18n[l]?.[k] === 'string' && i18n[l][k].trim(), `${k}.${l}`);
});
