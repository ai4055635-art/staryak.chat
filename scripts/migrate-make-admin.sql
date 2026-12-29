-- StarYak Chat: Nutzer mit Benutzername "lyca1512" zum Admin machen.
-- Idempotent: setzt die Rolle admin und entfernt andere Mitarbeiter-Rollen.

begin;

do $$
declare
  v_user uuid;
begin
  select p.id into v_user
  from public.profiles p
  where lower(p.username) = lower('lyca1512');

  if v_user is null then
    raise exception 'Kein Profil mit dem Benutzernamen lyca1512 gefunden.';
  end if;

  delete from public.user_roles
  where user_id = v_user
    and role::text <> 'admin';

  insert into public.user_roles (user_id, role)
  values (v_user, 'admin')
  on conflict do nothing;

  if not exists (
    select 1 from public.user_roles
    where user_id = v_user and role::text = 'admin'
  ) then
    raise exception 'Admin-Rolle konnte nicht gesetzt werden.';
  end if;
end $$;

commit;
