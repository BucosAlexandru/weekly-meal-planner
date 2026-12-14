// V3-D3 — sync across devices: the pure part (no DOM, no network; tested in
// Node). Spec V3 §2.3, CA-1.3, CA-1.9, CA-2.4, CA-2.5.
//
// What is synced: the current plan ('mp:plan'), the plan history
// ('mp:plan-history', no 4-week limit once synced), favorites
// ('mp:favorites'), 👍/👎 ('mp:taste') and the pantry ('mp:pantry'). The
// private ★ ratings stay in the browser (package D5).
//
// How: this browser remembers the account state it last agreed with (the
// "base", in 'mp:sync'). What differs between the browser and the base is a
// local change still to send (it survives going offline: the queue IS the
// difference); what the server sends back is applied on top of the base,
// and local changes not sent yet are kept on top of that (three-way merge).
// A plan or a week is compared by WHAT is in it (recipe ids / names), not by
// the text shown, so two devices in different languages never ping-pong.
import { HISTORY_KEY, HISTORY_SYNC_MAX, SLOT_IDS, parseHistory, serializeHistory, weekKey } from './plan-history.js';
import { TASTE_KEY, parseTaste, serializeTaste } from './taste.js';
import { PANTRY_KEY, parsePantry, serializePantry } from './pantry.js';

export const SYNC_KEY = 'mp:sync';
export const SNAPSHOT_KEY = 'mp:sync-snapshot';
export const PLAN_KEY = 'mp:plan';
export const FAV_KEY = 'mp:favorites';
/** Every local key sync reads or writes (the import snapshot copies exactly these). */
export const SYNCED_KEYS = Object.freeze([PLAN_KEY, HISTORY_KEY, FAV_KEY, TASTE_KEY, PANTRY_KEY]);
export const UNDO_DAYS = 30;

const SEP = '\u0001';
const itemKey = (k, i) => k + SEP + i;
const splitKey = key => { const at = key.indexOf(SEP); return [key.slice(0, at), key.slice(at + 1)]; };
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const json = t => { try { return typeof t === 'string' ? JSON.parse(t) : null; } catch (_) { return null; } };

// ── slots ───────────────────────────────────────────────────────────────────
/** A plan's slots, cleaned to the shape the server accepts. */
export function cleanPlanSlots(slots) {
  const out = {};
  if (!isObj(slots)) return out;
  for (const id of SLOT_IDS) {
    const s = slots[id];
    if (!isObj(s)) continue;
    const o = {};
    if (typeof s.en === 'string' && s.en && s.en.length <= 160) o.en = s.en;
    if (typeof s.raw === 'string' && s.raw && s.raw.length <= 160) o.raw = s.raw;
    if ((Number.isSafeInteger(s.recipeId)) || (typeof s.recipeId === 'string' && s.recipeId && s.recipeId.length <= 64)) o.recipeId = s.recipeId;
    if (Object.keys(o).length) out[id] = o;
  }
  return out;
}

/** What a plan contains, independent of the language it is shown in. */
export function slotSig(slots) {
  const c = cleanPlanSlots(slots);
  return SLOT_IDS.filter(id => c[id]).map(id => {
    const s = c[id];
    return id + '=' + (s.recipeId != null ? 'r:' + s.recipeId : s.en ? 'e:' + s.en.toLowerCase() : 'x:' + (s.raw || '').trim().toLowerCase());
  }).join('|');
}

// ── reading this browser ────────────────────────────────────────────────────
function favEntries(text) {
  const arr = json(text);
  const out = new Map();
  if (!Array.isArray(arr)) return out;
  for (const x of arr) {
    if (!isObj(x)) continue;
    const id = x.recipeId != null && x.recipeId !== '' ? x.recipeId : null;
    const en = typeof x.en === 'string' && x.en ? x.en : null;
    if (id == null && !en) continue;
    const key = id != null ? 'id:' + id : 'en:' + en.toLowerCase();
    if (key.length > 160 || out.has(key)) continue;
    const ref = {};
    if (en) ref.en = en;
    if (typeof x.display === 'string' && x.display) ref.display = x.display;
    if (id != null) ref.recipeId = id;
    out.set(key, ref);
  }
  return out;
}
const favVal = ref => {
  const v = JSON.stringify({ en: ref.en || null, d: ref.display || null, r: ref.recipeId ?? null });
  return v.length <= 400 ? v : JSON.stringify({ en: (ref.en || '').slice(0, 150), d: null, r: ref.recipeId ?? null });
};
function favFromVal(key, v) {
  const o = json(v) || {};
  const ref = {};
  const en = typeof o.en === 'string' && o.en ? o.en : key.startsWith('en:') ? key.slice(3) : null;
  if (en) ref.en = en;
  if (typeof o.d === 'string' && o.d) ref.display = o.d;
  const id = o.r ?? (key.startsWith('id:') ? key.slice(3) : null);
  if (id != null && id !== '') ref.recipeId = /^\d+$/.test(String(id)) ? Number(id) : id;
  if (!ref.en) ref.en = ref.display || String(ref.recipeId);   // plan-cart.js needs an en name
  return ref;
}

