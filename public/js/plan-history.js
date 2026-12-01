// PL-002 (owner decision D11, mockup approved 2026-11-30): "Planuri
// anterioare" — the last 4 weeks of week plans, kept ONLY in this browser
// (localStorage 'mp:plan-history'); nothing is sent to a server. Pure and
// DOM-free so it is testable in Node; app.js reads/writes storage and slots.
//
// Shape: { v: 1, weeks: [{ week: 'YYYY-MM-DD' (that week's Monday, local
// date), savedAt: <ms>, slots: { d1l: { en, recipeId, raw }, … } }] }, newest
// week first. Slots use the exact shape of 'mp:plan' (incl. the PL-006 id).

export const HISTORY_KEY = 'mp:plan-history';
export const HISTORY_MAX_WEEKS = 4;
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

function normalize(weeks) {
  const byWeek = new Map();
  for (const w of weeks) {
    if (!w || !WEEK_RE.test(String(w.week))) continue;
    const slots = cleanSlots(w.slots);
    if (!filledCount(slots)) continue;
    const savedAt = Number.isFinite(w.savedAt) ? w.savedAt : 0;
    const prev = byWeek.get(w.week);
    if (!prev || savedAt >= prev.savedAt) byWeek.set(w.week, { week: w.week, savedAt, slots });
  }
  return [...byWeek.values()].sort((a, b) => (a.week < b.week ? 1 : a.week > b.week ? -1 : 0)).slice(0, HISTORY_MAX_WEEKS);
}

// Storage text → clean weeks (newest first). Anything malformed or foreign
// yields [] instead of throwing.
export function parseHistory(text) {
  let data = null;
  try { data = typeof text === 'string' ? JSON.parse(text) : text; } catch (_) { return []; }
  if (!data || data.v !== 1 || !Array.isArray(data.weeks)) return [];
  return normalize(data.weeks);
}

export const serializeHistory = weeks => JSON.stringify({ v: 1, weeks: normalize(weeks || []) });

// Generate: create or replace this week's entry (an empty plan records nothing).
export function upsertWeek(weeks, key, slots, now = Date.now()) {
  const clean = cleanSlots(slots);
  if (!filledCount(clean)) return normalize(weeks || []);
  return normalize([...(weeks || []).filter(w => w && w.week !== key), { week: key, savedAt: now, slots: clean }]);
}

// Later saves: refresh this week's entry only when Generate already created
// it; an empty plan never deletes history.
export function updateWeekIfPresent(weeks, key, slots, now = Date.now()) {
  const list = normalize(weeks || []);
  if (!list.some(w => w.week === key)) return list;
  return upsertWeek(list, key, slots, now);
}
