-- StarYak Chat: Support-Aktionen mit E-Mail-OTP und Admin-Mitarbeiterverwaltung
-- - Support-Mitarbeiter können Konten sperren, E-Mail/Passwort ändern und Profileinstellungen ändern.
-- - Jede Aktion braucht einen 6-stelligen Code, der an die E-Mail des betroffenen Kontos gesendet wird.
-- - Admins können Mitarbeiter-Konten hinzufügen, Rolle ändern, entfernen und sperren.

begin;

-- 1) OTP-Tabelle ----------------------------------------------------------------

create table if not exists public.support_action_otps (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.support_access_sessions(id) on delete cascade,
  staff_id uuid not null,
  target_user_id uuid not null,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists support_action_otps_session_idx
  on public.support_action_otps (session_id, created_at desc);
alter table public.support_action_otps enable row level security;
revoke all on table public.support_action_otps from public, anon, authenticated;
grant all on table public.support_action_otps to service_role;

-- 2) Alte Nur-Lesen-Sperren entfernen ------------------------------------------

drop trigger if exists sy_support_guard_auth on auth.users;
drop trigger if exists sy_support_guard_profile on public.profiles;
drop function if exists public.sy_support_guard_auth();
drop function if exists public.sy_support_guard_profile();

-- 3) OTP erzeugen (nur Service-Role / Edge Function) ---------------------------

create or replace function public.sy_support_otp_issue(p_session_id uuid, p_staff_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.support_access_sessions;
  v_role text;
  v_email text;
  v_code text := '';
  v_expires timestamptz := now() + interval '10 minutes';
  i int;
begin
  if p_staff_id is null then
    raise exception 'Bitte melde dich zuerst an.';
  end if;
  select ur.role::text into v_role
  from public.user_roles ur
  where ur.user_id = p_staff_id
    and ur.role::text in ('admin', 'support', 'support_agent')
  order by case ur.role::text when 'admin' then 0 when 'support' then 1 else 2 end
  limit 1;
  if v_role is null then
    raise exception 'Kein Zugriff: nur Mitarbeiter-Konten.';
  end if;

  select * into v_session
  from public.support_access_sessions s
  where s.id = p_session_id
    and s.staff_id = p_staff_id
    and s.ended_at is null
    and s.expires_at > now();
  if not found then
    raise exception 'Support-Sitzung ist nicht aktiv.';
  end if;

  select u.email into v_email from auth.users u where u.id = v_session.target_user_id;
  if v_email is null or v_email = '' then
    raise exception 'Für dieses Konto ist keine E-Mail-Adresse hinterlegt.';
  end if;

  update public.support_action_otps
    set used_at = now()
    where session_id = p_session_id and used_at is null;

  for i in 1..6 loop
    v_code := v_code || (get_byte(extensions.gen_random_bytes(1), 0) % 10)::text;
  end loop;

  insert into public.support_action_otps (session_id, staff_id, target_user_id, code_hash, expires_at)
  values (
    p_session_id,
    p_staff_id,
    v_session.target_user_id,
    extensions.crypt(v_code, extensions.gen_salt('bf')),
    v_expires
  );

  return jsonb_build_object('code', v_code, 'email', v_email, 'expires_at', v_expires);
end;
$$;
revoke all on function public.sy_support_otp_issue(uuid, uuid) from public, anon, authenticated;
grant execute on function public.sy_support_otp_issue(uuid, uuid) to service_role;

-- 4) Support-Aktion mit OTP ausführen -------------------------------------------

