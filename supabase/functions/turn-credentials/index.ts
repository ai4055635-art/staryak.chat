// StarYak Chat – kurzfristige TURN-Zugangsdaten für WebRTC-Anrufe.
// Nutzt Cloudflare Realtime TURN; die Schlüssel bleiben auf dem Server.
// Benötigt die Secrets TURN_KEY_ID und TURN_KEY_API_TOKEN.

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

// Zugangsdaten sind 6 Stunden gültig; der Browser erneuert sie vorher.
const TTL_SECONDS = 21600;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { error: 'Methode nicht erlaubt.' });

  const auth = req.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) {
    return json(401, { error: 'Bitte melde dich zuerst an.' });
  }
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !anonKey) {
    return json(503, { error: 'Supabase ist auf dem Server nicht vollständig konfiguriert.' });
  }
  try {
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { Authorization: auth, apikey: anonKey },
    });
    if (!userRes.ok) {
      return json(401, { error: 'Deine Sitzung ist ungültig. Bitte melde dich neu an.' });
    }
    const userData = (await userRes.json()) as { id?: string };
    if (!userData?.id) {
      return json(401, { error: 'Deine Sitzung ist ungültig. Bitte melde dich neu an.' });
    }
  } catch {
    return json(503, { error: 'Supabase ist gerade nicht erreichbar. Bitte versuche es erneut.' });
  }

  const keyId = (Deno.env.get('TURN_KEY_ID') || '').trim();
  const apiToken = (Deno.env.get('TURN_KEY_API_TOKEN') || '').trim();
  if (!keyId || !apiToken) {
    return json(503, {
      error:
        'TURN ist noch nicht eingerichtet. Bitte hinterlege TURN_KEY_ID und TURN_KEY_API_TOKEN als Supabase-Secrets.',
    });
  }

  try {
    const res = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ttl: TTL_SECONDS }),
      }
    );
    if (!res.ok) {
      const status = res.status === 401 || res.status === 403 || res.status === 404 ? 503 : 502;
      return json(status, {
        error:
          'TURN-Zugangsdaten konnten nicht erstellt werden. Bitte prüfe TURN_KEY_ID und TURN_KEY_API_TOKEN in Supabase.',
      });
    }
    const data = (await res.json()) as { iceServers?: unknown };
    const raw = Array.isArray(data?.iceServers) ? data.iceServers : [];
    const servers: Array<Record<string, unknown>> = [];
    for (const entry of raw) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Record<string, unknown>;
      const urlsRaw = Array.isArray(item.urls) ? item.urls : [item.urls];
      // Port 53 blockieren viele Browser und Router; diese Adressen weglassen.
      const urls = urlsRaw.filter(
        (url): url is string =>
          typeof url === 'string' && url.length > 0 && !/:53(\?|$)/.test(url)
      );
      if (urls.length === 0) continue;
      const server: Record<string, unknown> = { urls };
      if (typeof item.username === 'string' && item.username) server.username = item.username;
      if (typeof item.credential === 'string' && item.credential) {
        server.credential = item.credential;
      }
      servers.push(server);
    }
    if (servers.length === 0) {
      return json(502, { error: 'TURN lieferte keine gültigen Server.' });
    }
    return json(200, { iceServers: servers, ttl: TTL_SECONDS });
  } catch {
    return json(502, { error: 'TURN ist gerade nicht erreichbar. Bitte versuche es später erneut.' });
  }
});
