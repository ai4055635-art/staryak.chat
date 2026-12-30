-- StarYak Chat: Discord-Brücke und Spielrunden
-- Discord: Eine Gruppe kann mit einem Discord-Kanal verbunden werden.
--   Wer in StarYak Gruppen-Admin ist, holt einen Code. Wer auf Discord den Kanal verwalten
--   darf, gibt ihn dort ein. So müssen beide Seiten zustimmen.
-- Spielrunden: Angemeldete Nutzer finden Mitspieler und landen in einem Gruppenchat.
-- Tabellen sind für Clients gesperrt; Zugriff nur über die Funktionen unten.

-- 1) Nachrichten aus Discord ----------------------------------------------------

alter table public.messages add column if not exists discord_message_id text;

-- guest_name reicht als Absender. Sonst scheitert das Abschalten eines Gast-Links,
-- sobald ein Gast geschrieben hat (guest_id wird dabei auf null gesetzt).
alter table public.messages drop constraint if exists messages_sender_or_guest_check;
alter table public.messages add constraint messages_sender_or_guest_check
  check (sender_id is not null or guest_id is not null or guest_name is not null);

create or replace function public.on_message_insert()
returns trigger language plpgsql security definer set search_path to 'public'
as $$
begin
  -- Mehrere Discord-Nachrichten kommen in einem Schritt an und brauchen trotzdem eine Reihenfolge.
  if new.sender_id is null and new.discord_message_id is not null then
    new.created_at := clock_timestamp();
  else
    new.created_at := now();
  end if;
  new.deleted_at := null;
  return new;
end; $$;

create table if not exists public.discord_bot (
  id boolean primary key default true check (id),
  application_id text not null,
  public_key text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.discord_links (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null unique references public.conversations(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete cascade,
  code text unique,
  code_expires_at timestamptz,
  channel_id text unique,
  channel_name text,
  last_message_id text,
  last_error text,
  last_activity_at timestamptz not null default now(),
  last_polled_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.discord_bot enable row level security;
alter table public.discord_links enable row level security;
revoke all on table public.discord_bot, public.discord_links from public, anon, authenticated;
grant select, insert, update, delete on table public.discord_bot, public.discord_links to service_role;

-- Gemeinsames Geheimnis zwischen Datenbank und Edge Function. Es verlässt die Datenbank nur für den Aufruf.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'staryak_discord_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'staryak_discord_secret');
  end if;
end $$;

create or replace function public.sy_discord_check_secret(p_secret text)
returns boolean language sql stable security definer set search_path to ''
as $$
  select exists (
    select 1 from vault.decrypted_secrets
    where name = 'staryak_discord_secret' and decrypted_secret = p_secret
  );
$$;

create or replace function public.sy_discord_call(p_body jsonb)
returns void language plpgsql security definer set search_path to ''
as $$
declare
  v_secret text;
begin
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'staryak_discord_secret' limit 1;
  if v_secret is null then return; end if;
  perform net.http_post(
    url := 'https://gjrkvmgruhsckqmknuko.supabase.co/functions/v1/discord-bridge',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-bridge-secret', v_secret),
    body := p_body,
    timeout_milliseconds := 20000
  );
end; $$;

-- 2) StarYak -> Discord -----------------------------------------------------------

create or replace function public.sy_discord_on_message()
returns trigger language plpgsql security definer set search_path to ''
as $$
begin
  if new.discord_message_id is not null or new.conversation_id is null then return new; end if;
  begin
    if exists (
      select 1 from public.discord_links l
      where l.conversation_id = new.conversation_id and l.channel_id is not null
    ) then
      perform public.sy_discord_call(jsonb_build_object('action', 'send', 'messageId', new.id));
      update public.discord_links set last_activity_at = now() where conversation_id = new.conversation_id;
    end if;
  exception when others then
    null; -- Ein Discord-Fehler darf das Senden nie verhindern.
  end;
  return new;
end; $$;

drop trigger if exists sy_discord_on_message on public.messages;
create trigger sy_discord_on_message after insert on public.messages
  for each row execute function public.sy_discord_on_message();

-- 3) Discord -> StarYak (nur Edge Function) -----------------------------------------

create or replace function public.sy_discord_import(p_link_id uuid, p_messages jsonb, p_last_id text)
returns integer language plpgsql security definer set search_path to 'public'
as $$
declare
  v_link public.discord_links;
  v_item jsonb;
  v_count integer := 0;
begin
  -- Die Sperre verhindert doppelte Nachrichten, wenn sich zwei Abfragen überschneiden.
  select * into v_link from public.discord_links where id = p_link_id and channel_id is not null for update;
  if not found then return 0; end if;
  for v_item in select value from jsonb_array_elements(coalesce(p_messages, '[]'::jsonb)) loop
    if (v_item ->> 'id')::numeric > coalesce(v_link.last_message_id, '0')::numeric then
      insert into public.messages (conversation_id, sender_id, guest_name, kind, body, discord_message_id)
      values (
        v_link.conversation_id, null,
        left(coalesce(nullif(btrim(v_item ->> 'name'), ''), 'Discord'), 40),
        'text', left(v_item ->> 'body', 4000), v_item ->> 'id'
      );
      v_count := v_count + 1;
    end if;
  end loop;
  update public.discord_links set
    last_message_id = greatest(coalesce(last_message_id, '0')::numeric, p_last_id::numeric)::text,
    last_error = null,
    last_polled_at = now(),
    last_activity_at = case when v_count > 0 then now() else last_activity_at end
  where id = v_link.id;
  return v_count;
end; $$;

create or replace function public.sy_discord_connect(
  p_code text, p_channel_id text, p_channel_name text, p_last_id text
)
returns jsonb language plpgsql security definer set search_path to 'public'
as $$
declare
  v_link public.discord_links;
  v_title text;
begin
  if exists (select 1 from public.discord_links where channel_id = p_channel_id) then
    return jsonb_build_object('error', 'channel_used');
  end if;
  select * into v_link from public.discord_links
    where code = upper(btrim(coalesce(p_code, ''))) and code_expires_at > now() for update;
  if not found or not public.is_admin(v_link.conversation_id, v_link.created_by) then
    return jsonb_build_object('error', 'bad_code');
  end if;
  update public.discord_links set
    channel_id = p_channel_id, channel_name = left(p_channel_name, 100), last_message_id = p_last_id,
    code = null, code_expires_at = null, last_error = null, last_activity_at = now(), last_polled_at = null
  where id = v_link.id;
  select title into v_title from public.conversations where id = v_link.conversation_id;
  return jsonb_build_object('title', v_title);
end; $$;

-- 4) Discord-Funktionen für die App --------------------------------------------------

