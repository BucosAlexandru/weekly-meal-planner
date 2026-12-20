// api/_lib/proOccupations.js — NOT a route (Vercel ignores _lib/).
//
// Pro V3 extended (docs/ai/PRO_V3_EXTENDED_SPEC.md §3): a professional's
// occupations, the evidence for each, and what they may do. Shared by
// api/pro-occupations.js (the professional), api/admin-pro.js (the owner),
// api/account.js and api/pro-checkout.js. The database (V3-P2) decides: every
// rule here is either input validation or a friendlier, earlier refusal.
//
// The tables give nothing to signed-in users, so they are read and written with
// the service key, ALWAYS filtered on the user id of the verified session.
import { text, Invalid } from './household.js';

export { Invalid };
export const MAX_OCCUPATIONS = 5;        // also enforced by the database
export const MAX_OCCUPATION_ROWS = 15;   // with the refused ones, which can never be deleted
export const MAX_CREDENTIALS = 6;        // per occupation, not yet decided
export const MAX_CREDENTIAL_ROWS = 60;   // per occupation, with the decided ones (kept for good)
/** Decided evidence and refused occupations stay for good, so they must not use up the room for new ones. */
export const openCredentials = o => o.credentials.filter(c => c.status === 'pending').length;
export const roomForOccupation = list => list.length < MAX_OCCUPATION_ROWS && list.filter(o => o.status !== 'rejected').length < MAX_OCCUPATIONS;
export const CREDENTIAL_KINDS = ['registration', 'degree', 'certificate', 'licence', 'other'];
export const PRACTICE_RIGHTS = ['not_applicable', 'confirmed', 'document_only'];
export const REFUSE_RIGHTS = ['unchecked', 'not_found'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CODE_RE = /^[a-z][a-z0-9_]{2,40}$/;

export const unavailable = label => Object.assign(new Error(`${label} failed`), { status: 503 });
export const uuid = v => { if (typeof v !== 'string' || !UUID_RE.test(v)) throw new Invalid('invalid_field'); return v.toLowerCase(); };
export const isoDay = v => {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Invalid('invalid_field');
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v || d.getUTCFullYear() < 1950 || d.getUTCFullYear() > 2100) throw new Invalid('invalid_field');
  return v;
};
export const onlyKeys = (o, keys) => {
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Invalid('invalid_field');
  for (const k of Object.keys(o)) if (!keys.includes(k)) throw new Invalid('unknown_field');
};

/** The tiers the administrator may grant under a catalog ceiling ('clinical' is never granted). */
export function tiersFor(maxTier) {
  if (maxTier === 'sport') return ['general', 'sport'];
  if (maxTier === 'nutrition' || maxTier === 'clinical') return ['general', 'nutrition'];
  return maxTier === 'general' ? ['general'] : [];
}

/**
 * The single `profession` of V3-C1, kept for its rules (a dietitian's number).
 * Never shown when occupations exist; anything outside the three is 'other',
 * so nobody is stored under a title they did not declare.
 */
export function professionFor(occupations, catalog) {
  const codes = occupations.map(o => o.occupation);
  if (codes.includes('dietitian')) return 'dietitian';
  if (codes.includes('nutritionist')) return 'nutritionist';
  const domain = new Map(catalog.map(c => [c.code, c.domain]));
  return codes.some(c => ['fitness', 'sport'].includes(domain.get(c))) ? 'trainer' : 'other';
}

const read = async (q, label) => { const { data, error } = await q; if (error) throw unavailable(label); return data || []; };

/** The catalog: everything (for checks) and what a professional may choose today. */
export async function loadCatalog(svc) {
  const [occupations, specializations, countries] = await Promise.all([
    read(svc.from('pro_occupation_catalog').select('code, domain, title_kind, max_tier, in_pilot, active').order('code'), 'occupation catalog'),
    read(svc.from('pro_specialization_catalog').select('code, applies_to, requires_tier, enabled').order('code'), 'specialization catalog'),
    read(svc.from('pro_practice_countries').select('country').order('country'), 'practice countries'),
  ]);
  return { occupations, specializations, countries: countries.map(c => c.country) };
}
export const specOpen = s => !!s.enabled && !s.requires_tier;
export function publicCatalog(cat) {
  return {
    occupations: cat.occupations.filter(o => o.active && o.in_pilot).map(({ code, domain, title_kind, max_tier }) => ({ code, domain, title_kind, max_tier: max_tier === 'clinical' ? 'nutrition' : max_tier })),
    specializations: cat.specializations.filter(specOpen).map(({ code, applies_to }) => ({ code, applies_to })),
    countries: cat.countries,
  };
}

