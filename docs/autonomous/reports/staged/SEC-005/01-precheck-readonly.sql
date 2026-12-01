-- SEC-005 · STEP 1 · READ-ONLY pre-check (owner, Supabase SQL editor, production).
-- Only catalog SELECTs and a row count: nothing is created, changed or deleted,
-- no customer data is read. Paste the output back into the factory session.

-- 1.1 tokens exists and stripe_synced_at does NOT exist yet.
--     Expected: one row for tokens; has_synced_at = false.
select c.relname as table_name,
       exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'tokens' and column_name = 'stripe_synced_at') as has_synced_at
from pg_class c
where c.relnamespace = 'public'::regnamespace and c.relname = 'tokens';

-- 1.2 Columns the webhook writes today (expires_at is bigint ms; null = lifetime).
--     Expected: the columns below exist; note their types in the output.
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public' and table_name = 'tokens'
  and column_name in ('stripe_customer_id', 'stripe_subscription_id', 'subscription_status', 'expires_at', 'current_period_end')
order by column_name;

-- 1.3 Size (adding a nullable column with no default is a metadata-only change
--     in PostgreSQL 11+: no table rewrite, a very short lock).
select count(*) as tokens_rows from public.tokens;

-- 1.4 Server version (expected ≥ 11 for the metadata-only ADD COLUMN above).
show server_version;
