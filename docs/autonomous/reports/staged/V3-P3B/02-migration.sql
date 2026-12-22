-- V3-P3B · STEP 2 · MIGRATION — D-PRO-9, points 4A and 6A (approved by the
-- owner on 22.12.2026, with conditions). STAGED ONLY. Nobody runs this
-- automatically. Run AFTER V3-C1, V3-F1, V3-F2, V3-F3, V3-P2 and V3-P3, on the
-- Supabase TEST project first; production only after a separate approval.
-- Idempotent and atomic. Rollback: 04-rollback.sql.
--
-- 6A  Pro access belongs to the ACCOUNT, never to an email address.
--     Until now every Pro decision (pc_pro, pc_accept, pc_link_state,
--     pc_settle_lapsed, pc_pro_lapse) looked the tokens rows up BY EMAIL, so a
--     professional who changed the account's email to an address with someone
--     else's paid Pro rows got that Pro, and could reopen a collaboration that
--     was due to close. Now:
--       * tokens.user_id: the account a Pro row belongs to. Written by the
--         Stripe webhook from the Pro checkout's server-set metadata (the
--         signed-in, verified professional who started it), never from an
--         address. A Pro row without an owner grants nobody anything.
--       * the owner of a row, once set, never changes to another account
--         (pc:pro_owner_fixed), not even by the server.
--       * every Pro check reads the rows of auth.uid() / the link's pro_id.
--         The email-based functions are dropped, so nothing can use them.
--       * before an account's email changes, what is already due (60 days
--         past "paid until") is recorded as closed, in the same transaction.
--     Existing Pro rows get their owner once, here: the account that has the
--     row's email TODAY (the precheck counts rows no account can own).
--     Premium is unchanged (household access, by verified email, as before).
--
-- 4A  A professional who deletes their account (api/delete-my-data.js →
--     Supabase Auth deletes auth.users): the collaborations are no longer
--     deleted with it (they were: pro_links.pro_id ON DELETE CASCADE took the
--     client's plans, marks, consents and access log). Now, before the account
--     goes, in the same transaction:
--       * open collaborations are CLOSED for good (closed_reason 'pro_deleted');
--         one already closed keeps its own closure;
--       * every consent is withdrawn (the history stays: legal evidence);
--       * the professional's internal material is erased, not handed over:
--         drafts never published, the working copy behind a published plan,
--         and their private label for the client;
--       * invitations nobody accepted are deleted (only an invited address);
--       * the link keeps no reference to the deleted account (pro_id → null).
--     The client keeps what was theirs: the published plans exactly as
--     published, what was set for them (targets, diets, training days), their
--     own marks and notes, and the access log. They can read and export it,
--     and delete it all with "end" (pc_leave) or by deleting their account.
--     Nothing is kept beyond that: the professional's own data (profile,
--     documents, occupations, verification history) goes with the account
--     through the existing cascades.
-- Errors are raised as 'pc:<code>' (new: 'pro_owner_fixed').
--
-- DEPLOY ORDER: apply this migration FIRST, then deploy the code that reads
-- tokens.user_id (api/account.js, api/pro-checkout.js, api/stripe-webhook.js,
-- api/delete-my-data.js, with the Pro switch on). Rollback in reverse: revert
-- that code first, then 04-rollback.sql.
begin;

-- The ended Pro row pc_tokens_settle writes (Pro -> Premium switch) sets only
-- email, user_id, expires_at, tier, subscription_status: stop if the tokens
-- table needs anything else, or allows one row per address only.
do $$
begin
  if exists (select 1 from information_schema.columns c
              where c.table_schema = 'public' and c.table_name = 'tokens' and c.is_nullable = 'NO' and c.column_default is null
                and c.is_identity = 'NO' and c.column_name not in ('email', 'user_id', 'expires_at', 'tier', 'subscription_status')) then
    raise exception 'V3-P3B: public.tokens has a required column without a default. Stop: review pc_tokens_settle first.';
  end if;
  if exists (select 1 from pg_index i where i.indrelid = 'public.tokens'::regclass and i.indisunique and not i.indisprimary
              and exists (select 1 from pg_attribute a where a.attrelid = i.indrelid and a.attnum = any(i.indkey) and a.attname = 'email')
              and i.indnatts = 1) then
    raise exception 'V3-P3B: public.tokens allows one row per email. Stop: review pc_tokens_settle first.';
  end if;
end $$;

