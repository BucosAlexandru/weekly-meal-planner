-- READ-ONLY check after the RLS lockdown applied 2026-11-27 (see 01-RESULTS-2026-11-27.md).
-- Only catalog SELECTs and has_*_privilege() calls: nothing is created, changed or
-- deleted, and no customer row is read. Run in the Supabase SQL editor (owner).
-- Expected values are noted per section.

-- 1. RLS state. Expected: rls_enabled = true for tokens and events.
select relname as table_name, relrowsecurity as rls_enabled, relforcerowsecurity as rls_forced
from pg_class
where relnamespace = 'public'::regnamespace and relname in ('tokens', 'events');

-- 2. Policies. Expected: no rows.
select tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public' and tablename in ('tokens', 'events');

-- 3. Table grants to client roles. Expected: no rows.
select table_name, grantee, string_agg(privilege_type, ', ' order by privilege_type) as privileges
from information_schema.role_table_grants
where table_schema = 'public' and table_name in ('tokens', 'events')
  and grantee in ('anon', 'authenticated', 'PUBLIC')
group by 1, 2 order by 1, 2;

-- 4. Effective table privileges per role. Expected: false for anon/authenticated,
--    true for service_role (the server key the API handlers use).
select r.role, t.tbl,
       has_table_privilege(r.role, t.tbl, 'SELECT') as can_select,
       has_table_privilege(r.role, t.tbl, 'INSERT') as can_insert,
       has_table_privilege(r.role, t.tbl, 'UPDATE') as can_update,
       has_table_privilege(r.role, t.tbl, 'DELETE') as can_delete,
       has_table_privilege(r.role, t.tbl, 'TRUNCATE') as can_truncate
from (values ('anon'), ('authenticated'), ('service_role')) as r(role)
cross join (values ('public.tokens'), ('public.events')) as t(tbl)
order by 2, 1;

-- 5. Column-level grants (a column grant survives a table-level REVOKE ALL only if
--    granted separately). Expected: no rows for anon/authenticated.
select table_name, column_name, grantee, privilege_type
from information_schema.column_privileges
where table_schema = 'public' and table_name in ('tokens', 'events')
  and grantee in ('anon', 'authenticated', 'PUBLIC')
order by 1, 2, 3;

-- 6. Sequences owned by tokens/events and who can use them. Known residue (low):
--    anon/authenticated may still hold USAGE/SELECT/UPDATE here; without table
--    privileges they cannot insert rows. Listed so the owner can decide on a revoke.
select s.relname as sequence_name, d.refobjid::regclass as owned_by_table, r.role,
       has_sequence_privilege(r.role, s.oid, 'USAGE')  as can_usage,
       has_sequence_privilege(r.role, s.oid, 'SELECT') as can_select,
       has_sequence_privilege(r.role, s.oid, 'UPDATE') as can_update
from pg_class s
join pg_depend d on d.objid = s.oid and d.deptype in ('a', 'i')
cross join (values ('anon'), ('authenticated'), ('service_role')) as r(role)
where s.relkind = 'S' and d.refobjid in ('public.tokens'::regclass, 'public.events'::regclass)
order by 1, 3;

-- 7. Default privileges for future tables/sequences in public (Supabase grants new
--    objects to anon/authenticated by default). Informational: a NEW table created
--    later would again be exposed unless RLS is enabled on it.
select pg_get_userbyid(defaclrole) as owner_role, defaclobjtype as object_type, defaclacl as acl
from pg_default_acl
where defaclnamespace = 'public'::regnamespace;

-- 8. Row counts only (data untouched). Expected: tokens = 3 as of 2026-11-27.
select (select count(*) from public.tokens) as tokens_rows, (select count(*) from public.events) as events_rows;