create or replace function public.sy_support_apply(
  p_session_id uuid,
  p_otp text,
  p_action text,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff uuid := auth.uid();
  v_role text;
  v_session public.support_access_sessions;
  v_otp public.support_action_otps;
  v_target uuid;
  v_otp_clean text := btrim(coalesce(p_otp, ''));
  v_action text := lower(btrim(coalesce(p_action, '')));
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_email text;
  v_new_email text;
  v_pw text;
  v_username text;
  v_display text;
  v_about text;
  v_phone text;
  v_mode text;
  v_flag boolean;
  v_staff_email text;
  v_profile jsonb;
begin
  if v_staff is null then
    raise exception 'Bitte melde dich zuerst an.';
  end if;
  select public.sy_my_staff_role() into v_role;
  if v_role is null then
    raise exception 'Kein Zugriff: nur Mitarbeiter-Konten.';
  end if;

  select * into v_session
  from public.support_access_sessions s
  where s.id = p_session_id
    and s.staff_id = v_staff
    and s.ended_at is null
    and s.expires_at > now()
  for update;
  if not found then
    raise exception 'Support-Sitzung ist abgelaufen.';
  end if;
  v_target := v_session.target_user_id;

  if v_otp_clean !~ '^[0-9]{6}$' then
    raise exception 'Bitte gib den 6-stelligen Sicherheitscode ein.';
  end if;

  select * into v_otp
  from public.support_action_otps o
  where o.session_id = p_session_id
    and o.staff_id = v_staff
    and o.target_user_id = v_target
    and o.used_at is null
    and o.expires_at > now()
  order by o.created_at desc
  limit 1
  for update;
  if not found then
    raise exception 'Der Sicherheitscode ist falsch oder abgelaufen. Bitte sende einen neuen Code.';
  end if;
  if v_otp.attempts >= 5 then
    raise exception 'Zu viele Fehlversuche. Bitte sende einen neuen Code.';
  end if;
  if extensions.crypt(v_otp_clean, v_otp.code_hash) <> v_otp.code_hash then
    update public.support_action_otps set attempts = attempts + 1 where id = v_otp.id;
    raise exception 'Der Sicherheitscode ist falsch oder abgelaufen.';
  end if;
  update public.support_action_otps set used_at = now() where id = v_otp.id;

  select u.email into v_email from auth.users u where u.id = v_target;

  if v_action = 'block' then
    update auth.users
      set banned_until = now() + interval '100 years', updated_at = now()
      where id = v_target;
    delete from auth.sessions where user_id = v_target;
    delete from auth.refresh_tokens where user_id = v_target::text;
  elsif v_action = 'unblock' then
    update auth.users set banned_until = null, updated_at = now() where id = v_target;
  elsif v_action = 'change_email' then
    v_new_email := lower(btrim(coalesce(v_payload ->> 'email', '')));
    if v_new_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' then
      raise exception 'Bitte gib eine gültige E-Mail-Adresse ein.';
    end if;
    if exists (select 1 from auth.users u where lower(u.email) = v_new_email and u.id <> v_target) then
      raise exception 'Diese E-Mail-Adresse wird bereits verwendet.';
    end if;
    update auth.users
      set email = v_new_email,
          email_confirmed_at = coalesce(email_confirmed_at, now()),
          updated_at = now()
      where id = v_target;
    update auth.identities
      set email = v_new_email,
          identity_data = jsonb_set(
            coalesce(identity_data, '{}'::jsonb),
            '{email}',
            to_jsonb(v_new_email)
          ),
          updated_at = now()
      where user_id = v_target and provider = 'email';
  elsif v_action = 'change_password' then
    v_pw := coalesce(v_payload ->> 'password', '');
    if char_length(v_pw) < 6 or v_pw !~ '[A-Za-z]' or v_pw !~ '[0-9]' or btrim(v_pw) = '' then
      raise exception 'Das Passwort muss mindestens 6 Zeichen lang sein und Buchstaben sowie Zahlen enthalten.';
    end if;
    update auth.users
      set encrypted_password = extensions.crypt(v_pw, extensions.gen_salt('bf')),
          updated_at = now()
      where id = v_target;
    delete from auth.sessions where user_id = v_target;
    delete from auth.refresh_tokens where user_id = v_target::text;
  elsif v_action = 'update_profile' then
    if v_payload ? 'display_name' then
      v_display := btrim(coalesce(v_payload ->> 'display_name', ''));
      if v_display = '' then
        raise exception 'Der Anzeigename darf nicht leer sein.';
      end if;
      if char_length(v_display) > 60 then
        raise exception 'Der Anzeigename darf höchstens 60 Zeichen lang sein.';
      end if;
      update public.profiles set display_name = v_display where id = v_target;
    end if;
    if v_payload ? 'username' then
      v_username := lower(btrim(coalesce(v_payload ->> 'username', '')));
      if v_username !~ '^[a-z0-9][a-z0-9_.]{2,29}$' then
        raise exception 'Der Benutzername muss 3 bis 30 Zeichen lang sein und darf nur Kleinbuchstaben, Zahlen, Punkt und Unterstrich enthalten.';
      end if;
      if exists (select 1 from public.profiles p where lower(p.username) = v_username and p.id <> v_target) then
        raise exception 'Dieser Benutzername ist bereits vergeben.';
      end if;
      update public.profiles set username = v_username where id = v_target;
    end if;
    if v_payload ? 'about' then
      v_about := btrim(coalesce(v_payload ->> 'about', ''));
      if char_length(v_about) > 160 then
        raise exception 'Die Angabe „Über mich“ darf höchstens 160 Zeichen lang sein.';
      end if;
      update public.profiles set about = v_about where id = v_target;
    end if;
    if v_payload ? 'phone' then
      v_phone := btrim(coalesce(v_payload ->> 'phone', ''));
      if char_length(v_phone) > 40 then
        raise exception 'Die Telefonnummer ist zu lang.';
      end if;
      update public.profiles set phone = nullif(v_phone, '') where id = v_target;
    end if;
    if v_payload ? 'account_mode' then
      v_mode := btrim(coalesce(v_payload ->> 'account_mode', ''));
      if v_mode = '' then
        update public.profiles set account_mode = null where id = v_target;
      elsif v_mode in ('combo', 'gaming_hub') then
        update public.profiles set account_mode = v_mode where id = v_target;
      else
        raise exception 'Ungültiger Kontobereich.';
      end if;
    end if;
    if v_payload ? 'show_last_seen' then
      v_flag := case when jsonb_typeof(v_payload -> 'show_last_seen') = 'boolean'
        then (v_payload ->> 'show_last_seen')::boolean else true end;
      update public.profiles set show_last_seen = v_flag where id = v_target;
    end if;
    if v_payload ? 'read_receipts' then
      v_flag := case when jsonb_typeof(v_payload -> 'read_receipts') = 'boolean'
        then (v_payload ->> 'read_receipts')::boolean else true end;
      update public.profiles set read_receipts = v_flag where id = v_target;
    end if;
    if v_payload ? 'notifications_enabled' then
      v_flag := case when jsonb_typeof(v_payload -> 'notifications_enabled') = 'boolean'
        then (v_payload ->> 'notifications_enabled')::boolean else true end;
      update public.profiles set notifications_enabled = v_flag where id = v_target;
    end if;
  else
    raise exception 'Unbekannte Aktion.';
  end if;

  select u.email::text into v_staff_email from auth.users u where u.id = v_staff;
  insert into public.audit_logs (staff_email, staff_id, target_user_id, session_id, action, started_at)
  values (
    coalesce(v_staff_email, ''),
    v_staff,
    v_target,
    p_session_id,
    'support_' || v_action,
    now()
  );

  select jsonb_build_object(
      'id', p.id,
      'display_name', p.display_name,
      'username', p.username,
      'about', p.about,
      'avatar_url', p.avatar_url,
      'account_mode', p.account_mode,
      'created_at', p.created_at,
      'email', u.email::text,
      'phone', p.phone,
      'show_last_seen', p.show_last_seen,
      'read_receipts', p.read_receipts,
      'notifications_enabled', p.notifications_enabled,
      'blocked', coalesce(u.banned_until is not null and u.banned_until > now(), false),
      'room_count', (select count(*) from public.conversation_members m where m.user_id = p.id)
    ) into v_profile
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = v_target;

  return jsonb_build_object('ok', true, 'action', v_action, 'target', coalesce(v_profile, '{}'::jsonb));
end;
$$;
revoke all on function public.sy_support_apply(uuid, text, text, jsonb) from public, anon;
grant execute on function public.sy_support_apply(uuid, text, text, jsonb) to authenticated;

-- 5) Sitzungsdaten mit Sperrstatus und Einstellungen --------------------------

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
      'phone', p.phone,
      'show_last_seen', p.show_last_seen,
      'read_receipts', p.read_receipts,
      'notifications_enabled', p.notifications_enabled,
      'blocked', coalesce(u.banned_until is not null and u.banned_until > now(), false),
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
    'phone', p.phone,
    'show_last_seen', p.show_last_seen,
    'read_receipts', p.read_receipts,
    'notifications_enabled', p.notifications_enabled,
    'blocked', coalesce(u.banned_until is not null and u.banned_until > now(), false),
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

