// api/_lib/proClients.js — NOT a route (Vercel ignores _lib/).
//
// V3 Pro: a professional's clients (plan phase F, packages F2–F5). Pure
// helpers for api/pro-clients.js: request validation (every action → one
// database function and its arguments), invitation tokens, and the mapping of
// database errors ('pc:<code>', raised by the V3-F3 functions) to HTTP
// answers. Who may do what is decided by the database and tested on real
// PostgreSQL in tests/account/pro-clients-db.test.mjs; this layer refuses
// malformed input early and never decides access on its own.
import { Invalid, text, newInviteToken, hashToken, TOKEN_RE } from './household.js';
import { isMondayIso } from '../../public/js/household-core.js';
import { CATEGORIES, TARGET_LIMITS, DIETS, INVITE_DAYS, mealsPayloadValid } from '../../public/js/pro-dash-core.js';

export { Invalid, hashToken, TOKEN_RE };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SLOT_RE = /^d[1-7][lc]$/;

const uuid = v => { if (typeof v !== 'string' || !UUID_RE.test(v)) throw new Invalid('invalid_field'); return v.toLowerCase(); };
const week = v => { if (!isMondayIso(v)) throw new Invalid('invalid_week'); return v; };
const int = (v, [lo, hi]) => { if (!Number.isInteger(v) || v < lo || v > hi) throw new Invalid('invalid_field'); return v; };
const bool = v => { if (typeof v !== 'boolean') throw new Invalid('invalid_field'); return v; };
function cats(v, { min = 0 } = {}) {
  if (!Array.isArray(v) || v.length < min || v.length > CATEGORIES.length) throw new Invalid('invalid_field');
  if (v.some(c => !CATEGORIES.includes(c)) || new Set(v).size !== v.length) throw new Invalid('invalid_field');
  return v.slice();
}

/**
 * Validate a POST body. Returns { fn, args, token? } for the database function
 * to call with the user's session, or throws Invalid. Unknown keys are refused.
 */
export function planAction(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Invalid('invalid_body');
  const { action } = body;
  const allow = keys => { for (const k of Object.keys(body)) if (k !== 'action' && !keys.includes(k)) throw new Invalid('unknown_field'); };
  switch (action) {
    // ── the professional ──
    case 'invite': {
      allow(['email', 'label', 'requested']);
      const email = text(body.email, 254, { required: true }).toLowerCase();
      if (!EMAIL_RE.test(email)) throw new Invalid('invalid_email');
      const t = newInviteToken();
      return { fn: 'pc_invite', args: { p_email: email, p_label: text(body.label, 60, { required: true }), p_requested: cats(body.requested, { min: 1 }), p_token_hash: t.hash, p_days: INVITE_DAYS }, token: t.token };
    }
    case 'revoke': allow(['id']); return { fn: 'pc_revoke', args: { p_link: uuid(body.id) } };
    case 'rename': allow(['id', 'label']); return { fn: 'pc_rename', args: { p_link: uuid(body.id), p_label: text(body.label, 60, { required: true }) } };
    case 'targets': {
      allow(['id', 'kcal', 'protein', 'rest_kcal', 'rest_protein']);
      const rest = body.rest_kcal !== undefined && body.rest_kcal !== null;
      if (rest !== (body.rest_protein !== undefined && body.rest_protein !== null)) throw new Invalid('invalid_field');
      return { fn: 'pc_set_targets', args: { p_link: uuid(body.id), p_kcal: int(body.kcal, TARGET_LIMITS.kcal), p_protein: int(body.protein, TARGET_LIMITS.protein),
        p_rest_kcal: rest ? int(body.rest_kcal, TARGET_LIMITS.kcal) : null, p_rest_protein: rest ? int(body.rest_protein, TARGET_LIMITS.protein) : null } };
    }
    case 'diets': {
      allow(['id', 'diets']);
      if (!Array.isArray(body.diets) || body.diets.some(d => !DIETS.includes(d))) throw new Invalid('invalid_field');
      return { fn: 'pc_set_diets', args: { p_link: uuid(body.id), p_diets: [...new Set(body.diets)] } };
    }
    case 'training': {
      allow(['id', 'days']);
      if (!Array.isArray(body.days) || body.days.length > 7) throw new Invalid('invalid_field');
      return { fn: 'pc_set_training', args: { p_link: uuid(body.id), p_days: [...new Set(body.days.map(d => int(d, [1, 7])))].sort() } };
    }
    case 'save_plan': {
      allow(['id', 'week', 'meals', 'day_types']);
      if (!mealsPayloadValid(body.meals)) throw new Invalid('invalid_field');
      const dt = body.day_types === undefined || body.day_types === null ? null : body.day_types;
      if (dt !== null && (typeof dt !== 'string' || !/^[TR]{7}$/.test(dt))) throw new Invalid('invalid_field');
      return { fn: 'pc_save_plan', args: { p_link: uuid(body.id), p_week: week(body.week), p_meals: body.meals, p_day_types: dt } };
    }
    case 'publish': allow(['id', 'week']); return { fn: 'pc_publish', args: { p_link: uuid(body.id), p_week: week(body.week) } };
    case 'end': allow(['id']); return { fn: 'pc_end', args: { p_link: uuid(body.id) } };
    // ── the client ──
    case 'accept':
      allow(['token', 'granted']);
      if (typeof body.token !== 'string' || !TOKEN_RE.test(body.token)) throw new Invalid('invite_unknown');
      return { fn: 'pc_accept', args: { p_token_hash: hashToken(body.token), p_granted: cats(body.granted) } };
    case 'consent':
      allow(['id', 'category', 'granted']);
      if (!CATEGORIES.includes(body.category)) throw new Invalid('invalid_field');
      return { fn: 'pc_consent', args: { p_link: uuid(body.id), p_category: body.category, p_granted: bool(body.granted) } };
    case 'mark': {
      allow(['id', 'week', 'slot', 'status', 'stars', 'recommend', 'note']);
      if (typeof body.slot !== 'string' || !SLOT_RE.test(body.slot)) throw new Invalid('invalid_field');
      if (!['cooked', 'skipped'].includes(body.status)) throw new Invalid('invalid_field');
      const stars = body.stars === undefined || body.stars === null ? null : int(body.stars, [1, 5]);
      const recommend = body.recommend === undefined || body.recommend === null ? null : bool(body.recommend);
      if (body.status === 'skipped' && (stars !== null || recommend !== null)) throw new Invalid('invalid_field');
      return { fn: 'pc_mark', args: { p_link: uuid(body.id), p_week: week(body.week), p_slot: body.slot, p_status: body.status, p_stars: stars, p_recommend: recommend, p_note: text(body.note, 280) } };
    }
    case 'unmark': {
      allow(['id', 'week', 'slot']);
      if (typeof body.slot !== 'string' || !SLOT_RE.test(body.slot)) throw new Invalid('invalid_field');
      return { fn: 'pc_unmark', args: { p_link: uuid(body.id), p_week: week(body.week), p_slot: body.slot } };
    }
    case 'leave': allow(['id']); return { fn: 'pc_leave', args: { p_link: uuid(body.id) } };
    default: throw new Invalid('invalid_action');
  }
}

