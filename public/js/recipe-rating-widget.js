// RT-002 (owner decision 2026-12-01): UI pieces for public recipe ratings —
// the recipe-page block ("★ 4,6 (23)" or an invitation to rate, plus the 1–5
// control) and the subtle read-only chip for the planner's meta line.
//
// NOT ACTIVATED. Rendering is pure (HTML strings, escaped); the only network
// helper, loadRatings(), returns {} without fetching while RATINGS_PUBLIC is
// false. Nothing imports this module yet: wiring it into the page generator
// and app.js is a launch step (docs/autonomous/reports/staged/RT-002/LAUNCH.md).
import { RATINGS_PUBLIC, displayFor, formatChip, ariaLabel, validStars, parseRatingsFile } from './recipe-ratings.js';

export const RATINGS_URL = '/data/ratings.json';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Planner: read-only chip for the meta line, '' below the threshold (no new row). */
export function ratingChipHtml(map, id, lang, t) {
  const e = displayFor(map, id);
  if (!e) return '';
  return `<span class="rmeta-chip rt-chip" role="img" aria-label="${esc(ariaLabel(e, lang, t('rt.aria')))}">${esc(formatChip(e, lang))}</span>`;
}

/**
 * Recipe page block.
 * @param o { map, id, lang, t, canRate: boolean (verified session), myStars: 0–5 }
 */
export function ratingBlockHtml({ map, id, lang, t, canRate = false, myStars = 0 }) {
  const e = displayFor(map, id);
  const summary = e
    ? `<p class="rt-avg" role="img" aria-label="${esc(ariaLabel(e, lang, t('rt.aria')))}">${esc(formatChip(e, lang))}</p>`
    : `<p class="rt-first">${esc(t('rt.beFirst'))}</p>`;
  const mine = validStars(myStars) ? myStars : 0;
  const control = canRate
    ? `<div class="rt-rate" role="group" aria-label="${esc(t('rt.rateThis'))}">${[1, 2, 3, 4, 5].map(v =>
      `<button type="button" class="rt-star${v <= mine ? ' rt-on' : ''}" data-rt-v="${v}" aria-pressed="${v === mine}" aria-label="${esc(t('rt.star').replace('{n}', v))}">★</button>`).join('')}</div>`
    : `<button type="button" class="rt-signin">${esc(t('rt.signIn'))}</button>`;
  return `<section class="rt-block" data-rt-recipe="${esc(id)}"><h2 class="rt-title">${esc(t('rt.title'))}</h2>${summary}${control}</section>`;
}

/** Click handling for a mounted block (delegated, one listener). */
export function bindRatingBlock(root, { onRate, onSignIn }) {
  root.addEventListener('click', ev => {
    const star = ev.target.closest && ev.target.closest('[data-rt-v]');
    if (star) { const v = Number(star.dataset.rtV); if (validStars(v) && onRate) onRate(v); return; }
    if (ev.target.closest && ev.target.closest('.rt-signin') && onSignIn) onSignIn();
  });
}

/** The single CDN file; {} on any problem — and no request at all while not public. */
export async function loadRatings(fetchFn = globalThis.fetch) {
  if (!RATINGS_PUBLIC) return {};
  try {
    const r = await fetchFn(RATINGS_URL, { cache: 'no-cache' });
    if (!r || !r.ok) return {};
    return parseRatingsFile(await r.text());
  } catch (_) {
    return {};
  }
}
