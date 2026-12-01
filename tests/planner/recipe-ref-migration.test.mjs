// AW-001 — id-based favorites/cart refs: migration design proven on fixtures
// built from the REAL corpus (public/js/recipes.js + recipes-budget.js).
// Exercises public/js/recipe-ref.js as it is today (no live code changes) and
// pins the one hazard the migration spec (docs/autonomous/reports/
// AW-001-id-refs-migration.md) must avoid: legacy name resolution is
// ambiguous for a few EN names, so the migration resolves EXACT-EN first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { recipes } from '../../public/js/recipes.js';
import { BUDGET_RECIPES } from '../../public/js/recipes-budget.js';
import { normalizeRef, makeRef, resolveRef, upgradeRef, dedupeRefs } from '../../public/js/recipe-ref.js';

const ALL = [...recipes, ...BUDGET_RECIPES];
const BY_ID = new Map(ALL.map(r => [r.id, r]));
const LOCALES = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const rec = id => BY_ID.get(id);

// Reference resolver from the migration spec (§Migration step 2): exact EN
// name (case-sensitive, then case-insensitive within the same pool) before the
// any-locale scan. Main recipes before budget, as the planner corpus is ordered.
function resolveEnFirst(entry) {
  const ref = normalizeRef(entry);
  if (!ref) return null;
  if (ref.recipeId != null && BY_ID.has(ref.recipeId)) return BY_ID.get(ref.recipeId);
  if (!ref.en) return null;
  return ALL.find(r => r.name?.en === ref.en)
    || ALL.find(r => (r.name?.en || '').toLowerCase() === ref.en.toLowerCase())
    || resolveRef({ en: ref.en }, null, ALL);
}

test('corpus fixture: ids are unique and every recipe has an EN name (the legacy key)', () => {
  assert.equal(BY_ID.size, ALL.length);
  assert.ok(recipes.length >= 700 && BUDGET_RECIPES.length >= 30);
  assert.equal(ALL.filter(r => !r.name?.en).length, 0);
});

test('makeRef: every recipe produces a new-shape ref that STILL carries en (legacy readers keep working)', () => {
  // plan-cart.js readCart/readFavs and app.js consumePlanCart/favorites drop
  // entries without `en` — so a migrated entry must never lose it.
  for (const r of ALL) {
    for (const lc of ['ro', 'en', 'hi', 'ar', 'zh']) {
      const ref = makeRef(r, lc);
      assert.equal(ref.recipeId, r.id);
      assert.equal(ref.en, r.name.en, `${r.id} en`);
      assert.ok(ref.display, `${r.id} ${lc} display`);
    }
  }
});

test('legacy {en, display} entries resolve and upgrade in place (main + budget, any display locale)', () => {
  for (const id of [1, 134, 500, 'budget_001']) {
    const r = rec(id);
    const legacy = { en: r.name.en, display: r.name.ro };
    assert.equal(resolveRef(legacy, BY_ID, ALL)?.id, id);
    assert.deepEqual(upgradeRef(legacy, BY_ID, ALL, 'de'), { en: r.name.en, display: r.name.de || r.name.en, recipeId: id });
  }
  // a hand-edited / old localized value still resolves (any-locale fallback)
  assert.equal(resolveRef({ en: rec(1).name.fr }, BY_ID, ALL)?.id, 1);
});

test('renamed recipe: an id-carrying ref survives an EN rename; a legacy-only ref is kept untouched, never dropped', () => {
  const orig = rec(1);
  const renamed = { ...orig, name: { ...orig.name, en: 'Spaghetti Carbonara (classic)' } };
  const all2 = ALL.map(r => (r.id === 1 ? renamed : r));
  const byId2 = new Map(all2.map(r => [r.id, r]));
  const withId = makeRef(orig, 'ro');
  assert.equal(resolveRef(withId, byId2, all2)?.id, 1, 'recipeId wins over the stale en');
  assert.equal(upgradeRef(withId, byId2, all2, 'ro').en, 'Spaghetti Carbonara (classic)', 'en refreshed from the live recipe');
  // Recipe 1's old EN name is also its fr/de/it/tr name, so it keeps resolving
  // after the rename (the any-locale fallback) — still the right recipe.
  assert.equal(resolveRef({ en: orig.name.en }, byId2, all2)?.id, 1);
  // Recipe 2's EN name ("Tripe Soup") occurs in no other locale/recipe: after
  // a rename a legacy-only ref is truly orphaned and must come back unchanged.
  const t = rec(2);
  assert.equal(ALL.filter(r => Object.values(r.name).some(n => n.toLowerCase() === t.name.en.toLowerCase())).length, 1);
  const all3 = ALL.map(r => (r.id === 2 ? { ...t, name: { ...t.name, en: 'Romanian Tripe Soup' } } : r));
  const byId3 = new Map(all3.map(r => [r.id, r]));
  const legacyOnly = { en: t.name.en, display: t.name.ro };
  assert.equal(resolveRef(legacyOnly, byId3, all3), null, 'orphaned by the rename');
  assert.deepEqual(upgradeRef(legacyOnly, byId3, all3, 'ro'), legacyOnly, 'kept, never dropped or rewritten');
  assert.equal(resolveRef(makeRef(t, 'ro'), byId3, all3)?.id, 2, 'an id-carrying ref of the same recipe survives');
});

