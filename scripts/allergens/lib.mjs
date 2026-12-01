// SF-009 — allergen pre-classification and documented verification process.
// Pure functions (no I/O); scripts/allergens/preclassify.mjs does the file work.
//
// Two layers, never mixed (owner, 2026-11-28):
//   1. PRE-CLASSIFICATION — an inference from the English ingredient text,
//      produced by the SF-004 rules in public/js/diet-filter.js (single
//      source). States CONFIRMED / POSSIBLE / UNKNOWN; UNKNOWN never means
//      "absent"; it never yields verified:true.
//   2. VERIFICATION — human decisions in data/allergens/verifications.jsonl
//      (append-only history; a later line for the same recipe + allergen
//      supersedes the earlier one), each with source, reviewer, date and the
//      hash of the recipe's ingredients in all 14 locales. Only valid,
//      current (hash matches), human decisions reach verified-records.json.
import { createHash } from 'node:crypto';
import { localeHits } from './locale-lexicon.mjs';
import {
  EU14_ALLERGENS, ALLERGEN_STATES, PRECLASSIFY_RULES_VERSION, preclassifyAllergens, preclassifyAllergen,
} from '../../public/js/diet-filter.js';

export { EU14_ALLERGENS, PRECLASSIFY_RULES_VERSION };

export const LOCALES = Object.freeze(['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko']);

export const DECISIONS = Object.freeze(['PRESENT', 'ABSENT', 'POSSIBLE_RESOLVED_ABSENT', 'POSSIBLE_RESOLVED_PRESENT']);
export const SOURCE_TYPES = Object.freeze(['annex-ii-definition', 'product-label', 'manufacturer-spec', 'reference-recipe', 'other-documented']);
// Decisions that claim the allergen is NOT in the recipe (the dangerous kind).
const ABSENCE = new Set(['ABSENT', 'POSSIBLE_RESOLVED_ABSENT']);
const PRESENCE = new Set(['PRESENT', 'POSSIBLE_RESOLVED_PRESENT']);

// A reviewer or a source must be a human / a document, never a tool.
export const AUTOMATED_RE = /\b(ai|a\.i\.|gpt|chat\s*gpt|chatgpt|claude|llm|openai|anthropic|gemini|copilot|bard|bot|robot|auto|automatic|automated|automat|preclassif\w*|pre-classif\w*|script|model|inference|inferred|generated)\b/i;

// Recipe key used everywhere: "main:<id>" or "budget:<id>".
export const recipeKey = (set, r) => `${set}:${r.id}`;

// Same slug helper as scripts/generate-content.mjs (recipe URLs).
export const slug = name => String(name || '').toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');

const stable = v => (Array.isArray(v) ? `[${v.map(stable).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`
  : JSON.stringify(v ?? null));

// sha256 of the ingredient lists in all 14 locales (missing locale = null), so
// any edit in any language makes earlier decisions stale.
export function ingredientsHash(recipe) {
  const ing = (recipe && recipe.ingredients) || {};
  const norm = Object.fromEntries(LOCALES.map(lc => [lc, Array.isArray(ing[lc]) ? ing[lc] : (ing[lc] ?? null)]));
  return 'sha256:' + createHash('sha256').update(stable(norm)).digest('hex');
}

// Digits of every script → ASCII; vulgar fractions → "a/b" (so "½" == "1/2").
const DIGIT_BLOCKS = [0x0660, 0x06F0, 0x0966, 0xFF10]; // Arabic-Indic, Extended Arabic-Indic, Devanagari, full-width
const FRACTIONS = { '¼': '1/4', '½': '1/2', '¾': '3/4', '⅓': '1/3', '⅔': '2/3', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8', '⅕': '1/5' };
export function normalizeDigits(s) {
  let out = '';
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    const block = DIGIT_BLOCKS.find(b => c >= b && c <= b + 9);
    out += block !== undefined ? String(c - block) : (FRACTIONS[ch] ? ` ${FRACTIONS[ch]}` : ch);
  }
  return out.replace(/٫/g, '.').replace(/٬/g, '');
}

