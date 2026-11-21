// SF-003 — after the fail-safe change there are still enough vegetarian recipes:
// full planner weeks with no foreign recipe, and SEO vegetarian plans that stay
// inside the constraint for consecutive weeks (real generator, PLAN_MEALS_ONLY).
import test from 'node:test';
import assert from 'node:assert/strict';
import { poolStats, simulatePlanner, simulateSeo, currentMenuWeek } from '../../scripts/audit/diet-availability.mjs';

test('vegetarian pools are large enough for a full week', () => {
  const p = poolStats();
  assert.ok(p.vegetarianMainPlanner >= 14, `planner mains ${p.vegetarianMainPlanner}`);
  assert.ok(p.vegetarianMainSeo >= 14, `SEO mains ${p.vegetarianMainSeo}`);
  assert.ok(p.distinctCuisines >= 20, `cuisines ${p.distinctCuisines}`);
});

test('planner week generation with the vegetarian chip: 100 % fill, 14 distinct, nothing outside the constraint', () => {
  const s = simulatePlanner(60);
  assert.equal(s.fillRate, 1);
  assert.equal(s.nonEligiblePicks, 0);
  assert.equal(s.distinctPerWeek.min, 14);
});

test('SEO vegetarian plan over 4 consecutive weeks stays inside the constraint', () => {
  const r = simulateSeo(currentMenuWeek(), 4);
  for (const w of r.weeks) {
    assert.equal(w.nonEligible, 0, `week ${w.week}`);
    assert.equal(w.distinct, 14, `week ${w.week}`);
  }
});
