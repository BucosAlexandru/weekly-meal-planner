// RD-001 — guard for the homepage "Cuisine Discover" block
// (<!-- HP_CUISINE_DISCOVER:START --> … END) on the 15 hand-maintained homepages.
// HOMEPAGE_PREMIUM_AUDIT_V2 #5 reported it as static Romanian-only copy; it has
// since been localized (commit be519c92). This test keeps it that way: no
// Romanian-only strings in the block on any non-RO homepage, links into the
// page's own locale, and the same block structure everywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LOCALES = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const PAGES = [['root', 'public/index.html'], ...LOCALES.map(lc => [lc, `public/${lc}/index.html`])];
// Romanian-specific letters (comma-below ș ț and breve ă). Turkish uses the
// cedilla forms ş ţ (different code points); â/î also exist in fr/tr, so they
// are not used as markers.
const RO_LETTERS = /[ăĂșȘțȚ]/;

const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
function block(html) {
  const a = html.indexOf('<!-- HP_CUISINE_DISCOVER:START -->');
  const b = html.indexOf('<!-- HP_CUISINE_DISCOVER:END -->');
  return a >= 0 && b > a ? html.slice(a, b) : null;
}
const texts = h => [...h.replace(/<script[\s\S]*?<\/script>/g, '').matchAll(/>([^<>]+)</g)]
  .map(m => m[1].trim()).filter(t => t && /\p{L}/u.test(t));
const attrs = h => [...h.matchAll(/(?:aria-label|alt|title)="([^"]+)"/g)].map(m => m[1]);
const strings = h => [...texts(h), ...attrs(h)];

// Strings of the RO block that are Romanian-only: they carry Romanian letters,
// or they are a sentence/label of the RO copy that no other locale shares.
function romanianOnly(roBlock, otherBlocks) {
  const shared = new Set(otherBlocks.flatMap(strings));
  return strings(roBlock).filter(s => RO_LETTERS.test(s) || !shared.has(s));
}

test('the block exists exactly once on all 15 homepages, with the page language and one cuisine count', () => {
  const counts = new Set();
  for (const [lc, rel] of PAGES) {
    const html = read(rel);
    assert.equal(html.split('<!-- HP_CUISINE_DISCOVER:START -->').length, 2, `${rel}: one block`);
    const want = lc === 'root' ? 'ro' : lc;
    assert.match(html, new RegExp(`<html[^>]*lang="${want}"`), `${rel}: lang=${want}`);
    const m = /data-cuisine-count="(\d+)"/.exec(block(html));
    assert.ok(m, `${rel}: data-cuisine-count`);
    counts.add(m[1]);
  }
  assert.equal(counts.size, 1, `one cuisine count on every homepage (${[...counts].join(', ')})`);
});

test('detector works: the Romanian block itself is flagged (positive control)', () => {
  const ro = block(read('public/ro/index.html'));
  const others = LOCALES.filter(l => l !== 'ro').map(l => block(read(`public/${l}/index.html`)));
  const flagged = romanianOnly(ro, others);
  assert.ok(flagged.length >= 10, `expected the RO copy to be detected (${flagged.length})`);
  assert.ok(flagged.some(s => RO_LETTERS.test(s)));
});

test('no Romanian-only strings in the block on the 13 non-RO homepages', () => {
  const ro = block(read('public/ro/index.html'));
  const nonRo = LOCALES.filter(l => l !== 'ro');
  const blocks = Object.fromEntries(nonRo.map(l => [l, block(read(`public/${l}/index.html`))]));
  const roStrings = new Set(strings(ro));
  for (const lc of nonRo) {
    // A string identical to the RO copy is legitimate only if ANOTHER non-RO
    // page shares it too (e.g. "Bibimbap · …", "Italia" in es+it) — the page
    // under test must not vouch for itself, or a single-page leak would pass.
    const roOnly = new Set(romanianOnly(ro, nonRo.filter(o => o !== lc).map(o => blocks[o])));
    const leaked = strings(blocks[lc]).filter(s => RO_LETTERS.test(s) || (roStrings.has(s) && roOnly.has(s)));
    assert.deepEqual(leaked, [], `${lc}: Romanian text in the Cuisine Discover block`);
    // a localized heading, different from the Romanian one
    const h = /<h2[^>]*>([^<]+)</.exec(blocks[lc])?.[1].trim();
    const hRo = /<h2[^>]*>([^<]+)</.exec(ro)?.[1].trim();
    assert.ok(h && h !== hRo, `${lc}: heading localized (${h})`);
  }
});

test('every link in the block points into the page\'s own locale', () => {
  for (const [lc, rel] of PAGES) {
    const want = lc === 'root' ? 'ro' : lc;
    const hrefs = [...block(read(rel)).matchAll(/href="([^"]+)"/g)].map(m => m[1]);
    assert.ok(hrefs.length >= 4, `${rel}: links present`);
    const foreign = hrefs.filter(h => h.startsWith('/') && !h.startsWith(`/${want}/`));
    assert.deepEqual(foreign, [], `${rel}: links outside /${want}/`);
  }
});

test('the root homepage carries the same block as /ro/ (both Romanian)', () => {
  assert.equal(block(read('public/index.html')), block(read('public/ro/index.html')));
});
