-- StarYak Chat: Anmeldung mit Benutzername + Passwort
-- Prüft das Passwort serverseitig gegen auth.users und gibt nur bei
-- korrekten Zugangsdaten die hinterlegte E-Mail für signInWithPassword zurück.

begin;

create or replace function public.sy_login_username(p_username text, p_password text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_username text := lower(btrim(coalesce(p_username, ''), '@ '));
  v_email text;
begin
  if v_username = '' or coalesce(p_password, '') = '' then
    return null;
  end if;
  select u.email
  into v_email
  from public.profiles p
  join auth.users u on u.id = p.id
  where lower(p.username) = v_username
    and u.encrypted_password is not null
    and extensions.crypt(p_password, u.encrypted_password) = u.encrypted_password
  limit 1;
  return v_email;
end;
$$;

revoke all on function public.sy_login_username(text, text) from public;
grant execute on function public.sy_login_username(text, text) to anon, authenticated;

commit;