/** This browser's synced data as one model. `get(key)` reads storage. */
export function readLocal(get) {
  const planData = json(get(PLAN_KEY));
  const planSlots = planData && planData.v === 1 ? cleanPlanSlots(planData.slots) : {};
  const plan = { slots: planSlots, savedAt: planData && Number.isSafeInteger(planData.savedAt) ? planData.savedAt : 0 };
  const hist = parseHistory(get(HISTORY_KEY), HISTORY_SYNC_MAX);
  const weeks = new Map();
  const alts = new Map();
  for (const w of hist) {
    if (w.alt !== undefined) alts.set(w.alt, w);
    else weeks.set(w.week, { slots: cleanPlanSlots(w.slots), savedAt: w.savedAt });
  }
  const items = new Map();
  for (const [key, ref] of favEntries(get(FAV_KEY))) items.set(itemKey('fav', key), favVal(ref));
  const taste = parseTaste(get(TASTE_KEY));
  for (const id of taste.likes) if (id.length <= 160) items.set(itemKey('taste', id), 'like');
  for (const id of taste.dislikes) if (id.length <= 160) items.set(itemKey('taste', id), 'dislike');
  for (const key of parsePantry(get(PANTRY_KEY))) items.set(itemKey('pantry', key), '');
  return { plan, weeks, alts, items, favOrder: [...favEntries(get(FAV_KEY)).keys()] };
}

export const isEmptyLocal = m => !slotSig(m.plan.slots) && !m.weeks.size && !m.items.size;

// ── the base (what this browser last agreed with the account) ───────────────
export function emptyBase(user) {
  return { v: 1, user, rev: 0, planRev: -1, planSig: '', weeks: {}, items: {}, alts: [] };
}

export function parseState(text) {
  const o = json(text);
  if (!isObj(o) || o.v !== 1) return null;
  const st = { v: 1 };
  if (typeof o.user === 'string') st.user = o.user;
  if (o.linked === true && st.user) {
    st.linked = true;
    st.rev = Number.isSafeInteger(o.rev) && o.rev >= 0 ? o.rev : 0;
    st.planRev = Number.isSafeInteger(o.planRev) ? o.planRev : -1;
    st.planSig = typeof o.planSig === 'string' ? o.planSig : '';
    st.weeks = isObj(o.weeks) ? Object.fromEntries(Object.entries(o.weeks).filter(([k, v]) => /^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === 'string')) : {};
    st.items = isObj(o.items) ? Object.fromEntries(Object.entries(o.items).filter(([k, v]) => k.includes(SEP) && typeof v === 'string')) : {};
    st.alts = Array.isArray(o.alts) ? o.alts.filter(a => Number.isSafeInteger(a) && a > 0) : [];
  }
  if (Number.isSafeInteger(o.declinedAt)) st.declinedAt = o.declinedAt;
  if (Number.isSafeInteger(o.lastOk)) st.lastOk = o.lastOk;
  return st;
}
export const serializeState = st => JSON.stringify(st);