/** A GET query → { fn, args } (home, one client, or the client's own page). */
export function planRead(query = {}) {
  const view = query.view;
  if (view === 'home') return { fn: 'pc_home', args: { p_week: week(query.week) } };
  if (view === 'client') return { fn: 'pc_client', args: { p_link: uuid(query.id), p_week: week(query.week) } };
  if (view === 'mine') return { fn: 'pc_mine', args: { p_week: week(query.week) } };
  // D-PRO-9: a professional whose Pro ended: until when it was paid, when the
  // suspended collaborations close, how many are suspended / closed (no client data)
  if (view === 'lapse') return { fn: 'pc_pro_lapse', args: {} };
  throw new Invalid('invalid_view');
}

// database error code → HTTP status (anything else: 500, message withheld)
const STATUS = {
  not_signed_in: 401,
  invalid_field: 400, invalid_week: 400, invalid_email: 400,
  not_pro: 403, pro_not_verified: 403, pro_inactive: 403, consent_missing: 403, category_not_allowed: 403, invite_other_email: 403, invite_self: 403,
  not_found: 404, invite_unknown: 404,
  invite_expired: 410, invite_used: 410,
  already_client: 409, link_closed: 409, too_many_clients: 409, too_many_pros: 409, plan_empty: 409, pro_unavailable: 409, too_early: 409, too_late: 409,
  // V3-CAT1: catalogue meals in a plan
  catalog_quantity: 400, catalog_off: 409, catalog_unknown: 409, catalog_old_version: 409, catalog_not_eligible: 409, catalog_refused: 409, catalog_diet: 409, catalog_allergen: 409, catalog_not_approved: 409, synthetic_not_allowed: 409,
};

/** A PostgREST / database error → { status, error } safe to show. */
export function mapDbError(err) {
  const msg = String(err?.message || '');
  const m = /pc:([a-z_]+)/.exec(msg);
  if (m && STATUS[m[1]]) return { status: STATUS[m[1]], error: m[1] };
  if (err?.code === '23505') return { status: 409, error: 'already_client' };   // two accepts racing
  if (err?.code === '23514' || err?.code === '22001' || err?.code === '22P02' || err?.code === '23502') return { status: 400, error: 'invalid_field' };
  return { status: 500, error: 'server' };
}
