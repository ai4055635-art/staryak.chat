import { DiscordAuthStatus, DiscordAuthUser, RemoteDiscordGuild } from '../types';

export function isTrustedOAuthOrigin(origin: string): boolean {
  return typeof window !== 'undefined' && origin === window.location.origin;
}

export function buildDiscordAvatarUrl(user: DiscordAuthUser | null | undefined): string | null {
  if (!user?.id || !user.avatar) return null;
  const ext = user.avatar.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=128`;
}

export function buildDiscordGuildIconUrl(
  guild: Pick<RemoteDiscordGuild, 'id' | 'icon'>
): string | null {
  if (!guild.id || !guild.icon) return null;
  const ext = guild.icon.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.${ext}?size=128`;
}

export async function fetchDiscordAuthStatus(): Promise<DiscordAuthStatus> {
  const res = await fetch('/api/auth/status', { credentials: 'include' });
  const data = (await res.json().catch(() => ({}))) as Partial<DiscordAuthStatus> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Discord-Status konnte nicht geladen werden.');
  }
  return {
    connected: Boolean(data.connected),
    configured: Boolean(data.configured),
    botConfigured: Boolean(data.botConfigured),
    redirectUri: data.redirectUri || `${window.location.origin}/auth/callback`,
    botInviteUrl: data.botInviteUrl || null,
    user: data.user || null,
  };
}

export async function fetchDiscordAuthUrl(): Promise<{
  url: string;
  redirectUri?: string;
  botInviteUrl?: string | null;
}> {
  const res = await fetch('/api/auth/url', { credentials: 'include' });
  const data = (await res.json().catch(() => ({}))) as {
    url?: string;
    redirectUri?: string;
    botInviteUrl?: string | null;
    error?: string;
  };
  if (!res.ok || !data.url) {
    throw new Error(data.error || 'Discord-Anmelde-URL konnte nicht erstellt werden.');
  }
  return {
    url: data.url,
    redirectUri: data.redirectUri,
    botInviteUrl: data.botInviteUrl,
  };
}

export async function disconnectDiscord(): Promise<void> {
  const res = await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'include',
  });
  if (!res.ok) {
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(d.error || 'Abmeldung von Discord fehlgeschlagen.');
  }
}

export async function connectDiscordDemo(): Promise<DiscordAuthStatus> {
  const res = await fetch('/api/auth/demo-login', {
    method: 'POST',
    credentials: 'include',
  });
  if (!res.ok) {
    throw new Error('Discord Test-Modus konnte nicht gestartet werden.');
  }
  return fetchDiscordAuthStatus();
}

export async function fetchRealDiscordGuilds(): Promise<{
  guilds: RemoteDiscordGuild[];
  botConfigured: boolean;
}> {
  const res = await fetch('/api/discord/guilds', { credentials: 'include' });
  const data = (await res.json().catch(() => ({}))) as {
    guilds?: RemoteDiscordGuild[];
    botConfigured?: boolean;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Discord-Server konnten nicht abgerufen werden.');
  }
  return {
    guilds: Array.isArray(data.guilds) ? data.guilds : [],
    botConfigured: Boolean(data.botConfigured),
  };
}

export interface RemoteDiscordChannelRaw {
  id: string;
  name: string;
  type: number;
  topic?: string | null;
  parent_id?: string | null;
  nsfw?: boolean;
  rate_limit_per_user?: number;
  bitrate?: number;
  user_limit?: number;
  position?: number;
}

export interface RemoteDiscordRoleRaw {
  id: string;
  name: string;
  color: number;
  hoist: boolean;
  mentionable: boolean;
  permissions: string;
  position?: number;
}

export interface RemoteDiscordMemberRaw {
  user?: {
    id: string;
    username: string;
    global_name?: string | null;
    bot?: boolean;
  };
  nick?: string | null;
  roles: string[];
}

export interface RemoteDiscordMessageRaw {
  id: string;
  content: string;
  timestamp: string;
  author?: {
    id: string;
    username: string;
    global_name?: string | null;
    bot?: boolean;
  };
}

