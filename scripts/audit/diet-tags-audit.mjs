#!/usr/bin/env node
// SF-001 — read-only audit of vegetarian / vegan labels (updated by SF-003).
//
//   node scripts/audit/diet-tags-audit.mjs           # per-recipe labels + summary
//   node scripts/audit/diet-tags-audit.mjs --json    # machine-readable
//   node scripts/audit/diet-tags-audit.mjs --write   # docs/autonomous/reports/SF-001-diet-tags-audit.md
//
// Label sources audited: recipesMeta[id].tags — hand-authored entries
// ("explicit"), the reviewed list VERIFIED_DIET ("reviewed"), anything else
// ("default", which since SF-003 never carries a diet label) — and the planner's
// "vegetarian" chip: the live rule in public/js/diet-filter.js when app.js uses
// it, otherwise the legacy negative regex extracted from app.js.
// Detection: every ingredient line index in all 14 locales
// (scripts/audit/diet-vocabulary.mjs; per-locale coverage measured by
// tests/audit/diet-vocabulary-coverage.test.mjs, not assumed); text folded for
// case/diacritics except ro/hi/ja/ko/zh. Deterministic, no network, never
// modifies data.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recipes } from '../../public/js/recipes.js';
import { recipesMeta, VERIFIED_DIET } from '../../public/js/recipes-meta.js';
import { isVegetarianEligible } from '../../public/js/diet-filter.js';
import { ACCEPTED } from './diet-decisions.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// Vocabulary + per-locale matcher live in diet-vocabulary.mjs (re-exported here).
import { ALTERNATIVE_RE, classifyIndex, classifyLine, normalizeLine, fold, LOCALES, FLESH, ANIMAL_PRODUCT, AMBIGUOUS, TRAPS, REWRITES } from './diet-vocabulary.mjs';
export { ALTERNATIVE_RE, classifyIndex, classifyLine, normalizeLine, fold, LOCALES, FLESH, ANIMAL_PRODUCT, AMBIGUOUS, TRAPS, REWRITES };

