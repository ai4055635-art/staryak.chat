-- StarYak Chat: Empfehlungsprogramm (ohne Geld)
create table if not exists public.referrals (
  invited_id uuid primary key references public.profiles(id) on delete cascade,
  inviter_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  -- gesetzt, sobald der eingeladene Freund seine erste Nachricht geschrieben hat
  active_at timestamptz,
  check (invited_id <> inviter_id)
);
create index if not exists referrals_inviter_idx on public.referrals (inviter_id, created_at desc);
alter table public.referrals enable row level security;
revoke all on public.referrals from anon, authenticated;

create or replace function public.sy_referral_on_signup() returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  v_name text := lower(btrim(coalesce(new.raw_user_meta_data ->> 'invited_by', '')));
begin
  if v_name ~ '^[a-z0-9_]{3,20}$' then
    insert into public.referrals (invited_id, inviter_id)
    select new.id, p.id from public.profiles p
    where lower(p.username) = v_name and p.id <> new.id
    limit 1
    on conflict do nothing;
  end if;
  return new;
exception when others then
  -- Eine Empfehlung darf nie eine Registrierung verhindern.
  return new;
end $$;

-- Name mit "zz": läuft nach dem Anlegen des Profils (alphabetische Reihenfolge).
drop trigger if exists zz_sy_referral_on_signup on auth.users;
create trigger zz_sy_referral_on_signup after insert on auth.users
  for each row execute function public.sy_referral_on_signup();

create or replace function public.sy_referral_on_message() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  update public.referrals set active_at = now()
  where invited_id = new.sender_id and active_at is null;
  return null;
exception when others then
  return null;
end $$;

drop trigger if exists sy_referral_on_message on public.messages;
create trigger sy_referral_on_message after insert on public.messages
  for each row when (new.sender_id is not null) execute function public.sy_referral_on_message();

create or replace function public.sy_my_referrals() returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'joined', count(*),
    'active', count(r.active_at),
    'friends', coalesce(jsonb_agg(jsonb_build_object('name', p.display_name, 'active', r.active_at is not null)
      order by r.created_at desc), '[]'::jsonb))
  from public.referrals r join public.profiles p on p.id = r.invited_id
  where r.inviter_id = auth.uid();
$$;

revoke all on function public.sy_referral_on_signup() from public, anon, authenticated;
revoke all on function public.sy_referral_on_message() from public, anon, authenticated;
revoke all on function public.sy_my_referrals() from public, anon;
grant execute on function public.sy_my_referrals() to authenticated;
