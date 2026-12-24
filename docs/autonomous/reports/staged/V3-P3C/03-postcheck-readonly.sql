-- V3-P3C · STEP 3 · POST-CHECK (read only). Run after 02. One row; every
-- column must be true.
select
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tokens' and column_name = 'paid_until')    as paid_until_column,
  exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'pc_pro_closes_at')                               as closes_at_function,
  exists (select 1 from pg_trigger t where t.tgname = 'tokens_pro_settle' and t.tgrelid = 'public.tokens'::regclass and t.tgenabled <> 'D'
            and exists (select 1 from unnest(t.tgattr) a join pg_attribute at on at.attrelid = t.tgrelid and at.attnum = a where at.attname = 'paid_until')) as settle_on_paid_until,
  exists (select 1 from pg_trigger where tgname = 'tokens_pro_settle_after' and tgrelid = 'public.tokens'::regclass and tgenabled <> 'D')    as settle_after_write,
  not has_function_privilege('authenticated', 'public.pc_pro_closes_at(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.pc_pro_closes_at(uuid)', 'execute')                                                        as helper_server_only,
  has_function_privilege('authenticated', 'public.pc_pro_lapse()', 'execute')                                                                  as lapse_callable,
  not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname like 'pc\_%'
                and has_function_privilege('anon', oid, 'execute') and prorettype <> 'trigger'::regtype)                                      as anon_runs_nothing;
