// PDF-004 — 14-language PDF regression suite. See scripts/pdf/regression.mjs for
// what each check means. Snapshots: tests/pdf/snapshots/<lc>.txt, rewritten only
// with `node scripts/pdf/regression.mjs --update` (note the update in the
// evidence). Known failures: tests/pdf/regression-expected-failures.json (ratchet).
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAll, readExpectedFailures, normalizeLines, lineDiff, squash, CHECKS } from '../../scripts/pdf/regression.mjs';
import { PDF_LOCALES } from '../../scripts/pdf/fixture-plan.mjs';

test('helpers: normalization drops whitespace and masks the render date; diff is line-based', () => {
  assert.deepEqual(normalizeLines('D AY S\n\n  14 \fMeal-Planner.ro · 21/11/2026 Page 1 of 4'), ['DAYS', '14', 'Meal-Planner.ro·<DATE>Page1of4']);
  assert.deepEqual(normalizeLines('Meal-Planner.ro · 01/02/2027 1/4 ページ'), ['Meal-Planner.ro·<DATE>1/4ページ']);
  assert.deepEqual(lineDiff(['a', 'b', 'c'], ['a', 'x', 'c']), ['- b', '+ x']);
  assert.equal(squash('The week  at a\nglance'), 'THEWEEKATAGLANCE');
});

const { poppler, results } = await runAll();
const expected = readExpectedFailures();

test('all 14 locales are checked', () => {
  assert.deepEqual(results.map(r => r.lang).sort(), [...PDF_LOCALES].sort());
});

for (const r of results) {
  test(`${r.lang}: render, pages, fonts, glyphs, headings, no cooking steps, free clamp, snapshot`, t => {
    if (!poppler) t.diagnostic('pdftotext not available: headings / no-steps / snapshot skipped, clamp checked on the payload only');
    const allowed = new Set(expected[r.lang] || []);
    const failing = CHECKS.filter(k => r.checks[k] === 'fail');
    const unexpected = failing.filter(k => !allowed.has(k)).map(k => `${k}: ${r.details[k] || ''}`);
    assert.deepEqual(unexpected, [], `${r.lang}: unexpected failures (snapshot diff is printed; if the change is intended run --update and note it)`);
    const fixed = [...allowed].filter(k => r.checks[k] === 'pass');
    assert.deepEqual(fixed, [], `${r.lang}: listed as expected failure but now passes — remove from regression-expected-failures.json (ratchet)`);
    if (r.details.headings && r.checks.headings === 'pass') t.diagnostic(r.details.headings);
    if (r.checks.snapshot === 'skip') t.diagnostic(`snapshot not compared: ${r.details.snapshot}`);
  });
}

test('the expected-failure list names only real locales and checks', () => {
  for (const [lc, list] of Object.entries(expected)) {
    if (lc.startsWith('_')) continue;
    assert.ok(PDF_LOCALES.includes(lc), lc);
    for (const k of list) assert.ok(CHECKS.includes(k), `${lc}: ${k}`);
  }
});
