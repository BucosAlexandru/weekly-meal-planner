// SF-009 — allergen pre-classification and documented verification process.
// Synthetic fixtures only (reviewer ids "owner" / "rev-b", made-up recipes).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  EU14_ALLERGENS, LOCALES, AUTOMATED_RE, ingredientsHash, localeConsistency, normalizeDigits, preclassifyRecipe,
  parseVerifications, validateVerifications, effectiveDecisions, buildVerifiedRecords, reviewOrder,
  parseImpressionsCsv, reviewSheetCsv, slug, PRECLASSIFY_RULES_VERSION,
} from '../../scripts/allergens/lib.mjs';
import { isHardEligible, PRECLASSIFY_RULES_VERSION as ENGINE_RULES } from '../../public/js/diet-filter.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

const all14 = lines => Object.fromEntries(LOCALES.map(lc => [lc, [...lines]]));
const mk = (id, enLines, extra = {}) => {
  const recipe = { id, ingredients: all14(enLines), ...extra };
  return { key: `main:${id}`, set: 'main', id, name: `R${id}`, main: true, hash: ingredientsHash(recipe),
    pre: preclassifyRecipe(recipe), consistency: localeConsistency(recipe), recipe };
};
const R_CLEAN = mk(1, ['200 g rice', '1 onion', '1 tbsp olive oil']);
const R_SOY = mk(2, ['200 g rice', '2 tbsp soy sauce']);          // gluten POSSIBLE, soybeans CONFIRMED
const R_BUTTER = mk(3, ['50 g butter', '200 g rice']);             // milk CONFIRMED
const RECIPES = new Map([R_CLEAN, R_SOY, R_BUTTER].map(r => [r.key, r]));
const POLICY = { reviewers: ['owner'], secondReviewerForAbsent: false, acceptedSourceTypes: ['annex-ii-definition'] };
const NOW = new Date('2026-11-28T12:00:00Z');
const dec = (r, allergen, decision, extra = {}) => ({ recipe: r.key, allergen, decision, sourceType: 'annex-ii-definition',
  sourceRef: 'Reg. (EU) 1169/2011 Annex II', reviewer: 'owner', reviewedAt: '2026-11-28', ingredientsHash: r.hash, _line: 1, ...extra });
const validate = (entries, policy = POLICY, recipes = RECIPES) => validateVerifications(entries, { recipes, policy, now: NOW });

