// HH-001 — CLAUDE.md invariant 4: a recipe with 9+ EN ingredients needs an
// explicit `servings`. No violations exist today, so the baseline is empty and
// any new one fails (a ratchet with nothing allowed).
import test from 'node:test';
import assert from 'node:assert/strict';
import { audit, MIN_INGREDIENTS_NEEDING_SERVINGS } from '../../scripts/audit/servings-audit.mjs';

const BASELINE = new Set([]); // "corpus:id" entries allowed to violate — may only shrink

test('fixtures: the rule flags only large recipes without an own servings property', () => {
  const nine = Array.from({ length: 9 }, (_, i) => `ingredient ${i}`);
  const a = audit({
    main: [
      { id: 1, name: { en: 'big, none' }, ingredients: { en: nine } },
      { id: 2, name: { en: 'big, explicit' }, ingredients: { en: nine }, servings: 4 },
      { id: 3, name: { en: 'small, none' }, ingredients: { en: nine.slice(0, 8) } },
      { id: 4, name: { en: 'bad value' }, ingredients: { en: ['a'] }, servings: 0 },
      { id: 5, name: { en: 'outlier' }, ingredients: { en: ['a', 'b'] }, servings: 8 },
    ],
    budget: [],
  });
  assert.deepEqual(a.violations.map(x => x.id), [1]);
  assert.deepEqual(a.missing.map(x => x.id), [1, 3]);
  assert.deepEqual(a.invalid.map(x => x.id), [4]);
  assert.ok(a.outliers.some(x => x.id === 5));
  assert.equal(MIN_INGREDIENTS_NEEDING_SERVINGS, 9);
});

test('real corpora: no recipe with 9+ ingredients lacks an explicit servings (ratchet)', () => {
  const a = audit();
  assert.ok(a.total > 700, `${a.total} recipes audited`);
  const unexpected = a.violations.map(x => `${x.corpus}:${x.id}`).filter(k => !BASELINE.has(k));
  assert.deepEqual(unexpected, [], 'add `servings` to these recipes (CLAUDE.md invariant 4)');
  const stale = [...BASELINE].filter(k => !a.violations.some(x => `${x.corpus}:${x.id}` === k));
  assert.deepEqual(stale, [], 'fixed — remove from BASELINE');
  assert.deepEqual(a.invalid.map(x => `${x.corpus}:${x.id}`), [], 'servings must be a positive integer ≤ 24');
});
