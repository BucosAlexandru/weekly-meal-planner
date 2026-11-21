#!/usr/bin/env node
// TC-001 — provenance audit of recipe time / cost / tags (read-only).
//
//   node scripts/audit/meta-audit.mjs            → summary
//   node scripts/audit/meta-audit.mjs --json     → full JSON
//   node scripts/audit/meta-audit.mjs --write    → docs/autonomous/reports/TC-001-meta-audit.md
//
// Provenance classes (never merged into one number — owner condition 2026-10-14):
//   explicit       hand-authored entry in recipesMeta (present before fillDefaults runs)
//   timeMins       the recipe's own timeMins.total (recipes.js) — shown on recipe pages,
//                  NOT used by the planner/explorer (they read recipesMeta.time)
//   bucket-default tipType bucket filled in by fillDefaults() (TIME_BY_KIND / COST_BY_KIND)
//   legacy-quick   was in the hand-curated QUICK_IDS fallback (20 min + 'quick') before
//                  commit 3c9b5de320 replaced it with bucket defaults
//
// How "explicit" is determined: recipes-meta.js is evaluated a second time from a
// temporary copy whose fillDefaults() returns immediately; the ids present then are
// the hand-authored ones. The pre-3c9b5de320 module is evaluated the same way from
// `git show 3c9b5de320^:public/js/recipes-meta.js` (module evaluation, not a text
// diff). Without git history (shallow CI clone) that part is reported as unavailable.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const REGRESSION_COMMIT = '3c9b5de320';
const META = path.join(ROOT, 'public', 'js', 'recipes-meta.js');
const RECIPES_URL = pathToFileURL(path.join(ROOT, 'public', 'js', 'recipes.js')).href;
const LABELS_URL = pathToFileURL(path.join(ROOT, 'public', 'js', 'recipe-labels.js')).href;

const { recipes } = await import('../../public/js/recipes.js');
const { recipesMeta: effective } = await import('../../public/js/recipes-meta.js');

let tmpN = 0;
async function importVariant(src, tag) {
  const fixed = src.replace(/from '\.\/recipes\.js'/g, `from '${RECIPES_URL}'`).replace(/from '\.\/recipe-labels\.js'/g, `from '${LABELS_URL}'`);
  const f = path.join(os.tmpdir(), `meta-audit-${process.pid}-${tag}-${tmpN++}.mjs`);
  fs.writeFileSync(f, fixed);
  try { return (await import(pathToFileURL(f).href)).recipesMeta; } finally { fs.rmSync(f, { force: true }); }
}
export const disableFill = src => {
  if (!src.includes('(function fillDefaults() {')) throw new Error('fillDefaults() not found');
  return src.replace('(function fillDefaults() {', '(function fillDefaults() { return;');
};

/** Pure classifier — used on fixtures by the test and on the real corpus. */
export function classify({ recipe, eff, explicitEntry, legacyQuick }) {
  const time = explicitEntry?.time != null ? 'explicit' : 'bucket-default';
  const cost = explicitEntry?.costRon != null ? 'explicit' : 'bucket-default';
  const tags = explicitEntry?.tags ? 'explicit' : 'bucket-default';
  return {
    id: recipe.id, name: recipe.name?.en || recipe.name?.ro, tipType: recipe.tipType || null,
    time: eff?.time ?? null, costRon: eff?.costRon ?? null, tagList: eff?.tags || [],
    timeProv: time, costProv: cost, tagsProv: tags,
    hasTimeMins: recipe.timeMins?.total != null, timeMinsTotal: recipe.timeMins?.total ?? null,
    legacyQuick: !!legacyQuick,
    // Every provenance class that applies to this recipe's TIME (AC1 vocabulary).
    timeClasses: [time, recipe.timeMins?.total != null ? 'timeMins' : null, legacyQuick ? 'legacy-quick' : null].filter(Boolean),
    methodSteps: methodSteps(recipe),
  };
}
// Sentences in the EN method ("howIsMade"), a rough step count.
function methodSteps(recipe) {
  const t = recipe.howIsMade?.en || '';
  return t ? t.split(/(?<=[.!?])\s+(?=[A-Z0-9])/).filter(s => s.trim().length > 3).length : 0;
}