// Locale consistency: every locale must have an ingredient list with the same
// number of lines as English (a missing or extra line can hide an allergen).
// Quantities written differently (digits vs words, other scripts) are only
// reported as warnings. Allergen agreement (review-1): a locale naming allergen
// X on line i while the English line i has no X signal is a conflict for X
// (scripts/allergens/locale-lexicon.mjs); ABSENT decisions for X are excluded.
export function localeConsistency(recipe) {
  const ing = (recipe && recipe.ingredients) || {};
  const en = Array.isArray(ing.en) ? ing.en : null;
  const problems = [];  // blocking: a missing locale or a different number of lines
  const warnings = [];  // informational: quantities written differently (e.g. "1 egg" vs a word)
  if (!en) return { consistent: false, problems: ['no English ingredient list'], warnings };
  const nums = line => (normalizeDigits(line).match(/\d+(?:[.,]\d+)?/g) || []).map(n => n.replace(',', '.')).sort().join('|');
  for (const lc of LOCALES) {
    if (lc === 'en') continue;
    const l = ing[lc];
    if (!Array.isArray(l)) { problems.push(`${lc}: missing`); continue; }
    if (l.length !== en.length) { problems.push(`${lc}: ${l.length} lines vs en ${en.length}`); continue; }
    for (let i = 0; i < en.length; i++) {
      if (nums(l[i]) !== nums(en[i])) { warnings.push(`${lc}: line ${i + 1} quantities written differently`); break; }
    }
  }
  // Allergen agreement (review-1): a locale naming allergen X on line i while
  // the English line i has no X signal is a conflict for X (blocks ABSENT for X).
  const conflicts = {};
  if (!problems.length) {
    for (let i = 0; i < en.length; i++) {
      const enSignal = preclassifyAllergens({ ingredients: { en: [en[i]] } }).allergens;
      for (const lc of LOCALES) {
        if (lc === 'en') continue;
        for (const [id, term] of Object.entries(localeHits(lc, ing[lc][i]))) {
          if (enSignal[id].state !== ALLERGEN_STATES.UNKNOWN) continue;
          (conflicts[id] = conflicts[id] || []).push({ lc, line: i + 1, term });
        }
      }
    }
  }
  return { consistent: problems.length === 0, problems, warnings, conflicts };
}

// Compact pre-classification of one recipe (only non-UNKNOWN allergens).
export function preclassifyRecipe(recipe) {
  const p = preclassifyAllergens(recipe);
  const lines = Array.isArray(recipe?.ingredients?.en) ? recipe.ingredients.en : [];
  const allergens = {};
  for (const id of EU14_ALLERGENS) {
    const a = p.allergens[id];
    if (a.state === ALLERGEN_STATES.UNKNOWN) continue;
    allergens[id] = {
      state: a.state,
      hits: a.hits.map(h => ({ line: lines.indexOf(h.line), term: h.term, level: h.level })),
    };
  }
  return { rules: p.rules, verified: false, allergens };
}

export const stateOf = (pre, id) => (pre.allergens[id] ? pre.allergens[id].state : ALLERGEN_STATES.UNKNOWN);

// Parse verifications.jsonl text → { entries, errors } (entries keep line no.).
export function parseVerifications(text) {
  const entries = [];
  const errors = [];
  String(text || '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('//')) return;
    try { entries.push({ ...JSON.parse(line), _line: i + 1 }); }
    catch (e) { errors.push(`line ${i + 1}: not valid JSON`); }
  });
  return { entries, errors };
}

const isIsoDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/.test(s) && !Number.isNaN(Date.parse(s));

