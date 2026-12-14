-- V3-D3 · STEP 3 · POST-CHECK (read only).
-- Expected: 6 tables (sync_imports, sync_items, sync_plan, sync_state,
-- sync_versions, sync_weeks), all with rowsecurity = true; one SELECT policy
-- "sync_own" per table; anon has no privilege on any of them; authenticated
-- has SELECT only; anon cannot execute any sync_* function; authenticated can
-- execute exactly sync_pull, sync_push and sync_undo_import.
select tablename, rowsecurity from pg_tables
 where schemaname = 'public' and tablename in ('sync_state', 'sync_imports', 'sync_items', 'sync_plan', 'sync_weeks', 'sync_versions') order by 1;
select tablename, policyname, cmd, roles from pg_policies where schemaname = 'public' and tablename like 'sync\_%' order by 1, 2;
select grantee, table_name, privilege_type from information_schema.role_table_grants
 where table_schema = 'public' and table_name like 'sync\_%' and grantee in ('anon', 'authenticated') order by 1, 2, 3;
select p.proname, has_function_privilege('anon', p.oid, 'execute') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'execute') as user_exec
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'sync\_%' order by 1;
