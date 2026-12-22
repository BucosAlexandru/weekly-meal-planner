-- V3-P3B · STEP 1 · PRE-CHECK (read only). Run on the TARGET project before 02.
-- The project name in the Supabase top bar must be the TEST project
-- "meal-planner-preview", never "Planificator Mese" (production).
-- Stops with an error when V3-P3 is missing (wrong project or order).
do $$
begin
  if to_regclass('public.pro_links') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pro_links' and column_name = 'closed_at') then
    raise exception 'V3-P3B precheck: V3-P3 is not applied here. Stop: wrong project or wrong order.';
  end if;
end $$;
-- Counts only, no personal data. The LAST statement is the one-row summary.
select
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tokens' and column_name = 'user_id') as already_applied,
  (select count(*)::int from public.tokens t where t.tier = 'pro')                                                                  as pro_rows,
  -- Pro rows that no account has the email of: after 02 they grant nobody anything (decide about them)
  (select count(*)::int from public.tokens t where t.tier = 'pro'
      and not exists (select 1 from auth.users u where lower(trim(u.email)) = lower(trim(t.email))))                                  as pro_rows_without_account,
  -- Pro rows whose address belongs to an account that is NOT a professional: 02 gives them no owner
  (select count(*)::int from public.tokens t where t.tier = 'pro'
      and exists (select 1 from auth.users u where lower(trim(u.email)) = lower(trim(t.email)))
      and not exists (select 1 from auth.users u join public.profiles pf on pf.user_id = u.id and pf.kind = 'pro'
                       where lower(trim(u.email)) = lower(trim(t.email))))                                                           as pro_rows_of_non_pro_account,
  -- must be 0 (02 stops otherwise): required tokens columns the ended-Pro-row insert would not fill
  (select count(*)::int from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'tokens'
      and c.is_nullable = 'NO' and c.column_default is null and c.is_identity = 'NO'
      and c.column_name not in ('email', 'user_id', 'expires_at', 'tier', 'subscription_status'))                                   as tokens_required_unfilled,
  (select count(*)::int from public.pro_links where client_id is not null)                                                          as collaborations,
  (select count(*)::int from public.pro_links where client_id is null)                                                              as open_invitations,
  (select confdeltype::text from pg_constraint where conrelid = 'public.pro_links'::regclass and contype = 'f'
      and conkey = array[(select attnum from pg_attribute where attrelid = 'public.pro_links'::regclass and attname = 'pro_id')]::smallint[]
    limit 1)                                                                                                                         as pro_id_on_delete;   -- 'c' (cascade) before 02, 'n' (set null) after
