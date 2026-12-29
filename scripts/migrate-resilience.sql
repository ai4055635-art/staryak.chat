-- Edge-Case-Härtung: serverseitige Längen- und Inhaltsgrenzen.
-- Bestehende Daten werden vorher bereinigt; Constraints gelten für alle neuen
-- und geänderten Zeilen (NOT VALID verhindert einen Fehlschlag bei Altzeilen).

-- 1) Profile: Anzeigename 1..60 Zeichen, Bio max. 160 Zeichen.
update public.profiles
set display_name = left(btrim(display_name), 60)
where char_length(display_name) > 60 or display_name <> btrim(display_name);

update public.profiles
set display_name = 'StarYak Nutzer'
where btrim(coalesce(display_name, '')) = '';

update public.profiles
set about = left(btrim(about), 160)
where char_length(about) > 160;

alter table public.profiles drop constraint if exists profiles_display_name_length;
alter table public.profiles
  add constraint profiles_display_name_length
  check (char_length(btrim(display_name)) between 1 and 60) not valid;

alter table public.profiles drop constraint if exists profiles_about_length;
alter table public.profiles
  add constraint profiles_about_length
  check (char_length(coalesce(about, '')) <= 160) not valid;

-- 2) Nachrichten: max. 4000 Zeichen, nie leer.
update public.messages
set body = left(body, 4000)
where char_length(body) > 4000;

update public.messages
set body = '…'
where btrim(coalesce(body, '')) = '';

alter table public.messages drop constraint if exists messages_body_length;
alter table public.messages
  add constraint messages_body_length
  check (char_length(body) between 1 and 4000) not valid;

-- 3) Gruppen-Titel: max. 60 Zeichen.
update public.conversations
set title = left(btrim(title), 60)
where title is not null and char_length(title) > 60;

alter table public.conversations drop constraint if exists conversations_title_length;
alter table public.conversations
  add constraint conversations_title_length
  check (title is null or char_length(title) <= 60) not valid;

-- 4) Support-/Audit-Hilfsfunktion: Profil-Update über RPC bleibt begrenzt
--    (ensure_profile kürzt übergebene Namen auf 60 Zeichen).
create or replace function public.sy_clamp_text(p_text text, p_max integer)
returns text
language sql
immutable
as $$
  select left(coalesce(p_text, ''), greatest(0, coalesce(p_max, 0)));
$$;

grant execute on function public.sy_clamp_text(text, integer) to anon, authenticated;
