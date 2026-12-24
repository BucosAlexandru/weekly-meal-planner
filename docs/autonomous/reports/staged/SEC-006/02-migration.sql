-- SEC-006 · STEP 2 · MIGRATION — idempotent, ordered Stripe webhook (owner brief 24.12.2026).
-- Run on the TEST project first ("meal-planner-preview"), never on "Planificator Mese"
-- (production) without the owner's approval. Run only after 01 looks as expected.
--
-- Why: Stripe delivers events late, twice, concurrently and out of order.
--   * Ordering used the read time in ms (SEC-005, tokens.stripe_synced_at): two
--     reads in the same millisecond, or on two servers whose clocks differ, are
--     not ordered. event.created has 1-second resolution and is the time of the
--     EVENT, not of the state written. Neither is used any more.
--     Now: a database SEQUENCE hands out a ticket BEFORE each Stripe read
--     (stripe_sync_ticket). Tickets are unique and strictly increasing for the
--     whole project, whatever the clocks. A row keeps the ticket of its last
--     write (tokens.stripe_sync_seq); a write carrying an older ticket is
--     refused, atomically, by the UPDATE's own filter and, as a second line, by
--     the trigger below. The refused delivery re-reads Stripe once with a new
--     ticket (reconciliation), so the newest read always ends up written.
--   * The same event id could be processed several times, also at the same time.
--     Now: a ledger (stripe_webhook_events) claims each event id with a lease;
--     a processed id is answered "done" without reading or writing anything, a
--     concurrent one "busy" (the webhook answers 409, Stripe retries later), a
--     failed attempt releases its lease so Stripe's retry runs.
--   * A re-delivered cancellation wrote expires_at = now again, moving the end of
--     an access that had already ended (and, with V3-P3C, the closing date of
--     suspended collaborations). Now: a row that grants no access never gets a
--     LATER expires_at.
--   * A Stripe customer on a row never changes (stripe:customer_fixed); the owner
--     of a row (user_id) already never changes (V3-P3B, pc:pro_owner_fixed).
-- Nothing here grants access. Premium and Pro readers are unchanged.
--
-- Deploy order: this migration, then the webhook. Either order is safe: without
-- the migration the webhook falls back to SEC-005 / SEC-002 (no ticket, no ledger).
-- Idempotent (if not exists / or replace). Transaction: all or nothing.
begin;

create sequence if not exists public.stripe_sync_seq as bigint;
revoke all on sequence public.stripe_sync_seq from public, anon, authenticated;

alter table public.tokens add column if not exists stripe_sync_seq bigint not null default 0;
-- One row per (customer, subscription): two concurrent first deliveries can no
-- longer both insert, and an older "active" read collides with the no-access row
-- a newer read wrote and is reconciled (review 24.12.2026, M2). Refuses to run
-- while duplicates exist (01-precheck: duplicate_subscription_rows).
do $$ begin
  if exists (select 1 from public.tokens where stripe_subscription_id is not null
             group by stripe_customer_id, stripe_subscription_id having count(*) > 1) then
    raise exception 'SEC-006: duplicate (stripe_customer_id, stripe_subscription_id) rows — resolve them first (01-precheck)';
  end if;
end $$;
create unique index if not exists tokens_customer_subscription_key
  on public.tokens (stripe_customer_id, stripe_subscription_id) where stripe_subscription_id is not null;

comment on column public.tokens.stripe_sync_seq is
  'SEC-006: ordering ticket of the Stripe read behind the last webhook write of this row (0 = never). A write with an older ticket is refused.';

create or replace function public.stripe_sync_ticket() returns bigint
language sql volatile security definer set search_path = public, pg_temp as
$$ select nextval('public.stripe_sync_seq') $$;

create table if not exists public.stripe_webhook_events (
  event_id          text primary key check (event_id ~ '^evt_[A-Za-z0-9_]{1,250}$'),
  event_type        text not null check (length(event_type) <= 100),
  event_created     bigint,
  first_received_at timestamptz not null default now(),
  attempts          integer not null default 1,
  lease_until       timestamptz,
  processed_at      timestamptz,
  outcome           text check (outcome is null or length(outcome) <= 200)
);
comment on table public.stripe_webhook_events is
  'SEC-006: one row per Stripe event id the webhook received. Server only (RLS on, no policy). No personal data.';
alter table public.stripe_webhook_events enable row level security;
revoke all on public.stripe_webhook_events from public, anon, authenticated;
grant select, insert, update on public.stripe_webhook_events to service_role;

