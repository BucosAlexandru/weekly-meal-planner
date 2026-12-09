// UI-004 → XMAS-001: snow Dec–Jan; holiday lights only 1 Dec – 6 Jan (gone on 7 Jan).
// Owner decision XMAS-001: the boundaries are Europe/Bucharest dates, whatever
// the visitor's browser zone (EET = UTC+2 in winter).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { seasonFlags } from '../../public/js/season-theme.js';

// Wall-clock time in Bucharest (winter, UTC+2) → the matching instant.
const at = (y, mo, d, h = 12, mi = 0) => new Date(Date.UTC(y, mo - 1, d, h - 2, mi));

const cases = [
  ['30 Nov 23:59',    at(2026, 11, 30, 23, 59), { winter: false, holiday: false }],
  ['1 Dec 00:00',     at(2026, 12, 1, 0, 0),    { winter: true,  holiday: true }],
  ['24 Dec',          at(2026, 12, 24),         { winter: true,  holiday: true }],
  ['31 Dec 23:59',    at(2026, 12, 31, 23, 59), { winter: true,  holiday: true }],
  ['1 Jan',           at(2027, 1, 1),           { winter: true,  holiday: true }],
  ['6 Jan 23:59',     at(2027, 1, 6, 23, 59),   { winter: true,  holiday: true }],
  ['7 Jan 00:00',     at(2027, 1, 7, 0, 0),     { winter: true,  holiday: false }],
  ['15 Jan',          at(2027, 1, 15),          { winter: true,  holiday: false }],
  ['31 Jan 23:59',    at(2027, 1, 31, 23, 59),  { winter: true,  holiday: false }],
  ['1 Feb 00:00',     at(2027, 2, 1, 0, 0),     { winter: false, holiday: false }],
  ['15 Jul',          at(2027, 7, 15),          { winter: false, holiday: false }],
];
for (const [name, date, want] of cases) {
  test(`seasonFlags ${name} (Bucharest)`, () => assert.deepEqual(seasonFlags(date), want));
}

test('6 Jan 23:30 UTC is already 7 Jan in Bucharest: lights off', () => {
  assert.deepEqual(seasonFlags(new Date(Date.UTC(2027, 0, 6, 23, 30))), { winter: true, holiday: false });
});

test('app.js applies both classes from seasonFor(seasonNow()); old checks are gone', () => {
  const app = readFileSync(new URL('../../public/js/app.js', import.meta.url), 'utf8');
  assert.match(app, /import \{ seasonFor, seasonNow \} from '\.\/holiday-season\.js'/);
  assert.match(app, /const HOLIDAY_SEASON = seasonFor\(seasonNow\(\)\)/);
  assert.match(app, /classList\.toggle\('theme-winter', HOLIDAY_SEASON\.winter\)/);
  assert.match(app, /classList\.toggle\('theme-holiday', HOLIDAY_SEASON\.holiday\)/);
  assert.doesNotMatch(app, /isWinter/);
  assert.doesNotMatch(app, /seasonFlags\(new Date\(\)\)/);
});

const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '');
// esbuild writes ::before as :before (same meaning): compare in single-colon, no-space form.
const norm = s => s.replace(/\s+/g, '').replace(/::(after|before)/g, ':$1');
function rules(src) {
  const out = []; const s = strip(src);
  const re = /(@media[^{]+)\{((?:[^{}]*\{[^{}]*\})*)\s*\}|([^{}@]+)\{([^{}]*)\}/g; let m;
  while ((m = re.exec(s))) {
    if (m[1]) { const inner = /([^{}]+)\{([^{}]*)\}/g; let n;
      while ((n = inner.exec(m[2]))) out.push({ sels: n[1].split(',').map(x => norm(x)), body: norm(n[2]), media: m[1].trim() });
    } else out.push({ sels: m[3].split(',').map(x => norm(x)), body: norm(m[4]), media: '' });
  }
  return out;
}
const LIGHTS = norm('html:has(body.theme-holiday:not(.pdf-exporting))::before');

for (const file of ['style.css', 'style.min.css']) {
  const src = readFileSync(new URL(`../../public/css/${file}`, import.meta.url), 'utf8');
  const all = rules(src);
  test(`${file}: holiday lights layer — fixed, click-through, below snow and header, pulsing`, () => {
    const i = all.findIndex(r => !r.media && r.sels.includes(LIGHTS));
    assert.ok(i >= 0, 'lights rule present');
    const b = all[i].body;
    assert.match(b, /position:fixed/);
    assert.match(b, /pointer-events:none/);
    assert.match(b, /z-index:140/);
    assert.match(b, /animation:holidayGlow/);
    assert.doesNotMatch(b, /content:"[^"]+"/, 'no text in the decoration');
    const snow = all.find(r => !r.media && r.sels.includes(norm('html:has(body.theme-winter:not(.pdf-exporting))::after')));
    assert.ok(snow && /z-index:150/.test(snow.body), 'snow stays above the lights');
  });
  test(`${file}: reduced motion stops the pulse; print hides the lights`, () => {
    const i = all.findIndex(r => !r.media && r.sels.includes(LIGHTS));
    const rm = all.findIndex(r => /prefers-reduced-motion:\s*reduce/.test(r.media) && r.sels.includes(LIGHTS));
    assert.ok(rm > i, 'reduced-motion rule uses the same selector and comes later');
    assert.match(all[rm].body, /animation:none/);
    const pr = all.find(r => /print/.test(r.media) && r.sels.includes(norm('html:has(body.theme-holiday)::before')));
    assert.ok(pr && /display:none!important/.test(pr.body), 'print rule');
  });
}
