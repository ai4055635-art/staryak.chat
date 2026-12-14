import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

// In-memory OTP store for real 3-step registration verification
const otpStore = new Map<string, { code: string; expiresAt: number }>();

function getResendConfig(): { apiKey: string | null; fromEmail: string } {
  const rawKey = process.env.RESEND_API_KEY?.trim();
  const apiKey = rawKey && rawKey !== 'MY_RESEND_API_KEY' ? rawKey : null;
  const rawFrom = process.env.RESEND_FROM_EMAIL?.trim();
  const fromEmail =
    rawFrom && rawFrom !== 'MY_RESEND_FROM_EMAIL'
      ? rawFrom
      : 'StarYak Chat <onboarding@resend.dev>';
  return { apiKey, fromEmail };
}

function extractEmailDomain(address: string): string {
  const match = address.match(/<([^>]+)>/);
  const emailOnly = (match ? match[1] : address).trim();
  const atIndex = emailOnly.lastIndexOf('@');
  return atIndex >= 0 ? emailOnly.slice(atIndex + 1).toLowerCase() : '';
}

async function verifyResendConnection(): Promise<{
  connected: boolean;
  reachable: boolean;
  fromEmail: string;
  domainVerified: boolean;
  error?: string;
}> {
  const { apiKey, fromEmail } = getResendConfig();
  if (!apiKey) {
    return {
      connected: false,
      reachable: false,
      fromEmail,
      domainVerified: false,
      error: 'RESEND_API_KEY ist nicht hinterlegt.',
    };
  }

  try {
    const res = await fetch('https://api.resend.com/domains', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { message?: string };
      return {
        connected: false,
        reachable: res.status < 500,
        fromEmail,
        domainVerified: false,
        error: errBody.message || `Resend API antwortete mit HTTP ${res.status}`,
      };
    }

    const payload = (await res.json().catch(() => ({}))) as {
      data?: Array<{ name?: string; status?: string }>;
    };
    const senderDomain = extractEmailDomain(fromEmail);
    const isResendSandbox = senderDomain === 'resend.dev';
    const matchedDomain = payload.data?.find(
      (d) => d.name?.toLowerCase() === senderDomain
    );
    const domainVerified = isResendSandbox
      ? true
      : matchedDomain?.status === 'verified';

    return {
      connected: true,
      reachable: true,
      fromEmail,
      domainVerified,
    };
  } catch (err) {
    return {
      connected: true,
      reachable: false,
      fromEmail,
      domainVerified: false,
      error: err instanceof Error ? err.message : 'Mail-Server vorübergehend nicht erreichbar.',
    };
  }
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

async function sendResendEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
}): Promise<{ id: string }> {
  const { apiKey, fromEmail } = getResendConfig();
  if (!apiKey) {
    throw new Error(
      'Resend ist noch nicht konfiguriert. Bitte hinterlege RESEND_API_KEY in den Server-Secrets.'
    );
  }

  const requestBody = JSON.stringify({
    from: fromEmail,
    to: [params.to.trim()],
    subject: params.subject,
    html: params.html,
    text: params.text,
    ...(params.replyTo && isValidEmail(params.replyTo)
      ? { reply_to: params.replyTo.trim() }
      : {}),
  });

  let lastError: Error | null = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: requestBody,
        signal: AbortSignal.timeout(12000),
      });

      const data = (await response.json().catch(() => ({}))) as {
        id?: string;
        message?: string;
        error?: { message?: string } | string;
      };

      if (response.ok && data.id) {
        return { id: data.id };
      }

      const detail =
        data.message ||
        (typeof data.error === 'string' ? data.error : data.error?.message) ||
        `HTTP ${response.status}`;

      // Retry once on transient Resend 5xx/rate-limit errors
      if ((response.status >= 500 || response.status === 429) && attempt === 0) {
        await new Promise((r) => setTimeout(r, 450));
        continue;
      }

      throw new Error(`Resend-Versand fehlgeschlagen: ${detail}`);
    } catch (err) {
      lastError = err instanceof Error ? err : new Error('Unbekannter Fehler beim Mail-Versand');
      if (attempt === 0 && !lastError.message.startsWith('Resend-Versand fehlgeschlagen:')) {
        await new Promise((r) => setTimeout(r, 450));
        continue;
      }
      throw lastError;
    }
  }

  throw lastError || new Error('Resend-Versand fehlgeschlagen.');
}

