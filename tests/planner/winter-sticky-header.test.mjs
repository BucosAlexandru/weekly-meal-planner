// UI-002: under the Dec-Jan winter theme the header must stay sticky (homepage).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../public/css/style.css', import.meta.url), 'utf8');
const min = readFileSync(new URL('../../public/css/style.min.css', import.meta.url), 'utf8');

// Every rule whose selector list mentions `body.theme-winter .app-header`.
function winterHeaderRules(src) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(src))) {
    const sels = m[1].replace(/\/\*[\s\S]*?\*\//g, '').split(',').map(s => s.trim());
    if (sels.includes('body.theme-winter .app-header')) out.push({ sels, body: m[2] });
  }
  return out;
}

for (const [name, src] of [['style.css', css], ['style.min.css', min]]) {
  test(`${name}: winter header is sticky, never position: relative`, () => {
    const rules = winterHeaderRules(src);
    assert.ok(rules.length >= 1, 'winter header rule present');
    for (const r of rules) {
      assert.doesNotMatch(r.body, /position:\s*relative/, 'no position: relative on the winter header');
    }
    const sticky = rules.find(r => /position:\s*sticky/.test(r.body));
    assert.ok(sticky, 'a winter header rule sets position: sticky');
    assert.match(sticky.body, /top:\s*0/);
    assert.match(sticky.body, /z-index:\s*200/);
  });

  test(`${name}: main and hero keep position: relative above the snow`, () => {
    const compact = src.replace(/\s+/g, ' ');
    assert.match(compact, /body\.theme-winter \.app-main, ?body\.theme-winter \.hero ?\{ ?position: ?relative; ?z-index: ?2;? ?\}/);
  });
}
