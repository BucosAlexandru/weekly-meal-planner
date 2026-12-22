-- V3-P3 · STEP 2 · MIGRATION — D-PRO-9: collaborations when the professional's
-- Pro access ends (decision approved by the owner on 22.12.2026, option A, with
-- conditions 1–7). STAGED ONLY. Nobody runs this automatically. Run AFTER
-- V3-C1, V3-F1, V3-F2, V3-F3 and V3-P2, on the Supabase TEST project first;
-- production only after a separate approval. Idempotent and atomic. Rollback:
-- 04-rollback.sql.
--
-- The rule, decided HERE (not in the page or the API):
--   * "paid until" = the end of the professional's effective Pro access: the
--     latest tokens.expires_at of their tier-'pro' rows (null = lifetime). A
--     failed payment does NOT move it: while Stripe retries (past_due) the
--     webhook keeps the period end; access ends only when the subscription is
--     canceled / unpaid (api/stripe-webhook.js), and that is what is written.
--   * active     paid until is in the future: everything as before (consents,
--                verification and occupations are still checked as before);
--   * suspended  from "paid until" for 60 days: the professional is stopped
--                at once (pc_pro already refuses an unpaid professional:
--                'pro_inactive'); the client keeps reading, exporting,
--                withdrawing consents, marking meals and ending the
--                collaboration. Renewing inside the 60 days resumes it, but
--                only what is still valid: each category still needs the
--                client's open consent and the professional's verification;
--   * closed     60 days after "paid until": the collaboration is over for
--                good. Nothing is deleted (the client's plans, marks, consent
--                history and access log stay, for the client to read, export
--                or delete with "end"); the professional never sees it again,
--                not even after paying again, and cannot delete it either
--                (that would delete the client's data). A closed link is
--                never reopened: a new collaboration needs a new invitation.
--   The state is computed on every read (pc_link_state), so no scheduled job
--   is needed. The one moment a computed "closed" could turn back into
--   "active" is a new payment: a trigger on tokens records closed_at on the
--   links BEFORE the new access is written, in the same transaction.
-- Notifications: shown in the app (client page, professional's workspace and
-- renewal screen). This migration sends no email: the app has no mailer.
-- Errors are raised as 'pc:<code>' (new: 'link_closed').
begin;

-- ── the closure, once recorded, never changes ────────────────────────────────
alter table public.pro_links add column if not exists closed_at timestamptz;
alter table public.pro_links add column if not exists closed_reason text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'pro_links_closed_ok' and conrelid = 'public.pro_links'::regclass) then
    alter table public.pro_links add constraint pro_links_closed_ok check (
      (closed_at is null and closed_reason is null)
      or (closed_at is not null and closed_reason = 'pro_lapsed' and client_id is not null));
  end if;
end $$;

create or replace function public.pc_links_closed_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if old.closed_at is not null and (new.closed_at is distinct from old.closed_at or new.closed_reason is distinct from old.closed_reason
                                    or new.pro_id is distinct from old.pro_id or new.client_id is distinct from old.client_id) then
    perform public.pc_fail('link_closed');
  end if;
  return new;
end $$;
drop trigger if exists pro_links_closed_guard on public.pro_links;
create trigger pro_links_closed_guard before update on public.pro_links
  for each row execute function public.pc_links_closed_guard();

-- A closed collaboration keeps the client's history but does not block a NEW
-- one with the same professional: only a new invitation, accepted by the
-- client, starts it (with its own consents); the closed one stays closed.
drop index if exists public.pro_links_pair;
create unique index pro_links_pair on public.pro_links (pro_id, client_id) where client_id is not null and closed_at is null;

-- ── helpers ──────────────────────────────────────────────────────────────────
-- End of the effective Pro access for an email: 'infinity' (lifetime row),
-- a moment, or null (never had Pro). Same rows and units as pc_pro_paid.
create or replace function public.pc_pro_paid_until(p_email text) returns timestamptz
language sql stable security definer set search_path = public, pg_temp as $$
  select case when bool_or(t.expires_at is null) then 'infinity'::timestamptz
              else to_timestamp(max(case when t.expires_at < 1000000000000 then t.expires_at * 1000 else t.expires_at end) / 1000.0) end
    from public.tokens t
   where lower(trim(t.email)) = lower(trim(p_email)) and t.tier = 'pro'
$$;

-- The 60 days, in one place.
create or replace function public.pc_lapse_grace() returns interval
language sql immutable set search_path = public, pg_temp as $$ select interval '60 days' $$;

