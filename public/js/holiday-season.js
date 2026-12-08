// Holiday season windows (XMAS-001). All dates are evaluated in Europe/Bucharest,
// whatever the visitor's browser time zone, so every visitor switches at the
// same moment as the site's home market.
//   winter    — snow:                 1 December – 31 January
//   holiday   — lights:               1 December – 6 January
//   menu      — 'christmas'           1 – 26 December
//               'newyear'            27 December – 6 January
//               null                 from 7 January (Family Weekend is back)
export const SEASON_TZ = 'Europe/Bucharest';

// { y, m (1-12), d } of the given instant in Europe/Bucharest.
export function bucharestDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SEASON_TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = t => Number(parts.find(p => p.type === t).value);
  return { y: get('year'), m: get('month'), d: get('day') };
}

export function seasonFor(now = new Date()) {
  const { m, d } = bucharestDate(now);
  const christmas = m === 12 && d <= 26;
  const newyear = (m === 12 && d >= 27) || (m === 1 && d <= 6);
  return {
    winter: m === 12 || m === 1,
    holiday: christmas || newyear,
    menu: christmas ? 'christmas' : newyear ? 'newyear' : null,
  };
}

// Preview/QA override: ?season-date=YYYY-MM-DD shows the site as it looks on
// that day (noon in Bucharest). Read-only, nothing is stored.
export function seasonNow(search = (typeof location !== 'undefined' ? location.search : '')) {
  const m = /[?&]season-date=(\d{4})-(\d{2})-(\d{2})(?:&|$)/.exec(search || '');
  if (!m) return new Date();
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 10, 0, 0)); // 12:00 EET / 13:00 EEST
}
