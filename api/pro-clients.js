// /api/pro-clients.js
// V3 Pro: a professional's clients (plan phase F, packages F2–F5; spec V3
// §1.4, §1.5). Behind the `pro` feature switch (needs `accounts`): with it off
// every call answers 404 { error: 'not_enabled' } and nothing is read or written.
//
//   GET  ?view=home&week=YYYY-MM-DD           → the professional's dashboard
//   GET  ?view=client&id=<link>&week=…        → one client's card (logged; the
//                                               client sees the log)
//   GET  ?view=lapse                          → a professional whose Pro ended: suspended /
//                                               closed collaborations and the closing date
//   GET  ?view=mine&week=…                    → the client's page: their
//                                               professionals, consents, plans
//   POST { action:'preview', token }          → what an invitation link leads to,
//                                               before signing in (no session)
//   POST { action:…, … }                      → one change (see _lib/proClients.js)
//
// Needs `Authorization: Bearer <access_token>` from the account sign-in
// (api/verify-access.js). Every read and change runs as a database function
// WITH THE USER'S TOKEN, so the database decides (auth.uid(), verification,
// Pro payment, consents; see docs/autonomous/reports/staged/V3-F3). The
// service key is used for two things only: checking that the session is still
// valid (Auth getUser) and the invitation preview, which shows the inviting
// professional's verified profile and the categories asked, nothing else.
// No email or user id from the body is ever trusted for identity.
import { createClient } from '@supabase/supabase-js';
import { checkRateLimit } from './_lib/rateLimiter.js';
import { bearerToken } from './_lib/verifiedIdentity.js';
import { featureOn } from './_lib/features.js';
import { planAction, planRead, mapDbError, hashToken, TOKEN_RE, Invalid } from './_lib/proClients.js';

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const HOUR = 60 * 60 * 1000;
// per hour, per account (preview: per address)
export const LIMITS = { write: 600, read: 1200, preview: 30 };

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
    // token null = the server itself (service role): the invitation preview only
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
    if (!featureOn('accounts') || !featureOn('pro')) return fail(res, 404, 'not_enabled');
    if (req.method !== 'GET' && req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return fail(res, 405, 'method_not_allowed'); }
    const body = req.method === 'POST' ? (typeof req.body === 'string' ? safeJson(req.body) : req.body) : null;

    // the invitation preview: no session (the invitee may not have an account yet)
    if (req.method === 'POST' && body?.action === 'preview') {
      const r = checkRateLimit(`pc-preview:${clientIp(req)}`, LIMITS.preview, HOUR);
      if (!r.allowed) return limited(res, r);
      if (Object.keys(body).some(k => k !== 'action' && k !== 'token')) return fail(res, 400, 'unknown_field');
      if (typeof body.token !== 'string' || !TOKEN_RE.test(body.token)) return res.status(200).json({ status: 'unknown' });
      const { data, error } = await deps.rpc(null, 'pc_invite_preview', { p_token_hash: hashToken(body.token) });
      if (error) { console.error('[pro-clients] preview failed', error.code || ''); return fail(res, 500, 'server'); }
      return res.status(200).json(data);
    }

    const token = bearerToken(req);
    if (!token) return fail(res, 401, 'invalid_session');
    const user = await deps.getUser(token);
    if (!user) return fail(res, 401, 'invalid_session');

    if (req.method === 'GET') {
      const r = checkRateLimit(`pc-read:${user.id}`, LIMITS.read, HOUR);
      if (!r.allowed) return limited(res, r);
      let plan;
      try { plan = planRead(req.query || {}); } catch (e) { return fail(res, 400, e instanceof Invalid ? e.code : 'invalid_query'); }
      const { data, error } = await deps.rpc(token, plan.fn, plan.args);
      if (error) { const m = mapDbError(error); if (m.status === 500) console.error('[pro-clients] read failed', plan.fn, error.code || ''); return fail(res, m.status, m.error); }
      return res.status(200).json(data);
    }

    const r = checkRateLimit(`pc-write:${user.id}`, LIMITS.write, HOUR);
    if (!r.allowed) return limited(res, r);
    let plan;
    try { plan = planAction(body); } catch (e) { return fail(res, 400, e instanceof Invalid ? e.code : 'invalid_body'); }
    const { data, error } = await deps.rpc(token, plan.fn, plan.args);
    if (error) {
      const m = mapDbError(error);
      if (m.status === 500) console.error('[pro-clients] action failed', plan.fn, error.code || '');
      return fail(res, m.status, m.error);
    }
    const out = { ok: true, result: data ?? null };
    if (plan.token) out.token = plan.token;   // the invitation secret: shown once, never stored in clear
    return res.status(200).json(out);
  };
}

function safeJson(s) { try { return JSON.parse(s); } catch (_) { return null; } }

export default createHandler();
