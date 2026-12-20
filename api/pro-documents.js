// /api/pro-documents.js
// Documents a professional uploads for verification (spec V3 §2.5 / §10.2
// step 3, Q8): licence, certificate, registration proof. Behind `pro`.
//
// Files never pass through this function and the bucket is private:
//   1. POST { action:'upload_url', name, mime, size } → checks the account, the
//      type, the size and the count, then answers a one-time signed upload URL
//      for a path the SERVER chose: <user_id>/<random uuid>.<ext>
//   2. the browser PUTs the file to that URL (Supabase Storage)
//   3. POST { action:'register', path, name } → the server downloads the
//      object, checks its real size and its first bytes (PDF / JPEG / PNG
//      signature, not the name or the declared type), and only then records it
//      in pro_documents. A file that fails is deleted.
//   GET → the professional's own list (names, sizes, dates; never URLs)
//   POST { action:'delete', id } → own document, only while not verified
// With `occupations` (V3-P2): after the first verification the professional can
// add documents for an occupation that is not under review (upload_url / register
// with `occupation_id`) and delete one that supports no evidence. A document
// behind decided evidence is kept (the database refuses it) → 409 in_use.
// The owner views files only from api/admin-pro.js (signed URL, 5 minutes).
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { bearerToken } from './_lib/verifiedIdentity.js';
import { featureOn } from './_lib/features.js';
import { checkRateLimit } from './_lib/rateLimiter.js';
import { loadOccupations, Invalid, uuid as asUuid } from './_lib/proOccupations.js';

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
export const BUCKET = 'pro-documents';
export const MAX_BYTES = 10 * 1024 * 1024;
export const MAX_FILES = 5;
export const MAX_FILES_TOTAL = 100;       // V3-P2: hard stop, also in the database
export const MAX_FILES_OCCUPATIONS = 20;  // V3-P2 (P2-5): decided evidence stays, renewals need room
export const TYPES = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };
const EXT_MIME = { pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png' };
const PATH_RE = /^([0-9a-f-]{36})\/([0-9a-f-]{36})\.(pdf|jpg|png)$/;

/** Clean a file name for display: no path, no control chars or markup, ≤120 chars. */
export function cleanName(raw) {
  const base = String(raw ?? '').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f<>"]/g, '').replace(/\s+/g, ' ').trim();
  return base.slice(0, 120) || 'document';
}

/** True when the bytes really are the declared kind (file signature). */
export function signatureOk(ext, bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (ext === 'pdf') return b.length >= 5 && String.fromCharCode(...b.slice(0, 5)) === '%PDF-';
  if (ext === 'jpg') return b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (ext === 'png') return b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v);
  return false;
}

