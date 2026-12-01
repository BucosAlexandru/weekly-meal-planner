-- READ-ONLY checks for the production Supabase project (run by the OWNER in the
-- Supabase SQL editor). Every statement is a SELECT on catalog views: nothing
-- is created, changed or deleted, and no customer row is read (only counts).
-- Paste the full output back into the factory session (it contains no
-- personal data). Answers residual risks R4/R5 (SEC-002) and the RLS question
-- raised by api/check-token.js (anon-key read of `tokens`).

-- 1. Columns, types, defaults of tokens and events
select table_name, column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public' and table_name in ('tokens', 'events', 'rate_limit')
order by table_name, ordinal_position;

-- 2. Constraints (R4: CHECK/enum on subscription_status? R5: UNIQUE on stripe_customer_id / email?)
select conrelid::regclass as table_name, conname, contype, pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid in ('public.tokens'::regclass, 'public.events'::regclass)
order by 1, 2;

-- 3. Indexes (unique indexes also enforce uniqueness)
select tablename, indexname, indexdef
from pg_indexes
where schemaname = 'public' and tablename in ('tokens', 'events')
order by 1, 2;

-- 4. Enum types that a column might use
select t.typname, string_agg(e.enumlabel, ', ' order by e.enumsortorder) as labels
from pg_type t join pg_enum e on e.enumtypid = t.oid
group by t.typname;

-- 5. Row-level security: is it ON for tokens/events? (CRITICAL)
select relname as table_name, relrowsecurity as rls_enabled, relforcerowsecurity as rls_forced
from pg_class
where relnamespace = 'public'::regnamespace and relname in ('tokens', 'events', 'rate_limit');

-- 6. RLS policies: any policy that lets the PUBLIC anon key read or write?
--    Expected for a safe setup: no rows for roles {anon} or {public} on tokens/events.
select tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public' and tablename in ('tokens', 'events', 'rate_limit')
order by 1, 2;

-- 7. Table-level grants to anon / authenticated (with RLS off, a grant alone exposes the table)
select table_name, grantee, string_agg(privilege_type, ', ') as privileges
from information_schema.role_table_grants
where table_schema = 'public' and table_name in ('tokens', 'events', 'rate_limit')
  and grantee in ('anon', 'authenticated', 'public')
group by 1, 2 order by 1, 2;

-- 8. Shape of the data, counts only (no personal data): status values and
--    whether NULL expiries (= lifetime) exist, and rows per customer.
select subscription_status, count(*) as rows, count(*) filter (where expires_at is null) as null_expiry
from public.tokens group by 1 order by 2 desc;
select count(*) as customers_with_more_than_one_row
from (select stripe_customer_id from public.tokens where stripe_customer_id is not null group by 1 having count(*) > 1) x;
select count(*) as rows_with_legacy_token from public.tokens where token is not null;

-- 9. Auth settings relevant to GDPR-002 (OTP deletion flow): number of auth users
select count(*) as auth_users from auth.users;
