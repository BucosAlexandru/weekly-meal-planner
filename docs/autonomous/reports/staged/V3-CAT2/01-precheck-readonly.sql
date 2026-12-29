-- V3-CAT2 · STEP 1 · PRE-CHECK (read only). Run on the TARGET project before 02.
-- The project name in the Supabase top bar must be "meal-planner-preview" (TEST),
-- never "Planificator Mese" (production). Stops with an error when V3-CAT1 is missing.
do $$
declare f text;
begin
  foreach f in array array['public.pc_cat_open()', 'public.pc_cat_compose(public.pro_links,jsonb)', 'public.pc_cat_states(text[])', 'public.pc_cat_plan(uuid,date)', 'public.pc_cat_publish_check(public.pro_links,jsonb)', 'public.pc_consent(uuid,text,boolean)'] loop
    if to_regprocedure(f) is null then raise exception 'V3-CAT2 precheck: % is missing. Stop: wrong project, or V3-CAT1 not applied.', f; end if;
  end loop;
end $$;
-- Counts only, no personal data.
select
  to_regclass('public.pro_kitchen') is not null                                                         as already_applied,
  (select environment from public.pro_catalog_settings)                                                 as environment,
  (select count(*)::int from public.pro_catalog_items)                                                  as records,
  (select count(*)::int from public.pro_catalog_items where id ~ '^(test-)?own-' or id ~ '^mine-')      as records_with_reserved_ids,   -- expected 0 the first time
  current_setting('server_version_num')::int >= 150000                                                  as postgres_ok;
