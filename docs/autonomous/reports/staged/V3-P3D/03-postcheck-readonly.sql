-- V3-P3D · STEP 3 · POST-CHECK (read only). Run after 02. One row; every
-- column must be true.
select
  exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'pc_pastdue_cap')                as cap_function,
  (select public.pc_pastdue_cap() = interval '30 days')                                                                    as cap_is_30_days,
  (select public.pc_lapse_grace() = interval '60 days')                                                                    as grace_still_60_days,
  position('pc_pastdue_cap' in pg_get_functiondef('public.pc_pro_paid_until(uuid)'::regprocedure)) > 0                     as access_capped,
  position('pc_pastdue_cap' in pg_get_functiondef('public.pc_pro_closes_at(uuid)'::regprocedure)) > 0                      as closes_at_capped,
  not has_function_privilege('authenticated', 'public.pc_pro_paid_until(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.pc_pro_paid_until(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.pc_pastdue_cap()', 'execute')
    and not has_function_privilege('anon', 'public.pc_pastdue_cap()', 'execute')                                           as helpers_server_only,
  has_function_privilege('service_role', 'public.pc_pro_paid_until(uuid)', 'execute')                                      as server_can_run,
  has_function_privilege('authenticated', 'public.pc_pro_lapse()', 'execute')                                              as lapse_callable,
  not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname like 'pc\_%'
                and has_function_privilege('anon', oid, 'execute') and prorettype <> 'trigger'::regtype)                  as anon_runs_nothing;
