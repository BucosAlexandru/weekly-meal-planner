// /api/sync.js
// V3-D3: the planner's data on every device of one account (plan phase D,
// package D3; spec V3 §2.3). Behind the `sync` feature switch (needs
// `accounts`): with it off every call answers 404 { error: 'not_enabled' } and
// nothing is read or written.
//
//   GET  ?since=<rev>                       → what changed after that revision
//                                            (0 = everything); also says whether
//                                            the account may save (Premium) and
//                                            the import that can still be undone
//   POST { action:'push', plan?, items?, weeks?, import? }
//                                          → one batch of changes, all or nothing
//   POST { action:'undo_import', id }       → removes what that import added (30 days)
//
// Needs `Authorization: Bearer <access_token>` from the account sign-in
// (api/verify-access.js). Every call runs as a database function WITH THE
// USER'S TOKEN, so the database decides (auth.uid(), Premium, RLS; see
// docs/autonomous/reports/staged/V3-D3/02-migration.sql). The service key is
// used only to check that the session is still valid (Auth getUser). No email
// or user id from the request is ever trusted for identity.
import { createClient } from '@supabase/supabase-js';
import { checkRateLimit } from './_lib/rateLimiter.js';
import { bearerToken } from './_lib/verifiedIdentity.js';
import { featureOn } from './_lib/features.js';
import { planRequest, mapDbError, Invalid } from './_lib/sync.js';

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const HOUR = 60 * 60 * 1000;
// per hour and account: a device checks every 30 s while the page is open
// (120/h) and saves a few seconds after each change; room for several devices
export const LIMITS = { read: 1500, write: 900 };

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
    async rpc(token, fn, args) {
      const { data, error } = await asUser(token).rpc(fn, args);
      return { data, error };
    },
  };
}

const fail = (res, status, error) => res.status(status).json({ error });
const limited = (res, r) => { res.setHeader('Retry-After', String(r.retryAfterSec)); return res.status(429).json({ error: 'rate_limited', retryAfterSec: r.retryAfterSec }); };

/** The route, with its database/auth access injectable (tests, local server). */
export function createHandler(deps = supabaseDeps()) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (!featureOn('accounts') || !featureOn('sync')) return fail(res, 404, 'not_enabled');
    if (req.method !== 'GET' && req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return fail(res, 405, 'method_not_allowed'); }

    const token = bearerToken(req);
    if (!token) return fail(res, 401, 'invalid_session');
    const user = await deps.getUser(token);
    if (!user) return fail(res, 401, 'invalid_session');

    if (req.method === 'GET') {
      const r = checkRateLimit(`sync-read:${user.id}`, LIMITS.read, HOUR);
      if (!r.allowed) return limited(res, r);
      const raw = req.query?.since ?? '0';
      if (typeof raw !== 'string' || !/^\d{1,15}$/.test(raw)) return fail(res, 400, 'invalid_since');
      const { data, error } = await deps.rpc(token, 'sync_pull', { p_since: Number(raw) });
      if (error) { const m = mapDbError(error); if (m.status === 500) console.error('[sync] pull failed', error.code || ''); return fail(res, m.status, m.error); }
      return res.status(200).json(data);
    }

    const r = checkRateLimit(`sync-write:${user.id}`, LIMITS.write, HOUR);
    if (!r.allowed) return limited(res, r);
    const body = typeof req.body === 'string' ? safeJson(req.body) : req.body;
    let call;
    try { call = planRequest(body); } catch (e) { return fail(res, 400, e instanceof Invalid ? e.code : 'invalid_body'); }
    const { data, error } = await deps.rpc(token, call.fn, call.args);
    if (error) {
      const m = mapDbError(error);
      if (m.status === 500) console.error('[sync] change failed', call.fn, error.code || '');
      return fail(res, m.status, m.error);
    }
    return res.status(200).json({ ok: true, ...(data && typeof data === 'object' ? data : {}) });
  };
}

function safeJson(s) { try { return JSON.parse(s); } catch (_) { return null; } }

export default createHandler();