// ── what to send ────────────────────────────────────────────────────────────
/** Local changes since the base: the batch for POST /api/sync (or null when nothing changed). */
export function diffLocal(base, local, nowMs = 0) {
  const items = [];
  for (const [key, val] of local.items) {
    if (base.items[key] !== val) {
      const [k, i] = splitKey(key);
      items.push({ k, i, v: val === '' ? null : val, on: true });
    }
  }
  for (const [key, val] of Object.entries(base.items)) {
    if (!local.items.has(key)) {
      const [k, i] = splitKey(key);
      items.push({ k, i, v: k === 'taste' ? val : null, on: false });
    }
  }
  const weeks = [];
  for (const [w, x] of local.weeks) {
    const sig = slotSig(x.slots);
    if (sig && base.weeks[w] !== sig) weeks.push({ w, slots: x.slots, s: Math.max(0, x.savedAt || 0) });
  }
  const sig = slotSig(local.plan.slots);
  // a cleared plan has no savedAt of its own (the planner removes the key):
  // it is stamped with the current time, so it can win a conflict like any edit
  const s = sig === '' && !local.plan.savedAt ? Math.max(0, nowMs) : Math.max(0, local.plan.savedAt || 0);
  const plan = sig !== base.planSig ? { slots: local.plan.slots, s, base: base.planRev } : null;
  if (!items.length && !weeks.length && !plan) return null;
  return { plan, items, weeks };
}

/** Everything in this browser, for an import (Q1: additive on the server). */
export function importBatch(local) {
  const items = [...local.items].map(([key, val]) => { const [k, i] = splitKey(key); return { k, i, v: val === '' ? null : val, on: true }; });
  const weeks = [...local.weeks].filter(([, x]) => slotSig(x.slots)).map(([w, x]) => ({ w, slots: x.slots, s: Math.max(0, x.savedAt || 0) }));
  const plan = slotSig(local.plan.slots) ? { slots: local.plan.slots, s: Math.max(0, local.plan.savedAt || 0) } : null;
  return { plan, items, weeks };
}

/**
 * The base right after an import: what this browser SENT counts as agreed, so
 * the account's values replace it (the account plan stays, the imported one is
 * in the history). Only what changed here while the import was on its way is a
 * local change, kept and sent like any other.
 */
export function importedBase(user, sent) {
  const b = emptyBase(user);
  b.planSig = slotSig(sent.plan.slots);
  b.items = Object.fromEntries(sent.items);
  b.weeks = Object.fromEntries([...sent.weeks].map(([w, x]) => [w, slotSig(x.slots)]));
  return b;
}

/** True when the account already holds everything this browser has (nothing to import). */
export function coveredBy(local, pull) {
  const server = new Map((pull.items || []).filter(x => x.on).map(x => [itemKey(x.k, x.i), x.v ?? '']));
  for (const [key, val] of local.items) {
    if (!server.has(key)) return false;
    const [k] = splitKey(key);
    if (k === 'taste' && server.get(key) !== val) return false;
  }
  const weeks = new Map((pull.weeks || []).filter(w => !w.del).map(w => [w.w, slotSig(w.slots)]));
  for (const [w, x] of local.weeks) if (weeks.get(w) !== slotSig(x.slots)) return false;
  const lp = slotSig(local.plan.slots);
  if (lp && lp !== slotSig(pull.plan?.slots)) {
    const kept = (pull.versions || []).some(v => !v.del && slotSig(v.slots) === lp);
    if (!kept) return false;
  }
  return true;
}

/** Bring the base up to date after a successful push (what was sent is now agreed). */
export function afterPush(base, sent, res) {
  const b = { ...base, items: { ...base.items }, weeks: { ...base.weeks } };
  for (const it of sent.items || []) {
    const key = itemKey(it.k, it.i);
    if (it.on) b.items[key] = it.v ?? ''; else delete b.items[key];
  }
  for (const w of sent.weeks || []) b.weeks[w.w] = slotSig(w.slots);
  if (sent.plan) {
    if (res.plan === 'saved' || res.plan === 'same') {
      b.planSig = slotSig(sent.plan.slots);
      if (Number.isSafeInteger(res.plan_rev)) b.planRev = res.plan_rev;
    }
    // 'kept_account': the account's plan stays; res.plan_now carries it (see keptPlan)
  }
  return b;
}

/**
 * The device's plan lost (res.plan === 'kept_account'): show the account's
 * plan now. Its own plan is not lost: the server kept it as a version.
 */
