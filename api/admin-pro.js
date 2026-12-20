// /api/admin-pro.js
// The owner's Pro verification panel (spec V3 §2.5, decision Q8): list the
// professionals who asked to be verified, approve or reject them with a
// reason, revoke a verification. Behind the `pro` switch: off → 404.
//
// Who may use it: a person signed in with the normal email + 6-digit code
// (api/verify-access.js) whose verified email is listed in ADMIN_EMAILS
// (comma separated, set by the owner in Vercel; no email is written in the
// code). Anyone else gets the same 404 as a disabled feature (the panel's
// existence is not revealed). Every decision is written to pro_reviews
// (V3-F1, append-only) with who, when and why.
//
//   GET  ?status=pending|verified|rejected|draft   → { items: [...] }
//   POST { action:'verify', user_id }              → pending → verified, re-check in 12 months (D-6)
//   POST { action:'reject', user_id, reason }      → pending → rejected (reason shown to the Pro)
//   POST { action:'revoke', user_id, reason }      → verified → rejected
//
// With `occupations` (V3-P2) each request also carries the professional's
// occupations and evidence, and the owner decides each one separately:
//   GET  ?status=occupations                       → professionals with something to decide
//   POST { action:'occ_verify', occupation_id, updated_at, tier, practice_right, register_name?, register_no?, register_url?, reverify_by? }
//   POST { action:'occ_reject'|'occ_suspend'|'occ_reopen', occupation_id, updated_at, reason?, practice_right? }
//   POST { action:'cred_accept'|'cred_reject', credential_id, expected:{…as shown…}, reason? }
// The tier never exceeds the catalog's ceiling (checked by the database), and
// every link to a document is recorded first (pro_document_access_log).
import { createClient } from '@supabase/supabase-js';
import { bearerToken } from './_lib/verifiedIdentity.js';
import { featureOn } from './_lib/features.js';
import { checkRateLimit } from './_lib/rateLimiter.js';
import { Invalid, loadCatalog, loadOccupations, tiersFor, uuid, isoDay, onlyKeys, mapPvError, unavailable, PRACTICE_RIGHTS, REFUSE_RIGHTS } from './_lib/proOccupations.js';

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES = ['pending', 'verified', 'rejected', 'draft'];
export const REVERIFY_MONTHS = 12;
export const DOCS_BUCKET = 'pro-documents';
export const DOC_URL_SECONDS = 300; // a document link opened by the owner works for 5 minutes
const FIELDS = 'user_id, profession, full_name, organization, registration_no, city, practice_name, practice_lang, client_count, declaration_at, status, rejection_reason, verified_by, verified_at, reverify_by, created_at, updated_at';

export function adminEmails(env = process.env) {
  return new Set(String(env.ADMIN_EMAILS || '').split(',').map(s => s.trim().toLowerCase()).filter(e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)));
}

