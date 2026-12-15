// public/js/household-layout.js — how the person arranged the household page
// (owner, 2026-12-15: "să poată userul să și-l așeze cum dorește").
//
// The page has two columns of sections. The person can move a section up or
// down, to the other column, drag it (mouse) and fold it to its title. The
// arrangement is a preference of this device only (localStorage), never sent
// to the server, and a damaged or old value falls back to the default.
// Pure functions; tested in tests/account/household-layout.test.mjs.

export const LAYOUT_KEY = 'mp:hh-layout';
export const MOVABLE = ['hh-today', 'hh-plan', 'hh-vote', 'hh-list', 'hh-members', 'hh-invite'];
export const DEFAULT_LAYOUT = Object.freeze({ a: ['hh-today', 'hh-plan', 'hh-vote'], b: ['hh-list', 'hh-members', 'hh-invite'], folded: [] });

const fresh = () => ({ a: DEFAULT_LAYOUT.a.slice(), b: DEFAULT_LAYOUT.b.slice(), folded: [] });

/** A clean layout from whatever was stored: known ids only, each once, none lost. */
export function normalizeLayout(raw) {
  let v = raw;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch (_) { v = null; } }
  if (!v || typeof v !== 'object' || !Array.isArray(v.a) || !Array.isArray(v.b)) return fresh();
  const seen = new Set();
  const keep = list => list.filter(id => MOVABLE.includes(id) && !seen.has(id) && seen.add(id));
  const a = keep(v.a);
  const b = keep(v.b);
  // a section the stored value does not know (added later) goes where it is by default
  for (const id of MOVABLE) {
    if (seen.has(id)) continue;
    (DEFAULT_LAYOUT.a.includes(id) ? a : b).push(id);
  }
  const folded = Array.isArray(v.folded) ? [...new Set(v.folded.filter(id => MOVABLE.includes(id)))] : [];
  return { a, b, folded };
}

export const isDefault = l => JSON.stringify(normalizeLayout(l)) === JSON.stringify(fresh());
export const columnOf = (l, id) => (l.a.includes(id) ? 'a' : l.b.includes(id) ? 'b' : null);

/** The sections as one line, the way a phone shows them (column a, then b). */
export function flatOrder(l, present = MOVABLE) {
  return [...l.a, ...l.b].filter(id => present.includes(id));
}

/**
 * Move one section. dir: 'up' | 'down' (inside its column; past the edge it
 * crosses into the other column, so on a phone, where the columns are one
 * line, up and down always do what they say) or 'other' (to the other column,
 * at the same height or the end). `present` = the sections on the page now
 * (a member has no invitation card), so a move never hops over a hidden one.
 */
export function moveSection(layout, id, dir, present = MOVABLE) {
  const l = normalizeLayout(layout);
  const col = columnOf(l, id);
  if (!col) return l;
  const other = col === 'a' ? 'b' : 'a';
  const vis = c => l[c].filter(x => present.includes(x));
  const take = c => { l[c] = l[c].filter(x => x !== id); };
  const putBefore = (c, ref) => { const i = ref ? l[c].indexOf(ref) : -1; if (i < 0) l[c].push(id); else l[c].splice(i, 0, id); };
  const putAfter = (c, ref) => { const i = ref ? l[c].indexOf(ref) : -1; if (i < 0) l[c].unshift(id); else l[c].splice(i + 1, 0, id); };
  const here = vis(col);
  const pos = here.indexOf(id);
  if (dir === 'other') {
    const there = vis(other);
    const ref = there[Math.min(pos, there.length)] || null;
    take(col); putBefore(other, ref);
    return l;
  }
  if (dir === 'up') {
    if (pos > 0) { take(col); putBefore(col, here[pos - 1]); return l; }
    if (col === 'b') { const there = vis('a'); take('b'); putAfter('a', there[there.length - 1] || null); }
    return l;
  }
  if (dir === 'down') {
    if (pos < here.length - 1) { take(col); putAfter(col, here[pos + 1]); return l; }
    if (col === 'a') { const there = vis('b'); take('a'); putBefore('b', there[0] || null); }
    return l;
  }
  return l;
}

/** Whether up / down can still move the section (for the disabled state of the arrows). */
export function canMove(layout, id, dir, present = MOVABLE) {
  const flat = flatOrder(normalizeLayout(layout), present);
  const i = flat.indexOf(id);
  if (i < 0) return false;
  return dir === 'up' ? i > 0 : dir === 'down' ? i < flat.length - 1 : true;
}

/** Drop a dragged section into column `col`, before `beforeId` (or at the end). */
export function dropSection(layout, id, col, beforeId = null) {
  const l = normalizeLayout(layout);
  if (!MOVABLE.includes(id) || (col !== 'a' && col !== 'b') || id === beforeId) return l;
  l.a = l.a.filter(x => x !== id);
  l.b = l.b.filter(x => x !== id);
  const i = beforeId ? l[col].indexOf(beforeId) : -1;
  if (i < 0) l[col].push(id); else l[col].splice(i, 0, id);
  return l;
}

export function toggleFold(layout, id) {
  const l = normalizeLayout(layout);
  if (!MOVABLE.includes(id)) return l;
  l.folded = l.folded.includes(id) ? l.folded.filter(x => x !== id) : [...l.folded, id];
  return l;
}

export function readLayout(storage) {
  try { return normalizeLayout(storage ? storage.getItem(LAYOUT_KEY) : null); } catch (_) { return fresh(); }
}
export function saveLayout(storage, l) {
  try {
    if (!storage) return;
    if (isDefault(l)) storage.removeItem(LAYOUT_KEY); else storage.setItem(LAYOUT_KEY, JSON.stringify(normalizeLayout(l)));
  } catch (_) { /* private mode / full: the arrangement just lasts this visit */ }
}