test('pre-classification comes from the SF-004 rules (single source) and is never verified', () => {
  assert.equal(PRECLASSIFY_RULES_VERSION, ENGINE_RULES);
  const lib = read('scripts/allergens/lib.mjs');
  assert.match(lib, /from '\.\.\/\.\.\/public\/js\/diet-filter\.js'/);
  assert.doesNotMatch(lib, /ALLERGEN_RULES\s*=|confirmed:\s*\[/, 'no copy of the term lists');
  assert.equal(R_SOY.pre.verified, false);
  assert.equal(R_SOY.pre.allergens.gluten.state, 'POSSIBLE');
  assert.equal(R_SOY.pre.allergens.soybeans.state, 'CONFIRMED');
  assert.equal(R_CLEAN.pre.allergens.milk, undefined, 'UNKNOWN is not stored as a state, never as absent');
});

test('validator refuses incomplete, automated, unaccepted or contradictory decisions', () => {
  const cases = [
    [{ ...dec(R_CLEAN, 'milk', 'ABSENT'), sourceRef: '' }, /sourceRef missing/],
    [{ ...dec(R_CLEAN, 'milk', 'ABSENT'), reviewer: '' }, /reviewer missing/],
    [{ ...dec(R_CLEAN, 'milk', 'ABSENT'), reviewedAt: '' }, /reviewedAt missing/],
    [{ ...dec(R_CLEAN, 'milk', 'ABSENT'), ingredientsHash: '' }, /ingredientsHash missing/],
    [dec(R_CLEAN, 'milk', 'ABSENT', { reviewer: 'claude' }), /not in the owner policy.*automated tool|automated tool/],
    [dec(R_CLEAN, 'milk', 'ABSENT', { sourceRef: 'pre-classification output' }), /sourceRef names an automated/],
    [dec(R_CLEAN, 'milk', 'ABSENT', { sourceRef: 'ChatGPT said so' }), /sourceRef names an automated/],
    [dec(R_CLEAN, 'milk', 'ABSENT', { reviewer: 'someone-else' }), /not in the owner policy/],
    [dec(R_CLEAN, 'milk', 'ABSENT', { sourceType: 'product-label' }), /not accepted by the owner policy/],
    [dec(R_CLEAN, 'milk', 'ABSENT', { sourceType: 'guess' }), /unknown sourceType/],
    [dec(R_CLEAN, 'milk', 'ABSENT', { reviewedAt: '28.11.2026' }), /not an ISO date/],
    [dec(R_CLEAN, 'milk', 'ABSENT', { reviewedAt: '2027-01-15' }), /in the future/],
    [dec(R_CLEAN, 'kiwi', 'ABSENT'), /unknown allergen/],
    [dec(R_CLEAN, 'milk', 'MAYBE'), /unknown decision/],
    [{ ...dec(R_CLEAN, 'milk', 'ABSENT'), recipe: 'main:999' }, /unknown recipe/],
    [dec(R_BUTTER, 'milk', 'ABSENT'), /contradicts the CONFIRMED/],
    [dec(R_SOY, 'gluten', 'ABSENT'), /POSSIBLE signal: use POSSIBLE_RESOLVED_ABSENT/],
    [dec(R_CLEAN, 'milk', 'POSSIBLE_RESOLVED_ABSENT'), /not POSSIBLE/],
    [dec(R_SOY, 'gluten', 'POSSIBLE_RESOLVED_ABSENT'), /Annex II definition cannot resolve a variable composition/],
  ];
  for (const [entry, re] of cases) {
    const v = validate([entry]);
    assert.equal(v.valid.length, 0, `accepted: ${JSON.stringify(entry)}`);
    assert.ok(v.errors.some(e => re.test(e)), `${re} not in ${JSON.stringify(v.errors)}`);
  }
  // with a product source accepted by a (hypothetical) policy, the POSSIBLE can be resolved
  const wider = { ...POLICY, acceptedSourceTypes: ['annex-ii-definition', 'product-label'] };
  assert.equal(validate([dec(R_SOY, 'gluten', 'POSSIBLE_RESOLVED_ABSENT', { sourceType: 'product-label', sourceRef: 'label photo IMG_0042' })], wider).valid.length, 1);
  // conservative decisions are always allowed
  assert.equal(validate([dec(R_CLEAN, 'milk', 'PRESENT'), dec(R_SOY, 'gluten', 'POSSIBLE_RESOLVED_PRESENT')]).valid.length, 2);
  assert.ok(AUTOMATED_RE.test('auto') && AUTOMATED_RE.test('LLM') && !AUTOMATED_RE.test('owner'));
});

test('a decision on a changed recipe is stale (treated as unverified), never valid', () => {
  const v = validate([dec(R_CLEAN, 'milk', 'ABSENT', { ingredientsHash: 'sha256:' + '0'.repeat(64) })]);
  assert.equal(v.valid.length, 0);
  assert.equal(v.stale.length, 1);
  assert.equal(v.errors.length, 0);
  // any locale edit changes the hash
  const edited = { id: 1, ingredients: all14(['200 g rice', '1 onion', '1 tbsp olive oil']) };
  edited.ingredients.ja = [...edited.ingredients.ja, '少々のバター'];
  assert.notEqual(ingredientsHash(edited), R_CLEAN.hash);
});

test('locale consistency: a missing locale or a different line count blocks absence decisions; quantity wording is only a warning', () => {
  const r = { id: 9, ingredients: all14(['1 egg', '200 g rice']) };
  r.ingredients.de = ['1 Ei'];                        // one line missing
  assert.equal(localeConsistency(r).consistent, false);
  delete r.ingredients.de;
  assert.match(localeConsistency(r).problems.join(), /de: missing/);
  const words = { id: 10, ingredients: all14(['1 whole egg']) };
  words.ingredients.ar = ['بيضة كاملة'];
  const c = localeConsistency(words);
  assert.equal(c.consistent, true);
  assert.equal(c.warnings.length, 1);
  assert.equal(normalizeDigits('٤٠٠ غ'), '400 غ');
  assert.equal(normalizeDigits('२००'), '200');
  assert.equal(normalizeDigits('２'), '2');
  assert.equal(normalizeDigits('½'), ' 1/2');
  // an inconsistent recipe: ABSENT is excluded, PRESENT stays valid
  const bad = { id: 11, ingredients: all14(['200 g rice']) }; bad.ingredients.ko = ['쌀 200g', '버터 10g'];
  const B = { key: 'main:11', set: 'main', id: 11, main: true, hash: ingredientsHash(bad), pre: preclassifyRecipe(bad), consistency: localeConsistency(bad) };
  const recipes = new Map([[B.key, B]]);
  const v = validate([dec(B, 'milk', 'ABSENT'), dec(B, 'gluten', 'PRESENT')], POLICY, recipes);
  assert.equal(v.excluded.length, 1);
  assert.deepEqual(v.valid.map(e => e.allergen), ['gluten']);
});

test('history: the latest valid decision wins; the second-reviewer rule is honoured when switched on', () => {
  const first = dec(R_CLEAN, 'milk', 'PRESENT', { _line: 1 });
  const second = dec(R_CLEAN, 'milk', 'ABSENT', { _line: 2 });
  let eff = effectiveDecisions(validate([first, second]).valid, POLICY);
  assert.equal(eff.get('main:1|milk').decision, 'ABSENT');
  const two = { ...POLICY, reviewers: ['owner', 'rev-b'], secondReviewerForAbsent: true };
  eff = effectiveDecisions(validate([second], two).valid, two);
  assert.equal(eff.get('main:1|milk'), undefined, 'one reviewer is not enough when the rule is on');
  eff = effectiveDecisions(validate([second, { ...second, reviewer: 'rev-b', _line: 3 }], two).valid, two);
  assert.equal(eff.get('main:1|milk').decision, 'ABSENT');
  // default is REQUIRED: a policy without the key behaves like `true`
  const noKey = { reviewers: ['owner'], acceptedSourceTypes: ['annex-ii-definition'] };
  assert.equal(effectiveDecisions(validate([second], noKey).valid, noKey).get('main:1|milk'), undefined);
});

const fullSet = (r, present = [], resolved = {}) => EU14_ALLERGENS.map((id, i) => {
  if (present.includes(id)) return dec(r, id, r.pre.allergens[id]?.state === 'POSSIBLE' ? 'POSSIBLE_RESOLVED_PRESENT' : 'PRESENT', { _line: i + 1 });
  if (resolved[id]) return dec(r, id, 'POSSIBLE_RESOLVED_ABSENT', { sourceType: 'product-label', sourceRef: resolved[id], _line: i + 1 });
  return dec(r, id, 'ABSENT', { _line: i + 1 });
});

test('verified records: only complete (14/14) decisions produce a record, in the shape the SF-004 engine reads', () => {
  const partial = effectiveDecisions(validate(fullSet(R_CLEAN).slice(0, 13)).valid, POLICY);
  assert.deepEqual(buildVerifiedRecords(RECIPES, partial), {}, 'a partial record would imply absence for undecided allergens');
  const eff = effectiveDecisions(validate([...fullSet(R_CLEAN), ...fullSet(R_BUTTER, ['milk'])]).valid, POLICY);
  const recs = buildVerifiedRecords(RECIPES, eff);
  assert.deepEqual(Object.keys(recs).sort(), ['main:1', 'main:3']);
  assert.deepEqual(recs['main:3'].allergens.list, ['milk']);
  assert.equal(recs['main:3'].allergens.verified, true);
  assert.ok(recs['main:3'].allergens.ref.startsWith('sf009:main:3:'));
  // SF-004 engine integration: clean recipe eligible for "no milk", butter recipe not
  const acc = key => ({ tagsOf: () => [], verifiedOf: () => recs[key] && { allergens: recs[key].allergens } });
  assert.ok(isHardEligible(R_CLEAN.recipe, { allergens: ['milk'] }, acc('main:1')));
  assert.ok(!isHardEligible(R_BUTTER.recipe, { allergens: ['milk'] }, acc('main:3')));
  // a resolved POSSIBLE (product source, wider policy) becomes eligible in the engine too
  const wider = { ...POLICY, acceptedSourceTypes: ['annex-ii-definition', 'product-label'] };
  const effSoy = effectiveDecisions(validate(fullSet(R_SOY, ['soybeans'], { gluten: 'label photo IMG_0042' }), wider).valid, wider);
  const recSoy = buildVerifiedRecords(RECIPES, effSoy)['main:2'];
  assert.deepEqual(recSoy.allergens.resolved, { gluten: { ref: 'label photo IMG_0042', note: '' } });
  assert.ok(isHardEligible(R_SOY.recipe, { allergens: ['gluten'] }, { tagsOf: () => [], verifiedOf: () => ({ allergens: recSoy.allergens }) }));
});

test('review order: impressions first, then main meals, then the rest; impressions CSV mapped by slug and summed', () => {
  const list = [
    { key: 'budget:b1', set: 'budget', id: 'b1', main: true },
    { key: 'main:5', set: 'main', id: 5, main: false },
    { key: 'main:2', set: 'main', id: 2, main: true },
    { key: 'main:9', set: 'main', id: 9, main: true },
  ];
  assert.deepEqual(reviewOrder(list).map(r => r.key), ['main:2', 'main:9', 'budget:b1', 'main:5']);
  const slugs = new Map([['pide', 'main:9'], [slug('Ful Medames'), 'main:5']]);
  const imp = parseImpressionsCsv('Top pages,Clicks,Impressions,CTR,Position\nhttps://meal-planner.ro/en/recipes/pide/,1,40,2%,9\nhttps://meal-planner.ro/ar/wasafat/ful-medames/,0,7,0%,20\nhttps://meal-planner.ro/tr/tarifler/pide/,0,5,0%,12\nhttps://meal-planner.ro/en/,3,99,3%,4\n', slugs);
  assert.deepEqual([...imp.entries()].sort(), [['main:5', 7], ['main:9', 45]]);
  assert.deepEqual(reviewOrder(list, imp).map(r => r.key), ['main:9', 'main:5', 'main:2', 'budget:b1']);
});

test('committed outputs are up to date, carry no impressions, and the private ordered sheet is gitignored', () => {
  const r = spawnSync(process.execPath, ['scripts/allergens/preclassify.mjs', '--check'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const head = read('data/allergens/review-sheet.csv').split('\n')[0];
  assert.ok(!head.includes('impressions'));
  assert.match(read('data/allergens/.gitignore'), /^private\/$/m);
  const pre = JSON.parse(read('data/allergens/preclassification.json'));
  assert.equal(pre.verified, false);
  assert.equal(Object.keys(pre.recipes).length, 736);
  assert.ok(Object.values(pre.recipes).every(x => /^sha256:[0-9a-f]{64}$/.test(x.hash)));
});

test('owner policy as decided on 2026-11-28; the agent created no decision (verification file has only comments)', () => {
  const policy = JSON.parse(read('data/allergens/policy.json'));
  assert.deepEqual(policy.reviewers, ['owner']);
  assert.equal(policy.secondReviewerForAbsent, false);
  assert.deepEqual(policy.acceptedSourceTypes, ['annex-ii-definition']);
  const { entries, errors } = parseVerifications(read('data/allergens/verifications.jsonl'));
  assert.deepEqual(errors, []);
  assert.equal(entries.length, 0);
  const recs = JSON.parse(read('data/allergens/verified-records.json'));
  assert.deepEqual(recs.records, {});
});

test('review sheet: one row per recipe × allergen with the pre-classification and current decision', () => {
  const eff = effectiveDecisions(validate([dec(R_BUTTER, 'milk', 'PRESENT')]).valid, POLICY);
  const csv = reviewSheetCsv(reviewOrder([...RECIPES.values()]), eff).trim().split('\n');
  assert.equal(csv.length, 1 + 3 * 14);
  const milkRow = csv.find(l => l.includes('main:3') && l.includes(',milk,'));
  assert.match(milkRow, /,milk,CONFIRMED,butter,1,PRESENT,sha256:/);
});
