-- V3-P3D · STEP 1 · PRE-CHECK (read only). Run on the TARGET project before 02.
-- The project name in the Supabase top bar must be the TEST project
-- "meal-planner-preview", never "Planificator Mese" (production).
-- Stops with an error when V3-P3C is missing (wrong project or order).
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tokens' and column_name = 'paid_until') then
    raise exception 'V3-P3D precheck: V3-P3C is not applied here. Stop: wrong project or wrong order.';
  end if;
end $$;
-- Counts only, no personal data. The LAST statement is the one-row summary.
select
  exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'pc_pastdue_cap')                as already_applied,
  (select count(*)::int from public.tokens t where t.tier = 'pro')                                                       as pro_rows,
  (select count(*)::int from public.tokens t where t.tier = 'pro' and t.paid_until is not null)                          as pro_rows_payment_outstanding,
  -- rows whose access the cap shortens (payment outstanding, expires_at later than paid_until + 30 days)
  (select count(*)::int from public.tokens t where t.tier = 'pro' and t.paid_until is not null and t.expires_at is not null
      and t.subscription_status in ('past_due', 'unpaid')
      and (case when t.expires_at < 1000000000000 then t.expires_at * 1000 else t.expires_at end)
        > (case when t.paid_until < 1000000000000 then t.paid_until * 1000 else t.paid_until end) + 30 * 86400000::bigint) as pro_rows_shortened,
  -- payment outstanding but no paid end recorded: the cap cannot apply to these (expected 0; review them by hand otherwise)
  (select count(*)::int from public.tokens t where t.tier = 'pro' and t.subscription_status in ('past_due', 'unpaid') and t.paid_until is null
      and t.expires_at is not null
      and (case when t.expires_at < 1000000000000 then t.expires_at * 1000 else t.expires_at end) > extract(epoch from now()) * 1000) as pro_owing_without_paid_end,
  (select count(*)::int from public.pro_links where client_id is not null and closed_at is null)                         as open_collaborations,
  exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'stripe_sync_ticket')           as sec006_present;
