#!/usr/bin/env node
// SEC-006 mutation test: each mutant breaks ONE guarantee of the idempotent,
// ordered Stripe webhook (code or migration); the test suites must fail for
// every mutant ("killed"). A surviving mutant = a guarantee no test checks.
//   node scripts/mutation-sec006.mjs
// Webhook mutants are written to api/_mutant_stripe_webhook.js (a leading "_"
// is never a Vercel route) and loaded through WEBHOOK_UNDER_TEST; SQL mutants
// replace the staged migration for the run and the original is always restored.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEBHOOK = path.join(ROOT, 'api/stripe-webhook.js');
const MUTANT = path.join(ROOT, 'api/_mutant_stripe_webhook.js');
const MIGRATION = path.join(ROOT, 'docs/autonomous/reports/staged/SEC-006/02-migration.sql');
const WEB_TESTS = ['tests/security/stripe-webhook-idempotency.test.mjs', 'tests/security/stripe-webhook-read-order.test.mjs', 'tests/security/stripe-webhook-ordering.test.mjs'];
const DB_TESTS = ['tests/account/stripe-guard-db.test.mjs'];

const web = [
  ['W1 the ordering filter accepts an older ticket', '`stripe_sync_seq.lte.${order.seq}`', '`stripe_sync_seq.gte.0`'],
  ['W2 the ticket is taken AFTER the Stripe read', `  const order = await orderTicket();             // BEFORE the read
  const sub = await stripe.subscriptions.retrieve(subId);`, `  const sub = await stripe.subscriptions.retrieve(subId);
  const order = await orderTicket();`],
  ['W3 a stale subscription write is not reconciled', 'if (first?.stale) await reconcile(snapshot.id);', 'if (false) await reconcile(snapshot.id);'],
  ['W4 an ending write moves an ended access later', 'await guardedUpdate(upd, withoutExpiry(row), order, [target, ended]);', 'await guardedUpdate(upd, row, order, [target, ended]);'],
  ['W5 a processed event id is processed again', "if (claim === 'done') return", "if (false) return"],
  ['W6 a concurrent delivery of the same id is processed too', "if (claim === 'busy') return", "if (false) return"],
  ['W7 a failed attempt keeps its claim (Stripe retry blocked)', '    await settleEvent(event, claim, false);\n', '\n'],
  ['W8 paid_until = start of the unpaid period (no proof)', 'return Number.isFinite(start) ? Math.min(paidEnd, start) : paidEnd;', 'return Number.isFinite(start) ? start : paidEnd;'],
  ['W9 an ended subscription writes the customer\'s unlinked rows', 'if (!live) return [`stripe_subscription_id.eq.${subId}`];', 'if (!live) return [`stripe_subscription_id.is.null,stripe_subscription_id.eq.${subId}`];'],
  ['W10 the ledger is skipped altogether', '    claim = await claimEvent(event);', '    claim = null;'],
  ['W11 a NULL end on a subscription row is left lifetime', '    stillOpen: `expires_at.is.null,expires_at.gt.', '    stillOpen: `expires_at.gt.'],
  ['W12 an insert conflict is ignored (no reconciliation)', "if (error && error.code === '23505') return 'conflict';", "if (error && error.code === '23505') return 'inserted';"],
  ['W13 an ended subscription writes no row of its own (older active read wins)', 'if (TERMINAL.includes(sub.status) && order?.seq == null) return access;', 'if (TERMINAL.includes(sub.status)) return access;'],
  ['W14 a $0 invoice counts as paid', '.find(i => Number(i?.amount_paid) > 0)', '.find(i => true)'],
  ['W15 a subscription takes over a lifetime purchase', ',expires_at.not.is.null${tier', '${tier'],
  ['W16 a plan switch with an earlier end is refused', "const switched = priceId ? `,price_id.is.null,price_id.neq.${priceId}` : '';", "const switched = '';"],
  ['W17 a ticket failure is taken for a Stripe outage', '            if (e?.ticket) throw e;', ''],
  ['W18 a live write takes over every candidate row at once', '.eq(\'id\', cand[0].id), t)', ', t)'],
  ['W20 the takeover update drops the takeover conditions', 'const took = await guardedUpdate(one, row, order, [others]);', 'const took = await guardedUpdate(one, row, order, []);'],
  ['W19 an unpaid Pro row gets an owner', '...(owner && access.live ? { user_id: owner } : {}), expires_at: row.expires_at ?? Date.now() }', '...(owner ? { user_id: owner } : {}), expires_at: row.expires_at ?? Date.now() }'],
];
const sql = [
  ['S1 the trigger keeps an older ticket\'s write', 'if new.stripe_sync_seq < old.stripe_sync_seq then', 'if false then'],
  ['S2 an ended row may get a later end', 'if ne > oe then new.expires_at := old.expires_at; end if;', 'null;'],
  ['S3 the Stripe customer of a row may change', 'if old.stripe_customer_id is not null and new.stripe_customer_id is distinct from old.stripe_customer_id then', 'if false then'],
  ['S4 an ended subscription may come back to life', `  if old.subscription_status in ('canceled', 'incomplete_expired')
     and new.stripe_subscription_id is not distinct from old.stripe_subscription_id`, `  if false
     and new.stripe_subscription_id is not distinct from old.stripe_subscription_id`],
  ['S5 a processed event is claimed again', "if r.processed_at is not null then return 'done'; end if;", ''],
  ['S6 a held event is claimed by a second delivery', "if r.lease_until is not null and r.lease_until > clock_timestamp() then return 'busy'; end if;", ''],
  ['S7 clients may take tickets', 'grant execute on function public.stripe_sync_ticket() to service_role;', 'grant execute on function public.stripe_sync_ticket() to service_role, anon, authenticated;'],
  ['S9 two rows per subscription allowed', 'create unique index if not exists tokens_customer_subscription_key', 'create index if not exists tokens_customer_subscription_key'],
  ['S10 an admin re-activation of an ended subscription is dropped silently', 'if webhook then return null; end if;\n    raise exception', 'return null;\n    raise exception'],
  ['S8 the ledger is readable by clients', 'revoke all on public.stripe_webhook_events from public, anon, authenticated;', 'grant select on public.stripe_webhook_events to authenticated;'],
];

