// STAGED — NOT APPLIED (SEC-001 option B, 2026-11-26). Offline: the Supabase RPC
// is simulated by a fetch stub that keeps ONE shared counter (what the SQL
// function does globally); any non-local URL is refused.
//   node --test docs/autonomous/reports/staged/SEC-001/tests/rate-limiter-durable.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../..');
const STAGED = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../api/_lib/rateLimiterDurable.js');
// Assemble the module next to the live in-memory limiter in a gitignored scratch dir.
const DIR = path.join(ROOT, 'scratch_phase2/sec001-durable');
fs.mkdirSync(DIR, { recursive: true });
fs.copyFileSync(path.join(ROOT, 'api/_lib/rateLimiter.js'), path.join(DIR, 'rateLimiter.js'));
fs.copyFileSync(STAGED, path.join(DIR, 'rateLimiterDurable.js'));

process.env.SUPABASE_URL = 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'offline-test-placeholder';
process.env.ANALYTICS_HASH_SALT = 'offline-salt';

let mode = 'ok';
const counters = new Map();
const bodies = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (!u.startsWith('http://127.0.0.1:9/')) throw new Error('blocked non-local fetch: ' + u);
  const body = JSON.parse(init.body || '{}');
  bodies.push(body);
  if (mode === 'error') return new Response(JSON.stringify({ message: 'db down' }), { status: 500, headers: { 'content-type': 'application/json' } });
  if (mode === 'slow') await new Promise(r => setTimeout(r, 2000));
  const c = (counters.get(body.p_key) || 0) + 1; counters.set(body.p_key, c);
  const row = c > body.p_limit ? { allowed: false, retry_after_sec: 42 } : { allowed: true, retry_after_sec: 0 };
  return new Response(JSON.stringify([row]), { status: 200, headers: { 'content-type': 'application/json' } });
};
const { checkRateLimitDurable, hashKey } = await import(pathToFileURL(path.join(DIR, 'rateLimiterDurable.js')).href);

test('the global (DB) counter decides: 3 allowed, 4th refused with retry-after', async () => {
  mode = 'ok';
  // a large in-memory limit stands in for "requests spread over many instances"
  const k = 'a@example.com';
  const r = [];
  for (let i = 0; i < 4; i++) {
    counters.set(hashKey(k), counters.get(hashKey(k)) || 0);
    r.push(await checkRateLimitDurable(k, 3, 3600_000));
  }
  assert.deepEqual(r.map(x => x.allowed), [true, true, true, false]);
  assert.equal(r[3].source, 'memory', 'the 4th is already stopped by the local first line');
  // simulate another instance (fresh memory) for the same key: the DB says no
  counters.set(hashKey('b@example.com'), 3);
  const other = await checkRateLimitDurable('b@example.com', 3, 3600_000);
  assert.equal(other.allowed, false);
  assert.equal(other.source, 'db');
  assert.equal(other.retryAfterSec, 42);
});

test('no raw email leaves the handler: the RPC key is an HMAC hash', async () => {
  mode = 'ok'; bodies.length = 0;
  await checkRateLimitDurable('private.person@example.com', 5, 60_000);
  assert.ok(bodies.length >= 1);
  for (const b of bodies) {
    assert.match(b.p_key, /^[0-9a-f]{64}$/);
    assert.ok(!JSON.stringify(b).includes('private.person'));
  }
});

test('DB error → falls back to the in-memory limit (fail-open, never throws)', async () => {
  mode = 'error';
  const r = await checkRateLimitDurable('c@example.com', 2, 60_000);
  assert.equal(r.allowed, true);
  assert.equal(r.source, 'memory');
  await checkRateLimitDurable('c@example.com', 2, 60_000);
  const third = await checkRateLimitDurable('c@example.com', 2, 60_000);
  assert.equal(third.allowed, false, 'in-memory limit still enforced during the outage');
});

test('slow DB → times out and falls back within the budget', async () => {
  mode = 'slow';
  const t0 = Date.now();
  const r = await checkRateLimitDurable('d@example.com', 2, 60_000, { timeoutMs: 150 });
  assert.equal(r.source, 'memory');
  assert.ok(Date.now() - t0 < 1500, 'did not wait for the slow DB');
});
