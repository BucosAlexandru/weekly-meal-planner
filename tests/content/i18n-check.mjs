// Shared checker for CLAUDE.md invariant 3: every multilingual field carries
// all 14 language codes with a non-empty value, and per-locale arrays stay
// index-aligned (same length in every locale).
export const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
const LANG_SET = new Set(LANGS);

// A multilingual field is a plain object whose keys are all language codes.
export function isMultilingual(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const keys = Object.keys(v);
  return keys.length > 0 && keys.every(k => LANG_SET.has(k));
}

function isEmpty(v) {
  if (v == null) return true;
  if (typeof v === 'string') return v.trim() === '';
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === 'object') return Object.keys(v).length === 0;
  return false;
}

// Returns stable violation keys: "<corpus>:<id>:<field>:<kind>[:<lang>]".
export function i18nViolations(corpus, recipes) {
  const out = [];
  for (const r of recipes) {
    for (const [field, v] of Object.entries(r)) {
      if (!isMultilingual(v)) continue;
      const tag = `${corpus}:${r.id}:${field}`;
      for (const lc of LANGS) {
        if (!(lc in v)) out.push(`${tag}:missing:${lc}`);
        else if (isEmpty(v[lc])) out.push(`${tag}:empty:${lc}`);
      }
      const lens = LANGS.filter(lc => Array.isArray(v[lc])).map(lc => v[lc].length);
      if (lens.length > 1 && new Set(lens).size > 1) out.push(`${tag}:length-mismatch`);
    }
  }
  return out.sort();
}
