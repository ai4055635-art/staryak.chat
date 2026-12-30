-- StarYak Chat: Konten ohne E-Mail müssen sie innerhalb von sieben Tagen nachtragen.
-- Hier wird nichts gelöscht. Konten ohne E-Mail haben eine interne Adresse @users.staryak.chat.

-- Frist des angemeldeten Kontos, null = E-Mail ist vorhanden.
create or replace function public.sy_email_deadline() returns timestamptz
language sql stable security definer set search_path to '' as $$
  select greatest(timestamptz '2027-01-06 23:59:59 Europe/Berlin', u.created_at + interval '7 days')
  from auth.users u
  where u.id = auth.uid() and lower(u.email) like '%@users.staryak.chat';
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
