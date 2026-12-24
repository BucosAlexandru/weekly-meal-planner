-- V3-P3D · STEP 2 · MIGRATION — cap on the past_due grace for Pro (owner's
-- decision 24.12.2026: "Da, 30 de zile"). STAGED ONLY. Nobody runs this
-- automatically. Run AFTER V3-P3C (and SEC-006), on the Supabase TEST project
-- first; production only after a separate approval. Idempotent and atomic.
-- Rollback: 04-rollback.sql.
--
-- Applies only while Stripe reports the payment outstanding (subscription_status
-- past_due / unpaid): the webhook also writes paid_until during a trial (the
-- trial start, nothing paid yet, for the 60 days of D-PRO-9), and a trial is
-- not an unpaid renewal (review 24.12.2026).
--
-- Until now a Pro row gave access while expires_at was in the future, also
-- while Stripe was retrying an unpaid renewal (past_due / unpaid): how long
-- that lasted depended only on the Stripe retry settings. Now the access of a
-- Pro row with a payment outstanding (tokens.paid_until set, V3-P3C) ends at
--     least(expires_at, paid_until + 30 days)
-- whatever Stripe does. Rows with paid_until null (paid up) and lifetime rows
-- are unchanged. The 60 days a suspended collaboration is kept still count from
-- paid_until (V3-P3C), so they now always end AFTER the access: suspended from
-- day 30, closed on day 60. A payment that recovers clears paid_until
-- (webhook) and the access is back at once.
-- Premium is not touched: the webhook writes paid_until on Pro rows only, and
-- both functions read tier = 'pro' rows only.
begin;

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tokens' and column_name = 'paid_until') then
    raise exception 'V3-P3D: V3-P3C is not applied here. Stop: wrong project or wrong order.';
  end if;
end $$;

-- The 30 days, in one place.
create or replace function public.pc_pastdue_cap() returns interval
language sql immutable set search_path = public, pg_temp as $$ select interval '30 days' $$;

-- End of the effective Pro access of an ACCOUNT: 'infinity' (lifetime row), a
-- moment, or null (never had Pro). Only rows owned by that account count. A row
-- with a payment outstanding gives access at most 30 days past its paid end.
create or replace function public.pc_pro_paid_until(p_user uuid) returns timestamptz
language sql stable security definer set search_path = public, pg_temp as $$
  with r as (
    select case when t.expires_at < 1000000000000 then t.expires_at * 1000 else t.expires_at end as e,
           case when t.paid_until is null then null when t.paid_until < 1000000000000 then t.paid_until * 1000 else t.paid_until end as p,
           t.expires_at is null as lifetime,
           t.subscription_status in ('past_due', 'unpaid') as owing
      from public.tokens t
     where p_user is not null and t.user_id = p_user and t.tier = 'pro')
  select case when bool_or(lifetime) then 'infinity'::timestamptz
              else max(least(to_timestamp(e / 1000.0), coalesce(to_timestamp(case when owing then p end / 1000.0) + public.pc_pastdue_cap(), to_timestamp(e / 1000.0)))) end
    from r
$$;

-- As V3-P3C, with the capped end of the access: the latest paid end + 60 days,
-- never before the (capped) access ends.
create or replace function public.pc_pro_closes_at(p_user uuid) returns timestamptz
language sql stable security definer set search_path = public, pg_temp as $$
  with r as (
    select case when t.expires_at < 1000000000000 then t.expires_at * 1000 else t.expires_at end as e,
           case when t.paid_until is null then null when t.paid_until < 1000000000000 then t.paid_until * 1000 else t.paid_until end as p,
           t.expires_at is null as lifetime,
           t.subscription_status in ('past_due', 'unpaid') as owing
      from public.tokens t
     where p_user is not null and t.user_id = p_user and t.tier = 'pro')
  select case when bool_or(lifetime) then 'infinity'::timestamptz
              else greatest(to_timestamp(max(least(e, coalesce(p, e))) / 1000.0) + public.pc_lapse_grace(),
                            max(least(to_timestamp(e / 1000.0), coalesce(to_timestamp(case when owing then p end / 1000.0) + public.pc_pastdue_cap(), to_timestamp(e / 1000.0))))) end
    from r
$$;

-- server-only helpers, as V3-P3B / V3-P3C (create or replace keeps the
-- privileges of the replaced functions; this states them again)
do $$
declare f text;
begin
  foreach f in array array['pc_pastdue_cap()', 'pc_pro_paid_until(uuid)', 'pc_pro_closes_at(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- Record every closure the shorter access already makes due (a professional
-- whose retries outlasted 60 days after the last payment).
do $settle$
declare u uuid;
begin
  for u in select distinct l.pro_id from public.pro_links l where l.client_id is not null and l.closed_at is null and l.pro_id is not null loop
    perform public.pc_settle_lapsed(u);
  end loop;
end $settle$;

commit;
