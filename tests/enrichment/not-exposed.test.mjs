// FD-004 AC5 — the pilot overlay is NOT exposed: it lives outside public/ and
// nothing that builds or serves pages, JSON-LD, search indexes or PDFs reads
// data/enrichment/**.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NEEDLE = /data[\/]+enrichment|pilot\.overlay|enrichment[\/]+pilot/;

function files(rel, exts) {
  // tracked + untracked (not ignored) files under rel
  const out = execFileSync('git', ['-c', 'core.quotepath=false', 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', rel], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 30 });
  return out.split('\0').filter(f => f && exts.some(e => f.endsWith(e)) && fs.existsSync(path.join(ROOT, f)));
}

test('the overlay lives outside public/ (never served as a static file by the site build)', () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'data/enrichment/pilot.overlay.json')));
  assert.equal(fs.existsSync(path.join(ROOT, 'public/data/enrichment')), false);
});

test('nothing under public/, api/ or scripts/generate-content.mjs references data/enrichment', () => {
  const targets = [
    ...files('public', ['.js', '.mjs', '.html', '.json', '.xml', '.txt']),
    ...files('api', ['.js', '.mjs', '.json']),
    'scripts/generate-content.mjs',
  ];
  assert.ok(targets.length > 1000, `scanned ${targets.length} files`);
  const hits = targets.filter(f => NEEDLE.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  assert.deepEqual(hits, []);
});

test('the build scripts that feed pages / indexes / packs do not read the overlay either', () => {
  for (const f of ['scripts/build-full-index.mjs', 'scripts/build-recipe-packs.mjs', 'scripts/migrate/build-taxonomy.mjs', 'api/generate-pdf.js']) {
    assert.doesNotMatch(fs.readFileSync(path.join(ROOT, f), 'utf8'), NEEDLE, f);
  }
});

test('detector works (positive control)', () => {
  assert.match("fetch('/data/enrichment/pilot.overlay.json')", NEEDLE);
  assert.match("import x from '../../data/enrichment/pilot.overlay.json'", NEEDLE);
});
