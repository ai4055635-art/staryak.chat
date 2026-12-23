-- StarYak Chat: sicherer Support-Zugriff (6-stellige PIN + temporäre Support-Sitzung)
-- - Nutzer erzeugt 15 Minuten gültige Einmal-PIN (gehasht).
-- - Nur Rollen admin/support/support_agent können PIN + E-Mail einlösen.
-- - Support-Sitzung max. 20 Minuten, nur lesend; Audit-Log in public.audit_logs.
-- - Passwort-/E-Mail-Änderung und Kontolöschung während aktiver Sitzung serverseitig gesperrt.

begin;

create table if not exists public.support_access_pins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  pin_hash text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  attempts integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists support_access_pins_user_idx
  on public.support_access_pins (user_id, created_at desc);

create table if not exists public.support_access_sessions (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.profiles(id) on delete cascade,
  staff_email text not null,
  target_user_id uuid not null references public.profiles(id) on delete cascade,
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz,
  read_only boolean not null default true
);
create index if not exists support_access_sessions_target_idx
  on public.support_access_sessions (target_user_id, started_at desc);
create index if not exists support_access_sessions_staff_idx
  on public.support_access_sessions (staff_id, started_at desc);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  staff_email text not null,
  staff_id uuid,
  target_user_id uuid not null,
  session_id uuid,
  action text not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_target_idx on public.audit_logs (target_user_id, started_at desc);

alter table public.support_access_pins enable row level security;
alter table public.support_access_sessions enable row level security;
alter table public.audit_logs enable row level security;
revoke all on table public.support_access_pins from public, anon, authenticated;
revoke all on table public.support_access_sessions from public, anon, authenticated;
revoke all on table public.audit_logs from public, anon, authenticated;

-- Hilfsfunktionen --------------------------------------------------------------

create or replace function public.sy_my_staff_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select ur.role::text
  from public.user_roles ur
  where ur.user_id = auth.uid()
    and ur.role::text in ('admin', 'support', 'support_agent')
  order by case ur.role::text when 'admin' then 0 when 'support' then 1 else 2 end
  limit 1;
$$;

create or replace function public.sy_support_active_for(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.support_access_sessions s
    where s.target_user_id = p_user
      and s.ended_at is null
      and s.expires_at > now()
  );
$$;

-- Nutzer: PIN erzeugen ---------------------------------------------------------

create or replace function public.sy_create_support_pin()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_pin text := '';
  v_expires timestamptz := now() + interval '15 minutes';
  i int;
begin
  if v_user is null then
    raise exception 'Bitte melde dich zuerst an.';
  end if;
  update public.support_access_pins
    set revoked_at = now()
    where user_id = v_user and used_at is null and revoked_at is null and expires_at > now();

  for i in 1..6 loop
    v_pin := v_pin || (get_byte(extensions.gen_random_bytes(1), 0) % 10)::text;
  end loop;

  insert into public.support_access_pins (user_id, pin_hash, expires_at)
  values (v_user, extensions.crypt(v_pin, extensions.gen_salt('bf')), v_expires);

  return jsonb_build_object('pin', v_pin, 'expires_at', v_expires);
end;
$$;

-- Nutzer: Zugriff sofort widerrufen -------------------------------------------

create or replace function public.sy_revoke_support_access()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Bitte melde dich zuerst an.';
  end if;
  update public.support_access_pins
    set revoked_at = now()
    where user_id = v_user and used_at is null and revoked_at is null and expires_at > now();
  update public.support_access_sessions
    set ended_at = now()
    where target_user_id = v_user and ended_at is null;
  update public.audit_logs
    set ended_at = now(), action = 'support_session_revoked_by_user'
    where target_user_id = v_user and ended_at is null;
  return true;
end;
$$;

-- Nutzer: Status + letzter Zugriff --------------------------------------------

create or replace function public.sy_get_support_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_pin_expires timestamptz;
  v_session_expires timestamptz;
  v_last jsonb;
