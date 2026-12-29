// api/_lib/proCatalog.js — NOT a route (Vercel ignores _lib/).
//
// V3-CAT1: the professional catalogue. Pure helpers for api/pro-catalog.js: a
// request → one database function and its arguments, and database errors → safe
// HTTP answers. Who may see, use, approve or publish what is decided by the
// database (docs/autonomous/reports/staged/V3-CAT1), never here.
import { Invalid, text } from './household.js';
import { isMondayIso } from '../../public/js/household-core.js';
import { KINDS, STATUSES, FILTER_NUTRIENTS, DECISION_KINDS, OUTCOMES, CHECKS, REVOKE_REASONS, MAX_COMPONENTS, ID_RE, REF_RE, GROUPS, FORMS, ALLERGENS, SOURCE_TYPES, MEASURES, KITCHEN_KINDS, NUTRIENTS, GOAL_NUTRIENTS, norm } from '../../public/js/pro-catalog-core.js';
import { CAT_LANGS } from '../../public/js/pro-catalog-strings.js';
import { mapDbError as mapProError } from './proClients.js';

export { Invalid };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HASH_RE = /^[0-9a-f]{64}$/;
const bad = (code = 'invalid_field') => { throw new Invalid(code); };
const uuid = v => (typeof v === 'string' && UUID_RE.test(v) ? v.toLowerCase() : bad());
const week = v => (isMondayIso(v) ? v : bad('invalid_week'));
const id = v => (typeof v === 'string' && ID_RE.test(v) ? v : bad());
const hash = v => (typeof v === 'string' && HASH_RE.test(v) ? v : bad());
const posInt = v => (Number.isInteger(v) && v > 0 && v < 1e9 ? v : bad());
const oneOf = (v, list) => (list.includes(v) ? v : bad());
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const only = (o, keys) => { for (const k of Object.keys(o)) if (!keys.includes(k)) bad('unknown_field'); };

export function planRead(q = {}) {
  switch (q.view) {
    case 'me': return { fn: 'pc_cat_me', args: {} };
    case 'search': {
      const f = {};
      const words = norm(String(q.q ?? '').slice(0, 100));
      if (words) f.q = words;
      if (q.kind) f.kind = oneOf(q.kind, KINDS);
      if (q.category) f.category = /^[a-z_]{2,40}$/.test(q.category) ? q.category : bad();
      if (q.status) f.status = oneOf(q.status, STATUSES);
      if (q.nutrient) {
        f.nutrient = oneOf(q.nutrient, FILTER_NUTRIENTS); f.op = oneOf(q.op, ['min', 'max']);
        if (!/^\d{1,5}([.,]\d{1,3})?$/.test(String(q.value ?? ''))) bad();
        f.value = Number(String(q.value).replace(',', '.'));
      }
      if (q.group) f.group = oneOf(q.group, GROUPS);
      if (q.form) f.form = oneOf(q.form, FORMS);
      if (q.own !== undefined) f.own = q.own === '1' ? true : bad();
      if (q.offset !== undefined) f.offset = /^\d{1,6}$/.test(q.offset) ? Number(q.offset) : bad();
      return { fn: 'pc_cat_search', args: { p_filter: f } };
    }
    case 'item': return { fn: 'pc_cat_item', args: { p_id: id(q.id), p_version: q.version === undefined ? null : posInt(Number(q.version)) } };
    case 'plan': return { fn: 'pc_cat_plan', args: { p_link: uuid(q.id), p_week: week(q.week) } };
    case 'kitchen': return { fn: 'pc_cat_kitchen', args: { p_filter: q.kind ? { kind: oneOf(q.kind, KITCHEN_KINDS) } : {} } };
    case 'history': return { fn: 'pc_cat_kitchen_history', args: { p_id: uuid(q.id) } };
    case 'goals': return { fn: 'pc_cat_goals', args: { p_link: uuid(q.id) } };
    case 'queue': return { fn: 'pc_cat_queue', args: {} };
    case 'review': return { fn: 'pc_cat_review', args: { p_id: id(q.id) } };
    case 'people': return { fn: 'pc_cat_people', args: {} };
    case 'journal': return { fn: 'pc_cat_journal', args: {} };
    default: return bad('invalid_view');
  }
}

