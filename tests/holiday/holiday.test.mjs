// XMAS-001: seasonal hotfix — date windows (Europe/Bucharest), 14 languages,
// real recipe links, generated data in sync, CSS layers, page wiring.
// Run: node --test tests/holiday/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { seasonFor, seasonNow, bucharestDate } from '../../public/js/holiday-season.js';
import { HOLIDAY_STRINGS, HOLIDAY_LANGS } from '../../public/js/holiday-strings.js';
import { HOLIDAY_MENUS, RECIPE_DIRS, recipeHref } from '../../public/js/holiday-menus.generated.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// Instants in UTC; Bucharest is UTC+2 in winter (EET).
const cases = [
  ['30 Nov 23:59 Bucharest', '2026-11-30T21:59:59Z', { winter: false, holiday: false, menu: null }],
  ['1 Dec 00:00 Bucharest',  '2026-11-30T22:00:00Z', { winter: true, holiday: true, menu: 'christmas' }],
  ['8 Dec noon',             '2026-12-08T10:00:00Z', { winter: true, holiday: true, menu: 'christmas' }],
  ['26 Dec 23:59:59',        '2026-12-26T21:59:59Z', { winter: true, holiday: true, menu: 'christmas' }],
  ['27 Dec 00:00',           '2026-12-26T22:00:00Z', { winter: true, holiday: true, menu: 'newyear' }],
  ['31 Dec 23:59',           '2026-12-31T21:59:00Z', { winter: true, holiday: true, menu: 'newyear' }],
  ['1 Jan 00:00',            '2026-12-31T22:00:00Z', { winter: true, holiday: true, menu: 'newyear' }],
  ['6 Jan 23:59:59',         '2027-01-06T21:59:59Z', { winter: true, holiday: true, menu: 'newyear' }],
  ['7 Jan 00:00',            '2027-01-06T22:00:00Z', { winter: true, holiday: false, menu: null }],
  ['31 Jan 23:59',           '2027-01-31T21:59:00Z', { winter: true, holiday: false, menu: null }],
  ['1 Feb 00:00',            '2027-01-31T22:00:00Z', { winter: false, holiday: false, menu: null }],
  ['15 Jul',                 '2027-07-15T10:00:00Z', { winter: false, holiday: false, menu: null }],
];
for (const [name, iso, want] of cases) {
  test(`seasonFor: ${name}`, () => assert.deepEqual(seasonFor(new Date(iso)), want));
}

test('the result does not depend on the browser/OS time zone', () => {
  const script = `import { seasonFor } from ${JSON.stringify(new URL('../../public/js/holiday-season.js', import.meta.url).href)};
    const isos = ${JSON.stringify(cases.map(c => c[1]))};
    console.log(JSON.stringify(isos.map(i => seasonFor(new Date(i)))));`;
  const outs = ['America/Los_Angeles', 'Asia/Tokyo', 'Pacific/Kiritimati', 'UTC'].map(tz =>
    execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, TZ: tz } }).toString().trim());
  const want = JSON.stringify(cases.map(c => c[2]));
  for (const o of outs) assert.equal(o, want);
});

test('bucharestDate handles the EET/EEST offset', () => {
  assert.deepEqual(bucharestDate(new Date('2027-07-15T21:30:00Z')), { y: 2027, m: 7, d: 16 }); // 00:30 EEST
  assert.deepEqual(bucharestDate(new Date('2026-12-26T21:30:00Z')), { y: 2026, m: 12, d: 26 }); // 23:30 EET
});

test('?season-date= preview override (and nothing else) changes "now"', () => {
  assert.equal(seasonFor(seasonNow('?season-date=2026-12-27')).menu, 'newyear');
  assert.equal(seasonFor(seasonNow('?x=1&season-date=2027-01-07')).menu, null);
  assert.equal(seasonFor(seasonNow('?season-date=2026-12-26')).menu, 'christmas');
  const before = Date.now();
  const now = seasonNow('?season-date=bad').getTime();
  assert.ok(now >= before - 5 && now <= Date.now() + 5, 'malformed value falls back to the real clock');
});

const KEYS = [
  'eyebrow.christmas', 'eyebrow.newyear', 'title.christmas', 'title.newyear', 'sub.christmas', 'sub.newyear',
  'course.starters', 'course.soup', 'course.warm', 'course.main', 'course.dessert',
  'drinks', 'toast', 'alcoholFree', 'responsible', 'cta.christmas', 'cta.newyear',
  'pair.christmas.starters', 'pair.christmas.main', 'pair.christmas.dessert',
  'pair.newyear.toast', 'pair.newyear.starters', 'pair.newyear.main', 'pair.newyear.dessert',
  'free.christmas', 'free.newyear',
];
const get = (o, k) => k.split('.').reduce((a, p) => a?.[p], o);