function oldModuleSource() {
  try { return execFileSync('git', ['show', `${REGRESSION_COMMIT}^:public/js/recipes-meta.js`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 }); }
  catch { return null; }
}
function quickIdsFrom(src) {
  const m = /const QUICK_IDS = new Set\(\[([^\]]*)\]\)/.exec(src || '');
  return m ? new Set(m[1].split(',').map(s => Number(s.trim())).filter(Boolean)) : null;
}

export async function audit() {
  const curSrc = fs.readFileSync(META, 'utf8');
  const explicit = await importVariant(disableFill(curSrc), 'explicit');
  const oldSrc = oldModuleSource();
  let old = null, oldExplicit = null, quickIds = null;
  if (oldSrc) {
    old = await importVariant(oldSrc, 'old');               // effective metadata before the commit
    oldExplicit = await importVariant(disableFill(oldSrc), 'oldx');
    quickIds = quickIdsFrom(oldSrc);
  }
  const rows = recipes.map(r => classify({
    recipe: r, eff: effective[r.id], explicitEntry: explicit[r.id],
    legacyQuick: quickIds ? quickIds.has(r.id) && !(oldExplicit && oldExplicit[r.id]) : false,
  }));

  // QUICK_IDS regression: recipes whose effective time or 'quick' tag changed.
  let regression = null;
  if (old) {
    const changed = [];
    for (const r of recipes) {
      const a = old[r.id], b = effective[r.id];
      const qa = !!a?.tags?.includes('quick'), qb = !!b?.tags?.includes('quick');
      const ta = a?.time ?? null, tb = b?.time ?? null;
      const inQuick = !!(quickIds && quickIds.has(r.id) && !(oldExplicit && oldExplicit[r.id]));
      if (ta !== tb || qa !== qb) changed.push({ id: r.id, name: r.name?.en, before: { time: ta, quick: qa, hadEntry: !!a }, after: { time: tb, quick: qb }, inQuickIds: inQuick });
    }
    const qChanged = changed.filter(c => c.inQuickIds);
    const impact = list => ({
      lostQuickChip: list.filter(c => c.before.time != null && c.before.time <= 30 && !(c.after.time <= 30)).length, // planner 'quick' chip: time <= 30
      lostQuickTag: list.filter(c => c.before.quick && !c.after.quick).length,
      newlyOverWeekdayCeiling: list.filter(c => (c.before.time ?? 0) <= 75 && c.after.time > 75).length, // smartPickWeek weekday 75 min
      explorerBucketMoved: list.filter(c => bucket(c.before.time) !== bucket(c.after.time)).length,
      // only recipes that had a value before (ids past the old hard bound had none)
      weekMinutesDelta: list.filter(c => c.before.time != null).reduce((s, c) => s + (c.after.time - c.before.time), 0),
      hadNoEntryBefore: list.filter(c => !c.before.hadEntry).length,
    });
    regression = {
      commit: REGRESSION_COMMIT, quickIdsBefore: quickIds ? [...quickIds] : [],
      quickIdsEffective: rows.filter(x => x.legacyQuick).map(x => x.id),
      changed, quickChanged: qChanged, impactQuickIds: impact(qChanged), impactAll: impact(changed),
    };
  }

  // Implausibilities (AC4): default far from timeMins; cost 0/missing.
  const flags = [];
  for (const x of rows) {
    if (x.costRon == null || x.costRon === 0) flags.push({ id: x.id, name: x.name, kind: 'cost-missing-or-zero', detail: `costRon=${x.costRon}` });
    if (x.time == null) flags.push({ id: x.id, name: x.name, kind: 'time-missing', detail: '' });
    if (x.hasTimeMins && x.time != null) {
      const r = x.timeMinsTotal / x.time;
      if (r >= 2 || r <= 0.5) flags.push({ id: x.id, name: x.name, kind: x.timeProv === 'explicit' ? 'explicit-vs-timeMins' : 'default-vs-timeMins', detail: `planner time ${x.time} min vs recipe timeMins.total ${x.timeMinsTotal} min` });
    }
    // Step-count signal (heuristic, stated in the report): a default time that
    // looks far too short or too long for the length of the method.
    if (x.timeProv === 'bucket-default' && x.time != null) {
      const steps = x.methodSteps;
      if ((x.time <= 20 && steps >= 10) || (x.time >= 70 && steps > 0 && steps <= 3)) flags.push({ id: x.id, name: x.name, kind: 'default-vs-step-count', detail: `default time ${x.time} min for a ${steps}-step method` });
    }
  }
  const count = (k, v) => rows.filter(r => r[k] === v).length;
  return {
    totals: {
      recipes: rows.length,
      time: { explicit: count('timeProv', 'explicit'), 'bucket-default': count('timeProv', 'bucket-default') },
      costRon: { explicit: count('costProv', 'explicit'), 'bucket-default': count('costProv', 'bucket-default') },
      tags: { explicit: count('tagsProv', 'explicit'), 'bucket-default': count('tagsProv', 'bucket-default') },
      withTimeMins: rows.filter(r => r.hasTimeMins).length,
      legacyQuick: rows.filter(r => r.legacyQuick).length,
    },
    rows, regression, flags,
  };
}
const bucket = t => (t == null ? 'none' : t <= 30 ? '0-30' : t <= 60 ? '31-60' : '61+');

