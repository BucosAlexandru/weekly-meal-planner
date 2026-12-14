-- V3-D3 · STEP 1 · PRE-CHECK (read only). Run on the target project before 02.
-- Expected: V3-C1 is in place (tokens.tier exists); none of the sync_* tables
-- or functions exist yet (or they all do: the migration is idempotent and may
-- be re-run). V3-E1 (household) is not needed.
select column_name from information_schema.columns where table_schema = 'public' and table_name = 'tokens' and column_name = 'tier';
select tablename from pg_tables where schemaname = 'public' and tablename like 'sync\_%' order by 1;
select proname from pg_proc where pronamespace = 'public'::regnamespace and proname like 'sync\_%' order by 1;
