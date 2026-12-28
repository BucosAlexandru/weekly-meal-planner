// /api/account.js
// V3 accounts (plan phase C/D, spec V3 §2 and §10). Behind the `accounts`
// feature switch (api/_lib/features.js): with the switch off every call
// answers 404 { error: 'not_enabled' } and nothing is read or written.
//
// Sign-in itself is api/verify-access.js ({ step:'request', purpose:'account' }
// then { step:'confirm' }): email + 6-digit code, no password, for Premium and
// Pro alike. This route needs `Authorization: Bearer <access_token>` from that
// session and never trusts an email or user id sent in the body.
//
//   GET                                   → the account: email, profile, pro
//                                           profile, premium / pro access, and
//                                           `next` = the screen to show (§10.3)
//   POST { action:'start', kind }         → create the profile ('premium'|'pro');
//                                           the kind can change until onboarding ends
//   POST { action:'save', step, answers } → save one questionnaire step (§10.2);
//                                           "Termin mai târziu" = just stop, the
//                                           next sign-in resumes at that step
//   POST { action:'submit_pro' }          → Pro: draft → pending (manual check)
//   POST { action:'settings', lang?, plan_lang?, display_name? }
//   POST { action:'consent', kind, text_version } / { action:'withdraw', id }
//   POST { action:'logout_all' }          → revoke every session of this user
//   POST { action:'export' }              → all data of this account as JSON (GDPR art. 15/20)
//   (account deletion: api/delete-my-data.js, code-confirmed, also removes Pro files)
//
// Two independent layers decide who sees what:
//   1. this handler only ever uses the user id of the verified session;
//   2. personal tables are read and written with the USER's token, so the
//      database's RLS policies and guard triggers apply (V3-C1 migration).
// `tokens` is read with the service key (users cannot read it), filtered on the
// verified email only (CA-1.4: an existing buyer keeps Premium).
import { createClient } from '@supabase/supabase-js';
import { checkRateLimit } from './_lib/rateLimiter.js';
import { bearerToken, accessFromRows } from './_lib/verifiedIdentity.js';
import { featureOn } from './_lib/features.js';
import { accountRoute, PREMIUM_STEPS, PRO_STEPS } from './_lib/accountRoute.js';
import { loadOccupations, loadAllows, hasEvidence, orThrow } from './_lib/proOccupations.js';

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const service = () => createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, NO_SESSION);
// PostgREST takes the role from Authorization: with the user's token the
// request runs as `authenticated`, auth.uid() = that user, RLS enforced.
const asUser = token => createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  ...NO_SESSION, global: { headers: { Authorization: `Bearer ${token}` } },
});

const HOUR = 60 * 60 * 1000;
const OCC_NOTICE_DAYS = 30;   // a verification that ends sooner is announced in the app
const WRITE_MAX = 120; // writes per user per hour (a questionnaire is ~10)

export const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
export const GOALS = ['save', 'balanced', 'quick', 'variety', 'kids'];
export const PROFESSIONS = ['dietitian', 'nutritionist', 'trainer'];
export const CLIENT_COUNTS = ['1-10', '11-30', '31-100', '100+'];
export const CONSENT_KINDS = ['terms', 'privacy', 'pro_terms', 'marketing']; // health_art9 only with tier C3
const CUISINE_RE = /^[a-z0-9-]{2,40}$/;

class Invalid extends Error { constructor(code) { super(code); this.code = code; } }

const text = (v, max, { required = false } = {}) => {
  if (v === undefined || v === null || v === '') { if (required) throw new Invalid('missing_field'); return null; }
  if (typeof v !== 'string') throw new Invalid('invalid_field');
  const s = v.trim().replace(/\s+/g, ' ');
  if (!s) { if (required) throw new Invalid('missing_field'); return null; }
  if (s.length > max || /[<>]/.test(s)) throw new Invalid('invalid_field');
  return s;
};
const int = (v, min, max) => {
  if (!Number.isInteger(v) || v < min || v > max) throw new Invalid('invalid_field');
  return v;
};
const oneOf = (v, list) => { if (!list.includes(v)) throw new Invalid('invalid_field'); return v; };

