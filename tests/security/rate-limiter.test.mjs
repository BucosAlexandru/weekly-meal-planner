// SEC-001 — documents what the current (per-instance, in-memory) limiter does.
// A durable/global store is an owner decision (new infrastructure); see evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRateLimit } from '../../api/_lib/rateLimiter.js';

test('sliding window: N allowed, N+1 refused with retryAfter, keys independent, window expiry frees a slot', async () => {
  const k = `sec001-${Math.random()}`;
  for (let i = 0; i < 3; i++) assert.equal(checkRateLimit(k, 3, 200).allowed, true);
  const blocked = checkRateLimit(k, 3, 200);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);
  assert.equal(checkRateLimit(`${k}-other`, 3, 200).allowed, true, 'another key is not affected');
  await new Promise(r => setTimeout(r, 260));
  assert.equal(checkRateLimit(k, 3, 200).allowed, true, 'slot freed after the window');
});
