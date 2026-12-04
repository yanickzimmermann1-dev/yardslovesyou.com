-- 39-account-dashboard.sql
-- Kunden-Dashboard (account.html): private Produktion pro Nutzer (genau EIN Slot; neuer Upload ersetzt die alte).
--
-- So ausfuehren (einmal, VOR dem Deploy der Website):
--   1. Supabase Dashboard -> SQL Editor -> New query
--   2. Diese Datei komplett einfuegen und "Run" klicken
--   3. Am Ende zeigt die Check-Abfrage: tabelle_vorhanden = 1, rls_aktiv = true, policies = 4, eindeutig_index = 1, anon_zugriff = false
-- Mehrfach ausfuehrbar (idempotent).
--
-- Was passiert:
--   * Tabelle public.productions (nur der Besitzer sieht / aendert seine Zeilen)
--   * Eindeutiger Index: hoechstens 1 Zeile pro Nutzer
--   * Trigger: updated_at wird gesetzt, user_id ist unveraenderlich, audio_url darf sich nur
--     auf eine neue Datei desselben Nutzers (prod/<user_id>/...) aendern (= Ersetzen)
--   * Rechte: nur "authenticated", nicht "anon"

-- ---------- 1) Tabelle ----------
create table if not exists public.productions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 80),
  bpm          int  null check (bpm between 40 and 250),
  music_key    text null check (char_length(music_key) <= 12),
  status       text not null default 'wip' check (status in ('wip', 'finished')),
  notes        text null check (char_length(notes) <= 300),
  audio_url    text not null check (audio_url ~ '^https://audio\.yardslovesyou\.com/prod/'),
  duration_sec numeric null,
  size_bytes   int null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists productions_user_created_idx
  on public.productions (user_id, created_at desc);
create unique index if not exists productions_one_per_user_idx
  on public.productions (user_id);

-- ---------- 2) Row Level Security ----------
alter table public.productions enable row level security;

drop policy if exists "productions select own" on public.productions;
create policy "productions select own" on public.productions
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "productions insert own" on public.productions;
create policy "productions insert own" on public.productions
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "productions update own" on public.productions;
create policy "productions update own" on public.productions
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "productions delete own" on public.productions;
create policy "productions delete own" on public.productions
  for delete to authenticated using (user_id = auth.uid());

-- ---------- 3) Trigger ----------
-- Altes Limit-Trigger (falls frueher angelegt) entfernen
drop trigger if exists productions_limit_trg on public.productions;
drop function if exists public.productions_limit();

-- updated_at setzen; user_id fix; audio_url nur auf eine Datei desselben Nutzers
create or replace function public.productions_touch()
returns trigger
language plpgsql
as $$
begin
  new.user_id := old.user_id;
  if new.audio_url is distinct from old.audio_url
     and new.audio_url not like 'https://audio.yardslovesyou.com/prod/' || old.user_id::text || '/%' then
    new.audio_url := old.audio_url;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists productions_touch_trg on public.productions;
create trigger productions_touch_trg
  before update on public.productions
  for each row execute function public.productions_touch();

-- ---------- 4) Rechte ----------
-- Insert: the file must live in the caller's own folder prod/<user_id>/
create or replace function public.productions_insert_guard()
returns trigger
language plpgsql
as $$
begin
  if new.audio_url not like 'https://audio.yardslovesyou.com/prod/' || new.user_id::text || '/%' then
    raise exception 'Invalid audio file.';
  end if;
  return new;
end;
$$;

drop trigger if exists productions_insert_guard_trg on public.productions;
create trigger productions_insert_guard_trg
  before insert on public.productions
  for each row execute function public.productions_insert_guard();

revoke all on public.productions from anon;
revoke all on public.productions from public;
grant select, insert, update, delete on public.productions to authenticated;

-- ---------- check ----------
select
  (select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'productions') as tabelle_vorhanden,
  (select relrowsecurity from pg_class where oid = 'public.productions'::regclass) as rls_aktiv,
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'productions') as policies,
  (select count(*) from pg_indexes where schemaname = 'public' and indexname = 'productions_one_per_user_idx') as eindeutig_index,
  (select count(*) from pg_trigger where tgrelid = 'public.productions'::regclass and not tgisinternal) as trigger_anzahl,
  has_table_privilege('anon', 'public.productions', 'select') as anon_zugriff;
