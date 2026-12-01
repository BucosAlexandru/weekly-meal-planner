-- STAGED — NOT APPLIED (SEC-001 option B, 2026-11-26).
-- Fixed window: up to 2x the limit can pass across a window boundary (accepted).
-- Durable, global rate limit on the EXISTING Supabase project (no new vendor,
-- no new secret). Apply only after owner approval, first on a non-production
-- project / branch. Fixed window per (key, window); one atomic upsert per call.
-- Keys are HMAC hashes (never raw emails) — see api/_lib/rateLimiterDurable.js.

create table if not exists public.api_rate_limits (
  key          text        not null,
  window_start timestamptz not null,
  count        integer     not null default 0,
  primary key (key, window_start)
);

-- RLS on and NO policies: anon / authenticated clients cannot read or write it.
-- Only the service role (api/ handlers) reaches it, through the function below.
alter table public.api_rate_limits enable row level security;

create or replace function public.rate_limit_hit(p_key text, p_limit integer, p_window_seconds integer)
returns table (allowed boolean, retry_after_sec integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  c integer;
begin
  insert into public.api_rate_limits (key, window_start, count)
  values (p_key, w, 1)
  on conflict (key, window_start) do update set count = public.api_rate_limits.count + 1
  returning public.api_rate_limits.count into c;

  -- opportunistic cleanup (~1% of calls): windows older than 2 days
  if random() < 0.01 then
    delete from public.api_rate_limits where window_start < now() - interval '2 days';
  end if;

  if c > p_limit then
    return query select false,
      greatest(1, ceil(extract(epoch from (w + make_interval(secs => p_window_seconds) - now())))::integer);
  else
    return query select true, 0;
  end if;
end;
$$;

revoke all on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;

-- Rollback:
--   drop function if exists public.rate_limit_hit(text, integer, integer);
--   drop table if exists public.api_rate_limits;
