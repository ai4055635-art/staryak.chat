// StarYak Chat – Support-Sicherheitscode per E-Mail (Brevo/Resend).
// Wird vom Support-Portal aufgerufen. Prüft die Mitarbeiter-Sitzung serverseitig
// und sendet einen 6-stelligen Code an die E-Mail des betroffenen Kontos.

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

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function otpMail(code: string, staffEmail: string): string {
  const safeStaff = escapeHtml(staffEmail);
  return `<!DOCTYPE html>
<html lang="de">
  <head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>Sicherheitscode</title></head>
  <body style="margin:0;padding:0;background-color:#0b0716;color:#f4f1ff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#0b0716;padding:32px 16px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background-color:#17122b;border:1px solid #2d2452;border-radius:20px;padding:32px 28px;">
          <tr><td style="padding:0 0 18px 0;"><span style="font-size:20px;font-weight:800;color:#ffffff;">StarYak <span style="color:#b6a8ff;">Chat</span></span></td></tr>
          <tr><td style="padding:0 0 12px 0;color:#ffffff;font-size:24px;font-weight:800;line-height:1.25;">Dein Sicherheitscode</td></tr>
          <tr><td style="padding:0 0 20px 0;color:#cfc8ea;font-size:15px;line-height:1.65;">Ein Mitarbeiter (${safeStaff}) möchte Aktionen an deinem Konto durchführen. Bitte bestätige das mit diesem Code. Der Code ist 10 Minuten gültig.</td></tr>
          <tr><td align="center" style="padding:6px 0 22px 0;">
            <div style="display:inline-block;background-color:#0b0716;border:1px solid #3a2f66;border-radius:14px;padding:16px 26px;color:#ffffff;font-size:30px;font-weight:800;letter-spacing:8px;font-family:'Courier New',Courier,monospace;">${code}</div>
          </td></tr>
          <tr><td style="padding:0 0 12px 0;color:#b9b2d9;font-size:14px;line-height:1.6;">Gib diesen Code nur an den StarYak-Support weiter, wenn du die Aktion selbst angefordert hast.</td></tr>
          <tr><td style="padding:18px 0 0 0;color:#8f87b3;font-size:12px;line-height:1.6;">Du hast keine Aktion angefordert? Dann ignoriere diese E-Mail und gib den Code nicht weiter.</td></tr>
          <tr><td style="padding:24px 0 0 0;border-top:1px solid #2d2452;color:#8f87b3;font-size:12px;line-height:1.6;">StarYak Studios Entwicklungen · www.staryak.chat<br />Diese E-Mail wurde automatisch versendet. Bitte antworte nicht darauf.</td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { error: 'Methode nicht erlaubt.' });

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
  const resendKey = (Deno.env.get('RESEND_API_KEY') || '').trim();
  if (!supabaseUrl || !serviceKey || !resendKey) {
    return json(503, { error: 'E-Mail-Versand ist auf dem Server nicht vollständig konfiguriert.' });
  }

  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return json(401, { error: 'Bitte melde dich zuerst an.' });
  }

  let sessionId = '';
  try {
    const body = (await req.json()) as { sessionId?: string };
    sessionId = String(body?.sessionId || '').trim();
  } catch {
    return json(400, { error: 'Ungültige Anfrage.' });
  }
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) {
    return json(400, { error: 'Support-Sitzung fehlt.' });
  }

  try {
    // Aufrufer über Supabase Auth prüfen.
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: authHeader },
    });
    if (!userRes.ok) return json(401, { error: 'Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.' });
    const user = (await userRes.json()) as { id?: string };
    if (!user?.id) return json(401, { error: 'Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.' });

    const serviceHeaders = {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
    };

    // OTP nur für aktive Support-Sitzung dieses Mitarbeiters erzeugen.
    const rpcRes = await fetch(`${supabaseUrl}/rest/v1/rpc/sy_support_otp_issue`, {
      method: 'POST',
      headers: serviceHeaders,
      body: JSON.stringify({ p_session_id: sessionId, p_staff_id: user.id }),
    });
    const rpcText = await rpcRes.text();
    if (!rpcRes.ok) {
      let message = 'Sicherheitscode konnte nicht erstellt werden.';
      try {
        const parsed = JSON.parse(rpcText) as { message?: string };
        if (parsed.message) message = parsed.message;
      } catch {
        // ignore
      }
      return json(400, { error: message });
    }
    const issued = JSON.parse(rpcText) as { code?: string; email?: string; expires_at?: string };
    if (!issued.code || !issued.email) {
      return json(500, { error: 'Sicherheitscode konnte nicht erstellt werden.' });
    }

    const staffRes = await fetch(
      `${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=display_name,username`,
      { headers: serviceHeaders }
    );
    let staffLabel = 'Support';
    try {
      const rows = (await staffRes.json()) as Array<{ display_name?: string; username?: string }>;
      const row = rows?.[0];
      staffLabel = row?.display_name || (row?.username ? `@${row.username}` : 'Support');
    } catch {
      // ignore
    }

    const mailRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: 'StarYak Chat <noreply@staryak.chat>',
        to: [issued.email],
        subject: 'Dein Sicherheitscode für den StarYak-Support',
        html: otpMail(issued.code, staffLabel),
      }),
    });
    if (!mailRes.ok) {
      return json(502, { error: 'Die E-Mail mit dem Code konnte nicht gesendet werden.' });
    }

    return json(200, {
      ok: true,
      sentTo: issued.email,
      expiresAt: issued.expires_at || null,
    });
  } catch {
    return json(500, { error: 'Sicherheitscode konnte nicht gesendet werden.' });
  }
});
