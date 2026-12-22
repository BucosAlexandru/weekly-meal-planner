// I18N-003: owner rule (2026-12-07) — every UI string, alert, error and email
// ships in all 14 languages. Global guard over every translation table the
// client and the server use, plus the code-email templates.
//
// Known gaps that live OUTSIDE this task's files (app.js, checkout.js, api/*)
// are listed in docs/ai/I18N_AUDIT_2026-12.md and pinned below as an exact
// list: a NEW gap fails, and fixing a known one fails too until its entry is
// removed here (the list can only shrink).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { LANGS, ROOT, sourceFiles, tables, tableProblems, bypasses, needsTranslation } from '../../scripts/audit/i18n-coverage.mjs';
import { i18n, langNames, seoParagraphs, pdfMessages, MOTIV, access } from '../../public/js/i18n.js';
import { HOLIDAY_STRINGS, HOLIDAY_LANGS } from '../../public/js/holiday-strings.js';
import { PR_STRINGS, PR_LANGS } from '../../public/js/pro-recovery.js';

const flat = (o, pre = '') => Object.entries(o || {}).flatMap(([k, v]) =>
  v && typeof v === 'object' && !Array.isArray(v) ? flat(v, pre ? `${pre}.${k}` : k)
    : Array.isArray(v) ? v.flatMap((x, i) => (x && typeof x === 'object' ? flat(x, `${pre ? pre + '.' : ''}${k}[${i}]`) : [[`${pre ? pre + '.' : ''}${k}[${i}]`, x]]))
      : [[pre ? `${pre}.${k}` : k, v]]);

// Language-first table { ro: {...}, en: {...}, … }: same keys, non-empty.
function checkLanguageFirst(name, table) {
  const en = new Map(flat(table.en));
  assert.ok(en.size > 0, `${name}.en has keys`);
  const problems = [];
  for (const lc of LANGS) {
    if (!table[lc]) { problems.push(`${lc}: missing`); continue; }
    const m = new Map(flat(table[lc]));
    for (const [k, v] of en) {
      if (typeof v === 'string' && v.trim() === '') continue;
      const val = m.get(k);
      if (val === undefined || val === null || (typeof val === 'string' && val.trim() === '')) problems.push(`${lc}.${k}: missing or empty`);
    }
  }
  assert.deepEqual(problems, [], `${name}: every key in all 14 languages`);
}

