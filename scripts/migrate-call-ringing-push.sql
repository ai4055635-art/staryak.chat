-- StarYak Chat: Push beim eingehenden Anruf (Klingeln in der PWA)
-- - Trigger auf private_calls (INSERT, status = 'ringing') ruft push-notify mit type incoming_call auf.
-- - Die Edge Function sendet eine Push-Nachricht mit Klingel-Optionen an die angerufene Person.

begin;

create or replace function public.sy_push_on_call_insert()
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
  if new.status <> 'ringing' then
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
        'type', 'incoming_call',
        'callId', new.id::text,
        'conversationId', new.conversation_id::text,
        'callerName', _caller,
        'callKind', new.kind,
        'userIds', jsonb_build_array(new.callee_id::text)
      ),
      timeout_milliseconds := 5000
    );
  exception when others then
    -- Ein Push-Fehler darf das Starten eines Anrufs nie verhindern.
    null;
  end;
  return new;
end;
$$;

drop trigger if exists sy_push_on_call_insert on public.private_calls;
create trigger sy_push_on_call_insert
  after insert on public.private_calls
  for each row execute function public.sy_push_on_call_insert();

commit;
