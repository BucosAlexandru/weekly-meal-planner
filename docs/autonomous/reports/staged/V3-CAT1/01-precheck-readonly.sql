-- V3-CAT1 · STEP 1 · PRE-CHECK (read only). Run on the TARGET project before 02.
-- The project name in the Supabase top bar must be the TEST project
-- "meal-planner-preview", never "Planificator Mese" (production).
-- Stops with an error when a needed package is missing (wrong project or order).
do $$
declare f text;
begin
  foreach f in array array['public.pc_pro()', 'public.pc_my_link(uuid)', 'public.pc_has(uuid,text)', 'public.pc_fail(text)', 'public.pc_save_plan(uuid,date,jsonb,text)', 'public.pc_publish(uuid,date)', 'public.pv_categories(uuid)', 'public.pc_pro_paid_until(uuid)'] loop
    if to_regprocedure(f) is null then raise exception 'V3-CAT1 precheck: % is missing. Stop: wrong project, or V3-F3 / V3-P2 / V3-P3 / V3-P3B not applied.', f; end if;
  end loop;
end $$;
-- Counts only, no personal data.
select
  to_regclass('public.pro_catalog_items') is not null                                                   as already_applied,
  (select count(*)::int from public.pro_plans)                                                          as plans,
  (select count(*)::int from public.pro_plans where jsonb_path_exists(meals, '$.*.items') or jsonb_path_exists(published, '$.*.items')) as plans_with_items,       -- expected 0 the first time
  (select count(*)::int from public.pro_plans p, jsonb_each(p.meals || coalesce(p.published, '{}'::jsonb)) e where e.value->>'ref' like 'cat:%' or e.value->>'ref' ~ '@v[0-9]+$') as plain_meals_that_would_be_refused,   -- expected 0
  current_setting('server_version_num')::int >= 150000                                                  as postgres_ok;
