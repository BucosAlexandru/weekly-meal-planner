-- STATUS 2026-11-27: APLICAT in production (owner-approved), in a targeted form
-- (drop policy "Allow select for all" on tokens; revoke all on tokens/events
-- from anon, authenticated). Verified; see 01-RESULTS-2026-11-27.md. Applied
-- before the SEC-004 deploy because no live code reads tokens with the anon key.
-- Do not re-run. Original proposal text follows.
--
-- PROPOSAL ONLY — run only if check 01 (sections 5–7) shows that `tokens` or
-- `events` can be read or written with the public anon key. DO NOT RUN before
-- SEC-004 (removal of api/check-token.js, the only code that reads `tokens`
-- with the anon key) is deployed, or check-token would start answering
-- {valid:false} for everyone (it is not called by the current site; only a
-- Cypress stub references it).
--
-- Why it matters: an anon key was committed in public/ in the repository's
-- history (it is still in git history, so treat it as public). If RLS is off
-- or permissive on `tokens`, every customer email + Stripe ids is readable by
-- anyone with that key at https://<project>.supabase.co/rest/v1/tokens.
-- All server code uses the service-role key, which bypasses RLS, so locking
-- the tables to anon/authenticated changes nothing for the site.

begin;
alter table public.tokens enable row level security;
alter table public.events enable row level security;
-- remove every policy on tokens/events (review the list from check 01 §6 first)
do $$
declare p record;
begin
  for p in select policyname, tablename from pg_policies
           where schemaname = 'public' and tablename in ('tokens', 'events') loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;
revoke all on public.tokens from anon, authenticated;
revoke all on public.events from anon, authenticated;
commit;

-- After running: re-run 01 §5–7 (expect rls_enabled = true, no policies, no grants),
-- then the post-deploy check "anon key cannot read tokens" in LAUNCH_PACKAGE.md.
-- Optional, recommended: rotate the anon key (Supabase → Settings → API) since an
-- old one is in git history; update SUPABASE_ANON_KEY in Vercel if any code still uses it.