-- State of an accepted collaboration: { state: active | suspended | closed,
-- closes_at (suspended), closed_at (closed) }. Invitations: { state: invited }.
create or replace function public.pc_link_state(l public.pro_links) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare em text; u timestamptz;
begin
  if l.client_id is null then return jsonb_build_object('state', 'invited'); end if;
  if l.closed_at is not null then return jsonb_build_object('state', 'closed', 'closed_at', l.closed_at); end if;
  select email into em from auth.users where id = l.pro_id;
  u := coalesce(public.pc_pro_paid_until(em), l.accepted_at);   -- never paid (not possible through pc_accept): from the acceptance
  if u > now() then return jsonb_build_object('state', 'active'); end if;
  if now() >= u + public.pc_lapse_grace() then return jsonb_build_object('state', 'closed', 'closed_at', u + public.pc_lapse_grace()); end if;
  return jsonb_build_object('state', 'suspended', 'closes_at', u + public.pc_lapse_grace());
end $$;

-- Record the closure of every collaboration of this email's professional that
-- is 60 days past "paid until" (as the tokens table stands NOW). Returns how many.
create or replace function public.pc_settle_lapsed(p_email text) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare u timestamptz; n integer;
begin
  if p_email is null then return 0; end if;
  u := public.pc_pro_paid_until(p_email);
  if u = 'infinity'::timestamptz then return 0; end if;
  update public.pro_links l
     set closed_at = coalesce(u, l.accepted_at) + public.pc_lapse_grace(), closed_reason = 'pro_lapsed', updated_at = now()
   where l.pro_id in (select id from auth.users where lower(email) = lower(trim(p_email)))
     and l.client_id is not null and l.closed_at is null
     and now() >= coalesce(u, l.accepted_at) + public.pc_lapse_grace();
  get diagnostics n = row_count;
  return n;
end $$;

-- Before a Pro access row is written or changed (a payment, a renewal, the
-- owner's manual grant), close what was already 60 days past due under the
-- OLD rows. A failure aborts the write (the webhook answers 500 and Stripe
-- retries): reopening a closed collaboration is never the fallback.
--
-- A Pro row that stops being Pro for its email (a portal plan switch Pro ->
-- Premium rewrites the row's tier; an email change moves it) would otherwise
-- erase that professional's Pro history: "paid until" would fall back to the
-- acceptance date and close collaborations without the 60 days. So the Pro
-- access it carried is kept as an ENDED row (no Stripe ids, so no webhook ever
-- writes it): paid until = the switch, or its own end if that came first
-- (review 22.12.2026).
create or replace function public.pc_tokens_settle() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare nowms bigint := (extract(epoch from now()) * 1000)::bigint; oldms bigint;   -- transaction time, as pc_link_state reads it
begin
  if tg_op = 'UPDATE' and old.tier = 'pro' then perform public.pc_settle_lapsed(old.email); end if;
  if tg_op = 'UPDATE' and old.tier = 'pro' and old.email is not null
     and (new.tier is distinct from 'pro' or lower(trim(new.email)) is distinct from lower(trim(old.email))) then
    oldms := case when old.expires_at is null then null when old.expires_at < 1000000000000 then old.expires_at * 1000 else old.expires_at end;
    insert into public.tokens (email, expires_at, tier, subscription_status)
    values (old.email, least(coalesce(oldms, nowms), nowms), 'pro', 'canceled');
  end if;
  if new.tier = 'pro' and (tg_op = 'INSERT' or new.email is distinct from old.email or old.tier is distinct from 'pro') then
    perform public.pc_settle_lapsed(new.email);
  end if;
  return new;
end $fn$;
drop trigger if exists tokens_pro_settle on public.tokens;
create trigger tokens_pro_settle before insert or update of expires_at, tier, email on public.tokens
  for each row execute function public.pc_tokens_settle();

-- Close now what is already past the 60 days (first run).
do $$
declare e text;
begin
  for e in select distinct u.email from public.pro_links l join auth.users u on u.id = l.pro_id
            where l.client_id is not null and l.closed_at is null loop
    perform public.pc_settle_lapsed(e);
  end loop;
end $$;

-- ── the professional ─────────────────────────────────────────────────────────
-- One of the caller's collaborations, only while it is active.
create or replace function public.pc_my_link(p_link uuid) returns public.pro_links
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare l public.pro_links;
begin
  select * into l from public.pro_links where id = p_link and pro_id = auth.uid() and client_id is not null and closed_at is null;
  if not found then perform public.pc_fail('not_found'); end if;
  if public.pc_link_state(l)->>'state' <> 'active' then perform public.pc_fail('not_found'); end if;
  return l;
end $$;

-- Ending by the professional: only an open collaboration (a closed one holds
-- only the client's data now; the client decides about it). A collaboration
-- already 60 days past due is recorded as closed FIRST, so it is refused even
-- if no payment has recorded the closure yet (review 22.12.2026).
create or replace function public.pc_end(p_link uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me text;
begin
  if auth.uid() is null then perform public.pc_fail('not_signed_in'); end if;
  select email into me from auth.users where id = auth.uid();
  perform public.pc_settle_lapsed(me);
  -- allowed even when the professional's Pro has lapsed: ending never needs a payment
  delete from public.pro_links where id = p_link and pro_id = auth.uid() and client_id is not null and closed_at is null;
  if not found then perform public.pc_fail('not_found'); end if;
end $$;

-- As V3-P2, without closed collaborations, plus how many were closed.
create or replace function public.pc_home(p_week date) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.professional_profiles; l public.pro_links; links jsonb := '[]'::jsonb;
begin
  p := public.pc_pro();
  if p_week is null or extract(isodow from p_week) <> 1 then perform public.pc_fail('invalid_week'); end if;
  for l in select * from public.pro_links where pro_id = auth.uid() and client_id is not null and closed_at is null order by accepted_at, id loop
    links := links || jsonb_build_array(public.pc_link_view(l, p_week));
    if exists (select 1 from public.pro_link_consents where link_id = l.id and withdrawn_at is null
                  and category = any(public.pv_categories(auth.uid())))
       and not exists (select 1 from public.pro_access_log where link_id = l.id and what = 'list' and at > now() - interval '1 hour') then
      insert into public.pro_access_log (link_id, what) values (l.id, 'list');
    end if;
  end loop;
  return jsonb_build_object(
    'week', p_week,
    'pro', public.pc_pro_card(p.user_id) || jsonb_build_object('reverify_by', p.reverify_by),
    'clients', links,
    'closed', (select count(*) from public.pro_links where pro_id = auth.uid() and closed_at is not null),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'label', i.label, 'email', i.email,
                          'requested', to_jsonb(i.requested), 'created_at', i.created_at, 'expires_at', i.expires_at,
                          'expired', i.expires_at <= now()) order by i.created_at)
                          from public.pro_links i where i.pro_id = auth.uid() and i.client_id is null), '[]'::jsonb));
