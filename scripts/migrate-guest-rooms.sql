-- StarYak Chat: Gast-Räume per Link
-- - Eingeloggte Mitglieder können pro Raum einen Gast-Link erstellen/deaktivieren.
-- - Gäste haben nur über Security-Definer-RPCs Zugriff auf genau einen Raum.
-- - Kein direkter Tabellenzugriff für anon; RLS bleibt aktiv.
-- - Rate-Limit: max. 10 Nachrichten pro 10 Sekunden pro Gast.
-- - Registrierungs-Banner: Gast kann nach Registrierung als Mitglied in den Raum wechseln.

begin;

-- 1) Tabellen -----------------------------------------------------------------

create table if not exists public.guest_room_links (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null unique references public.conversations(id) on delete cascade,
  token text not null unique,
  active boolean not null default true,
  created_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table if not exists public.guest_sessions (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references public.guest_room_links(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists guest_sessions_link_idx on public.guest_sessions(link_id);
create index if not exists guest_sessions_conversation_idx on public.guest_sessions(conversation_id);

alter table public.guest_room_links enable row level security;
alter table public.guest_sessions enable row level security;
revoke all on table public.guest_room_links from public, anon, authenticated;
revoke all on table public.guest_sessions from public, anon, authenticated;

-- 2) Nachrichten: Gast-Absender -------------------------------------------------

alter table public.messages
  add column if not exists guest_id uuid references public.guest_sessions(id) on delete set null;
alter table public.messages
  add column if not exists guest_name text;

alter table public.messages alter column sender_id drop not null;

alter table public.messages drop constraint if exists messages_sender_or_guest_check;
alter table public.messages
  add constraint messages_sender_or_guest_check
  check (sender_id is not null or guest_id is not null);

create index if not exists messages_guest_idx on public.messages(guest_id) where guest_id is not null;

-- 3) Ungelesene Gastnachrichten korrekt zählen --------------------------------

create or replace function public.list_my_chats()
returns table(id uuid, kind text, title text, avatar_url text, accent text, last_message_at timestamp with time zone, starred boolean, archived boolean, muted boolean, unread_count bigint, last_body text, last_kind text, last_sender_id uuid, last_deleted boolean, last_created_at timestamp with time zone, other_user_id uuid, other_name text, other_avatar text, member_count bigint)
language sql
stable security definer
set search_path to 'public'
as $$
  select c.id, c.kind, c.title, c.avatar_url, c.accent, c.last_message_at,
    me.starred, me.archived, me.muted,
    (select count(*) from public.messages m where m.conversation_id = c.id and m.created_at > me.last_read_at and m.sender_id is distinct from me.user_id),
    lm.body, lm.kind, lm.sender_id, lm.deleted_at is not null, lm.created_at,
    op.id, op.display_name, op.avatar_url,
    (select count(*) from public.conversation_members x where x.conversation_id = c.id)
  from public.conversation_members me
  join public.conversations c on c.id = me.conversation_id
  left join lateral (select m.body, m.kind, m.sender_id, m.deleted_at, m.created_at from public.messages m where m.conversation_id = c.id order by m.created_at desc limit 1) lm on true
  left join lateral (
    select p.id, p.display_name, p.avatar_url from public.conversation_members om join public.profiles p on p.id = om.user_id
    where om.conversation_id = c.id and om.user_id <> me.user_id and c.kind = 'direct' limit 1
  ) op on true
  where me.user_id = auth.uid()
  order by me.starred desc, c.last_message_at desc
$$;

-- 4) Push-Text bei Gastnachrichten --------------------------------------------

create or replace function public.sy_push_on_message_insert()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  _url text;
  _secret text;
  _sender text;
  _members uuid[];
  _body text;
begin
  begin
    select decrypted_secret into _url
    from vault.decrypted_secrets
    where name = 'staryak_push_webhook_url'
    limit 1;
    select decrypted_secret into _secret
    from vault.decrypted_secrets
    where name = 'staryak_push_webhook_secret'
    limit 1;
    if coalesce(_url, '') = '' or coalesce(_secret, '') = '' then
      return new;
    end if;

    select coalesce(nullif(btrim(p.display_name), ''), '@' || p.username, 'Neue Nachricht')
    into _sender
    from public.profiles p
    where p.id = new.sender_id;
    if _sender is null then
      _sender := coalesce(nullif(btrim(new.guest_name), ''), 'Gast');
      _sender := _sender || ' (Gast)';
    end if;

    select array_agg(m.user_id) into _members
    from public.conversation_members m
    where m.conversation_id = new.conversation_id
      and m.user_id is distinct from new.sender_id;
    if _members is null or coalesce(array_length(_members, 1), 0) = 0 then
      return new;
    end if;

    _body := left(btrim(coalesce(new.body, '')), 180);
    if _body = '' then
      _body := 'Neue Nachricht';
    end if;

    perform net.http_post(
      url := _url,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-push-secret', _secret
      ),
      body := jsonb_build_object(
        'type', 'message',
        'conversationId', new.conversation_id::text,
        'messageId', new.id::text,
        'senderName', _sender,
        'body', _body,
        'userIds', to_jsonb(_members)
      ),
      timeout_milliseconds := 5000
    );
  exception when others then
    -- Ein Push-Fehler darf das Senden von Nachrichten nie verhindern.
    null;
  end;
  return new;
