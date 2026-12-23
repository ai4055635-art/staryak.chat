-- StarYak Chat: Tarif „Nur Personal“ entfernen
-- Bestehende Konten mit account_mode = 'personal' werden auf 'combo' umgestellt.

begin;

update public.profiles
set account_mode = 'combo'
where account_mode = 'personal';

alter table public.profiles drop constraint if exists profiles_account_mode_check;
alter table public.profiles
  add constraint profiles_account_mode_check
  check (account_mode is null or account_mode in ('combo', 'gaming_hub'));

create or replace function public.set_account_mode(p_mode text)
returns public.profiles
language plpgsql
security definer
set search_path = 'public'
as $$
declare
  v_user uuid := auth.uid();
  v_profile public.profiles;
begin
  if v_user is null then
    raise exception 'Bitte melde dich zuerst an.';
  end if;
  if p_mode is null or p_mode not in ('combo', 'gaming_hub') then
    raise exception 'Unbekannter Bereich.';
  end if;
  update public.profiles
  set account_mode = p_mode
  where id = v_user
  returning * into v_profile;
  if v_profile.id is null then
    raise exception 'Profil nicht gefunden.';
  end if;
  return v_profile;
end;
$$;

revoke all on function public.set_account_mode(text) from public, anon;
grant execute on function public.set_account_mode(text) to authenticated;

commit;
