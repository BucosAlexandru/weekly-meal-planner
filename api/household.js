// /api/household.js
// V3 household (plan phase E, packages E1–E4; spec V3 §1.3 stage 3a). Behind
// the `household` feature switch (needs `accounts`): with it off every call
// answers 404 { error: 'not_enabled' } and nothing is read or written.
//
//   GET  ?week=YYYY-MM-DD (a Monday)        → the household as the caller sees it
//                                            (members, shared plan, list, votes;
//                                            invitations for administrators)
//   GET  ?rev=1                              → { rev } — cheap "anything new?" for
//                                            the page's polling (every few seconds)
//   POST { action:'preview', token }         → what an invitation link leads to,
//                                            before signing in (no session needed)
//   POST { action:…, …, view_week? }         → one change (see _lib/household.js);
//                                            with view_week the fresh state comes back
//
// Needs `Authorization: Bearer <access_token>` from the account sign-in
// (api/verify-access.js). Every change runs as a database function WITH THE
// USER'S TOKEN, so the database decides (auth.uid(), roles, Premium, RLS; see
// docs/autonomous/reports/staged/V3-E1/02-migration.sql). The service key is
// used for two things only: checking that the session is still valid
// (Auth getUser) and the link preview, which shows a household's name only.
// No email or user id from the body is ever trusted for identity.
import { createClient } from '@supabase/supabase-js';
import { checkRateLimit } from './_lib/rateLimiter.js';
import { bearerToken } from './_lib/verifiedIdentity.js';
import { featureOn } from './_lib/features.js';
import { planAction, mapDbError, hashToken, TOKEN_RE, Invalid } from './_lib/household.js';
import { isMondayIso } from '../public/js/household-core.js';

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const HOUR = 60 * 60 * 1000;
// per hour. read: polling every 4 s is 900/h per open tab; room for several tabs and devices of one person
export const LIMITS = { write: 900, read: 7200, preview: 30 };

function supabaseDeps() {
  const service = () => createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, NO_SESSION);
  const asUser = token => createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    ...NO_SESSION, global: { headers: { Authorization: `Bearer ${token}` } },
  });
  return {
    async getUser(token) {
      try {
        const { data, error } = await service().auth.getUser(token);
        return error || !data?.user?.id ? null : { id: data.user.id };
      } catch (_) { return null; }
    },
    // token null = the server itself (service role)
    async rpc(token, fn, args) {
      const db = token ? asUser(token) : service();
      const { data, error } = await db.rpc(fn, args);
      return { data, error };
    },
  };
}

const clientIp = req => String(req.headers?.['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
const fail = (res, status, error) => res.status(status).json({ error });
const limited = (res, r) => { res.setHeader('Retry-After', String(r.retryAfterSec)); return res.status(429).json({ error: 'rate_limited', retryAfterSec: r.retryAfterSec }); };

/** The route, with its database/auth access injectable (tests, local server). */
export function createHandler(deps = supabaseDeps()) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (!featureOn('accounts') || !featureOn('household')) return fail(res, 404, 'not_enabled');
    if (req.method !== 'GET' && req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return fail(res, 405, 'method_not_allowed'); }
    const body = req.method === 'POST' ? (typeof req.body === 'string' ? safeJson(req.body) : req.body) : null;

    // the link preview: no session (the invitee may not have an account yet)
    if (req.method === 'POST' && body?.action === 'preview') {
      const r = checkRateLimit(`hh-preview:${clientIp(req)}`, LIMITS.preview, HOUR);
      if (!r.allowed) return limited(res, r);
      if (Object.keys(body).some(k => k !== 'action' && k !== 'token')) return fail(res, 400, 'unknown_field');
      if (typeof body.token !== 'string' || !TOKEN_RE.test(body.token)) return res.status(200).json({ status: 'unknown' });
      const { data, error } = await deps.rpc(null, 'hh_invite_preview', { p_token_hash: hashToken(body.token) });
      if (error) { console.error('[household] preview failed', error.code || ''); return fail(res, 500, 'server'); }
      return res.status(200).json(data);
    }

    const token = bearerToken(req);
    if (!token) return fail(res, 401, 'invalid_session');

    // polling: one number, checked by the database with the user's token
    if (req.method === 'GET' && req.query?.rev !== undefined) {
      const r = checkRateLimit(`hh-read:${hashToken(token).slice(0, 32)}`, LIMITS.read, HOUR);
      if (!r.allowed) return limited(res, r);
      const { data, error } = await deps.rpc(token, 'hh_rev', {});
      if (error) return error.code === 'PGRST301' || /JWT/i.test(String(error.message)) ? fail(res, 401, 'invalid_session') : fail(res, 500, 'server');
      return res.status(200).json({ rev: data ?? null });
    }

    const user = await deps.getUser(token);
    if (!user) return fail(res, 401, 'invalid_session');

    if (req.method === 'GET') {
      const r = checkRateLimit(`hh-read:${user.id}`, LIMITS.read, HOUR);
      if (!r.allowed) return limited(res, r);
      const w = req.query?.week;
      if (!isMondayIso(w)) return fail(res, 400, 'invalid_week');
      const { data, error } = await deps.rpc(token, 'hh_state', { p_week: w });
      if (error) { const m = mapDbError(error); if (m.status === 500) console.error('[household] state failed', error.code || ''); return fail(res, m.status, m.error); }
      return res.status(200).json(data);
    }

    const r = checkRateLimit(`hh-write:${user.id}`, LIMITS.write, HOUR);
    if (!r.allowed) return limited(res, r);
    let plan;
    try { plan = planAction(body); } catch (e) { return fail(res, 400, e instanceof Invalid ? e.code : 'invalid_body'); }
    const { data, error } = await deps.rpc(token, plan.fn, plan.args);
    if (error) {
      const m = mapDbError(error);
      if (m.status === 500) console.error('[household] action failed', plan.fn, error.code || '');
      return fail(res, m.status, m.error);
    }
    const out = { ok: true, result: data ?? null };
    if (plan.token) out.token = plan.token;   // the invitation secret: shown once, never stored in clear
    if (body.view_week !== undefined) {
      if (!isMondayIso(body.view_week)) return res.status(200).json(out);
      const s = await deps.rpc(token, 'hh_state', { p_week: body.view_week });
      if (!s.error) out.state = s.data;
    }
    return res.status(200).json(out);
  };
}

function safeJson(s) { try { return JSON.parse(s); } catch (_) { return null; } }

export default createHandler();