export function createProDocuments({ env = process.env, uuid = () => crypto.randomUUID() } = {}) {
  const service = () => createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, NO_SESSION);
  const asUser = token => createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { ...NO_SESSION, global: { headers: { Authorization: `Bearer ${token}` } } });
  const fail = (res, s, e) => res.status(s).json({ error: e });

  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (!featureOn('accounts', env) || !featureOn('pro', env)) return fail(res, 404, 'not_enabled');
    if (req.method !== 'GET' && req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return fail(res, 405, 'method_not_allowed'); }
    const token = bearerToken(req);
    if (!token) return fail(res, 401, 'invalid_session');
    try {
      const svc = service();
      const { data: ud, error: uerr } = await svc.auth.getUser(token);
      const uid = ud?.user?.id;
      if (uerr || !uid) return fail(res, 401, 'invalid_session');
      const db = asUser(token);
      const { data: profile, error: pErr } = await db.from('profiles').select('kind').eq('user_id', uid).maybeSingle();
      if (pErr) return fail(res, 503, 'unavailable');
      if (profile?.kind !== 'pro') return fail(res, 403, 'not_pro');
      const { data: pro, error: sErr } = await db.from('professional_profiles').select('status').eq('user_id', uid).maybeSingle();
      if (sErr) return fail(res, 503, 'unavailable');
      const { data: docs, error: dErr } = await db.from('pro_documents').select('id, original_name, mime, size_bytes, created_at, object_path').eq('user_id', uid).order('created_at', { ascending: true });
      if (dErr) return fail(res, 503, 'unavailable');
      const list = (docs || []).map(d => ({ id: d.id, name: d.original_name, mime: d.mime, size: d.size_bytes, created_at: d.created_at }));
      const occs = featureOn('occupations', env) ? await loadOccupations(svc, [uid]) : null;
      // a document behind decided evidence can never be deleted, so it does not use
      // up the room for new ones (yearly renewals); hard stop at MAX_FILES_TOTAL
      const kept = occs ? new Set(occs.flatMap(o => o.credentials).filter(c => c.document_id && c.status !== 'pending').map(c => c.document_id)).size : 0;
      const max = occs ? Math.min(MAX_FILES_OCCUPATIONS + kept, MAX_FILES_TOTAL) : MAX_FILES;
      // remove a stored file only when no row refers to it: the file behind a
      // registered (maybe accepted) document must never disappear or be replaced
      const dropOrphan = async path => {
        const r = await svc.from('pro_documents').select('id').eq('object_path', path).limit(1);
        if (!r.error && !r.data?.length) await svc.storage.from(BUCKET).remove([path]);
      };
      if (req.method === 'GET') return res.status(200).json({ documents: list, max, maxBytes: MAX_BYTES });

      const { allowed, retryAfterSec } = checkRateLimit(`pro-docs:${uid}`, 60, 60 * 60 * 1000);
      if (!allowed) { res.setHeader('Retry-After', String(retryAfterSec)); return res.status(429).json({ error: 'rate_limited', retryAfterSec }); }
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      // documents change only while the profile is being prepared or corrected,
      // never while the owner reviews it (pending) or after verification
      let editable = ['draft', 'rejected'].includes(pro?.status || 'draft');
      if (!editable && occs && ['pending', 'verified'].includes(pro?.status)) {
        if (body.action === 'delete' && pro.status === 'verified') {
          const since = await db.from('professional_profiles').select('verified_at').eq('user_id', uid).maybeSingle();
          if (since.error) return fail(res, 503, 'unavailable');
          const doc = (docs || []).find(d => d.id === body.id);
          // only a later document that supports nothing yet (the reviewed ones stay)
          if (doc && Date.parse(doc.created_at) > Date.parse(since.data?.verified_at)) {
            if (occs.some(o => o.credentials.some(c => c.document_id === doc.id))) return fail(res, 409, 'in_use');
            editable = true;
          }
        } else if (body.action !== 'delete' && body.occupation_id !== undefined) {
          const o = occs.find(x => x.id === asUuid(body.occupation_id));
          editable = !!o && ['declared', 'rejected', 'verified'].includes(o.status);
        }
      }

      if (body.action === 'upload_url') {
        if (!editable) return fail(res, 409, 'locked');
        if (list.length >= max) return fail(res, 409, 'too_many');
        const ext = TYPES[body.mime];
        if (!ext) return fail(res, 400, 'bad_type');
        if (!Number.isInteger(body.size) || body.size < 1) return fail(res, 400, 'bad_size');
        if (body.size > MAX_BYTES) return fail(res, 413, 'too_big');
        const path = `${uid}/${uuid()}.${ext}`;
        const { data, error } = await svc.storage.from(BUCKET).createSignedUploadUrl(path);
        if (error || !data?.signedUrl) return fail(res, 503, 'unavailable');
        return res.status(200).json({ path, signedUrl: data.signedUrl, token: data.token ?? null });
      }

      if (body.action === 'register') {
        if (!editable) return fail(res, 409, 'locked');
        const m = PATH_RE.exec(String(body.path || ''));
        if (!m || m[1] !== uid) return fail(res, 400, 'bad_path'); // only the caller's own folder
        if ((docs || []).some(d => d.object_path === body.path)) return fail(res, 409, 'already_registered'); // the stored file stays untouched
        if (list.length >= max) return fail(res, 409, 'too_many');
        const { data: blob, error } = await svc.storage.from(BUCKET).download(body.path);
        if (error || !blob) return fail(res, 400, 'not_uploaded');
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const bad = bytes.length < 1 || bytes.length > MAX_BYTES || !signatureOk(m[3], bytes.subarray(0, 8));
        if (bad) {
          await dropOrphan(body.path);
          return fail(res, 400, bytes.length > MAX_BYTES ? 'too_big' : 'bad_file');
        }
        const { error: insErr } = await svc.from('pro_documents').insert({
          user_id: uid, object_path: body.path, original_name: cleanName(body.name), mime: EXT_MIME[m[3]], size_bytes: bytes.length,
        });
        if (insErr) {
          if (insErr.code !== '23505') await dropOrphan(body.path);
          return fail(res, insErr.code === '23505' ? 409 : 503, insErr.code === '23505' ? 'already_registered' : 'unavailable');
        }
        const { data: again } = await db.from('pro_documents').select('id, original_name, mime, size_bytes, created_at').eq('user_id', uid).order('created_at', { ascending: true });
        return res.status(200).json({ documents: (again || []).map(d => ({ id: d.id, name: d.original_name, mime: d.mime, size: d.size_bytes, created_at: d.created_at })) });
      }

      if (body.action === 'delete') {
        if (!editable) return fail(res, 409, 'locked');
        const doc = (docs || []).find(d => d.id === body.id);
        if (!doc) return fail(res, 404, 'not_found');
        const { error } = await svc.from('pro_documents').delete().eq('id', doc.id).eq('user_id', uid);
        if (error) return /pv:not_allowed/.test(error.message || '') ? fail(res, 409, 'in_use') : fail(res, 503, 'unavailable');
        await svc.storage.from(BUCKET).remove([doc.object_path]);
        return res.status(200).json({ documents: list.filter(d => d.id !== doc.id) });
      }
      return fail(res, 400, 'invalid_action');
    } catch (e) {
      if (e instanceof Invalid) return fail(res, 400, e.code);
      if (e?.status === 503) return fail(res, 503, 'unavailable');
      console.error('[pro-documents] error:', e?.message);
      return fail(res, 500, 'internal_error');
    }
  };
}

export default function handler(req, res) {
  return createProDocuments()(req, res);
}