begin
  if v_user is null then
    raise exception 'Bitte melde dich zuerst an.';
  end if;
  select p.expires_at into v_pin_expires
  from public.support_access_pins p
  where p.user_id = v_user and p.used_at is null and p.revoked_at is null and p.expires_at > now()
  order by p.created_at desc limit 1;

  select s.expires_at into v_session_expires
  from public.support_access_sessions s
  where s.target_user_id = v_user and s.ended_at is null and s.expires_at > now()
  order by s.started_at desc limit 1;

  select jsonb_build_object(
    'staff_email', a.staff_email,
    'started_at', a.started_at,
    'ended_at', a.ended_at,
    'action', a.action
  )
  into v_last
  from public.audit_logs a
  where a.target_user_id = v_user
  order by a.started_at desc
  limit 1;

  return jsonb_build_object(
    'active_pin_expires_at', v_pin_expires,
    'active_session_expires_at', v_session_expires,
    'last_access', v_last
  );
end;
$$;

-- Mitarbeiter: PIN einlösen + Sitzung starten ----------------------------------

create or replace function public.sy_redeem_support_pin(p_email text, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff uuid := auth.uid();
  v_staff_email text;
  v_staff_role text;
  v_target uuid;
  v_pin public.support_access_pins;
  v_pin_clean text := btrim(coalesce(p_pin, ''));
  v_session public.support_access_sessions;
  v_now timestamptz := now();
  v_expires timestamptz := now() + interval '20 minutes';
  v_profile jsonb;
begin
  if v_staff is null then
    raise exception 'Bitte melde dich zuerst an.';
  end if;
  select public.sy_my_staff_role() into v_staff_role;
  if v_staff_role is null then
    raise exception 'Kein Zugriff: nur Admin- oder Support-Konten.';
  end if;
  if v_pin_clean !~ '^[0-9]{6}$' then
    raise exception 'Die Support-PIN muss aus 6 Ziffern bestehen.';
  end if;

  select u.email into v_staff_email from auth.users u where u.id = v_staff;

  select u.id into v_target
  from auth.users u
  where lower(u.email) = lower(btrim(coalesce(p_email, '')))
  limit 1;
  if v_target is null then
    raise exception 'E-Mail oder PIN ist falsch oder abgelaufen.';
  end if;

  select * into v_pin
  from public.support_access_pins p
  where p.user_id = v_target
    and p.used_at is null
    and p.revoked_at is null
    and p.expires_at > v_now
  order by p.created_at desc
  limit 1
  for update;
  if not found then
    raise exception 'E-Mail oder PIN ist falsch oder abgelaufen.';
  end if;
  if v_pin.attempts >= 5 then
    update public.support_access_pins set revoked_at = v_now where id = v_pin.id;
    raise exception 'Zu viele Fehlversuche. Die PIN wurde gesperrt.';
  end if;

  if extensions.crypt(v_pin_clean, v_pin.pin_hash) <> v_pin.pin_hash then
    update public.support_access_pins
      set attempts = attempts + 1,
          revoked_at = case when attempts + 1 >= 5 then v_now else revoked_at end
      where id = v_pin.id;
    raise exception 'E-Mail oder PIN ist falsch oder abgelaufen.';
  end if;

  update public.support_access_pins set used_at = v_now where id = v_pin.id;

  -- Laufende Sitzungen desselben Mitarbeiters sauber beenden.
  update public.support_access_sessions
    set ended_at = v_now
    where staff_id = v_staff and ended_at is null;
  update public.audit_logs
    set ended_at = v_now
    where staff_id = v_staff and ended_at is null;

  insert into public.support_access_sessions (staff_id, staff_email, target_user_id, started_at, expires_at)
  values (v_staff, coalesce(v_staff_email, ''), v_target, v_now, v_expires)
  returning * into v_session;

  insert into public.audit_logs (staff_email, staff_id, target_user_id, session_id, action, started_at)
  values (coalesce(v_staff_email, ''), v_staff, v_target, v_session.id, 'support_session_started', v_now);

  select jsonb_build_object(
    'id', p.id,
    'display_name', p.display_name,
    'username', p.username,
    'about', p.about,
    'avatar_url', p.avatar_url,
    'account_mode', p.account_mode,
    'created_at', p.created_at,
    'email', u.email::text,
    'room_count', (select count(*) from public.conversation_members m where m.user_id = p.id)
  )
  into v_profile
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = v_target;

  return jsonb_build_object(
    'session_id', v_session.id,
    'active', true,
    'expires_at', v_session.expires_at,
    'staff_email', v_session.staff_email,
    'target', coalesce(v_profile, '{}'::jsonb)
  );
end;
$$;

-- Mitarbeiter: Sitzung lesen (nur lesend) --------------------------------------

create or replace function public.sy_get_support_session(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff uuid := auth.uid();
  v_session public.support_access_sessions;
  v_profile jsonb;
  v_active boolean;
begin
  if v_staff is null then
    raise exception 'Bitte melde dich zuerst an.';
  end if;
  select * into v_session
  from public.support_access_sessions s
  where s.id = p_session_id and s.staff_id = v_staff;
  if not found then
    raise exception 'Support-Sitzung nicht gefunden.';
  end if;

  v_active := v_session.ended_at is null and v_session.expires_at > now();
  if v_session.ended_at is null and v_session.expires_at <= now() then
    update public.support_access_sessions set ended_at = now() where id = v_session.id;
    update public.audit_logs set ended_at = now() where session_id = v_session.id and ended_at is null;
  end if;

  if v_active then
    select jsonb_build_object(
      'id', p.id,
      'display_name', p.display_name,
      'username', p.username,
      'about', p.about,
      'avatar_url', p.avatar_url,
      'account_mode', p.account_mode,
      'created_at', p.created_at,
      'email', u.email::text,
      'room_count', (select count(*) from public.conversation_members m where m.user_id = p.id)
    )
    into v_profile
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.id = v_session.target_user_id;
  end if;

  return jsonb_build_object(
    'session_id', v_session.id,
    'active', v_active,
    'expires_at', v_session.expires_at,
    'staff_email', v_session.staff_email,
    'target', coalesce(v_profile, '{}'::jsonb)
  );
end;
$$;

-- Mitarbeiter: Sitzung beenden -------------------------------------------------

create or replace function public.sy_end_support_session(p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff uuid := auth.uid();
begin
  if v_staff is null then
    raise exception 'Bitte melde dich zuerst an.';
  end if;
  update public.support_access_sessions
    set ended_at = now()
    where id = p_session_id and staff_id = v_staff and ended_at is null;
  update public.audit_logs
    set ended_at = now()
    where session_id = p_session_id and ended_at is null;
  return true;
end;
$$;

-- Serverseitige Sperren während aktiver Support-Sitzung ------------------------

create or replace function public.sy_support_guard_auth()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if public.sy_support_active_for(old.id) then
      raise exception 'Das Konto kann während einer aktiven Support-Sitzung nicht gelöscht werden.';
    end if;
    return old;
  end if;
  if (new.email is distinct from old.email or new.encrypted_password is distinct from old.encrypted_password)
     and public.sy_support_active_for(old.id) then
    raise exception 'Passwort- und E-Mail-Änderungen sind während einer aktiven Support-Sitzung gesperrt.';
  end if;
  return new;
end;
$$;

drop trigger if exists sy_support_guard_auth on auth.users;
create trigger sy_support_guard_auth
  before update or delete on auth.users
  for each row execute function public.sy_support_guard_auth();

create or replace function public.sy_support_guard_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if public.sy_support_active_for(old.id) then
      raise exception 'Das Profil kann während einer aktiven Support-Sitzung nicht gelöscht werden.';
    end if;
    return old;
  end if;
  if public.sy_support_active_for(old.id) then
    raise exception 'Änderungen am Profil sind während einer aktiven Support-Sitzung gesperrt.';
  end if;
  return new;
end;
$$;

drop trigger if exists sy_support_guard_profile on public.profiles;
create trigger sy_support_guard_profile
  before update or delete on public.profiles
  for each row execute function public.sy_support_guard_profile();

-- Rechte -----------------------------------------------------------------------

revoke all on function public.sy_my_staff_role() from public;
revoke all on function public.sy_support_active_for(uuid) from public;
revoke all on function public.sy_create_support_pin() from public;
revoke all on function public.sy_revoke_support_access() from public;
revoke all on function public.sy_get_support_status() from public;
revoke all on function public.sy_redeem_support_pin(text, text) from public;
revoke all on function public.sy_get_support_session(uuid) from public;
revoke all on function public.sy_end_support_session(uuid) from public;
revoke all on function public.sy_support_guard_auth() from public;
revoke all on function public.sy_support_guard_profile() from public;

grant execute on function public.sy_my_staff_role() to authenticated;
grant execute on function public.sy_create_support_pin() to authenticated;
grant execute on function public.sy_revoke_support_access() to authenticated;
grant execute on function public.sy_get_support_status() to authenticated;
grant execute on function public.sy_redeem_support_pin(text, text) to authenticated;
grant execute on function public.sy_get_support_session(uuid) to authenticated;
grant execute on function public.sy_end_support_session(uuid) to authenticated;

commit;