-- 'new'  : process it (first delivery, or a retry after a failed / expired attempt)
-- 'done' : already processed — answer 200, read and write nothing
-- 'busy' : another delivery holds it right now — answer 409, Stripe retries later
-- Concurrent claims of one id serialize on the primary key: exactly one gets 'new'.
create or replace function public.stripe_event_claim(p_id text, p_type text, p_created bigint default null) returns text
language plpgsql volatile security definer set search_path = public, pg_temp as $fn$
declare r public.stripe_webhook_events;
begin
  insert into public.stripe_webhook_events (event_id, event_type, event_created, lease_until)
  values (p_id, p_type, p_created, clock_timestamp() + interval '2 minutes')
  on conflict (event_id) do nothing;
  if found then return 'new'; end if;
  select * into r from public.stripe_webhook_events where event_id = p_id for update;
  if r.processed_at is not null then return 'done'; end if;
  if r.lease_until is not null and r.lease_until > clock_timestamp() then return 'busy'; end if;
  update public.stripe_webhook_events set attempts = attempts + 1, lease_until = clock_timestamp() + interval '2 minutes'
   where event_id = p_id;
  return 'new';
end $fn$;

create or replace function public.stripe_event_finish(p_id text, p_outcome text default 'ok') returns void
language sql volatile security definer set search_path = public, pg_temp as
$$ update public.stripe_webhook_events set processed_at = clock_timestamp(), lease_until = null, outcome = left(p_outcome, 200)
    where event_id = p_id $$;

create or replace function public.stripe_event_release(p_id text) returns void
language sql volatile security definer set search_path = public, pg_temp as
$$ update public.stripe_webhook_events set lease_until = null where event_id = p_id and processed_at is null $$;

-- Second line of defence for every write path (the webhook filters the same way).
-- Named tokens_0_… so it runs BEFORE tokens_pro_settle (triggers fire by name).
-- The webhook's own writes carry a new ticket (stripe_sync_seq changes): for
-- them a stale or resurrecting write is skipped silently (the webhook then
-- reconciles). Any other writer (an admin in the SQL editor, a function) is
-- told so by an error instead of being dropped silently (review S5); an admin
-- may still extend an ended row on purpose.
create or replace function public.tokens_stripe_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $fn$
declare oe bigint; ne bigint; webhook boolean := new.stripe_sync_seq is distinct from old.stripe_sync_seq;
begin
  if old.stripe_customer_id is not null and new.stripe_customer_id is distinct from old.stripe_customer_id then
    raise exception 'stripe:customer_fixed' using errcode = 'P0001';
  end if;
  -- an older read never overwrites a newer one (the row is left as it is)
  if new.stripe_sync_seq < old.stripe_sync_seq then
    return null;
  end if;
  -- a row that grants no access never gets a later end (duplicate / late cancellation)
  if webhook and new.subscription_status in ('canceled', 'unpaid', 'incomplete_expired', 'incomplete', 'paused')
     and old.expires_at is not null and new.expires_at is not null then
    oe := case when old.expires_at < 1000000000000 then old.expires_at * 1000 else old.expires_at end;
    ne := case when new.expires_at < 1000000000000 then new.expires_at * 1000 else new.expires_at end;
    if ne > oe then new.expires_at := old.expires_at; end if;
  end if;
  -- an ended subscription is never written back to life by its own events
  if old.subscription_status in ('canceled', 'incomplete_expired')
     and new.stripe_subscription_id is not distinct from old.stripe_subscription_id
     and new.subscription_status is distinct from old.subscription_status then
    if webhook then return null; end if;
    raise exception 'stripe:ended_subscription' using errcode = 'P0001',
      hint = 'This subscription has ended in Stripe; a new subscription gets its own id.';
  end if;
  return new;
end $fn$;
drop trigger if exists tokens_0_stripe_guard on public.tokens;
create trigger tokens_0_stripe_guard before update on public.tokens
  for each row execute function public.tokens_stripe_guard();

revoke all on function public.stripe_sync_ticket() from public, anon, authenticated;
revoke all on function public.stripe_event_claim(text, text, bigint) from public, anon, authenticated;
revoke all on function public.stripe_event_finish(text, text) from public, anon, authenticated;
revoke all on function public.stripe_event_release(text) from public, anon, authenticated;
revoke all on function public.tokens_stripe_guard() from public, anon, authenticated;
grant execute on function public.stripe_sync_ticket() to service_role;
grant execute on function public.stripe_event_claim(text, text, bigint) to service_role;
grant execute on function public.stripe_event_finish(text, text) to service_role;
grant execute on function public.stripe_event_release(text) to service_role;

commit;
