-- StarYak Chat: WebRTC Audio- und Videoanrufe in privaten Direktchats
-- - private_calls: ein Anruf pro Direktchat (Klingeln, Annehmen, Ablehnen, Auflegen)
-- - call_signals: WebRTC-Signale (Offer, Answer, ICE) zwischen den beiden Teilnehmern
-- - Schreibzugriff nur über SECURITY-DEFINER-Funktionen; Lesen über RLS für Teilnehmer

begin;

create table if not exists public.private_calls (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  caller_id uuid not null references public.profiles(id) on delete cascade,
  callee_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('audio', 'video')),
  status text not null default 'ringing'
    check (status in ('ringing', 'accepted', 'declined', 'ended', 'canceled', 'missed')),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  ended_at timestamptz
);

alter table public.private_calls enable row level security;

create index if not exists private_calls_conversation_idx
  on public.private_calls (conversation_id, created_at desc);
create index if not exists private_calls_callee_idx
  on public.private_calls (callee_id, status);
create unique index if not exists private_calls_one_active_per_conversation
  on public.private_calls (conversation_id)
  where status in ('ringing', 'accepted');

drop policy if exists private_calls_select_participants on public.private_calls;
create policy private_calls_select_participants on public.private_calls
  for select to authenticated
  using (caller_id = auth.uid() or callee_id = auth.uid());

revoke all on public.private_calls from anon, authenticated;
grant select on public.private_calls to authenticated;

create table if not exists public.call_signals (
  id bigserial primary key,
  call_id uuid not null references public.private_calls(id) on delete cascade,
  sender_id uuid not null,
  recipient_id uuid not null,
  kind text not null check (kind in ('offer', 'answer', 'ice')),
  payload jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.call_signals enable row level security;

create index if not exists call_signals_call_idx on public.call_signals (call_id, id);

drop policy if exists call_signals_select_participants on public.call_signals;
create policy call_signals_select_participants on public.call_signals
  for select to authenticated
  using (
    exists (
      select 1 from public.private_calls c
      where c.id = call_id
        and (c.caller_id = auth.uid() or c.callee_id = auth.uid())
    )
  );

drop policy if exists call_signals_insert_sender on public.call_signals;
create policy call_signals_insert_sender on public.call_signals
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and exists (
      select 1 from public.private_calls c
      where c.id = call_id
        and c.status in ('ringing', 'accepted')
        and (
          (c.caller_id = auth.uid() and c.callee_id = recipient_id)
          or (c.callee_id = auth.uid() and c.caller_id = recipient_id)
        )
    )
  );

revoke all on public.call_signals from anon, authenticated;
grant select, insert on public.call_signals to authenticated;

-- Anruf starten (nur in direkten Chats, nur wenn kein aktiver Anruf läuft)
create or replace function public.sy_start_call(p_conversation_id uuid, p_kind text)
returns public.private_calls
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  _me uuid := auth.uid();
  _other uuid;
  _call public.private_calls;
begin
  if _me is null then
    raise exception 'Bitte melde dich zuerst an.';
  end if;
  if p_kind is null or p_kind not in ('audio', 'video') then
    raise exception 'Unbekannter Anruftyp.';
  end if;
  if not exists (
    select 1 from public.conversations c
    where c.id = p_conversation_id and c.kind = 'direct'
  ) then
    raise exception 'Anrufe sind nur in direkten Chats möglich.';
  end if;
  if not exists (
    select 1 from public.conversation_members m
    where m.conversation_id = p_conversation_id and m.user_id = _me
  ) then
    raise exception 'Du gehörst nicht zu diesem Chat.';
  end if;
  select m.user_id into _other
  from public.conversation_members m
  where m.conversation_id = p_conversation_id and m.user_id <> _me
  limit 1;
  if _other is null then
    raise exception 'Für diesen Chat wurde keine andere Person gefunden.';
  end if;

  -- Hängengebliebene Anrufe aufräumen (Klingeln älter als 60 Sekunden, Angenommen älter als 6 Stunden)
  update public.private_calls
  set status = case
      when status = 'ringing' and caller_id = _me then 'canceled'
      when status = 'ringing' then 'missed'
      else 'ended'
    end,
    ended_at = now()
  where conversation_id = p_conversation_id
    and (
      (status = 'ringing' and created_at < now() - interval '60 seconds')
      or (status = 'accepted' and answered_at < now() - interval '6 hours')
    );

  if exists (
    select 1 from public.private_calls c
    where c.conversation_id = p_conversation_id
      and c.status in ('ringing', 'accepted')
  ) then
    raise exception 'In diesem Chat läuft bereits ein Anruf.';
  end if;

  insert into public.private_calls (conversation_id, caller_id, callee_id, kind, status)
  values (p_conversation_id, _me, _other, p_kind, 'ringing')
  returning * into _call;
  return _call;