-- ── 6A: the owner of a Pro row ───────────────────────────────────────────────
alter table public.tokens add column if not exists user_id uuid;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tokens_user_id_fkey' and conrelid = 'public.tokens'::regclass) then
    alter table public.tokens add constraint tokens_user_id_fkey foreign key (user_id) references auth.users(id) on delete set null;
  end if;
end $$;
create index if not exists tokens_user_tier_idx on public.tokens (user_id, tier) where user_id is not null;

-- End of the effective Pro access of an ACCOUNT: 'infinity' (lifetime row), a
-- moment, or null (never had Pro). Only rows owned by that account count.
create or replace function public.pc_pro_paid_until(p_user uuid) returns timestamptz
language sql stable security definer set search_path = public, pg_temp as $$
  select case when bool_or(t.expires_at is null) then 'infinity'::timestamptz
              else to_timestamp(max(case when t.expires_at < 1000000000000 then t.expires_at * 1000 else t.expires_at end) / 1000.0) end
    from public.tokens t
   where p_user is not null and t.user_id = p_user and t.tier = 'pro'
$$;

create or replace function public.pc_pro_paid(p_user uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.pc_pro_paid_until(p_user) > now(), false)
$$;

-- Record the closure of every collaboration of this account that is 60 days
-- past "paid until" (as the tokens table stands NOW). Returns how many.
create or replace function public.pc_settle_lapsed(p_user uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare u timestamptz; n integer;
begin
  if p_user is null then return 0; end if;
  u := public.pc_pro_paid_until(p_user);
  if u = 'infinity'::timestamptz then return 0; end if;
  update public.pro_links l
     set closed_at = coalesce(u, l.accepted_at) + public.pc_lapse_grace(), closed_reason = 'pro_lapsed', updated_at = now()
   where l.pro_id = p_user
     and l.client_id is not null and l.closed_at is null
     and now() >= coalesce(u, l.accepted_at) + public.pc_lapse_grace();
  get diagnostics n = row_count;
  return n;
end $$;

-- As V3-P3, by account. A collaboration without a professional (account
-- deleted) is always closed (pro_links_owner), so it never reaches the lookup.
create or replace function public.pc_link_state(l public.pro_links) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare u timestamptz;
begin
  if l.client_id is null then return jsonb_build_object('state', 'invited'); end if;
  if l.closed_at is not null then return jsonb_build_object('state', 'closed', 'closed_at', l.closed_at); end if;
  u := coalesce(public.pc_pro_paid_until(l.pro_id), l.accepted_at);   -- never paid (not possible through pc_accept): from the acceptance
  if u > now() then return jsonb_build_object('state', 'active'); end if;
  if now() >= u + public.pc_lapse_grace() then return jsonb_build_object('state', 'closed', 'closed_at', u + public.pc_lapse_grace()); end if;
  return jsonb_build_object('state', 'suspended', 'closes_at', u + public.pc_lapse_grace());
end $$;

-- Before a Pro row is written or changed (a payment, a renewal, the owner set
-- on a row, a plan switch), close what was already 60 days past due under the
-- OLD rows (as V3-P3, by account). A failure aborts the write (the webhook
-- answers 500 and Stripe retries): reopening a closed collaboration is never
-- the fallback.
--   * the owner of a row never moves to another account (pro_owner_fixed);
--     it only becomes null when that account is deleted (FK on delete set null)
--   * a row that stops being Pro (portal plan switch Pro -> Premium) keeps the
--     access it carried as an ENDED Pro row of the same account (no Stripe
--     ids, so no webhook ever writes it): the 60 days are kept (review
--     22.12.2026). An email change on a row changes nothing any more.
create or replace function public.pc_tokens_settle() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare nowms bigint := (extract(epoch from now()) * 1000)::bigint; oldms bigint;   -- transaction time, as pc_link_state reads it
begin
  if tg_op = 'UPDATE' and old.user_id is not null and new.user_id is distinct from old.user_id
     and (new.user_id is not null or exists (select 1 from auth.users where id = old.user_id)) then
    perform public.pc_fail('pro_owner_fixed');
  end if;
  if tg_op = 'UPDATE' and old.tier = 'pro' and old.user_id is not null then perform public.pc_settle_lapsed(old.user_id); end if;
  if tg_op = 'UPDATE' and old.tier = 'pro' and old.user_id is not null and new.user_id is not null and new.tier is distinct from 'pro' then
    oldms := case when old.expires_at is null then null when old.expires_at < 1000000000000 then old.expires_at * 1000 else old.expires_at end;
    insert into public.tokens (email, user_id, expires_at, tier, subscription_status)
    values (old.email, old.user_id, least(coalesce(oldms, nowms), nowms), 'pro', 'canceled');
  end if;
  if new.tier = 'pro' and new.user_id is not null
     and (tg_op = 'INSERT' or new.user_id is distinct from old.user_id or old.tier is distinct from 'pro') then
    perform public.pc_settle_lapsed(new.user_id);
  end if;
  return new;
end $fn$;
drop trigger if exists tokens_pro_settle on public.tokens;
create trigger tokens_pro_settle before insert or update of expires_at, tier, email, user_id on public.tokens
  for each row execute function public.pc_tokens_settle();

-- Before an account's email changes: record what is already due (6A). The
-- access itself no longer depends on the email, so the change can neither
-- reopen nor skip anything; this records the state the moment it happens.
create or replace function public.pc_auth_email_settle() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  if new.email is distinct from old.email then perform public.pc_settle_lapsed(old.id); end if;
  return new;
end $fn$;
drop trigger if exists auth_users_pro_settle on auth.users;
create trigger auth_users_pro_settle before update of email on auth.users
  for each row execute function public.pc_auth_email_settle();

-- ── 4A: a deleted professional's collaborations close, the client's data stays ─
alter table public.pro_links alter column pro_id drop not null;
alter table public.pro_links alter column label drop not null;      -- erased with the account (the professional's private name for the client)
do $$
declare c text;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.pro_links'::regclass and contype = 'f' and confdeltype <> 'n'
              and conkey = array[(select attnum from pg_attribute where attrelid = 'public.pro_links'::regclass and attname = 'pro_id')]::smallint[] loop
    execute format('alter table public.pro_links drop constraint %I', c);
  end loop;
  if not exists (select 1 from pg_constraint where conrelid = 'public.pro_links'::regclass and conname = 'pro_links_pro_id_fkey') then
    alter table public.pro_links add constraint pro_links_pro_id_fkey foreign key (pro_id) references auth.users(id) on delete set null;
  end if;
  alter table public.pro_links drop constraint if exists pro_links_closed_ok;
  alter table public.pro_links add constraint pro_links_closed_ok check (
    (closed_at is null and closed_reason is null)
    or (closed_at is not null and closed_reason in ('pro_lapsed', 'pro_deleted') and client_id is not null));
  if not exists (select 1 from pg_constraint where conname = 'pro_links_owner' and conrelid = 'public.pro_links'::regclass) then
    alter table public.pro_links add constraint pro_links_owner check (pro_id is not null or closed_at is not null);
  end if;
end $$;

-- As V3-P3, plus: a closed collaboration may lose its professional (account
-- deleted) but never gets one back.
create or replace function public.pc_links_closed_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if old.closed_at is not null and (new.closed_at is distinct from old.closed_at or new.closed_reason is distinct from old.closed_reason
                                    or (new.pro_id is distinct from old.pro_id and new.pro_id is not null)
                                    or new.client_id is distinct from old.client_id) then
    perform public.pc_fail('link_closed');
  end if;
  return new;
end $$;

create or replace function public.pc_pro_account_gone() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  -- invitations nobody accepted: only an invited address, nothing of a client
  delete from public.pro_links where pro_id = old.id and client_id is null;
  -- open collaborations close for good; one already closed keeps its closure
  update public.pro_links set closed_at = now(), closed_reason = 'pro_deleted', updated_at = now()
   where pro_id = old.id and closed_at is null;
  -- every permission revoked at once (the history stays as evidence)
  update public.pro_link_consents c set withdrawn_at = now()
    from public.pro_links l where c.link_id = l.id and l.pro_id = old.id and c.withdrawn_at is null;
  -- the professional's internal material is not handed to the client
  delete from public.pro_plans p using public.pro_links l where p.link_id = l.id and l.pro_id = old.id and p.published is null;
  update public.pro_plans p set meals = '{}'::jsonb, day_types = null
    from public.pro_links l where p.link_id = l.id and l.pro_id = old.id;
  update public.pro_links set label = null where pro_id = old.id;
  return old;   -- then the foreign key sets pro_id to null
end $fn$;
drop trigger if exists auth_users_pro_gone on auth.users;
create trigger auth_users_pro_gone before delete on auth.users
  for each row execute function public.pc_pro_account_gone();

-- ── the professional (as V3-P2 / V3-P3, by account) ──────────────────────────
create or replace function public.pc_pro() returns public.professional_profiles
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare p public.professional_profiles;
begin
  if auth.uid() is null then perform public.pc_fail('not_signed_in'); end if;
  select * into p from public.professional_profiles where user_id = auth.uid();
  if not found then perform public.pc_fail('not_pro'); end if;
  if p.status <> 'verified' or (p.reverify_by is not null and p.reverify_by <= now()) then perform public.pc_fail('pro_not_verified'); end if;
  if cardinality(public.pv_categories(auth.uid())) = 0 then perform public.pc_fail('pro_not_verified'); end if;
  if not public.pc_pro_paid(auth.uid()) then perform public.pc_fail('pro_inactive'); end if;
  return p;
end $$;

create or replace function public.pc_end(p_link uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then perform public.pc_fail('not_signed_in'); end if;
  perform public.pc_settle_lapsed(auth.uid());
  -- allowed even when the professional's Pro has lapsed: ending never needs a payment
  delete from public.pro_links where id = p_link and pro_id = auth.uid() and client_id is not null and closed_at is null;
  if not found then perform public.pc_fail('not_found'); end if;
end $$;

create or replace function public.pc_invite(p_email text, p_label text, p_requested text[], p_token_hash text, p_days int default 7) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.professional_profiles; em text := lower(trim(p_email)); me text; iid uuid;
begin
  p := public.pc_pro();
  if em is null or em = '' then perform public.pc_fail('invalid_email'); end if;
  if p_days is null or p_days < 1 or p_days > 14 then perform public.pc_fail('invalid_field'); end if;
  if p_requested is null or cardinality(p_requested) < 1
     or (select count(distinct c) from unnest(p_requested) c) <> cardinality(p_requested)
     or not (p_requested <@ array['targets','restrictions','training_days','feedback','adherence']) then
    perform public.pc_fail('invalid_field');
  end if;
  select email into me from auth.users where id = auth.uid();
  if lower(coalesce(me, '')) = em then perform public.pc_fail('invite_self'); end if;
  perform public.pc_settle_lapsed(auth.uid());   -- record any closure first (normally done by the payment itself)
  if exists (select 1 from public.pro_links l join auth.users u on u.id = l.client_id
              where l.pro_id = auth.uid() and lower(u.email) = em and l.closed_at is null) then
    perform public.pc_fail('already_client');
  end if;
  delete from public.pro_links where pro_id = auth.uid() and client_id is null and email = em;
  if (select count(*) from public.pro_links where pro_id = auth.uid() and closed_at is null and (client_id is not null or expires_at > now())) >= 50 then
    perform public.pc_fail('too_many_clients');
  end if;
  insert into public.pro_links (pro_id, label, email, requested, token_hash, expires_at)
  values (auth.uid(), p_label, em, p_requested, p_token_hash, now() + make_interval(days => p_days)) returning id into iid;
  return iid;
end $$;

create or replace function public.pc_accept(p_token_hash text, p_granted text[]) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare i public.pro_links; em text; c text;
begin
  if auth.uid() is null then perform public.pc_fail('not_signed_in'); end if;
  select * into i from public.pro_links where token_hash = p_token_hash for update;
  if not found then perform public.pc_fail('invite_unknown'); end if;
  if i.client_id is not null then
    if i.client_id = auth.uid() then return i.id; end if;     -- double click: same answer, no error
    perform public.pc_fail('invite_used');
  end if;
  if i.expires_at <= now() then perform public.pc_fail('invite_expired'); end if;
  select email into em from auth.users where id = auth.uid();
  if lower(coalesce(em, '')) <> i.email then perform public.pc_fail('invite_other_email'); end if;
  if i.pro_id = auth.uid() then perform public.pc_fail('invite_self'); end if;
  -- the professional must still be allowed to work with clients
  if not exists (select 1 from public.professional_profiles p where p.user_id = i.pro_id and p.status = 'verified'
                    and (p.reverify_by is null or p.reverify_by > now()))
     or not public.pc_pro_paid(i.pro_id) then
    perform public.pc_fail('pro_unavailable');
  end if;
  if p_granted is null or not (p_granted <@ i.requested) then perform public.pc_fail('invalid_field'); end if;
  perform public.pc_settle_lapsed(i.pro_id);
  if exists (select 1 from public.pro_links where pro_id = i.pro_id and client_id = auth.uid() and closed_at is null) then perform public.pc_fail('already_client'); end if;
  if (select count(*) from public.pro_links where client_id = auth.uid() and closed_at is null) >= 3 then perform public.pc_fail('too_many_pros'); end if;
  update public.pro_links set client_id = auth.uid(), accepted_at = now(), updated_at = now() where id = i.id;
  foreach c in array (select coalesce(array_agg(distinct g), '{}') from unnest(p_granted) g) loop
    insert into public.pro_link_consents (link_id, category) values (i.id, c);
  end loop;
  return i.id;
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
    'closes_at', case when u is not null and u <> 'infinity'::timestamptz and u <= now() then u + public.pc_lapse_grace() end,
    'suspended', (select count(*) from public.pro_links l where l.pro_id = auth.uid() and l.client_id is not null
                    and l.closed_at is null and public.pc_link_state(l)->>'state' = 'suspended'),
    'closed', (select count(*) from public.pro_links l where l.pro_id = auth.uid() and l.client_id is not null
                 and public.pc_link_state(l)->>'state' = 'closed'));
end $$;

-- ── the client (as V3-P3, plus why a collaboration closed) ───────────────────
create or replace function public.pc_mine(p_week date) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare out jsonb := '[]'::jsonb; l public.pro_links; pl public.pro_plans; st jsonb;
begin
  if auth.uid() is null then perform public.pc_fail('not_signed_in'); end if;
  if p_week is null or extract(isodow from p_week) <> 1 then perform public.pc_fail('invalid_week'); end if;
  update public.pro_links set client_seen_at = now() where client_id = auth.uid();
  for l in select * from public.pro_links where client_id = auth.uid() order by accepted_at, id loop
    select * into pl from public.pro_plans where link_id = l.id and week = p_week;
    st := public.pc_link_state(l);
    out := out || jsonb_build_array(jsonb_build_object(
      'id', l.id, 'accepted_at', l.accepted_at, 'pro', public.pc_pro_card(l.pro_id),
      'state', st->>'state', 'closes_at', st->'closes_at', 'closed_at', st->'closed_at', 'closed_reason', l.closed_reason,
      'requested', to_jsonb(l.requested),
      'consents', coalesce((select jsonb_agg(jsonb_build_object('category', c.category, 'granted_at', c.granted_at) order by c.category)
                              from public.pro_link_consents c where c.link_id = l.id and c.withdrawn_at is null), '[]'::jsonb),
      'targets', jsonb_build_object('kcal', l.kcal, 'protein', l.protein, 'rest_kcal', l.rest_kcal, 'rest_protein', l.rest_protein),
      'diets', to_jsonb(l.diets), 'training_days', to_jsonb(l.training_days),
      'week', p_week,
      'plan', pl.published, 'day_types', pl.published_day_types, 'published_at', pl.published_at,
      'weeks_published', coalesce((select jsonb_agg(x.week order by x.week) from public.pro_plans x
                                     where x.link_id = l.id and x.published is not null and x.week between p_week - 28 and p_week + 14), '[]'::jsonb),
      'marks', coalesce((select jsonb_agg(jsonb_build_object('slot', m.slot, 'status', m.status, 'stars', m.stars,
                           'recommend', m.recommend, 'note', m.note) order by m.slot)
                           from public.pro_marks m where m.link_id = l.id and m.week = p_week), '[]'::jsonb),
      'access', coalesce((select jsonb_agg(jsonb_build_object('what', a.what, 'at', a.at) order by a.at desc)
                            from (select what, at from public.pro_access_log where link_id = l.id order by at desc limit 30) a), '[]'::jsonb)));
  end loop;
  return jsonb_build_object('week', p_week, 'pros', out);
end $$;

create or replace function public.pc_export() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then perform public.pc_fail('not_signed_in'); end if;
  return jsonb_build_object(
    'as_client', coalesce((select jsonb_agg(jsonb_build_object(
        'professional', public.pc_pro_card(l.pro_id), 'accepted_at', l.accepted_at, 'requested', to_jsonb(l.requested),
        'state', public.pc_link_state(l)->>'state', 'closed_at', public.pc_link_state(l)->'closed_at', 'closed_reason', l.closed_reason,
        'consent_history', coalesce((select jsonb_agg(jsonb_build_object('category', c.category, 'granted_at', c.granted_at, 'withdrawn_at', c.withdrawn_at)
                                       order by c.granted_at, c.id) from public.pro_link_consents c where c.link_id = l.id), '[]'::jsonb),
        'set_for_you', jsonb_build_object('kcal', l.kcal, 'protein', l.protein, 'rest_kcal', l.rest_kcal, 'rest_protein', l.rest_protein,
                                          'diets', to_jsonb(l.diets), 'training_days', to_jsonb(l.training_days)),
        'last_opened', l.client_seen_at,
        'published_plans', coalesce((select jsonb_agg(jsonb_build_object('week', p.week, 'meals', p.published,
                                       'day_types', p.published_day_types, 'published_at', p.published_at) order by p.week)
                                       from public.pro_plans p where p.link_id = l.id and p.published is not null), '[]'::jsonb),
        'your_marks', coalesce((select jsonb_agg(jsonb_build_object('week', m.week, 'slot', m.slot, 'status', m.status, 'stars', m.stars,
                                  'recommend', m.recommend, 'note', m.note, 'marked_at', m.marked_at) order by m.week, m.slot)
                                  from public.pro_marks m where m.link_id = l.id), '[]'::jsonb),
        'access_log', coalesce((select jsonb_agg(jsonb_build_object('what', a.what, 'at', a.at) order by a.at)
                                  from public.pro_access_log a where a.link_id = l.id), '[]'::jsonb)
      ) order by l.accepted_at, l.id) from public.pro_links l where l.client_id = auth.uid()), '[]'::jsonb),
    'as_professional', coalesce((select jsonb_agg(jsonb_build_object(
        'label', l.label, 'email', l.email, 'requested', to_jsonb(l.requested), 'invited_at', l.created_at,
        'expires_at', case when l.accepted_at is null then l.expires_at end, 'accepted_at', l.accepted_at,
        'state', public.pc_link_state(l)->>'state', 'closed_at', public.pc_link_state(l)->'closed_at',
        -- a closed collaboration no longer shows the client's current consents to the professional
        'consents_now', case when public.pc_link_state(l)->>'state' = 'closed' then null
                        else coalesce((select jsonb_agg(c.category order by c.category) from public.pro_link_consents c
                                    where c.link_id = l.id and c.withdrawn_at is null), '[]'::jsonb) end,
        'plans', coalesce((select jsonb_agg(jsonb_build_object('week', p.week, 'published_at', p.published_at) order by p.week)
                             from public.pro_plans p where p.link_id = l.id), '[]'::jsonb)
      ) order by l.created_at, l.id) from public.pro_links l where l.pro_id = auth.uid()), '[]'::jsonb));
end $$;

-- ── no email path left ───────────────────────────────────────────────────────
drop function if exists public.pc_pro_paid(text);
drop function if exists public.pc_pro_paid_until(text);
drop function if exists public.pc_settle_lapsed(text);

-- ── existing Pro rows: their owner, once ─────────────────────────────────────
-- The PROFESSIONAL account that has the row's email today (only a Pro account
-- can own Pro access, as in the webhook). The precheck counts the rows this
-- leaves without an owner: they grant nothing until they are linked.
update public.tokens t set user_id = u.id
  from auth.users u join public.profiles pf on pf.user_id = u.id and pf.kind = 'pro'
 where t.tier = 'pro' and t.user_id is null and u.email is not null
   and lower(trim(t.email)) = lower(trim(u.email));

-- Close now what is already past the 60 days (as V3-P3's first run, by account).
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
  foreach f in array array['pc_pro_paid_until(uuid)', 'pc_pro_paid(uuid)', 'pc_settle_lapsed(uuid)', 'pc_link_state(public.pro_links)',
                           'pc_tokens_settle()', 'pc_auth_email_settle()', 'pc_pro_account_gone()', 'pc_links_closed_guard()', 'pc_pro()',
                           'pc_end(uuid)', 'pc_invite(text, text, text[], text, integer)', 'pc_accept(text, text[])', 'pc_pro_lapse()',
                           'pc_mine(date)', 'pc_export()']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  -- signed-in people call these with their own session; each checks the caller
  foreach f in array array['pc_end(uuid)', 'pc_invite(text, text, text[], text, integer)', 'pc_accept(text, text[])', 'pc_pro_lapse()',
                           'pc_mine(date)', 'pc_export()']
  loop
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
