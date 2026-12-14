// api/_lib/household.js — NOT a route (Vercel ignores _lib/).
//
// V3 household (plan phase E, spec V3 §1.3 stage 3a). Pure helpers for
// api/household.js: request validation (every action → one database function
// and its arguments), invitation tokens, and the mapping of database errors
// ('hh:<code>', raised by the V3-E1 functions) to HTTP answers. The rules
// themselves (who may do what) live in the database and are tested on real
// PostgreSQL in tests/account/household-db.test.mjs; this layer refuses
// malformed input early and never decides access on its own.
import crypto from 'node:crypto';
import { isMondayIso, voteClosesAt, MAX_CHILDREN, INVITE_DAYS, SLOT_IDS } from '../../public/js/household-core.js';

export class Invalid extends Error { constructor(code) { super(code); this.code = code; } }

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;

/** Clean one-line text: trimmed, inner spaces collapsed, no markup characters. */
export function text(v, max, { required = false } = {}) {
  if (v === undefined || v === null || v === '') { if (required) throw new Invalid('missing_field'); return null; }
  if (typeof v !== 'string') throw new Invalid('invalid_field');
  const s = v.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!s) { if (required) throw new Invalid('missing_field'); return null; }
  // eslint-disable-next-line no-control-regex
  if (s.length > max || /[<>\u0000-\u001f\u007f]/.test(s)) throw new Invalid('invalid_field');
  return s;
}
const int = (v, min, max) => { if (!Number.isInteger(v) || v < min || v > max) throw new Invalid('invalid_field'); return v; };
const bool = v => { if (typeof v !== 'boolean') throw new Invalid('invalid_field'); return v; };
const uuid = v => { if (typeof v !== 'string' || !UUID_RE.test(v)) throw new Invalid('invalid_field'); return v.toLowerCase(); };
const week = v => { if (!isMondayIso(v)) throw new Invalid('invalid_week'); return v; };
const slot = v => { if (!SLOT_IDS.includes(v)) throw new Invalid('invalid_field'); return v; };
const ref = v => text(v, 64, { required: true });
const id = v => { if (!Number.isSafeInteger(v) || v < 1) throw new Invalid('invalid_field'); return v; };

/** A new invitation secret (for the link) and the hash the database keeps. */
export function newInviteToken() {
  const token = crypto.randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}
export const hashToken = token => crypto.createHash('sha256').update(String(token)).digest('hex');

/**
 * Validate a POST body. Returns { fn, args, write, token? } for the database
 * function to call (with the user's session), or throws Invalid.
 * Unknown keys are refused (no silent writes).
 */
