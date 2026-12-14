-- V3-E1 · STEP 1 · PRE-CHECK (read only). Run on the target project before 02.
-- Expected: V3-C1 is in place (tokens.tier exists, profiles exists); none of
-- the household tables or hh_* functions exist yet (or they all do: the
-- migration is idempotent and may be re-run).
select column_name from information_schema.columns where table_schema = 'public' and table_name = 'tokens' and column_name = 'tier';
select to_regclass('public.profiles') as profiles;
select tablename from pg_tables where schemaname = 'public' and tablename like 'household%' order by 1;
select proname from pg_proc where pronamespace = 'public'::regnamespace and proname like 'hh\_%' order by 1;
