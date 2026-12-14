// PL-002 (owner decision D11, mockup approved 2026-11-30): "Planuri
// anterioare" — the last 4 weeks of week plans, kept ONLY in this browser
// (localStorage 'mp:plan-history'); nothing is sent to a server. Pure and
// DOM-free so it is testable in Node; app.js reads/writes storage and slots.
//
// Shape: { v: 1, weeks: [{ week: 'YYYY-MM-DD' (that week's Monday, local
// date), savedAt: <ms>, slots: { d1l: { en, recipeId, raw }, … } }] }, newest
// week first. Slots use the exact shape of 'mp:plan' (incl. the PL-006 id).
//
// V3-D3: on a browser whose data is synced with an account the history has
// no 4-week limit (HISTORY_SYNC_MAX is only a safety bound) and may also hold
// "other versions": plans that lost a conflict between two devices or an
// import, { week, savedAt, slots, alt: <server id> }, shown next to the weeks.
// Callers pass the limit; the default stays the browser-only 4 weeks.

export const HISTORY_KEY = 'mp:plan-history';
export const HISTORY_MAX_WEEKS = 4;
export const HISTORY_SYNC_MAX = 520;    // ten years of weeks
export const HISTORY_MAX_ALTS = 100;
export const SLOT_IDS = Object.freeze(Array.from({ length: 14 }, (_, i) => `d${(i >> 1) + 1}${i % 2 ? 'c' : 'l'}`));

const pad = n => String(n).padStart(2, '0');
const WEEK_RE = /^\d{4}-\d{2}-\d{2}$/;

// The Monday (local calendar date) of the week containing `date`.
export function weekKey(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const back = (d.getDay() + 6) % 7; // Mon=0 … Sun=6
  d.setDate(d.getDate() - back);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Monday..Sunday of a week key, as local Dates (for the "24–30 nov" label).
export function weekRange(key) {
  const [y, m, d] = String(key).split('-').map(Number);
  const start = new Date(y, m - 1, d);
  const end = new Date(y, m - 1, d + 6);
  return { start, end };
}

function cleanSlot(s) {
  if (!s || typeof s !== 'object') return null;
  const out = {};
  if (typeof s.en === 'string' && s.en) out.en = s.en;
  if (typeof s.raw === 'string' && s.raw) out.raw = s.raw;
  if ((typeof s.recipeId === 'number' && Number.isFinite(s.recipeId)) || (typeof s.recipeId === 'string' && s.recipeId)) out.recipeId = s.recipeId;
  return Object.keys(out).length ? out : null;
}

export function cleanSlots(slots) {
  const out = {};
  if (!slots || typeof slots !== 'object') return out;
  for (const id of SLOT_IDS) {
    const c = cleanSlot(slots[id]);
    if (c) out[id] = c;
  }
  return out;
}

export const filledCount = slots => SLOT_IDS.filter(id => slots && slots[id]).length;

const isAltId = a => Number.isSafeInteger(a) && a > 0;
const newestFirst = (a, b) => (a.week < b.week ? 1 : a.week > b.week ? -1 : (b.savedAt - a.savedAt));

function normalize(weeks, max = HISTORY_MAX_WEEKS) {
  const byWeek = new Map();
  const alts = new Map();
  for (const w of weeks) {
    if (!w || !WEEK_RE.test(String(w.week))) continue;
    const slots = cleanSlots(w.slots);
    if (!filledCount(slots)) continue;
    const savedAt = Number.isFinite(w.savedAt) ? w.savedAt : 0;
    if (w.alt !== undefined) {
      if (isAltId(w.alt)) alts.set(w.alt, { week: w.week, savedAt, slots, alt: w.alt });
      continue;
    }
    const prev = byWeek.get(w.week);
    if (!prev || savedAt >= prev.savedAt) byWeek.set(w.week, { week: w.week, savedAt, slots });
  }
  const lim = Number.isSafeInteger(max) && max > 0 ? Math.min(max, HISTORY_SYNC_MAX) : HISTORY_MAX_WEEKS;
  const main = [...byWeek.values()].sort(newestFirst).slice(0, lim);
  // other versions exist only on synced browsers (lim > 4); never on a browser-only history
  const extra = lim > HISTORY_MAX_WEEKS ? [...alts.values()].sort((a, b) => b.alt - a.alt).slice(0, HISTORY_MAX_ALTS) : [];
  return [...main, ...extra].sort(newestFirst);
}

// Storage text → clean weeks (newest first). Anything malformed or foreign
// yields [] instead of throwing.
export function parseHistory(text, max = HISTORY_MAX_WEEKS) {
  let data = null;
  try { data = typeof text === 'string' ? JSON.parse(text) : text; } catch (_) { return []; }
  if (!data || data.v !== 1 || !Array.isArray(data.weeks)) return [];
  return normalize(data.weeks, max);
}

export const serializeHistory = (weeks, max = HISTORY_MAX_WEEKS) => JSON.stringify({ v: 1, weeks: normalize(weeks || [], max) });

// Generate: create or replace this week's entry (an empty plan records nothing).
export function upsertWeek(weeks, key, slots, now = Date.now(), max = HISTORY_MAX_WEEKS) {
  const clean = cleanSlots(slots);
  if (!filledCount(clean)) return normalize(weeks || [], max);
  return normalize([...(weeks || []).filter(w => w && (w.week !== key || w.alt !== undefined)), { week: key, savedAt: now, slots: clean }], max);
}

// Later saves: refresh this week's entry only when Generate already created
// it; an empty plan never deletes history.
export function updateWeekIfPresent(weeks, key, slots, now = Date.now(), max = HISTORY_MAX_WEEKS) {
  const list = normalize(weeks || [], max);
  if (!list.some(w => w.week === key && w.alt === undefined)) return list;
  return upsertWeek(list, key, slots, now, max);
}
