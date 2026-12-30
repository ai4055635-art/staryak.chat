-- StarYak Chat: Konten ohne E-Mail müssen sie innerhalb von sieben Tagen nachtragen.
-- Danach löscht ein täglicher Job (00:05 Uhr Winterzeit) die Konten endgültig.
-- Ausschalten: select cron.unschedule('staryak-delete-accounts-without-email');
-- Konten ohne E-Mail haben eine interne Adresse @users.staryak.chat.

-- Konten ohne E-Mail samt Frist, eine Quelle für Warnung, Erinnerung und Löschen.
create or replace function public.sy_accounts_without_email()
returns table (user_id uuid, deadline timestamptz)
language sql stable security definer set search_path to '' as $$
  select u.id, greatest(timestamptz '2027-01-06 23:59:59 Europe/Berlin', u.created_at + interval '7 days')
  from auth.users u
  where lower(u.email) like '%@users.staryak.chat';
$$;

-- Frist des angemeldeten Kontos, null = E-Mail ist vorhanden.
create or replace function public.sy_email_deadline() returns timestamptz
language sql stable security definer set search_path to '' as $$
  select a.deadline from public.sy_accounts_without_email() a where a.user_id = auth.uid();
$$;

create or replace function public.sy_add_email(p_email text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  v_id uuid := auth.uid();
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if v_id is null then
    raise exception 'Nicht angemeldet.' using errcode = '42501';
  end if;
  if length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:].]{2,}$'
     or v_email like '%@users.staryak.chat' then
    raise exception 'email_invalid' using errcode = '22023';
  end if;
  if exists (select 1 from auth.users u where lower(u.email) = v_email and u.id <> v_id) then
    raise exception 'email_taken' using errcode = '23505';
  end if;
  -- Nur nachtragen, nie eine echte Adresse ersetzen.
  update auth.users set email = v_email, updated_at = now()
  where id = v_id and lower(email) like '%@users.staryak.chat';
  if not found then
    raise exception 'email_exists_already' using errcode = '22023';
  end if;
  update auth.identities
  set identity_data = identity_data || jsonb_build_object('email', v_email), updated_at = now()
  where user_id = v_id and provider = 'email';
end $$;

revoke all on function public.sy_email_deadline() from public, anon;
revoke all on function public.sy_add_email(text) from public, anon;
grant execute on function public.sy_email_deadline() to authenticated;
grant execute on function public.sy_add_email(text) to authenticated;

-- Einmal am Tag per Push erinnern, solange die Frist läuft.
create or replace function public.sy_remind_accounts_without_email() returns integer
language plpgsql security definer set search_path to '' as $$
declare
  v_url text;
  v_secret text;
  v_count integer := 0;
  r record;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'staryak_push_webhook_url' limit 1;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'staryak_push_webhook_secret' limit 1;
  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    return 0;
  end if;
  for r in select * from public.sy_accounts_without_email() a where a.deadline > now() loop
    perform net.http_post(
      url := v_url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
      body := jsonb_build_object(
        'type', 'message',
        'senderName', 'Deine E-Mail fehlt noch',
        'body', 'Trag sie bis zum ' || extract(day from r.deadline at time zone 'Europe/Berlin') || '. '
          || (array['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'])
             [extract(month from r.deadline at time zone 'Europe/Berlin')::int]
          || ' ein. Sonst wird dein StarYak-Konto gelöscht.',
        'userIds', jsonb_build_array(r.user_id::text)),
      timeout_milliseconds := 5000);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- Endgültig löschen: nur Konten mit interner Adresse, deren Frist vorbei ist.
create or replace function public.sy_delete_accounts_without_email() returns integer
language plpgsql security definer set search_path to '' as $$
declare
  v_count integer;
begin
  delete from auth.users u
  using public.sy_accounts_without_email() a
  where u.id = a.user_id and a.deadline < now() and lower(u.email) like '%@users.staryak.chat';
  get diagnostics v_count = row_count;
  return v_count;
end $$;

revoke all on function public.sy_accounts_without_email() from public, anon, authenticated;
revoke all on function public.sy_remind_accounts_without_email() from public, anon, authenticated;
revoke all on function public.sy_delete_accounts_without_email() from public, anon, authenticated;

select cron.schedule('staryak-email-reminder', '0 16 * * *', 'select public.sy_remind_accounts_without_email()');
select cron.schedule('staryak-delete-accounts-without-email', '5 23 * * *', 'select public.sy_delete_accounts_without_email()');
