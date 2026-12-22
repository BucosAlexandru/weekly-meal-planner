// /api/pro-occupations.js
// Pro V3 extended: the professional's own occupations and evidence
// (docs/ai/PRO_V3_EXTENDED_SPEC.md §3.2–3.5). Behind `occupations`.
//
// A person may declare 1–5 occupations, each with the country they practise in,
// specializations and evidence (a document uploaded through
// api/pro-documents.js). Every occupation is verified separately by the owner
// (api/admin-pro.js); nothing here can verify, choose a tier or touch a decided
// field — the database refuses it for this role (V3-P2).
//
//   GET                                          → catalog, occupations, evidence, documents, own history, allows
//   POST { action:'declare', items:[…] }         → the sign-up list (profile draft / rejected): replaces it
//   POST { action:'add', occupation, country, specializations?, other_sport? }
//   POST { action:'update', id, specializations, other_sport?, confirm? } → a verified one goes back to review (confirm)
//   POST { action:'submit', id } / { action:'withdraw', id } / { action:'remove', id }
//   POST { action:'cred_add', id, kind, issuer, credential_no?, issued_on?, valid_until?, document_id }
//   POST { action:'cred_remove', id }
// Every answer of a POST is the same view as GET.
import { createClient } from '@supabase/supabase-js';
import { bearerToken } from './_lib/verifiedIdentity.js';
import { featureOn } from './_lib/features.js';
import { checkRateLimit } from './_lib/rateLimiter.js';
import {
  Invalid, MAX_OCCUPATIONS, MAX_CREDENTIALS, uuid, onlyKeys, loadCatalog, publicCatalog, loadOccupations, loadAllows,
  MAX_CREDENTIAL_ROWS, MAX_OCCUPATION_ROWS, openCredentials, roomForOccupation, checkDeclaration, checkSpecs, checkCredential, professionFor, hasEvidence, orThrow, unavailable,
} from './_lib/proOccupations.js';

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const stop = (status, code) => Object.assign(new Error(code), { status, public: code });

// The administrator's reason for refusing one piece of evidence lives only in
// the decision log (pro_occupation_reviews, with the evidence as it was
// judged); stored evidence never changes, so it is found by its content.
const EV_KEYS = ['kind', 'issuer', 'credential_no', 'issued_on', 'valid_until', 'document_id'];
const evVal = v => (v === null || v === undefined ? '' : String(v));
export function refusalReason(rows, occupationId, c) {
  const hit = (rows || []).find(r => r.occupation_id === occupationId && r.evidence && EV_KEYS.every(k => evVal(r.evidence[k]) === evVal(c[k])));
  return hit?.reason || null;
}