create or replace function public.sy_discord_status(p_conversation_id uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public'
as $$
declare
  v_user uuid := auth.uid();
  v_link public.discord_links;
  v_app text;
begin
  if v_user is null or not public.is_member(p_conversation_id, v_user) then
    raise exception 'Kein Zugriff auf diesen Chat.';
  end if;
  select application_id into v_app from public.discord_bot;
  select * into v_link from public.discord_links where conversation_id = p_conversation_id;
  return jsonb_build_object(
    'application_id', v_app,
    'can_manage', public.is_admin(p_conversation_id, v_user),
    'connected', v_link.channel_id is not null,
    'channel_name', v_link.channel_name,
    'has_error', v_link.channel_id is not null and v_link.last_error is not null
  );
end; $$;

create or replace function public.sy_discord_code(p_conversation_id uuid)
returns text language plpgsql security definer set search_path to 'public'
as $$
declare
  v_user uuid := auth.uid();
  v_code text;
begin
  if v_user is null or not public.is_admin(p_conversation_id, v_user) then
    raise exception 'Nur Gruppen-Admins können Discord verbinden.';
  end if;
  if not exists (select 1 from public.conversations where id = p_conversation_id and kind = 'group') then
    raise exception 'Discord geht nur in Gruppen.';
  end if;
  if exists (select 1 from public.discord_links where conversation_id = p_conversation_id and channel_id is not null) then
    raise exception 'Diese Gruppe ist schon mit Discord verbunden.';
  end if;
  v_code := upper(encode(extensions.gen_random_bytes(5), 'hex'));
  insert into public.discord_links (conversation_id, created_by, code, code_expires_at)
  values (p_conversation_id, v_user, v_code, now() + interval '30 minutes')
  on conflict (conversation_id) do update
    set code = excluded.code, code_expires_at = excluded.code_expires_at, created_by = excluded.created_by;
  return v_code;
end; $$;

create or replace function public.sy_discord_disconnect(p_conversation_id uuid)
returns void language plpgsql security definer set search_path to 'public'
as $$
begin
  if auth.uid() is null or not public.is_admin(p_conversation_id, auth.uid()) then
    raise exception 'Nur Gruppen-Admins können Discord trennen.';
  end if;
  delete from public.discord_links where conversation_id = p_conversation_id;
end; $$;

-- 5) Regelmäßige Abfrage: aktive Kanäle alle 10 Sekunden, ruhige jede Minute ---------------