end;
$$;

-- 5) Host-Funktionen (nur angemeldete Mitglieder) ------------------------------

create or replace function public.sy_get_guest_link(p_conversation_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $$
declare
  v_user uuid := auth.uid();
  v_link public.guest_room_links;
  v_host uuid;
begin
  if v_user is null then
    raise exception 'Bitte melde dich zuerst an.';
  end if;
  if not public.is_member(p_conversation_id, v_user) then
    raise exception 'Kein Zugriff auf diesen Raum.';
  end if;
  select c.created_by into v_host from public.conversations c where c.id = p_conversation_id;
  select * into v_link from public.guest_room_links where conversation_id = p_conversation_id;
  if not found or not v_link.active then
    return jsonb_build_object('token', null, 'active', false, 'is_host', coalesce(v_host = v_user, false));
  end if;
  return jsonb_build_object('token', v_link.token, 'active', true, 'is_host', coalesce(v_host = v_user, false));
end;
$$;

create or replace function public.sy_create_guest_link(p_conversation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_user uuid := auth.uid();
  v_link public.guest_room_links;
  v_host uuid;
  v_token text;
begin
  if v_user is null then
    raise exception 'Bitte melde dich zuerst an.';
  end if;
  if not public.is_member(p_conversation_id, v_user) then
    raise exception 'Kein Zugriff auf diesen Raum.';
  end if;
  select c.created_by into v_host from public.conversations c where c.id = p_conversation_id;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

  select * into v_link from public.guest_room_links where conversation_id = p_conversation_id for update;
  if found and v_link.active then
    return jsonb_build_object('token', v_link.token, 'active', true, 'is_host', coalesce(v_host = v_user, false));
  end if;

  if found then
    -- Neuer Link: alte Gast-Sitzungen werden ungültig.
    delete from public.guest_sessions where link_id = v_link.id;
    update public.guest_room_links
      set token = v_token, active = true, created_by = v_user, created_at = now(), revoked_at = null
      where id = v_link.id
      returning * into v_link;
  else
    insert into public.guest_room_links (conversation_id, token, created_by)
    values (p_conversation_id, v_token, v_user)
    returning * into v_link;
  end if;

  return jsonb_build_object('token', v_link.token, 'active', true, 'is_host', coalesce(v_host = v_user, false));
end;
$$;

create or replace function public.sy_revoke_guest_link(p_conversation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_user uuid := auth.uid();
  v_host uuid;
  v_link public.guest_room_links;
begin
  if v_user is null then
    raise exception 'Bitte melde dich zuerst an.';
  end if;
  select c.created_by into v_host from public.conversations c where c.id = p_conversation_id;
  if v_host is null or v_host <> v_user then
    raise exception 'Nur der Ersteller dieses Raums kann den Gast-Link deaktivieren.';
  end if;
  select * into v_link from public.guest_room_links where conversation_id = p_conversation_id for update;
  if found then
    delete from public.guest_sessions where link_id = v_link.id;
    update public.guest_room_links set active = false, revoked_at = now() where id = v_link.id;
  end if;
  return jsonb_build_object('token', null, 'active', false, 'is_host', true);
end;
$$;

-- 6) Gast-Funktionen (anon + authenticated) ------------------------------------

create or replace function public.sy_guest_session(p_token text, p_guest_id uuid)
returns public.guest_sessions
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_link public.guest_room_links;
  v_session public.guest_sessions;
begin
  if p_guest_id is null then
    raise exception 'Dieser Gast-Link ist nicht mehr aktiv.';
  end if;
  select * into v_link from public.guest_room_links where token = btrim(coalesce(p_token, '')) and active;
  if not found then
    raise exception 'Dieser Gast-Link ist nicht mehr aktiv.';
  end if;
  select * into v_session from public.guest_sessions where id = p_guest_id and link_id = v_link.id;
  if not found then
    raise exception 'Dieser Gast-Link ist nicht mehr aktiv.';
  end if;
  return v_session;
end;
$$;

revoke all on function public.sy_guest_session(text, uuid) from public, anon, authenticated;

create or replace function public.sy_guest_join(p_token text, p_display_name text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_link public.guest_room_links;
  v_session public.guest_sessions;
  v_name text;
  v_title text;
  v_kind text;
begin
  v_name := left(btrim(regexp_replace(coalesce(p_display_name, ''), '\s+', ' ', 'g')), 40);
  if v_name = '' then
    raise exception 'Bitte gib einen Spitznamen ein.';
  end if;
  select * into v_link from public.guest_room_links where token = btrim(coalesce(p_token, '')) and active;
  if not found then
    raise exception 'Dieser Gast-Link ist ungültig oder wurde deaktiviert.';
  end if;
  if (select count(*) from public.guest_sessions where link_id = v_link.id and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Zu viele Beitritte. Bitte versuche es später erneut.';
  end if;
  insert into public.guest_sessions (link_id, conversation_id, display_name)
  values (v_link.id, v_link.conversation_id, v_name)
  returning * into v_session;
  select c.title, c.kind into v_title, v_kind from public.conversations c where c.id = v_link.conversation_id;
  return jsonb_build_object(
    'guest_id', v_session.id,
    'display_name', v_session.display_name,
    'room_id', v_link.conversation_id,
    'room_title', coalesce(nullif(btrim(v_title), ''), 'Privater Chat'),
    'room_kind', coalesce(v_kind, 'group')
  );
end;
$$;

create or replace function public.sy_guest_room(p_token text, p_guest_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_session public.guest_sessions;
  v_title text;
  v_kind text;
  v_messages jsonb;
begin
  v_session := public.sy_guest_session(p_token, p_guest_id);
  update public.guest_sessions set last_seen_at = now() where id = v_session.id;
  select c.title, c.kind into v_title, v_kind from public.conversations c where c.id = v_session.conversation_id;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at), '[]'::jsonb)
  into v_messages
  from (
    select m.id, m.conversation_id, m.sender_id, m.guest_id, m.guest_name,
      coalesce(nullif(btrim(p.display_name), ''), m.guest_name, 'Mitglied') as sender_name,
      m.body, m.kind, m.created_at
    from public.messages m
    left join public.profiles p on p.id = m.sender_id
    where m.conversation_id = v_session.conversation_id and m.deleted_at is null
    order by m.created_at desc
    limit 300
  ) t;
  return jsonb_build_object(
    'guest_id', v_session.id,
    'display_name', v_session.display_name,
    'room_id', v_session.conversation_id,
    'room_title', coalesce(nullif(btrim(v_title), ''), 'Privater Chat'),
    'room_kind', coalesce(v_kind, 'group'),
    'messages', v_messages
  );
end;
$$;

create or replace function public.sy_guest_send_message(p_token text, p_guest_id uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_session public.guest_sessions;
  v_body text;
  v_msg public.messages;
begin
  v_session := public.sy_guest_session(p_token, p_guest_id);
  v_body := btrim(coalesce(p_body, ''));
  if v_body = '' then
    raise exception 'Die Nachricht ist leer.';
  end if;
  if char_length(v_body) > 4000 then
    raise exception 'Die Nachricht ist zu lang (max. 4000 Zeichen).';
  end if;
  if (select count(*) from public.messages m where m.guest_id = v_session.id and m.created_at > now() - interval '10 seconds') >= 10 then
    raise exception 'Zu viele Nachrichten. Bitte warte einen Moment.';
  end if;
  insert into public.messages (conversation_id, sender_id, guest_id, guest_name, kind, body)
  values (v_session.conversation_id, null, v_session.id, v_session.display_name, 'text', v_body)
  returning * into v_msg;
  update public.guest_sessions set last_seen_at = now() where id = v_session.id;
  return jsonb_build_object(
    'id', v_msg.id,
    'conversation_id', v_msg.conversation_id,
    'sender_id', v_msg.sender_id,
    'guest_id', v_msg.guest_id,
    'guest_name', v_msg.guest_name,
    'body', v_msg.body,
    'kind', v_msg.kind,
    'created_at', v_msg.created_at
  );
end;
$$;

-- 7) Registrierter Nutzer übernimmt Gastro-Am aus dem Raum ---------------------

create or replace function public.sy_claim_guest_room(p_token text, p_guest_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_user uuid := auth.uid();
  v_session public.guest_sessions;
begin
  if v_user is null then
    raise exception 'Bitte melde dich zuerst an.';
  end if;
  v_session := public.sy_guest_session(p_token, p_guest_id);
  insert into public.conversation_members (conversation_id, user_id, role)
  values (v_session.conversation_id, v_user, 'member')
  on conflict do nothing;
  -- Eigene Gastnachrichten dem neuen Konto zuordnen, damit sie als "meine" erscheinen.
  update public.messages
    set sender_id = v_user
    where guest_id = v_session.id and sender_id is null;
  return jsonb_build_object('conversation_id', v_session.conversation_id);
end;
$$;

-- 8) Ausführungsrechte ---------------------------------------------------------

revoke all on function public.sy_get_guest_link(uuid) from public;
revoke all on function public.sy_create_guest_link(uuid) from public;
revoke all on function public.sy_revoke_guest_link(uuid) from public;
revoke all on function public.sy_guest_join(text, text) from public;
revoke all on function public.sy_guest_room(text, uuid) from public;
revoke all on function public.sy_guest_send_message(text, uuid, text) from public;
revoke all on function public.sy_claim_guest_room(text, uuid) from public;

grant execute on function public.sy_get_guest_link(uuid) to authenticated;
grant execute on function public.sy_create_guest_link(uuid) to authenticated;
grant execute on function public.sy_revoke_guest_link(uuid) to authenticated;
grant execute on function public.sy_claim_guest_room(text, uuid) to authenticated;
grant execute on function public.sy_guest_join(text, text) to anon, authenticated;
grant execute on function public.sy_guest_room(text, uuid) to anon, authenticated;
grant execute on function public.sy_guest_send_message(text, uuid, text) to anon, authenticated;

commit;