// Validate every entry against the policy and the current corpus.
//   recipes: Map key → { recipe, hash, pre, consistency }
//   now:     Date (for "not in the future")
// → { valid: [...entries], stale: [...], excluded: [...], errors: [...] }
export function validateVerifications(entries, { recipes, policy, now = new Date() }) {
  const errors = [];
  const valid = [];
  const stale = [];
  const excluded = [];
  for (const e of entries) {
    const at = `line ${e._line}`;
    const errs = [];
    for (const k of ['recipe', 'allergen', 'decision', 'sourceType', 'sourceRef', 'reviewer', 'reviewedAt', 'ingredientsHash']) {
      if (typeof e[k] !== 'string' || !e[k].trim()) errs.push(`${k} missing`);
    }
    if (errs.length) { errors.push(`${at}: ${errs.join(', ')}`); continue; }
    const r = recipes.get(e.recipe);
    if (!r) errs.push(`unknown recipe ${e.recipe}`);
    if (!EU14_ALLERGENS.includes(e.allergen)) errs.push(`unknown allergen ${e.allergen}`);
    if (!DECISIONS.includes(e.decision)) errs.push(`unknown decision ${e.decision}`);
    if (!SOURCE_TYPES.includes(e.sourceType)) errs.push(`unknown sourceType ${e.sourceType}`);
    else if (!(policy.acceptedSourceTypes || []).includes(e.sourceType)) errs.push(`sourceType ${e.sourceType} not accepted by the owner policy`);
    if (!(policy.reviewers || []).includes(e.reviewer)) errs.push(`reviewer ${e.reviewer} not in the owner policy`);
    if (AUTOMATED_RE.test(e.reviewer)) errs.push('reviewer names an automated tool');
    if (AUTOMATED_RE.test(e.sourceRef)) errs.push('sourceRef names an automated tool / inference');
    if (!isIsoDate(e.reviewedAt)) errs.push('reviewedAt is not an ISO date');
    else if (Date.parse(e.reviewedAt) > now.getTime() + 86400000) errs.push('reviewedAt is in the future');
    if (r && EU14_ALLERGENS.includes(e.allergen) && DECISIONS.includes(e.decision)) {
      const st = stateOf(r.pre, e.allergen);
      if (e.decision === 'ABSENT' && st === 'CONFIRMED') errs.push(`ABSENT contradicts the CONFIRMED pre-classification (${r.pre.allergens[e.allergen].hits[0].term})`);
      if (e.decision === 'ABSENT' && st === 'POSSIBLE') errs.push('ABSENT on a POSSIBLE signal: use POSSIBLE_RESOLVED_ABSENT with a product source');
      if (e.decision.startsWith('POSSIBLE_RESOLVED') && st !== 'POSSIBLE') errs.push(`${e.decision} but the pre-classification is ${st}, not POSSIBLE`);
      if (e.decision === 'POSSIBLE_RESOLVED_ABSENT' && st === 'CONFIRMED') errs.push('cannot resolve a CONFIRMED signal as absent');
      if (e.decision === 'POSSIBLE_RESOLVED_ABSENT' && e.sourceType === 'annex-ii-definition') errs.push('an Annex II definition cannot resolve a variable composition (POSSIBLE); a product-level source is needed');
    }
    if (errs.length) { errors.push(`${at}: ${errs.join('; ')}`); continue; }
    if (e.ingredientsHash !== r.hash) { stale.push(e); continue; } // recipe changed since review
    if (ABSENCE.has(e.decision) && !r.consistency.consistent) { excluded.push({ ...e, why: 'locale-inconsistent' }); continue; }
    const cf = (r.consistency.conflicts || {})[e.allergen];
    if (ABSENCE.has(e.decision) && cf && cf.length) { excluded.push({ ...e, why: `locale-conflict: ${cf.map(c => `${c.lc} line ${c.line} "${c.term}"`).join(', ')}` }); continue; }
    valid.push(e);
  }
  return { valid, stale, excluded, errors };
}

// Effective decision per recipe + allergen: the LAST valid entry wins
// (history is kept in the file). With secondReviewerForAbsent, an absence
// decision is effective only if a different reviewer made the same decision
// after the latest change of mind.
export function effectiveDecisions(valid, policy) {
  const by = new Map();
  for (const e of valid) {
    const k = `${e.recipe}|${e.allergen}`;
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(e);
  }
  const out = new Map();
  for (const [k, list] of by) {
    const last = list[list.length - 1];
    // default REQUIRED (AC4): only an explicit `false` in the owner policy turns it off
    if (ABSENCE.has(last.decision) && policy.secondReviewerForAbsent !== false) {
      // trailing run of identical decisions
      const run = [];
      for (let i = list.length - 1; i >= 0 && list[i].decision === last.decision; i--) run.push(list[i]);
      if (new Set(run.map(x => x.reviewer)).size < 2) continue; // not yet confirmed by a second reviewer
    }
    out.set(k, last);
  }
  return out;
}

