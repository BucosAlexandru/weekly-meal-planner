-- V3-E1 · STEP 2 · MIGRATION — the household (spec V3 §1.3 stage 3a; plan phase E,
-- packages E1–E4; mockup docs/mockups/v3/dashboard-gospodarie.html, approved 10.12.2026).
-- STAGED ONLY. Nobody runs this automatically. Run AFTER V3-C1 (it needs
-- tokens.tier), on the Supabase TEST project first, then, after approval, on
-- production. Idempotent and atomic. Additive only. Rollback: 04-rollback.sql.
--
-- Stage 3a = adults with their own account, portions counted on who is at the
-- table, one shared plan, one shared shopping list, "who cooks" and the vote
-- for Saturday's meal. NO health data here (restrictions per member, minors'
-- profiles = stage 3b). Children are only a number, for portions.
--
-- Who may do what is decided HERE, not in the page or the API:
--   * a person belongs to at most one household (3a);
--   * members read their own household and nothing of any other (RLS below);
--   * nobody writes these tables directly: every change goes through one of the
--     hh_* functions, which check the caller (auth.uid()), the role and the rules;
--   * changes need the household's Premium: at least one administrator whose
--     verified email has an active Premium purchase (tokens, tier 'premium').
--     Without it the household stays readable, nothing is lost, writes stop;
--   * an invitation is a random secret held only by the link; the database
--     keeps its SHA-256. It is single use, expires (7 days by default), can be
--     revoked, and when it names an email only that verified email may accept it.
-- Errors are raised as 'hh:<code>' so the API can answer with a precise message.
begin;

-- ── tables ───────────────────────────────────────────────────────────────────
create table if not exists public.households (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 60),
  children    smallint not null default 0 check (children between 0 and 12),
  rev         bigint not null default 1,                 -- bumped on every change (cheap "anything new?" polling)
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.household_members (
  household_id  uuid not null references public.households(id) on delete cascade,
  user_id       uuid not null unique references auth.users(id) on delete cascade, -- one household per person (3a)
  role          text not null check (role in ('admin', 'member')),
  display_name  text not null check (char_length(display_name) between 1 and 40),
  joined_at     timestamptz not null default now(),
  primary key (household_id, user_id)
);