const what = b => ({ p_id: id(b.id), p_version: posInt(b.version), p_hash: hash(b.hash) });
const numOrNull = v => (v === null || v === undefined ? null : typeof v === 'number' && Number.isFinite(v) ? v : bad());
const parts = list => {
  if (!Array.isArray(list) || !list.length || list.length > MAX_COMPONENTS) bad();
  return list.map(x => { if (!isObj(x)) bad(); only(x, ['ref', 'qty']); if (typeof x.ref !== 'string' || !REF_RE.test(x.ref) || typeof x.qty !== 'number' || !Number.isFinite(x.qty)) bad(); return { ref: x.ref, qty: x.qty }; });
};
const plain = (v, max, o) => { const t = text(v, max, o); if (/[<>]/.test(t ?? '')) bad(); return t; };
const list = (v, known) => { if (v === undefined || v === null) return []; if (!Array.isArray(v) || v.some(x => !known.includes(x))) bad(); return [...new Set(v)]; };
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]+$/;
const ADMIN = {
  name_registrar: ['email'], remove_registrar: ['id', 'reason'], confirm: ['of'], suspend: ['id', 'past', 'reason'], bar: ['id', 'reason'],
  register: ['email', 'role', 'languages', 'method', 'identity_hash', 'registry_hash', 'valid_until', 'full_name', 'profession', 'registry_body', 'registry_number'],
};