/**
 * Validate one questionnaire step. Returns { profile?, pro?, nextStep }.
 * Exported for the unit tests. Unknown keys are refused (no silent writes).
 */
export function validateStep(kind, step, answers) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) throw new Invalid('invalid_answers');
  const allow = keys => { for (const k of Object.keys(answers)) if (!keys.includes(k)) throw new Invalid('unknown_field'); };
  if (kind === 'premium') {
    if (step === 1) {
      allow(['display_name', 'for_whom', 'adults', 'children']);
      const forWhom = oneOf(answers.for_whom, ['self', 'family']);
      const adults = forWhom === 'self' ? 1 : int(answers.adults, 1, 12);
      const children = forWhom === 'self' ? 0 : int(answers.children ?? 0, 0, 12);
      if (forWhom === 'family' && adults + children < 2) throw new Invalid('invalid_field');
      return { profile: { display_name: text(answers.display_name, 80), for_whom: forWhom, adults, children }, nextStep: 2 };
    }
    if (step === 2) {
      allow(['goals']);
      const g = answers.goals;
      if (!Array.isArray(g) || g.length < 1 || g.length > 2 || new Set(g).size !== g.length) throw new Invalid('invalid_field');
      g.forEach(x => oneOf(x, GOALS));
      // step 3 (allergies, art. 9) stays hidden until tier C3 (Q6): jump to 4
      return { profile: { goals: g }, nextStep: 4 };
    }
    if (step === 3) throw new Invalid('step_not_available');
    if (step === 4) {
      allow(['cuisines', 'max_minutes', 'weekly_budget', 'budget_currency', 'city']);
      const c = answers.cuisines ?? [];
      if (!Array.isArray(c) || c.length > 20 || c.some(x => typeof x !== 'string' || !CUISINE_RE.test(x))) throw new Invalid('invalid_field');
      const budget = answers.weekly_budget === undefined || answers.weekly_budget === null ? null : int(answers.weekly_budget, 0, 100000);
      const currency = budget === null ? null : text(answers.budget_currency, 3, { required: true });
      if (currency !== null && !/^[A-Z]{3}$/.test(currency)) throw new Invalid('invalid_field');
      return {
        profile: {
          cuisines: [...new Set(c)],
          max_minutes: answers.max_minutes === undefined || answers.max_minutes === null ? null : int(answers.max_minutes, 5, 240),
          weekly_budget: budget, budget_currency: currency, city: text(answers.city, 80),
        },
        nextStep: PREMIUM_STEPS,
      };
    }
    throw new Invalid('invalid_step');
  }
  if (kind === 'pro') {
    if (step === 1) {
      allow(['profession', 'occupations']);
      // Pro V3 extended: the occupations are saved by api/pro-occupations.js, which
      // also sets `profession`; this step only moves the questionnaire forward
      if (answers.occupations === true && answers.profession === undefined) return { occupations: true, nextStep: 2 };
      if (answers.occupations !== undefined) throw new Invalid('invalid_field');
      return { pro: { profession: oneOf(answers.profession, PROFESSIONS) }, nextStep: 2 };
    }
    if (step === 2) {
      allow(['full_name', 'organization', 'registration_no', 'city']);
      return {
        pro: {
          full_name: text(answers.full_name, 120, { required: true }),
          organization: text(answers.organization, 160),
          registration_no: text(answers.registration_no, 60),
          city: text(answers.city, 80),
        },
        nextStep: 3,
      };
    }
    if (step === 3) {
      allow(['declaration']);
      if (answers.declaration !== true) throw new Invalid('declaration_required');
      return { pro: { declaration_at: new Date().toISOString() }, nextStep: 4 };
    }
    if (step === 4) {
      allow(['practice_name', 'practice_lang', 'client_count']);
      return {
        pro: {
          practice_name: text(answers.practice_name, 120),
          practice_lang: answers.practice_lang == null ? null : oneOf(answers.practice_lang, LANGS),
          client_count: answers.client_count == null ? null : oneOf(answers.client_count, CLIENT_COUNTS),
        },
        nextStep: PRO_STEPS,
      };
    }
    throw new Invalid('invalid_step');
  }
  throw new Invalid('invalid_kind');
}