-- 6) Admin: Mitarbeiter-Konten verwalten ---------------------------------------

create or replace function public.sy_admin_list_staff()
returns table (
  user_id uuid,
  email text,
  display_name text,
  username text,
  role text,
  blocked boolean,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.user_roles ur where ur.user_id = auth.uid() and ur.role::text = 'admin'
  ) then
    raise exception 'Kein Zugriff: nur Admins.';
  end if;

  return query
  select
    u.id,
    u.email::text,
    coalesce(p.display_name, ''),
    coalesce(p.username, ''),
    (select ur.role::text
      from public.user_roles ur
      where ur.user_id = u.id and ur.role::text in ('admin', 'support', 'support_agent')
      order by case ur.role::text when 'admin' then 0 when 'support' then 1 else 2 end
      limit 1),
    coalesce(u.banned_until is not null and u.banned_until > now(), false),
    coalesce(p.created_at, u.created_at)
  from auth.users u
  join public.profiles p on p.id = u.id
  where exists (
    select 1 from public.user_roles ur
    where ur.user_id = u.id and ur.role::text in ('admin', 'support', 'support_agent')
  )
  order by coalesce(p.display_name, u.email, '');
end;
$$;
revoke all on function public.sy_admin_list_staff() from public, anon;
grant execute on function public.sy_admin_list_staff() to authenticated;

