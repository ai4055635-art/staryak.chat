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

  const botToken = Deno.env.get('DISCORD_BOT_TOKEN');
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
      const message =
        (data && typeof data.message === 'string' && data.message) ||
        `Discord-Fehler ${res.status}`;
      throw new DiscordError(message, res.status === 404 ? 404 : 502);
    }
    return data;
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
            .filter((c) => [0, 2, 4, 5, 13].includes(Number(c.type)))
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
      const raw = (await discord(`/channels/${channelId}/messages?limit=50`)) as unknown;
      const list = Array.isArray(raw)
        ? (raw as Array<Record<string, unknown>>)
            .slice()
            .reverse()
            .map((m) => ({
              id: String(m.id),
              content: String(m.content ?? ''),
              author:
                (m.author && typeof (m.author as Record<string, unknown>).username === 'string'
                  ? String((m.author as Record<string, unknown>).username)
                  : 'Unbekannt'),
              bot: Boolean(m.author && (m.author as Record<string, unknown>).bot),
              created_at: String(m.timestamp ?? new Date().toISOString()),
            }))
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
      const raw = (await discord(`/channels/${channelId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content }),
      })) as Record<string, unknown> | null;
      const author = raw?.author as Record<string, unknown> | undefined;
      return json(200, {
        message: {
          id: String(raw?.id ?? ''),
          content: String(raw?.content ?? content),
          author: author && typeof author.username === 'string' ? author.username : 'Bot',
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
