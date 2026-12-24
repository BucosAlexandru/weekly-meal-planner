-- V3-P3C · STEP 1 · PRE-CHECK (read only). Run on the TARGET project before 02.
-- The project name in the Supabase top bar must be the TEST project
-- "meal-planner-preview", never "Planificator Mese" (production).
-- Stops with an error when V3-P3B is missing (wrong project or order).
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tokens' and column_name = 'user_id') then
    raise exception 'V3-P3C precheck: V3-P3B is not applied here. Stop: wrong project or wrong order.';
  end if;
end $$;
-- Counts only, no personal data. The LAST statement is the one-row summary.
select
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tokens' and column_name = 'paid_until') as already_applied,
  (select count(*)::int from public.tokens t where t.tier = 'pro')                                                   as pro_rows,
  -- Pro rows Stripe is retrying now: 02 takes their paid end from current_period_start
  (select count(*)::int from public.tokens t where t.tier = 'pro' and t.subscription_status in ('past_due', 'unpaid')) as pro_rows_payment_outstanding,
  (select count(*)::int from public.pro_links where client_id is not null and closed_at is null)                    as open_collaborations,
  -- SEC-005 read-order guard: without it, two webhook deliveries can still write paid_until in the wrong order (the database keeps the earliest anyway)
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tokens' and column_name = 'stripe_synced_at') as read_order_guard;
