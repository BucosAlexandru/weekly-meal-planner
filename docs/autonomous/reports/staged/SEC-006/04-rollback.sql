-- SEC-006 · ROLLBACK. Revert the webhook first is NOT required (it falls back to
-- SEC-005 / SEC-002 when these objects are missing). Drops only SEC-006 objects;
-- no access data is changed. The ledger's history is lost (it holds no personal data).
begin;
drop trigger if exists tokens_0_stripe_guard on public.tokens;
drop function if exists public.tokens_stripe_guard();
drop index if exists public.tokens_customer_subscription_key;
drop function if exists public.stripe_event_claim(text, text, bigint);
drop function if exists public.stripe_event_finish(text, text);
drop function if exists public.stripe_event_release(text);
drop table if exists public.stripe_webhook_events;
drop function if exists public.stripe_sync_ticket();
alter table public.tokens drop column if exists stripe_sync_seq;
drop sequence if exists public.stripe_sync_seq;
commit;
