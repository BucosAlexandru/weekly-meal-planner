-- SEC-006 · STEP 1 · PRE-CHECK (read only). Run on the TARGET project before 02.
-- The project name in the Supabase top bar must be the TEST project
-- "meal-planner-preview", never "Planificator Mese" (production).
-- One row. Expected: already_applied = false (or true on a re-run), the counts as
-- they are, duplicate_subscription_rows = 0 (else the migration refuses to run).
select
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tokens' and column_name = 'stripe_sync_seq') as already_applied,
  (select count(*) from public.tokens) as token_rows,
  (select count(*) from public.tokens where stripe_customer_id is not null) as rows_with_customer,
  (select count(*) from public.tokens where subscription_status in ('canceled','unpaid','incomplete_expired','incomplete','paused')) as rows_without_access,
  (select count(*) from public.tokens where stripe_subscription_id is null and expires_at is null) as lifetime_rows,
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tokens' and column_name = 'paid_until') as p3c_present,
  (select count(*) from pg_trigger where tgrelid = 'public.tokens'::regclass and not tgisinternal) as tokens_triggers,
  (select count(*) from (select 1 from public.tokens where stripe_subscription_id is not null
     group by stripe_customer_id, stripe_subscription_id having count(*) > 1) d) as duplicate_subscription_rows,
  (select count(*) from public.tokens where stripe_subscription_id is not null and expires_at is null) as subscription_rows_without_end,
  (select string_agg(tgname::text, ',' order by tgname) from pg_trigger where tgrelid = 'public.tokens'::regclass and not tgisinternal) as tokens_trigger_names,
  current_setting('server_version_num')::int >= 110000 as server_ok;