create or replace function public.sy_discord_tick()
returns void language plpgsql security definer set search_path to 'public'
as $$
begin
  if exists (
    select 1 from public.discord_links
    where channel_id is not null and (
      last_polled_at is null
      or last_activity_at > now() - interval '10 minutes'
      or last_polled_at < now() - interval '55 seconds'
    )
  ) then
    perform public.sy_discord_call('{"action":"poll"}'::jsonb);
  end if;
end; $$;

create or replace function public.sy_discord_setup_tick()
returns void language plpgsql security definer set search_path to 'public'
as $$
begin
  if not exists (select 1 from public.discord_bot) then
    perform public.sy_discord_call('{"action":"setup"}'::jsonb);
  end if;
end; $$;

select cron.schedule('staryak-discord-poll', '10 seconds', 'select public.sy_discord_tick()');
select cron.schedule('staryak-discord-setup', '*/5 * * * *', 'select public.sy_discord_setup_tick()');
-- pg_cron merkt sich jeden Lauf. Bei Läufen alle 10 Sekunden wird sonst die Datenbank voll.
-- Gelöscht werden nur die Protokolle dieser beiden neuen Aufgaben.
select cron.schedule('staryak-discord-log-cleanup', '17 3 * * *', $c$
  delete from cron.job_run_details
  where end_time < now() - interval '2 days'
    and jobid in (select jobid from cron.job where jobname like 'staryak-discord-%')
$c$);

-- 6) "(Gast)" nur bei echten Gästen --------------------------------------------------

do $$
declare
  v_def text;
  v_new text;
begin
  v_def := pg_get_functiondef('public.sy_push_on_message_insert()'::regprocedure);
  if position('(Discord)' in v_def) = 0 then
    v_new := replace(v_def, '_sender := _sender || '' (Gast)'';',
      '_sender := _sender || case when new.discord_message_id is null then '' (Gast)'' else '' (Discord)'' end;');
    if v_new = v_def then raise exception 'sy_push_on_message_insert sieht anders aus als erwartet'; end if;
    execute v_new;
  end if;
  v_def := pg_get_functiondef('public.sy_guest_room(text, uuid)'::regprocedure);
  if position('discord_message_id' in v_def) = 0 then
    v_new := replace(v_def, 'm.guest_name,' || E'\n', 'm.guest_name, m.discord_message_id,' || E'\n');
    if v_new = v_def then raise exception 'sy_guest_room sieht anders aus als erwartet'; end if;
    execute v_new;
  end if;
end $$;

-- 7) Spielrunden -----------------------------------------------------------------------

create table if not exists public.game_rooms (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null unique references public.conversations(id) on delete cascade,
  host_id uuid not null references public.profiles(id) on delete cascade,
  game text not null check (char_length(game) between 2 and 40),
  note text not null default '' check (char_length(note) <= 140),
  max_players integer not null check (max_players between 2 and 50),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '6 hours'
);
create index if not exists game_rooms_expires_idx on public.game_rooms (expires_at);
alter table public.game_rooms enable row level security;
revoke all on table public.game_rooms from public, anon, authenticated;

create or replace function public.sy_is_blocked(p_a uuid, p_b uuid)
returns boolean language sql stable security definer set search_path to 'public'
as $$
  select exists (
    select 1 from public.blocked_users
    where (blocker_id = p_a and blocked_id = p_b) or (blocker_id = p_b and blocked_id = p_a)
  );
$$;

create or replace function public.sy_game_rooms()
returns table (
  id uuid, conversation_id uuid, game text, note text, max_players integer, players bigint,
  host_name text, is_host boolean, joined boolean, created_at timestamptz
)
language sql stable security definer set search_path to 'public'
as $$
  select r.id,
    case when public.is_member(r.conversation_id, auth.uid()) then r.conversation_id end,
    r.game, r.note, r.max_players,
    (select count(*) from public.conversation_members m where m.conversation_id = r.conversation_id),
    p.display_name, r.host_id = auth.uid(), public.is_member(r.conversation_id, auth.uid()), r.created_at
  from public.game_rooms r
  join public.profiles p on p.id = r.host_id
  where auth.uid() is not null
    and r.expires_at > now()
    and public.is_member(r.conversation_id, r.host_id)
    and not public.sy_is_blocked(auth.uid(), r.host_id)
  order by r.created_at desc
  limit 100;
$$;

create or replace function public.sy_create_game_room(p_game text, p_note text, p_max_players integer)
returns uuid language plpgsql security definer set search_path to 'public'
as $$
declare
  v_user uuid := auth.uid();
  v_game text := btrim(regexp_replace(coalesce(p_game, ''), '\s+', ' ', 'g'));
  v_note text := btrim(regexp_replace(coalesce(p_note, ''), '\s+', ' ', 'g'));
  v_conv uuid;