async function sessionUser(token) {
  try {
    const { data, error } = await service().auth.getUser(token);
    const u = data?.user;
    if (error || !u?.id || !u?.email) return null;
    return { id: u.id, email: String(u.email).trim().toLowerCase() };
  } catch (_) { return null; }
}

// No .single() on tokens: an email may have several rows (renewals, two tiers).
// Premium: the household's rows, by the verified email (as before).
// Pro (V3-P3B, owner 22.12.2026, D-PRO-9 6A): only the rows OWNED by this
// account (tokens.user_id), never rows that merely carry the same address.
async function accessByTier(user) {
  const { data, error } = await service().from('tokens').select('expires_at, tier').eq('email', user.email).order('expires_at', { ascending: false });
  if (error) throw Object.assign(new Error('tokens lookup failed'), { status: 503 });
  let proRows = [];
  if (featureOn('pro')) {
    // '*': paid_until (V3-P3C) caps a row with a payment outstanding (V3-P3D)
    const { data: own, error: oErr } = await service().from('tokens').select('*').eq('user_id', user.id).eq('tier', 'pro').order('expires_at', { ascending: false });
    if (oErr) throw Object.assign(new Error('tokens lookup failed'), { status: 503 });
    proRows = own || [];
  }
  return {
    premium: accessFromRows((data || []).filter(r => (r.tier || 'premium') === 'premium')),
    pro: accessFromRows(proRows),
  };
}

async function loadAccount(db, user) {
  const { data: profile, error: pErr } = await db.from('profiles').select('*').eq('user_id', user.id).maybeSingle();
  if (pErr) throw Object.assign(new Error('profiles read failed'), { status: 503 });
  let pro = null;
  if (profile?.kind === 'pro') {
    const { data, error } = await db.from('professional_profiles').select('*').eq('user_id', user.id).maybeSingle();
    if (error) throw Object.assign(new Error('professional_profiles read failed'), { status: 503 });
    // who verified is internal (the administrator's email): never in an answer or an export
    if (data) { const { verified_by, ...own } = data; pro = own; }
  }
  const access = await accessByTier(user);
  const proEnabled = featureOn('pro');
  // V3-P2: what a verified professional may use now ([] = no verified occupation)
  const occEnabled = featureOn('occupations');
  const proAllows = occEnabled && pro?.status === 'verified' ? await loadAllows(service(), user.id) : null;
  // counters for the in-app notices (account box, dashboard)
  let occSummary = null;
  if (occEnabled && pro) {
    const occs = await loadOccupations(service(), [user.id]);
    const soon = Date.now() + OCC_NOTICE_DAYS * 24 * HOUR;
    const n = f => occs.filter(f).length;
    occSummary = { total: occs.length, ...Object.fromEntries(['declared', 'pending', 'rejected', 'suspended'].map(s => [s, n(o => o.status === s)])),
      verified: n(o => o.status === 'verified' && Date.parse(o.reverify_by) > Date.now()), expiring: n(o => o.status === 'verified' && Date.parse(o.reverify_by) < soon) };
  }
  const next = accountRoute({ profile, pro, premium: access.premium, proAccess: access.pro, proEnabled, proAllows });
  return { email: user.email, profile: profile || null, pro, premium: access.premium, proAccess: access.pro, ...(occEnabled && pro ? { proAllows: proAllows || [], occSummary } : {}), features: { pro: proEnabled, ...(occEnabled ? { occupations: true } : {}), ...(featureOn('catalog') ? { catalog: true } : {}), household: featureOn('household'), sync: featureOn('sync') }, next };
}

