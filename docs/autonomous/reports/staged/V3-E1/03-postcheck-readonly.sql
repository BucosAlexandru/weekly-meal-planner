-- V3-E1 · STEP 3 · POST-CHECK (read only).
-- Expected: 7 tables, all with rowsecurity = true; one SELECT policy "hh_read"
-- per table; anon has no privilege on any of them; authenticated has SELECT
-- only (no INSERT/UPDATE/DELETE/TRUNCATE); anon cannot execute any hh_*
-- function; hh_invite_preview is NOT executable by authenticated.
select tablename, rowsecurity from pg_tables
 where schemaname = 'public' and tablename in ('households', 'household_members', 'household_invites', 'household_slots',
                                               'household_list', 'household_polls', 'household_votes') order by 1;
select tablename, policyname, cmd, roles from pg_policies where schemaname = 'public' and tablename like 'household%' order by 1, 2;
select grantee, table_name, privilege_type from information_schema.role_table_grants
 where table_schema = 'public' and table_name like 'household%' and grantee in ('anon', 'authenticated') order by 1, 2, 3;
select p.proname, has_function_privilege('anon', p.oid, 'execute') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'execute') as user_exec
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'hh\_%' order by 1;
