// TC-001 — provenance audit of time / cost / tags.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { classify, disableFill, audit, REGRESSION_COMMIT } from '../../scripts/audit/meta-audit.mjs';

test('classifier on fixtures: explicit vs bucket-default kept apart per field', () => {
  const recipe = { id: 1, name: { en: 'X' }, tipType: 'soup', timeMins: { total: 200 } };
  const eff = { time: 75, costRon: 20, tags: ['one-pot'] };
  const a = classify({ recipe, eff, explicitEntry: undefined, legacyQuick: true });
  assert.deepEqual([a.timeProv, a.costProv, a.tagsProv, a.legacyQuick, a.hasTimeMins, a.timeMinsTotal], ['bucket-default', 'bucket-default', 'bucket-default', true, true, 200]);
  const b = classify({ recipe, eff, explicitEntry: { time: 30, tags: ['quick'] }, legacyQuick: false });
  assert.deepEqual([b.timeProv, b.costProv, b.tagsProv], ['explicit', 'bucket-default', 'explicit'], 'cost has no explicit value ⇒ still a default');
});

test('disableFill neutralises fillDefaults only', () => {
  const src = 'const m = {};\n(function fillDefaults() {\n  m.x = 1;\n})();\nexport const recipesMeta = m;';
  assert.match(disableFill(src), /\(function fillDefaults\(\) \{ return;/);
  assert.throws(() => disableFill('no defaults here'));
});

const a = await audit();

test('real corpus: every recipe classified, explicit + default = total for each field', () => {
  const T = a.totals;
  assert.equal(a.rows.length, T.recipes);
  for (const f of ['time', 'costRon', 'tags']) assert.equal(T[f].explicit + T[f]['bucket-default'], T.recipes, f);
  assert.ok(T.time.explicit > 0 && T.time['bucket-default'] > 0);
});

test('effective values match what the planner reads (recipesMeta)', async () => {
  const { recipesMeta } = await import('../../public/js/recipes-meta.js');
  for (const r of a.rows) assert.equal(r.time, recipesMeta[r.id]?.time ?? null, `id ${r.id}`);
});

const hasHistory = (() => { try { execFileSync('git', ['cat-file', '-e', `${REGRESSION_COMMIT}^`], { stdio: 'ignore' }); return true; } catch { return false; } })();

test('QUICK_IDS regression is reconstructed from the evaluated pre-commit module', { skip: hasHistory ? false : `no git history for ${REGRESSION_COMMIT} (shallow clone)` }, () => {
  const R = a.regression;
  assert.ok(R, 'regression section present');
  assert.ok(R.quickIdsBefore.includes(24) && R.quickIdsBefore.includes(25), 'Hummus (24) and Tabbouleh (25) were in QUICK_IDS');
  for (const id of [24, 25]) {
    const c = R.quickChanged.find(x => x.id === id);
    assert.ok(c, `${id} listed as changed`);
    assert.deepEqual([c.before.time, c.before.quick], [20, true]);
    assert.ok(c.after.time > 30 && !c.after.quick, `${id} lost quick`);
  }
  assert.equal(R.impactQuickIds.lostQuickTag, R.quickChanged.filter(c => c.before.quick && !c.after.quick).length);
});

test('implausibilities are flagged (default/explicit time far from the recipe\'s own timeMins)', () => {
  const kinds = new Set(a.flags.map(f => f.kind));
  for (const f of a.flags) assert.ok(['cost-missing-or-zero', 'time-missing', 'explicit-vs-timeMins', 'default-vs-timeMins'].includes(f.kind));
  assert.ok(a.flags.every(f => Number.isInteger(f.id)));
  assert.ok(kinds.size >= 1, 'at least one implausibility class found on the real corpus');
});
