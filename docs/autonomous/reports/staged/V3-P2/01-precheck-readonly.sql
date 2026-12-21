-- V3-P2 · STEP 1 · PRE-CHECK (read only). Run on the TARGET project before 02.
-- Before running anything: the project name in the Supabase top bar must be the
-- TEST project (OP-01), never "Planificator Mese" (production).
-- The first block STOPS with an error when V3-C1/F1/F2/F3 are missing — which is
-- the case on production today (no V3 migration has been applied there), so on
-- production this check fails before anything else is read. It cannot tell TEST
-- from production once V3 is live there: the project name stays the real guard.
do $$
begin
  if to_regclass('public.professional_profiles') is null or to_regclass('public.pro_reviews') is null
     or to_regclass('public.pro_documents') is null or to_regclass('public.pro_links') is null then
    raise exception 'V3-P2 precheck: V3-C1/F1/F2/F3 are not all applied here. Stop: wrong project or wrong order.';
  end if;
end $$;
-- Expected: 29 pc_* functions (V3-F3 post-check)
select count(*) as pc_functions from pg_proc where pronamespace = 'public'::regnamespace and proname like 'pc\_%';
-- Expected: no rows (first run), or all 8 (02 is re-runnable)
select tablename from pg_tables where schemaname = 'public'
   and tablename in ('pro_occupation_catalog', 'pro_specialization_catalog', 'pro_practice_countries', 'pro_occupations',
                     'pro_legacy_a1', 'pro_credentials', 'pro_occupation_reviews', 'pro_document_access_log') order by 1;
-- Expected: true before 02 (V3-F2 limit of 5 documents), false after it (20)
select position('at most 5 documents' in pg_get_functiondef('public.v3_pro_documents_limit()'::regprocedure)) > 0 as limit_is_5;
-- Expected: 0 (02 widens the profession check to 'other'; nothing uses it yet)
select count(*) as other_professions from public.professional_profiles where profession = 'other';
-- Counts only, no personal data: these profiles keep their V3-F3 behaviour
-- through the transitional rule A1 until they get an occupation row
select status, profession, count(*) from public.professional_profiles group by 1, 2 order by 1, 2;
