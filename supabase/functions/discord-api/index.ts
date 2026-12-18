// StarYak Gaming Hub – Discord-Proxy (Supabase Edge Function)
// Benötigt das Secret DISCORD_BOT_TOKEN. Der Token bleibt serverseitig.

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

  const auth = req.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) {
    return json(401, { error: 'Bitte melde dich zuerst an.' });
  }
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (supabaseUrl && anonKey) {
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { Authorization: auth, apikey: anonKey },
    });
    if (!userRes.ok) {
      return json(401, { error: 'Deine Sitzung ist ungültig. Bitte melde dich neu an.' });
    }
  }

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
        'User-Agent': 'DiscordBot (https://www.staryak.chat, 1.0)',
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

  const TEXT_CHANNEL_TYPES = [0, 5];
  const ensureTextChannel = async (id: string) => {
    const channel = (await discord(`/channels/${id}`)) as Record<string, unknown> | null;
    const type = Number(channel?.type);
    if (!TEXT_CHANNEL_TYPES.includes(type)) {
      throw new DiscordError('Dieser Discord-Kanal unterstützt keine Nachrichten.', 400);
    }
  };

  const channelId = typeof body.channelId === 'string' ? body.channelId : '';
  const guildId = typeof body.guildId === 'string' ? body.guildId : '';

  try {
    if (body.action === 'guilds') {
      const guilds = (await discord('/users/@me/guilds')) as unknown;
      const list = Array.isArray(guilds)
        ? (guilds as Array<Record<string, unknown>>).map((g) => ({
            id: String(g.id),
            name: String(g.name ?? 'Discord-Server'),
            icon: g.icon ? String(g.icon) : null,
          }))
        : [];
      return json(200, { guilds: list });
    }

    if (body.action === 'channels') {
      if (!/^\d+$/.test(guildId)) return json(400, { error: 'Server-ID fehlt.' });
      const raw = (await discord(`/guilds/${guildId}/channels`)) as unknown;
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
      return json(200, { channels: list });
    }

    if (body.action === 'messages') {
      if (!/^\d+$/.test(channelId)) return json(400, { error: 'Kanal-ID fehlt.' });
      await ensureTextChannel(channelId);
      const raw = (await discord(`/channels/${channelId}/messages?limit=50`)) as unknown;
      const list = Array.isArray(raw)
        ? (raw as Array<Record<string, unknown>>)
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
      await ensureTextChannel(channelId);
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

    return json(400, { error: 'Unbekannte Aktion.' });
  } catch (err) {
    if (err instanceof DiscordError) return json(err.status, { error: err.message });
    return json(502, { error: 'Discord ist nicht erreichbar. Bitte versuche es später erneut.' });
  }
});
