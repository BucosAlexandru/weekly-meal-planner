-- V3-CAT1 · STEP 3 · POST-CHECK (read only). Run after 02 (and again after 05). One row;
-- every column must be true.
with t(n) as (values ('pro_catalog_settings'), ('pro_catalog_items'), ('pro_catalog_requests'), ('pro_catalog_notes'), ('pro_catalog_decision_objects'), ('pro_catalog_journal'), ('pro_catalog_verifier_identity'), ('pro_catalog_founder')),
fns as (select p.oid, p.proname, p.prosecdef, p.proconfig, p.prorettype from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'pc\_cat\_%' or p.proname in ('pc_events', 'pc_journal_append', 'pc_active', 'pc_barred', 'pc_registration', 'pc_is_registrar')))
select
  (select count(*) = 8 from t where to_regclass('public.' || n) is not null)                                                                as tables_present,
  (select bool_and(c.relrowsecurity) from t join pg_class c on c.oid = to_regclass('public.' || t.n))                                      as rls_on,
  not exists (select 1 from t, unnest(array['anon', 'authenticated']) r, unnest(array['select', 'insert', 'update', 'delete', 'truncate']) a where has_table_privilege(r, 'public.' || t.n, a)) as tables_closed_to_people,
  not exists (select 1 from t, unnest(array['insert', 'update', 'delete', 'truncate']) a where has_table_privilege('service_role', 'public.' || t.n, a)) as tables_not_writable_by_server,
  not exists (select 1 from fns where has_function_privilege('anon', oid, 'execute') and prorettype <> 'trigger'::regtype)                  as anon_runs_nothing,
  not has_function_privilege('authenticated', 'public.pc_journal_append(jsonb)', 'execute') and not has_function_privilege('service_role', 'public.pc_journal_append(jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public.pc_events()', 'execute')                                                        as journal_only_through_functions,
  not has_function_privilege('authenticated', 'public.pc_cat_import(jsonb)', 'execute') and not has_function_privilege('authenticated', 'public.pc_cat_switch(boolean)', 'execute') as import_and_switch_server_only,
  (select count(*) = 15 from fns where proname like 'pc\_cat\_%' and has_function_privilege('authenticated', oid, 'execute'))               as fifteen_functions_for_people,
  has_function_privilege('authenticated', 'public.pc_save_plan(uuid,date,jsonb,text)', 'execute') and has_function_privilege('authenticated', 'public.pc_publish(uuid,date)', 'execute') as planner_still_callable,
  position('pc_cat_publish_check' in pg_get_functiondef('public.pc_publish(uuid,date)'::regprocedure)) > 0                                  as publishing_gate_in_place,
  not exists (select 1 from fns where prosecdef and not coalesce(proconfig::text like '%search_path%', false))                              as search_path_fixed,
  (select count(*) from pg_trigger g where not g.tgisinternal and g.tgname in ('pc_journal_no_change', 'pc_journal_no_truncate', 'pc_founder_no_change', 'pc_founder_no_truncate', 'pc_cat_items_guard', 'pc_cat_items_no_truncate', 'pc_cat_objects_no_change', 'pc_cat_objects_no_truncate')) = 8 as append_only_triggers,
  (select count(*) = 1 from public.pro_catalog_settings)                                                                                   as one_settings_row,
  not exists (select 1 from public.pro_catalog_items i, public.pro_catalog_settings s where i.synthetic and s.environment = 'production')   as no_synthetic_in_production;
