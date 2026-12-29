-- V3-CAT2 · STEP 3 · POST-CHECK (read only). Run after 02. One row; every column must be true.
-- (03 of V3-CAT1 counts 15 functions for people; with this package they are 23, so use this file.)
with t(n) as (values ('pro_kitchen'), ('pro_kitchen_versions'), ('pro_catalog_goals')),
fns as (select p.oid, p.proname, p.prosecdef, p.proconfig, p.prorettype from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'pc\_cat\_%')
select
  (select bool_and(to_regclass('public.' || n) is not null) from t)                                                                         as tables_present,
  (select bool_and(c.relrowsecurity) from t join pg_class c on c.oid = to_regclass('public.' || t.n))                                      as rls_on,
  not exists (select 1 from t, unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['select', 'insert', 'update', 'delete', 'truncate']) a where has_table_privilege(r, 'public.' || t.n, a)) as tables_closed,
  not exists (select 1 from unnest(array['anon', 'authenticated']) r, unnest(array['select', 'insert', 'update', 'delete']) a where has_table_privilege(r, 'public.pro_catalog_items', a)) as catalogue_still_closed,
  not exists (select 1 from fns where has_function_privilege('anon', oid, 'execute') and prorettype <> 'trigger'::regtype)                  as anon_runs_nothing,
  (select count(*) = 23 from fns where has_function_privilege('authenticated', oid, 'execute'))                                            as twenty_three_functions_for_people,
  not has_function_privilege('authenticated', 'public.pc_cat_mine(text,integer)', 'execute') and not has_function_privilege('authenticated', 'public.pc_cat_info(text[])', 'execute')
    and not has_function_privilege('authenticated', 'public.pc_cat_plan_records(uuid,date)', 'execute')                                     as internal_functions_closed,
  not has_function_privilege('authenticated', 'public.pc_cat_import(jsonb)', 'execute') and not has_function_privilege('authenticated', 'public.pc_cat_switch(boolean)', 'execute') as import_and_switch_server_only,
  position('pc_cat_parts' in pg_get_functiondef('public.pc_cat_publish_check(public.pro_links,jsonb)'::regprocedure)) > 0                   as gate_looks_inside_own_recipes,
  position('pc_cat_publish_check' in pg_get_functiondef('public.pc_publish(uuid,date)'::regprocedure)) > 0                                  as publishing_gate_in_place,
  not exists (select 1 from fns where prosecdef and not coalesce(proconfig::text like '%search_path%', false))                              as search_path_fixed,
  (select count(*) = 3 from pg_trigger g where not g.tgisinternal and g.tgname in ('pc_cat_items_guard', 'pc_cat_kitchen_no_change', 'pc_cat_goals_consent')) as triggers_present,
  not exists (select 1 from public.pro_catalog_items where own <> (data_state = 'DECLARED'))                                               as own_records_marked,
  not exists (select 1 from public.pro_catalog_items i, public.pro_catalog_settings s where i.synthetic and s.environment = 'production')   as no_synthetic_in_production;
