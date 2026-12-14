-- V3-F2 · STEP 2 · MIGRATION — Pro documents (spec V3 §2.5, §10.2 step 3, Q8).
-- STAGED ONLY. Run AFTER V3-C1 (and V3-F1), on the Supabase TEST project first.
--
-- Files live in a PRIVATE Storage bucket. Nobody reads or writes it directly:
-- there is NO storage policy for anon/authenticated. Every upload and every
-- view goes through short-lived signed URLs made by the server
-- (api/pro-documents.js for the professional, api/admin-pro.js for the owner),
-- after it checked the session, the account and the file.
-- The table below is the index of accepted files (one row = one checked file).
-- Rollback: 04-rollback.sql (the bucket must be emptied first, see there).
begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pro-documents', 'pro-documents', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = 10485760,
  allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png'];

create table if not exists public.pro_documents (
  id             bigint generated always as identity primary key,
  user_id        uuid not null references auth.users(id) on delete cascade,
  object_path    text not null unique check (object_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|jpg|png)$'),
  original_name  text not null check (char_length(original_name) between 1 and 120),
  mime           text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes     integer not null check (size_bytes between 1 and 10485760),
  created_at     timestamptz not null default now(),
  -- the path always starts with the owner's id: a row can never point at someone else's folder
  constraint pro_documents_own_folder check (split_part(object_path, '/', 1) = user_id::text)
);
create index if not exists pro_documents_user_idx on public.pro_documents (user_id, created_at);

-- at most 5 documents per professional (also enforced by the API)
create or replace function public.v3_pro_documents_limit() returns trigger
language plpgsql as $$
begin
  if (select count(*) from public.pro_documents where user_id = new.user_id) >= 5 then
    raise exception 'at most 5 documents';
  end if;
  return new;
end $$;
drop trigger if exists pro_documents_limit on public.pro_documents;
create trigger pro_documents_limit before insert on public.pro_documents
  for each row execute function public.v3_pro_documents_limit();

alter table public.pro_documents enable row level security;
revoke all on public.pro_documents from anon;
-- explicit (API auto-grant may be off): owners read their list; only the server writes
grant select on public.pro_documents to authenticated;
grant select, insert, delete on public.pro_documents to service_role;
revoke truncate, references, trigger on public.pro_documents from authenticated; -- least privilege (TRUNCATE ignores RLS)
-- the owner of the documents may SEE the list of their own files (names, sizes);
-- writes happen only through the server, which checks the file first
drop policy if exists pro_documents_own_select on public.pro_documents;
create policy pro_documents_own_select on public.pro_documents for select to authenticated using (user_id = auth.uid());

commit;
