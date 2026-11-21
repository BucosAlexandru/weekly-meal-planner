// AN-001 — analytics event contract (client emitters ↔ client ALLOWED ↔ api/event.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { collect, extractEmitted, parseClientAllowed, parseServerEvents } from './event-contract.lib.mjs';

const c = collect();
const emitted = [...new Set(c.emitted.map(e => e.event))].sort();

test('extractors: literal vs dynamic calls, comments ignored in the server list', () => {
  const r = extractEmitted(`mpTrack('a_b', {x:1}); window.mpTrack("c"); mpTrack(name, {}); notmpTrack('z')`, 'f.js');
  assert.deepEqual(r.literal.map(x => x.event), ['a_b', 'c']);
  assert.deepEqual(r.dynamic.map(x => x.expr), ['name']);
  assert.deepEqual(parseClientAllowed('var ALLOWED = { page_view: 1, x_y: 1 };'), ['page_view', 'x_y']);
  assert.deepEqual(parseServerEvents("const CLIENT_EVENTS = new Set([\n  'a',\n  // 'commented_out'\n  'b', // 'trailing'\n]);"), ['a', 'b']);
  assert.deepEqual(parseServerEvents("const CLIENT_EVENTS = new Set([\r\n  // x 'c' | 'd'\r\n  'a',\r\n]);"), ['a'], 'CRLF source');
});

test('the scan finds the known call sites (guards against a silently broken extractor)', () => {
  for (const ev of ['page_view', 'plan_generated', 'checkout_started', 'recipe_added_to_plan']) assert.ok(emitted.includes(ev), ev);
  assert.ok(c.scannedFiles >= 10, `scanned ${c.scannedFiles} files`);
});

test('every emitted event is whitelisted on the server (api/event.js CLIENT_EVENTS)', () => {
  const server = new Set(c.server);
  const missing = c.emitted.filter(e => !server.has(e.event)).map(e => `${e.event} @ ${e.file}:${e.line}`);
  assert.deepEqual(missing, [], 'these events would be rejected with 400 by /api/event');
});

test('every emitted event is in the client ALLOWED list (analytics.js would drop it)', () => {
  const client = new Set(c.client);
  const missing = c.emitted.filter(e => !client.has(e.event)).map(e => `${e.event} @ ${e.file}:${e.line}`);
  assert.deepEqual(missing, []);
});

test('client ALLOWED and server CLIENT_EVENTS are the same set (double whitelist in sync)', () => {
  assert.deepEqual([...new Set(c.client)].sort(), [...new Set(c.server)].sort());
});

test('server-only events cannot be sent from a browser', () => {
  assert.ok(c.serverOnly.some(s => s.event === 'subscription_active'), 'stripe webhook event found');
  const forgeable = c.serverOnly.filter(s => c.server.includes(s.event) || c.client.includes(s.event)).map(s => s.event);
  assert.deepEqual(forgeable, []);
});

test('no dynamic mpTrack(...) call escapes the static check', () => {
  assert.deepEqual(c.dynamic.map(d => `${d.file}:${d.line} ${d.expr}`), []);
});

test('whitelisted-but-never-emitted names are reported, not failed', t => {
  const unused = [...new Set([...c.server, ...c.client])].filter(e => !emitted.includes(e));
  if (unused.length) t.diagnostic(`whitelisted but never emitted: ${unused.join(', ')}`);
  assert.ok(Array.isArray(unused));
});