create or replace function public.sy_admin_grant_staff(p_identifier text, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := auth.uid();
  v_ident text := lower(btrim(coalesce(p_identifier, ''), ' @'));
  v_raw text := lower(btrim(coalesce(p_identifier, '')));
  v_role text := lower(btrim(coalesce(p_role, '')));
  v_target uuid;
  v_admin_email text;
begin
  if v_admin is null or not exists (
    select 1 from public.user_roles ur where ur.user_id = v_admin and ur.role::text = 'admin'
  ) then
    raise exception 'Kein Zugriff: nur Admins.';
  end if;
  if v_role not in ('admin', 'support', 'support_agent') then
    raise exception 'Ungültige Rolle.';
  end if;
  if v_raw = '' then
    raise exception 'Bitte gib E-Mail oder Benutzername ein.';
  end if;

  select u.id into v_target
  from auth.users u
  join public.profiles p on p.id = u.id
  where lower(u.email) = v_raw or lower(p.username) = v_ident
  limit 1;
  if v_target is null then
    raise exception 'Kein Konto mit dieser E-Mail oder diesem Benutzernamen gefunden.';
  end if;

  delete from public.user_roles
    where user_id = v_target
      and role::text in ('admin', 'support', 'support_agent');
  insert into public.user_roles (user_id, role) values (v_target, v_role::public.app_role);

  select u.email::text into v_admin_email from auth.users u where u.id = v_admin;
  insert into public.audit_logs (staff_email, staff_id, target_user_id, action, started_at)
  values (coalesce(v_admin_email, ''), v_admin, v_target, 'admin_grant_staff', now());

  return jsonb_build_object('ok', true, 'user_id', v_target, 'role', v_role);
end;
$$;
revoke all on function public.sy_admin_grant_staff(text, text) from public, anon;
grant execute on function public.sy_admin_grant_staff(text, text) to authenticated;

create or replace function public.sy_admin_revoke_staff(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := auth.uid();
  v_admin_email text;
begin
  if v_admin is null or not exists (
    select 1 from public.user_roles ur where ur.user_id = v_admin and ur.role::text = 'admin'
  ) then
    raise exception 'Kein Zugriff: nur Admins.';
  end if;
  if p_user_id = v_admin then
    raise exception 'Du kannst deine eigene Admin-Rolle nicht entfernen.';
  end if;
  delete from public.user_roles
    where user_id = p_user_id
      and role::text in ('admin', 'support', 'support_agent');

  select u.email::text into v_admin_email from auth.users u where u.id = v_admin;
  insert into public.audit_logs (staff_email, staff_id, target_user_id, action, started_at)
  values (coalesce(v_admin_email, ''), v_admin, p_user_id, 'admin_revoke_staff', now());
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.sy_admin_revoke_staff(uuid) from public, anon;
grant execute on function public.sy_admin_revoke_staff(uuid) to authenticated;

create or replace function public.sy_admin_set_staff_blocked(p_user_id uuid, p_blocked boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := auth.uid();
  v_admin_email text;
begin
  if v_admin is null or not exists (
    select 1 from public.user_roles ur where ur.user_id = v_admin and ur.role::text = 'admin'
  ) then
    raise exception 'Kein Zugriff: nur Admins.';
  end if;
  if p_user_id = v_admin then
    raise exception 'Du kannst dein eigenes Konto nicht sperren.';
  end if;
  if not exists (
    select 1 from public.user_roles ur
    where ur.user_id = p_user_id and ur.role::text in ('admin', 'support', 'support_agent')
  ) then
    raise exception 'Dieses Konto ist kein Mitarbeiter-Konto.';
  end if;

  if coalesce(p_blocked, false) then
    update auth.users
      set banned_until = now() + interval '100 years', updated_at = now()
      where id = p_user_id;
    delete from auth.sessions where user_id = p_user_id;
    delete from auth.refresh_tokens where user_id = p_user_id::text;
  else
    update auth.users set banned_until = null, updated_at = now() where id = p_user_id;
  end if;

  select u.email::text into v_admin_email from auth.users u where u.id = v_admin;
  insert into public.audit_logs (staff_email, staff_id, target_user_id, action, started_at)
  values (
    coalesce(v_admin_email, ''),
    v_admin,
    p_user_id,
    case when coalesce(p_blocked, false) then 'admin_block_staff' else 'admin_unblock_staff' end,
    now()
  );
  return jsonb_build_object('ok', true, 'blocked', coalesce(p_blocked, false));
end;
$$;
revoke all on function public.sy_admin_set_staff_blocked(uuid, boolean) from public, anon;
grant execute on function public.sy_admin_set_staff_blocked(uuid, boolean) to authenticated;

commit;
