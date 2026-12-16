import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  handleSendParentalOtp,
  handleVerifyParentalOtp,
} from './server/parentalService';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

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
    res.json({ ok: true });
  });

  app.post('/api/parental/send-otp', async (req, res) => {
    await handleSendParentalOtp(req, res);
  });

  app.post('/api/parental/verify-otp', async (req, res) => {
    await handleVerifyParentalOtp(req, res);
  });

  app.get('/api/yaki/status', (_req, res) => {
    const ai = getGeminiClient();
    res.json({ connected: Boolean(ai) });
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
