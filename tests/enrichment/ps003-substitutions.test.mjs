// PS-003 (owner approval 2026-12-01, SB-07): substitution data + validator.
// Seed from public university extension guides, all "source-cited"; nothing
// is shown to users until a specialist validates it (allergy safety, SF-004).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateSubstitutions, STATES } from '../../scripts/enrichment/validate-substitutions.mjs';

const FILE = new URL('../../data/enrichment/substitutions.json', import.meta.url);
const DATA = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const SCRIPT = fileURLToPath(new URL('../../scripts/enrichment/validate-substitutions.mjs', import.meta.url));
const clone = () => JSON.parse(JSON.stringify(DATA));

test('AC1: the seed file passes the validator (CLI and function)', () => {
  assert.deepEqual(validateSubstitutions(DATA), []);
  const out = execFileSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
  assert.match(out, /^OK \d+ substitutions/);
  assert.deepEqual(STATES, ['source-cited', 'specialist-validated']);
});

test('AC1: the validator rejects missing fields, unknown states and duplicate pairs', () => {
  for (const k of ['from', 'to', 'ratio', 'use']) { const d = clone(); delete d.entries[0][k]; assert.ok(validateSubstitutions(d).some(e => e.includes(`missing ${k}`)), k); }
  for (const k of ['title', 'url', 'publisher']) { const d = clone(); delete d.entries[0].source[k]; assert.ok(validateSubstitutions(d).some(e => e.includes(`missing source.${k}`)), k); }
  { const d = clone(); delete d.entries[0].source; assert.ok(validateSubstitutions(d).some(e => e.includes('missing source'))); }
  { const d = clone(); d.entries[0].state = 'approved'; assert.ok(validateSubstitutions(d).some(e => e.includes('unknown state'))); }
  { const d = clone(); delete d.entries[0].allergenNote; assert.ok(validateSubstitutions(d).some(e => e.includes('allergenNote'))); }
  { const d = clone(); d.entries[0].source.url = 'http://example.com/x'; assert.ok(validateSubstitutions(d).some(e => e.includes('https'))); }
  { const d = clone(); d.entries.push({ ...d.entries[0], id: 'other-id', from: d.entries[0].from.toUpperCase() }); assert.ok(validateSubstitutions(d).some(e => e.includes('duplicate pair'))); }
  { const d = clone(); d.entries.push({ ...d.entries[1], to: 'something else' }); assert.ok(validateSubstitutions(d).some(e => e.includes('duplicate id'))); }
  assert.ok(validateSubstitutions(null).length && validateSubstitutions({}).length);
});

test('AC2: public university sources only, all source-cited, allergen swaps flagged', () => {
  const allowed = ['https://extension.colostate.edu/', 'https://pubs.nmsu.edu/'];
  for (const e of DATA.entries) {
    assert.equal(e.state, 'source-cited', e.id);
    assert.ok(allowed.some(p => e.source.url.startsWith(p)), `${e.id}: ${e.source.url}`);
  }
  const flagged = Object.fromEntries(DATA.entries.map(e => [e.id, e.allergenNote]));
  for (const id of ['milk-soy-almond', 'cornstarch-flour', 'breadcrumbs-cracker', 'breadcrumbs-oats', 'egg-cornstarch', 'butter-margarine', 'egg-bakingpowder-vinegar']) assert.ok(flagged[id], `${id} must carry an allergenNote`);
});

test('AC3: no UI — nothing in public/ reads the substitution data', () => {
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(x => x.isDirectory() ? (x.name === 'recipe-packs' ? [] : walk(`${d}/${x.name}`)) : [`${d}/${x.name}`]);
  const js = walk(fileURLToPath(new URL('../../public/js', import.meta.url))).filter(f => f.endsWith('.js'));
  for (const f of js) assert.ok(!fs.readFileSync(f, 'utf8').includes('substitutions.json'), f);
});
