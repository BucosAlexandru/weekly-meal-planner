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
import { createClient } from '@supabase/supabase-js';
import { bearerToken } from './_lib/verifiedIdentity.js';
import { featureOn } from './_lib/features.js';
import { checkRateLimit } from './_lib/rateLimiter.js';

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

export function createAdminPro({ env = process.env, now = () => new Date() } = {}) {
  const service = () => createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, NO_SESSION);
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
        const status = STATUSES.includes(req.query?.status) ? req.query.status : 'pending';
        const { data, error } = await db.from('professional_profiles').select(FIELDS).eq('status', status).order('updated_at', { ascending: true }).limit(200);
        if (error) return res.status(503).json({ error: 'unavailable' });
        const items = [];
        for (const row of data || []) {
          let email = null;
          try { const { data: u } = await db.auth.admin.getUserById(row.user_id); email = u?.user?.email || null; } catch (_) { email = null; }
          const { data: history } = await db.from('pro_reviews').select('action, reason, admin_email, created_at').eq('user_id', row.user_id).order('created_at', { ascending: false }).limit(10);
          // V3-F2: the professional's documents, each with a signed URL valid DOC_URL_SECONDS
          const { data: docs } = await db.from('pro_documents').select('original_name, mime, size_bytes, created_at, object_path').eq('user_id', row.user_id).order('created_at', { ascending: true });
          const documents = [];
          for (const d of docs || []) {
            let url = null;
            try { const { data: s } = await db.storage.from(DOCS_BUCKET).createSignedUrl(d.object_path, DOC_URL_SECONDS); url = s?.signedUrl || null; } catch (_) { url = null; }
            documents.push({ name: d.original_name, mime: d.mime, size: d.size_bytes, created_at: d.created_at, url });
          }
          items.push({ ...row, email, history: history || [], documents });
        }
        return res.status(200).json({ status, items });
      }
      if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return res.status(405).json({ error: 'method_not_allowed' }); }

      const body = req.body && typeof req.body === 'object' ? req.body : {};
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
      console.error('[admin-pro] error:', e?.message);
      return res.status(500).json({ error: 'internal_error' });
    }
  };
}

export default function handler(req, res) {
  return createAdminPro()(req, res);
}