function buildStarYakEmailHtml(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="de">
  <body style="margin:0;padding:24px;background-color:#0B0E17;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#E2E8F0;">
    <table width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;margin:0 auto;background-color:#131726;border:1px solid rgba(255,255,255,0.12);border-radius:20px;overflow:hidden;">
      <tr>
        <td style="padding:24px 28px;border-bottom:1px solid rgba(255,255,255,0.08);">
          <div style="font-size:20px;font-weight:800;letter-spacing:-0.02em;color:#FFFFFF;">
            Star<span style="color:#8B9BFF;">Yak</span> Chat
          </div>
          <div style="font-size:13px;color:#FBBF24;margin-top:4px;">${escapeHtml(title)}</div>
        </td>
      </tr>
      <tr>
        <td style="padding:26px 28px;font-size:15px;line-height:1.6;color:#E2E8F0;">
          ${bodyHtml}
        </td>
      </tr>
      <tr>
        <td style="padding:16px 28px;background-color:#0E1220;font-size:12px;color:#64748B;">
          Gesendet über StarYak Chat · Sicher &amp; ohne Werbung
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    const { apiKey } = getResendConfig();
    res.json({ ok: true, emailConfigured: Boolean(apiKey) });
  });

  app.get('/api/yaki/status', (_req, res) => {
    const ai = getGeminiClient();
    res.json({ connected: Boolean(ai) });
  });

  app.get('/api/email/status', async (req, res) => {
    const verify = req.query.verify === '1' || req.query.verify === 'true';
    if (verify) {
      const live = await verifyResendConnection();
      res.json(live);
      return;
    }
    const { apiKey, fromEmail } = getResendConfig();
    res.json({
      connected: Boolean(apiKey),
      reachable: Boolean(apiKey),
      fromEmail,
    });
  });

  app.post('/api/email/reconnect', async (_req, res) => {
    const live = await verifyResendConnection();
    res.status(live.connected && live.reachable ? 200 : 503).json(live);
  });

  // Real 6-digit email OTP request & verification via Resend
  app.post('/api/auth/request-code', async (req, res) => {
    const { contact } = req.body as { contact?: string };
    const raw = contact?.trim() || '';
    const normalized = raw.toLowerCase();
    if (!normalized || !isValidEmail(raw)) {
      res.status(400).json({ error: 'Bitte gib eine gültige E-Mail-Adresse ein.' });
      return;
    }

    const { apiKey } = getResendConfig();
    if (!apiKey) {
      res.status(503).json({
        error:
          'Resend ist noch nicht konfiguriert (RESEND_API_KEY fehlt in den Server-Secrets).',
      });
      return;
    }

    const code = String(Math.floor(100000 + Math.random() * 900000));
    otpStore.set(normalized, {
      code,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });

    try {
      await sendResendEmail({
        to: raw,
        subject: `Dein StarYak Bestätigungscode: ${code}`,
        text: `Dein StarYak Chat Bestätigungscode lautet: ${code}\n\nDer Code ist 10 Minuten gültig.`,
        html: buildStarYakEmailHtml(
          'Bestätigungscode für dein Konto',
          `<p style="margin:0 0 16px;">Gib diesen 6-stelligen Code in StarYak Chat ein, um deine E-Mail-Adresse zu bestätigen:</p>
           <div style="background:#0B0E17;border:1px solid rgba(139,155,255,0.35);border-radius:14px;padding:16px;text-align:center;font-family:monospace;font-size:28px;font-weight:700;letter-spacing:8px;color:#FBBF24;margin-bottom:16px;">
             ${code}
           </div>
           <p style="margin:0;font-size:13px;color:#94A3B8;">Der Code ist 10 Minuten gültig. Wenn du diese Anfrage nicht gestellt hast, kannst du diese E-Mail ignorieren.</p>`
        ),
      });

      res.json({
        sent: true,
        delivery: 'resend',
        expiresInSeconds: 600,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'E-Mail-Versand fehlgeschlagen.';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/auth/verify-code', (req, res) => {
    const { contact, code } = req.body as { contact?: string; code?: string };
    const normalized = contact?.trim().toLowerCase();
    const cleanedCode = code?.replace(/\s+/g, '');

    if (!normalized || !cleanedCode) {
      res.status(400).json({ error: 'Kontakt und Bestätigungscode sind erforderlich.' });
      return;
    }

    const record = otpStore.get(normalized);
    if (!record) {
      res.status(400).json({ error: 'Kein aktiver Code gefunden. Bitte fordere einen neuen Code an.' });
      return;
    }
    if (Date.now() > record.expiresAt) {
      otpStore.delete(normalized);
      res.status(400).json({ error: 'Der Bestätigungscode ist abgelaufen. Bitte fordere einen neuen Code an.' });
      return;
    }
    if (record.code !== cleanedCode) {
      res.status(401).json({ error: 'Der eingegebene Bestätigungscode ist nicht korrekt.' });
      return;
    }

    otpStore.delete(normalized);
    res.json({ verified: true });
  });

  // Send friend invite via Resend
  app.post('/api/email/invite', async (req, res) => {
    const { toEmail, senderName, senderEmail, inviteUrl } = req.body as {
      toEmail?: string;
      senderName?: string;
      senderEmail?: string;
      inviteUrl?: string;
    };

    if (!toEmail || !isValidEmail(toEmail)) {
      res.status(400).json({ error: 'Bitte gib eine gültige Empfänger-E-Mail-Adresse ein.' });
      return;
    }

    const safeName = senderName?.trim() || 'Jemand';
    const link = inviteUrl?.trim() || process.env.APP_URL || '';

    try {
      const result = await sendResendEmail({
        to: toEmail,
        subject: `${safeName} lädt dich zu StarYak Chat ein`,
        replyTo: senderEmail,
        text: `${safeName} möchte mit dir auf StarYak Chat schreiben.\n\nChat öffnen: ${link}`,
        html: buildStarYakEmailHtml(
          'Einladung zu StarYak Chat',
          `<p style="margin:0 0 14px;"><strong>${escapeHtml(safeName)}</strong> möchte direkt mit dir auf <strong>StarYak Chat</strong> schreiben.</p>
           ${
             link
               ? `<p style="margin:20px 0;"><a href="${escapeHtml(
                   link
                 )}" style="display:inline-block;padding:12px 24px;border-radius:999px;background:linear-gradient(90deg,#6366F1,#A855F7);color:#FFFFFF;font-weight:600;text-decoration:none;">Chat jetzt öffnen</a></p>`
               : ''
           }
           <p style="margin:0;font-size:13px;color:#94A3B8;">Umfragen, Termine, geteilte Ausgaben und KI-Hilfe – einfach &amp; privat.</p>`
        ),
      });
      res.json({ sent: true, id: result.id });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Einladung konnte nicht gesendet werden.';
      res.status(502).json({ error: message });
    }
  });

  // Send custom chat message, event card, or summary via Resend
  app.post('/api/email/send', async (req, res) => {
    const { toEmail, subject, bodyText, senderName, senderEmail, eventDetails } = req.body as {
      toEmail?: string;
      subject?: string;
      bodyText?: string;
      senderName?: string;
      senderEmail?: string;
      eventDetails?: { title?: string; dateDisplay?: string; location?: string };
    };

    if (!toEmail || !isValidEmail(toEmail)) {
      res.status(400).json({ error: 'Bitte gib eine gültige Empfänger-E-Mail-Adresse ein.' });
      return;
    }
    if (!bodyText?.trim() && !eventDetails?.title) {
      res.status(400).json({ error: 'Bitte gib einen Nachrichtentext ein.' });
      return;
    }

    const safeSender = senderName?.trim() || 'StarYak Nutzer';
    const mailSubject = subject?.trim() || `Nachricht von ${safeSender} über StarYak Chat`;

    const eventBlock = eventDetails?.title
      ? `<div style="background:#0B0E17;border:1px solid rgba(139,155,255,0.3);border-radius:14px;padding:14px 16px;margin:14px 0;">
           <div style="font-weight:700;color:#FFFFFF;margin-bottom:6px;">📅 ${escapeHtml(eventDetails.title)}</div>
           ${
             eventDetails.dateDisplay
               ? `<div style="font-size:13px;color:#CBD5E1;">🕒 ${escapeHtml(eventDetails.dateDisplay)}</div>`
               : ''
           }
           ${
             eventDetails.location
               ? `<div style="font-size:13px;color:#CBD5E1;margin-top:2px;">📍 ${escapeHtml(eventDetails.location)}</div>`
               : ''
           }
         </div>`
      : '';

    const formattedBody = bodyText?.trim()
      ? `<p style="margin:0 0 12px;white-space:pre-line;">${escapeHtml(bodyText.trim())}</p>`
      : '';

    try {
      const result = await sendResendEmail({
        to: toEmail,
        subject: mailSubject,
        replyTo: senderEmail,
        text: `${safeSender} schreibt über StarYak Chat:\n\n${bodyText || ''}${
          eventDetails?.title
            ? `\n\nTermin: ${eventDetails.title}\nWann: ${eventDetails.dateDisplay || ''}\nOrt: ${
                eventDetails.location || ''
              }`
            : ''
        }`,
        html: buildStarYakEmailHtml(
          `Nachricht von ${safeSender}`,
          `${formattedBody}${eventBlock}`
        ),
      });
      res.json({ sent: true, id: result.id });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'E-Mail konnte nicht gesendet werden.';
      res.status(502).json({ error: message });
    }
  });

  // Real Gemini chat assistant (Yaki)
  app.post('/api/yaki/chat', async (req, res) => {
    const { prompt, history = [] } = req.body as {
      prompt?: string;
      history?: Array<{ role: 'user' | 'assistant'; text: string }>;
    };

    if (!prompt || typeof prompt !== 'string') {
      res.status(400).json({ error: 'Bitte gib eine Nachricht für Yaki ein.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Der KI-Dienst ist derzeit nicht konfiguriert. Bitte hinterlege GEMINI_API_KEY in den Secrets.',
      });
      return;
    }

    try {
      const conversationContext = history
        .slice(-8)
        .map((m) => `${m.role === 'user' ? 'Nutzer' : 'Yaki'}: ${m.text}`)
        .join('\n');

      const fullPrompt = conversationContext
        ? `${conversationContext}\nNutzer: ${prompt}`
        : prompt;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: fullPrompt,
        config: {
          systemInstruction:
            'Du bist Yaki, der freundliche, hilfsbereite KI-Assistent im StarYak Chat Messenger. Antworte immer auf Deutsch (außer der Nutzer bittet um eine Übersetzung oder eine andere Sprache), klar, alltagstauglich, herzlich und kompakt ohne unnötiges Fachchinesisch.',
        },
      });

      res.json({
        text: response.text?.trim() || 'Ich konnte gerade keine Antwort formulieren.',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unbekannter Fehler';
      res.status(502).json({
        error: `Yaki konnte den KI-Dienst gerade nicht erreichen (${message}).`,
      });
    }
  });

  // Real Gemini group chat summarization
  app.post('/api/yaki/summarize', async (req, res) => {
    const { chatName, messages } = req.body as {
      chatName?: string;
      messages?: Array<{ sender: string; text: string; time: string }>;
    };

    if (!Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: 'Keine Nachrichten zum Zusammenfassen vorhanden.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Der KI-Dienst ist derzeit nicht konfiguriert.',
      });
      return;
    }

    try {
      const transcript = messages
        .slice(-30)
        .map((m) => `[${m.time}] ${m.sender}: ${m.text}`)
        .join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Fasse diesen Chatverlauf aus "${chatName || 'Gruppe'}" kurz und übersichtlich in 3–4 Stichpunkten auf Deutsch zusammen (Was wurde besprochen, offene Fragen, Termine/Ausgaben):\n\n${transcript}`,
        config: {
          systemInstruction:
            'Du fasst Messenger-Chats präzise auf Deutsch in wenigen klaren Stichpunkten zusammen.',
        },
      });

      res.json({
        summary: response.text?.trim() || 'Keine Zusammenfassung verfügbar.',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unbekannter Fehler';
      res.status(502).json({ error: `Zusammenfassung fehlgeschlagen: ${message}` });
    }
  });

  // Real Gemini inline message translation
  app.post('/api/yaki/translate', async (req, res) => {
    const { text, targetLanguage = 'Deutsch' } = req.body as {
      text?: string;
      targetLanguage?: string;
    };

    if (!text) {
      res.status(400).json({ error: 'Kein Text zum Übersetzen übergeben.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Der KI-Dienst ist derzeit nicht konfiguriert.',
      });
      return;
    }

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Übersetze den folgenden Messenger-Text natürlich ins ${targetLanguage}. Gib nur die reine Übersetzung aus:\n\n${text}`,
      });

      res.json({
        translatedText: response.text?.trim() || text,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unbekannter Fehler';
      res.status(502).json({ error: `Übersetzung fehlgeschlagen: ${message}` });
    }
  });

  // Real Gemini audio transcription for recorded voice messages
  app.post('/api/yaki/transcribe', async (req, res) => {
    const { audioBase64, mimeType = 'audio/webm' } = req.body as {
      audioBase64?: string;
      mimeType?: string;
    };

    if (!audioBase64) {
      res.status(400).json({ error: 'Keine Audiodaten übermittelt.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Transkriptionsdienst nicht konfiguriert.' });
      return;
    }

    try {
      const cleanMime = mimeType.split(';')[0].trim() || 'audio/webm';
      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: cleanMime,
                data: audioBase64,
              },
            },
            { text: 'Transkribiere diese Sprachnachricht wortgetreu auf Deutsch.' },
          ],
        },
      });

      res.json({
        transcript: response.text?.trim() || 'Keine Sprache erkannt.',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unbekannter Fehler';
      res.status(502).json({ error: `Transkription fehlgeschlagen: ${message}` });
    }
  });

  if (!isProd) {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: null,
      },
      appType: 'spa',
    });

    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (result?.code) {
          const patched = result.code.replace(
            'await wsTransport.connect(handlers);',
            'return;'
          );
          res.setHeader('Content-Type', 'application/javascript');
          res.send(patched);
          return;
        }
      } catch {
        // fallback to default vite middleware
      }
      next();
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StarYak Chat Server läuft auf Port ${PORT}`);
  });
}

startServer();