export function keptPlan(base, local, res, sentSlots) {
  if (res.plan !== 'kept_account' || !isObj(res.plan_now)) return null;
  // changed again while the request was on its way: keep it, unsent (the next
  // push is a conflict again, and the server keeps both versions)
  if (sentSlots !== undefined && slotSig(local.plan.slots) !== slotSig(sentSlots)) return null;
  const b = { ...base, planSig: slotSig(local.plan.slots) };   // treat the local plan as agreed, so the account's replaces it
  return applyPull(b, local, { plan: res.plan_now, items: [], weeks: [], versions: [], rev: base.rev, user: base.user });
}

// ── applying what the server sent ───────────────────────────────────────────
/**
 * Merge a pull into this browser. Returns { base, local, changed } where
 * `local` is the new model to write and `changed` the set of areas that
 * changed in this browser ('plan', 'history', 'favs', 'taste', 'pantry').
 * Local changes not yet sent (local ≠ old base) are kept on top.
 */
export function applyPull(oldBase, local, pull) {
  const full = pull.full === true;
  const base = { ...oldBase, items: full ? {} : { ...oldBase.items }, weeks: full ? {} : { ...oldBase.weeks }, alts: full ? [] : [...(oldBase.alts || [])] };
  base.user = pull.user || base.user;
  base.rev = Number.isSafeInteger(pull.rev) ? pull.rev : base.rev;

  // items
  for (const x of pull.items || []) {
    const key = itemKey(x.k, x.i);
    if (x.on) base.items[key] = x.v ?? ''; else delete base.items[key];
  }
  const items = new Map(Object.entries(base.items));
  const keys = new Set([...Object.keys(oldBase.items), ...local.items.keys()]);
  for (const key of keys) {
    const was = oldBase.items[key];
    const now = local.items.get(key);
    if (was === now) continue;                       // unchanged here: the account's value stands
    if (now === undefined) items.delete(key);        // removed here, not sent yet
    else items.set(key, now);                        // added or changed here, not sent yet
  }

  // weeks
  for (const w of pull.weeks || []) {
    if (w.del) delete base.weeks[w.w]; else base.weeks[w.w] = slotSig(w.slots);
  }
  const serverWeeks = new Map((pull.weeks || []).map(w => [w.w, w]));
  const weeks = new Map();
  const allWeeks = new Set([...local.weeks.keys(), ...serverWeeks.keys(), ...(full ? Object.keys(oldBase.weeks) : [])]);
  for (const w of allWeeks) {
    const mine = local.weeks.get(w);
    const dirty = mine && slotSig(mine.slots) !== oldBase.weeks[w];
    const sw = serverWeeks.get(w);
    if (dirty) { weeks.set(w, mine); continue; }
    if (sw) { if (!sw.del) weeks.set(w, { slots: cleanPlanSlots(sw.slots), savedAt: sw.s || 0 }); continue; }
    if (full) { if (base.weeks[w] && mine) weeks.set(w, mine); continue; }   // a full pull lists every week that exists
    if (mine) weeks.set(w, mine);
  }

  // other versions
  const alts = new Map(local.alts);
  if (full) for (const id of alts.keys()) if (!(pull.versions || []).some(v => v.id === id)) alts.delete(id);
  for (const v of pull.versions || []) {
    if (v.del) { alts.delete(v.id); base.alts = base.alts.filter(a => a !== v.id); continue; }
    alts.set(v.id, { week: weekKey(new Date(v.s || Date.now())), savedAt: v.s || 0, slots: cleanPlanSlots(v.slots), alt: v.id });
    if (!base.alts.includes(v.id)) base.alts.push(v.id);
  }

  // the plan
  let plan = local.plan;
  const localDirty = slotSig(local.plan.slots) !== oldBase.planSig;
  // A plan changed here and not sent yet is NOT rebased onto the account's
  // newer plan: the base keeps the revision this browser last agreed with,
  // so the push is recognised as a conflict and the server keeps both
  // versions (the later change wins, the other goes to the history).
  const samePlan = !!pull.plan && slotSig(local.plan.slots) === slotSig(pull.plan.slots);
  if (pull.plan && (!localDirty || samePlan)) {
    base.planSig = slotSig(pull.plan.slots);
    base.planRev = Number.isSafeInteger(pull.plan.rev) ? pull.plan.rev : base.planRev;
    plan = { slots: cleanPlanSlots(pull.plan.slots), savedAt: pull.plan.saved_at || 0 };
  } else if (full && !pull.plan && !localDirty) {
    // a full pull without a plan: the account has none
    base.planSig = '';
    base.planRev = -1;
    plan = { slots: {}, savedAt: 0 };
  }

  const out = { plan, weeks, alts, items, favOrder: local.favOrder };
  const changed = new Set();
  if (slotSig(plan.slots) !== slotSig(local.plan.slots)) changed.add('plan');
  if (!sameWeeks(weeks, local.weeks) || !sameAlts(alts, local.alts)) changed.add('history');
  for (const area of ['fav', 'taste', 'pantry']) {
    if (!sameArea(items, local.items, area)) changed.add(area === 'fav' ? 'favs' : area);
  }
  return { base, local: out, changed };
}