const run = (files, env = {}) => spawnSync(process.execPath, ['--test', ...files], { cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8', timeout: 600000 });
const results = [];
// baseline: the unmutated code passes
for (const [files, env] of [[WEB_TESTS, {}], [DB_TESTS, {}]]) {
  const r = run(files, env);
  if (r.status !== 0) { console.error('baseline FAILS — fix the suites first:\n' + r.stdout.slice(-3000)); process.exit(2); }
}
const original = fs.readFileSync(WEBHOOK, 'utf8');
try {
  for (const [name, from, to] of web) {
    if (original.split(from).length !== 2) { results.push([name, 'INVALID (pattern not found once)']); continue; }
    fs.writeFileSync(MUTANT, original.replace(from, to));
    const r = run(WEB_TESTS, { WEBHOOK_UNDER_TEST: 'api/_mutant_stripe_webhook.js' });
    results.push([name, r.status === 0 ? 'SURVIVED' : 'killed']);
  }
} finally { fs.rmSync(MUTANT, { force: true }); }
const migration = fs.readFileSync(MIGRATION, 'utf8');
try {
  for (const [name, from, to] of sql) {
    const m = migration.replace(/\r\n/g, '\n');
    if (m.split(from).length !== 2) { results.push([name, 'INVALID (pattern not found once)']); continue; }
    fs.writeFileSync(MIGRATION, m.replace(from, to));
    const r = run(DB_TESTS);
    results.push([name, r.status === 0 ? 'SURVIVED' : 'killed']);
  }
} finally { fs.writeFileSync(MIGRATION, migration); }

for (const [name, res] of results) console.log(`${res.padEnd(34)} ${name}`);
const bad = results.filter(([, r]) => r !== 'killed');
console.log(`\n${results.length - bad.length}/${results.length} mutants killed`);
process.exit(bad.length ? 1 : 0);
