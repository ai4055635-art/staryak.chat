-- StarYak Chat: Passwort-Reset ohne E-Mail über Benutzername + Wiederherstellungscode
-- Der bestehende E-Mail-Reset bleibt unverändert.

begin;

alter table public.profiles add column if not exists recovery_code_hash text;

create table if not exists public.password_reset_attempts (
  id bigserial primary key,
  username text not null,
  attempted_at timestamptz not null default now()
);
create index if not exists password_reset_attempts_username_idx
  on public.password_reset_attempts (username, attempted_at desc);

alter table public.password_reset_attempts enable row level security;
revoke all on table public.password_reset_attempts from public, anon, authenticated;

-- Wiederherstellungscode für das eigene Konto setzen/ändern (nur angemeldet).
create or replace function public.sy_set_recovery_code(p_code text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_code text := upper(btrim(coalesce(p_code, '')));
begin
  if v_user is null then
    raise exception 'Bitte melde dich zuerst an.';
  end if;
  if char_length(v_code) < 8 or char_length(v_code) > 32 then
    raise exception 'Der Wiederherstellungscode muss 8 bis 32 Zeichen haben.';
  end if;
  update public.profiles
    set recovery_code_hash = extensions.crypt(v_code, extensions.gen_salt('bf'))
    where id = v_user;
  if not found then
    raise exception 'Profil nicht gefunden.';
  end if;
  return true;
end;
$$;

-- Passwort mit Benutzername + Wiederherstellungscode neu setzen.
create or replace function public.sy_reset_password_with_code(
  p_username text,
  p_code text,
  p_new_password text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_username text := lower(btrim(coalesce(p_username, ''), '@ '));
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_pw text := coalesce(p_new_password, '');
  v_user uuid;
  v_hash text;
begin
  if v_username = '' or v_code = '' then
    raise exception 'Bitte gib Benutzername und Wiederherstellungscode ein.';
  end if;
  if char_length(v_pw) < 6 then
    raise exception 'Das Passwort muss mindestens 6 Zeichen lang sein.';
  end if;

  delete from public.password_reset_attempts where attempted_at < now() - interval '1 day';
  insert into public.password_reset_attempts (username) values (v_username);
  if (
    select count(*) from public.password_reset_attempts
    where username = v_username and attempted_at > now() - interval '15 minutes'
  ) > 10 then
    raise exception 'Zu viele Versuche. Bitte warte 15 Minuten.';
  end if;

  select p.id, p.recovery_code_hash
  into v_user, v_hash
  from public.profiles p
  where lower(p.username) = v_username
  limit 1;

  if v_user is null or v_hash is null
     or extensions.crypt(v_code, v_hash) <> v_hash then
    raise exception 'Benutzername oder Wiederherstellungscode ist falsch.';
  end if;

  update auth.users
    set encrypted_password = extensions.crypt(v_pw, extensions.gen_salt('bf')),
        updated_at = now()
    where id = v_user;

  delete from public.password_reset_attempts where username = v_username;
  delete from auth.sessions where user_id = v_user;
  return true;
end;
$$;

revoke all on function public.sy_set_recovery_code(text) from public;
revoke all on function public.sy_reset_password_with_code(text, text, text) from public;
grant execute on function public.sy_set_recovery_code(text) to authenticated;
grant execute on function public.sy_reset_password_with_code(text, text, text) to anon, authenticated;

commit;