export async function fetchRealDiscordGuildDetails(guildId: string): Promise<{
  botConfigured: boolean;
  botInGuild: boolean;
  botInviteUrl: string | null;
  canManage?: boolean;
  channels: RemoteDiscordChannelRaw[];
  roles: RemoteDiscordRoleRaw[];
  members: RemoteDiscordMemberRaw[];
}> {
  const res = await fetch(`/api/discord/guilds/${encodeURIComponent(guildId)}/details`, {
    credentials: 'include',
  });
  const data = (await res.json().catch(() => ({}))) as {
    botConfigured?: boolean;
    botInGuild?: boolean;
    botInviteUrl?: string | null;
    canManage?: boolean;
    channels?: RemoteDiscordChannelRaw[];
    roles?: RemoteDiscordRoleRaw[];
    members?: RemoteDiscordMemberRaw[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Server-Details konnten nicht geladen werden.');
  }
  return {
    botConfigured: Boolean(data.botConfigured),
    botInGuild: Boolean(data.botInGuild),
    botInviteUrl: data.botInviteUrl || null,
    canManage: data.canManage,
    channels: Array.isArray(data.channels) ? data.channels : [],
    roles: Array.isArray(data.roles) ? data.roles : [],
    members: Array.isArray(data.members) ? data.members : [],
  };
}

export async function createRealDiscordChannel(
  guildId: string,
  payload: {
    name: string;
    type: number;
    topic?: string;
    parent_id?: string | null;
    nsfw?: boolean;
    rate_limit_per_user?: number;
  }
): Promise<RemoteDiscordChannelRaw> {
  const res = await fetch(`/api/discord/guilds/${encodeURIComponent(guildId)}/channels`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    channel?: RemoteDiscordChannelRaw;
    error?: string;
  };
  if (!res.ok || !data.channel) {
    throw new Error(data.error || 'Discord-Kanal konnte nicht erstellt werden.');
  }
  return data.channel;
}

export async function deleteRealDiscordChannel(channelId: string): Promise<void> {
  const res = await fetch(`/api/discord/channels/${encodeURIComponent(channelId)}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  if (!res.ok) {
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(d.error || 'Discord-Kanal konnte nicht gelöscht werden.');
  }
}

export async function fetchRealDiscordMessages(
  channelId: string
): Promise<RemoteDiscordMessageRaw[]> {
  const res = await fetch(`/api/discord/channels/${encodeURIComponent(channelId)}/messages`, {
    credentials: 'include',
  });
  const data = (await res.json().catch(() => ({}))) as {
    messages?: RemoteDiscordMessageRaw[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Discord-Nachrichten konnten nicht geladen werden.');
  }
  return Array.isArray(data.messages) ? data.messages : [];
}

export async function sendRealDiscordMessage(
  channelId: string,
  content: string
): Promise<RemoteDiscordMessageRaw> {
  const res = await fetch(`/api/discord/channels/${encodeURIComponent(channelId)}/messages`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    message?: RemoteDiscordMessageRaw;
    error?: string;
  };
  if (!res.ok || !data.message) {
    throw new Error(data.error || 'Nachricht konnte nicht an Discord gesendet werden.');
  }
  return data.message;
}

export async function createRealDiscordInvite(
  channelId: string
): Promise<{ code: string; url: string }> {
  const res = await fetch(`/api/discord/channels/${encodeURIComponent(channelId)}/invites`, {
    method: 'POST',
    credentials: 'include',
  });
  const data = (await res.json().catch(() => ({}))) as {
    code?: string;
    url?: string;
    error?: string;
  };
  if (!res.ok || !data.url || !data.code) {
    throw new Error(data.error || 'Discord-Einladung konnte nicht erstellt werden.');
  }
  return { code: data.code, url: data.url };
}

export async function createRealDiscordRole(
  guildId: string,
  name: string,
  hexColor: string
): Promise<RemoteDiscordRoleRaw> {
  const numericColor = parseInt(hexColor.replace('#', ''), 16) || 0x5865f2;
  const res = await fetch(`/api/discord/guilds/${encodeURIComponent(guildId)}/roles`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, color: numericColor }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    role?: RemoteDiscordRoleRaw;
    error?: string;
  };
  if (!res.ok || !data.role) {
    throw new Error(data.error || 'Rolle konnte nicht auf Discord erstellt werden.');
  }
  return data.role;
}
