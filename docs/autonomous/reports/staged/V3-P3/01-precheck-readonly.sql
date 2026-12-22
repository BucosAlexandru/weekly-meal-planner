-- V3-P3 · STEP 1 · PRE-CHECK (read only). Run on the TARGET project before 02.
-- The project name in the Supabase top bar must be the TEST project
-- "meal-planner-preview", never "Planificator Mese" (production).
-- Stops with an error when V3-C1/F3/P2 are missing (wrong project or order).
do $$
begin
  if to_regclass('public.pro_links') is null or to_regclass('public.pro_occupations') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tokens' and column_name = 'tier') then
    raise exception 'V3-P3 precheck: V3-C1/F3/P2 are not all applied here. Stop: wrong project or wrong order.';
  end if;
end $$;
-- Counts only, no personal data.
-- Expected: false before 02 (first run), true after it (02 is re-runnable)
select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pro_links' and column_name = 'closed_at') as already_applied;
-- Collaborations by the state they will have after 02 (professional's Pro access now):
select case when t.until is null then 'never paid'
            when t.until = 'infinity' then 'active (lifetime)'
            when t.until > now() then 'active'
            when now() >= t.until + interval '60 days' then 'will be CLOSED by 02'
            else 'suspended' end as after_02, count(*)
  from public.pro_links l join auth.users u on u.id = l.pro_id
  left join lateral (select case when bool_or(x.expires_at is null) then 'infinity'::timestamptz
                                 else to_timestamp(max(case when x.expires_at < 1000000000000 then x.expires_at * 1000 else x.expires_at end) / 1000.0) end as until
                       from public.tokens x where lower(trim(x.email)) = lower(trim(u.email)) and x.tier = 'pro') t on true
 where l.client_id is not null
 group by 1 order by 1;
-- Expected: no trigger named tokens_pro_settle yet (first run)
select tgname from pg_trigger where tgrelid = 'public.tokens'::regclass and not tgisinternal order by 1;