export function addMonths(date, n) {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

// a decision on one occupation or one piece of evidence → the database function and its arguments
const cleanReason = v => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');
const needReason = v => { const r = cleanReason(v); if (r.length < 3 || r.length > 500 || /[<>]/.test(r)) throw new Invalid('reason_required'); return r; };
const line = (v, max) => { const s = cleanReason(v); if (s.length > max || /[<>]/.test(s)) throw new Invalid('invalid_field'); return s || null; };
export function planOccupation(body, adminEmail, now) {
  const action = body.action;
  if (action === 'cred_accept' || action === 'cred_reject') {
    onlyKeys(body, ['action', 'credential_id', 'expected', 'reason']);
    const e = body.expected;
    onlyKeys(e, ['kind', 'issuer', 'credential_no', 'issued_on', 'valid_until', 'document_id']);   // what the panel showed: required
    if (typeof e.kind !== 'string' || typeof e.issuer !== 'string') throw new Invalid('invalid_field');
    return { fn: 'v3_cred_review', args: { p_credential: uuid(body.credential_id), p_accept: action === 'cred_accept',
      p_reason: action === 'cred_accept' ? null : needReason(body.reason), p_admin_email: adminEmail,
      p_expected: { kind: e.kind, issuer: e.issuer, credential_no: e.credential_no ?? null, issued_on: isoDay(e.issued_on), valid_until: isoDay(e.valid_until), document_id: e.document_id ?? null } } };
  }
  onlyKeys(body, ['action', 'occupation_id', 'updated_at', 'tier', 'practice_right', 'register_name', 'register_no', 'register_url', 'reverify_by', 'reason']);
  if (typeof body.updated_at !== 'string' || Number.isNaN(Date.parse(body.updated_at))) throw new Invalid('invalid_field');
  const args = { p_occupation: uuid(body.occupation_id), p_action: action.slice(4), p_tier: null, p_practice_right: null, p_register_name: null, p_register_no: null,
    p_register_url: null, p_reason: null, p_admin_email: adminEmail, p_reverify_by: null, p_expected_updated_at: body.updated_at };
  if (action === 'occ_verify') {
    if (!['general', 'sport', 'nutrition'].includes(body.tier)) throw new Invalid('tier_not_allowed');
    if (!PRACTICE_RIGHTS.includes(body.practice_right)) throw new Invalid('invalid_field');
    const url = line(body.register_url, 500);
    if (url && !/^https:\/\/[^\s/]+\.[^\s]+$/.test(url)) throw new Invalid('invalid_url');
    const name = line(body.register_name, 160);
    if (body.practice_right === 'confirmed' && (!name || name.length < 2)) throw new Invalid('register_required');
    // at most 12 months (D-6); one day less, so a clock difference with the database never refuses it
    const latest = addMonths(now, REVERIFY_MONTHS); latest.setUTCDate(latest.getUTCDate() - 1);
    const day = isoDay(body.reverify_by);
    const until = day ? new Date(`${day}T00:00:00Z`) : latest;
    if (until <= now || until > latest) throw new Invalid('invalid_dates');
    Object.assign(args, { p_tier: body.tier, p_practice_right: body.practice_right, p_register_name: name, p_register_no: line(body.register_no, 60), p_register_url: url, p_reverify_by: until.toISOString() });
  } else if (action !== 'occ_reopen') {
    args.p_reason = needReason(body.reason);
    if (body.practice_right !== undefined) { if (!REFUSE_RIGHTS.includes(body.practice_right)) throw new Invalid('invalid_field'); args.p_practice_right = body.practice_right; }
  }
  return { fn: 'v3_occ_review', args };
}
const OCC_ACTIONS = ['occ_verify', 'occ_reject', 'occ_suspend', 'occ_reopen', 'cred_accept', 'cred_reject'];

export function createAdminPro({ env = process.env, now = () => new Date() } = {}) {
  const service = () => createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, NO_SESSION);
  // professionals with an occupation waiting, or new evidence on a verified one
  async function waiting(db) {
    const pending = await db.from('pro_occupations').select('user_id').eq('status', 'pending').limit(500);
    const creds = await db.from('pro_credentials').select('occupation_id').eq('status', 'pending').limit(500);
    if (pending.error || creds.error) throw unavailable('occupations queue');
    const ids = new Set(pending.data.map(o => o.user_id));
    if (creds.data.length) {
      const renew = await db.from('pro_occupations').select('user_id').eq('status', 'verified').in('id', [...new Set(creds.data.map(c => c.occupation_id))]);
      if (renew.error) throw unavailable('occupations queue');
      renew.data.forEach(o => ids.add(o.user_id));
    }
    return [...ids];
  }
  // one row per document and administrator per hour; no record → no link
  async function recordAccess(db, userId, docIds, adminEmail) {
    if (!docIds.length) return true;
    const since = new Date(now().getTime() - 60 * 60 * 1000).toISOString();
    const seen = await db.from('pro_document_access_log').select('document_id').eq('user_id', userId).eq('admin_email', adminEmail).gt('created_at', since);
    if (seen.error) return false;
    const fresh = docIds.filter(id => !seen.data.some(s => s.document_id === id));
    if (!fresh.length) return true;
    const { error } = await db.from('pro_document_access_log').insert(fresh.map(document_id => ({ user_id: userId, document_id, admin_email: adminEmail })));
    return !error;
  }
  const notFound = res => res.status(404).json({ error: 'not_enabled' });

  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    if (!featureOn('accounts', env) || !featureOn('pro', env)) return notFound(res);
    const token = bearerToken(req);
    if (!token) return notFound(res);
    const admins = adminEmails(env);
    if (!admins.size) return notFound(res);
    let adminEmail = null;
    try {
      const { data, error } = await service().auth.getUser(token);
      const email = data?.user?.email ? String(data.user.email).trim().toLowerCase() : '';
      if (!error && admins.has(email)) adminEmail = email;
    } catch (_) { /* fall through */ }
    if (!adminEmail) return notFound(res);

    const { allowed, retryAfterSec } = checkRateLimit(`admin-pro:${adminEmail}`, 600, 60 * 60 * 1000);
    if (!allowed) { res.setHeader('Retry-After', String(retryAfterSec)); return res.status(429).json({ error: 'rate_limited', retryAfterSec }); }

    const db = service();
    try {
      if (req.method === 'GET') {
        const extended = featureOn('occupations', env);
        const status = extended && req.query?.status === 'occupations' ? 'occupations' : STATUSES.includes(req.query?.status) ? req.query.status : 'pending';
        let query = db.from('professional_profiles').select(FIELDS);
        if (status === 'occupations') {
          const ids = await waiting(db);
          if (!ids.length) return res.status(200).json({ status, extended, items: [] });
          query = query.in('user_id', ids);
        } else query = query.eq('status', status);
        const { data, error } = await query.order('updated_at', { ascending: true }).limit(200);
        if (error) return res.status(503).json({ error: 'unavailable' });
        const catalog = extended ? new Map((await loadCatalog(db)).occupations.map(o => [o.code, o])) : null;
        const occs = extended ? await loadOccupations(db, (data || []).map(r => r.user_id)) : [];
        const items = [];
        for (const row of data || []) {
          let email = null;
          try { const { data: u } = await db.auth.admin.getUserById(row.user_id); email = u?.user?.email || null; } catch (_) { email = null; }
          const { data: history } = await db.from('pro_reviews').select('action, reason, admin_email, created_at').eq('user_id', row.user_id).order('created_at', { ascending: false }).limit(10);
          // V3-F2: the professional's documents, each with a signed URL valid DOC_URL_SECONDS
          const { data: docs } = await db.from('pro_documents').select('id, original_name, mime, size_bytes, created_at, object_path').eq('user_id', row.user_id).order('created_at', { ascending: true });
          const documents = [];
          const logged = !extended || await recordAccess(db, row.user_id, (docs || []).map(d => d.id), adminEmail);
          for (const d of docs || []) {
            let url = null;
            if (logged) try { const { data: s } = await db.storage.from(DOCS_BUCKET).createSignedUrl(d.object_path, DOC_URL_SECONDS); url = s?.signedUrl || null; } catch (_) { url = null; }
            documents.push({ ...(extended ? { id: d.id } : {}), name: d.original_name, mime: d.mime, size: d.size_bytes, created_at: d.created_at, url });
          }
          const item = { ...row, email, history: history || [], documents };
          if (extended) {
            const { data: occHistory, error: hErr } = await db.from('pro_occupation_reviews').select('occupation, action, granted_tier, practice_right, register_name, reason, admin_email, created_at').eq('user_id', row.user_id).order('created_at', { ascending: false }).limit(30);
            if (hErr) throw unavailable('occupation history');
            item.occupations = occs.filter(o => o.user_id === row.user_id).map(o => {
              const c = catalog.get(o.occupation) || {};
              return { ...o, domain: c.domain ?? null, title_kind: c.title_kind ?? null, tiers: tiersFor(c.max_tier), in_pilot: !!(c.in_pilot && c.active) };
            });
            item.occupation_history = occHistory || [];
          }
          items.push(item);
        }
        return res.status(200).json({ status, ...(extended ? { extended } : {}), items });
      }
      if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return res.status(405).json({ error: 'method_not_allowed' }); }

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      if (OCC_ACTIONS.includes(body.action) && featureOn('occupations', env)) {
        const p = planOccupation(body, adminEmail, now());
        const { data: result, error } = await db.rpc(p.fn, p.args);
        if (error) {
          const m = mapPvError(error);
          if (m.status === 503) console.error('[admin-pro] occupation review failed:', error.message);
          return res.status(m.status).json({ error: m.error });
        }
        if (result === 'ok') return res.status(200).json({ ok: true });
        return res.status(409).json({ error: 'status_changed' });        // decided, edited or deleted meanwhile
      }
      const userId = typeof body.user_id === 'string' && UUID_RE.test(body.user_id) ? body.user_id.toLowerCase() : null;
      if (!userId) return res.status(400).json({ error: 'invalid_user' });
      const action = body.action;
      if (!['verify', 'reject', 'revoke'].includes(action)) return res.status(400).json({ error: 'invalid_action' });
      const reason = typeof body.reason === 'string' ? body.reason.trim().replace(/\s+/g, ' ') : '';
      if (action !== 'verify' && (reason.length < 3 || reason.length > 500 || /[<>]/.test(reason))) return res.status(400).json({ error: 'reason_required' });

      // one transaction in the database (V3-F1 v3_pro_review): the status change
      // and its audit row are written together or not at all, and only from the
      // expected current status (two admins / two tabs cannot both decide)
      const { data: result, error } = await db.rpc('v3_pro_review', {
        p_user_id: userId, p_action: action, p_reason: action === 'verify' ? null : reason,
        p_admin_email: adminEmail, p_reverify_by: addMonths(now(), REVERIFY_MONTHS).toISOString(),
      });
      if (error) { console.error('[admin-pro] review failed:', error.message); return res.status(503).json({ error: 'unavailable' }); }
      if (result === 'status_changed') return res.status(409).json({ error: 'status_changed' });
      return res.status(200).json({ ok: true, user_id: userId, status: result });
    } catch (e) {
      if (e instanceof Invalid) return res.status(400).json({ error: e.code });
      if (e?.status === 503) { console.error('[admin-pro] error:', e.message); return res.status(503).json({ error: 'unavailable' }); }
      console.error('[admin-pro] error:', e?.message);
      return res.status(500).json({ error: 'internal_error' });
    }
  };
}

export default function handler(req, res) {
  return createAdminPro()(req, res);
}
