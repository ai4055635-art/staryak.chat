import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'node:fs';
import { GoogleGenAI } from '@google/genai';
import {
  handleSendParentalOtp,
  handleVerifyParentalOtp,
  handleSendParentConsentLink,
  handleGetParentTokenInfo,
  handleRespondParentToken,
  handleCheckConsentStatus,
  handleCheckSmtpConfig,
  handleTestSmtpDelivery,
  handleTestExternalSmtpDelivery,
  handleSendAppEmail,
} from './server/parentalService.ts';
import { registerDiscordRoutes } from './server/discordService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

let sharedAi: GoogleGenAI | null = null;
let sharedAudioAi: GoogleGenAI | null = null;

function getApiKey(): string | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return apiKey;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = getApiKey();
  if (!apiKey) return null;
  if (!sharedAi) {
    sharedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedAi;
}

function getAudioGeminiClient(): GoogleGenAI | null {
  const apiKey = getApiKey();
  if (!apiKey) return null;
  if (!sharedAudioAi) {
    sharedAudioAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedAudioAi;
}

function isTransientGeminiError(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('502') ||
    msg.includes('504') ||
    msg.includes('429') ||
    msg.includes('high demand') ||
    msg.includes('unavailable') ||
    msg.includes('overloaded') ||
    msg.includes('timed out') ||
    msg.includes('timeout')
  );
}

