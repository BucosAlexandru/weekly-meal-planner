-- SEC-005 · STEP 2 · MIGRATION (owner, production) — run only after 01 looks as expected.
-- Adds one NULLABLE column with no default: existing rows keep NULL ("never synced"),
-- which the webhook treats as "any read may write". The current production webhook
-- ignores unknown columns, so it keeps working unchanged until STEP 4.
-- Idempotent (if not exists). Transaction: all or nothing.
begin;
alter table public.tokens add column if not exists stripe_synced_at bigint;
comment on column public.tokens.stripe_synced_at is
  'ms epoch when the Stripe read behind the last subscription write started (SEC-005 ordering guard)';
commit;