// verified-records.json: only recipes with an effective decision for ALL 14
// allergens (a partial record would imply absence for the undecided ones).
// Shape = SF-004 verifiedOf(): { allergens: { verified, ref, list, resolved } }.
export function buildVerifiedRecords(recipes, effective) {
  const records = {};
  for (const [key, r] of recipes) {
    const dec = EU14_ALLERGENS.map(id => effective.get(`${key}|${id}`));
    if (dec.some(d => !d)) continue;
    const list = EU14_ALLERGENS.filter((id, i) => PRESENCE.has(dec[i].decision));
    const resolved = {};
    EU14_ALLERGENS.forEach((id, i) => {
      if (dec[i].decision === 'POSSIBLE_RESOLVED_ABSENT') resolved[id] = { ref: dec[i].sourceRef, note: dec[i].note || '' };
    });
    records[key] = {
      allergens: { verified: true, ref: `sf009:${key}:${r.hash.slice(7, 19)}`, list, resolved },
      ingredientsHash: r.hash,
      reviewedBy: [...new Set(dec.map(d => d.reviewer))].sort(),
      lastReviewedAt: dec.map(d => d.reviewedAt).sort().at(-1),
    };
  }
  return records;
}

// Review order (owner): Search Console impressions first (when an impressions
// map is given), then main meals, then the rest; ties by set then id.
export function reviewOrder(list, impressions = null) {
  const imp = k => (impressions && impressions.get(k)) || 0;
  return [...list].sort((a, b) => (imp(b.key) - imp(a.key))
    || (Number(b.main) - Number(a.main))
    || (a.set === b.set ? 0 : a.set === 'main' ? -1 : 1)
    || String(a.id).localeCompare(String(b.id), 'en', { numeric: true }));
}

// Search Console "Pages" export (CSV: page,…,impressions) → Map recipeKey →
// impressions summed over locales. Recipe pages end in /<slug>/.
export function parseImpressionsCsv(text, slugToKey) {
  const rows = String(text || '').split(/\r?\n/).filter(Boolean).map(l => l.split(','));
  if (!rows.length) return new Map();
  const head = rows[0].map(h => h.trim().toLowerCase());
  const iPage = head.findIndex(h => h.includes('page') || h === 'url');
  const iImp = head.findIndex(h => h.includes('impression'));
  const out = new Map();
  if (iPage < 0 || iImp < 0) return out;
  for (const r of rows.slice(1)) {
    const m = /\/([^/]+)\/?$/.exec((r[iPage] || '').trim());
    const key = m && slugToKey.get(m[1]);
    const n = Number(String(r[iImp] || '').replace(/[^\d.]/g, ''));
    if (key && Number.isFinite(n)) out.set(key, (out.get(key) || 0) + n);
  }
  return out;
}

const csvCell = v => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const conflictText = (r, id) => ((r.consistency.conflicts || {})[id] || []).map(c => `${c.lc}:${c.line} ${c.term}`).join(' | ');

// Review sheet: one row per recipe × allergen, in review order.
export function reviewSheetCsv(ordered, effective, { withImpressions = false, impressions = null } = {}) {
  const head = ['order', 'recipe', 'name_en', 'main_meal', ...(withImpressions ? ['impressions'] : []),
    'allergen', 'preclass_state', 'terms', 'en_lines', 'current_decision', 'ingredients_hash', 'locale_consistent', 'locale_conflicts'];
  const rows = [head.join(',')];
  ordered.forEach((r, i) => {
    for (const id of EU14_ALLERGENS) {
      const a = r.pre.allergens[id];
      const d = effective.get(`${r.key}|${id}`);
      rows.push([
        i + 1, r.key, r.name, r.main ? 'yes' : 'no', ...(withImpressions ? [(impressions && impressions.get(r.key)) || 0] : []),
        id, a ? a.state : 'UNKNOWN', a ? [...new Set(a.hits.map(h => h.term))].join(' | ') : '',
        a ? [...new Set(a.hits.map(h => h.line + 1))].join(' ') : '', d ? d.decision : '', r.hash, r.consistency.consistent ? 'yes' : 'no', conflictText(r, id),
      ].map(csvCell).join(','));
    }
  });
  return rows.join('\n') + '\n';
}

