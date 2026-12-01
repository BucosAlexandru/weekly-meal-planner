# SEC-005 — Stripe read-time ordering: production steps (for the owner)

Nothing here has been run against Supabase or Stripe. The webhook change lives in `api/stripe-webhook.js` (factory, not committed); the owner runs the migration, and the webhook is deployed **after** it.

## What changes and why

Stripe delivers events late, twice or out of order. Since SEC-002 every event only triggers a fresh read of the subscription from Stripe, and the access written follows that current state. One race was left (R1): two deliveries read the subscription at different moments and write in the opposite order:

- a slow delivery read **active** just before the subscription became **unpaid**, writes last and would restore access;
- a slow delivery read **unpaid** just before the customer paid, writes last and would revoke paid access.

SEC-005 records in `tokens.stripe_synced_at` the moment (ms) the webhook **started reading Stripe**, and accepts a write only if that read is not older than the stored one. The latest read always wins.

**Which time is used, explicitly:** not the moment the webhook receives the event, and not the event's `created` time. A late or replayed old event re-reads the subscription now, so it writes the current state with a fresh read time — an old event can never push an old state. (Tests: "receipt time / event time are not the change time …", "replay of an old event …".)

Limits, stated: the time is the Vercel instance's clock; clocks differ by milliseconds while real subscription changes are seconds apart, and the SEC-002 guards (terminal states, never shortening a period, re-read on every event) stay as a second line of defence. Two reads in the same millisecond are not ordered against each other.

## Order of operations

| step | who | what | expected |
|---|---|---|---|
| 1 | owner | run `01-precheck-readonly.sql` (read-only) | `has_synced_at = false`; listed columns exist; server version ≥ 11 |
| 2 | owner | run `02-migration.sql` | `COMMIT`, no error |
| 3 | owner | run `03-postcheck-readonly.sql` (read-only) | `bigint`, nullable, no default, comment set, `synced_rows = 0` |
| 4 | owner (integration approval) | deploy the SEC-005 webhook (commit to `main`) | Vercel deployment success, CI green |
| 5 | owner | after the next real subscription event, run the second query of `03` again | `synced_rows` > 0 and growing |

Never deploy step 4 before steps 1–3 as a plan. The webhook is nevertheless safe if that happens by mistake: before the column exists PostgREST rejects it (PGRST204 / 42703) and the webhook retries the same write without the guard — exactly today's SEC-002 behaviour (test: "before the migration (no stripe_synced_at column) …").

## Rollback

1. Optional: redeploy the previous webhook. The SEC-005 webhook also works without the column, so this step is not required for safety.
2. Run `04-rollback.sql` (drops only the ordering column; no access data is lost).
3. Re-run `01-precheck-readonly.sql`: `has_synced_at = false`.

Rolling back only the webhook (keeping the column) is also safe: the old webhook ignores the column.

## Tests (offline, no network, placeholder keys)

`node --test tests/security/` — 94 tests, among them `tests/security/stripe-webhook-read-order.test.mjs` (15):
R1 in both directions (with the guard, plus a control run without it that shows the race is real), duplicate deliveries, late deliveries (checkout, invoice after cancellation), replay of an old event, cancellation with a stale read held across it, legitimate reactivation (unpaid → paid), renewal with a stale read held across it, late payment (past_due → paid), receipt time vs read time, behaviour before the migration, `.deleted` while Stripe is unreachable, and `stripe_synced_at` written on every write path. The SEC-002 suites run unchanged against a fake that models production today (no column).
