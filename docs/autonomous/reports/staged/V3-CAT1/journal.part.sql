-- Un singur fondator (proprietarul): numește registratori, confirmă înscrieri, nu semnează nimic.
create table if not exists public.pro_catalog_founder (only_one boolean primary key default true check (only_one), user_id uuid not null);
-- Datele personale stau aici, separat, ca să poată fi șterse fără a atinge jurnalul.
create table if not exists public.pro_catalog_verifier_identity (
  verifier_id uuid primary key references auth.users(id) on delete cascade,
  full_name text, profession text, registry_body text, registry_number text, erased_at timestamptz
);
create table if not exists public.pro_catalog_journal (
  seq bigint primary key,
  prev_hash text not null check (prev_hash ~ '^[0-9a-f]{64}$'),
  payload text not null,                       -- exact textul din care s-a calculat amprenta
  hash text not null unique check (hash = encode(sha256(convert_to(prev_hash || E'\n' || payload, 'UTF8')), 'hex'))
);
alter table public.pro_catalog_founder enable row level security;
alter table public.pro_catalog_verifier_identity enable row level security;
alter table public.pro_catalog_journal enable row level security;
revoke all on public.pro_catalog_founder, public.pro_catalog_verifier_identity, public.pro_catalog_journal from public, anon, authenticated, service_role;
grant select on public.pro_catalog_journal, public.pro_catalog_founder to service_role;

create or replace function public.pc_journal_refuse() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'jurnalul nu se modifica si nu se sterge' using errcode = '42501'; end $$;
create or replace trigger pc_journal_no_change before update or delete on public.pro_catalog_journal for each row execute function public.pc_journal_refuse();
create or replace trigger pc_journal_no_truncate before truncate on public.pro_catalog_journal for each statement execute function public.pc_journal_refuse();
-- Alt fondator ar face neclar cine a avut dreptul la intrările vechi: se deschide alt jurnal.
create or replace trigger pc_founder_no_change before update or delete on public.pro_catalog_founder for each row execute function public.pc_journal_refuse();
create or replace trigger pc_founder_no_truncate before truncate on public.pro_catalog_founder for each statement execute function public.pc_journal_refuse();