function fail(res, status, error) { return res.status(status).json({ error }); }

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!featureOn('accounts')) return fail(res, 404, 'not_enabled');
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return fail(res, 405, 'method_not_allowed');
  }
  const token = bearerToken(req);
  if (!token) return fail(res, 401, 'invalid_session');
  const user = await sessionUser(token);
  if (!user) return fail(res, 401, 'invalid_session');
  const db = asUser(token);

  try {
    if (req.method === 'GET') return res.status(200).json(await loadAccount(db, user));

    const { allowed, retryAfterSec } = checkRateLimit(`acct-write:${user.id}`, WRITE_MAX, HOUR);
    if (!allowed) { res.setHeader('Retry-After', String(retryAfterSec)); return res.status(429).json({ error: 'rate_limited', retryAfterSec }); }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const current = await loadAccount(db, user);
    let profile = current.profile;

    switch (body.action) {
      case 'start': {
        const kind = body.kind;
        if (kind !== 'premium' && kind !== 'pro') return fail(res, 400, 'invalid_kind');
        if (kind === 'pro' && !featureOn('pro')) return fail(res, 404, 'not_enabled');
        const lang = LANGS.includes(body.lang) ? body.lang : null;
        if (!profile) {
          const { error } = await db.from('profiles').insert({ user_id: user.id, kind, lang, plan_lang: lang, onboarding_step: 1 });
          if (error) return fail(res, 503, 'write_failed');
        } else if (profile.kind !== kind) {
          if (profile.onboarding_done) return fail(res, 409, 'kind_locked');
          const { error } = await db.from('profiles').update({ kind, onboarding_step: 1 }).eq('user_id', user.id);
          if (error) return fail(res, 503, 'write_failed');
        }
        if (kind === 'pro') {
          const { error } = await db.from('professional_profiles').upsert({ user_id: user.id }, { onConflict: 'user_id', ignoreDuplicates: true });
          if (error) return fail(res, 503, 'write_failed');
        }
        break;
      }
      case 'save': {
        if (!profile) {
          // A Premium buyer is sent straight to step 1 (accountRoute: premium found,
          // no profile) and the questionnaire never sends 'start' for them, so the
          // first answer creates their Premium profile. Anyone else must choose first.
          if (!current.premium.found) return fail(res, 409, 'no_profile');
          const lang = LANGS.includes(body.lang) ? body.lang : null;
          const { error } = await db.from('profiles')
            .upsert({ user_id: user.id, kind: 'premium', lang, plan_lang: lang, onboarding_step: 1 }, { onConflict: 'user_id', ignoreDuplicates: true });
          if (error) return fail(res, 503, 'write_failed');
          profile = (await loadAccount(db, user)).profile;
          if (!profile) return fail(res, 503, 'write_failed');
        }
        if (!Number.isInteger(body.step)) return fail(res, 400, 'invalid_step');
        if (profile.kind === 'pro' && !featureOn('pro')) return fail(res, 404, 'not_enabled');
        const proStatus = current.pro?.status || 'draft';
        if (profile.kind === 'pro' && proStatus !== 'draft' && proStatus !== 'rejected' && body.step !== 2 && body.step !== 4) {
          return fail(res, 409, 'pro_submitted'); // pending/verified: only data/practice edits (verified → re-verification)
        }
        const v = validateStep(profile.kind, body.step, body.answers);
        if (v.occupations) {
          if (!featureOn('occupations')) return fail(res, 400, 'invalid_field');
          if (!(await loadOccupations(service(), [user.id])).length) return fail(res, 400, 'occupation_required');
        }
        // with occupations the profession follows from them (api/pro-occupations.js)
        if (v.pro?.profession !== undefined && featureOn('occupations')) return fail(res, 400, 'invalid_field');
        if (v.pro && v.pro.registration_no === null && current.pro?.profession === 'dietitian' && body.step === 2) {
          return fail(res, 400, 'registration_required');
        }
        if (v.pro) {
          const { error } = await db.from('professional_profiles').update(v.pro).eq('user_id', user.id);
          if (error) return fail(res, 503, 'write_failed');
        }
        const patch = { ...(v.profile || {}) };
        if (!profile.onboarding_done) patch.onboarding_step = Math.max(profile.onboarding_step || 1, v.nextStep);
        // Premium buyer reaching the payment step with access already active: done (CA-1.4)
        if (profile.kind === 'premium' && v.nextStep >= PREMIUM_STEPS && current.premium.active) patch.onboarding_done = true;
        const { error } = await db.from('profiles').update(patch).eq('user_id', user.id);
        if (error) return fail(res, 503, 'write_failed');
        break;
      }
      case 'submit_pro': {
        if (profile?.kind !== 'pro' || !featureOn('pro')) return fail(res, 409, 'not_pro');
        const p = current.pro || {};
        if (p.status !== 'draft' && p.status !== 'rejected') return fail(res, 409, 'already_submitted');
        if (!p.profession || !p.full_name || !p.declaration_at) return fail(res, 400, 'incomplete');
        if (p.profession === 'dietitian' && !p.registration_no) return fail(res, 400, 'registration_required');
        // at least one checked document (V3-F2, api/pro-documents.js) — spec §10.2 step 3
        const { count, error: cErr } = await db.from('pro_documents').select('id', { count: 'exact', head: true }).eq('user_id', user.id);
        if (cErr) return fail(res, 503, 'unavailable');
        if (!count) return fail(res, 400, 'documents_required');
        if (featureOn('occupations')) {
          // every declared occupation is sent with its own evidence (spec §3.3)
          const occs = await loadOccupations(service(), [user.id]);
          const sent = occs.filter(o => o.status === 'declared');
          if (!occs.some(o => ['declared', 'pending', 'verified'].includes(o.status))) return fail(res, 400, 'occupation_required');
          const today = new Date().toISOString().slice(0, 10);
          const bare = sent.filter(o => !hasEvidence(o, today));
          if (bare.length) {
            // one refused before and given up (it cannot be deleted) does not hold back the others
            const { data: seen, error: sErr } = await service().from('pro_occupation_reviews').select('occupation_id').eq('user_id', user.id).in('occupation_id', bare.map(o => o.id));
            if (sErr) return fail(res, 503, 'unavailable');
            if (bare.length === occs.filter(o => ['declared', 'pending', 'verified'].includes(o.status)).length || bare.some(o => !seen.some(r => r.occupation_id === o.id))) return fail(res, 400, 'evidence_required');
          }
          for (const o of sent.filter(x => !bare.includes(x))) orThrow(await service().from('pro_occupations').update({ status: 'pending' }).eq('id', o.id).eq('user_id', user.id).eq('status', 'declared').select('id'));
        }
        const { error } = await db.from('professional_profiles').update({ status: 'pending' }).eq('user_id', user.id);
        if (error) return fail(res, 503, 'write_failed');
        const { error: e2 } = await db.from('profiles').update({ onboarding_done: true }).eq('user_id', user.id);
        if (e2) return fail(res, 503, 'write_failed');
        break;
      }
      case 'settings': {
        if (!profile) return fail(res, 409, 'no_profile');
        const patch = {};
        if (body.lang !== undefined) patch.lang = oneOf(body.lang, LANGS);
        if (body.plan_lang !== undefined) patch.plan_lang = oneOf(body.plan_lang, LANGS);
        if (body.display_name !== undefined) patch.display_name = text(body.display_name, 80);
        if (!Object.keys(patch).length) return fail(res, 400, 'nothing_to_save');
        const { error } = await db.from('profiles').update(patch).eq('user_id', user.id);
        if (error) return fail(res, 503, 'write_failed');
        break;
      }
      case 'consent': {
        const kind = oneOf(body.kind, CONSENT_KINDS);
        const version = text(body.text_version, 40, { required: true });
        const { error } = await db.from('consents').insert({ user_id: user.id, kind, text_version: version });
        if (error) return fail(res, 503, 'write_failed');
        break;
      }
      case 'withdraw': {
        if (!Number.isInteger(body.id) || body.id < 1) return fail(res, 400, 'invalid_field');
        const { data, error } = await db.from('consents').update({ withdrawn_at: new Date().toISOString() })
          .eq('id', body.id).eq('user_id', user.id).is('withdrawn_at', null).select('id');
        if (error) return fail(res, 503, 'write_failed');
        if (!data || data.length === 0) return fail(res, 404, 'not_found');
        break;
      }
      case 'logout_all': {
        const { error } = await service().auth.admin.signOut(token, 'global');
        if (error) return fail(res, 503, 'logout_failed');
        return res.status(200).json({ ok: true });
      }
      case 'export': {
        // GDPR art. 15 / 20 (CA-1.6): everything we hold about THIS account, as
        // JSON. Personal tables through the user's token (RLS); purchase rows
        // and verification decisions through the service key, on this user only.
        const svc = service();
        const pick = async (q, label) => { const { data, error } = await q; if (error && !['42P01', 'PGRST205'].includes(error.code)) throw Object.assign(new Error(`${label} read failed`), { status: 503 }); return data || []; };
        const [consents, subscriptions, documents, purchases, reviews, syncPlan, syncWeeks, syncVersions, syncItems, syncImports] = await Promise.all([
          pick(db.from('consents').select('kind, text_version, granted_at, withdrawn_at').eq('user_id', user.id).order('granted_at'), 'consents'),
          pick(db.from('subscriptions').select('tier, linked_at').eq('user_id', user.id), 'subscriptions'),
          pick(db.from('pro_documents').select('original_name, mime, size_bytes, created_at').eq('user_id', user.id).order('created_at'), 'documents'),
          // V3-P3B: this account's purchases: by address (not another account's), plus its own Pro rows under an earlier address
          featureOn('pro')
            ? Promise.all([
                pick(svc.from('tokens').select('tier, subscription_status, expires_at, current_period_start, current_period_end, cancel_at_period_end, canceled_at, email').eq('email', user.email).or(`user_id.is.null,user_id.eq.${user.id}`), 'purchases'),
                pick(svc.from('tokens').select('tier, subscription_status, expires_at, current_period_start, current_period_end, cancel_at_period_end, canceled_at, email').eq('user_id', user.id).neq('email', user.email), 'purchases'),
              ]).then(([a, b]) => [...a, ...b].map(({ email, ...r }) => r).sort((x, y) => (y.expires_at ?? Infinity) - (x.expires_at ?? Infinity)))
            : pick(svc.from('tokens').select('tier, subscription_status, expires_at, current_period_start, current_period_end, cancel_at_period_end, canceled_at').eq('email', user.email).order('expires_at', { ascending: false }), 'purchases'),
          pick(svc.from('pro_reviews').select('action, reason, created_at').eq('user_id', user.id).order('created_at'), 'reviews'),
          // V3-D3: the planner data synced with the account (missing tables = sync never installed)
          pick(db.from('sync_plan').select('slots, saved_at, updated_at').eq('user_id', user.id), 'sync plan'),
          pick(db.from('sync_weeks').select('week, slots, saved_at, updated_at').eq('user_id', user.id).eq('removed', false).order('week'), 'sync weeks'),
          pick(db.from('sync_versions').select('slots, saved_at, reason, created_at').eq('user_id', user.id).eq('removed', false).order('id'), 'sync versions'),
          pick(db.from('sync_items').select('kind, item, val, updated_at').eq('user_id', user.id).eq('active', true).order('kind'), 'sync items'),
          pick(db.from('sync_imports').select('created_at, undone_at, counts').eq('user_id', user.id).order('created_at'), 'sync imports'),
        ]);
        // V3-F3: collaborations with a dietitian or trainer, read without side effects
        // (pc_export logs nothing). Not installed yet (PGRST202 / 42883) = nothing to export.
        const pro = await db.rpc('pc_export');
        if (pro.error && !['PGRST202', '42883', '42P01', 'PGRST205'].includes(pro.error.code)) throw Object.assign(new Error('collaborations read failed'), { status: 503 });
        const collaborations = pro.error ? { as_client: [], as_professional: [] } : (pro.data || { as_client: [], as_professional: [] });
        // V3-CAT1: what the professional catalogue holds about the caller (reviews, requests, observations)
        const cat = await db.rpc('pc_cat_export');
        if (cat.error && !['PGRST202', '42883', '42P01', 'PGRST205'].includes(cat.error.code)) throw Object.assign(new Error('catalogue read failed'), { status: 503 });
        const strip = o => { if (!o) return null; const { user_id, ...rest } = o; return rest; };
        // V3-P2 (missing tables = never installed, so nothing is held)
        const [occupations, occReviews, docAccess] = await Promise.all([
          pick(svc.from('pro_occupations').select('id, occupation, specializations, other_sport, practice_country, status, granted_tier, practice_right, register_name, register_no, register_url, register_checked_at, reason, verified_at, reverify_by, created_at, updated_at').eq('user_id', user.id).order('created_at'), 'occupations'),
          pick(svc.from('pro_occupation_reviews').select('occupation, practice_country, action, granted_tier, practice_right, register_name, register_no, register_url, reason, created_at').eq('user_id', user.id).order('created_at'), 'occupation reviews'),
          pick(svc.from('pro_document_access_log').select('document_id, created_at').eq('user_id', user.id).order('created_at'), 'document access'),
        ]);
        const credentials = occupations.length
          ? await pick(svc.from('pro_credentials').select('occupation_id, kind, issuer, credential_no, issued_on, valid_until, status, checked_at, created_at').in('occupation_id', occupations.map(o => o.id)).order('created_at'), 'credentials') : [];
        return res.status(200).json({
          format: 'meal-planner-account-export', version: 1, exported_at: new Date().toISOString(),
          account: { email: user.email },
          profile: strip(current.profile), professional_profile: strip(current.pro),
          consents, subscriptions, purchases, pro_documents: documents,
          // who verified is internal (the owner's email): only the decision, date and reason are yours
          pro_verification_history: reviews,
          pro_occupations: occupations.map(({ id, ...o }) => ({ ...o, evidence: credentials.filter(c => c.occupation_id === id).map(({ occupation_id, ...c }) => c) })),
          pro_occupation_history: occReviews,
          pro_document_views: docAccess, // each time the administrator was given a link to a document of yours
          synced_planner: {
            current_plan: syncPlan[0] || null, history_weeks: syncWeeks, other_versions: syncVersions,
            favorites: syncItems.filter(i => i.kind === 'fav'), likes_dislikes: syncItems.filter(i => i.kind === 'taste'),
            pantry: syncItems.filter(i => i.kind === 'pantry'), imports: syncImports,
          },
          // with a dietitian or trainer: as their client, and (for a professional) as the one who invited
          professional_collaborations: collaborations,
          ...(cat.error || !cat.data ? {} : { professional_catalogue: cat.data }),
          note: 'Payment and invoice records are kept by Stripe; files of uploaded documents are not included (only their list).',
        });
      }
      default:
        return fail(res, 400, 'invalid_action');
    }
    return res.status(200).json(await loadAccount(db, user));
  } catch (e) {
    if (e instanceof Invalid) return fail(res, 400, e.code);
    if (e?.public && e.status !== 503) return fail(res, e.status, e.public);
    console.error('[account] error:', e?.message);
    return fail(res, e?.status === 503 ? 503 : 500, e?.status === 503 ? 'unavailable' : 'internal_error');
  }
}