test('the 14 language codes are the same everywhere', () => {
  assert.deepEqual(LANGS, ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko']);
  assert.deepEqual(HOLIDAY_LANGS, LANGS);
  assert.deepEqual(PR_LANGS, LANGS);
});

test('i18n.js UI strings: every key in all 14 languages, none empty', () => checkLanguageFirst('i18n', i18n));
test('i18n.js MOTIV + access: every key in all 14 languages', () => { checkLanguageFirst('MOTIV', MOTIV); checkLanguageFirst('access', access); });
test('i18n.js language names, SEO paragraphs and PDF messages: 14 non-empty strings', () => {
  for (const [name, t] of Object.entries({ langNames, seoParagraphs, pdfMessages })) {
    for (const lc of LANGS) assert.ok(typeof t[lc] === 'string' && t[lc].trim(), `${name}.${lc}`);
    for (const lc of LANGS.filter(l => l !== 'en')) assert.notEqual(t[lc], t.en, `${name}.${lc} is not a copy of English`);
  }
});
test('holiday strings: every key in all 14 languages', () => checkLanguageFirst('HOLIDAY_STRINGS', HOLIDAY_STRINGS));
test('Pro-recovery strings: every key has the 14 languages, none empty', () => {
  for (const [k, v] of Object.entries(PR_STRINGS)) {
    assert.deepEqual(Object.keys(v).sort(), [...LANGS].sort(), `PR_STRINGS.${k} has exactly the 14 codes`);
    for (const lc of LANGS) assert.ok(String(v[lc]).trim(), `PR_STRINGS.${k}.${lc}`);
  }
});

// Every 14-language object literal in public/js and api (inline tables in
// app.js, checkout.js, pantry.js, recipe-labels.js, generate-pdf.js, …).
const KNOWN_TABLE_GAPS = [
  // docs/ai/I18N_AUDIT_2026-12.md F1 — app.js FILTER_LABELS (not in I18N-003 scope)
  'public/js/app.js ro filter.asian identical to English "Asian"',
];
test('every inline translation table in public/js and api: 14 languages, none empty, no copy of English', () => {
  const found = [];
  let n = 0;
  for (const f of sourceFiles()) for (const t of tables(f)) {
    n++;
    for (const p of tableProblems(t)) found.push(`${t.file} ${p.lc} ${p.key} ${p.why}`);
  }
  assert.ok(n >= 100, `scanned ${n} tables (expected the app's ~118)`);
  assert.deepEqual(found.sort(), [...KNOWN_TABLE_GAPS].sort(), 'gaps other than the documented follow-ups');
});

test('identical-to-English check ignores brand names, numbers and units only', () => {
  for (const s of ['⭐ Premium', '25 min', 'PDF', '€3', '{{RECIPE_COUNT}}', 'Meal-Planner.ro']) assert.equal(needsTranslation(s), false, s);
  for (const s of ['Asian', 'Download plan', 'recipes']) assert.equal(needsTranslation(s), true, s);
});

// User-visible literals outside the tables: each is a documented follow-up
// (none lives in i18n.js / holiday-strings.js, so none is fixed here).
test('every user-visible literal outside the tables is listed in the audit report', () => {
  const report = readFileSync(path.join(ROOT, 'docs/ai/I18N_AUDIT_2026-12.md'), 'utf8');
  const missing = [];
  for (const f of sourceFiles()) for (const b of bypasses(f)) if (!report.includes(`${b.file}:${b.line}`)) missing.push(`${b.file}:${b.line} ${b.kind} ${JSON.stringify(b.text)}`);
  assert.deepEqual(missing, [], 'literals not yet listed in docs/ai/I18N_AUDIT_2026-12.md');
});

test('the literal scan sees || fallbacks, thrown errors and API plain-text bodies', () => {
  // (public/js/portal.js no longer has these since its 14-language fix; the old patterns live in a fixture)
  const sample = bypasses('tests/i18n/fixtures/scan-sample.js').map(b => `${b.line} ${b.kind} ${b.text}`);
  assert.ok(sample.includes('11 alert() Eroare la deschiderea portalului.'), 'alert(e.message || fallback)');
  assert.ok(sample.includes('6 throw Portal session failed'), 'throw new Error(data?.error || fallback)');
  assert.ok(sample.includes('9 alert() Nu am putut deschide portalul.'), 'alert(literal)');
  assert.deepEqual(bypasses('public/js/portal.js'), [], 'portal.js shows only its 14-language table');
  assert.ok(bypasses('api/stripe-webhook.js').some(b => b.kind === 'API send()'), 'res.send(text)');
});

// Server email: the 6-digit code email (EML-001 / OP-13 staged templates).
const OP13 = 'docs/autonomous/reports/staged/OP-13';
for (const file of ['magic-link.html', 'confirm-signup.html']) {
  test(`code email ${file}: a non-empty block for each of the 14 languages, English fallback`, () => {
    const html = readFileSync(path.join(ROOT, OP13, file), 'utf8');
    for (const lc of LANGS) {
      const re = new RegExp(`\\{\\{ (?:else )?if eq \\.Data\\.lang "${lc}" \\}\\}([\\s\\S]*?)\\{\\{ (?:else|end)`);
      const m = re.exec(html);
      assert.ok(m, `${file}: block for ${lc}`);
      assert.match(m[1].replace(/<[^>]+>/g, ' '), /\p{L}{3,}/u, `${file}: ${lc} block has text`);
    }
    const fallback = /\{\{ else \}\}([\s\S]*?)\{\{ end \}\}/.exec(html);
    assert.ok(fallback && /code/i.test(fallback[1]), `${file}: English fallback`);
    assert.match(html, /\{\{ \.Token \}\}/);
  });
}
