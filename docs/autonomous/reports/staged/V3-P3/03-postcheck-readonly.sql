-- V3-P3 · STEP 3 · POST-CHECK (read only). Run after 02. One row; every
-- column must be true (closed_now is a count, for the record).
select
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pro_links' and column_name = 'closed_at')      as has_closed_at,
  exists (select 1 from pg_constraint where conname = 'pro_links_closed_ok')                                                                    as has_check,
  exists (select 1 from pg_trigger where tgname = 'tokens_pro_settle' and tgrelid = 'public.tokens'::regclass and tgenabled <> 'D')            as tokens_trigger,
  exists (select 1 from pg_trigger where tgname = 'pro_links_closed_guard' and tgrelid = 'public.pro_links'::regclass and tgenabled <> 'D')    as links_guard,
  (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
      and proname in ('pc_pro_paid_until', 'pc_lapse_grace', 'pc_link_state', 'pc_settle_lapsed', 'pc_tokens_settle', 'pc_pro_lapse', 'pc_links_closed_guard')) = 7 as new_functions,
  not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and (proname like 'pc\_%')
                and has_function_privilege('anon', oid, 'execute') and prorettype <> 'trigger'::regtype)                                        as anon_runs_nothing,
  has_function_privilege('authenticated', 'public.pc_pro_lapse()', 'execute')                                                                   as pro_lapse_callable,
  not has_function_privilege('authenticated', 'public.pc_settle_lapsed(text)', 'execute')                                                       as settle_server_only,
  not has_function_privilege('authenticated', 'public.pc_link_state(public.pro_links)', 'execute')                                              as state_server_only,
  position('closed_at is null' in pg_get_functiondef('public.pc_my_link(uuid)'::regprocedure)) > 0                                              as pro_side_excludes_closed,
  (select count(*) from public.pro_links where closed_at is not null)                                                                          as closed_now;