end $$;

-- As V3-F3; a closed collaboration is not "already a client" and does not count
-- toward the 50 clients.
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
  perform public.pc_settle_lapsed(me);   -- record any closure first (normally done by the payment itself)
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

-- As V3-F3; a closed collaboration is not "already a client" and does not count
-- toward the client's 3 professionals.
create or replace function public.pc_accept(p_token_hash text, p_granted text[]) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare i public.pro_links; em text; c text; pem text;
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
  select email into pem from auth.users where id = i.pro_id;
  if not exists (select 1 from public.professional_profiles p where p.user_id = i.pro_id and p.status = 'verified'
                    and (p.reverify_by is null or p.reverify_by > now()))
     or not public.pc_pro_paid(pem) then
    perform public.pc_fail('pro_unavailable');
  end if;
  if p_granted is null or not (p_granted <@ i.requested) then perform public.pc_fail('invalid_field'); end if;
  perform public.pc_settle_lapsed(pem);
  if exists (select 1 from public.pro_links where pro_id = i.pro_id and client_id = auth.uid() and closed_at is null) then perform public.pc_fail('already_client'); end if;
  if (select count(*) from public.pro_links where client_id = auth.uid() and closed_at is null) >= 3 then perform public.pc_fail('too_many_pros'); end if;
  update public.pro_links set client_id = auth.uid(), accepted_at = now(), updated_at = now() where id = i.id;
  foreach c in array (select coalesce(array_agg(distinct g), '{}') from unnest(p_granted) g) loop
    insert into public.pro_link_consents (link_id, category) values (i.id, c);
  end loop;
  return i.id;
end $$;

-- What a professional whose Pro has ended needs to know (works without a
-- payment): until when it was paid, when the suspended collaborations close,
-- and how many are suspended or closed. No client data.
create or replace function public.pc_pro_lapse() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare em text; u timestamptz;
begin
  if auth.uid() is null then perform public.pc_fail('not_signed_in'); end if;
  if not exists (select 1 from public.professional_profiles where user_id = auth.uid()) then perform public.pc_fail('not_pro'); end if;
  select email into em from auth.users where id = auth.uid();
  u := public.pc_pro_paid_until(em);
  return jsonb_build_object(
    'active', coalesce(u > now(), false),
    'paid_until', case when u is null or u = 'infinity'::timestamptz then null else u end,
    'closes_at', case when u is not null and u <> 'infinity'::timestamptz and u <= now() then u + public.pc_lapse_grace() end,
    'suspended', (select count(*) from public.pro_links l where l.pro_id = auth.uid() and l.client_id is not null
                    and l.closed_at is null and public.pc_link_state(l)->>'state' = 'suspended'),
    'closed', (select count(*) from public.pro_links l where l.pro_id = auth.uid() and l.client_id is not null
                 and public.pc_link_state(l)->>'state' = 'closed'));
end $$;

