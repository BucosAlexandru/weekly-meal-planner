// SF-005 AC5 — the SF-003 report's marker sentence is derived from the rules the
// ACCEPTED cases really use (it used to keep saying "tomato words" after the
// named-vegetable case was removed).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { markerSentence } from '../../scripts/audit/diet-label-review.mjs';
import { ACCEPTED } from '../../scripts/audit/diet-decisions.mjs';

test('marker sentence lists exactly the rules used by ACCEPTED', () => {
  const s = markerSentence(ACCEPTED);
  const rules = [...new Set(Object.values(ACCEPTED).map(a => a.rule))];
  for (const r of rules) assert.ok(s.includes(r), `mentions ${r}`);
  if (!rules.includes('named-vegetable')) assert.ok(!/tomato/i.test(s), 'no stale "tomato words"');
  assert.match(markerSentence({ 1: { rule: 'named-vegetable' } }), /tomato words/);
  assert.equal(markerSentence({}), 'No optional / alternative case is kept.');
});

test('the committed report carries the derived sentence and the owner limits paragraph', () => {
  const md = fs.readFileSync(new URL('../../docs/autonomous/reports/SF-003-diet-label-review.md', import.meta.url), 'utf8');
  assert.ok(md.includes(markerSentence(ACCEPTED)), 'report in sync with the derived sentence (re-run diet-label-review.mjs --write)');
  assert.match(md, /not food-safety guarantees/);
  assert.match(md, /not that none is possible/);
});
