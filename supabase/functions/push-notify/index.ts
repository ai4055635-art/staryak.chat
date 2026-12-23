// StarYak Chat – Web-Push-Versand für neue Nachrichten und verpasste Anrufe.
// Wird von Datenbank-Triggern über pg_net aufgerufen und prüft ein gemeinsames Geheimnis.
// Benötigt die Secrets VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, SUPABASE_SERVICE_ROLE_KEY.

// @ts-ignore -- Deno-npm-Spezifizierer; läuft nur in der Supabase Edge Function.
import webpush from 'npm:web-push@3.6.7';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-push-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(status: number, data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function sameSecret(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

interface SubscriptionRow {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

interface PushPayload {
  title: string;
  body: string;
  url: string;
  chatId: string | null;
  tag: string;
  icon: string;
  badge: string;
  type: string;
  callId: string | null;
  callKind: string | null;
  requireInteraction?: boolean;
  vibrate?: number[];
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { error: 'Methode nicht erlaubt.' });

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const vapidPublicKey = (Deno.env.get('VAPID_PUBLIC_KEY') || '').trim();
  const vapidPrivateKey = (Deno.env.get('VAPID_PRIVATE_KEY') || '').trim();
  if (!supabaseUrl || !serviceKey || !vapidPublicKey || !vapidPrivateKey) {
    return json(503, { error: 'Push ist auf dem Server nicht vollständig konfiguriert.' });
  }

  const providedSecret = (req.headers.get('x-push-secret') || '').trim();
  if (!providedSecret) return json(401, { error: 'Kein Webhook-Geheimnis.' });

  const serviceHeaders = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
  };

  try {
    const secretRes = await fetch(`${supabaseUrl}/rest/v1/rpc/sy_get_push_webhook_secret`, {
      method: 'POST',
      headers: serviceHeaders,
      body: '{}',
    });
    if (!secretRes.ok) return json(503, { error: 'Webhook-Geheimnis konnte nicht geladen werden.' });
    const expectedSecret = String((await secretRes.json()) ?? '').replace(/^"|"$/g, '');
    if (!sameSecret(providedSecret, expectedSecret)) {
      return json(401, { error: 'Ungültiges Webhook-Geheimnis.' });
    }
  } catch {
    return json(503, { error: 'Supabase ist gerade nicht erreichbar.' });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json(400, { error: 'Ungültige Anfrage.' });
  }

  const type = String(body.type ?? '');
  const userIdsRaw = Array.isArray(body.userIds) ? body.userIds : [];
  const userIds = Array.from(
    new Set(
      userIdsRaw
        .map((id) => String(id))
        .filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
    )
  );
  if (userIds.length === 0) return json(400, { error: 'Keine Empfänger angegeben.' });

  const conversationId = String(body.conversationId ?? '');
  const chatId = /^[0-9a-f-]{36}$/i.test(conversationId) ? conversationId : null;
  const chatUrl = chatId ? `/?chat=${encodeURIComponent(chatId)}` : '/';

  const callIdRaw = String(body.callId ?? '');
  const callId = /^[0-9a-f-]{36}$/i.test(callIdRaw) ? callIdRaw : null;
  const callKind = body.callKind === 'video' ? 'video' : body.callKind === 'audio' ? 'audio' : null;

  let notification: PushPayload;
  if (type === 'message') {
    const senderName = String(body.senderName ?? '').trim() || 'Neue Nachricht';
    const text = String(body.body ?? '').trim() || 'Neue Nachricht';
    notification = {
      title: senderName,
      body: text,
      url: chatUrl,
      chatId,
      tag: chatId ? `msg-${chatId}` : 'message',
      icon: '/staryak-logo.png',
      badge: '/favicon.png',
      type,
      callId: null,
      callKind: null,
    };
  } else if (type === 'incoming_call') {
    const callerName = String(body.callerName ?? '').trim() || 'Unbekannt';
    const kindLabel = callKind === 'video' ? 'Videoanruf' : 'Sprachanruf';
    notification = {
      title: `Eingehender ${kindLabel}`,
      body: `${callerName} ruft an · Tippe zum Annehmen`,
      url: chatUrl,
      chatId,
      tag: callId ? `call-${callId}` : 'call-incoming',
      icon: '/staryak-logo.png',
      badge: '/favicon.png',
      type,
      callId,
      callKind,
      requireInteraction: true,
      vibrate: [800, 500, 800, 500, 800, 500, 800, 500, 800],
    };
  } else if (type === 'missed_call') {
    const callerName = String(body.callerName ?? '').trim() || 'Unbekannt';
    const kind = body.callKind === 'video' ? 'Videoanruf' : 'Sprachanruf';
    notification = {
      title: 'Verpasster Anruf',
      body: `${callerName} · ${kind}`,
      url: chatUrl,
      chatId,
      tag: callId ? `call-${callId}` : 'call-missed',
      icon: '/staryak-logo.png',
      badge: '/favicon.png',
      type,
      callId,
      callKind,
    };
  } else {
    return json(400, { error: 'Unbekannter Push-Typ.' });
  }

  let subscriptions: SubscriptionRow[] = [];
  try {
    const listUrl = `${supabaseUrl}/rest/v1/push_subscriptions?user_id=in.(${userIds.join(
      ','
    )})&select=id,user_id,endpoint,p256dh,auth`;
    const res = await fetch(listUrl, { headers: serviceHeaders });
    if (!res.ok) return json(502, { error: 'Push-Anmeldungen konnten nicht geladen werden.' });
    const rows = (await res.json()) as SubscriptionRow[];
    subscriptions = Array.isArray(rows) ? rows : [];
  } catch {
    return json(502, { error: 'Push-Anmeldungen konnten nicht geladen werden.' });
  }

  webpush.setVapidDetails(
    'mailto:support@staryak.chat',
    vapidPublicKey,
    vapidPrivateKey
  );

  const payloadText = JSON.stringify(notification);
  const goneIds: string[] = [];
  let sent = 0;
  let failed = 0;

  for (const sub of subscriptions) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payloadText,
        {
          TTL: type === 'incoming_call' ? 60 : type === 'missed_call' ? 600 : 86400,
          urgency: type === 'incoming_call' ? 'high' : 'normal',
        }
      );
      sent += 1;
    } catch (err) {
      const statusCode = Number(
        (err as { statusCode?: number } | null)?.statusCode ??
          (err as { status?: number } | null)?.status ??
          0
      );
      if (statusCode === 404 || statusCode === 410) {
        goneIds.push(sub.id);
      } else {
        failed += 1;
      }
    }
  }

  if (goneIds.length > 0) {
    try {
      await fetch(
        `${supabaseUrl}/rest/v1/push_subscriptions?id=in.(${goneIds.join(',')})`,
        { method: 'DELETE', headers: serviceHeaders }
      );
    } catch {
      // Abgelaufene Anmeldungen werden später erneut entfernt.
    }
  }

  // Native App (Android/iOS über Median + OneSignal): optional, falls Secrets gesetzt sind.
  const oneSignalAppId = (Deno.env.get('ONESIGNAL_APP_ID') || '').trim();
  const oneSignalApiKey = (Deno.env.get('ONESIGNAL_API_KEY') || '').trim();
  let nativeSent = 0;
  if (oneSignalAppId && oneSignalApiKey) {
    try {
      const siteUrl = (Deno.env.get('SITE_URL') || 'https://www.staryak.chat').replace(/\/+$/, '');
      const deepLink = `${siteUrl}${notification.url}`;
      const res = await fetch('https://api.onesignal.com/notifications', {
        method: 'POST',
        headers: {
          Authorization: `Key ${oneSignalApiKey}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          app_id: oneSignalAppId,
          target_channel: 'push',
          include_aliases: { external_id: userIds },
          headings: { en: notification.title },
          contents: { en: notification.body },
          url: deepLink,
          sound: 'default',
          priority: type === 'incoming_call' ? 10 : 5,
          data: {
            targetUrl: deepLink,
            url: notification.url,
            chatId: notification.chatId,
            type,
            callId: notification.callId,
            callKind: notification.callKind,
          },
        }),
      });
      const result = (await res.json().catch(() => ({}))) as { id?: string };
      if (res.ok && result.id) nativeSent = 1;
    } catch {
      // Web-Push bleibt unabhängig davon verfügbar.
    }
  }

  return json(200, {
    sent,
    failed,
    removed: goneIds.length,
    total: subscriptions.length,
    nativeSent,
  });
});