test('strings: exactly the 14 site languages, every key non-empty', () => {
  assert.deepEqual(Object.keys(HOLIDAY_STRINGS).sort(), [...HOLIDAY_LANGS].sort());
  assert.equal(HOLIDAY_LANGS.length, 14);
  for (const lc of HOLIDAY_LANGS) for (const k of KEYS) {
    const v = get(HOLIDAY_STRINGS[lc], k);
    assert.ok(typeof v === 'string' && v.trim().length > 0, `${lc}.${k}`);
  }
});

test('strings: translated, not English copies (titles, subs, labels, alcohol-free)', () => {
  const MUST_DIFFER = ['title.christmas', 'title.newyear', 'sub.christmas', 'sub.newyear', 'course.main', 'drinks', 'alcoholFree', 'responsible', 'free.christmas', 'free.newyear'];
  for (const lc of HOLIDAY_LANGS.filter(l => l !== 'en')) for (const k of MUST_DIFFER) {
    assert.notEqual(get(HOLIDAY_STRINGS[lc], k), get(HOLIDAY_STRINGS.en, k), `${lc}.${k} equals English`);
  }
});

test('menus: complete courses and alcohol-free alternatives for both menus', () => {
  const courses = m => HOLIDAY_MENUS[m].courses.map(c => c.course);
  assert.deepEqual(courses('christmas'), ['starters', 'soup', 'warm', 'main', 'dessert']);
  assert.equal(HOLIDAY_MENUS.christmas.courses.flatMap(c => c.dishes).length, 8, 'Christmas menu has 8 dishes');
  const xmas = HOLIDAY_MENUS.christmas.courses.flatMap(c => c.dishes.map(d => d.name.en));
  for (const want of ['Pierogi', 'Borscht', "Jansson's Temptation", 'Töltött Káposzta', 'Cochinillo Asado', 'Bolo Rei', 'Makowiec', 'Potica']) assert.ok(xmas.includes(want), want);
  assert.deepEqual(courses('newyear'), ['starters', 'warm', 'main', 'dessert']);
  assert.deepEqual(HOLIDAY_MENUS.newyear.drinks, ['toast', 'starters', 'main', 'dessert']);
  for (const m of ['christmas', 'newyear']) for (const c of HOLIDAY_MENUS[m].courses) assert.ok(c.dishes.length >= 1);
  const nye = HOLIDAY_MENUS.newyear.courses.flatMap(c => c.dishes.map(d => d.name.en));
  for (const want of ['Gravlax', 'Vol-au-vent', 'Beef Wellington', 'Crème Brûlée']) assert.ok(nye.includes(want), want);
});

test('menus: every dish link is a real recipe page in all 14 languages, with that language name', async () => {
  const { recipes } = await import(new URL('../../public/js/recipes.js', import.meta.url).href);
  let n = 0;
  for (const m of Object.values(HOLIDAY_MENUS)) for (const c of m.courses) for (const d of c.dishes) {
    const r = recipes.find(x => x.id === d.id);
    assert.ok(r, `recipe ${d.id}`);
    for (const lc of HOLIDAY_LANGS) {
      const href = recipeHref(lc, d);
      assert.ok(href.startsWith(RECIPE_DIRS[lc] + '/'), href);
      assert.ok(fs.existsSync(path.join(ROOT, 'public', href, 'index.html')), `missing page ${href}`);
      assert.equal(d.name[lc], r.name[lc], `${d.id} ${lc} name`);
      n++;
    }
  }
  assert.equal(n, (8 + 5) * 14); // Christmas 8 dishes + New Year 5, 14 languages
});

test('generated menu data is in sync with scripts/build-holiday-menus.mjs', () => {
  const printed = execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-holiday-menus.mjs'), '--print']).toString();
  assert.equal(read('public/js/holiday-menus.generated.js').replace(/\r\n/g, '\n'), printed.replace(/\r\n/g, '\n'));
});

