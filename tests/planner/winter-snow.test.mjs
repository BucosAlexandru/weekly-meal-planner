// UI-003: the winter snow must be visible: own layer on html::after (premium-polish.css
// owns body::after), above content but below the sticky header, never in print/PDF.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL(`../../public/css/${f}`, import.meta.url), 'utf8');
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '');

// Flat list of { sels, body, media } for top-level and @media-nested rules.
function rules(src) {
  const out = [];
  const s = strip(src);
  const re = /(@media[^{]+)\{((?:[^{}]*\{[^{}]*\})*)\s*\}|([^{}@]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(s))) {
    if (m[1]) {
      const inner = /([^{}]+)\{([^{}]*)\}/g; let n;
      while ((n = inner.exec(m[2]))) out.push({ sels: n[1].split(',').map(x => x.trim()), body: n[2], media: m[1].trim() });
    } else {
      out.push({ sels: m[3].split(',').map(x => x.trim()), body: m[4], media: '' });
    }
  }
  return out;
}
// esbuild writes ::after as :after (same meaning), so compare in the single-colon form.
const norm = s => s.replace(/\s+/g, '').replace(/::(after|before)/g, ':$1');

for (const file of ['style.css', 'style.min.css']) {
  const src = read(file);
  const all = rules(src);

  test(`${file}: old body::after snow rule and snowFall keyframes are gone`, () => {
    assert.ok(!all.some(r => r.sels.some(x => norm(x) === norm('body.theme-winter:not(.pdf-exporting)::after'))));
    assert.doesNotMatch(src, /@keyframes\s+snowFall\b/);
  });

  test(`${file}: snow layer on html::after, fixed, click-through, between content and header`, () => {
    const snow = all.find(r => !r.media && r.sels.some(x => norm(x) === norm('html:has(body.theme-winter:not(.pdf-exporting))::after')));
    assert.ok(snow, 'snow rule present');
    const b = norm(snow.body);
    assert.match(b, /position:fixed/);
    assert.match(b, /pointer-events:none/);
    assert.match(b, /z-index:150/);
    assert.match(b, /animation:winterSnowFall/);
    assert.match(src, /@keyframes\s*winterSnowFall/);
    const header = all.find(r => r.sels.includes('body.theme-winter .app-header') && /position:\s*sticky/.test(r.body));
    assert.ok(header && /z-index:\s*200/.test(header.body), 'sticky header stays above the snow (UI-002)');
  });

  test(`${file}: reduced motion stops it; print and PDF export hide it`, () => {
    // Same selector as the snow rule (equal specificity) and later in the file, so it wins.
    // A shorter selector such as html:has(body.theme-winter)::after has lower specificity
    // than the :not(.pdf-exporting) snow rule and would lose (review finding, UI-003).
    const SNOW = norm('html:has(body.theme-winter:not(.pdf-exporting))::after');
    const snowIdx = all.findIndex(r => !r.media && r.sels.some(x => norm(x) === SNOW));
    const rmIdx = all.findIndex(r => /prefers-reduced-motion:\s*reduce/.test(r.media) && r.sels.some(x => norm(x) === SNOW));
    assert.ok(snowIdx >= 0 && rmIdx > snowIdx, 'reduced-motion rule uses the snow selector and comes after it');
    assert.match(all[rmIdx].body, /animation:\s*none/, 'reduced-motion rule stops the animation');
    const pr = all.find(r => /print/.test(r.media) && r.sels.some(x => norm(x) === norm('html:has(body.theme-winter)::after')));
    assert.ok(pr && /display:\s*none\s*!important/.test(pr.body), 'print rule');
    // PDF export: the snow selector itself excludes .pdf-exporting.
    assert.ok(norm(src).includes(norm('html:has(body.theme-winter:not(.pdf-exporting))::after')));
  });
}
