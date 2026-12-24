-- V3-P3C · STEP 2 · MIGRATION — D-PRO-9, condition 2 (owner's decision
-- 24.12.2026): the 60 days a suspended collaboration is kept count from the end
-- of the last PAID period. STAGED ONLY. Nobody runs this automatically. Run
-- AFTER V3-P3B, on the Supabase TEST project first; production only after a
-- separate approval. Idempotent and atomic. Rollback: 04-rollback.sql.
--
-- Until now the 60 days counted from the end of the ACCESS (tokens.expires_at).
-- After a failed renewal Stripe moves the period on and retries (past_due): the
-- access rightly continues (a failed payment is not the end of the
-- subscription), so expires_at is the end of a period nobody paid. When Stripe
-- finally cancels (sandbox: day 30), expires_at becomes that moment, and the
-- collaborations closed ~90 days after the last payment instead of 60.
-- Now:
--   * tokens.paid_until (ms or seconds, as expires_at): written by the Stripe
--     webhook while a payment is outstanding (past_due / unpaid): the start of
--     the unpaid period = the end of the last PAID one. null = paid up to
--     expires_at (written back to null when the payment recovers).
--   * the ACCESS is unchanged: Pro while expires_at is in the future, so the
--     retries keep the professional working and nothing is suspended.
--   * a lapsed account's collaborations close at
--       greatest(end of the last paid period + 60 days, end of the access):
--     60 days after the last payment, and never at a moment the access was
--     still running (if Stripe kept retrying longer than that, they close
--     when the access ends).
--   * a write of paid_until alone also records what is already due; while a
--     payment stays outstanding across periods the EARLIEST paid end is kept.
--   * rows Stripe is retrying when this runs get their paid end from
--     current_period_start.
--   * a Pro -> Premium plan switch keeps paid_until on the ended Pro row.
-- Deploy order: this migration, then the webhook that writes paid_until
-- (either order is safe: without the column the webhook writes without it;
-- the new rule starts once both are in place).
begin;

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tokens' and column_name = 'user_id') then
    raise exception 'V3-P3C: V3-P3B is not applied here. Stop: wrong project or wrong order.';
  end if;
end $$;

alter table public.tokens add column if not exists paid_until bigint;
comment on column public.tokens.paid_until is
  'V3-P3C: end of the last PAID period while a payment is outstanding (ms or s, as expires_at). null = paid up to expires_at.';

-- When the collaborations of an account close if its Pro access has lapsed:
-- 'infinity' (lifetime row), a moment, or null (never had Pro). Only rows owned
-- by the account count. A row's paid end is the earlier of expires_at and
-- paid_until; the latest paid end over the rows + 60 days, but never before
-- the access itself ends.
create or replace function public.pc_pro_closes_at(p_user uuid) returns timestamptz
language sql stable security definer set search_path = public, pg_temp as $$
  with r as (
    select case when t.expires_at < 1000000000000 then t.expires_at * 1000 else t.expires_at end as e,
           case when t.paid_until is null then null when t.paid_until < 1000000000000 then t.paid_until * 1000 else t.paid_until end as p,
           t.expires_at is null as lifetime
      from public.tokens t
     where p_user is not null and t.user_id = p_user and t.tier = 'pro')
  select case when bool_or(lifetime) then 'infinity'::timestamptz
              else greatest(to_timestamp(max(least(e, coalesce(p, e))) / 1000.0) + public.pc_lapse_grace(),
                            to_timestamp(max(e) / 1000.0)) end
    from r
$$;

