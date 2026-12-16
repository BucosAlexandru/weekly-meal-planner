// V3-D3 — the sync texts (14 languages, same keys, same {placeholders}) and
// the HTML of the planner banner and the /cont/ card (escaped, right buttons
// per state).   node --test tests/account/sync-ui.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { SYNC_STRINGS, syncT } from '../../public/js/sync-strings.js';
import { bannerHtml, cardHtml, importDoneText } from '../../public/js/sync-ui.js';

const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const ph = s => (s.match(/\{\w+\}/g) || []).sort().join();

test('14 languages, the same keys, no empty text, the same placeholders', () => {
  assert.deepEqual(Object.keys(SYNC_STRINGS).sort(), [...LANGS].sort());
  const keys = Object.keys(SYNC_STRINGS.en).sort();
  for (const L of LANGS) {
    assert.deepEqual(Object.keys(SYNC_STRINGS[L]).sort(), keys, L);
    for (const k of keys) {
      assert.ok(SYNC_STRINGS[L][k].trim().length > 0, `${L}.${k}`);
      assert.equal(ph(SYNC_STRINGS[L][k]), ph(SYNC_STRINGS.en[k]), `${L}.${k} placeholders`);
      if (L !== 'en' && !['undoNo', 'title'].includes(k) && k !== 'historyAlt') {
        // translated, not copied from English (short words may coincide)
        if (SYNC_STRINGS.en[k].length > 25) assert.notEqual(SYNC_STRINGS[L][k], SYNC_STRINGS.en[k], `${L}.${k} not translated`);
      }
    }
  }
  assert.equal(syncT('xx', 'askNo'), 'Not now', 'unknown language → English');
  assert.match(syncT('ro', 'lastOk', { time: '10:00' }), /10:00/);
});

test('banner: only while data waits; two buttons; busy state; errors', () => {
  assert.equal(bannerHtml('ro', { state: 'ok' }), '');
  assert.equal(bannerHtml('ro', null), '');
  for (const L of LANGS) {
    const h = bannerHtml(L, { state: 'needsImport' });
    assert.match(h, /data-sync-act="import"/);
    assert.match(h, /data-sync-act="later"/);
    assert.ok(h.includes(syncT(L, 'askYes').replace(/&/g, '&amp;')), L);
  }
  assert.match(bannerHtml('en', { state: 'needsImport' }, { busy: true }), /disabled aria-busy="true"/);
  assert.match(bannerHtml('en', { state: 'needsImport' }, { error: 'offline' }), /role="alert"/);
});

test('card: the right text and buttons per state; undo asks first; text escaped', () => {
  assert.equal(cardHtml('en', { state: 'off' }), '');
  assert.equal(cardHtml('en', { state: 'signedOut' }), '');
  const ok = cardHtml('en', { state: 'ok', lastOk: Date.UTC(2026, 11, 14, 9), import: { at: '2026-12-10T00:00:00Z', until: '2027-01-09T00:00:00Z' } });
  assert.match(ok, /data-sync-act="now"/);
  assert.match(ok, /data-sync-act="undo"/);
  assert.doesNotMatch(ok, /undo-yes/);
  const ask = cardHtml('en', { state: 'ok', import: { at: '2026-12-10', until: '2027-01-09' } }, { confirmUndo: true });
  assert.match(ask, /undo-yes/);
  assert.match(ask, /undo-no/);
  assert.match(cardHtml('en', { state: 'declined' }), /data-sync-act="enable"/);
  assert.doesNotMatch(cardHtml('en', { state: 'readOnly' }), /data-sync-act="now"/);
  assert.match(cardHtml('en', { state: 'ok' }, { msg: '<img onerror=x>' }), /&lt;img onerror=x&gt;/);
  for (const L of LANGS) assert.ok(cardHtml(L, { state: 'needsImport' }).includes('id="dash-sync"'), L);
  assert.match(importDoneText('en', { items: 3, weeks: 2, plan: true }), /3 items \(favorites, 👍\/👎, pantry\).*2 weeks.*now your account/);
  assert.match(importDoneText('en', { items: 0, weeks: 0, plan: false, versions: 1 }), /Previous plans/);
});

test('history title once synced: says the account and every device, never "4 weeks / only this device" (Etapa 2)', async () => {
  const { readFileSync } = await import('node:fs');
  for (const lc of LANGS) {
    const s = syncT(lc, 'historyTitle');
    assert.ok(s && !/\b4\b|4/.test(s), `${lc}: no 4-week limit in the synced title`);
  }
  assert.match(syncT('ro', 'historyTitle'), /cont/);
  const app = readFileSync(new URL('../../public/js/app.js', import.meta.url), 'utf8');
  assert.match(app, /synced && window\._mpSyncText \? window\._mpSyncText\('historyTitle'\) : t\('pw\.historyTitle'\)/, 'the planner uses it when this browser is linked');
});
