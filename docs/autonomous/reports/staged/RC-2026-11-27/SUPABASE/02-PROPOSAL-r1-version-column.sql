-- PROPOSAL ONLY — DO NOT RUN without an explicit owner decision (production DB
-- change). Closes residual risk R1 of SEC-002 in BOTH directions: a slow
-- webhook delivery that read the subscription EARLIER can neither restore nor
-- revoke access written by a delivery that read it LATER.
--
-- Mechanism: every subscription write records when its Stripe read STARTED
-- (milliseconds, server clock, taken immediately before
-- stripe.subscriptions.retrieve). A write is accepted only if its read is not
-- older than the one already stored:
--     ... and (stripe_synced_at is null or stripe_synced_at <= :read_started_ms)
-- and it sets stripe_synced_at = :read_started_ms. Reads that started later
-- reflect a state at least as new, so the latest read always wins.
-- Caveat: Vercel instance clocks may differ by a few ms; that is far smaller
-- than the seconds between real subscription changes, and the existing
-- TERMINAL / notShorter guards stay as a second line of defence.
--
-- Order of operations (see LAUNCH_PACKAGE.md): 1) this migration, 2) deploy the
-- webhook version that writes stripe_synced_at (prepared after approval as
-- SEC-005; NOT written yet, so the current webhook keeps working unchanged:
-- an unused nullable column is invisible to it).
-- Rollback: `alter table public.tokens drop column stripe_synced_at;` after
-- rolling back the webhook.

begin;
alter table public.tokens add column if not exists stripe_synced_at bigint;
comment on column public.tokens.stripe_synced_at is
  'ms epoch when the Stripe read behind the last subscription write started (SEC-005 ordering guard)';
commit;
