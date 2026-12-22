-- V3-P3B · STEP 3 · POST-CHECK (read only). Run after 02. One row; every
-- column must be true.
select
  exists (select 1 from pg_constraint where conname = 'tokens_user_id_fkey' and conrelid = 'public.tokens'::regclass and confdeltype = 'n')        as tokens_owner_fk,
  exists (select 1 from pg_constraint where conname = 'pro_links_pro_id_fkey' and conrelid = 'public.pro_links'::regclass and confdeltype = 'n')    as links_keep_client_data,
  not exists (select 1 from pg_constraint where conrelid = 'public.pro_links'::regclass and contype = 'f' and confdeltype = 'c'
                and conkey = array[(select attnum from pg_attribute where attrelid = 'public.pro_links'::regclass and attname = 'pro_id')]::smallint[]) as no_cascade_on_pro,
  exists (select 1 from pg_constraint where conname = 'pro_links_owner' and conrelid = 'public.pro_links'::regclass)                                as owner_or_closed,
  exists (select 1 from pg_trigger where tgname = 'tokens_pro_settle' and tgrelid = 'public.tokens'::regclass and tgenabled <> 'D')                as tokens_trigger,
  exists (select 1 from pg_trigger where tgname = 'auth_users_pro_settle' and tgrelid = 'auth.users'::regclass and tgenabled <> 'D')               as email_change_trigger,
  exists (select 1 from pg_trigger where tgname = 'auth_users_pro_gone' and tgrelid = 'auth.users'::regclass and tgenabled <> 'D')                 as account_delete_trigger,
  not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname in ('pc_pro_paid', 'pc_pro_paid_until', 'pc_settle_lapsed')
                and pg_get_function_identity_arguments(oid) like '%text%')                                                                       as no_email_functions,
  not has_function_privilege('authenticated', 'public.pc_pro_paid(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.pc_settle_lapsed(uuid)', 'execute')                                                     as helpers_server_only,
  has_function_privilege('authenticated', 'public.pc_mine(date)', 'execute') and has_function_privilege('authenticated', 'public.pc_export()', 'execute') as client_callable,
  not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname like 'pc\_%'
                and has_function_privilege('anon', oid, 'execute') and prorettype <> 'trigger'::regtype)                                         as anon_runs_nothing,
  -- every Pro row whose email a PROFESSIONAL account has is owned (backfill complete)
  not exists (select 1 from public.tokens t join auth.users u on lower(trim(u.email)) = lower(trim(t.email))
                join public.profiles pf on pf.user_id = u.id and pf.kind = 'pro'
               where t.tier = 'pro' and t.user_id is null)                                                                                       as pro_rows_owned;