test('unknown / junk entries: unknown names are preserved verbatim, structurally unusable ones are reported as null', () => {
  const unknown = { en: 'A recipe that was deleted', display: 'Rețetă ștearsă' };
  assert.equal(resolveRef(unknown, BY_ID, ALL), null);
  assert.deepEqual(upgradeRef(unknown, BY_ID, ALL, 'en'), unknown);
  assert.deepEqual(upgradeRef({ recipeId: 999999, en: 'Gone', display: 'x' }, BY_ID, ALL, 'en'), { recipeId: 999999, en: 'Gone', display: 'x' });
  for (const junk of [null, 'str', 42, {}, { display: 'only display' }, { en: '' }]) assert.equal(normalizeRef(junk), null);
});

test('dedupeRefs: case-insensitive en dedupe, id dedupe; KNOWN GAP: an id entry and a legacy entry of the same recipe both survive', () => {
  const r = rec(1);
  assert.equal(dedupeRefs([{ en: r.name.en }, { en: r.name.en.toUpperCase() }]).length, 1);
  assert.equal(dedupeRefs([makeRef(r, 'ro'), makeRef(r, 'de')]).length, 1);
  // mixed shapes are keyed differently (id:1 vs en:…) → the migration must
  // upgrade BEFORE deduping (spec §Migration step 3)
  const mixed = [{ en: r.name.en, display: 'x' }, makeRef(r, 'ro')];
  assert.equal(dedupeRefs(mixed).length, 2);
  const upgradedThenDeduped = dedupeRefs(mixed.map(e => upgradeRef(e, BY_ID, ALL, 'ro')));
  assert.equal(upgradedThenDeduped.length, 1);
});

test('HAZARD (pinned): legacy any-locale resolution is ambiguous for 4 EN names — upgradeRef would rewrite to the WRONG recipe', () => {
  const names = new Map();
  for (const r of ALL) for (const lc of LOCALES) {
    const n = r.name?.[lc];
    if (typeof n !== 'string') continue;
    const k = n.toLowerCase();
    if (!names.has(k)) names.set(k, new Set());
    names.get(k).add(r.id);
  }
  const ambiguousEn = ALL.filter(r => names.get(r.name.en.toLowerCase()).size > 1).map(r => r.id);
  assert.deepEqual(ambiguousEn.sort(), [170, 231, 329, 'budget_007'].sort(), 'update the spec table if this set changes');
  // today: a stored favorite "Mercimek Çorbası" (329) resolves to 95 and is
  // rewritten as {en:'Lentil Soup', recipeId:95} — silent data corruption
  const fav329 = { en: rec(329).name.en, display: rec(329).name.ro };
  assert.equal(resolveRef(fav329, BY_ID, ALL).id, 95);
  assert.equal(upgradeRef(fav329, BY_ID, ALL, 'ro').recipeId, 95);
  // budget_007's EN name matches main recipe 231 case-insensitively
  assert.equal(resolveRef({ en: rec('budget_007').name.en }, BY_ID, ALL).id, 231);
});

test('spec resolver (exact EN first) resolves EVERY recipe\'s own EN name to itself', () => {
  const wrong = ALL.filter(r => resolveEnFirst({ en: r.name.en })?.id !== r.id).map(r => r.id);
  assert.deepEqual(wrong, [], 'exact-EN-first must be unambiguous across main + budget');
  assert.equal(resolveEnFirst({ en: rec(329).name.en }).id, 329);
  assert.equal(resolveEnFirst({ en: rec('budget_007').name.en }).id, 'budget_007');
  assert.equal(resolveEnFirst({ en: rec(1).name.fr }).id, 1, 'localized fallback still works');
});

test('a full legacy store migrates without losing any entry (count preserved, unknowns kept, ambiguous ones correct with the spec resolver)', () => {
  const store = [1, 134, 329, 170, 'budget_007', 'budget_001'].map(id => ({ en: rec(id).name.en, display: rec(id).name.ro }));
  store.push({ en: 'Deleted dish', display: 'Fel șters' });
  const migrated = store.map(e => {
    const r = resolveEnFirst(e);
    return r ? makeRef(r, 'ro') : normalizeRef(e);
  });
  assert.equal(migrated.length, store.length);
  assert.deepEqual(migrated.map(m => m.recipeId ?? null), [1, 134, 329, 170, 'budget_007', 'budget_001', null]);
  assert.ok(migrated.every(m => typeof m.en === 'string' && m.en), 'every migrated entry keeps en');
});
