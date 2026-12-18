-- StarYak Chat: Jeder Nutzer verbindet seinen eigenen Discord-Server
create table if not exists public.discord_links (
  user_id uuid primary key references auth.users(id) on delete cascade,
  guild_id text not null,
  guild_name text not null,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.discord_links enable row level security;
revoke all on table public.discord_links from anon, authenticated;

-- Kurzlebige Kandidatenliste nach Discord-OAuth (nur Service-Role-Zugriff)
create table if not exists public.discord_oauth_pending (
  user_id uuid primary key references auth.users(id) on delete cascade,
  guilds jsonb not null default '[]'::jsonb,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.discord_oauth_pending enable row level security;
revoke all on table public.discord_oauth_pending from anon, authenticated;
