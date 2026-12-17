-- StarYak Chat: private Chats + Benutzernamen
-- - Keine öffentlichen Chaträume mehr (channels + channel_messages-Policies entfernt)
-- - Jedes Profil bekommt einen eindeutigen Benutzernamen (username)
-- - Private Direkt- und Gruppenchats über conversations / conversation_members

begin;

-- 1) Benutzername-Spalte anlegen und bestehende Profile auffüllen
alter table public.profiles add column if not exists username text;

do $$
declare
  r record;
  base text;
  cand text;
  n int;
begin
  for r in select id, display_name from public.profiles where username is null order by created_at loop
    base := lower(regexp_replace(coalesce(nullif(r.display_name, ''), 'user'), '[^a-zA-Z0-9_]', '', 'g'));
    if length(base) < 3 then
      base := 'user' || base;
    end if;
    base := left(base, 16);
    cand := base;
    n := 0;
    while exists (select 1 from public.profiles where lower(username) = cand) loop
      n := n + 1;
      cand := left(base, 16) || n::text;
    end loop;
    update public.profiles set username = cand where id = r.id;
  end loop;
end $$;

alter table public.profiles alter column username set not null;
create unique index if not exists profiles_username_lower_key on public.profiles (lower(username));
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_username_format'
  ) then
    alter table public.profiles
      add constraint profiles_username_format check (username ~ '^[a-z0-9_]{3,20}$');
  end if;
end $$;

-- 2) Hilfsfunktion für freie Benutzernamen
create or replace function public.sy_generate_username(p_base text)
returns text
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_base text;
  v_candidate text;
  n int := 0;
begin
  v_base := lower(regexp_replace(coalesce(p_base, ''), '[^a-zA-Z0-9_]', '', 'g'));
  if length(v_base) < 3 then
    v_base := 'user' || v_base;
  end if;
  v_base := left(v_base, 16);
  if length(v_base) < 3 then
    v_base := 'user';
  end if;
  v_candidate := v_base;
  while exists (select 1 from public.profiles p where lower(p.username) = lower(v_candidate)) loop
    n := n + 1;
    v_candidate := left(v_base, 16) || n::text;
  end loop;
  return v_candidate;
end;
$$;

-- 3) Neue Auth-Nutzer bekommen direkt einen Benutzernamen
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_display text;
  v_username text;
begin
  v_display := left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''), split_part(coalesce(new.email, ''), '@', 1), 'StarYak Nutzer'), 60);
  v_username := lower(btrim(coalesce(new.raw_user_meta_data ->> 'username', '')));
  if v_username !~ '^[a-z0-9_]{3,20}$'
     or exists (select 1 from public.profiles p where lower(p.username) = v_username) then
    v_username := public.sy_generate_username(coalesce(nullif(v_username, ''), v_display, 'user'));
  end if;
  insert into public.profiles (id, display_name, phone, username)
  values (new.id, v_display, new.phone, v_username)
  on conflict (id) do nothing;
  return new;
end;
$$;

-- 4) Profil anlegen (mit optionalem Benutzernamen)
drop function if exists public.ensure_profile(text);

create or replace function public.ensure_profile(p_display_name text default null, p_username text default null)
returns public.profiles
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user uuid := auth.uid();
  v_name text;
  v_username text;
  v_row public.profiles;
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;
  select p.* into v_row from public.profiles p where p.id = v_user;
  if found then
    return v_row;
  end if;
  v_name := left(coalesce(nullif(btrim(p_display_name), ''), 'StarYak Nutzer'), 60);
  v_username := lower(btrim(coalesce(p_username, '')));
  if v_username <> '' and v_username !~ '^[a-z0-9_]{3,20}$' then
    raise exception 'Der Benutzername muss 3 bis 20 Zeichen haben und darf nur Kleinbuchstaben, Zahlen und _ enthalten.';
  end if;
  if v_username = '' or exists (select 1 from public.profiles p where lower(p.username) = v_username) then
    v_username := public.sy_generate_username(coalesce(nullif(v_username, ''), v_name, 'user'));
  end if;
  insert into public.profiles (id, display_name, username)
  values (v_user, v_name, v_username)
  on conflict (id) do nothing;
  select p.* into v_row from public.profiles p where p.id = v_user;
  return v_row;
end;
$$;

-- 5) Benutzernamen prüfen und ändern
create or replace function public.check_username_available(p_username text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select case
    when lower(btrim(coalesce(p_username, ''))) !~ '^[a-z0-9_]{3,20}$' then false
    else not exists (
      select 1 from public.profiles p
      where lower(p.username) = lower(btrim(p_username))
    )
  end;
$$;

grant execute on function public.check_username_available(text) to anon, authenticated;

create or replace function public.update_my_username(p_username text)
returns public.profiles
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user uuid := auth.uid();
  v_username text := lower(btrim(coalesce(p_username, '')));
  v_row public.profiles;
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;
  if v_username !~ '^[a-z0-9_]{3,20}$' then
    raise exception 'Der Benutzername muss 3 bis 20 Zeichen haben und darf nur Kleinbuchstaben, Zahlen und _ enthalten.';
  end if;
  if exists (select 1 from public.profiles p where lower(p.username) = v_username and p.id <> v_user) then
    raise exception 'Dieser Benutzername ist bereits vergeben.';
  end if;
  update public.profiles set username = v_username where id = v_user;
  select p.* into v_row from public.profiles p where p.id = v_user;
  return v_row;
end;
$$;

-- 6) Personen nur über den exakten Benutzernamen finden (keine öffentliche Liste)
create or replace function public.find_user_by_username(p_username text)
returns table(id uuid, username text, display_name text, avatar_url text, about text)
language sql
stable
security definer
set search_path to ''
as $$
  select p.id, p.username, p.display_name, p.avatar_url, p.about
  from public.profiles p
  where auth.uid() is not null
    and lower(p.username) = lower(btrim(coalesce(p_username, '')))
    and p.id <> auth.uid()
  limit 1;
