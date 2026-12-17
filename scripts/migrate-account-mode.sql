-- StarYak Chat: Tarif-/Bereichs-Auswahl (account_mode) + Onboarding
alter table public.profiles add column if not exists account_mode text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_account_mode_check') then
    alter table public.profiles
      add constraint profiles_account_mode_check
      check (account_mode is null or account_mode in ('combo', 'gaming_hub', 'personal'));
  end if;
end $$;

create or replace function public.set_account_mode(p_mode text)
returns public.profiles
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user uuid := auth.uid();
  v_row public.profiles;
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;
  if p_mode not in ('combo', 'gaming_hub', 'personal') then
    raise exception 'Ungültiger Tarif.';
  end if;
  update public.profiles set account_mode = p_mode where id = v_user;
  select p.* into v_row from public.profiles p where p.id = v_user;
  return v_row;
end;
$$;

grant execute on function public.set_account_mode(text) to authenticated;
