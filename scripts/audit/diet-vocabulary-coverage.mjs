// SF-003 — measured (not claimed) coverage of the diet vocabulary.
//
// The 14 locale arrays of every recipe's ingredients are index-aligned, so the
// EN line on index i is a reference for the 13 translations on the same index:
// for each locale and category we count the EN lines the vocabulary flags and
// how many of them the locale flags too (recall). "ambiguous" (unspecified
// stock) also counts as found when the locale flags the line as flesh, which
// is the stricter outcome. Used by tests/audit/diet-vocabulary-coverage.test.mjs
// (floors) and by the SF-003 report (table). Deterministic, read-only.
import { classifyLine } from './diet-vocabulary.mjs';

export const LOCALES_14 = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
export const KINDS = ['flesh', 'animalProduct', 'ambiguous'];
// Floors enforced by the test, just under the values measured on 2026-10-15
// (flesh ≥ 94.8 %, animal products ≥ 92.6 %, unspecified stock ≥ 72.2 % in every
// locale). Raise them when the vocabulary improves; never lower them to pass.
export const RECALL_FLOOR = Object.freeze({ flesh: 0.94, animalProduct: 0.92, ambiguous: 0.7 });

export function measureCoverage(recipes) {
  const out = {};
  for (const lc of LOCALES_14) out[lc] = Object.fromEntries(KINDS.map(k => [k, { reference: 0, found: 0, misses: [] }]));
  for (const r of recipes) {
    const en = r.ingredients?.en || [];
    en.forEach((enLine, i) => {
      const ref = classifyLine(enLine, 'en');
      for (const lc of LOCALES_14) {
        const line = r.ingredients?.[lc]?.[i];
        if (line == null) continue;
        const c = classifyLine(line, lc);
        for (const k of KINDS) {
          if (!ref[k]) continue;
          const cell = out[lc][k];
          cell.reference++;
          if (c[k] || (k === 'ambiguous' && c.flesh)) cell.found++;
          else cell.misses.push({ id: r.id, index: i, term: ref[k], line });
        }
      }
    });
  }
  for (const lc of LOCALES_14) for (const k of KINDS) {
    const c = out[lc][k];
    c.recall = c.reference ? c.found / c.reference : 1;
  }
  return out;
}
