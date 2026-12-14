// api/_lib/sync.js — NOT a route (Vercel ignores _lib/).
//
// V3-D3: checks the shape of a sync request before it reaches the database,
// and turns the database's 'sync:<code>' errors into HTTP answers. The rules
// themselves (who, Premium, conflicts, import, undo) live in the database:
// docs/autonomous/reports/staged/V3-D3/02-migration.sql. These checks only
// refuse obviously wrong input early and keep the payload small.

export class Invalid extends Error { constructor(code) { super(code); this.code = code; } }

export const MAX_ITEMS = 3000;
export const MAX_WEEKS = 600;
const SLOT_RE = /^d[1-7][lc]$/;
const WEEK_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KINDS = new Set(['fav', 'taste', 'pantry']);
const str = (v, max) => typeof v === 'string' && v.length >= 1 && v.length <= max;
const ms = v => Number.isSafeInteger(v) && v >= 0;

/** A plan's slots: only the planner's slot ids, each { en?, raw?, recipeId? }. */
export function cleanSlots(slots, code) {
  if (!slots || typeof slots !== 'object' || Array.isArray(slots)) throw new Invalid(code);
  const out = {};
  for (const [id, s] of Object.entries(slots)) {
    if (!SLOT_RE.test(id) || !s || typeof s !== 'object' || Array.isArray(s)) throw new Invalid(code);
    const o = {};
    for (const [k, v] of Object.entries(s)) {
      if (k === 'en' || k === 'raw') { if (!str(v, 160)) throw new Invalid(code); o[k] = v; }
      else if (k === 'recipeId') {
        if (!((typeof v === 'number' && Number.isSafeInteger(v)) || str(v, 64))) throw new Invalid(code);
        o[k] = v;
      } else throw new Invalid(code);
    }
    if (!Object.keys(o).length) throw new Invalid(code);
    out[id] = o;
  }
  return out;
}

export function isMonday(w) {
  if (typeof w !== 'string' || !WEEK_RE.test(w)) return false;
  const d = new Date(w + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === w && d.getUTCDay() === 1;
}

/** POST body → the database call to make. Throws Invalid(<code>) for bad input. */
export function planRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Invalid('invalid_body');
  const only = keys => { for (const k of Object.keys(body)) if (!keys.includes(k)) throw new Invalid('unknown_field'); };
  if (body.action === 'undo_import') {
    only(['action', 'id']);
    if (typeof body.id !== 'string' || !UUID_RE.test(body.id)) throw new Invalid('invalid_id');
    return { fn: 'sync_undo_import', args: { p_id: body.id.toLowerCase() } };
  }
  if (body.action !== 'push') throw new Invalid('unknown_action');
  only(['action', 'plan', 'items', 'weeks', 'import']);
  const items = body.items ?? [];
  const weeks = body.weeks ?? [];
  if (!Array.isArray(items) || items.length > MAX_ITEMS) throw new Invalid('invalid_items');
  if (!Array.isArray(weeks) || weeks.length > MAX_WEEKS) throw new Invalid('invalid_weeks');
  if (body.import !== undefined && typeof body.import !== 'boolean') throw new Invalid('invalid_body');
  const p_items = items.map(it => {
    if (!it || typeof it !== 'object' || Array.isArray(it)) throw new Invalid('invalid_items');
    for (const k of Object.keys(it)) if (!['k', 'i', 'v', 'on'].includes(k)) throw new Invalid('invalid_items');
    if (!KINDS.has(it.k) || !str(it.i, 160)) throw new Invalid('invalid_items');
    if (it.v !== undefined && it.v !== null && !str(it.v, 400)) throw new Invalid('invalid_items');
    if (it.on !== undefined && typeof it.on !== 'boolean') throw new Invalid('invalid_items');
    const on = it.on !== false;
    if (it.k === 'taste' && on && it.v !== 'like' && it.v !== 'dislike') throw new Invalid('invalid_items');
    return { k: it.k, i: it.i, v: it.v ?? null, on };
  });
  const p_weeks = weeks.map(w => {
    if (!w || typeof w !== 'object' || Array.isArray(w) || !isMonday(w.w) || !ms(w.s)) throw new Invalid('invalid_weeks');
    for (const k of Object.keys(w)) if (!['w', 'slots', 's'].includes(k)) throw new Invalid('invalid_weeks');
    const slots = cleanSlots(w.slots, 'invalid_weeks');
    if (!Object.keys(slots).length) throw new Invalid('invalid_weeks');
    return { w: w.w, slots, s: w.s };
  });
  let p_plan = null;
  if (body.plan !== undefined && body.plan !== null) {
    const p = body.plan;
    if (typeof p !== 'object' || Array.isArray(p) || !ms(p.s)) throw new Invalid('invalid_plan');
    for (const k of Object.keys(p)) if (!['slots', 's', 'base'].includes(k)) throw new Invalid('invalid_plan');
    if (p.base !== undefined && !(Number.isSafeInteger(p.base) && p.base >= -1)) throw new Invalid('invalid_plan');
    p_plan = { slots: cleanSlots(p.slots, 'invalid_plan'), s: p.s, base: p.base ?? -1 };
  }
  if (!p_plan && !p_items.length && !p_weeks.length) throw new Invalid('empty');
  return { fn: 'sync_push', args: { p_plan, p_items, p_weeks, p_import: body.import === true } };
}

const STATUS = {
  not_signed_in: 401, premium_needed: 403, not_found: 404, already_undone: 409, expired: 410,
  invalid_items: 400, invalid_weeks: 400, invalid_plan: 400,
};

export function mapDbError(err) {
  const msg = String(err?.message || '');
  const m = /sync:([a-z_]+)/.exec(msg);
  if (m && STATUS[m[1]]) return { status: STATUS[m[1]], error: m[1] };
  if (err?.code === 'PGRST301' || /JWT/i.test(msg)) return { status: 401, error: 'invalid_session' };
  if (err?.code === '23514' || err?.code === '22001' || err?.code === '22P02' || err?.code === '23502') return { status: 400, error: 'invalid_field' };
  return { status: 500, error: 'server' };
}
