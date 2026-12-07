// PAY-002 — the Pay button's failure message exists in all 14 site languages
// and the buyer never sees the server's English developer text.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = fs.readFileSync(path.join(ROOT, 'public/js/checkout.js'), 'utf8');
const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];

// Evaluate only the CHECKOUT_ERROR object literal (no DOM needed).
function messageMap() {
  const m = /const CHECKOUT_ERROR = (\{[\s\S]*?\n\});/.exec(SRC);
  assert.ok(m, 'CHECKOUT_ERROR map not found in public/js/checkout.js');
  return vm.runInNewContext('(' + m[1] + ')');
}

test('checkout error message: exactly the 14 site languages, none empty', () => {
  const map = messageMap();
  assert.deepEqual(Object.keys(map).sort(), [...LANGS].sort());
  for (const lc of LANGS) assert.ok(typeof map[lc] === 'string' && map[lc].trim().length > 5, lc);
});

test('checkout error message: every language is actually translated (no copy of RO or EN)', () => {
  const map = messageMap();
  for (const lc of LANGS) {
    if (lc !== 'ro') assert.notEqual(map[lc], map.ro, `${lc} repeats the Romanian text`);
    if (lc !== 'en') assert.notEqual(map[lc], map.en, `${lc} repeats the English text`);
  }
});

test('both failure paths use the localized text; no server text and no RO-only literal is shown', () => {
  const alerts = SRC.match(/alert\(.*?\);/g) || [];
  assert.ok(alerts.length >= 2, 'expected the two failure alerts');
  for (const a of alerts) assert.equal(a, 'alert(checkoutErrorText());');
  assert.ok(!SRC.includes('data.error'), 'the server error text must not be shown to buyers');
  assert.ok(!SRC.includes('Nu am putut crea sesiunea'), 'old Romanian-only message still present');
});

test('the minified bundle carries the 14-language map too', () => {
  const min = fs.readFileSync(path.join(ROOT, 'public/js/checkout.min.js'), 'utf8');
  // esbuild escapes non-ASCII (\xCE, ă …): decode every `lc:"…"` literal as JS.
  const map = messageMap();
  for (const [lc, want] of Object.entries(map)) {
    const lits = [...min.matchAll(new RegExp(lc + ':("(?:[^"\\\\]|\\\\.)*")', 'g'))].map(m => vm.runInNewContext(m[1]));
    assert.ok(lits.includes(want), `checkout.min.js lacks the ${lc} message`);
  }
  assert.ok(!min.includes('Nu am putut crea sesiunea'), 'old Romanian-only message still in the bundle');
});
