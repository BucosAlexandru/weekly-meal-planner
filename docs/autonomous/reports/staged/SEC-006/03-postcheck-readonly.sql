-- SEC-006 · STEP 3 · POST-CHECK (read only). Every column must be true.
select
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tokens'
          and column_name = 'stripe_sync_seq' and is_nullable = 'NO') as seq_column,
  to_regclass('public.stripe_sync_seq') is not null as seq_sequence,
  to_regclass('public.tokens_customer_subscription_key') is not null as one_row_per_subscription,
  to_regclass('public.stripe_webhook_events') is not null
    and (select relrowsecurity from pg_class where oid = 'public.stripe_webhook_events'::regclass) as ledger_rls_on,
  not exists (select 1 from information_schema.role_table_grants where table_schema = 'public' and table_name = 'stripe_webhook_events'
              and grantee in ('anon', 'authenticated', 'PUBLIC')) as ledger_server_only,
  exists (select 1 from pg_trigger where tgrelid = 'public.tokens'::regclass and tgname = 'tokens_0_stripe_guard' and tgenabled = 'O') as guard_trigger,
  has_function_privilege('service_role', 'public.stripe_sync_ticket()', 'execute')
    and has_function_privilege('service_role', 'public.stripe_event_claim(text,text,bigint)', 'execute')
    and has_function_privilege('service_role', 'public.stripe_event_finish(text,text)', 'execute')
    and has_function_privilege('service_role', 'public.stripe_event_release(text)', 'execute') as server_can_run,
  not has_function_privilege('anon', 'public.stripe_sync_ticket()', 'execute')
    and not has_function_privilege('authenticated', 'public.stripe_sync_ticket()', 'execute')
    and not has_function_privilege('anon', 'public.stripe_event_claim(text,text,bigint)', 'execute')
    and not has_function_privilege('authenticated', 'public.stripe_event_claim(text,text,bigint)', 'execute')
    and not has_function_privilege('authenticated', 'public.stripe_event_finish(text,text)', 'execute')
    and not has_function_privilege('authenticated', 'public.stripe_event_release(text)', 'execute') as clients_run_nothing;
