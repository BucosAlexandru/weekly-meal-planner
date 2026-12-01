// STAGED — NOT APPLIED (SEC-001 option B, 2026-11-26).
// Proposed api/_lib/rateLimiterDurable.js: global rate limit on the existing
// Supabase project (supabase/rate_limit.sql), with the in-memory limiter kept as
// an always-on first line and as the fallback when the DB is slow or down.
//
// - Keys are HMAC-SHA256 hashed with ANALYTICS_HASH_SALT (already used by the
//   webhook, domain-separated) → no raw email is stored in the rate-limit table (GDPR).
// - Fail-open to the in-memory limit on DB error / timeout, so an outage of the
//   limiter never takes chat, coach or PDF down. AI endpoints stay behind
//   requirePremium either way.
// - Call sites change from `checkRateLimit(...)` to `await checkRateLimitDurable(...)`.
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { checkRateLimit as memoryLimit } from './rateLimiter.js';

let client = null;
function supabase() {
  if (client) return client;
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  return client;
}

// Domain-separated HMAC: never equal to the analytics email_hash of the same
// email (tables not linkable). No salt configured → no DB (memory only), so a
// guessable constant key is never stored.
export const hashKey = key =>
  crypto.createHmac('sha256', process.env.ANALYTICS_HASH_SALT).update('rate-limit:' + String(key)).digest('hex');

/**
 * @param {string} key      e.g. email or 'event:'+anonId
 * @param {number} limit    max requests per window
 * @param {number} windowMs window size
 * @returns {Promise<{allowed:boolean, retryAfterSec:number, source:'memory'|'db'}>}
 */
export async function checkRateLimitDurable(key, limit, windowMs, { timeoutMs = 800 } = {}) {
  const local = memoryLimit(key, limit, windowMs);
  if (!local.allowed) return { ...local, source: 'memory' };
  const db = process.env.ANALYTICS_HASH_SALT ? supabase() : null;
  if (!db) return { ...local, source: 'memory' };
  let timer;
  try {
    const call = db.rpc('rate_limit_hit', {
      p_key: hashKey(key),
      p_limit: limit,
      p_window_seconds: Math.max(1, Math.round(windowMs / 1000)),
    });
    const timeout = new Promise(resolve => { timer = setTimeout(() => resolve({ error: new Error('timeout') }), timeoutMs); });
    const { data, error } = await Promise.race([call, timeout]);
    if (error || data == null) return { ...local, source: 'memory' };
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) return { ...local, source: 'memory' };
    return { allowed: !!row.allowed, retryAfterSec: Number(row.retry_after_sec) || 0, source: 'db' };
  } catch {
    return { ...local, source: 'memory' };
  } finally {
    clearTimeout(timer);
  }
}
