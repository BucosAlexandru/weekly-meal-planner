-- V3-F3 · STEP 1 · PRE-CHECK (read only). Run on the target project before 02.
-- Expected: V3-C1, V3-F1 and V3-F2 are in place (tokens.tier, professional_profiles,
-- pro_documents); none of the pro_links / pro_plans / pro_marks tables or pc_*
-- functions exist yet (or they all do: the migration is idempotent and may be re-run).
select column_name from information_schema.columns where table_schema = 'public' and table_name = 'tokens' and column_name = 'tier';
select to_regclass('public.professional_profiles') as professional_profiles, to_regclass('public.pro_documents') as pro_documents;
select tablename from pg_tables where schemaname = 'public'
   and tablename in ('pro_links', 'pro_link_consents', 'pro_plans', 'pro_marks', 'pro_access_log') order by 1;
select proname from pg_proc where pronamespace = 'public'::regnamespace and proname like 'pc\_%' order by 1;
