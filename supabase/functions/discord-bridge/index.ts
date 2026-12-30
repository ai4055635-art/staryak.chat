// StarYak Chat – Brücke zwischen StarYak-Gruppen und Discord-Kanälen.
// Einziges nötiges Secret: DISCORD_BOT_TOKEN. Alles andere richtet die Funktion selbst ein.
// Zwei Aufrufer: die Datenbank (x-bridge-secret) und Discord (signierte Slash-Befehle).
import { toDiscord, toImport, verifySignature, type DiscordMessage } from './format.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const BOT_TOKEN = (Deno.env.get('DISCORD_BOT_TOKEN') ?? '').trim();
const MANAGE_CHANNELS = 1n << 4n;
// Kanal sehen, Nachrichten senden, Verlauf lesen
const NEEDED = (1n << 10n) | (1n << 11n) | (1n << 16n);
const MESSAGE_CONTENT_LIMITED = 1 << 19;

const json = (status: number, data: unknown) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

async function db<T>(path: string, method = 'GET', body?: unknown, prefer?: string): Promise<T> {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'application/json',
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Datenbank ${response.status}`);
  return (text ? JSON.parse(text) : null) as T;
}

async function discord<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    const response = await fetch(`https://discord.com/api/v10${path}`, {
      method,
      headers: {
        Authorization: `Bot ${BOT_TOKEN}`,
        'Content-Type': 'application/json',
        'User-Agent': 'DiscordBot (https://www.staryak.chat, 1.0)',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json().catch(() => null);
    if (response.ok) return data as T;
    const wait = Number((data as { retry_after?: number } | null)?.retry_after ?? 1);
    if (response.status === 429 && attempt < 2 && wait < 6) {
      await new Promise((resolve) => setTimeout(resolve, wait * 1000 + 100));
      continue;
    }
    throw new Error(`Discord ${response.status}`);
  }
}

const setError = (linkId: string, error: unknown) =>
  db(`discord_links?id=eq.${linkId}`, 'PATCH', {
    last_error: error instanceof Error ? error.message : 'Fehler',
    last_polled_at: new Date().toISOString(),
  });

async function setup(): Promise<Response> {
  const app = await discord<{ id: string; verify_key: string; flags?: number }>('/applications/@me');
  await discord(`/applications/${app.id}/commands`, 'PUT', [
    {
      name: 'staryak',
      description: 'Diesen Kanal mit einer StarYak-Gruppe verbinden',
      default_member_permissions: MANAGE_CHANNELS.toString(),
      contexts: [0],
      integration_types: [0],
      options: [
        {
          type: 1,
          name: 'verbinden',
          description: 'Kanal mit einer StarYak-Gruppe verbinden',
          options: [{ type: 3, name: 'code', description: 'Code aus StarYak Chat', required: true, max_length: 20 }],
        },
        { type: 1, name: 'trennen', description: 'Verbindung zu StarYak beenden' },
      ],
    },
  ]);
  // Zuerst speichern: Discord prüft die Adresse beim Eintragen sofort und braucht dafür den Schlüssel.
  await db('discord_bot', 'POST', { id: true, application_id: app.id, public_key: app.verify_key },
    'resolution=merge-duplicates');
  try {
    await discord('/applications/@me', 'PATCH', {
      interactions_endpoint_url: `${SUPABASE_URL}/functions/v1/discord-bridge`,
      flags: (app.flags ?? 0) | MESSAGE_CONTENT_LIMITED,
    });
  } catch (error) {
    // Ohne Eintrag versucht es die Datenbank in fünf Minuten noch einmal.
    await db('discord_bot?id=is.true', 'DELETE');
    throw error;
  }
  return json(200, { ok: true });
}

interface LinkRow {
  id: string;
  conversation_id: string;
  channel_id: string;
  last_message_id: string | null;
}

async function poll(): Promise<Response> {
  const links = await db<LinkRow[]>(
    'discord_links?channel_id=not.is.null&select=id,conversation_id,channel_id,last_message_id&order=last_polled_at.asc.nullsfirst&limit=40'
  );
  await Promise.all(
    links.map(async (link) => {
      try {
        const rows = await discord<DiscordMessage[]>(
          `/channels/${link.channel_id}/messages?limit=100&after=${link.last_message_id ?? '0'}`
        );
        // Discord liefert die neueste Nachricht zuerst.
        rows.reverse();
        await db('rpc/sy_discord_import', 'POST', {
          p_link_id: link.id,
          p_messages: rows.map(toImport).filter(Boolean),
          p_last_id: rows.at(-1)?.id ?? link.last_message_id ?? '0',
        });
      } catch (error) {
        await setError(link.id, error).catch(() => undefined);
      }
    })
  );
  return json(200, { ok: true, links: links.length });
}

