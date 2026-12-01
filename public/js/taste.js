// AW-002 (owner approval 2026-12-01, SB-09): local 👍/👎 on recipes —
// "predictable, not intelligent" (PPS §1b.9). Disliked recipes are never
// generated or rerolled; liked recipes get a deterministic preference in a
// generated week, and the UI shows "because you liked it" ONLY on the slots
// where that preference actually changed the pick (BRAIN §2: every shown
// reason must be the real one). Pure and DOM-free; stored in this browser.

export const TASTE_KEY = 'mp:taste';
export const MAX_LIKED_PER_WEEK = 2;

const ids = a => (Array.isArray(a) ? [...new Set(a.filter(x => (typeof x === 'string' && x) || Number.isFinite(x)).map(String))] : []);

export function parseTaste(text) {
  let o = null;
  try { o = typeof text === 'string' ? JSON.parse(text) : null; } catch (_) { o = null; }
  const likes = ids(o && o.likes), dislikes = ids(o && o.dislikes).filter(id => !likes.includes(id));
  return { likes, dislikes };
}

export const serializeTaste = t => JSON.stringify({ likes: ids(t && t.likes).sort(), dislikes: ids(t && t.dislikes).sort() });

// v: 1 like, -1 dislike; pressing the active choice again clears it
export function setTaste(t, id, v) {
  const key = String(id);
  const cur = tasteOf(t, key);
  const likes = ids(t.likes).filter(x => x !== key);
  const dislikes = ids(t.dislikes).filter(x => x !== key);
  const next = cur === v ? 0 : v;
  if (next === 1) likes.push(key);
  if (next === -1) dislikes.push(key);
  return { likes, dislikes };
}

export function tasteOf(t, id) {
  const key = String(id);
  if (t && Array.isArray(t.likes) && t.likes.map(String).includes(key)) return 1;
  if (t && Array.isArray(t.dislikes) && t.dislikes.map(String).includes(key)) return -1;
  return 0;
}

export const withoutDisliked = (pool, t) => (pool || []).filter(r => r && tasteOf(t, r.id) !== -1);

// Deterministic preference: up to MAX_LIKED_PER_WEEK liked recipes from the
// pool that the random pick left out replace picks from the end of the week
// (respecting each slot's time limit). Returns the slot indexes where the
// preference was USED — the only slots allowed to show the reason.
export function preferLiked(picks, pool, t, maxTimes) {
  const used = [];
  if (!Array.isArray(picks) || !picks.length) return used;
  const inPicks = new Set(picks.filter(Boolean).map(r => String(r.id)));
  const liked = (pool || []).filter(r => r && tasteOf(t, r.id) === 1 && !inPicks.has(String(r.id)))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const timeOk = (r, k) => { const max = maxTimes ? maxTimes[k] : Infinity; return !(max != null && max !== Infinity && r.time && r.time > max); };
  for (const r of liked) {
    if (used.length >= MAX_LIKED_PER_WEEK) break;
    for (let k = picks.length - 1; k >= 0; k--) {
      if (used.includes(k)) continue;
      if (picks[k] && tasteOf(t, picks[k].id) === 1) continue; // never displace another liked pick
      if (!timeOk(r, k)) continue;
      picks[k] = r;
      used.push(k);
      break;
    }
  }
  return used.sort((a, b) => a - b);
}
