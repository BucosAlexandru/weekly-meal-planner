// RD-002 (owner approval 2026-12-01, SB-10): personal ratings only — ★1–5
// per recipe, visible only to this user, stored in this browser, optionally
// used to sort the picker. No public reviews, no server (BRAIN §9).
// Pure and DOM-free.

export const RATINGS_KEY = 'mp:ratings';

const okId = k => typeof k === 'string' && k.length > 0 && k.length <= 64;
const okVal = v => Number.isInteger(v) && v >= 1 && v <= 5;

export function parseRatings(text) {
  let o = null;
  try { o = typeof text === 'string' ? JSON.parse(text) : null; } catch (_) { o = null; }
  const out = {};
  if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
  for (const [k, v] of Object.entries(o)) if (okId(k) && okVal(v)) out[k] = v;
  return out;
}

export function serializeRatings(map) {
  const clean = parseRatings(JSON.stringify(map || {}));
  const sorted = {};
  for (const k of Object.keys(clean).sort()) sorted[k] = clean[k];
  return JSON.stringify(sorted);
}

export function ratingOf(map, id) {
  const v = map ? map[String(id)] : undefined;
  return okVal(v) ? v : 0;
}

// Pressing the current rating again clears it; anything outside 1–5 clears.
export function setRating(map, id, v) {
  const key = String(id);
  const next = { ...parseRatings(JSON.stringify(map || {})) };
  if (!okVal(v) || ratingOf(next, key) === v) delete next[key];
  else next[key] = v;
  return next;
}

// "My ratings first": rated recipes by rating (high → low), then the rest;
// ties keep the incoming order (stable), so the picker's own ranking stays.
export function sortByRating(list, map) {
  return (list || []).map((r, i) => ({ r, i, v: r ? ratingOf(map, r.id) : 0 }))
    .sort((a, b) => (b.v - a.v) || (a.i - b.i))
    .map(x => x.r);
}