async function createInteractionWithTimeout(
  ai: GoogleGenAI,
  params: Parameters<GoogleGenAI['interactions']['create']>[0] & { stream?: false },
  timeoutMs: number
) {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      ai.interactions.create({ ...params, stream: false }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Gemini request timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function runYakiTextInteraction(
  ai: GoogleGenAI,
  opts: { input: string; system_instruction?: string }
): Promise<string> {
  try {
    const primary = await createInteractionWithTimeout(
      ai,
      {
        model: 'gemini-4-hydrogen',
        input: opts.input,
        ...(opts.system_instruction ? { system_instruction: opts.system_instruction } : {}),
        generation_config: { thinking_level: 'low' },
        store: false,
        stream: false,
      },
      6500
    );
    return primary.output_text?.trim() || '';
  } catch (primaryErr) {
    if (!isTransientGeminiError(primaryErr)) {
      throw primaryErr;
    }
    const fallback = await createInteractionWithTimeout(
      ai,
      {
        model: 'gemini-3.5-flash-lite',
        input: opts.input,
        ...(opts.system_instruction ? { system_instruction: opts.system_instruction } : {}),
        store: false,
        stream: false,
      },
      12000
    );
    return fallback.output_text?.trim() || '';
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '15mb' }));
  app.use(cookieParser());

  registerDiscordRoutes(app);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/parental/smtp-status', async (req, res, next) => {
    try {
      await handleCheckSmtpConfig(req, res);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/parental/smtp-test', async (req, res, next) => {
    try {
      await handleTestSmtpDelivery(req, res);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/parental/smtp-test-external', async (req, res, next) => {
    try {
      await handleTestExternalSmtpDelivery(req, res);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/mail/send', async (req, res, next) => {
    try {
      await handleSendAppEmail(req, res);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/parental/send-otp', async (req, res, next) => {
    try {
      await handleSendParentalOtp(req, res);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/parental/verify-otp', async (req, res, next) => {
    try {
      await handleVerifyParentalOtp(req, res);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/parental/send-link', async (req, res, next) => {
    try {
      await handleSendParentConsentLink(req, res);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/parental/token-info', async (req, res, next) => {
    try {
      await handleGetParentTokenInfo(req, res);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/parental/respond-link', async (req, res, next) => {
    try {
      await handleRespondParentToken(req, res);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/parental/check-status', async (req, res, next) => {
    try {
      await handleCheckConsentStatus(req, res);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/yaki/status', (_req, res) => {
    const ai = getGeminiClient();
    res.json({ connected: Boolean(ai) });
  });

  // Real Gemini chat assistant (Yaki)
  app.post('/api/yaki/chat', async (req, res) => {
    const { prompt, history = [] } = (req.body || {}) as {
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
        error: 'Der KI-Dienst ist derzeit nicht konfiguriert.',
      });
      return;
    }

    try {
      const safeHistory = Array.isArray(history) ? history.slice(-8) : [];
      const conversationContext = safeHistory
        .map((m) => `${m.role === 'user' ? 'Nutzer' : 'Yaki'}: ${String(m.text || '')}`)
        .join('\n');

      const fullPrompt = conversationContext
        ? `${conversationContext}\nNutzer: ${prompt}`
        : prompt;

      const replyText = await runYakiTextInteraction(ai, {
        input: fullPrompt,
        system_instruction:
          'Du bist Yaki, der freundliche, hilfsbereite KI-Assistent im StarYak Chat Messenger. Antworte immer auf Deutsch (außer der Nutzer bittet um eine Übersetzung oder eine andere Sprache), klar, alltagstauglich, herzlich und kompakt ohne unnötiges Fachchinesisch.',
      });

      res.json({
        text: replyText || 'Ich konnte gerade keine Antwort formulieren.',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unbekannter Fehler';
      const status = isTransientGeminiError(err) ? 503 : 502;
      res.status(status).json({
        error: isTransientGeminiError(err)
          ? 'Der KI-Dienst ist aktuell stark ausgelastet. Bitte versuche es in ein paar Sekunden erneut.'
          : `Yaki konnte den KI-Dienst gerade nicht erreichen (${message}).`,
      });
    }
  });

  // Real Gemini group chat summarization
  app.post('/api/yaki/summarize', async (req, res) => {
    const { chatName, messages } = (req.body || {}) as {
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

      const summary = await runYakiTextInteraction(ai, {
        input: `Fasse diesen Chatverlauf aus "${chatName || 'Gruppe'}" kurz und übersichtlich in 3–4 Stichpunkten auf Deutsch zusammen (Was wurde besprochen, offene Fragen, Termine/Ausgaben):\n\n${transcript}`,
        system_instruction:
          'Du fasst Messenger-Chats präzise auf Deutsch in wenigen klaren Stichpunkten zusammen.',
      });

      res.json({
        summary: summary || 'Keine Zusammenfassung verfügbar.',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unbekannter Fehler';
      const status = isTransientGeminiError(err) ? 503 : 502;
      res.status(status).json({
        error: isTransientGeminiError(err)
          ? 'Der KI-Dienst ist aktuell stark ausgelastet. Bitte versuche es gleich erneut.'
          : `Zusammenfassung fehlgeschlagen: ${message}`,
      });
    }
  });

  // Real Gemini inline message translation
  app.post('/api/yaki/translate', async (req, res) => {
    const { text, targetLanguage = 'Deutsch' } = (req.body || {}) as {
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
      const translatedText = await runYakiTextInteraction(ai, {
        input: `Übersetze den folgenden Messenger-Text natürlich ins ${targetLanguage}. Gib nur die reine Übersetzung aus:\n\n${text}`,
      });

      res.json({
        translatedText: translatedText || text,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unbekannter Fehler';
      const status = isTransientGeminiError(err) ? 503 : 502;
      res.status(status).json({
        error: isTransientGeminiError(err)
          ? 'Übersetzungsdienst aktuell stark ausgelastet. Bitte versuche es gleich erneut.'
          : `Übersetzung fehlgeschlagen: ${message}`,
      });
    }
  });

  // Real Gemini audio transcription for recorded voice messages (v1beta required)
  app.post('/api/yaki/transcribe', async (req, res) => {
    const { audioBase64, mimeType = 'audio/webm' } = (req.body || {}) as {
      audioBase64?: string;
      mimeType?: string;
    };

    if (!audioBase64 || typeof audioBase64 !== 'string') {
      res.status(400).json({ error: 'Keine Audiodaten übermittelt.' });
      return;
    }

    const audioAi = getAudioGeminiClient();
    if (!audioAi) {
      res.status(503).json({ error: 'Transkriptionsdienst nicht konfiguriert.' });
      return;
    }

    try {
      const cleanMime = mimeType.split(';')[0].trim() || 'audio/webm';
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            data: audioBase64,
            mime_type: cleanMime,
          },
          {
            type: 'text',
            text: 'Transkribiere diese Sprachnachricht wortgetreu auf Deutsch.',
          },
        ],
        store: false,
      });

      res.json({
        transcript: interaction.output_text?.trim() || 'Keine Sprache erkannt.',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unbekannter Fehler';
      res.status(502).json({ error: `Transkription fehlgeschlagen: ${message}` });
    }
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API-Endpunkt nicht gefunden.' });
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
    const indexHtmlPath = path.join(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      if (fs.existsSync(indexHtmlPath)) {
        res.sendFile(indexHtmlPath);
      } else {
        res.status(404).send('Build-Ausgabe (dist/index.html) nicht gefunden.');
      }
    });
  }

  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (res.headersSent) return;
      const errObj = err as { type?: string; status?: number; message?: string };
      if (errObj?.type === 'entity.parse.failed' || errObj?.status === 400) {
        res.status(400).json({ error: 'Ungültiges JSON-Format in der Anfrage.' });
        return;
      }
      console.error('Unhandled Express server error:', err);
      res.status(500).json({ error: 'Interner Serverfehler. Bitte versuche es erneut.' });
    }
  );

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StarYak Chat Server läuft auf Port ${PORT}`);
  });
}

startServer();