-- Un text JSON (nu număr, nu obiect) care respectă un model.
create or replace function public.pc_text(j jsonb, re text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(j) = 'string' and (j #>> '{}') ~ re, false) $$;
create or replace function public.pc_hash(j jsonb) returns boolean language sql immutable set search_path = '' as $$
  select public.pc_text(j, '^[0-9a-f]{64}$') and (j #>> '{}') <> repeat('0', 64) $$;
create or replace function public.pc_int(j jsonb) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(j) = 'number' and (j #>> '{}') ~ '^[1-9][0-9]{0,8}$', false) $$;

create or replace function public.pc_events() returns table (seq bigint, p jsonb) language sql stable security definer set search_path = '' as $$
  select j.seq, j.payload::jsonb from public.pro_catalog_journal j $$;
-- Conturi care nu sunt ale unui om (servicii, AI, coordonator): numai din jurnal, ca să aibă aceeași stare la orice citire.
create or replace function public.pc_barred(p_id text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pc_events() e where e.p->>'event' = 'account_barred' and e.p->>'accountId' = p_id) $$;
create or replace function public.pc_is_registrar(p_id text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select e.p->>'event' = 'registrar_named' from public.pc_events() e
    where e.p->>'event' in ('registrar_named', 'registrar_removed') and e.p->>'registrarId' = p_id order by e.seq desc limit 1), false) and not public.pc_barred(p_id) $$;
-- Înscrierea în vigoare pentru un rol: ultima, dacă nu a urmat o suspendare.
create or replace function public.pc_registration(p_id text, p_role text) returns bigint language sql stable security definer set search_path = '' as $$
  select r.seq from (select max(e.seq) seq from public.pc_events() e where e.p->>'event' = 'verifier_registered' and e.p->>'verifierId' = p_id and e.p->>'role' = p_role) r
  where not public.pc_barred(p_id) and r.seq > coalesce((select max(e.seq) from public.pc_events() e where e.p->>'event' = 'verifier_suspended' and e.p->>'verifierId' = p_id), 0) $$;
create or replace function public.pc_active(p_id text, p_role text, p_on date) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pc_events() e where e.seq = public.pc_registration(p_id, p_role)
    and (e.p->>'validUntil')::date >= p_on
    and exists (select 1 from public.pc_events() c where c.p->>'event' = 'verifier_confirmed' and c.p->>'ofSeq' = e.seq::text)) $$;
create or replace function public.pc_role_of(p_kind text) returns text language sql immutable set search_path = '' as $$
  select case p_kind when 'text_reading' then 'reader' when 'kitchen_report' then 'tester' when 'approval' then 'professional' end $$;

-- Singura cale de scriere. Autorul este persoana autentificată; ora și numărul le pune serverul.
create or replace function public.pc_journal_append(p_event jsonb) returns table (seq bigint, hash text) language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_me text := auth.uid()::text; v_prev text; v_seq bigint; v_payload text; v_kind text; v_keys text; v_registrar boolean; v_founder boolean; v_t jsonb; v_of bigint; v_id text; v_at timestamptz; v_last timestamptz; v_on date;
  c_id constant text := '^[a-z0-9][a-z0-9._-]{2,63}$'; c_reason constant text := '^(error|content_changed|conflict_of_interest|licence_expired|identity_doubt|left_the_project|not_a_person|resolved)$';
begin
  if v_me is null then raise exception 'fara autentificare' using errcode = '42501'; end if;
  if jsonb_typeof(p_event) is distinct from 'object' or not public.pc_text(p_event->'event', '^[a-z_]+$') then raise exception 'campuri nepermise' using errcode = '22023'; end if;
  v_kind := p_event->>'event';
  select string_agg(k, ',' order by k collate "C") into v_keys from jsonb_object_keys(p_event) k;
  if v_keys is distinct from (case v_kind
      when 'registrar_named' then 'event,registrarId'
      when 'registrar_removed' then 'event,reasonCode,registrarId'
      when 'account_barred' then 'accountId,event,reasonCode'
      when 'verifier_registered' then 'event,identityEvidenceSha256,identityMethod,languages,registryEvidenceSha256,role,validUntil,verifierId'
      when 'verifier_confirmed' then 'event,ofSeq'
      when 'verifier_suspended' then 'event,pastDecisions,reasonCode,verifierId'
      when 'decision' then 'contentHash,event,kind,objectSha256,outcome,recordId,recordVersion'
      when 'decision_revoked' then 'event,ofSeq,reasonCode' end) then raise exception 'campuri nepermise' using errcode = '22023'; end if;
  if (p_event ? 'reasonCode' and not public.pc_text(p_event->'reasonCode', c_reason)) or (p_event ? 'ofSeq' and not public.pc_int(p_event->'ofSeq'))
    or (p_event ? 'verifierId' and not public.pc_text(p_event->'verifierId', c_id)) or (p_event ? 'registrarId' and not public.pc_text(p_event->'registrarId', c_id))
    or (p_event ? 'accountId' and not public.pc_text(p_event->'accountId', c_id)) then raise exception 'date nevalide' using errcode = '22023'; end if;

  perform pg_advisory_xact_lock(hashtext('pro_catalog_journal'));
  -- Ora nu merge înapoi. Dacă ceasul serverului a rămas în urmă cu peste 5 minute, nu se scrie nimic.
  select max((e.p->>'at')::timestamptz) into v_last from public.pc_events() e;
  v_at := greatest(clock_timestamp(), v_last); v_on := (v_at at time zone 'utc')::date;
  if v_last > clock_timestamp() + interval '5 minutes' then raise exception 'ceasul serverului este in urma' using errcode = '55000'; end if;
  v_registrar := public.pc_is_registrar(v_me);
  v_founder := exists (select 1 from public.pro_catalog_founder f where f.user_id::text = v_me);
  v_of := (p_event->>'ofSeq')::bigint;
  v_id := coalesce(p_event->>'verifierId', p_event->>'registrarId');
  if v_kind in ('registrar_named', 'verifier_registered') and (not exists (select 1 from auth.users u where u.id::text = v_id)
      or public.pc_barred(v_id) or exists (select 1 from public.pro_catalog_founder f where f.user_id::text = v_id)) then raise exception 'cont nepermis' using errcode = '42501'; end if;

  if v_kind = 'registrar_named' then
    if not v_founder or public.pc_is_registrar(v_id) or exists (select 1 from public.pc_events() e where e.p->>'event' = 'verifier_registered' and e.p->>'verifierId' = v_id) then raise exception 'numire nepermisa' using errcode = '42501'; end if;
  elsif v_kind = 'registrar_removed' then
    if not v_founder or not public.pc_is_registrar(v_id) then raise exception 'nepermis' using errcode = '42501'; end if;
  elsif v_kind = 'account_barred' then
    if not v_founder or public.pc_barred(p_event->>'accountId') or p_event->>'accountId' = v_me then raise exception 'nepermis' using errcode = '42501'; end if;
  elsif v_kind = 'verifier_registered' then
    if not v_registrar or exists (select 1 from public.pc_events() e where e.p->>'event' = 'registrar_named' and e.p->>'registrarId' = v_id) then raise exception 'inregistrare nepermisa' using errcode = '42501'; end if;
    if not (public.pc_text(p_event->'role', '^(reader|tester|professional)$') and public.pc_text(p_event->'identityMethod', '^(id_document_seen|qualified_signature|registry_and_video_call)$')
      and public.pc_hash(p_event->'identityEvidenceSha256') and (public.pc_hash(p_event->'registryEvidenceSha256') or (p_event->>'role' <> 'professional' and p_event->'registryEvidenceSha256' = 'null'::jsonb))
      -- Limbile pe care le poate citi: numai la cititor.
      and (case when p_event->>'role' = 'reader' then public.pc_text(p_event->'languages', '^(ro|en|es|fr|de|pt|ru|ar|zh|ja|hi|tr|it|ko)(,(ro|en|es|fr|de|pt|ru|ar|zh|ja|hi|tr|it|ko)){0,13}$') else p_event->'languages' = 'null'::jsonb end)
      and public.pc_text(p_event->'validUntil', '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')) then raise exception 'date nevalide' using errcode = '22023'; end if;
    if (p_event->>'validUntil')::date < v_on then raise exception 'date nevalide: expirat' using errcode = '22023'; end if;
  elsif v_kind = 'verifier_confirmed' then
    if not (v_registrar or v_founder) then raise exception 'nepermis' using errcode = '42501'; end if;
    select e.p into v_t from public.pc_events() e where e.seq = v_of and e.p->>'event' = 'verifier_registered';
    if v_t is null or public.pc_registration(v_t->>'verifierId', v_t->>'role') is distinct from v_of or exists (select 1 from public.pc_events() e where e.p->>'event' = 'verifier_confirmed' and e.p->>'ofSeq' = v_of::text) then raise exception 'inscriere inexistenta sau inchisa' using errcode = '22023'; end if;
    if v_t->>'actorId' = v_me then raise exception 'confirmarea cere alta persoana' using errcode = '42501'; end if;
  elsif v_kind = 'verifier_suspended' then
    if not (v_registrar or v_founder) then raise exception 'nepermis' using errcode = '42501'; end if;
    if not public.pc_text(p_event->'pastDecisions', '^(keep|void)$') or not exists (select 1 from public.pc_events() e where e.p->>'event' = 'verifier_registered' and e.p->>'verifierId' = v_id) then raise exception 'date nevalide' using errcode = '22023'; end if;
  elsif v_kind = 'decision' then
    if not (public.pc_text(p_event->'kind', '^(text_reading|kitchen_report|approval)$') and public.pc_text(p_event->'outcome', '^(approved|rejected|changes_requested)$') and public.pc_hash(p_event->'contentHash') and public.pc_hash(p_event->'objectSha256')
      and public.pc_text(p_event->'recordId', '^[a-z0-9][a-z0-9:._-]{0,119}$') and public.pc_int(p_event->'recordVersion')) then raise exception 'date nevalide' using errcode = '22023'; end if;
    if not public.pc_active(v_me, public.pc_role_of(p_event->>'kind'), v_on) then raise exception 'nu esti verificator activ pentru acest rol' using errcode = '42501'; end if;
  else
    select e.p into v_t from public.pc_events() e where e.seq = v_of and e.p->>'event' = 'decision';
    if v_t is null or (v_t->>'outcome' = 'approved' and public.pc_barred(v_t->>'actorId')) or exists (select 1 from public.pc_events() r join public.pc_events() d on d.p->>'event' = 'decision' and d.seq::text = r.p->>'ofSeq'
        where r.p->>'event' = 'decision_revoked' and r.seq > v_of and (d.seq = v_of
          -- Retragerea unei aprobări le retrage pe toate ale aceleiași persoane pentru același lucru.
          or (d.p->>'outcome' = 'approved' and v_t->>'outcome' = 'approved' and d.p->>'actorId' = v_t->>'actorId' and d.p->>'kind' = v_t->>'kind' and d.p->>'recordId' = v_t->>'recordId' and d.p->>'contentHash' = v_t->>'contentHash'
            and (d.p->>'kind' <> 'kitchen_report' or d.p->>'objectSha256' = v_t->>'objectSha256'))))
      or (v_t->>'outcome' = 'approved' and exists (select 1 from public.pc_events() e where e.seq > v_of and e.p->>'event' = 'verifier_suspended' and e.p->>'pastDecisions' = 'void' and e.p->>'verifierId' = v_t->>'actorId')) then raise exception 'decizie inexistenta sau deja retrasa' using errcode = '22023'; end if;
    -- O aprobare o poate retrage și registratorul sau fondatorul; un refuz, numai autorul, dacă e încă activ.
    if not (case when v_t->>'outcome' = 'approved' then v_t->>'actorId' = v_me or v_registrar or v_founder else v_t->>'actorId' = v_me and public.pc_active(v_me, public.pc_role_of(v_t->>'kind'), v_on) end) then raise exception 'nepermis' using errcode = '42501'; end if;
  end if;

  select j.seq, j.hash into v_seq, v_prev from public.pro_catalog_journal j order by j.seq desc limit 1;
  v_seq := coalesce(v_seq, 0) + 1; v_prev := coalesce(v_prev, repeat('0', 64));
  v_payload := (p_event || jsonb_build_object('seq', v_seq, 'actorId', v_me, 'at', to_char(v_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')))::text;
  return query insert into public.pro_catalog_journal as t (seq, prev_hash, payload, hash)
    values (v_seq, v_prev, v_payload, encode(sha256(convert_to(v_prev || E'\n' || v_payload, 'UTF8')), 'hex')) returning t.seq, t.hash;
end $$;
revoke all on function public.pc_journal_append(jsonb), public.pc_events(), public.pc_is_registrar(text), public.pc_registration(text, text), public.pc_active(text, text, date), public.pc_barred(text), public.pc_role_of(text),
  public.pc_text(jsonb, text), public.pc_hash(jsonb), public.pc_int(jsonb), public.pc_journal_refuse() from public, anon, authenticated, service_role;
-- Nimeni nu o cheama direct: numai functiile pc_cat_* de mai jos, care verifica intai continutul, rolul si conditiile.