export function planAction(body, now = new Date()) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Invalid('invalid_body');
  const { action } = body;
  const allow = keys => { for (const k of Object.keys(body)) if (k !== 'action' && k !== 'view_week' && !keys.includes(k)) throw new Invalid('unknown_field'); };
  switch (action) {
    case 'create':
      allow(['name', 'display_name', 'children']);
      return { fn: 'hh_create', args: { p_name: text(body.name, 60, { required: true }), p_display_name: text(body.display_name, 40, { required: true }), p_children: int(body.children ?? 0, 0, MAX_CHILDREN) } };
    case 'update':
      allow(['name', 'children']);
      if (body.name === undefined && body.children === undefined) throw new Invalid('missing_field');
      return { fn: 'hh_update', args: { p_name: body.name === undefined ? null : text(body.name, 60, { required: true }), p_children: body.children === undefined ? null : int(body.children, 0, MAX_CHILDREN) } };
    case 'rename_me':
      allow(['display_name']);
      return { fn: 'hh_rename_me', args: { p_display_name: text(body.display_name, 40, { required: true }) } };
    case 'invite': {
      allow(['email']);
      let email = null;
      if (body.email !== undefined && body.email !== null && body.email !== '') {
        email = text(body.email, 254, { required: true }).toLowerCase();
        if (!EMAIL_RE.test(email)) throw new Invalid('invalid_email');
      }
      const t = newInviteToken();
      return { fn: 'hh_invite', args: { p_email: email, p_token_hash: t.hash, p_days: INVITE_DAYS }, token: t.token };
    }
    case 'revoke': allow(['id']); return { fn: 'hh_revoke', args: { p_invite: uuid(body.id) } };
    case 'accept':
      allow(['token', 'display_name']);
      if (typeof body.token !== 'string' || !TOKEN_RE.test(body.token)) throw new Invalid('invite_unknown');
      return { fn: 'hh_accept', args: { p_token_hash: hashToken(body.token), p_display_name: text(body.display_name, 40, { required: true }) } };
    case 'leave': allow([]); return { fn: 'hh_leave', args: {} };
    case 'remove': allow(['user_id']); return { fn: 'hh_remove', args: { p_user: uuid(body.user_id) } };
    case 'set_role':
      allow(['user_id', 'role']);
      if (!['admin', 'member'].includes(body.role)) throw new Invalid('invalid_field');
      return { fn: 'hh_set_role', args: { p_user: uuid(body.user_id), p_role: body.role } };
    case 'set_plan': {
      allow(['week', 'slots']);
      const s = body.slots;
      if (!s || typeof s !== 'object' || Array.isArray(s)) throw new Invalid('invalid_field');
      const out = {};
      for (const [k, v] of Object.entries(s)) {
        slot(k);
        if (v === null) { out[k] = null; continue; }
        if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Invalid('invalid_field');
        for (const key of Object.keys(v)) if (!['ref', 'label'].includes(key)) throw new Invalid('unknown_field');
        const r = v.ref === undefined || v.ref === null ? null : ref(String(v.ref));
        const l = text(v.label, 120);
        if (!r && !l) throw new Invalid('invalid_field');
        out[k] = { ref: r, label: l };
      }
      return { fn: 'hh_set_plan', args: { p_week: week(body.week), p_slots: out } };
    }
    case 'set_cook':
      allow(['week', 'slot', 'user_id']);
      return { fn: 'hh_set_cook', args: { p_week: week(body.week), p_slot: slot(body.slot), p_user: body.user_id === null ? null : uuid(body.user_id) } };
    case 'set_present':
      allow(['week', 'slot', 'user_id', 'present']);
      return { fn: 'hh_set_present', args: { p_week: week(body.week), p_slot: slot(body.slot), p_user: uuid(body.user_id), p_present: bool(body.present) } };
    case 'list_add':
      allow(['label', 'qty', 'aisle']);
      return { fn: 'hh_list_add', args: { p_label: text(body.label, 80, { required: true }), p_qty: text(body.qty, 40), p_aisle: text(body.aisle, 40) } };
    case 'list_check': allow(['id', 'checked']); return { fn: 'hh_list_check', args: { p_id: id(body.id), p_checked: bool(body.checked) } };
    case 'list_remove': allow(['id']); return { fn: 'hh_list_remove', args: { p_id: id(body.id) } };
    case 'list_clear': allow([]); return { fn: 'hh_list_clear_checked', args: {} };
    case 'list_from_plan': {
      allow(['items']);
      if (!Array.isArray(body.items) || body.items.length > 200) throw new Invalid('invalid_field');
      const items = body.items.map(it => {
        if (!it || typeof it !== 'object' || Array.isArray(it)) throw new Invalid('invalid_field');
        for (const key of Object.keys(it)) if (!['label', 'qty', 'aisle'].includes(key)) throw new Invalid('unknown_field');
        return { label: text(it.label, 80, { required: true }), qty: text(it.qty, 40), aisle: text(it.aisle, 40) };
      });
      return { fn: 'hh_list_from_plan', args: { p_items: items } };
    }
    case 'poll_start': {
      allow(['week', 'candidates']);
      const w = week(body.week);
      const c = body.candidates;
      if (!Array.isArray(c) || c.length < 2 || c.length > 5) throw new Invalid('invalid_field');
      const refs = c.map(x => { if (!x || typeof x !== 'object') throw new Invalid('invalid_field'); return ref(String(x.ref ?? '')); });
      if (new Set(refs).size !== refs.length) throw new Invalid('invalid_field');
      const labels = c.map(x => text(x.label, 120, { required: true }));
      const closes = voteClosesAt(w);
      if (closes <= now.getTime()) throw new Invalid('invalid_week');
      return { fn: 'hh_poll_start', args: { p_week: w, p_candidates: refs, p_labels: labels, p_closes_at: new Date(closes).toISOString() } };
    }
    case 'vote': allow(['week', 'choice']); return { fn: 'hh_vote', args: { p_week: week(body.week), p_choice: ref(body.choice) } };
    case 'poll_close': allow(['week']); return { fn: 'hh_poll_close', args: { p_week: week(body.week) } };
    default: throw new Invalid('invalid_action');
  }
}

// database error code → HTTP status (anything else: 500, message withheld)
const STATUS = {
  not_signed_in: 401,
  invalid_field: 400, invalid_week: 400, invalid_email: 400,
  admin_only: 403, premium_needed: 403, invite_other_email: 403,
  no_household: 404, not_found: 404, invite_unknown: 404,
  invite_expired: 410, invite_used: 410, invite_revoked: 410,
  already_in_household: 409, already_member: 409, last_admin: 409, use_leave: 409, poll_exists: 409,
  poll_closed: 409, list_full: 409, household_full: 409, too_many_invites: 409,
};

/** A PostgREST / database error → { status, error } safe to show. */
export function mapDbError(err) {
  const msg = String(err?.message || '');
  const m = /hh:([a-z_]+)/.exec(msg);
  if (m && STATUS[m[1]]) return { status: STATUS[m[1]], error: m[1] };
  // two clicks racing (create twice, two invitations accepted at once): the unique key on the member
  if (err?.code === '23505') return { status: 409, error: 'already_in_household' };
  if (err?.code === '23514' || err?.code === '22001' || err?.code === '22P02' || err?.code === '23502') return { status: 400, error: 'invalid_field' };
  return { status: 500, error: 'server' };
}
