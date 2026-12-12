// Every i18n key that app.js reads — uiText('…'), i18n[lang]['…'] / i18n[lang]["…"]
// — must exist in all 14 languages. Found 12.12.2026 in the browser: "btn.manage"
// had never existed, so "Manage subscription" showed in English for everyone
// (and, after the hard-coded fallback was removed, as the raw key). This test
// would have caught it.
//   node --test tests/i18n/ui-text-keys.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { i18n } from '../../public/js/i18n.js';

const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const APP = fs.readFileSync(new URL('../../public/js/app.js', import.meta.url), 'utf8');

function keysRead(src) {
  const keys = new Set();
  for (const re of [/uiText\(\s*'([^']+)'\s*\)/g, /i18n\[lang\]\[\s*['"]([^'"]+)['"]\s*\]/g, /i18n\[lang\]\?\.\[\s*['"]([^'"]+)['"]\s*\]/g]) {
    for (const m of src.matchAll(re)) keys.add(m[1]);
  }
  return [...keys].sort();
}

test('the scan finds the keys app.js reads (sanity)', () => {
  const k = keysRead(APP);
  for (const must of ['btn.manage', 'btn.switchAccount', 'pdf.failed', 'voice.unsupported']) assert.ok(k.includes(must), must);
  assert.ok(k.length >= 10, `found ${k.length}`);
});

test('every key app.js reads exists, non-empty, in all 14 languages', () => {
  const missing = [];
  for (const key of keysRead(APP)) for (const lc of LANGS) {
    const v = i18n[lc]?.[key];
    if (typeof v !== 'string' || !v.trim()) missing.push(`${lc}.${key}`);
  }
  assert.deepEqual(missing, []);
});
