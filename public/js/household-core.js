// public/js/household-core.js — V3 household (spec V3 §1.3 stage 3a, plan
// phase E; mockup docs/mockups/v3/dashboard-gospodarie.html, approved
// 10.12.2026). Pure and DOM-free: shared by the household page
// (household-dash.js) and the API (api/_lib/household.js), and tested in Node
// (tests/account/household-core.test.mjs). No health data (stage 3b).
import { SLOT_IDS } from './plan-history.js';

export { SLOT_IDS };
export const HH_TZ = 'Europe/Bucharest';     // the vote closes Friday 20:00, Romanian time (owner's rule for dates)
export const VOTE_SLOT = 'd6c';               // Saturday dinner
export const MAX_ADULTS = 12;
export const MAX_CHILDREN = 12;
export const INVITE_DAYS = 7;
export const POLL_CANDIDATES = 3;

const pad = n => String(n).padStart(2, '0');
export const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const isMondayIso = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
  && new Date(`${s}T12:00:00Z`).getUTCDay() === 1 && new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s;

/** Monday (YYYY-MM-DD, local calendar) of the week that contains `date`. */
export function weekOf(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return isoDate(d);
}
/** `iso` (a Monday) plus n weeks. */
export function addWeeks(iso, n) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 7 * n);
  return d.toISOString().slice(0, 10);
}

// offset (ms) of a time zone at a given instant, from Intl (no library)
function tzOffset(ms, tz) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(ms)).reduce((a, p) => (a[p.type] = p.value, a), {});
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute, +parts.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}
/** The instant (ms) of a wall-clock time in a time zone (handles summer time). */
export function zonedInstant(iso, hour, minute, tz = HH_TZ) {
  const [y, m, d] = iso.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, hour, minute);
  let t = guess - tzOffset(guess, tz);
  t = guess - tzOffset(t, tz);
  return t;
}
/** When the vote of week `iso` closes: Friday 20:00, Romanian time. */
export function voteClosesAt(iso) {
  const fri = new Date(`${iso}T12:00:00Z`);
  fri.setUTCDate(fri.getUTCDate() + 4);
  return zonedInstant(fri.toISOString().slice(0, 10), 20, 0);
}
/** The week whose Saturday a new vote is for: this week until Friday 20:00 (RO), then next week. */
export function voteWeekFor(now = new Date()) {
  const ms = now.getTime();
  // the Monday in Romanian time (the household's calendar)
  const ro = new Date(ms + tzOffset(ms, HH_TZ));
  const roMonday = new Date(Date.UTC(ro.getUTCFullYear(), ro.getUTCMonth(), ro.getUTCDate()));
  roMonday.setUTCDate(roMonday.getUTCDate() - ((roMonday.getUTCDay() + 6) % 7));
  const w = roMonday.toISOString().slice(0, 10);
  return ms < voteClosesAt(w) ? w : addWeeks(w, 1);
}

/**
 * People eating at one meal: adults present (members not marked away) +
 * children. Never below 1 when someone is listed (a meal for nobody is not
 * cooked; the page then shows "nobody at the table").
 */
export function portionsFor(members, absent, children = 0) {
  const away = new Set(Array.isArray(absent) ? absent : []);
  const adults = (members || []).filter(m => !away.has(m.user_id)).length;
  return { adults, children: Math.max(0, Number(children) || 0), total: adults + Math.max(0, Number(children) || 0) };
}

/** Quantity factor of a recipe written for `servings` people, for `people`. */
export function portionFactor(people, servings) {
  const s = Number(servings);
  const p = Number(people);
  if (!Number.isFinite(p) || p <= 0) return 0;
  return p / (Number.isFinite(s) && s > 0 ? s : 4);
}

/** The server's slot list → map slot id → slot (with defaults for empty ones). */
export function slotMap(slots) {
  const out = {};
  for (const id of SLOT_IDS) out[id] = { slot: id, recipe_ref: null, label: null, cook_id: null, absent: [] };
  for (const s of Array.isArray(slots) ? slots : []) {
    if (s && SLOT_IDS.includes(s.slot)) out[s.slot] = { ...out[s.slot], ...s, absent: Array.isArray(s.absent) ? s.absent : [] };
  }
  return out;
}

/**
 * The planner's 'mp:plan' slots → the payload of "use my plan as the shared
 * plan": { d1l: { ref, label } | null, … } for every slot (empty ones clear).
 * `nameOf(slot)` gives a readable fallback label (the sharer's language).
 */
export function planPayload(planSlots, nameOf = () => '') {
  const out = {};
  for (const id of SLOT_IDS) {
    const s = planSlots && planSlots[id];
    if (!s) { out[id] = null; continue; }
    const ref = s.recipeId != null && String(s.recipeId).length <= 64 ? String(s.recipeId) : null;
    const label = String(nameOf(s) || s.en || s.raw || '').trim().replace(/\s+/g, ' ').slice(0, 120) || null;
    out[id] = ref || label ? { ref, label } : null;
  }
  return out;
}

/** Vote standings, most votes first (ties keep the candidate order). */
export function standings(poll) {
  if (!poll || !Array.isArray(poll.candidates)) return [];
  const counts = poll.counts || {};
  return poll.candidates.map((ref, i) => ({ ref, label: (poll.labels || [])[i] || ref, votes: Number(counts[ref]) || 0, order: i }))
    .sort((a, b) => b.votes - a.votes || a.order - b.order);
}

/** Group list rows by aisle (empty aisle last), keeping their order. */
export function listGroups(items) {
  const groups = new Map();
  for (const it of Array.isArray(items) ? items : []) {
    const k = it.aisle || '';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(it);
  }
  return [...groups.entries()].sort((a, b) => (a[0] === '') - (b[0] === '')).map(([aisle, rows]) => ({ aisle, rows }));
}

/** Invitation token from a page address: "#i=<token>" (never in the query string). */
export function inviteFromHash(hash) {
  const m = /(?:^#|&)i=([A-Za-z0-9_-]{20,128})(?:&|$)/.exec(String(hash || ''));
  return m ? m[1] : null;
}
export const inviteLink = (origin, token, lang) => `${origin}/cont/gospodarie/?lang=${encodeURIComponent(lang)}#i=${token}`;

/** Polling cadence: fast while the page is visible and online, paused otherwise. */
export const POLL_MS = 4000;
