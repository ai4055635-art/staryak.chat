// StarYak Gaming Hub – Discord-Proxy (Supabase Edge Function)
// Benötigt die Secrets DISCORD_BOT_TOKEN und DISCORD_CLIENT_SECRET.
// Jeder Nutzer verbindet sein eigenes Discord-Konto und seinen eigenen Server.

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(status: number, data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

class DiscordError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const USER_AGENT = 'DiscordBot (https://www.staryak.chat, 1.0)';
const MANAGE_GUILD = 0x20n;
const BOT_PERMISSIONS = '3230720'; // View Channels, Send Messages, Read History, Embed Links, Connect, Speak
const VOICE_CHANNEL_TYPES = [2, 13];

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const TEXT_CHANNEL_TYPES = [0, 5];

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { error: 'Methode nicht erlaubt.' });

  const rawBotToken = (Deno.env.get('DISCORD_BOT_TOKEN') || '').trim();
  // Discord-Tokens beginnen mit "Bot " nur, wenn sie aus manchen Anleitungen kopiert wurden.
  const botToken = rawBotToken.replace(/^bot\s+/i, '');
  if (!botToken) {
    return json(503, {
      error:
        'Discord ist noch nicht verbunden. Bitte hinterlege DISCORD_BOT_TOKEN als Supabase-Secret.',
    });
  }

  const clientSecret = (Deno.env.get('DISCORD_CLIENT_SECRET') || '').trim();

  const auth = req.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) {
    return json(401, { error: 'Bitte melde dich zuerst an.' });
  }
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return json(503, { error: 'Supabase ist auf dem Server nicht vollständig konfiguriert.' });
  }
  let userId = '';
  try {
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { Authorization: auth, apikey: anonKey },
    });
    if (!userRes.ok) {
      return json(401, { error: 'Deine Sitzung ist ungültig. Bitte melde dich neu an.' });
    }
    const userData = (await userRes.json()) as { id?: string };
    userId = String(userData?.id ?? '');
  } catch {
    return json(503, { error: 'Supabase ist gerade nicht erreichbar. Bitte versuche es erneut.' });
  }
  if (!userId) return json(401, { error: 'Deine Sitzung ist ungültig. Bitte melde dich neu an.' });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json(400, { error: 'Ungültige Anfrage.' });
  }

  const discord = async (path: string, init: RequestInit = {}) => {
    const res = await fetch(`https://discord.com/api/v10${path}`, {
      ...init,
      headers: {
        Authorization: `Bot ${botToken}`,
        'Content-Type': 'application/json',
        'User-Agent': USER_AGENT,
        ...(init.headers || {}),
      },
    });
    const text = await res.text();
    let data: Record<string, unknown> | null = null;
    try {
      data = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      const apiMessage = data && typeof data.message === 'string' ? data.message : '';
      let message = apiMessage || `Discord-Fehler ${res.status}`;
      if (res.status === 401) {
        message = 'Der Discord-Bot-Token ist ungültig oder abgelaufen. Bitte in Supabase erneuern.';
      } else if (res.status === 403) {
        message = 'Der Discord-Bot hat keine Berechtigung für diesen Server oder Kanal.';
      } else if (res.status === 429) {
        message = 'Discord begrenzt Anfragen gerade. Bitte versuche es gleich erneut.';
      }
      const mapped =
        res.status === 401 || res.status === 403 || res.status === 404 || res.status === 429
          ? res.status
          : res.status === 400
            ? 400
            : 502;
      throw new DiscordError(message, mapped);
    }
    return data;
  };

  const rest = async (path: string, init: RequestInit = {}) => {
    const res = await fetch(`${supabaseUrl}/rest/v1${path}`, {
      ...init,
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        ...(init.headers || {}),
      },
    });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      throw new DiscordError('Die Discord-Verknüpfung konnte nicht gespeichert werden.', 502);
    }
    return data;
  };

  interface LinkedGuild {
    id: string;
    name: string;
  }

  const getLinkedGuild = async (): Promise<LinkedGuild | null> => {
    const rows = (await rest(
      `/discord_links?user_id=eq.${encodeURIComponent(userId)}&select=guild_id,guild_name&limit=1`
    )) as Array<{ guild_id?: string; guild_name?: string }> | null;
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row?.guild_id) return null;
    return { id: String(row.guild_id), name: String(row.guild_name ?? 'Discord-Server') };
  };

  const savePending = async (guilds: Array<Record<string, unknown>>) => {
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    await rest('/discord_oauth_pending?on_conflict=user_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ user_id: userId, guilds, expires_at: expiresAt }),
    });
  };

  const getPending = async (): Promise<Array<Record<string, unknown>>> => {
    const rows = (await rest(
      `/discord_oauth_pending?user_id=eq.${encodeURIComponent(userId)}&select=guilds,expires_at&limit=1`
    )) as Array<{ guilds?: unknown; expires_at?: string }> | null;
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row || !row.expires_at || new Date(row.expires_at).getTime() < Date.now()) return [];
    return Array.isArray(row.guilds) ? (row.guilds as Array<Record<string, unknown>>) : [];
  };

  const clearPending = async () => {
    await rest(`/discord_oauth_pending?user_id=eq.${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    });
  };

  const saveLinkedGuild = async (guild: LinkedGuild) => {
    await rest('/discord_links?on_conflict=user_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        user_id: userId,
        guild_id: guild.id,
        guild_name: guild.name,
        updated_at: new Date().toISOString(),
      }),
    });
  };

  let cachedAppId = '';
  const appId = async (): Promise<string> => {
    if (cachedAppId) return cachedAppId;
    const app = (await discord('/oauth2/applications/@me')) as Record<string, unknown> | null;
    cachedAppId = String(app?.id ?? '');
    if (!cachedAppId) {
      throw new DiscordError('Die Discord-App konnte nicht geladen werden.', 502);
    }
    return cachedAppId;
  };

  const inviteUrl = async (guildId?: string): Promise<string> => {
    const id = await appId();
    let url = `https://discord.com/oauth2/authorize?client_id=${id}&scope=bot&permissions=${BOT_PERMISSIONS}`;
    if (guildId && /^\d+$/.test(guildId)) {
      url += `&guild_id=${guildId}&disable_guild_select=true`;
    }
    return url;
  };

  const validRedirect = (value: string): string => {
    try {
      const url = new URL(value);
      const host = url.hostname.toLowerCase();
      const allowed =
        host === 'staryak.chat' ||
        host === 'www.staryak.chat' ||
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host.endsWith('.freebuff.site');
      if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
        return '';
      }
      if (!allowed) return '';
      return `${url.origin}${url.pathname}`;
    } catch {
      return '';
    }
  };

  const userDiscord = async (path: string, accessToken: string) => {
    const res = await fetch(`https://discord.com/api/v10${path}`, {
      headers: { Authorization: `Bearer ${accessToken}`, 'User-Agent': USER_AGENT },
    });
    if (res.status === 401) {
      throw new DiscordError('Die Discord-Anmeldung ist abgelaufen. Bitte verbinde dich erneut.', 401);
    }
    if (!res.ok) {
      throw new DiscordError('Discord-Kontodaten konnten nicht geladen werden.', 502);
    }
    const text = await res.text();
    try {
      return text ? (JSON.parse(text) as unknown) : null;
    } catch {
      return null;
    }
  };

  const botGuildIds = async (): Promise<Set<string>> => {
    const raw = (await discord('/users/@me/guilds')) as unknown;
    const ids = new Set<string>();
    if (Array.isArray(raw)) {
      for (const item of raw as Array<Record<string, unknown>>) {
        ids.add(String(item.id));
      }
    }
    return ids;
  };

  const collectCandidates = async (userToken: string) => {
    const rawUserGuilds = await userDiscord('/users/@me/guilds', userToken);
    const botIds = await botGuildIds();
    const list: Array<Record<string, unknown>> = [];
    if (Array.isArray(rawUserGuilds)) {
      for (const item of rawUserGuilds as Array<Record<string, unknown>>) {
        const id = String(item.id ?? '');
        if (!/^\d+$/.test(id)) continue;
        const owner = Boolean(item.owner);
        let canManage = owner;
        if (!canManage && typeof item.permissions === 'string') {
          try {
            canManage = (BigInt(item.permissions) & MANAGE_GUILD) === MANAGE_GUILD;
          } catch {
            canManage = false;
          }
        }
        if (!canManage) continue;
        list.push({
          id,
          name: String(item.name ?? 'Discord-Server'),
          icon: item.icon ? String(item.icon) : null,
          botPresent: botIds.has(id),
        });
      }
    }
    list.sort((a, b) => Number(Boolean(b.botPresent)) - Number(Boolean(a.botPresent)));
    return list;
  };

  const channelId = typeof body.channelId === 'string' ? body.channelId : '';

  try {
    if (body.action === 'guilds') {
      const linked = await getLinkedGuild();
      return json(200, {
        guilds: linked ? [{ id: linked.id, name: linked.name, icon: null }] : [],
        botInviteUrl: await inviteUrl(),
      });
    }

    if (body.action === 'oauth_url') {
      const redirectUri = validRedirect(String(body.redirectUri ?? ''));
      if (!redirectUri) return json(400, { error: 'Ungültige Rücksprung-Adresse.' });
      const state = String(body.state ?? '');
      if (!/^[a-zA-Z0-9_-]{8,100}$/.test(state)) {
        return json(400, { error: 'Ungültiger Anmeldezustand.' });
      }
      const id = await appId();
      const url =
        `https://discord.com/oauth2/authorize?client_id=${id}` +
        `&redirect_uri=${encodeURIComponent(redirectUri)}` +
        `&response_type=code&scope=${encodeURIComponent('identify guilds')}` +
        `&state=${encodeURIComponent(state)}`;
      return json(200, { url });
    }

    if (body.action === 'oauth_callback') {
      if (!clientSecret) {
        return json(503, {
          error:
            'Discord-Login ist noch nicht eingerichtet. Bitte hinterlege DISCORD_CLIENT_SECRET als Supabase-Secret.',
        });
      }
      const code = String(body.code ?? '');
      const redirectUri = validRedirect(String(body.redirectUri ?? ''));
      if (!code || !redirectUri) return json(400, { error: 'Ungültige Discord-Antwort.' });
      const id = await appId();
      const tokenRes = await fetch('https://discord.com/api/v10/oauth2/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': USER_AGENT,
        },
        body: new URLSearchParams({
          client_id: id,
          client_secret: clientSecret,
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
        }),
      });
      if (!tokenRes.ok) {
        return json(
          400,
          { error: 'Die Discord-Anmeldung konnte nicht abgeschlossen werden. Bitte versuche es erneut.' }
        );
      }
      const tokenData = (await tokenRes.json()) as { access_token?: string };
      if (!tokenData.access_token) {
        return json(
          400,
          { error: 'Die Discord-Anmeldung konnte nicht abgeschlossen werden. Bitte versuche es erneut.' }
        );
      }
      const candidates = await collectCandidates(tokenData.access_token);
      const withBot = candidates.filter((c) => c.botPresent);
      if (withBot.length === 1) {
        const guild = { id: String(withBot[0].id), name: String(withBot[0].name) };
        await saveLinkedGuild(guild);
        await clearPending();
        return json(200, {
          linkedGuild: guild,
          candidates,
          botInviteUrl: await inviteUrl(),
        });
      }
      await savePending(candidates);
      return json(200, {
        linkedGuild: null,
        candidates,
        botInviteUrl: await inviteUrl(),
      });
    }

    if (body.action === 'link') {
      const targetGuildId = String(body.guildId ?? '');
      if (!/^\d+$/.test(targetGuildId)) return json(400, { error: 'Server-ID fehlt.' });
      const pending = await getPending();
      const match = pending.find((c) => String(c.id) === targetGuildId && c.botPresent);
      if (!match) {
        return json(
          400,
          { error: 'Dieser Server ist nicht verfügbar. Bitte verbinde Discord erneut.' }
        );
      }
      const guild = { id: targetGuildId, name: String(match.name ?? 'Discord-Server') };
      await saveLinkedGuild(guild);
      await clearPending();
      return json(200, { guild });
    }

    if (body.action === 'unlink') {
      await rest(`/discord_links?user_id=eq.${encodeURIComponent(userId)}`, { method: 'DELETE' });
      await clearPending();
      return json(200, { unlinked: true });
    }

    if (body.action === 'channels') {
      const linked = await getLinkedGuild();
      if (!linked) return json(409, { error: 'Verbinde zuerst deinen Discord-Server.' });
      const raw = (await discord(`/guilds/${linked.id}/channels`)) as unknown;
      const list = Array.isArray(raw)
        ? (raw as Array<Record<string, unknown>>)
            .filter((c) => [0, 2, 5, 13].includes(Number(c.type)))
            .sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0))
            .map((c) => ({
              id: String(c.id),
              name: String(c.name ?? 'kanal'),
              type: Number(c.type),
              parent_id: c.parent_id ? String(c.parent_id) : null,
              position: Number(c.position ?? 0),
            }))
        : [];
      return json(200, { channels: list, guild: linked });
    }

    if (body.action === 'messages') {
      if (!/^\d+$/.test(channelId)) return json(400, { error: 'Kanal-ID fehlt.' });
      const linked = await getLinkedGuild();
      if (!linked) return json(409, { error: 'Verbinde zuerst deinen Discord-Server.' });
      const channel = (await discord(`/channels/${channelId}`)) as Record<string, unknown> | null;
      if (String(channel?.guild_id ?? '') !== linked.id) {
        throw new DiscordError('Dieser Kanal gehört nicht zu deinem verbundenen Discord-Server.', 403);
      }
      if (!TEXT_CHANNEL_TYPES.includes(Number(channel?.type))) {
        throw new DiscordError('Dieser Discord-Kanal unterstützt keine Nachrichten.', 400);
      }
      const raw2 = (await discord(`/channels/${channelId}/messages?limit=50`)) as unknown;
      const list = Array.isArray(raw2)
        ? (raw2 as Array<Record<string, unknown>>)
            .slice()
            .reverse()
            .map((m) => {
              const authorObj = m.author as Record<string, unknown> | undefined;
              const content = String(m.content ?? '').trim();
              const attachments = Array.isArray(m.attachments) ? m.attachments.length : 0;
              const embeds = Array.isArray(m.embeds) ? m.embeds.length : 0;
              const display =
                content ||
                (attachments > 0 ? '[Anhang]' : embeds > 0 ? '[Vorschau]' : '');
              return {
                id: String(m.id),
                content: display,
                author:
                  authorObj && typeof authorObj.global_name === 'string' && authorObj.global_name
                    ? authorObj.global_name
                    : authorObj && typeof authorObj.username === 'string'
                      ? authorObj.username
                      : 'Unbekannt',
                bot: Boolean(authorObj?.bot),
                created_at: String(m.timestamp ?? new Date().toISOString()),
              };
            })
            .filter((m) => m.content.length > 0)
        : [];
      return json(200, { messages: list });
    }

    if (body.action === 'send') {
      if (!/^\d+$/.test(channelId)) return json(400, { error: 'Kanal-ID fehlt.' });
      const content = String(body.content ?? '').trim();
      if (!content) return json(400, { error: 'Bitte gib eine Nachricht ein.' });
      if (content.length > 2000) {
        return json(400, { error: 'Die Nachricht ist zu lang (max. 2000 Zeichen).' });
      }
      const linked = await getLinkedGuild();
      if (!linked) return json(409, { error: 'Verbinde zuerst deinen Discord-Server.' });
      const channel = (await discord(`/channels/${channelId}`)) as Record<string, unknown> | null;
      if (String(channel?.guild_id ?? '') !== linked.id) {
        throw new DiscordError('Dieser Kanal gehört nicht zu deinem verbundenen Discord-Server.', 403);
      }
      if (!TEXT_CHANNEL_TYPES.includes(Number(channel?.type))) {
        throw new DiscordError('Dieser Discord-Kanal unterstützt keine Nachrichten.', 400);
      }
      const raw = (await discord(`/channels/${channelId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
      })) as Record<string, unknown> | null;
      const author = raw?.author as Record<string, unknown> | undefined;
      const authorName =
        author && typeof author.global_name === 'string' && author.global_name
          ? author.global_name
          : author && typeof author.username === 'string'
            ? author.username
            : 'Bot';
      return json(200, {
        message: {
          id: String(raw?.id ?? ''),
          content: String(raw?.content ?? content),
          author: authorName,
          bot: Boolean(author?.bot),
          created_at: String(raw?.timestamp ?? new Date().toISOString()),
        },
      });
    }

    if (body.action === 'voice_token') {
      if (!/^\d+$/.test(channelId)) return json(400, { error: 'Kanal-ID fehlt.' });
      const bridgeUrl = (Deno.env.get('BRIDGE_URL') || '').trim().replace(/\/+$/, '');
      const bridgeSecret = (Deno.env.get('BRIDGE_SHARED_SECRET') || '').trim();
      if (!bridgeUrl || !bridgeSecret) {
        return json(503, {
          error:
            'Der Discord-Sprachdienst ist noch nicht eingerichtet. Bitte BRIDGE_URL und BRIDGE_SHARED_SECRET als Supabase-Secrets hinterlegen.',
        });
      }
      const linked = await getLinkedGuild();
      if (!linked) return json(409, { error: 'Verbinde zuerst deinen Discord-Server.' });
      const channel = (await discord(`/channels/${channelId}`)) as Record<string, unknown> | null;
      if (String(channel?.guild_id ?? '') !== linked.id) {
        throw new DiscordError('Dieser Kanal gehört nicht zu deinem verbundenen Discord-Server.', 403);
      }
      if (!VOICE_CHANNEL_TYPES.includes(Number(channel?.type))) {
        throw new DiscordError('Dieser Discord-Kanal ist kein Sprachkanal.', 400);
      }
      const payload = {
        sub: userId,
        guildId: linked.id,
        channelId,
        exp: Math.floor(Date.now() / 1000) + 300,
      };
      const bodyB64 = base64Url(new TextEncoder().encode(JSON.stringify(payload)));
      const key = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(bridgeSecret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
      );
      const signature = new Uint8Array(
        await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(bodyB64))
      );
      const token = `${bodyB64}.${base64Url(signature)}`;
      const wsUrl = `${bridgeUrl.replace(/^http/i, 'ws')}/ws`;
      return json(200, {
        url: bridgeUrl,
        wsUrl,
        token,
        expiresAt: payload.exp,
        channel: {
          id: channelId,
          name: String(channel?.name ?? 'Sprachkanal'),
          type: Number(channel?.type),
        },
      });
    }

    return json(400, { error: 'Unbekannte Aktion.' });
  } catch (err) {
    if (err instanceof DiscordError) return json(err.status, { error: err.message });
    return json(502, { error: 'Discord ist nicht erreichbar. Bitte versuche es später erneut.' });
  }
});
