// PL-016 (owner approval 2026-12-02, mockup A1): recipe detail panel inside
// the planner — photo, first ingredients for the chosen household, "Replace"
// and "See the full recipe". Pure helpers (no DOM, no network); app.js mounts
// the dialog. The meal name keeps opening the replace picker (BRAIN 2-second rule).
import { parseIngredient } from './shopping-list.js';

// Must match scripts/generate-content.mjs RECIPE_LANG + slug().
export const RECIPE_SEGMENT = {
  ro: 'retete', en: 'recipes', es: 'recetas', fr: 'recettes', de: 'rezepte',
  pt: 'receitas', ru: 'retsepty', ar: 'wasafat', zh: 'shipu', ja: 'reshipi',
  ko: 'recipes', hi: 'recipes', tr: 'tarifler', it: 'ricette',
};
export const slug = name => String(name || '').toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');

export function recipePageUrl(rec, lang) {
  const s = slug(rec?.name?.en || rec?.name?.ro || '');
  if (!s) return null;
  return `/${lang}/${RECIPE_SEGMENT[lang] || 'recipes'}/${s}/`;
}

/** Scale the leading quantity of one ingredient line (HH-002 factor). Unit-less counts round up, never 0. */
export function scaleLine(raw, factor, lang = 'en') {
  const text = String(raw || '');
  if (!factor || factor === 1) return text;
  if (/^\s*\d+\s*\/\s*\d+/.test(text)) return text;            // "1/2 cup" — leave as authored
  if (/^\s*\d+\s+\d+\s*\/\s*\d+/.test(text)) return text;      // "1 1/2 cups" — leave as authored (review-1)
  const hasUnit = !!(parseIngredient(text) || {}).unit;
  const num = q => {
    const v = hasUnit ? (q >= 10 ? Math.round(q) : Math.round(q * 10) / 10) : Math.max(1, Math.ceil(q));
    return new Intl.NumberFormat(lang, { maximumFractionDigits: 1, useGrouping: false }).format(v);
  };
  const scaled = x => parseFloat(x.replace(',', '.')) * factor;
  // "2-3 cloves", "8–10 chillies": both ends scale (review-1)
  const range = /^(\s*)(\d+(?:[.,]\d+)?)(\s*[-–]\s*)(\d+(?:[.,]\d+)?)(.*)$/s.exec(text);
  if (range) return range[1] + num(scaled(range[2])) + range[3] + num(scaled(range[4])) + range[5];
  const m = /^(\s*)(\d+(?:[.,]\d+)?)(.*)$/s.exec(text);
  if (!m) return text;                                           // "salt to taste"
  return m[1] + num(scaled(m[2])) + m[3];
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Inner HTML of the dialog.
 * @param o { rec, lang, t, img: url|null, factor, persons: number|null, chipsHtml: trusted HTML, max: 4,
 *            hasPage: false when the recipe has no generated static page (budget recipes) }
 */
export function panelHtml({ rec, lang, t, img = null, factor = 1, persons = null, chipsHtml = '', max = 4, hasPage = true }) {
  const name = rec?.name?.[lang] || rec?.name?.en || rec?.name?.ro || '';
  const ings = rec?.ingredients?.[lang] || rec?.ingredients?.en || rec?.ingredients?.ro || [];
  const shown = ings.slice(0, max).map(l => `<li>${esc(scaleLine(l, factor, lang))}</li>`).join('');
  const rest = Math.max(0, ings.length - max);
  // budget recipes have no generated page (review-1): no link rather than a 404
  const url = hasPage ? recipePageUrl(rec, lang) : null;
  const serv = persons ? t('hh.summary').replace('{n}', persons) : t('hh.asRecipe');
  // https or same-origin /images/… (PL-018: local recipe photos, as on the recipe pages)
  const photo = img && /^(https:\/\/|\/images\/[A-Za-z0-9._-]+$)/.test(img)
    ? `<img class="pw-rp-photo" src="${esc(img)}" alt="" loading="lazy" decoding="async">`
    : '<div class="pw-rp-photo pw-rp-nophoto" aria-hidden="true">🍽️</div>';
  return `<button type="button" class="pw-rp-close" aria-label="${esc(t('pd.close'))}">✕</button>`
    + photo
    + `<h2 class="pw-rp-title" id="pw-rp-title">${esc(name)}</h2>`
    + (chipsHtml ? `<div class="pw-rp-chips">${chipsHtml}</div>` : '')
    + `<p class="pw-rp-serv">${esc(serv)}</p>`
    + (shown ? `<ul class="pw-rp-ing">${shown}</ul>` : '')
    + (rest ? `<p class="pw-rp-more">${esc(t('pd.more').replace('{n}', rest))}</p>` : '')
    + `<div class="pw-rp-actions"><button type="button" class="pw-rp-replace">⇄ ${esc(t('pd.replace'))}</button>`
    + (url ? `<a class="pw-rp-full" href="${esc(url)}" target="_blank" rel="noopener">${esc(t('pd.fullRecipe'))} ↗</a>` : '')
    + '</div>';
}
