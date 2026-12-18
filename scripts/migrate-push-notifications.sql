-- StarYak Chat: Push-Benachrichtigungen für neue Nachrichten und verpasste Anrufe
-- - push_subscriptions: Web-Push-Anmeldungen je Gerät/Browser (nur eigener Nutzer)
-- - Vault enthält die Webhook-Adresse und ein zufälliges gemeinsames Geheimnis
-- - Trigger auf messages und private_calls rufen die Edge Function push-notify per pg_net auf

begin;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

create or replace function public.sy_save_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_user_agent text default null
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  _me uuid := auth.uid();
  _endpoint text := btrim(coalesce(p_endpoint, ''));
  _p256dh text := btrim(coalesce(p_p256dh, ''));
  _auth text := btrim(coalesce(p_auth, ''));
begin
  if _me is null then
    raise exception 'Bitte melde dich zuerst an.';
  end if;
  if _endpoint = '' or length(_endpoint) > 2000 or _p256dh = '' or _auth = '' then
    raise exception 'Ungültige Push-Anmeldung.';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (_me, _endpoint, left(_p256dh, 500), left(_auth, 500), left(coalesce(p_user_agent, ''), 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        user_agent = excluded.user_agent,
        updated_at = now();
end;
$$;

revoke all on function public.sy_save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.sy_save_push_subscription(text, text, text, text) to authenticated;

create or replace function public.sy_delete_push_subscription(p_endpoint text)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  _me uuid := auth.uid();
begin
  if _me is null then
    raise exception 'Bitte melde dich zuerst an.';
  end if;
  delete from public.push_subscriptions
  where endpoint = btrim(coalesce(p_endpoint, ''))
    and user_id = _me;
end;
$$;

revoke all on function public.sy_delete_push_subscription(text) from public, anon;
grant execute on function public.sy_delete_push_subscription(text) to authenticated;

-- Gemeinsames Geheimnis und Webhook-Adresse im Vault anlegen (keine Werte im Skript)
do $$
begin
  if not exists (
    select 1 from vault.decrypted_secrets where name = 'staryak_push_webhook_secret'
  ) then
    perform vault.create_secret(
      encode(gen_random_bytes(32), 'hex'),
      'staryak_push_webhook_secret',
      'StarYak Push Webhook Secret'
    );
  end if;
  if not exists (
    select 1 from vault.decrypted_secrets where name = 'staryak_push_webhook_url'
  ) then
    perform vault.create_secret(
      'https://gjrkvmgruhsckqmknuko.supabase.co/functions/v1/push-notify',
      'staryak_push_webhook_url',
      'StarYak Push Webhook URL'
    );
  end if;
end $$;

-- Die Edge Function (Service Role) liest das Geheimnis zum Prüfen des Webhooks
create or replace function public.sy_get_push_webhook_secret()
returns text
language sql
stable
security definer
set search_path to ''
as $$
  select decrypted_secret
  from vault.decrypted_secrets
  where name = 'staryak_push_webhook_secret'
  limit 1;
$$;

revoke all on function public.sy_get_push_webhook_secret() from public, anon, authenticated;
grant execute on function public.sy_get_push_webhook_secret() to service_role;

-- Neue Nachricht: alle anderen Mitglieder des Chats benachrichtigen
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
      _sender := 'Neue Nachricht';
    end if;

    select array_agg(m.user_id) into _members
    from public.conversation_members m
    where m.conversation_id = new.conversation_id
      and m.user_id <> new.sender_id;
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

drop trigger if exists sy_push_on_message_insert on public.messages;
create trigger sy_push_on_message_insert
  after insert on public.messages
  for each row execute function public.sy_push_on_message_insert();

-- Verpasster Anruf: Angerufene Person benachrichtigen, wenn der Anruf nach Klingeln verfällt
create or replace function public.sy_push_on_call_update()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  _url text;
  _secret text;
  _caller text;
begin
  if new.status <> 'missed' or old.status = 'missed' then
    return new;
  end if;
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

    select coalesce(nullif(btrim(p.display_name), ''), '@' || p.username, 'Unbekannt')
    into _caller
    from public.profiles p
    where p.id = new.caller_id;
    if _caller is null then
      _caller := 'Unbekannt';
    end if;

    perform net.http_post(
      url := _url,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-push-secret', _secret
      ),
      body := jsonb_build_object(
        'type', 'missed_call',
        'callId', new.id::text,
        'conversationId', new.conversation_id::text,
        'callerName', _caller,
        'callKind', new.kind,
        'userIds', jsonb_build_array(new.callee_id::text)
      ),
      timeout_milliseconds := 5000
    );
  exception when others then
    null;
  end;
  return new;
end;
$$;

drop trigger if exists sy_push_on_call_update on public.private_calls;
create trigger sy_push_on_call_update
  after update of status on public.private_calls
  for each row execute function public.sy_push_on_call_update();

commit;