export function createProOccupations({ env = process.env, now = () => new Date() } = {}) {
  const service = () => createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, NO_SESSION);
  const fail = (res, s, e) => res.status(s).json({ error: e });

  async function view(svc, uid, cat, profile) {
    const [occs, allows, docs, hist, refused] = await Promise.all([
      loadOccupations(svc, [uid]), loadAllows(svc, uid),
      svc.from('pro_documents').select('id, original_name, size_bytes').eq('user_id', uid).order('created_at', { ascending: true }),
      svc.from('pro_occupation_reviews').select('occupation_id, occupation, action, reason, created_at').eq('user_id', uid).order('created_at', { ascending: false }).limit(20),
      svc.from('pro_occupation_reviews').select('occupation_id, reason, evidence').eq('user_id', uid).eq('action', 'credential_reject').limit(200),
    ]);
    if (docs.error) throw unavailable('documents');
    if (hist.error) throw unavailable('history');
    if (refused.error) throw unavailable('history');
    const meta = new Map(cat.occupations.map(o => [o.code, o]));
    const t = now().getTime();
    return {
      profile: { status: profile.status, profession: profile.profession },
      catalog: publicCatalog(cat),
      // who decided stays internal (the owner's email)
      occupations: occs.map(({ user_id, verified_by, practice_country, ...o }) => ({
        ...o, country: practice_country, domain: meta.get(o.occupation)?.domain ?? null, title_kind: meta.get(o.occupation)?.title_kind ?? null,
        expired: o.status === 'verified' && Date.parse(o.reverify_by) <= t,
        decided: !['declared', 'pending'].includes(o.status) || (hist.data || []).some(h => h.occupation_id === o.id),
        credentials: o.credentials.map(({ occupation_id, ...c }) => (c.status === 'rejected' ? { ...c, reason: refusalReason(refused.data, occupation_id, c) } : c)),
      })),
      documents: (docs.data || []).map(d => ({ id: d.id, name: d.original_name, size: d.size_bytes })),
      history: (hist.data || []).map(({ occupation_id, ...h }) => h),
      allows, max: MAX_OCCUPATIONS, canAdd: roomForOccupation(occs), maxCredentials: MAX_CREDENTIALS,
    };
  }

  async function act(svc, uid, body, cat, profile) {
    const today = now().toISOString().slice(0, 10);
    const occs = await loadOccupations(svc, [uid]);
    const mine = id => { const o = occs.find(x => x.id === uuid(id)); if (!o) throw stop(404, 'not_found'); return o; };
    const table = () => svc.from('pro_occupations');
    // `from` in the filter: a decision taken meanwhile is never overwritten
    const change = async (o, patch) => {
      const r = await table().update(patch).eq('id', o.id).eq('user_id', uid).eq('status', o.status).select('id');
      orThrow(r);
      if (!r.data?.length) throw stop(409, 'status_changed');
    };
    const insert = async d => orThrow(await table().insert({ user_id: uid, status: 'declared', ...d }));
    const setProfession = async list => {
      const profession = professionFor(list, cat.occupations);
      const write = patch => svc.from('professional_profiles').update(patch).eq('user_id', uid).in('status', ['draft', 'rejected']);
      let r = await write({ profession });
      // V3-C1: outside 'draft' a dietitian must have a registration number. A refused
      // profile that now says dietitian is a draft again; step 2 asks for the number.
      if (r.error?.code === '23514' && profession === 'dietitian') r = await write({ profession, status: 'draft' });
      orThrow(r);
    };
    const open = ['draft', 'rejected'].includes(profile.status);

    switch (body.action) {
      case 'declare': {
        onlyKeys(body, ['action', 'items']);
        if (!open) throw stop(409, 'profile_submitted');
        if (!Array.isArray(body.items) || body.items.length < 1) throw new Invalid('occupation_required');
        if (body.items.length > MAX_OCCUPATIONS) throw new Invalid('too_many_occupations');
        const want = body.items.map(i => checkDeclaration(i, cat));
        const key = x => `${x.occupation}/${x.practice_country}`;
        if (new Set(want.map(key)).size !== want.length) throw new Invalid('invalid_field');
        const wanted = new Map(want.map(w => [key(w), w]));
        // all checks before the first write
        // left out of the list: never decided → deleted; already decided (also one
        // reopened since) → kept as it is, its history cannot be erased
        const left = occs.filter(o => !wanted.has(key(o)));
        const decided = left.length ? await svc.from('pro_occupation_reviews').select('occupation_id').eq('user_id', uid).in('occupation_id', left.map(o => o.id)) : { data: [] };
        if (decided.error) throw unavailable('history');
        const gone = left.filter(o => ['declared', 'pending'].includes(o.status) && !decided.data.some(d => d.occupation_id === o.id));
        const stay = occs.filter(o => !gone.includes(o));
        const fresh = want.filter(w => !occs.some(o => key(o) === key(w))).length;
        if (stay.length + fresh > MAX_OCCUPATION_ROWS || stay.filter(o => o.status !== 'rejected' || wanted.has(key(o))).length + fresh > MAX_OCCUPATIONS) throw stop(409, 'too_many_occupations');
        for (const o of gone) orThrow(await table().delete().eq('id', o.id).eq('user_id', uid));
        for (const o of occs.filter(x => wanted.has(key(x)))) {
          const w = wanted.get(key(o));
          if (['suspended', 'verified'].includes(o.status)) continue;          // changed later, one by one
          const same = o.status === 'declared' && JSON.stringify([w.specializations, w.other_sport]) === JSON.stringify([[...o.specializations].sort(), o.other_sport]);
          if (!same) await change(o, { status: 'declared', reason: null, specializations: w.specializations, other_sport: w.other_sport });
        }
        for (const w of want) if (!occs.some(o => key(o) === key(w))) await insert(w);
        await setProfession(want);
        return;
      }
      case 'add': {
        onlyKeys(body, ['action', 'occupation', 'country', 'specializations', 'other_sport']);
        const { action, ...item } = body;
        const d = checkDeclaration(item, cat);
        if (!roomForOccupation(occs)) throw stop(409, 'too_many_occupations');
        await insert(d);
        if (open) await setProfession([...occs, d]);
        return;
      }
      case 'update': {
        onlyKeys(body, ['action', 'id', 'specializations', 'other_sport', 'confirm']);
        const o = mine(body.id);
        const s = checkSpecs(body, o.occupation, cat);
        if (o.status === 'pending' || o.status === 'suspended') throw stop(409, 'locked');
        // editing a verified occupation drops what it allows until the owner looks again
        if (o.status === 'verified' && body.confirm !== true) throw stop(409, 'confirm_required');
        await change(o, o.status === 'verified' ? { ...s, status: 'pending' } : { ...s, status: 'declared', reason: null });
        return;
      }
      case 'submit': {
        onlyKeys(body, ['action', 'id']);
        const o = mine(body.id);
        if (open) throw stop(409, 'profile_first');          // sent together with the profile (submit_pro)
        if (!['declared', 'rejected'].includes(o.status)) throw stop(409, 'locked');
        if (!hasEvidence(o, today)) throw new Invalid('evidence_required');
        if (o.status === 'rejected') { await change(o, { status: 'declared', reason: null }); o.status = 'declared'; }
        await change(o, { status: 'pending' });
        return;
      }
      case 'withdraw': {
        onlyKeys(body, ['action', 'id']);
        const o = mine(body.id);
        if (o.status !== 'pending') throw stop(409, 'locked');
        await change(o, { status: 'declared' });
        return;
      }
      case 'remove': {
        onlyKeys(body, ['action', 'id']);
        const o = mine(body.id);
        if (!['declared', 'pending'].includes(o.status)) throw stop(409, 'occupation_decided');
        const r = await table().delete().eq('id', o.id).eq('user_id', uid);
        if (/pv:not_allowed/.test(r.error?.message || '')) throw stop(409, 'occupation_decided');
        orThrow(r);
        return;
      }
      case 'cred_add': {
        const o = mine(body.id);
        const c = checkCredential(body, today);
        if (['pending', 'suspended'].includes(o.status)) throw stop(409, 'locked');   // not while it is being reviewed
        if (openCredentials(o) >= MAX_CREDENTIALS || o.credentials.length >= MAX_CREDENTIAL_ROWS) throw stop(409, 'too_many_credentials');
        orThrow(await svc.from('pro_credentials').insert({ occupation_id: o.id, ...c }));
        return;
      }
      case 'cred_remove': {
        onlyKeys(body, ['action', 'id']);
        const id = uuid(body.id);
        const o = occs.find(x => x.credentials.some(c => c.id === id));
        if (!o) throw stop(404, 'not_found');
        if (['pending', 'suspended'].includes(o.status)) throw stop(409, 'locked');
        const r = await svc.from('pro_credentials').delete().eq('id', id).eq('occupation_id', o.id);
        if (/pv:not_allowed/.test(r.error?.message || '')) throw stop(409, 'evidence_decided');
        orThrow(r);
        return;
      }
      default: throw new Invalid('invalid_action');
    }
  }

  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (!featureOn('occupations', env)) return fail(res, 404, 'not_enabled');
    if (req.method !== 'GET' && req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return fail(res, 405, 'method_not_allowed'); }
    const token = bearerToken(req);
    if (!token) return fail(res, 401, 'invalid_session');
    try {
      const svc = service();
      const { data: ud, error: uerr } = await svc.auth.getUser(token);
      const uid = ud?.user?.id;
      if (uerr || !uid) return fail(res, 401, 'invalid_session');
      const who = await svc.from('profiles').select('kind').eq('user_id', uid).maybeSingle();
      if (who.error) throw unavailable('profile');
      if (who.data?.kind !== 'pro') return fail(res, 403, 'not_pro');
      const readProfile = async () => {
        const r = await svc.from('professional_profiles').select('status, profession').eq('user_id', uid).maybeSingle();
        if (r.error) throw unavailable('professional profile');
        return r.data;
      };
      let profile = await readProfile();
      if (!profile) return fail(res, 403, 'not_pro');
      const cat = await loadCatalog(svc);
      if (req.method === 'POST') {
        const { allowed, retryAfterSec } = checkRateLimit(`pro-occ:${uid}`, 120, 60 * 60 * 1000);
        if (!allowed) { res.setHeader('Retry-After', String(retryAfterSec)); return res.status(429).json({ error: 'rate_limited', retryAfterSec }); }
        const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
        await act(svc, uid, body, cat, profile);
        profile = await readProfile();
        if (!profile) return fail(res, 403, 'not_pro');
      }
      return res.status(200).json(await view(svc, uid, cat, profile));
    } catch (e) {
      if (e instanceof Invalid) return fail(res, 400, e.code);
      if (e?.status === 503) console.error('[pro-occupations] unavailable:', e.message);
      if (e?.public) return fail(res, e.status, e.public);
      if (e?.status !== 503) console.error('[pro-occupations] error:', e?.message);
      return fail(res, e?.status === 503 ? 503 : 500, e?.status === 503 ? 'unavailable' : 'internal_error');
    }
  };
}

export default function handler(req, res) {
  return createProOccupations()(req, res);
}