async function send(messageId: string): Promise<Response> {
  if (!/^[0-9a-f-]{36}$/i.test(messageId)) return json(400, { error: 'messageId fehlt.' });
  const [message] = await db<
    Array<{ conversation_id: string; sender_id: string | null; guest_name: string | null; body: string }>
  >(`messages?id=eq.${messageId}&select=conversation_id,sender_id,guest_name,body`);
  if (!message?.body) return json(200, { ok: true });
  const [link] = await db<LinkRow[]>(
    `discord_links?conversation_id=eq.${message.conversation_id}&channel_id=not.is.null&select=id,channel_id`
  );
  if (!link) return json(200, { ok: true });
  let name = `${message.guest_name ?? 'Gast'} (Gast)`;
  if (message.sender_id) {
    const [profile] = await db<Array<{ display_name: string }>>(
      `profiles?id=eq.${message.sender_id}&select=display_name`
    );
    name = profile?.display_name ?? 'StarYak';
  }
  try {
    for (const content of toDiscord(name, message.body)) {
      // Keine Erwähnungen auslösen, sonst könnte jemand über StarYak @everyone rufen.
      await discord(`/channels/${link.channel_id}/messages`, 'POST', { content, allowed_mentions: { parse: [] } });
    }
  } catch (error) {
    await setError(link.id, error);
  }
  return json(200, { ok: true });
}

interface Interaction {
  id: string;
  type: number;
  channel_id?: string;
  channel?: { type: number; name?: string };
  app_permissions?: string;
  member?: { permissions: string };
  data?: { name: string; options?: Array<{ name: string; options?: Array<{ value: string }> }> };
}

const reply = (content: string, visibleToAll = false) =>
  json(200, { type: 4, data: { content, flags: visibleToAll ? 0 : 64, allowed_mentions: { parse: [] } } });

async function interaction(request: Request, raw: string): Promise<Response> {
  const [bot] = await db<Array<{ public_key: string }>>('discord_bot?select=public_key');
  const valid = bot && await verifySignature(
    bot.public_key,
    request.headers.get('x-signature-ed25519') ?? '',
    request.headers.get('x-signature-timestamp') ?? '',
    raw
  );
  if (!valid) return new Response('invalid request signature', { status: 401 });

  const event = JSON.parse(raw) as Interaction;
  if (event.type === 1) return json(200, { type: 1 });
  const action = event.data?.options?.[0];
  if (event.type !== 2 || !action || !event.channel_id) return reply('Das kenne ich nicht.');
  if ((BigInt(event.member?.permissions ?? '0') & MANAGE_CHANNELS) === 0n) {
    return reply('Dafür brauchst du auf diesem Server das Recht „Kanäle verwalten“.');
  }

  if (action.name === 'trennen') {
    const removed = await db<unknown[]>(
      `discord_links?channel_id=eq.${event.channel_id}`, 'DELETE', undefined, 'return=representation'
    );
    return removed?.length
      ? reply('Dieser Kanal ist nicht mehr mit StarYak verbunden.', true)
      : reply('Dieser Kanal ist nicht mit StarYak verbunden.');
  }
  if (action.name !== 'verbinden') return reply('Das kenne ich nicht.');
  if (event.channel?.type !== 0) return reply('Das geht nur in normalen Textkanälen.');
  if ((BigInt(event.app_permissions ?? '0') & NEEDED) !== NEEDED) {
    return reply('Mir fehlen Rechte in diesem Kanal: Kanal ansehen, Nachrichten senden, Nachrichtenverlauf anzeigen.');
  }
  const result = await db<{ error?: string; title?: string }>('rpc/sy_discord_connect', 'POST', {
    p_code: String(action.options?.[0]?.value ?? ''),
    p_channel_id: event.channel_id,
    p_channel_name: event.channel?.name ?? 'Discord',
    p_last_id: event.id,
  });
  if (result.error === 'channel_used') {
    return reply('Dieser Kanal ist schon verbunden. Zum Beenden: /staryak trennen');
  }
  if (result.error) return reply('Der Code stimmt nicht oder ist abgelaufen. Hol dir in StarYak einen neuen.');
  return reply(
    `✅ Dieser Kanal ist jetzt mit der StarYak-Gruppe „${result.title ?? 'Gruppe'}“ verbunden.\n` +
      'Alles, was ihr ab jetzt hier schreibt, sehen auch die Leute in dieser Gruppe. ' +
      'Beenden: /staryak trennen',
    true
  );
}

Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return json(405, { error: 'Methode nicht erlaubt.' });
  try {
    const raw = await request.text();
    if (request.headers.has('x-signature-ed25519')) return await interaction(request, raw);

    const secret = request.headers.get('x-bridge-secret') ?? '';
    if (!secret || !(await db<boolean>('rpc/sy_discord_check_secret', 'POST', { p_secret: secret }))) {
      return json(401, { error: 'Nicht erlaubt.' });
    }
    if (!BOT_TOKEN) return json(200, { ok: false, reason: 'DISCORD_BOT_TOKEN fehlt.' });
    const body = JSON.parse(raw) as { action?: string; messageId?: string };
    if (body.action === 'setup') return await setup();
    if (body.action === 'poll') return await poll();
    if (body.action === 'send') return await send(String(body.messageId ?? ''));
    return json(400, { error: 'Unbekannte Aktion.' });
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Fehler');
    return json(500, { error: 'Interner Fehler.' });
  }
});
