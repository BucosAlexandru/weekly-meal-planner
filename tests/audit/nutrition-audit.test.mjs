// FD-001: nutrition audit helpers on fixtures + a smoke run on the real corpus.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  missingFields, atwaterKcal, atwaterDeviation, plausibilityIssues, auditRecipes, renderReport,
} from '../../scripts/audit/nutrition-audit.mjs';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts/audit/nutrition-audit.mjs');

test('Atwater: 4/4/9 and relative deviation', () => {
  const n = { cal: 500, prot: 25, carb: 50, fat: 20, fib: 5 }; // 100 + 200 + 180 = 480
  assert.equal(atwaterKcal(n), 480);
  assert.equal(atwaterDeviation(n), 0.04);
  assert.deepEqual(plausibilityIssues(n), []);
});

test('missing or non-numeric fields', () => {
  assert.deepEqual(missingFields({ cal: 300, prot: 10, carb: 40, fat: 5 }), ['fib']);
  assert.deepEqual(missingFields({ cal: '300', prot: null, carb: NaN, fat: 1, fib: 2 }), ['cal', 'prot', 'carb']);
  assert.deepEqual(missingFields(undefined), ['cal', 'prot', 'carb', 'fat', 'fib']);
  assert.equal(atwaterKcal({ cal: 1, prot: 1, fat: 1 }), null);
  assert.equal(atwaterDeviation({ cal: 0, prot: 1, carb: 1, fat: 1 }), null, 'no division by zero');
});

test('plausibility flags', () => {
  const issues = plausibilityIssues({ cal: 2500, prot: -1, carb: 3, fat: 10, fib: 4 });
  assert.ok(issues.includes('cal > 2000'));
  assert.ok(issues.includes('prot < 0'));
  assert.ok(issues.includes('fib > carb'));
  assert.ok(issues.some(i => i.startsWith('Atwater deviation')));
  assert.deepEqual(plausibilityIssues({ cal: 0, prot: 0, carb: 0, fat: 0, fib: 0 }), ['cal ≤ 0']);
});

test('auditRecipes counts coverage, fallback and flags', () => {
  const list = [
    { id: 1, name: { en: 'Good' }, nutrition: { cal: 480, prot: 25, carb: 50, fat: 20, fib: 5 } },
    { id: 2, name: { en: 'Off' }, nutrition: { cal: 900, prot: 10, carb: 20, fat: 5, fib: 1 } },
    { id: 3, name: { en: 'Partial' }, nutrition: { cal: 300, prot: 10, carb: 40, fat: 10 } },
    { id: 4, name: { en: 'None' } },
  ];
  const a = auditRecipes(list);
  assert.equal(a.total, 4);
  assert.equal(a.withNutrition, 3);
  assert.equal(a.heuristicFallback, 1);
  assert.deepEqual(a.heuristicIds, [4]);
  assert.equal(a.completeness.fib, 2);
  assert.deepEqual(a.flagged.map(f => f.id), [2, 3]);
  assert.ok(a.flagged[1].reasons.includes('missing fib'));
  const md = renderReport(a);
  assert.match(md, /\*\*Heuristic fallback\*\*.*\*\*1\*\*/);
  assert.match(md, /\| 2 \| Off \|/);
});

test('runs on the real corpus (read-only, exit 0, JSON)', () => {
  const r = spawnSync(process.execPath, [SCRIPT, '--json'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const a = JSON.parse(r.stdout);
  assert.ok(a.total >= 700);
  assert.equal(a.withNutrition + a.heuristicFallback, a.total);
  assert.equal(a.heuristicIds.length, a.heuristicFallback);
});