begin
  if v_user is null then raise exception 'Bitte melde dich zuerst an.'; end if;
  if char_length(v_game) not between 2 and 40 then
    raise exception 'Der Name des Spiels muss 2 bis 40 Zeichen haben.';
  end if;
  if char_length(v_note) > 140 then raise exception 'Die Notiz darf höchstens 140 Zeichen haben.'; end if;
  if p_max_players is null or p_max_players not between 2 and 50 then
    raise exception 'Es müssen 2 bis 50 Spieler sein.';
  end if;
  perform pg_advisory_xact_lock(hashtext('game_room:' || v_user::text));
  if (select count(*) from public.game_rooms where host_id = v_user and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Du hast gerade viele Runden erstellt. Bitte warte etwas.';
  end if;
  -- Eine neue Runde ersetzt die alte in der Liste. Der alte Chat bleibt.
  update public.game_rooms set expires_at = now() where host_id = v_user and expires_at > now();
  insert into public.conversations (kind, title, created_by) values ('group', v_game, v_user) returning id into v_conv;
  insert into public.conversation_members (conversation_id, user_id, role) values (v_conv, v_user, 'admin');
  insert into public.game_rooms (conversation_id, host_id, game, note, max_players)
  values (v_conv, v_user, v_game, v_note, p_max_players);
  return v_conv;
end; $$;

create or replace function public.sy_join_game_room(p_id uuid)
returns uuid language plpgsql security definer set search_path to 'public'
as $$
declare
  v_user uuid := auth.uid();
  v_room public.game_rooms;
begin
  if v_user is null then raise exception 'Bitte melde dich zuerst an.'; end if;
  select * into v_room from public.game_rooms where id = p_id and expires_at > now() for update;
  if not found or public.sy_is_blocked(v_user, v_room.host_id) then
    raise exception 'Diese Runde gibt es nicht mehr.';
  end if;
  if public.is_member(v_room.conversation_id, v_user) then return v_room.conversation_id; end if;
  if (select count(*) from public.conversation_members where conversation_id = v_room.conversation_id) >= v_room.max_players then
    raise exception 'Diese Runde ist schon voll.';
  end if;
  insert into public.conversation_members (conversation_id, user_id, role)
  values (v_room.conversation_id, v_user, 'member') on conflict do nothing;
  return v_room.conversation_id;
end; $$;

create or replace function public.sy_close_game_room(p_id uuid)
returns void language plpgsql security definer set search_path to 'public'
as $$
begin
  update public.game_rooms set expires_at = now() where id = p_id and host_id = auth.uid();
end; $$;

-- Melden blendet alle Runden dieser Person aus.
create or replace function public.sy_report_game_room(p_id uuid)
returns void language plpgsql security definer set search_path to 'public'
as $$
declare
  v_user uuid := auth.uid();
  v_room public.game_rooms;
begin
  if v_user is null then raise exception 'Bitte melde dich zuerst an.'; end if;
  select * into v_room from public.game_rooms where id = p_id;
  if not found or v_room.host_id = v_user then return; end if;
  insert into public.reports (reporter_id, reported_id, reason)
  values (v_user, v_room.host_id, left('Spielrunde: ' || v_room.game || ' – ' || v_room.note, 1000));
  insert into public.blocked_users (blocker_id, blocked_id) values (v_user, v_room.host_id) on conflict do nothing;
end; $$;

-- 8) Rechte ----------------------------------------------------------------------------

revoke all on function
  public.sy_discord_check_secret(text), public.sy_discord_call(jsonb), public.sy_discord_on_message(),
  public.sy_discord_import(uuid, jsonb, text), public.sy_discord_connect(text, text, text, text),
  public.sy_discord_tick(), public.sy_discord_setup_tick(), public.sy_is_blocked(uuid, uuid),
  public.sy_discord_status(uuid), public.sy_discord_code(uuid), public.sy_discord_disconnect(uuid),
  public.sy_game_rooms(), public.sy_create_game_room(text, text, integer), public.sy_join_game_room(uuid),
  public.sy_close_game_room(uuid), public.sy_report_game_room(uuid)
from public, anon, authenticated;

grant execute on function
  public.sy_discord_check_secret(text), public.sy_discord_import(uuid, jsonb, text),
  public.sy_discord_connect(text, text, text, text)
to service_role;

grant execute on function
  public.sy_discord_status(uuid), public.sy_discord_code(uuid), public.sy_discord_disconnect(uuid),
  public.sy_game_rooms(), public.sy_create_game_room(text, text, integer), public.sy_join_game_room(uuid),
  public.sy_close_game_room(uuid), public.sy_report_game_room(uuid)
to authenticated;
