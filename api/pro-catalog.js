// /api/pro-catalog.js
// V3-CAT1: the professional catalogue of foods and recipes. Behind its own
// feature switch `catalog` (needs `pro`): with it off every call answers
// 404 { error: 'not_enabled' } and nothing is read or written; Premium, the rest
// of Pro and the public recipes do not depend on it.
//
//   GET  ?view=me | search | item | plan | queue | review | people | journal | kitchen | history | goals
//   POST { action: put | request | note | decide | revoke | admin | kitchen_save |
//          kitchen_archive | own_save | own_archive | goals_set, … }   (the last ones: V3-CAT2)
//
// Needs `Authorization: Bearer <access_token>`. Every read and change is a
// database function called WITH THE USER'S TOKEN: the database checks the
// professional, the consents, the reviewer's role and the approval of the exact
// version. The service key only checks that the session is valid. Answers are
// never cached and the catalogue is never written to a public page.
import { createClient } from '@supabase/supabase-js';
import { checkRateLimit } from './_lib/rateLimiter.js';
import { bearerToken } from './_lib/verifiedIdentity.js';
import { featureOn } from './_lib/features.js';
import { planAction, planRead, mapDbError, Invalid } from './_lib/proCatalog.js';

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const HOUR = 60 * 60 * 1000;
export const LIMITS = { write: 300, read: 1500 };   // per hour, per account

function supabaseDeps() {
  const make = extra => createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { ...NO_SESSION, ...extra });
  return {
    async getUser(token) {
      try {
        const { data, error } = await make().auth.getUser(token);
        return error || !data?.user?.id ? null : { id: data.user.id };
      } catch (_) { return null; }
    },
    rpc: (token, fn, args) => make({ global: { headers: { Authorization: `Bearer ${token}` } } }).rpc(fn, args),
  };
}
const fail = (res, status, error) => res.status(status).json({ error });
const parse = b => { if (typeof b !== 'string') return b; try { return JSON.parse(b); } catch (_) { return null; } };

export function createHandler(deps = supabaseDeps()) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    if (!featureOn('catalog')) return fail(res, 404, 'not_enabled');
    const get = req.method === 'GET';
    if (!get && req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return fail(res, 405, 'method_not_allowed'); }
    const token = bearerToken(req);
    const user = token ? await deps.getUser(token) : null;
    if (!user) return fail(res, 401, 'invalid_session');
    const r = checkRateLimit(`cat-${get ? 'read' : 'write'}:${user.id}`, get ? LIMITS.read : LIMITS.write, HOUR);
    if (!r.allowed) { res.setHeader('Retry-After', String(r.retryAfterSec)); return res.status(429).json({ error: 'rate_limited', retryAfterSec: r.retryAfterSec }); }
    let plan;
    try { plan = get ? planRead(req.query || {}) : planAction(parse(req.body)); } catch (e) {
      if (!(e instanceof Invalid)) console.error('[pro-catalog] invalid request', e?.name || '');
      return fail(res, 400, e instanceof Invalid ? e.code : 'invalid_body');
    }
    const { data, error } = await deps.rpc(token, plan.fn, plan.args);
    if (error) {
      const m = mapDbError(error);
      if (m.status === 500) console.error('[pro-catalog] failed', plan.fn, error.code || '');
      return fail(res, m.status, m.error);
    }
    return res.status(200).json(get ? data : { ok: true, result: data ?? null });
  };
}

export default createHandler();
