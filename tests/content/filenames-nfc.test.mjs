// QA-004 — every tracked path under public/ must be NFC-normalized.
// Decomposed (NFD) names (e.g. uploaded through the GitHub web UI from macOS)
// show up as untracked NFC "phantom" twins in every macOS checkout with
// core.precomposeunicode=true, and can be mistaken for real work.
//
// Owner note 2026-11-21: the factory now runs on Windows, where the symptom does
// not occur (checked 2026-11-22: `git status` shows no phantoms), so the 9 known
// NFD files are NOT renamed here — this test is a ratchet: the known list may
// only shrink (a rename to NFC must remove the entry), and any NEW non-NFC path
// fails. None of the 9 is referenced by code or pages (QA-004 evidence).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// NFC spellings of the known NFD-named files (compared after NFC-normalizing).
const KNOWN_NFD = [
  'public/images/Crème Brûlée.jpeg',
  'public/images/Fricassée de poulet.jpeg',
  'public/images/İskender Kebap.jpeg',
  'public/images/Künefe.jpeg',
  'public/images/Mercimek Çorbası.jpeg',
  'public/images/Papanași.jpeg',
  'public/images/Pastéis de Nata.jpeg',
  'public/images/Soufflé au Fromage.jpeg',
  'public/images/Tripas à Moda do Porto.jpeg',
].map(p => p.normalize('NFC'));

function trackedPublicPaths() {
  const out = execFileSync('git', ['-c', 'core.quotepath=false', 'ls-files', '-z', '--', 'public'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 30 });
  return out.split('\0').filter(Boolean);
}

test('no NEW non-NFC path is tracked under public/', () => {
  const nonNfc = trackedPublicPaths().filter(p => p !== p.normalize('NFC')).map(p => p.normalize('NFC'));
  const unexpected = nonNfc.filter(p => !KNOWN_NFD.includes(p));
  assert.deepEqual(unexpected, [], 'rename these to their NFC spelling (git mv) before committing');
});

test('ratchet: the known NFD list only shrinks (drop an entry once the file is renamed to NFC or removed)', () => {
  const nonNfc = new Set(trackedPublicPaths().filter(p => p !== p.normalize('NFC')).map(p => p.normalize('NFC')));
  const stale = KNOWN_NFD.filter(p => !nonNfc.has(p));
  assert.deepEqual(stale, [], 'these are NFC (or gone) now — remove them from KNOWN_NFD');
});

test('detector: an NFD spelling is recognized as non-NFC, its NFC twin is not', () => {
  const nfd = 'public/images/Crème Brûlée.jpeg'.normalize('NFD');
  assert.notEqual(nfd, nfd.normalize('NFC'));
  const nfc = nfd.normalize('NFC');
  assert.equal(nfc, nfc.normalize('NFC'));
});