create table if not exists public.household_invites (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  email         text check (email is null or (char_length(email) <= 254 and email = lower(email) and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')),
  token_hash    text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  accepted_by   uuid references auth.users(id) on delete set null,
  accepted_at   timestamptz,
  revoked_at    timestamptz
);
create index if not exists household_invites_hh_idx on public.household_invites (household_id, created_at);

-- the shared plan: one row per meal slot of a week (d1l = Monday lunch … d7c = Sunday dinner)
create table if not exists public.household_slots (
  household_id  uuid not null references public.households(id) on delete cascade,
  week          date not null check (extract(isodow from week) = 1),   -- the Monday
  slot          text not null check (slot ~ '^d[1-7][lc]$'),
  recipe_ref    text check (char_length(recipe_ref) between 1 and 64),
  label         text check (char_length(label) between 1 and 120),
  cook_id       uuid references auth.users(id) on delete set null,
  absent        uuid[] not null default '{}' check (cardinality(absent) <= 12),
  updated_by    uuid references auth.users(id) on delete set null,
  updated_at    timestamptz not null default now(),
  primary key (household_id, week, slot)
);

create table if not exists public.household_list (
  id            bigint generated always as identity primary key,
  household_id  uuid not null references public.households(id) on delete cascade,
  label         text not null check (char_length(label) between 1 and 80),
  qty           text check (char_length(qty) <= 40),
  aisle         text check (char_length(aisle) <= 40),
  source        text not null default 'manual' check (source in ('manual', 'plan')),
  checked       boolean not null default false,
  checked_by    uuid references auth.users(id) on delete set null,
  checked_at    timestamptz,
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists household_list_hh_idx on public.household_list (household_id, id);

-- the vote for Saturday's dinner (slot d6c) of one week
create table if not exists public.household_polls (
  household_id  uuid not null references public.households(id) on delete cascade,
  week          date not null check (extract(isodow from week) = 1),
  candidates    text[] not null check (cardinality(candidates) between 2 and 5),
  labels        text[] not null,
  closes_at     timestamptz not null,
  closed_at     timestamptz,
  winner        text,
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  primary key (household_id, week),
  constraint household_polls_labels check (cardinality(labels) = cardinality(candidates))
);

create table if not exists public.household_votes (
  household_id  uuid not null,
  week          date not null,
  user_id       uuid not null references auth.users(id) on delete cascade,
  choice        text not null check (char_length(choice) between 1 and 64),
  voted_at      timestamptz not null default now(),
  primary key (household_id, week, user_id),
  foreign key (household_id, week) references public.household_polls(household_id, week) on delete cascade
);

-- ── helpers ──────────────────────────────────────────────────────────────────
-- The caller's household (bypasses RLS on household_members: no recursion).
create or replace function public.hh_my_household() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select household_id from public.household_members where user_id = auth.uid()
$$;

-- Active Premium for a verified email (same rule as check-access: several rows,
-- NULL = lifetime, seconds or milliseconds tolerated).
create or replace function public.hh_premium_email(p_email text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.tokens t
     where lower(trim(t.email)) = lower(trim(p_email))
       and coalesce(t.tier, 'premium') = 'premium'
       and (t.expires_at is null
            or (case when t.expires_at < 1000000000000 then t.expires_at * 1000 else t.expires_at end)
               > (extract(epoch from now()) * 1000)::bigint))
$$;

-- A household may change things while one of its administrators has Premium.
create or replace function public.hh_active(p_household uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.household_members m join auth.users u on u.id = m.user_id
     where m.household_id = p_household and m.role = 'admin' and public.hh_premium_email(u.email))
$$;

create or replace function public.hh_fail(p_code text) returns void
language plpgsql as $$ begin raise exception 'hh:%', p_code using errcode = 'P0001'; end $$;

-- The caller's membership, or an error. p_write: the household must be active.
create or replace function public.hh_me(p_write boolean default false, p_admin boolean default false)
returns public.household_members
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare m public.household_members;
begin
  if auth.uid() is null then perform public.hh_fail('not_signed_in'); end if;
  select * into m from public.household_members where user_id = auth.uid();
  if not found then perform public.hh_fail('no_household'); end if;
  if p_admin and m.role <> 'admin' then perform public.hh_fail('admin_only'); end if;
  if p_write and not public.hh_active(m.household_id) then perform public.hh_fail('premium_needed'); end if;
  return m;
end $$;

-- every change to a household's data bumps its revision (polling clients refetch)
create or replace function public.hh_bump() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare hid uuid;
begin
  hid := case when tg_op = 'DELETE' then old.household_id else new.household_id end;
  update public.households set rev = rev + 1, updated_at = now() where id = hid;
  return null;
end $$;
drop trigger if exists hh_bump on public.household_members;
create trigger hh_bump after insert or update or delete on public.household_members for each row execute function public.hh_bump();
drop trigger if exists hh_bump on public.household_invites;
create trigger hh_bump after insert or update or delete on public.household_invites for each row execute function public.hh_bump();
drop trigger if exists hh_bump on public.household_slots;
create trigger hh_bump after insert or update or delete on public.household_slots for each row execute function public.hh_bump();
drop trigger if exists hh_bump on public.household_list;
create trigger hh_bump after insert or update or delete on public.household_list for each row execute function public.hh_bump();
drop trigger if exists hh_bump on public.household_polls;
create trigger hh_bump after insert or update or delete on public.household_polls for each row execute function public.hh_bump();
drop trigger if exists hh_bump on public.household_votes;
create trigger hh_bump after insert or update or delete on public.household_votes for each row execute function public.hh_bump();

-- When someone leaves, is removed or deletes their account: they stop cooking,
-- their presence marks and open votes go, the household keeps an administrator
-- (the longest-standing member is promoted) and an empty household is deleted.
create or replace function public.hh_member_gone() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.households where id = old.household_id) then return null; end if;
  if not exists (select 1 from public.household_members where household_id = old.household_id) then
    delete from public.households where id = old.household_id;
    return null;
  end if;
  update public.household_slots set cook_id = null
   where household_id = old.household_id and cook_id = old.user_id;
  -- the open invitations they made stop working (a removed person keeps no way back in)
  update public.household_invites set revoked_at = now()
   where household_id = old.household_id and created_by = old.user_id
     and accepted_at is null and revoked_at is null;
  update public.household_slots set absent = array_remove(absent, old.user_id)
   where household_id = old.household_id and old.user_id = any(absent);
  delete from public.household_votes v using public.household_polls p
   where v.household_id = old.household_id and v.user_id = old.user_id
     and p.household_id = v.household_id and p.week = v.week and p.closed_at is null;
  if not exists (select 1 from public.household_members where household_id = old.household_id and role = 'admin') then
    update public.household_members set role = 'admin'
     where (household_id, user_id) = (
       select household_id, user_id from public.household_members
        where household_id = old.household_id order by joined_at, user_id limit 1);
  end if;
  return null;
end $$;
drop trigger if exists hh_member_gone on public.household_members;
create trigger hh_member_gone after delete on public.household_members for each row execute function public.hh_member_gone();

-- ── reading ──────────────────────────────────────────────────────────────────
-- A poll whose time is up is closed by whoever looks first: the most voted
-- candidate (ties: the earlier candidate) becomes Saturday's dinner. No votes:
-- closed without a winner, the slot is left as it was.
create or replace function public.hh_finalize(p_household uuid, p_week date) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.household_polls; w text; i int; best int := 0; n int;
begin
  select * into p from public.household_polls where household_id = p_household and week = p_week for update;
  if not found or p.closed_at is not null then return; end if;
  for i in 1 .. cardinality(p.candidates) loop
    select count(*) into n from public.household_votes v
     where v.household_id = p_household and v.week = p_week and v.choice = p.candidates[i];
    if n > best then best := n; w := p.candidates[i]; end if;
  end loop;
  update public.household_polls set closed_at = now(), winner = w where household_id = p_household and week = p_week;
  if w is not null then
    i := array_position(p.candidates, w);
    insert into public.household_slots as s (household_id, week, slot, recipe_ref, label, updated_by)
    values (p_household, p_week, 'd6c', w, p.labels[i], auth.uid())
    on conflict (household_id, week, slot) do update
      set recipe_ref = excluded.recipe_ref, label = excluded.label, updated_by = excluded.updated_by, updated_at = now();
  end if;
end $$;

create or replace function public.hh_rev() returns bigint
language sql stable security definer set search_path = public, pg_temp as $$
  select h.rev from public.households h join public.household_members m on m.household_id = h.id
   where m.user_id = auth.uid()
$$;

-- Everything the household page shows for one week, in one call.
create or replace function public.hh_state(p_week date) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.household_members; h public.households; pw date; r jsonb;
begin
  if auth.uid() is null then perform public.hh_fail('not_signed_in'); end if;
  if p_week is null or extract(isodow from p_week) <> 1 then perform public.hh_fail('invalid_week'); end if;
  select * into m from public.household_members where user_id = auth.uid();
  if not found then return jsonb_build_object('household', null); end if;
  for pw in select week from public.household_polls
             where household_id = m.household_id and closed_at is null and closes_at <= now() loop
    perform public.hh_finalize(m.household_id, pw);
  end loop;
  select * into h from public.households where id = m.household_id;
  r := jsonb_build_object(
    'household', jsonb_build_object('id', h.id, 'name', h.name, 'children', h.children, 'rev', h.rev,
                                    'active', public.hh_active(h.id), 'my_role', m.role, 'me', m.user_id),
    'week', p_week,
    'members', coalesce((select jsonb_agg(jsonb_build_object('user_id', x.user_id, 'display_name', x.display_name,
                          'role', x.role, 'joined_at', x.joined_at) order by x.joined_at, x.user_id)
                          from public.household_members x where x.household_id = h.id), '[]'::jsonb),
    'invites', case when m.role = 'admin' then coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email,
                          'created_at', i.created_at, 'expires_at', i.expires_at) order by i.created_at)
                          from public.household_invites i
                         where i.household_id = h.id and i.accepted_at is null and i.revoked_at is null
                           and i.expires_at > now()), '[]'::jsonb) else '[]'::jsonb end,
    'slots', coalesce((select jsonb_agg(jsonb_build_object('slot', s.slot, 'recipe_ref', s.recipe_ref, 'label', s.label,
                          'cook_id', s.cook_id, 'absent', to_jsonb(s.absent)) order by s.slot)
                          from public.household_slots s where s.household_id = h.id and s.week = p_week), '[]'::jsonb),
    'polls', coalesce((select jsonb_agg(jsonb_build_object('week', p.week, 'candidates', to_jsonb(p.candidates),
                          'labels', to_jsonb(p.labels), 'closes_at', p.closes_at, 'closed_at', p.closed_at,
                          'winner', p.winner,
                          'counts', (select coalesce(jsonb_object_agg(c.choice, c.n), '{}'::jsonb)
                                       from (select v.choice, count(*) n from public.household_votes v
                                              where v.household_id = h.id and v.week = p.week group by v.choice) c),
                          'voters', (select count(*) from public.household_votes v where v.household_id = h.id and v.week = p.week),
                          'mine', (select v.choice from public.household_votes v
                                    where v.household_id = h.id and v.week = p.week and v.user_id = auth.uid()))
                          order by p.week)
                          from public.household_polls p
                         where p.household_id = h.id and p.week in (p_week, p_week + 7)), '[]'::jsonb),
    'list', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'label', l.label, 'qty', l.qty, 'aisle', l.aisle,
                          'source', l.source, 'checked', l.checked, 'checked_by', l.checked_by, 'checked_at', l.checked_at)
                          order by l.id)
                          from public.household_list l where l.household_id = h.id), '[]'::jsonb));
  return r;