-- Record the closure of every collaboration of this account that is due (as
-- the tokens table stands NOW). Returns how many.
create or replace function public.pc_settle_lapsed(p_user uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare c timestamptz; n integer;
begin
  if p_user is null then return 0; end if;
  c := public.pc_pro_closes_at(p_user);
  if c = 'infinity'::timestamptz then return 0; end if;
  update public.pro_links l
     set closed_at = coalesce(c, l.accepted_at + public.pc_lapse_grace()), closed_reason = 'pro_lapsed', updated_at = now()
   where l.pro_id = p_user
     and l.client_id is not null and l.closed_at is null
     and now() >= coalesce(c, l.accepted_at + public.pc_lapse_grace());
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.pc_link_state(l public.pro_links) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare u timestamptz; c timestamptz;
begin
  if l.client_id is null then return jsonb_build_object('state', 'invited'); end if;
  if l.closed_at is not null then return jsonb_build_object('state', 'closed', 'closed_at', l.closed_at); end if;
  u := coalesce(public.pc_pro_paid_until(l.pro_id), l.accepted_at);   -- never paid (not possible through pc_accept): from the acceptance
  if u > now() then return jsonb_build_object('state', 'active'); end if;
  c := coalesce(public.pc_pro_closes_at(l.pro_id), l.accepted_at + public.pc_lapse_grace());
  if now() >= c then return jsonb_build_object('state', 'closed', 'closed_at', c); end if;
  return jsonb_build_object('state', 'suspended', 'closes_at', c);
end $$;

create or replace function public.pc_pro_lapse() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare u timestamptz;
begin
  if auth.uid() is null then perform public.pc_fail('not_signed_in'); end if;
  if not exists (select 1 from public.professional_profiles where user_id = auth.uid()) then perform public.pc_fail('not_pro'); end if;
  u := public.pc_pro_paid_until(auth.uid());
  return jsonb_build_object(
    'active', coalesce(u > now(), false),
    'paid_until', case when u is null or u = 'infinity'::timestamptz then null else u end,
    'closes_at', case when u is not null and u <> 'infinity'::timestamptz and u <= now() then public.pc_pro_closes_at(auth.uid()) end,
    'suspended', (select count(*) from public.pro_links l where l.pro_id = auth.uid() and l.client_id is not null
                    and l.closed_at is null and public.pc_link_state(l)->>'state' = 'suspended'),
    'closed', (select count(*) from public.pro_links l where l.pro_id = auth.uid() and l.client_id is not null
                 and public.pc_link_state(l)->>'state' = 'closed'));
end $$;

-- As V3-P3B, plus: the ended Pro row of a Pro -> Premium switch keeps what
-- was outstanding (paid_until), and a write of paid_until alone settles too.
create or replace function public.pc_tokens_settle() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare nowms bigint := (extract(epoch from now()) * 1000)::bigint; oldms bigint; oldpaid bigint;   -- transaction time, as pc_link_state reads it
begin
  if tg_op = 'UPDATE' and old.user_id is not null and new.user_id is distinct from old.user_id
     and (new.user_id is not null or exists (select 1 from auth.users where id = old.user_id)) then
    perform public.pc_fail('pro_owner_fixed');
  end if;
  -- while a payment stays outstanding across several periods, keep the EARLIEST
  -- paid end: Stripe moves the period on, the last paid one does not move
  if tg_op = 'UPDATE' and old.paid_until is not null and new.paid_until is not null then
    new.paid_until := least(case when old.paid_until < 1000000000000 then old.paid_until * 1000 else old.paid_until end,
                            case when new.paid_until < 1000000000000 then new.paid_until * 1000 else new.paid_until end);
  end if;
  if tg_op = 'UPDATE' and old.tier = 'pro' and old.user_id is not null then perform public.pc_settle_lapsed(old.user_id); end if;
  if tg_op = 'UPDATE' and old.tier = 'pro' and old.user_id is not null and new.user_id is not null and new.tier is distinct from 'pro' then
    oldms := case when old.expires_at is null then null when old.expires_at < 1000000000000 then old.expires_at * 1000 else old.expires_at end;
    oldpaid := case when old.paid_until is null then null when old.paid_until < 1000000000000 then old.paid_until * 1000 else old.paid_until end;
    insert into public.tokens (email, user_id, expires_at, paid_until, tier, subscription_status)
    values (old.email, old.user_id, least(coalesce(oldms, nowms), nowms), least(oldpaid, nowms), 'pro', 'canceled');
  end if;
  if new.tier = 'pro' and new.user_id is not null
     and (tg_op = 'INSERT' or new.user_id is distinct from old.user_id or old.tier is distinct from 'pro') then
    perform public.pc_settle_lapsed(new.user_id);
  end if;
  return new;
end $fn$;
drop trigger if exists tokens_pro_settle on public.tokens;
create trigger tokens_pro_settle before insert or update of expires_at, paid_until, tier, email, user_id on public.tokens
  for each row execute function public.pc_tokens_settle();

-- The trigger above runs BEFORE the row is written: a write is settled under
-- the OLD values. This one settles under the NEW state once the row is
-- written or removed: a late invoice.payment_failed that only moves
-- paid_until back, a Pro -> Premium switch (the ended Pro row now counts), a
-- deleted Pro row. Recording what is due is never a reopening.
create or replace function public.pc_tokens_settle_after() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  if tg_op = 'UPDATE' and new.tier = 'pro' and new.user_id is not null then perform public.pc_settle_lapsed(new.user_id); end if;
  if old.tier = 'pro' and old.user_id is not null and (tg_op = 'DELETE' or old.user_id is distinct from new.user_id or new.tier is distinct from 'pro') then
    perform public.pc_settle_lapsed(old.user_id);
  end if;
  return null;
end $fn$;
drop trigger if exists tokens_pro_settle_after on public.tokens;
create trigger tokens_pro_settle_after after update of expires_at, paid_until, tier, user_id or delete on public.tokens
  for each row execute function public.pc_tokens_settle_after();

-- Rows Stripe is retrying right now: their last paid period ended where the
-- current (unpaid) one starts (the webhook's current_period_start).
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tokens'
               and column_name = 'current_period_start' and data_type like 'timestamp%') then
    execute $q$update public.tokens set paid_until = (extract(epoch from current_period_start) * 1000)::bigint
                where tier = 'pro' and subscription_status in ('past_due', 'unpaid') and paid_until is null
                  and current_period_start is not null$q$;
  end if;
end $$;

-- Close now what is already due (after the backfill above).
do $$
declare p uuid;
begin
  for p in select distinct l.pro_id from public.pro_links l where l.client_id is not null and l.closed_at is null and l.pro_id is not null loop
    perform public.pc_settle_lapsed(p);
  end loop;
end $$;

-- ── privileges ───────────────────────────────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array['pc_pro_closes_at(uuid)', 'pc_settle_lapsed(uuid)', 'pc_link_state(public.pro_links)', 'pc_pro_lapse()',
                           'pc_tokens_settle()', 'pc_tokens_settle_after()']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  execute 'grant execute on function public.pc_pro_lapse() to authenticated';
end $$;

commit;
