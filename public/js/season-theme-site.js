// XMAS-001: site-wide winter atmosphere. Every page (recipes, plans, cuisine
// hubs, pricing) loads analytics.min.js, which bundles this module, so the
// snow (1 Dec - 31 Jan) and the lights (1 Dec - 6 Jan) show everywhere with
// the same Europe/Bucharest dates as the homepage, without touching any HTML.
// The homepage's app.js sets the same classes from the same seasonFor().
import { seasonFor, seasonNow } from './holiday-season.js';

export function applySeasonTheme(doc = document, now = seasonNow()) {
  const body = doc.body;
  if (!body) return null;
  const s = seasonFor(now);
  body.classList.toggle('theme-winter', s.winter);
  body.classList.toggle('theme-holiday', s.holiday);
  return s;
}

if (typeof document !== 'undefined') {
  try {
    if (document.body) applySeasonTheme();
    else document.addEventListener('DOMContentLoaded', () => applySeasonTheme());
  } catch (_) { /* decoration only: never break analytics */ }
}