end $$;

-- What an invitation link leads to, before signing in (called by the server
-- only, with the service role, rate limited by the API). Says nothing about
-- the household's members or plan; only its name and who invited.
create or replace function public.hh_invite_preview(p_token_hash text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare i public.household_invites; hname text; inviter text;
begin
  select * into i from public.household_invites where token_hash = p_token_hash;
  if not found then return jsonb_build_object('status', 'unknown'); end if;
  select name into hname from public.households where id = i.household_id;
  select display_name into inviter from public.household_members where household_id = i.household_id and user_id = i.created_by;
  return jsonb_build_object(
    'status', case when i.revoked_at is not null then 'revoked'
                   when i.accepted_at is not null then 'used'
                   when i.expires_at <= now() then 'expired' else 'ok' end,
    'household_name', hname, 'inviter', inviter, 'for_email', i.email is not null);
end $$;

-- ── changing things (one function per action) ────────────────────────────────
create or replace function public.hh_create(p_name text, p_display_name text, p_children int default 0) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare hid uuid; em text;
begin
  if auth.uid() is null then perform public.hh_fail('not_signed_in'); end if;
  if exists (select 1 from public.household_members where user_id = auth.uid()) then perform public.hh_fail('already_in_household'); end if;
  select email into em from auth.users where id = auth.uid();
  if not public.hh_premium_email(em) then perform public.hh_fail('premium_needed'); end if;
  insert into public.households (name, children, created_by) values (p_name, coalesce(p_children, 0), auth.uid()) returning id into hid;
  insert into public.household_members (household_id, user_id, role, display_name) values (hid, auth.uid(), 'admin', p_display_name);
  return hid;
end $$;

create or replace function public.hh_update(p_name text, p_children int) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.household_members;
begin
  m := public.hh_me(true, true);
  update public.households set name = coalesce(p_name, name), children = coalesce(p_children, children), rev = rev + 1, updated_at = now()
   where id = m.household_id;
end $$;

create or replace function public.hh_rename_me(p_display_name text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.household_members;
begin
  m := public.hh_me(false, false);
  update public.household_members set display_name = p_display_name where user_id = m.user_id;
end $$;

-- p_email null = a link anyone may accept once; otherwise only that verified email.
-- A new invitation for the same email replaces the open one (the old link stops working).
create or replace function public.hh_invite(p_email text, p_token_hash text, p_days int default 7) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.household_members; iid uuid; em text := nullif(lower(trim(p_email)), '');
begin
  m := public.hh_me(true, true);
  if p_days is null or p_days < 1 or p_days > 14 then perform public.hh_fail('invalid_field'); end if;
  if em is not null and exists (select 1 from public.household_members x join auth.users u on u.id = x.user_id
                                 where x.household_id = m.household_id and lower(u.email) = em) then
    perform public.hh_fail('already_member');
  end if;
  update public.household_invites set revoked_at = now()
   where household_id = m.household_id and email = em and accepted_at is null and revoked_at is null;
  if (select count(*) from public.household_invites where household_id = m.household_id
        and accepted_at is null and revoked_at is null and expires_at > now()) >= 10 then
    perform public.hh_fail('too_many_invites');
  end if;
  if (select count(*) from public.household_members where household_id = m.household_id) >= 12 then
    perform public.hh_fail('household_full');
  end if;
  insert into public.household_invites (household_id, email, token_hash, created_by, expires_at)
  values (m.household_id, em, p_token_hash, auth.uid(), now() + make_interval(days => p_days)) returning id into iid;
  return iid;
end $$;

create or replace function public.hh_revoke(p_invite uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.household_members;
begin
  m := public.hh_me(false, true);
  update public.household_invites set revoked_at = now()
   where id = p_invite and household_id = m.household_id and accepted_at is null and revoked_at is null;
  if not found then perform public.hh_fail('not_found'); end if;
end $$;

create or replace function public.hh_accept(p_token_hash text, p_display_name text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare i public.household_invites; em text; cur uuid;
begin
  if auth.uid() is null then perform public.hh_fail('not_signed_in'); end if;
  select * into i from public.household_invites where token_hash = p_token_hash for update;
  if not found then perform public.hh_fail('invite_unknown'); end if;
  if i.revoked_at is not null then perform public.hh_fail('invite_revoked'); end if;
  if i.accepted_at is not null then
    -- double click by the same person, still a member: same answer, no error
    if i.accepted_by = auth.uid() and exists (select 1 from public.household_members
         where household_id = i.household_id and user_id = auth.uid()) then return i.household_id; end if;
    perform public.hh_fail('invite_used');
  end if;
  if i.expires_at <= now() then perform public.hh_fail('invite_expired'); end if;
  if not exists (select 1 from public.household_members
                  where household_id = i.household_id and user_id = i.created_by and role = 'admin') then
    perform public.hh_fail('invite_revoked');    -- whoever invited is no longer an administrator there
  end if;
  select email into em from auth.users where id = auth.uid();
  if i.email is not null and lower(coalesce(em, '')) <> i.email then perform public.hh_fail('invite_other_email'); end if;
  select household_id into cur from public.household_members where user_id = auth.uid();
  if cur = i.household_id then perform public.hh_fail('already_member'); end if;
  if cur is not null then perform public.hh_fail('already_in_household'); end if;
  if not public.hh_active(i.household_id) then perform public.hh_fail('premium_needed'); end if;
  if (select count(*) from public.household_members where household_id = i.household_id) >= 12 then
    perform public.hh_fail('household_full');
  end if;
  insert into public.household_members (household_id, user_id, role, display_name)
  values (i.household_id, auth.uid(), 'member', p_display_name);
  update public.household_invites set accepted_at = now(), accepted_by = auth.uid() where id = i.id;
  return i.household_id;
end $$;

create or replace function public.hh_leave() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.household_members;
begin
  m := public.hh_me(false, false);
  perform 1 from public.households where id = m.household_id for update;
  if m.role = 'admin'
     and exists (select 1 from public.household_members where household_id = m.household_id and user_id <> m.user_id)
     and not exists (select 1 from public.household_members where household_id = m.household_id and user_id <> m.user_id and role = 'admin') then
    perform public.hh_fail('last_admin');
  end if;
  delete from public.household_members where user_id = m.user_id;
end $$;

create or replace function public.hh_remove(p_user uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.household_members;
begin
  m := public.hh_me(false, true);
  if p_user = m.user_id then perform public.hh_fail('use_leave'); end if;
  delete from public.household_members where household_id = m.household_id and user_id = p_user;
  if not found then perform public.hh_fail('not_found'); end if;
end $$;

create or replace function public.hh_set_role(p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.household_members;
begin
  m := public.hh_me(false, true);
  if p_role not in ('admin', 'member') then perform public.hh_fail('invalid_field'); end if;
  -- two administrators demoting each other at the same moment: the second waits and sees the first
  perform 1 from public.households where id = m.household_id for update;
  if p_role = 'member' and not exists (select 1 from public.household_members
       where household_id = m.household_id and role = 'admin' and user_id <> p_user) then
    perform public.hh_fail('last_admin');
  end if;
  update public.household_members set role = p_role where household_id = m.household_id and user_id = p_user;
  if not found then perform public.hh_fail('not_found'); end if;
  if p_role = 'member' then
    update public.household_invites set revoked_at = now()
     where household_id = m.household_id and created_by = p_user and accepted_at is null and revoked_at is null;
  end if;
end $$;

-- Put a week's meals into the shared plan. p_slots: { "d1l": {"ref":"12","label":"…"} | null, … }.
-- Slots not named stay as they are; null clears the meal (cook and presence stay).
create or replace function public.hh_set_plan(p_week date, p_slots jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.household_members; k text; v jsonb;
begin
  m := public.hh_me(true, false);
  if p_week is null or extract(isodow from p_week) <> 1 then perform public.hh_fail('invalid_week'); end if;
  if p_week < current_date - 13 or p_week > current_date + 70 then perform public.hh_fail('invalid_week'); end if;
  if jsonb_typeof(p_slots) <> 'object' then perform public.hh_fail('invalid_field'); end if;
  for k, v in select * from jsonb_each(p_slots) loop
    if k !~ '^d[1-7][lc]$' then perform public.hh_fail('invalid_field'); end if;
    if jsonb_typeof(v) = 'null' then
      update public.household_slots set recipe_ref = null, label = null, updated_by = auth.uid(), updated_at = now()
       where household_id = m.household_id and week = p_week and slot = k;
    elsif jsonb_typeof(v) = 'object' and (v ? 'ref' or v ? 'label') then
      insert into public.household_slots as s (household_id, week, slot, recipe_ref, label, updated_by)
      values (m.household_id, p_week, k, nullif(v->>'ref', ''), nullif(v->>'label', ''), auth.uid())
      on conflict (household_id, week, slot) do update
        set recipe_ref = excluded.recipe_ref, label = excluded.label, updated_by = excluded.updated_by, updated_at = now();
    else
      perform public.hh_fail('invalid_field');
    end if;
  end loop;
end $$;

-- "Who cooks": a member takes or gives up a meal; an administrator may assign anyone.
create or replace function public.hh_set_cook(p_week date, p_slot text, p_user uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.household_members; cur uuid;
begin
  m := public.hh_me(true, false);
  if p_week is null or extract(isodow from p_week) <> 1 or p_slot !~ '^d[1-7][lc]$' then perform public.hh_fail('invalid_field'); end if;
  if p_user is not null and not exists (select 1 from public.household_members where household_id = m.household_id and user_id = p_user) then
    perform public.hh_fail('not_found');
  end if;
  select cook_id into cur from public.household_slots where household_id = m.household_id and week = p_week and slot = p_slot;
  -- (null-safe: "nobody cooks" and "nobody assigned yet" are NULL)
  if m.role <> 'admin' and not ((p_user is not distinct from m.user_id and (cur is null or cur = m.user_id))
                                or (p_user is null and cur is not distinct from m.user_id)) then
    perform public.hh_fail('admin_only');
  end if;
  insert into public.household_slots as s (household_id, week, slot, cook_id, updated_by)
  values (m.household_id, p_week, p_slot, p_user, auth.uid())
  on conflict (household_id, week, slot) do update set cook_id = excluded.cook_id, updated_by = excluded.updated_by, updated_at = now();
end $$;

-- Who is at the table: each member for themself; an administrator for anyone.
create or replace function public.hh_set_present(p_week date, p_slot text, p_user uuid, p_present boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.household_members;
begin
  m := public.hh_me(true, false);
  if p_week is null or extract(isodow from p_week) <> 1 or p_slot !~ '^d[1-7][lc]$' or p_present is null then perform public.hh_fail('invalid_field'); end if;
  if not exists (select 1 from public.household_members where household_id = m.household_id and user_id = p_user) then perform public.hh_fail('not_found'); end if;
  if m.role <> 'admin' and p_user is distinct from m.user_id then perform public.hh_fail('admin_only'); end if;
  insert into public.household_slots as s (household_id, week, slot, absent, updated_by)
  values (m.household_id, p_week, p_slot, case when p_present then '{}'::uuid[] else array[p_user] end, auth.uid())
  on conflict (household_id, week, slot) do update
    set absent = case when p_present then array_remove(s.absent, p_user)
                      else array_append(array_remove(s.absent, p_user), p_user) end,
        updated_by = excluded.updated_by, updated_at = now();
end $$;

create or replace function public.hh_list_add(p_label text, p_qty text, p_aisle text) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.household_members; nid bigint;
begin
  m := public.hh_me(true, false);
  if (select count(*) from public.household_list where household_id = m.household_id) >= 300 then perform public.hh_fail('list_full'); end if;
  insert into public.household_list (household_id, label, qty, aisle, source, created_by)
  values (m.household_id, p_label, nullif(p_qty, ''), nullif(p_aisle, ''), 'manual', auth.uid()) returning id into nid;
  return nid;
end $$;

-- Ticking states the wanted result (not a toggle): two people ticking the same
-- item at once both get "ticked", and the first one keeps the credit.
create or replace function public.hh_list_check(p_id bigint, p_checked boolean) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.household_members; l public.household_list;
begin
  m := public.hh_me(true, false);
  if p_checked is null then perform public.hh_fail('invalid_field'); end if;
  select * into l from public.household_list where id = p_id and household_id = m.household_id for update;
  if not found then perform public.hh_fail('not_found'); end if;
  if l.checked <> p_checked then
    update public.household_list
       set checked = p_checked,
           checked_by = case when p_checked then auth.uid() else null end,
           checked_at = case when p_checked then now() else null end
     where id = p_id returning * into l;
  end if;
  return jsonb_build_object('id', l.id, 'checked', l.checked, 'checked_by', l.checked_by, 'checked_at', l.checked_at);
end $$;

create or replace function public.hh_list_remove(p_id bigint) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.household_members;
begin
  m := public.hh_me(true, false);
  delete from public.household_list where id = p_id and household_id = m.household_id;
  if not found then perform public.hh_fail('not_found'); end if;
end $$;

create or replace function public.hh_list_clear_checked() returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.household_members; n int;
begin
  m := public.hh_me(true, false);
  delete from public.household_list where household_id = m.household_id and checked;
  get diagnostics n = row_count;
  return n;
end $$;

-- The list made from the shared plan replaces the previous plan items that
-- nobody has bought yet; bought ones and items added by hand stay.
create or replace function public.hh_list_from_plan(p_items jsonb) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.household_members; it jsonb; n int := 0;
begin
  m := public.hh_me(true, false);
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 200 then perform public.hh_fail('invalid_field'); end if;
  delete from public.household_list where household_id = m.household_id and source = 'plan' and not checked;
  if (select count(*) from public.household_list where household_id = m.household_id) + jsonb_array_length(p_items) > 300 then
    perform public.hh_fail('list_full');
  end if;
  for it in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(it) <> 'object' then perform public.hh_fail('invalid_field'); end if;
    if exists (select 1 from public.household_list where household_id = m.household_id and source = 'plan' and checked
                 and label = it->>'label' and coalesce(qty, '') = coalesce(it->>'qty', '')) then continue; end if;
    insert into public.household_list (household_id, label, qty, aisle, source, created_by)
    values (m.household_id, it->>'label', nullif(it->>'qty', ''), nullif(it->>'aisle', ''), 'plan', auth.uid());
    n := n + 1;
  end loop;
  return n;
end $$;

-- The vote always closes on Friday 20:00 (Europe/Bucharest) of that week, whatever the caller
-- sends in p_closes_at (kept only so the API call keeps its shape): nobody can shorten it.
create or replace function public.hh_poll_start(p_week date, p_candidates text[], p_labels text[], p_closes_at timestamptz) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.household_members; closes timestamptz;
begin
  m := public.hh_me(true, false);
  if p_week is null or extract(isodow from p_week) <> 1 then perform public.hh_fail('invalid_week'); end if;
  closes := ((p_week + 4)::timestamp + time '20:00') at time zone 'Europe/Bucharest';
  if closes <= now() then perform public.hh_fail('invalid_week'); end if;   -- too late for that week
  if p_candidates is null or p_labels is null or cardinality(p_candidates) < 2 or cardinality(p_candidates) > 5
     or cardinality(p_labels) <> cardinality(p_candidates)
     or (select count(distinct c) from unnest(p_candidates) c) <> cardinality(p_candidates)
     or exists (select 1 from unnest(p_candidates) c where c is null or char_length(c) not between 1 and 64)
     or exists (select 1 from unnest(p_labels) x where x is null or char_length(x) not between 1 and 120) then
    perform public.hh_fail('invalid_field');
  end if;
  if exists (select 1 from public.household_polls where household_id = m.household_id and week = p_week) then
    perform public.hh_fail('poll_exists');
  end if;
  insert into public.household_polls (household_id, week, candidates, labels, closes_at, created_by)
  values (m.household_id, p_week, p_candidates, p_labels, closes, auth.uid());
end $$;

create or replace function public.hh_vote(p_week date, p_choice text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.household_members; p public.household_polls;
begin
  m := public.hh_me(true, false);
  select * into p from public.household_polls where household_id = m.household_id and week = p_week;
  if not found then perform public.hh_fail('not_found'); end if;
  if p.closed_at is not null or p.closes_at <= now() then perform public.hh_fail('poll_closed'); end if;
  if p_choice is null or not (p_choice = any(p.candidates)) then perform public.hh_fail('invalid_field'); end if;
  insert into public.household_votes (household_id, week, user_id, choice) values (m.household_id, p_week, auth.uid(), p_choice)
  on conflict (household_id, week, user_id) do update set choice = excluded.choice, voted_at = now();
end $$;

-- An administrator may close the vote early (the result counts as usual).
create or replace function public.hh_poll_close(p_week date) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.household_members;
begin
  m := public.hh_me(true, true);
  if not exists (select 1 from public.household_polls where household_id = m.household_id and week = p_week and closed_at is null) then
    perform public.hh_fail('not_found');
  end if;
  perform public.hh_finalize(m.household_id, p_week);
end $$;

-- ── privileges and RLS ───────────────────────────────────────────────────────
alter table public.households         enable row level security;
alter table public.household_members  enable row level security;
alter table public.household_invites  enable row level security;
alter table public.household_slots    enable row level security;
alter table public.household_list     enable row level security;
alter table public.household_polls    enable row level security;
alter table public.household_votes    enable row level security;

revoke all on public.households, public.household_members, public.household_invites, public.household_slots,
              public.household_list, public.household_polls, public.household_votes from anon, authenticated;
-- members may READ their own household (RLS below); nobody writes directly
grant select on public.households, public.household_members, public.household_invites, public.household_slots,
                public.household_list, public.household_polls, public.household_votes to authenticated;
grant all on public.households, public.household_members, public.household_invites, public.household_slots,
             public.household_list, public.household_polls, public.household_votes to service_role;

drop policy if exists hh_read on public.households;
create policy hh_read on public.households for select to authenticated using (id = public.hh_my_household());
drop policy if exists hh_read on public.household_members;
create policy hh_read on public.household_members for select to authenticated using (household_id = public.hh_my_household());
drop policy if exists hh_read on public.household_invites;   -- invitations: administrators only
create policy hh_read on public.household_invites for select to authenticated using (
  household_id = public.hh_my_household()
  and exists (select 1 from public.household_members x where x.user_id = auth.uid() and x.role = 'admin'));
drop policy if exists hh_read on public.household_slots;
create policy hh_read on public.household_slots for select to authenticated using (household_id = public.hh_my_household());
drop policy if exists hh_read on public.household_list;
create policy hh_read on public.household_list for select to authenticated using (household_id = public.hh_my_household());
drop policy if exists hh_read on public.household_polls;
create policy hh_read on public.household_polls for select to authenticated using (household_id = public.hh_my_household());
drop policy if exists hh_read on public.household_votes;
create policy hh_read on public.household_votes for select to authenticated using (household_id = public.hh_my_household());

-- functions: callable by signed-in users only (the preview: by the server only)
do $$
declare f text;
begin
  foreach f in array array[
    'hh_my_household()', 'hh_premium_email(text)', 'hh_active(uuid)', 'hh_fail(text)', 'hh_me(boolean, boolean)',
    'hh_bump()', 'hh_member_gone()', 'hh_finalize(uuid, date)', 'hh_rev()', 'hh_state(date)', 'hh_invite_preview(text)',
    'hh_create(text, text, integer)', 'hh_update(text, integer)', 'hh_rename_me(text)', 'hh_invite(text, text, integer)',
    'hh_revoke(uuid)', 'hh_accept(text, text)', 'hh_leave()', 'hh_remove(uuid)', 'hh_set_role(uuid, text)',
    'hh_set_plan(date, jsonb)', 'hh_set_cook(date, text, uuid)', 'hh_set_present(date, text, uuid, boolean)',
    'hh_list_add(text, text, text)', 'hh_list_check(bigint, boolean)', 'hh_list_remove(bigint)',
    'hh_list_clear_checked()', 'hh_list_from_plan(jsonb)', 'hh_poll_start(date, text[], text[], timestamp with time zone)',
    'hh_vote(date, text)', 'hh_poll_close(date)']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array[
    'hh_my_household()', 'hh_rev()', 'hh_state(date)', 'hh_create(text, text, integer)', 'hh_update(text, integer)',
    'hh_rename_me(text)', 'hh_invite(text, text, integer)', 'hh_revoke(uuid)', 'hh_accept(text, text)', 'hh_leave()',
    'hh_remove(uuid)', 'hh_set_role(uuid, text)', 'hh_set_plan(date, jsonb)', 'hh_set_cook(date, text, uuid)',
    'hh_set_present(date, text, uuid, boolean)', 'hh_list_add(text, text, text)', 'hh_list_check(bigint, boolean)',
    'hh_list_remove(bigint)', 'hh_list_clear_checked()', 'hh_list_from_plan(jsonb)',
    'hh_poll_start(date, text[], text[], timestamp with time zone)', 'hh_vote(date, text)', 'hh_poll_close(date)']
  loop
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