export function planAction(b) {
  if (!isObj(b)) bad('invalid_body');
  switch (b.action) {
    case 'put': {
      only(b, ['action', 'id', 'week', 'slot', 'label', 'items']);
      if (typeof b.slot !== 'string' || !/^d[1-7][lc]$/.test(b.slot)) bad();
      const label = text(b.label, 120, { required: true });
      if (/[<>]/.test(label)) bad();
      const items = parts(b.items);
      return { fn: 'pc_cat_put', args: { p_link: uuid(b.id), p_week: week(b.week), p_slot: b.slot, p_label: label, p_items: items } };
    }
    case 'kitchen_save': {
      only(b, ['action', 'id', 'base', 'kind', 'name', 'link', 'content']);
      const kind = oneOf(b.kind, KITCHEN_KINDS), c = b.content;
      if (!isObj(c)) bad();
      only(c, ['items', 'servings', 'steps', 'note', 'lang']);
      const content = { items: parts(c.items), lang: oneOf(c.lang, CAT_LANGS) };
      if (kind === 'recipe') {
        content.servings = Number.isInteger(c.servings) ? c.servings : bad('kitchen_servings');
        if (c.steps !== undefined && (!Array.isArray(c.steps) || c.steps.length > 20)) bad();
        content.steps = (c.steps || []).map(s => plain(s, 600, { required: true }));
      }
      if (c.note) content.note = plain(c.note, 600);
      return { fn: 'pc_cat_kitchen_save', args: { p_id: b.id ? uuid(b.id) : null, p_base: b.id ? posInt(b.base) : null, p_kind: kind, p_name: plain(b.name, 120, { required: true }), p_link: b.link ? uuid(b.link) : null, p_content: content } };
    }
    case 'kitchen_archive': only(b, ['action', 'id', 'on']); return { fn: 'pc_cat_kitchen_archive', args: { p_id: uuid(b.id), p_on: typeof b.on === 'boolean' ? b.on : bad() } };
    case 'own_archive': only(b, ['action', 'id', 'on']); return { fn: 'pc_cat_own_archive', args: { p_id: id(b.id), p_on: typeof b.on === 'boolean' ? b.on : bad() } };
    case 'own_save': {
      only(b, ['action', 'id', 'base', 'data']);
      const d = b.data;
      if (!isObj(d) || !isObj(d.facts) || !isObj(d.source) || !isObj(d.allergens ?? {})) bad();
      only(d, ['name', 'lang', 'group', 'brand', 'category', 'form', 'facts', 'allergens', 'diets', 'measure', 'source']);
      only(d.facts, NUTRIENTS); only(d.source, ['type', 'text', 'date', 'url']); only(d.allergens ?? {}, ['contains', 'to_confirm', 'may_contain']);
      const name = plain(d.name, 120, { required: true }), brand = plain(d.brand, 80), a = d.allergens ?? {};
      if (d.measure) { if (!isObj(d.measure)) bad(); only(d.measure, ['key', 'grams']); oneOf(d.measure.key, MEASURES); if (numOrNull(d.measure.grams) === null) bad(); }
      return { fn: 'pc_cat_own_save', args: { p_id: b.id ? id(b.id) : null, p_base: b.id ? posInt(b.base) : null, p: {
        name, lang: oneOf(d.lang, CAT_LANGS), group: oneOf(d.group, GROUPS), brand, form: oneOf(d.form, FORMS), category: /^[a-z_]{2,40}$/.test(d.category ?? '') ? d.category : bad(),
        facts: Object.fromEntries(NUTRIENTS.map(k => [k, numOrNull(d.facts[k])])), diets: list(d.diets, ['vegan', 'vegetarian']), measure: d.measure ? { key: d.measure.key, grams: d.measure.grams } : null,
        allergens: { contains: list(a.contains, ALLERGENS), to_confirm: list(a.to_confirm, ALLERGENS), may_contain: list(a.may_contain, ALLERGENS) },
        source: { type: SOURCE_TYPES.includes(d.source.type) ? d.source.type : bad('own_source'), text: plain(d.source.text, 300) ?? '', date: String(d.source.date ?? '').slice(0, 10), url: plain(d.source.url, 300) ?? '' },
        search: norm(`${name} ${brand ?? ''}`) } } };
    }
    case 'goals_set': {
      only(b, ['action', 'id', 'goals', 'avoid']);
      if (!isObj(b.goals)) bad();
      only(b.goals, GOAL_NUTRIENTS);
      const goals = {};
      for (const [k, g] of Object.entries(b.goals)) { if (!isObj(g)) bad(); only(g, ['min', 'max']); goals[k] = { min: numOrNull(g.min), max: numOrNull(g.max) }; }
      return { fn: 'pc_cat_goals_set', args: { p_link: uuid(b.id), p_goals: goals, p_avoid: list(b.avoid, ALLERGENS) } };
    }
    case 'request': only(b, ['action', 'id', 'version', 'hash', 'note']); return { fn: 'pc_cat_request', args: { ...what(b), p_note: text(b.note, 1000) } };
    case 'note': only(b, ['action', 'id', 'version', 'hash', 'body']); return { fn: 'pc_cat_note', args: { ...what(b), p_body: text(b.body, 1000, { required: true }) } };
    case 'decide': {
      only(b, ['action', 'id', 'version', 'hash', 'kind', 'outcome', 'checks', 'note']);
      const kind = oneOf(b.kind, DECISION_KINDS);
      if (!isObj(b.checks)) bad();
      only(b.checks, [...CHECKS[kind], ...(kind === 'kitchen_report' ? ['final_grams'] : [])]);
      if (CHECKS[kind].some(k => b.checks[k] !== undefined && typeof b.checks[k] !== 'boolean')) bad();
      const w = b.checks.final_grams;
      if (w !== undefined && (!Array.isArray(w) || w.length > 5 || w.some(x => typeof x !== 'number' || !Number.isFinite(x)))) bad();
      return { fn: 'pc_cat_decide', args: { ...what(b), p_kind: kind, p_outcome: oneOf(b.outcome, OUTCOMES), p_checks: b.checks, p_note: text(b.note, 1000) } };
    }
    case 'revoke': only(b, ['action', 'seq', 'reason']); return { fn: 'pc_cat_revoke', args: { p_seq: posInt(b.seq), p_reason: oneOf(b.reason, REVOKE_REASONS) } };
    case 'admin': {
      only(b, ['action', 'do', 'data']);
      const keys = Object.hasOwn(ADMIN, String(b.do)) ? ADMIN[b.do] : bad();
      if (!isObj(b.data)) bad();
      only(b.data, keys);
      const d = {};
      for (const [k, v] of Object.entries(b.data)) {
        if (v === null || v === undefined || v === '') continue;
        if (k === 'of') d[k] = posInt(v);
        else { d[k] = text(v, 254, { required: true }); if (/[<>]/.test(d[k])) bad(); }
      }
      if (keys.includes('email') && !EMAIL_RE.test(d.email ?? '')) bad('invalid_email');
      if (d.reason !== undefined) oneOf(d.reason, REVOKE_REASONS);
      return { fn: 'pc_cat_admin', args: { p_action: b.do, p: d } };
    }
    default: return bad('invalid_action');
  }
}

const STATUS = {
  verifier_required: 403, synthetic_mismatch: 403,
  reason_required: 400, checks_missing: 400, kitchen_weights: 400, missing_field: 400,
  own_not_reviewed_by_author: 403, consent_renew: 409, kitchen_changed: 409, kitchen_full: 409,
  kitchen_servings: 400, own_source: 400, own_values: 400, goals_range: 400,
  account_unknown: 404,
  catalog_changed: 409, catalog_not_validated: 409, languages_missing: 409, gates_missing: 409, already_requested: 409, catalog_version_conflict: 409,
};
export function mapDbError(err) {
  const code = /pc:([a-z_]+)/.exec(String(err?.message || ''))?.[1];
  if (code === 'catalog_off') return { status: 404, error: 'not_enabled' };
  if (code && STATUS[code]) return { status: STATUS[code], error: code };
  // refusals of the approval journal itself (its texts are not shown)
  if (!code && err?.code === '42501') return { status: 403, error: 'not_allowed' };
  if (!code && (err?.code === '22023' || err?.code === '22007' || err?.code === '22008')) return { status: 400, error: 'invalid_field' };
  return mapProError(err);
}