$$;

-- 7) Private Direktchats und Gruppen über Benutzernamen
create or replace function public.sy_create_direct_chat_by_username(_username text)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  _me uuid := auth.uid();
  _other uuid;
  _conv uuid;
begin
  if _me is null then
    raise exception 'Bitte melde dich zuerst an.';
  end if;
  select p.id into _other from public.profiles p
    where lower(p.username) = lower(btrim(coalesce(_username, '')))
    limit 1;
  if _other is null then
    raise exception 'Kein Nutzer mit diesem Benutzernamen gefunden.';
  end if;
  if _other = _me then
    raise exception 'Du kannst keinen Chat mit dir selbst starten.';
  end if;
  select c.id into _conv from public.conversations c
    where c.kind = 'direct'
      and exists (select 1 from public.conversation_members a where a.conversation_id = c.id and a.user_id = _me)
      and exists (select 1 from public.conversation_members b where b.conversation_id = c.id and b.user_id = _other)
    limit 1;
  if _conv is not null then
    return _conv;
  end if;
  insert into public.conversations (kind, created_by) values ('direct', _me) returning id into _conv;
  insert into public.conversation_members (conversation_id, user_id, role)
  values (_conv, _me, 'admin'), (_conv, _other, 'admin');
  return _conv;
end;
$$;

create or replace function public.sy_create_group_chat_by_usernames(_title text, _usernames text[])
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  _me uuid := auth.uid();
  _conv uuid;
  _ids uuid[];
  _missing text;
begin
  if _me is null then
    raise exception 'Bitte melde dich zuerst an.';
  end if;
  if coalesce(trim(_title), '') = '' then
    raise exception 'Gib deiner Gruppe einen Namen.';
  end if;
  select string_agg(q.x, ', ') into _missing
  from (
    select distinct lower(btrim(x)) as x
    from unnest(coalesce(_usernames, '{}'::text[])) as x
    where btrim(coalesce(x, '')) <> ''
  ) q
  where not exists (select 1 from public.profiles p where lower(p.username) = q.x);
  if _missing is not null then
    raise exception 'Benutzername nicht gefunden: %', _missing;
  end if;
  select coalesce(array_agg(distinct p.id), '{}'::uuid[]) into _ids
  from public.profiles p
  where lower(p.username) = any(
    select lower(btrim(x)) from unnest(coalesce(_usernames, '{}'::text[])) as x
  )
  and p.id <> _me;
  if coalesce(array_length(_ids, 1), 0) = 0 then
    raise exception 'Füge mindestens eine Person über ihren Benutzernamen hinzu.';
  end if;
  insert into public.conversations (kind, title, created_by)
  values ('group', left(trim(_title), 60), _me)
  returning id into _conv;
  insert into public.conversation_members (conversation_id, user_id, role)
  values (_conv, _me, 'admin');
  insert into public.conversation_members (conversation_id, user_id, role)
  select _conv, unnest(_ids), 'member'
  on conflict do nothing;
  return _conv;
end;
$$;

-- 8) Profile nur für sich selbst, Chat-Partner und Kontakte sichtbar
create or replace function public.can_see_profile(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select p_user = auth.uid()
    or exists (
      select 1
      from public.conversation_members a
      join public.conversation_members b on a.conversation_id = b.conversation_id
      where a.user_id = auth.uid() and b.user_id = p_user
    )
    or exists (
      select 1 from public.chat_members a
      join public.chat_members b on a.chat_id = b.chat_id
      where a.user_id = auth.uid() and b.user_id = p_user
    )
    or exists (
      select 1 from public.contacts c
      where (c.owner_id = auth.uid() and c.contact_id = p_user)
         or (c.owner_id = p_user and c.contact_id = auth.uid())
    );
$$;

-- 9) Öffentliche Chaträume entfernen
drop policy if exists channels_select_authenticated on public.channels;
drop policy if exists channels_insert_authenticated on public.channels;
drop policy if exists channels_update_creator on public.channels;
drop policy if exists channels_delete_creator on public.channels;
drop policy if exists channel_messages_select on public.messages;
drop policy if exists channel_messages_insert on public.messages;

do $$
begin
  alter publication supabase_realtime drop table public.channels;
exception when others then
  null;
end $$;

drop table if exists public.channels cascade;

-- Öffentliche Personen-Suche abschalten
revoke execute on function public.get_community_members() from public, anon, authenticated;
revoke execute on function public.find_user(text) from public, anon, authenticated;
revoke execute on function public.find_profile_by_email(text) from public, anon, authenticated;

commit;