/** One declared occupation from a request, checked against the open catalog. */
export function checkDeclaration(item, cat) {
  onlyKeys(item, ['occupation', 'country', 'specializations', 'other_sport']);
  if (typeof item.occupation !== 'string' || !CODE_RE.test(item.occupation)) throw new Invalid('invalid_field');
  const occ = cat.occupations.find(o => o.code === item.occupation);
  if (!occ || !occ.active) throw new Invalid('unknown_occupation');
  if (!occ.in_pilot) throw new Invalid('not_in_pilot');
  if (typeof item.country !== 'string' || !/^[A-Z]{2}$/.test(item.country)) throw new Invalid('invalid_field');
  if (!cat.countries.includes(item.country)) throw new Invalid('country_not_open');
  return { occupation: occ.code, practice_country: item.country, ...checkSpecs(item, occ.code, cat) };
}
export function checkSpecs(item, code, cat) {
  const list = item.specializations ?? [];
  if (!Array.isArray(list) || list.length > 10 || new Set(list).size !== list.length) throw new Invalid('invalid_field');
  for (const s of list) {
    const c = cat.specializations.find(x => x.code === s);
    if (!c || !c.applies_to.includes(code)) throw new Invalid('invalid_specialization');
    if (!specOpen(c)) throw new Invalid('specialization_blocked');
  }
  const other = text(item.other_sport, 60);
  if (other && !list.includes('other_sport')) throw new Invalid('invalid_field');
  if (list.includes('other_sport') && (!other || other.length < 2)) throw new Invalid('other_sport_required');
  return { specializations: list.slice().sort(), other_sport: other };
}

/** A credential from a request (the document's ownership is checked by the database). */
export function checkCredential(c, today) {
  onlyKeys(c, ['action', 'id', 'kind', 'issuer', 'credential_no', 'issued_on', 'valid_until', 'document_id']);
  if (!CREDENTIAL_KINDS.includes(c.kind)) throw new Invalid('invalid_field');
  const issuer = text(c.issuer, 160, { required: true });
  if (issuer.length < 2) throw new Invalid('invalid_field');
  const credential_no = text(c.credential_no, 60);
  if (c.kind === 'registration' && !credential_no) throw new Invalid('credential_no_required');
  const issued_on = isoDay(c.issued_on); const valid_until = isoDay(c.valid_until);
  if (issued_on && issued_on > today) throw new Invalid('invalid_dates');
  if (valid_until && issued_on && valid_until < issued_on) throw new Invalid('invalid_dates');
  if (valid_until && valid_until <= today) throw new Invalid('evidence_expired');
  if (!Number.isSafeInteger(c.document_id) || c.document_id < 1) throw new Invalid('document_required');
  return { kind: c.kind, issuer, credential_no, issued_on, valid_until, document_id: c.document_id };
}

const OCC_FIELDS = 'id, user_id, occupation, specializations, other_sport, practice_country, status, granted_tier, practice_right, register_name, register_no, register_url, register_checked_at, reason, verified_by, verified_at, reverify_by, created_at, updated_at';
const CRED_FIELDS = 'id, occupation_id, kind, issuer, credential_no, issued_on, valid_until, document_id, status, checked_at, created_at';
/** Every occupation of these users, with its evidence. */
export async function loadOccupations(svc, userIds) {
  if (!userIds.length) return [];
  const occs = await read(svc.from('pro_occupations').select(OCC_FIELDS).in('user_id', userIds).order('created_at').order('id'), 'occupations');
  const creds = occs.length ? await read(svc.from('pro_credentials').select(CRED_FIELDS).in('occupation_id', occs.map(o => o.id)).order('created_at').order('id'), 'credentials') : [];
  return occs.map(o => ({ ...o, credentials: creds.filter(c => c.occupation_id === o.id) }));
}
export async function loadAllows(svc, userId) {
  const { data, error } = await svc.rpc('pv_categories', { p_user: userId });
  if (error || !Array.isArray(data)) throw unavailable('categories');
  return data;
}

/** Evidence that can support a request: not refused, not expired, with its document. */
export const hasEvidence = (occ, today) => occ.credentials.some(c => c.status !== 'rejected' && c.document_id !== null && (!c.valid_until || c.valid_until > today));

// 'pv:<code>' raised by V3-P2 → an answer safe to show
const STATUS = {
  invalid_field: 400, invalid_specialization: 400, document_not_own: 400,
  not_allowed: 409, too_many_occupations: 409,
  tier_above_ceiling: 409, tier_not_allowed: 409, not_in_pilot: 409, country_not_open: 409, specialization_blocked: 409, evidence_missing: 409,
};
export function mapPvError(err) {
  const m = /pv:([a-z_]+)/.exec(String(err?.message || ''));
  if (m && STATUS[m[1]]) return { status: STATUS[m[1]], error: m[1] };
  if (err?.code === '23505') return { status: 409, error: 'already_added' };
  if (['23514', '22001', '22P02', '23502', '22007', '22008'].includes(err?.code)) return { status: 400, error: 'invalid_field' };
  return { status: 503, error: 'unavailable' };
}
/** Throws what a failed write should answer. */
export function orThrow({ error }) {
  if (!error) return;
  const m = mapPvError(error);
  throw Object.assign(new Error(m.error), { status: m.status, public: m.error });
}