end;
$$;

-- Anrufstatus ändern (Annehmen/Ablehnen nur durch Angerufene, Abbrechen nur durch Anrufer, Beenden durch beide)
create or replace function public.sy_update_call(p_call_id uuid, p_status text)
returns public.private_calls
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  _me uuid := auth.uid();
  _call public.private_calls;
begin
  if _me is null then
    raise exception 'Bitte melde dich zuerst an.';
  end if;
  select * into _call from public.private_calls c where c.id = p_call_id for update;
  if not found then
    raise exception 'Anruf nicht gefunden.';
  end if;
  if _me <> _call.caller_id and _me <> _call.callee_id then
    raise exception 'Keine Berechtigung für diesen Anruf.';
  end if;

  if p_status = 'accepted' then
    if _me <> _call.callee_id then
      raise exception 'Nur die angerufene Person kann annehmen.';
    end if;
    if _call.status <> 'ringing' then
      raise exception 'Dieser Anruf kann nicht mehr angenommen werden.';
    end if;
    update public.private_calls
    set status = 'accepted', answered_at = now()
    where id = p_call_id
    returning * into _call;

  elsif p_status = 'declined' then
    if _me <> _call.callee_id then
      raise exception 'Nur die angerufene Person kann ablehnen.';
    end if;
    if _call.status <> 'ringing' then
      raise exception 'Dieser Anruf kann nicht mehr abgelehnt werden.';
    end if;
    update public.private_calls
    set status = 'declined', ended_at = now()
    where id = p_call_id
    returning * into _call;

  elsif p_status = 'canceled' then
    if _me <> _call.caller_id then
      raise exception 'Nur die anrufende Person kann abbrechen.';
    end if;
    if _call.status <> 'ringing' then
      raise exception 'Dieser Anruf läuft bereits.';
    end if;
    update public.private_calls
    set status = 'canceled', ended_at = now()
    where id = p_call_id
    returning * into _call;

  elsif p_status = 'missed' then
    if _me <> _call.caller_id then
      raise exception 'Keine Berechtigung für diesen Anruf.';
    end if;
    if _call.status <> 'ringing' then
      return _call;
    end if;
    update public.private_calls
    set status = 'missed', ended_at = now()
    where id = p_call_id
    returning * into _call;

  elsif p_status = 'ended' then
    if _call.status not in ('ringing', 'accepted') then
      return _call;
    end if;
    update public.private_calls
    set status = 'ended', ended_at = now()
    where id = p_call_id
    returning * into _call;

  else
    raise exception 'Unbekannter Anrufstatus.';
  end if;

  return _call;
end;
$$;

revoke all on function public.sy_start_call(uuid, text) from public, anon;
revoke all on function public.sy_update_call(uuid, text) from public, anon;
grant execute on function public.sy_start_call(uuid, text) to authenticated;
grant execute on function public.sy_update_call(uuid, text) to authenticated;

-- Realtime für Anrufe und Signale
do $$
begin
  begin
    alter publication supabase_realtime add table public.private_calls;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.call_signals;
  exception when duplicate_object then null;
  end;
end $$;

commit;