// Owner rule (2026-12-08, corrected): use the recipes' existing catalog photos,
// exactly as their own pages show them; never add, alter or generate images.
test('every dish shows the same photo (and fallback) as its own recipe page', () => {
  let n = 0;
  for (const m of Object.values(HOLIDAY_MENUS)) for (const c of m.courses) for (const d of c.dishes) {
    const page = read(`public${RECIPE_DIRS.en}/${d.slug}/index.html`);
    const img = (page.match(/<img\b[^>]*\bloading="eager"[^>]*>/) || [])[0];
    assert.ok(img, `${d.slug}: recipe page has a main photo`);
    const src = (img.match(/\bsrc="([^"]*)"/) || [])[1];
    const fb = (img.match(/\bdata-wm-fb="([^"]*)"/) || [])[1] || null;
    assert.ok(d.photo, `${d.slug}: menu has a photo`);
    assert.equal(d.photo.src, src, `${d.slug}: same photo as its page`);
    assert.equal(d.photo.fallback, fb, `${d.slug}: same fallback as its page`);
    if (src.startsWith('/')) assert.ok(fs.existsSync(path.join(ROOT, 'public', src)), `${src} exists in the catalog`);
    else assert.match(src, /^https:\/\/(upload\.wikimedia\.org|img\.spoonacular\.com)\//, `${src}: same external host the page already uses`);
    n++;
  }
  assert.equal(n, 8 + 5);
});

test('the hotfix adds no image files and the menu creates images only from those photos', () => {
  const view = read('public/js/holiday-menu.js');
  assert.equal((view.match(/createElement\('img'\)/g) || []).length, 1, 'one <img> factory (dishPhoto)');
  assert.match(view, /img\.src = p\.src;/);
  assert.match(view, /if \(fallback\) \{ const f = fallback; fallback = null; img\.src = f; return; \}/, 'fallback used once, then a neutral placeholder');
  for (const f of ['public/js/holiday-strings.js', 'public/js/holiday-season.js', 'public/js/holiday-plans.js']) {
    assert.doesNotMatch(read(f), /<img|\.webp|\.jpe?g|\.png|createElement\(['"]img/i, f);
  }
});

// Comment-free, whitespace-free, single-colon pseudo-elements (esbuild writes :after).
const norm = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, '').replace(/::(after|before)/g, ':$1');
for (const f of ['public/css/style.css', 'public/css/style.min.css']) {
  test(`${f}: snow and lights layers, reduced motion, print`, () => {
    const c = norm(read(f));
    assert.ok(c.includes(norm('html:has(body.theme-winter:not(.pdf-exporting))::after{')), 'snow rule');
    assert.ok(c.includes(norm('html:has(body.theme-holiday:not(.pdf-exporting))::before{')), 'lights rule');
    assert.match(c, /animation:winterSnowFall/);
    assert.match(c, /animation:holidayGlow/);
    assert.doesNotMatch(c, /@keyframessnowFall\{/, 'old invisible snow rule removed');
    const rm = c.indexOf('@media(prefers-reduced-motion:reduce){' + norm('html:has(body.theme-winter:not(.pdf-exporting))::after{animation:none'));
    assert.ok(rm > c.indexOf(norm('html:has(body.theme-holiday:not(.pdf-exporting))::before{')), 'reduced-motion overrides come later with the same selectors');
    assert.ok(c.includes(norm('html:has(body.theme-holiday:not(.pdf-exporting))::before{animation:none')), 'lights stop too');
    assert.match(c, /body\.theme-winter\.app-header\{position:sticky;top:0;z-index:200/, 'sticky header (b771f2a513) kept above the snow');
    assert.match(c, /@mediaprint\{[^{}]*,\.holiday-menu\{display:none!important;?\}/, 'menu hidden in print');
  });
}

test('app.js: Bucharest season drives theme classes and the homepage menu', () => {
  const app = read('public/js/app.js');
  assert.match(app, /import \{ seasonFor, seasonNow \} from '\.\/holiday-season\.js'/);
  assert.doesNotMatch(app, /import \{[^}]*\} from '\.\/holiday-menu\.js'/, 'menu module is not a static import (loaded only in season)');
  assert.match(app, /if \(!HOLIDAY_SEASON\.menu\) return;\r?\n\s+holidayMenuModule = holidayMenuModule \|\| import\('\.\/holiday-menu\.js'\);/);
  assert.match(app, /classList\.toggle\('theme-winter', HOLIDAY_SEASON\.winter\)/);
  assert.match(app, /classList\.toggle\('theme-holiday', HOLIDAY_SEASON\.holiday\)/);
  assert.match(app, /holidayMenuModule\.then\(m => m\.mountHolidayHome\(HOLIDAY_SEASON\.menu, lang\)\)/);
  assert.match(app, /\n  mountHolidayMenu\(\);\r?\n\}\)\(\);/, 'mounted at start-up (holiday-menu.js keeps it pinned under the hero)');
  assert.match(read('public/js/holiday-menu.js'), /new MutationObserver\([\s\S]*hero\.nextElementSibling !== node[\s\S]*observe\(hero\.parentNode, \{ childList: true \}\)/, 'pinned under the hero');
  assert.match(app, /applyTranslations\(\);\r?\n\s+mountHolidayMenu\(\); \/\/ XMAS-001/, 're-rendered after an in-page language switch');
  assert.doesNotMatch(app, /isWinter/, 'old browser-zone month check removed');
  // Declared before the start-up IIFE that calls mountHolidayMenu(); a later
  // `let` would throw a TDZ ReferenceError at module evaluation (review finding).
  const iDecl = app.indexOf('let holidayMenuModule = null;');
  const iIife = app.indexOf('(function setSeasonTheme(){');
  assert.ok(iDecl > 0 && iDecl < iIife, 'holidayMenuModule is declared before setSeasonTheme runs');
  assert.ok(app.indexOf('const HOLIDAY_SEASON = ') < iIife, 'HOLIDAY_SEASON is declared before setSeasonTheme runs');
  assert.doesNotMatch(app, /from '\.\/recipes(-meta)?\.js'/, 'never import the 33 MB corpus');
});

test('plan index pages (14) load the holiday script; other pages do not', () => {
  const gen = read('scripts/generate-content.mjs');
  assert.equal((gen.match(/<script type="module" src="\/js\/holiday-plans\.js"><\/script>/g) || []).length, 1);
  const dirs = ['ro/meniu-saptamanal', 'en/weekly-meal-plan', 'es/plan-semanal', 'fr/plan-semaine', 'de/wochenplan',
    'pt/plano-semanal', 'ru/nedelnoe-menyu', 'ar/khitat-usbuiya', 'zh/zhoujicaidan', 'ja/weekly-menu',
    'hi/weekly-plan', 'tr/haftalik-menu', 'it/piano-settimanale', 'ko/jugan-menu'];
  for (const d of dirs) {
    const html = read(`public/${d}/index.html`);
    assert.match(html, /src="\/js\/holiday-plans\.js"/, d);
    assert.match(html, /href="\/[a-z]{2}\/[^"]+\/(family-sunday|duminica-familie)\/"/, `${d} still ships the Family Weekend card (JS swaps it in season)`);
  }
  assert.doesNotMatch(read('public/en/weekly-meal-plan/family-sunday/index.html'), /holiday-plans\.js/);
  assert.doesNotMatch(read('public/en/recipes/beef-wellington/index.html'), /holiday-plans\.js/);
});

// Site-wide atmosphere: every generated page loads analytics.min.js, which
// bundles season-theme-site.js, so snow and lights show beyond the homepage.
test('site-wide theme: same date windows on every page, via the shared analytics bundle', async () => {
  const { applySeasonTheme } = await import('../../public/js/season-theme-site.js');
  const fakeDoc = () => {
    const set = new Set();
    return { set, body: { classList: { toggle: (c, on) => (on ? set.add(c) : set.delete(c)) } } };
  };
  for (const [iso, want] of [
    ['2026-11-30T21:59:59Z', []],
    ['2026-12-15T10:00:00Z', ['theme-holiday', 'theme-winter']],
    ['2027-01-06T21:59:59Z', ['theme-holiday', 'theme-winter']], // 6 Jan 23:59:59 Bucharest
    ['2027-01-06T22:00:00Z', ['theme-winter']], // 7 Jan 00:00 Bucharest: lights off, snow on
    ['2027-01-31T21:59:59Z', ['theme-winter']],
    ['2027-01-31T22:00:00Z', []],
  ]) {
    const d = fakeDoc();
    applySeasonTheme(d, new Date(iso));
    assert.deepEqual([...d.set].sort(), want, iso);
  }
  assert.equal(applySeasonTheme({ body: null }), null, 'no body yet: no crash');

  assert.match(read('public/js/analytics.js'), /^import '\.\/season-theme-site\.js';/m);
  const min = read('public/js/analytics.min.js');
  assert.ok(min.includes('theme-winter') && min.includes('theme-holiday') && min.includes('Europe/Bucharest'),
    'analytics.min.js is rebuilt with the theme (npm run build:js)');
  for (const page of ['public/en/recipes/pierogi/index.html', 'public/en/pricing/index.html',
    'public/en/weekly-meal-plan/asian-fusion/index.html', 'public/ro/retete/poland/index.html', 'public/ar/wasafat/pierogi/index.html']) {
    assert.match(read(page), /<script src="\/js\/analytics\.min\.js"/, `${page} loads the shared bundle`);
  }
});
