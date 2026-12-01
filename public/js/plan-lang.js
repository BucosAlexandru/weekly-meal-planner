// AC-002 (owner approval 2026-12-01, SB-04): the plan's own language —
// recipe names, ingredients, the shopping list and the PDF can use another
// language than the site UI. Stored only in this browser; null = follow the
// site language (default: nothing changes until the user picks one).
// Pure and DOM-free so it is testable in Node.

export const PLAN_LANG_KEY = 'mp:plan-lang';
export const PLAN_LANGS = Object.freeze(['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko']);

// Storage text → one of the 14 codes, or null ("same as the site").
export function parsePlanLang(text) {
  if (typeof text !== 'string') return null;
  const s = text.trim().toLowerCase();
  return PLAN_LANGS.includes(s) ? s : null;
}

// The language recipe content should use right now.
export function effectivePlanLang(stored, siteLang) {
  const p = parsePlanLang(stored);
  return p || siteLang;
}