-- ── the client ───────────────────────────────────────────────────────────────
-- As V3-F3, plus each collaboration's state (active / suspended + closes_at /
-- closed + closed_at). Works in every state: the client's data stays readable.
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
      'state', st->>'state', 'closes_at', st->'closes_at', 'closed_at', st->'closed_at',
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

-- As V3-F3; a closed collaboration takes no new consent (withdrawing still works).
create or replace function public.pc_consent(p_link uuid, p_category text, p_granted boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare l public.pro_links;
begin
  l := public.pc_client_link(p_link);
  select * into l from public.pro_links where id = l.id for update;   -- one consent change at a time per link; sees a closure just recorded
  if p_granted is null or p_category is null or not (p_category = any(l.requested)) then perform public.pc_fail('invalid_field'); end if;
  if p_granted then
    if public.pc_link_state(l)->>'state' = 'closed' then perform public.pc_fail('link_closed'); end if;
    if not public.pc_has(l.id, p_category) then
      insert into public.pro_link_consents (link_id, category) values (l.id, p_category);
    end if;
    return;
  end if;
  update public.pro_link_consents set withdrawn_at = now() where link_id = l.id and category = p_category and withdrawn_at is null;
  if p_category = 'targets' then
    update public.pro_links set kcal = null, protein = null, rest_kcal = null, rest_protein = null, updated_at = now() where id = l.id;
  elsif p_category = 'restrictions' then
    update public.pro_links set diets = '{}', updated_at = now() where id = l.id;
  elsif p_category = 'training_days' then
    update public.pro_links set training_days = '{}', updated_at = now() where id = l.id;
    update public.pro_plans set day_types = null, published_day_types = null where link_id = l.id;
  end if;
end $$;

-- As V3-F3; a closed collaboration takes no new marks (removing one still works).
create or replace function public.pc_mark(p_link uuid, p_week date, p_slot text, p_status text, p_stars int, p_recommend boolean, p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare l public.pro_links; pl public.pro_plans;
begin
  l := public.pc_client_link(p_link);
  if public.pc_link_state(l)->>'state' = 'closed' then perform public.pc_fail('link_closed'); end if;
  if p_week is null or p_slot is null or p_slot !~ '^d[1-7][lc]$' or p_status not in ('cooked', 'skipped') then perform public.pc_fail('invalid_field'); end if;
  if p_status = 'skipped' and (p_stars is not null or p_recommend is not null) then perform public.pc_fail('invalid_field'); end if;
  select * into pl from public.pro_plans where link_id = l.id and week = p_week;
  if not found or pl.published is null or not (pl.published ? p_slot) then perform public.pc_fail('not_found'); end if;
  if p_week + (substr(p_slot, 2, 1)::int - 1) > current_date then perform public.pc_fail('too_early'); end if;
  if p_week < current_date - 34 then perform public.pc_fail('too_late'); end if;
  insert into public.pro_marks as m (link_id, week, slot, status, stars, recommend, note)
  values (l.id, p_week, p_slot, p_status, p_stars, p_recommend, nullif(p_note, ''))
  on conflict (link_id, week, slot) do update
    set status = excluded.status, stars = excluded.stars, recommend = excluded.recommend, note = excluded.note, marked_at = now();
end $$;

-- As V3-F3, plus the state of each collaboration (and when it closed).
create or replace function public.pc_export() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then perform public.pc_fail('not_signed_in'); end if;
  return jsonb_build_object(
    'as_client', coalesce((select jsonb_agg(jsonb_build_object(
        'professional', public.pc_pro_card(l.pro_id), 'accepted_at', l.accepted_at, 'requested', to_jsonb(l.requested),
        'state', public.pc_link_state(l)->>'state', 'closed_at', public.pc_link_state(l)->'closed_at',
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

-- ── privileges ───────────────────────────────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array['pc_links_closed_guard()', 'pc_pro_paid_until(text)', 'pc_lapse_grace()', 'pc_link_state(public.pro_links)',
                           'pc_settle_lapsed(text)', 'pc_tokens_settle()', 'pc_pro_lapse()',
                           'pc_my_link(uuid)', 'pc_end(uuid)', 'pc_home(date)', 'pc_invite(text, text, text[], text, integer)', 'pc_accept(text, text[])', 'pc_mine(date)', 'pc_consent(uuid, text, boolean)',
                           'pc_mark(uuid, date, text, text, integer, boolean, text)', 'pc_export()']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  -- signed-in people call these with their own session; each checks the caller
  foreach f in array array['pc_pro_lapse()', 'pc_end(uuid)', 'pc_home(date)', 'pc_invite(text, text, text[], text, integer)', 'pc_accept(text, text[])', 'pc_mine(date)', 'pc_consent(uuid, text, boolean)',
                           'pc_mark(uuid, date, text, text, integer, boolean, text)', 'pc_export()']
  loop
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
