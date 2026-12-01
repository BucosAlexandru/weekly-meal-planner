#!/usr/bin/env node
// SF-009 — allergen pre-classification + documented verification.
//
//   node scripts/allergens/preclassify.mjs                 # regenerate committed outputs
//   node scripts/allergens/preclassify.mjs --check         # exit 1 if outputs are stale or a decision is invalid
//   node scripts/allergens/preclassify.mjs --impressions <gsc-pages.csv>
//        also writes data/allergens/private/review-sheet.ordered.csv (gitignored:
//        impression counts are business data and the repository is public)
//
// Inputs:  public/js/recipes.js, public/js/recipes-budget.js (14-locale ingredients),
//          data/allergens/policy.json (owner decisions), data/allergens/verifications.jsonl
// Outputs: data/allergens/preclassification.json, data/allergens/review-sheet.csv,
//          data/allergens/verified-records.json, docs/autonomous/reports/allergens/coverage.md
// Nothing here creates a verification: decisions are written by the owner only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recipes as mainRecipes } from '../../public/js/recipes.js';
import budgetModule from '../../public/js/recipes-budget.js';
import { isMainMealCandidate } from '../../public/js/meal-category.js';
import {
  PRECLASSIFY_RULES_VERSION, recipeKey, slug, ingredientsHash, localeConsistency, preclassifyRecipe,
  parseVerifications, validateVerifications, effectiveDecisions, buildVerifiedRecords, reviewOrder,
  parseImpressionsCsv, reviewSheetCsv, coverageMarkdown, localeConflictsMarkdown,
} from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const P = f => path.join(ROOT, f);
const OUT = {
  pre: 'data/allergens/preclassification.json',
  sheet: 'data/allergens/review-sheet.csv',
  records: 'data/allergens/verified-records.json',
  report: 'docs/autonomous/reports/allergens/coverage.md',
  conflicts: 'docs/autonomous/reports/allergens/locale-conflicts.md',
};

export function loadCorpus() {
  const budget = Array.isArray(budgetModule) ? budgetModule : Object.values(budgetModule).find(Array.isArray) || [];
  const recipes = new Map();
  const slugToKey = new Map();
  for (const [set, list] of [['main', mainRecipes], ['budget', budget]]) {
    for (const r of list) {
      const key = recipeKey(set, r);
      recipes.set(key, {
        key, set, id: r.id, name: r.name?.en || r.name?.ro || '',
        main: isMainMealCandidate(r, { allowSalad: false }),
        hash: ingredientsHash(r), pre: preclassifyRecipe(r), consistency: localeConsistency(r),
      });
      if (set === 'main') slugToKey.set(slug(r.name?.en || r.name?.ro), key);
    }
  }
  return { recipes, slugToKey };
}

export function compute({ recipes, policy, verificationsText, impressions = null, now = new Date() }) {
  const parsed = parseVerifications(verificationsText);
  const validation = validateVerifications(parsed.entries, { recipes, policy, now });
  validation.errors.unshift(...parsed.errors);
  const effective = effectiveDecisions(validation.valid, policy);
  const records = buildVerifiedRecords(recipes, effective);
  const ordered = reviewOrder([...recipes.values()]);
  const pre = { rules: PRECLASSIFY_RULES_VERSION, verified: false,
    note: 'Inference from English ingredient text (SF-004 rules). UNKNOWN = no signal, never absent. Never copy into verified records.',
    recipes: Object.fromEntries([...recipes.values()].map(r => [r.key, { hash: r.hash, main: r.main, localeConsistent: r.consistency.consistent,
      ...(r.consistency.consistent ? {} : { localeProblems: r.consistency.problems }),
      ...(r.consistency.warnings.length ? { localeWarnings: r.consistency.warnings } : {}),
      ...(Object.keys(r.consistency.conflicts || {}).length ? { localeConflicts: r.consistency.conflicts } : {}), allergens: r.pre.allergens }])) };
  const outputs = {
    [OUT.pre]: JSON.stringify(pre, null, 1) + '\n',
    [OUT.sheet]: reviewSheetCsv(ordered, effective),
    [OUT.records]: JSON.stringify({ generatedFrom: 'data/allergens/verifications.jsonl', policy, records }, null, 1) + '\n',
    [OUT.report]: coverageMarkdown({ recipes, effective, validation, records, policy }),
    [OUT.conflicts]: localeConflictsMarkdown(recipes),
  };
  const ordered2 = impressions ? reviewOrder([...recipes.values()], impressions) : null;
  return { outputs, validation, effective, records, privateSheet: ordered2 ? reviewSheetCsv(ordered2, effective, { withImpressions: true, impressions }) : null };
}

function main() {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const impIdx = args.indexOf('--impressions');
  const policy = JSON.parse(fs.readFileSync(P('data/allergens/policy.json'), 'utf8'));
  const verificationsText = fs.existsSync(P('data/allergens/verifications.jsonl')) ? fs.readFileSync(P('data/allergens/verifications.jsonl'), 'utf8') : '';
  const { recipes, slugToKey } = loadCorpus();
  const impressions = impIdx >= 0 ? parseImpressionsCsv(fs.readFileSync(args[impIdx + 1], 'utf8'), slugToKey) : null;
  // Stable date for the committed outputs: decisions are judged against "now",
  // outputs themselves contain no timestamp.
  const res = compute({ recipes, policy, verificationsText, impressions });
  let failed = false;
  for (const e of res.validation.errors) { console.error(`INVALID ${e}`); failed = true; }
  for (const [f, content] of Object.entries(res.outputs)) {
    const cur = fs.existsSync(P(f)) ? fs.readFileSync(P(f), 'utf8').replace(/\r\n/g, '\n') : null;
    if (check) {
      if (cur !== content) { console.error(`STALE ${f} (run: node scripts/allergens/preclassify.mjs)`); failed = true; }
    } else if (cur !== content) {
      fs.mkdirSync(path.dirname(P(f)), { recursive: true });
      fs.writeFileSync(P(f), content);
      console.log(`wrote ${f}`);
    }
  }
  if (res.privateSheet && !check) {
    const f = 'data/allergens/private/review-sheet.ordered.csv';
    fs.mkdirSync(path.dirname(P(f)), { recursive: true });
    fs.writeFileSync(P(f), res.privateSheet);
    console.log(`wrote ${f} (gitignored)`);
  }
  console.log(`recipes ${recipes.size} · decisions valid ${res.validation.valid.length}, stale ${res.validation.stale.length}, excluded ${res.validation.excluded.length}, invalid ${res.validation.errors.length} · complete records ${Object.keys(res.records).length}`);
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
