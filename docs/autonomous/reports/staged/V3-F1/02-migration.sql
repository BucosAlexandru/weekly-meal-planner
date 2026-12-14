-- V3-F1 · STEP 2 · MIGRATION — audit log of Pro verifications (spec V3 §2.5, plan §10.5).
-- STAGED ONLY. Run AFTER V3-C1, on the Supabase TEST project first.
-- Every decision of the administrator (verify / reject / revoke) is recorded
-- with who, when and why. Append-only: nobody updates or deletes a row; users
-- cannot read it at all (no policy for anon/authenticated); only the server
-- (service role, api/admin-pro.js) inserts. Rollback: 04-rollback.sql.
begin;

create table if not exists public.pro_reviews (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references auth.users(id) on delete cascade,
  action       text not null check (action in ('verify', 'reject', 'revoke')),
  reason       text check (char_length(reason) <= 500),
  admin_email  text not null check (char_length(admin_email) between 3 and 254),
  created_at   timestamptz not null default now(),
  constraint pro_reviews_reason_required check (action = 'verify' or char_length(coalesce(reason, '')) >= 3)
);
create index if not exists pro_reviews_user_idx on public.pro_reviews (user_id, created_at desc);

alter table public.pro_reviews enable row level security;
revoke all on public.pro_reviews from anon, authenticated;
grant select, insert on public.pro_reviews to service_role; -- explicit (API auto-grant may be off)
-- no policies: only the service role (which bypasses RLS) reads and inserts

create or replace function public.v3_pro_reviews_append_only() returns trigger
language plpgsql as $$ begin raise exception 'pro_reviews is append-only'; end $$;
drop trigger if exists pro_reviews_no_change on public.pro_reviews;
create trigger pro_reviews_no_change before update or delete on public.pro_reviews
  for each row when (pg_trigger_depth() = 0) execute function public.v3_pro_reviews_append_only();

-- One decision = one transaction: the status change AND its audit row are
-- written together or not at all. Only from the expected current status, so
-- two admins (or two tabs) cannot both decide. Callable by the service role only.
create or replace function public.v3_pro_review(p_user_id uuid, p_action text, p_reason text, p_admin_email text, p_reverify_by timestamptz)
returns text language plpgsql security definer set search_path = public as $$
declare v_from text; v_count int;
begin
  if p_action not in ('verify', 'reject', 'revoke') then raise exception 'invalid action'; end if;
  v_from := case when p_action = 'revoke' then 'verified' else 'pending' end;
  if p_action = 'verify' then
    update public.professional_profiles
       set status = 'verified', rejection_reason = null, verified_by = p_admin_email, verified_at = now(), reverify_by = p_reverify_by
     where user_id = p_user_id and status = v_from;
  else
    update public.professional_profiles
       set status = 'rejected', rejection_reason = p_reason, verified_by = null, verified_at = null, reverify_by = null
     where user_id = p_user_id and status = v_from;
  end if;
  get diagnostics v_count = row_count;
  if v_count = 0 then return 'status_changed'; end if;
  insert into public.pro_reviews (user_id, action, reason, admin_email)
  values (p_user_id, p_action, case when p_action = 'verify' then null else p_reason end, p_admin_email);
  return case when p_action = 'verify' then 'verified' else 'rejected' end;
end $$;
revoke all on function public.v3_pro_review(uuid, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.v3_pro_review(uuid, text, text, text, timestamptz) to service_role;

commit;