const sameWeeks = (a, b) => a.size === b.size && [...a].every(([w, x]) => b.has(w) && slotSig(b.get(w).slots) === slotSig(x.slots));
const sameAlts = (a, b) => a.size === b.size && [...a.keys()].every(k => b.has(k));
function sameArea(a, b, area) {
  const pick = m => [...m].filter(([k]) => k.startsWith(area + SEP)).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
  return JSON.stringify(pick(a)) === JSON.stringify(pick(b));
}

/** The storage writes for a model: { key: text | null (remove) }, only for the areas listed. */
export function writesFor(model, areas) {
  const out = {};
  if (areas.has('plan')) {
    const sig = slotSig(model.plan.slots);
    out[PLAN_KEY] = sig ? JSON.stringify({ v: 1, savedAt: model.plan.savedAt || Date.now(), slots: model.plan.slots }) : null;
  }
  if (areas.has('history')) {
    const list = [...model.weeks].map(([week, x]) => ({ week, savedAt: x.savedAt || 0, slots: x.slots }))
      .concat([...model.alts.values()]);
    out[HISTORY_KEY] = list.length ? serializeHistory(list, HISTORY_SYNC_MAX) : null;
  }
  const area = a => [...model.items].filter(([k]) => k.startsWith(a + SEP)).map(([k, v]) => [splitKey(k)[1], v]);
  if (areas.has('favs')) {
    const favs = new Map(area('fav'));
    const order = [...(model.favOrder || []).filter(k => favs.has(k)), ...[...favs.keys()].filter(k => !(model.favOrder || []).includes(k))];
    const list = order.map(k => favFromVal(k, favs.get(k)));
    out[FAV_KEY] = list.length ? JSON.stringify(list) : null;
  }
  if (areas.has('taste')) {
    const t = { likes: [], dislikes: [] };
    for (const [id, v] of area('taste')) (v === 'dislike' ? t.dislikes : t.likes).push(id);
    out[TASTE_KEY] = t.likes.length || t.dislikes.length ? serializeTaste(t) : null;
  }
  if (areas.has('pantry')) {
    const keys = area('pantry').map(([k]) => k);
    const set = parsePantry(JSON.stringify(keys));
    out[PANTRY_KEY] = set.size ? serializePantry(set) : null;
  }
  return out;
}

/** The base that matches a model exactly (after an import, the browser IS the account). */
export function baseFromPull(user, pull) {
  const b = emptyBase(user);
  return applyPull(b, readLocal(() => null), { ...pull, full: true }).base;
}

// ── the import snapshot (Q1 step 1) ─────────────────────────────────────────
export function makeSnapshot(get, user, now = Date.now()) {
  const keys = {};
  for (const k of SYNCED_KEYS) keys[k] = get(k);
  return JSON.stringify({ v: 1, at: now, user, keys });
}
export function parseSnapshot(text) {
  const o = json(text);
  if (!isObj(o) || o.v !== 1 || !isObj(o.keys) || typeof o.user !== 'string') return null;
  const keys = {};
  for (const k of SYNCED_KEYS) keys[k] = typeof o.keys[k] === 'string' ? o.keys[k] : null;
  return { at: Number.isSafeInteger(o.at) ? o.at : 0, user: o.user, importId: typeof o.importId === 'string' ? o.importId : null, keys };
}

/** Import counts for the message: { items, weeks, plan, versions } → numbers. */
export function importSummary(counts) {
  const c = isObj(counts) ? counts : {};
  return { items: c.items | 0, weeks: c.weeks | 0, plan: c.plan === true, versions: c.versions | 0 };
}