function md(a) {
  const T = a.totals, R = a.regression;
  const L = [
    '# TC-001 — Time / cost / tags provenance audit',
    '',
    '_Generated by `node scripts/audit/meta-audit.mjs --write`. Read-only: nothing in recipes-meta.js or any data was changed. Verified/explicit values and defaults are counted separately and never merged._',
    '',
    '## Provenance totals',
    '',
    `| Field | explicit (hand-authored) | bucket-default (tipType) |`, '|---|---|---|',
    `| time | ${T.time.explicit} | ${T.time['bucket-default']} |`,
    `| costRon | ${T.costRon.explicit} | ${T.costRon['bucket-default']} |`,
    `| tags | ${T.tags.explicit} | ${T.tags['bucket-default']} |`,
    '',
    `- ${T.recipes} recipes. ${T.withTimeMins} carry their own \`timeMins\` (recipe pages show it; the planner, explorer and Week Overview read \`recipesMeta.time\` only).`,
    `- legacy-quick (in QUICK_IDS before ${R?.commit || REGRESSION_COMMIT} and without an explicit entry): ${R ? T.legacyQuick : 'unavailable (no git history)'}.`,
    '',
    '## QUICK_IDS regression (commit ' + REGRESSION_COMMIT + ')',
    '',
  ];
  if (!R) L.push('Git history for the commit is not available here; run in a full clone.', '');
  else {
    L.push(`QUICK_IDS at \`${REGRESSION_COMMIT}^\` (read from the evaluated module): ${R.quickIdsBefore.length} ids — ${R.quickIdsBefore.join(', ')}. Of these, **${R.quickIdsEffective.length}** had no explicit entry, so the 20-min/quick fallback really applied to them.`, '',
      `Recipes whose effective \`time\` or \`quick\` tag changed in that commit: **${R.changed.length}** (of which ${R.quickChanged.length} from QUICK_IDS; the rest are recipes that had no entry at all before — ids beyond the old hard bound — or changed bucket).`, '',
      '### Impact', '',
      '| Effect | QUICK_IDS recipes | All changed recipes |', '|---|---|---|',
      `| Lost the planner "quick" chip (time ≤ 30 → > 30) | ${R.impactQuickIds.lostQuickChip} | ${R.impactAll.lostQuickChip} |`,
      `| Lost the \`quick\` tag (≤30-min badge / tag filters) | ${R.impactQuickIds.lostQuickTag} | ${R.impactAll.lostQuickTag} |`,
      `| Newly above the 75-min weekday ceiling (smartPickWeek) | ${R.impactQuickIds.newlyOverWeekdayCeiling} | ${R.impactAll.newlyOverWeekdayCeiling} |`,
      `| Moved to another Explorer time bucket (≤30 / 31–60 / 60+) | ${R.impactQuickIds.explorerBucketMoved} | ${R.impactAll.explorerBucketMoved} |`,
      `| Sum of minutes added, recipes that had a value before (Week Overview totals drift) | +${R.impactQuickIds.weekMinutesDelta} | ${R.impactAll.weekMinutesDelta >= 0 ? '+' : ''}${R.impactAll.weekMinutesDelta} |`,
      `| Had no metadata at all before (ids past the old hard bound; gained defaults) | ${R.impactQuickIds.hadNoEntryBefore} | ${R.impactAll.hadNoEntryBefore} |`,
      '', '### QUICK_IDS recipes, before → after', '',
      '| id | Recipe | time before → after | quick before → after |', '|---|---|---|---|',
      ...R.quickChanged.map(c => `| ${c.id} | ${c.name} | ${c.before.time} → ${c.after.time} | ${c.before.quick ? 'yes' : 'no'} → ${c.after.quick ? 'yes' : 'no'} |`), '',
      `### Every recipe whose effective time or quick tag changed in ${REGRESSION_COMMIT} (${R.changed.length})`, '',
      '| id | Recipe | time before → after | quick before → after | in QUICK_IDS |', '|---|---|---|---|---|',
      ...R.changed.map(c => `| ${c.id} | ${String(c.name).replace(/\|/g, '/')} | ${c.before.hadEntry ? c.before.time : '(no entry)'} → ${c.after.time} | ${c.before.quick ? 'yes' : 'no'} → ${c.after.quick ? 'yes' : 'no'} | ${c.inQuickIds ? 'yes' : ''} |`), '');
  }
  L.push('## Restoration options (for the owner — none applied)', '',
    '| Option | What it does | Trade-offs |', '|---|---|---|',
    '| A. Restore QUICK_IDS as an explicit, labelled list | Re-add the hand-curated ids as explicit `{ time: 20, tags: [..., "quick"] }` entries marked as legacy | Brings back the chip/badge for the 2024 curation instantly; the 20-min figure itself was never measured, so it keeps an unverified number — just a better-looking one. |',
    '| B. Author explicit times from the recipes\' own data | Use `timeMins.total` where present, otherwise derive from method steps and set `time` explicitly | Most honest; costs editorial work (a few hundred recipes) and needs review; changes many plan picks at once. |',
    '| C. Keep bucket defaults, label them | Leave numbers as they are but stop presenting them as exact (e.g. "~45 min", no quick badge from defaults) | Zero data work, no false precision; quick recipes stay invisible to the quick filter. |',
    '| D. Hybrid | A for the legacy quick set now, B over time, C for whatever is still default | Fast relief plus a path to verified data; two mechanisms to maintain until B finishes. |', '');
  L.push('## Implausibilities (AC4)', '', 'Signals: planner time vs the recipe\'s own `timeMins.total` (ratio ≥ 2 or ≤ 0.5); a bucket-default time of ≤ 20 min for a method of ≥ 10 sentences, or ≥ 70 min for ≤ 3 sentences (heuristic: sentences of the EN method approximate steps); cost 0 or missing (BRAIN §6: never show 0).', '');
  const byKind = {};
  for (const f of a.flags) (byKind[f.kind] ||= []).push(f);
  if (!a.flags.length) L.push('None.', '');
  for (const [k, list] of Object.entries(byKind)) {
    L.push(`### ${k} — ${list.length}`, '', '| id | Recipe | Detail |', '|---|---|---|', ...list.map(f => `| ${f.id} | ${f.name} | ${f.detail} |`), '');
  }
  L.push('## Per-recipe provenance', '', 'Time classes: `explicit` / `bucket-default` = where the planner\'s `time` comes from; `timeMins` = the recipe also carries its own timeMins (shown on its page); `legacy-quick` = it was in QUICK_IDS before ' + REGRESSION_COMMIT + '.', '',
    '| id | Recipe | tipType | time | time classes | costRon (prov) | tags (prov) | timeMins | method sentences |', '|---|---|---|---|---|---|---|---|---|',
    ...a.rows.map(r => `| ${r.id} | ${String(r.name).replace(/\|/g, '/')} | ${r.tipType || ''} | ${r.time} | ${r.timeClasses.join(', ')} | ${r.costRon} (${r.costProv}) | ${r.tagList.join(' ')} (${r.tagsProv}) | ${r.timeMinsTotal ?? ''} | ${r.methodSteps} |`), '');
  return L.join('\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const a = await audit();
  if (process.argv.includes('--json')) console.log(JSON.stringify(a, null, 2));
  else {
    console.log(JSON.stringify(a.totals));
    if (a.regression) console.log(`QUICK_IDS ${a.regression.quickIdsBefore.length} (effective ${a.regression.quickIdsEffective.length}); changed in ${REGRESSION_COMMIT}: ${a.regression.changed.length}; impact(quick ids) ${JSON.stringify(a.regression.impactQuickIds)}; impact(all) ${JSON.stringify(a.regression.impactAll)}`);
    console.log(`flags: ${a.flags.length}`);
  }
  if (process.argv.includes('--write')) {
    const out = path.join(ROOT, 'docs', 'autonomous', 'reports', 'TC-001-meta-audit.md');
    fs.writeFileSync(out, md(a));
    console.error(`wrote ${path.relative(ROOT, out)}`);
  }
}
