// SEO-001 (owner 2026-12-02, Search Console "Recipes → Improve item appearance"):
// structured-data views of content that is ALREADY on the recipe page. Nothing
// here invents data: no images/videos per step, no ratings (those come only
// from real user ratings, RT-001/002).
//  - "Invalid string length in recipeIngredient" (21 pages): a few authored
//    lines pack a whole sub-list ("Pentru sos: a, b, c…" / "a + b + c"); in the
//    JSON-LD each part becomes its own ingredient. The visible list and
//    recipes.js are unchanged (ingredients stay index-aligned across locales).
//  - "Missing name / url (in recipeInstructions)" (310 pages): each HowToStep
//    gets a short name (its first phrase) and the URL of its #step-N anchor.

export const LD_INGR_MAX = 200;

// split on a separator that is outside parentheses (ASCII and full-width)
function splitTopLevel(s, sepRe) {
  const out = []; let depth = 0; let cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '(' || c === '（') depth++;
    else if ((c === ')' || c === '）') && depth > 0) depth--;
    if (depth === 0) {
      const m = sepRe.exec(s.slice(i));
      if (m && m.index === 0) { out.push(cur); cur = ''; i += m[0].length - 1; continue; }
    }
    cur += c;
  }
  out.push(cur);
  return out.map(x => x.trim()).filter(Boolean);
}

export function splitLongIngredients(list) {
  const out = [];
  for (const raw of list || []) {
    const s = String(raw).trim();
    if (!s) continue;
    if (s.length <= LD_INGR_MAX) { out.push(s); continue; }
    const body = s.replace(/^[^:：(（]{1,40}[:：]\s*/, '');             // "Pentru sosul de bază:" header
    const COMMA = /^(,\s+|，|、|;\s+)/;                                   // "a, b, c" (not "1,5 kg")
    let parts = splitTopLevel(body, /^\s+\+\s+/);                       // "a + b + c"
    if (parts.length < 2) parts = splitTopLevel(body, COMMA);
    // a part that is still long gets one more top-level comma split; text inside
    // parentheses is never cut (it would change the meaning)
    parts = parts.flatMap(p => (p.length > LD_INGR_MAX ? splitTopLevel(p, COMMA) : [p]));
    out.push(...(parts.length >= 2 ? parts : [s]));
  }
  return out;
}

export function stepName(text) {
  const t = String(text || '').trim().replace(/\.+$/, '');
  let first = (t.split(/(?<=[.!?;:。！？；：])\s*/)[0] || t).trim().replace(/[.:;。：；]+$/, '');
  if (first.length > 40 && /，/.test(first)) first = first.split('，')[0];   // CJK: first clause
  if (first.length <= 70) return first;
  const cut = first.slice(0, 67);
  const sp = cut.lastIndexOf(' ');
  // no dangling punctuation before the ellipsis ("tocată,…" → "tocată…")
  return cut.slice(0, sp >= 40 ? sp : 60).replace(/[\s,;:，、]+$/, '') + '…';
}

export function howToSteps(steps, pageUrl) {
  return (steps || []).map((s, i) => ({ '@type': 'HowToStep', name: stepName(s), text: s, url: `${pageUrl}#step-${i + 1}` }));
}