// Hand-authored recipesMeta ids = numeric keys of the object literal before fillDefaults().
export function explicitMetaIds(source) {
  const head = source.split('(function fillDefaults')[0];
  return new Set([...head.matchAll(/^\s*(\d+):\s*\{/gm)].map(m => Number(m[1])));
}

// The default-tagging regexes inside fillDefaults(), extracted from source, so the
// report can say which term a regex default missed.
export function defaultTagRegexes(metaSource) {
  const grab = name => { const m = new RegExp(`const ${name} = \\/(.+?)\\/([a-z]*);`).exec(metaSource); return m ? new RegExp(m[1], m[2]) : null; };
  return { meatFish: grab('MEAT_FISH_RE'), dairyEgg: grab('DAIRY_EGG_RE') };
}

// How app.js decides the "vegetarian" chip: 'label' (diet-filter.js, SF-003) or
// 'regex' (the legacy negative ingredient regex).
// `appSource` may be app.js + planner-core.js concatenated (the chip moved
// to planner-core.js in SF-003); 'label' requires the planner to import it.
export function plannerVegMode(appSource) {
  const at = appSource.indexOf("id: 'vegetarian'");
  if (at < 0) return null;
  const block = appSource.slice(at, at + 400);
  if (/isVegetarianEligible\(r\.tags\)/.test(block) && /from '\.\/diet-filter\.js'/.test(appSource)) return 'label';
  return plannerVegRegex(appSource) ? 'regex' : null;
}

// The legacy planner "vegetarian" chip regex, extracted from app.js.
export function plannerVegRegex(appSource) {
  const at = appSource.indexOf("id: 'vegetarian'");
  if (at < 0) return null;
  const m = /return\s*!\/(.+?)\/\.test\(ingr\)/.exec(appSource.slice(at, at + 600));
  return m ? new RegExp(m[1]) : null;
}

// vegChip: a RegExp (legacy chip: passes when it does NOT match the RO lines)
// or a function (tags, recipe) => boolean (label-based chip).
// accepted: recorded decisions (diet-decisions.mjs ACCEPTED) — a finding whose
// every offending line is the accepted line becomes severity 'accepted'.
export function auditRecipes(list, meta, explicitIds, vegChip, defaultRes = {}, reviewedIds = new Set(), accepted = {}) {
  const rows = [];
  const perRecipe = [];
  const counts = { recipes: list.length, vegetarianTag: { explicit: 0, reviewed: 0, default: 0 }, veganTag: { explicit: 0, reviewed: 0, default: 0 }, plannerChipPasses: 0 };
  for (const r of list) {
    const tags = meta[r.id]?.tags || [];
    const source = explicitIds.has(r.id) ? 'explicit' : reviewedIds.has(r.id) ? 'reviewed' : 'default';
    const isVeg = tags.includes('vegetarian') || tags.includes('vegan');
    const isVegan = tags.includes('vegan');
    if (tags.includes('vegetarian')) counts.vegetarianTag[source]++;
    if (isVegan) counts.veganTag[source]++;
    const en = r.ingredients?.en || [];
    const n = Math.max(0, ...LOCALES.map(lc => (r.ingredients?.[lc] || []).length));
    const lines = Array.from({ length: n }, (_, i) => ({ i, line: en[i] ?? '', ...classifyIndex(r, i) }));
    const flesh = lines.filter(l => Object.keys(l.flesh).length);
    const animal = lines.filter(l => Object.keys(l.animalProduct).length);
    const amb = lines.filter(l => Object.keys(l.ambiguous).length);
    const chipPasses = typeof vegChip === 'function' ? !!vegChip(tags, r)
      : vegChip ? !vegChip.test((r.ingredients?.ro || r.ingredients?.en || []).join(' ').toLowerCase()) : null;
    if (chipPasses) counts.plannerChipPasses++;
    const base = { id: r.id, name: r.name?.en || r.name?.ro || '', tags: tags.filter(t => t === 'vegetarian' || t === 'vegan'), source };
    const ev = cat => l => {
      const hit = l[cat];
      const lc = hit.en ? 'en' : Object.keys(hit)[0];
      const shown = lc === 'en' ? l.line : `${l.line} ⟨${lc}: ${r.ingredients[lc][l.i]}⟩`;
      return { index: l.i, line: shown, term: hit[lc], matchedIn: Object.keys(hit), enMatch: !!hit.en, alternative: ALTERNATIVE_RE.test(l.line) };
    };
    perRecipe.push({
      id: r.id, name: base.name, vegetarian: tags.includes('vegetarian'), vegan: isVegan, tagSource: source, plannerChipVegetarian: chipPasses,
      fleshTerms: [...new Set(flesh.map(l => Object.values(l.flesh)[0]))], animalProductTerms: [...new Set(animal.map(l => Object.values(l.animalProduct)[0]))],
    });
    // High unless every offending line is optional / offers an alternative;
    // 'accepted' when that line is a recorded decision (rule checked in tests).
    const acc = accepted[r.id];
    const isAccepted = evs => !!acc && evs.length > 0 && evs.every(e => acc.en.test(en[e.index] || ''));
    const sev = evs => isAccepted(evs) ? 'accepted' : evs.every(e => e.alternative) ? 'medium' : 'high';
    // fillDefaults() tests the joined EN lines; report the terms it did not catch.
    const miss = (re, evs) => source === 'default' && re ? [...new Set(evs.filter(e => !re.test(en[e.index] || '')).map(e => e.enMatch ? e.term : `${e.term} [${e.matchedIn.join(',')}; EN line has no known term]`))] : [];
    const push = (kind, evs, extra = {}) => rows.push({ ...base, severity: sev(evs), kind, evidence: evs, ...extra });
    if (isVeg && flesh.length) { const e = flesh.map(ev('flesh')); push('veg-tag-with-animal-flesh', e, { defaultRegexMisses: miss(defaultRes.meatFish, e) }); }
    if (isVegan && animal.length) { const e = animal.map(ev('animalProduct')); push('vegan-tag-with-animal-product', e, { defaultRegexMisses: miss(defaultRes.dairyEgg, e) }); }
    if (isVeg && !flesh.length && amb.length) { const e = amb.map(ev('ambiguous')); rows.push({ ...base, severity: isAccepted(e) ? 'accepted' : 'medium', kind: 'veg-tag-with-unspecified-stock', evidence: e }); }
    if (chipPasses && flesh.length) push('planner-veg-chip-passes-animal-flesh', flesh.map(ev('flesh')));
    if (!isVeg && !flesh.length && !amb.length) rows.push({ ...base, severity: 'low', kind: 'untagged-looks-vegetarian', evidence: [] });
  }
  const order = { high: 0, medium: 1, accepted: 2, low: 3 };
  rows.sort((a, b) => order[a.severity] - order[b.severity] || a.kind.localeCompare(b.kind) || a.id - b.id);
  const byKind = {};
  for (const x of rows) { const k = `${x.kind} [${x.severity}]`; byKind[k] = (byKind[k] || 0) + 1; }
  const regexGaps = {};
  for (const x of rows) for (const t of x.defaultRegexMisses || []) regexGaps[t] = (regexGaps[t] || 0) + 1;
  return { counts, byKind, regexGaps, findings: rows, perRecipe: perRecipe.sort((a, b) => a.id - b.id), plannerChipRegexFound: !!vegChip,
    plannerChipMode: typeof vegChip === 'function' ? 'label' : vegChip ? 'regex' : null };
}

export function renderReport(a) {
  const md = s => String(s).replace(/\|/g, '\\|');
  const section = (title, kind, note) => {
    const xs = a.findings.filter(f => f.kind === kind);
    return [
      `## ${title} (${xs.length})`, '', note, '',
      ...(xs.length ? ['| sev | id | name (EN) | tags | tag source | offending line → term | matched in |', '|---|---|---|---|---|---|---|',
        ...xs.map(f => {
          const e = f.evidence.find(x => !x.alternative) || f.evidence[0] || { line: '', term: '', matchedIn: [] };
          const more = f.evidence.length > 1 ? ` (+${f.evidence.length - 1} more)` : '';
          return `| ${f.severity} | ${f.id} | ${md(f.name)} | ${f.tags.join(', ') || '—'} | ${f.source} | ${md(e.line)} → **${md(e.term)}**${more}${e.alternative ? ' _(optional/alternative)_' : ''} | ${(e.matchedIn || []).join(', ') || '—'} |`;
        })] : ['None.']),
      '',
    ];
  };
  const low = a.findings.filter(f => f.kind === 'untagged-looks-vegetarian');
  return [
    '# SF-001 — Diet-tag consistency audit (vegetarian / vegan)',
    '',
    '_Generated by `node scripts/audit/diet-tags-audit.mjs --write` (read-only, deterministic). Re-run after recipe or metadata changes._',
    '',
    '## Summary',
    '',
    '| Metric | Value |',
    '|---|---|',
    `| Recipes | ${a.counts.recipes} |`,
    `| Tagged \`vegetarian\` — hand-authored / reviewed list / unreviewed default | ${a.counts.vegetarianTag.explicit} / ${a.counts.vegetarianTag.reviewed} / ${a.counts.vegetarianTag.default} |`,
    `| Tagged \`vegan\` — hand-authored / reviewed list / unreviewed default | ${a.counts.veganTag.explicit} / ${a.counts.veganTag.reviewed} / ${a.counts.veganTag.default} |`,
    `| Pass the planner "vegetarian" chip (${a.plannerChipMode === 'label' ? 'label-based, diet-filter.js' : a.plannerChipMode === 'regex' ? 'legacy regex' : 'chip NOT found'}) | ${a.counts.plannerChipPasses} |`,
    ...Object.entries(a.byKind).map(([k, v]) => `| ${k} | ${v} |`),
    '',
    '## Method',
    '',
    '- Labels audited: `recipesMeta[id].tags` (source = `explicit` for a hand-authored key in `public/js/recipes-meta.js`, `reviewed` for an id in `VERIFIED_DIET`, else `default` — which since SF-003 never receives a diet label), and the planner chip `vegetarian` (the live rule in `public/js/diet-filter.js` when `app.js` uses it, otherwise the legacy regex applied to the RO lines as the app did).',
    '- Detection: every ingredient line index is checked in all 14 locales (`scripts/audit/diet-vocabulary.mjs`: animal flesh, animal products and unspecified stock have a vocabulary in every locale; zh/ja/ko matched as substrings, ar with article/prefix variants). Coverage is measured, not assumed: `tests/audit/diet-vocabulary-coverage.test.mjs` checks each locale against the EN line on the same index (floors: flesh ≥ 94 %, animal products ≥ 92 %, unspecified stock ≥ 70 %; table in `docs/autonomous/reports/SF-003-diet-label-review.md`). A line counts if **any** locale matches; "matched in" lists them. Text is folded for case and diacritics, except ro/hi/ja/ko/zh, which keep their marks.',
    '- Severity: **high** = a vegetarian/vegan label (tag or chip) on a recipe with animal flesh, or a vegan tag with dairy/egg/honey; **medium** = the offending ingredient is optional/has a stated alternative, or a vegetarian/vegan tag with an unspecified "stock/broth/bouillon"; **accepted** = the offending line is a recorded SF-003 decision (`scripts/audit/diet-decisions.mjs`, option explicit in all 14 locales — enforced by tests); **low** = recipe without a vegetarian tag that shows no animal-flesh term (possible missing tag — lacto-ovo vegetarian dishes included).',
    '- Limits: a term match is a lead, not a verdict (Worcestershire is counted as flesh-derived because it normally contains anchovy; homographs removed or trapped so far: fr moule(s)/caille, pt vaca (dairy rewritten)/peru/dobrada/rãs, es manteca/clara, de Rinde/spezifisch/Palatschinken, ru кабачковая икра/сыром/косточки, tr et/kuşbaşı/kavurmak, hi कीमा की हुई, ja サンマ/サバ/ブリ/ラム, zh 绞肉机/茄肉). SF-003 corrects only conflicts confirmed by reading the recipe, preferably matched in ≥ 2 locales.',
    '',
    ...section('Vegetarian/vegan tag on a recipe with animal flesh', 'veg-tag-with-animal-flesh', 'Wrong label shown to users (Explorer/plan filters, tag strips). Medium = the offending ingredient is optional or has a stated alternative.'),
    ...section('Vegan tag on a recipe with dairy, egg or honey', 'vegan-tag-with-animal-product', 'Medium = optional or with a stated alternative.'),
    ...section('Planner "vegetarian" chip lets animal flesh through', 'planner-veg-chip-passes-animal-flesh', a.plannerChipMode === 'label' ? 'Label-based chip (SF-003): only recipes with a reviewed vegetarian/vegan label pass.' : 'Legacy chip regex (applied to the RO lines) only knows a short list: pui, porc, vită, carne, pește, somon, ton, creveți, miel, beef, chicken, pork, fish, shrimp, lamb, bacon, prosciutto.'),
    ...section('Vegetarian/vegan tag with unspecified stock', 'veg-tag-with-unspecified-stock', 'Vegetarian only if a vegetable stock is used; the recipe text does not say.'),
    '## Root-cause hints — terms the `fillDefaults()` regexes miss',
    '',
    'For conflicts whose tag came from the regex default: the offending term is not matched by `MEAT_FISH_RE` / `DAIRY_EGG_RE` in `public/js/recipes-meta.js`.',
    '',
    ...(Object.keys(a.regexGaps).length ? ['| term | conflicts |', '|---|---|', ...Object.entries(a.regexGaps).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).map(([t, n]) => `| ${md(t)} | ${n} |`)] : ['None.']),
    '',
    `## Low — untagged but looks vegetarian (${low.length})`,
    '',
    low.length ? `ids: ${low.map(f => f.id).join(', ')}` : 'None.',
    '',
    `## Appendix — effective diet labels per recipe (${a.perRecipe.length})`,
    '',
    'veg = `vegetarian` tag, vegan = `vegan` tag, source = where the tags come from (`explicit` hand-authored / `default` regex), chip = passes the planner "vegetarian" filter, animal terms = flesh and animal-product terms found in any locale.',
    '',
    '| id | name (EN) | veg | vegan | source | chip | animal terms |',
    '|---|---|---|---|---|---|---|',
    ...a.perRecipe.map(p => `| ${p.id} | ${md(p.name)} | ${p.vegetarian ? '✓' : ''} | ${p.vegan ? '✓' : ''} | ${p.tagSource} | ${p.plannerChipVegetarian ? '✓' : ''} | ${md([...p.fleshTerms, ...p.animalProductTerms].join(', '))} |`),
    '',
  ].join('\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const metaSrc = fs.readFileSync(path.join(ROOT, 'public/js/recipes-meta.js'), 'utf8');
  const appSrc = fs.readFileSync(path.join(ROOT, 'public/js/app.js'), 'utf8') + '\n' +
    (fs.existsSync(path.join(ROOT, 'public/js/planner-core.js')) && /from '\.\/planner-core\.js'/.test(fs.readFileSync(path.join(ROOT, 'public/js/app.js'), 'utf8'))
      ? fs.readFileSync(path.join(ROOT, 'public/js/planner-core.js'), 'utf8') : '');
  const mode = plannerVegMode(appSrc);
  const chip = mode === 'label' ? (tags => isVegetarianEligible(tags)) : plannerVegRegex(appSrc);
  const audit = auditRecipes(recipes, recipesMeta, explicitMetaIds(metaSrc), chip, defaultTagRegexes(metaSrc), new Set(Object.keys(VERIFIED_DIET).map(Number)), ACCEPTED);
  const args = process.argv.slice(2);
  if (args.includes('--json')) console.log(JSON.stringify(audit, null, 2));
  else {
    console.log('id\tveg\tvegan\tsource\tchip\tanimal terms\tname');
    for (const p of audit.perRecipe) console.log([p.id, p.vegetarian ? 'veg' : '-', p.vegan ? 'vegan' : '-', p.tagSource, p.plannerChipVegetarian ? 'chip' : '-', [...p.fleshTerms, ...p.animalProductTerms].join(',') || '-', p.name].join('\t'));
    const c = audit.counts;
    console.log(`recipes ${c.recipes} · vegetarian tag ${c.vegetarianTag.explicit}+${c.vegetarianTag.reviewed}+${c.vegetarianTag.default} (explicit+reviewed+default) · vegan tag ${c.veganTag.explicit}+${c.veganTag.reviewed}+${c.veganTag.default} · chip (${audit.plannerChipMode}) passes ${c.plannerChipPasses}`);
    console.log(Object.entries(audit.byKind).map(([k, v]) => `${k}: ${v}`).join(' · ') || 'no findings');
  }
  if (args.includes('--write')) {
    const out = path.join(ROOT, 'docs/autonomous/reports/SF-001-diet-tags-audit.md');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, renderReport(audit));
    if (!args.includes('--json')) console.log(`wrote ${path.relative(ROOT, out)}`);
  }
}