// Every locale allergen conflict, for the translation fixes (markdown).
export function localeConflictsMarkdown(recipes) {
  const out = ['# SF-009 — locale allergen conflicts', '',
    'A locale names an allergen on an ingredient line where the English line has no signal for it (`scripts/allergens/locale-lexicon.mjs`). Until the translation (or the English line) is fixed, an ABSENT decision for that allergen is refused. Many rows are gaps in the English rules (e.g. flatbread, baguette, dough) or translation errors; some are lexicon false hits, which only block a verification.', '',
    '| recipe | name | allergen | locale:line term |', '|---|---|---|---|'];
  let n = 0;
  for (const r of recipes.values()) {
    for (const id of EU14_ALLERGENS) {
      const t = conflictText(r, id);
      if (t) { out.push(`| ${r.key} | ${String(r.name).replace(/\|/g, '/')} | ${id} | ${t.replace(/\|/g, '/')} |`); n++; }
    }
  }
  out.splice(4, 0, `Rows: ${n}.`, '');
  return out.join('\n') + '\n';
}

// Coverage per allergen (markdown).
export function coverageMarkdown({ recipes, effective, validation, records, policy }) {
  const all = [...recipes.values()];
  const main = all.filter(r => r.main);
  const lines = [];
  lines.push('# SF-009 — allergen verification coverage', '');
  lines.push('Generated by `node scripts/allergens/preclassify.mjs`. Pre-classification is an inference (rules `' + PRECLASSIFY_RULES_VERSION + '`); only human decisions count as verified.', '');
  lines.push(`- Policy: reviewers ${JSON.stringify(policy.reviewers)}, second reviewer for absence: ${policy.secondReviewerForAbsent === false ? 'off (owner decision)' : 'required'}, accepted sources: ${JSON.stringify(policy.acceptedSourceTypes)}.`);
  lines.push(`- Recipes: ${all.length} (main meals: ${main.length}). Complete verified records: ${Object.keys(records).length} (main meals: ${main.filter(r => records[r.key]).length}).`);
  lines.push(`- Decisions: ${validation.valid.length} valid, ${validation.stale.length} stale (recipe changed), ${validation.excluded.length} excluded (locale-inconsistent recipe), ${validation.errors.length} invalid.`);
  lines.push(`- Locale-inconsistent recipes (missing locale or different line count; cannot be verified as absent until fixed): ${all.filter(r => !r.consistency.consistent).length}.`);
  const inconsistent = all.filter(r => !r.consistency.consistent);
  if (inconsistent.length) lines.push(...inconsistent.map(r => `  - ${r.key} ${r.name}: ${r.consistency.problems.join('; ')}`));
  lines.push(`- Recipes with quantities written differently in some locale (warning only, listed in preclassification.json as localeWarnings): ${all.filter(r => r.consistency.warnings && r.consistency.warnings.length).length}.`);
  lines.push('- Locale allergen conflicts (a locale names the allergen where English has no signal; ABSENT for that allergen is blocked): full list in `locale-conflicts.md`.', '');
  lines.push('| allergen | main: CONFIRMED | main: POSSIBLE | main: UNKNOWN | main decided ABSENT | main decided PRESENT | POSSIBLE pending | locale conflicts (all recipes) |');
  lines.push('|---|---|---|---|---|---|---|---|');
  for (const id of EU14_ALLERGENS) {
    const st = s => main.filter(r => stateOf(r.pre, id) === s).length;
    const dec = set => main.filter(r => { const d = effective.get(`${r.key}|${id}`); return d && set.has(d.decision); }).length;
    const pending = main.filter(r => stateOf(r.pre, id) === 'POSSIBLE' && !effective.get(`${r.key}|${id}`)).length;
    const conf = all.filter(r => ((r.consistency.conflicts || {})[id] || []).length).length;
    lines.push(`| ${id} | ${st('CONFIRMED')} | ${st('POSSIBLE')} | ${st('UNKNOWN')} | ${dec(ABSENCE)} | ${dec(PRESENCE)} | ${pending} | ${conf} |`);
  }
  lines.push('', 'UNKNOWN means "no signal in the text", never "absent". With the owner policy (Annex II definition as the only accepted source), a POSSIBLE signal cannot be resolved as absent and stays excluded under that restriction.');
  return lines.join('\n') + '\n';
}
