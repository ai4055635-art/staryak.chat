import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Sparkles, Send, Copy, Check, Trash2, AlertCircle } from 'lucide-react';
import { YakiMessage } from '../types';
import { formatTimeNow } from '../utils/staryakUtils';

interface YakiViewProps {
  messages: YakiMessage[];
  onBack: () => void;
  onAddMessage: (msg: YakiMessage) => void;
  onClearHistory: () => void;
}

const SUGGESTION_PROMPTS = [
  'Formuliere eine nette Absage für Samstag',
  'Übersetze „Guten Appetit“ ins Spanische',
  'Hilf mir bei der Planung für ein gemeinsames Abendessen',
];

export const YakiView: React.FC<YakiViewProps> = ({
  messages,
  onBack,
  onAddMessage,
  onClearHistory,
}) => {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, loading]);

  const sendPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || loading) return;

    const userMsg: YakiMessage = {
      id: `yaki-u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      time: formatTimeNow(),
    };
    onAddMessage(userMsg);
    setInput('');
    setErrorMsg(null);
    setLoading(true);

    try {
      const res = await fetch('/api/yaki/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: trimmed,
          history: messages.slice(-8).map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        text?: string;
        error?: string;
      };

      if (!res.ok || data.error || !data.text) {
        setErrorMsg(
          data.error ||
            `Yaki konnte leider keine Antwort liefern${!res.ok ? ` (Status ${res.status})` : ''}.`
        );
      } else {
        onAddMessage({
          id: `yaki-a-${Date.now()}`,
          role: 'assistant',
          text: data.text,
          time: formatTimeNow(),
        });
      }
    } catch {
      setErrorMsg('Verbindung zum KI-Dienst fehlgeschlagen. Bitte versuche es erneut.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendPrompt(input);
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="flex-1 h-full flex flex-col bg-[#0B0E17] relative overflow-hidden">
      <header className="px-4 py-3.5 border-b border-white/8 bg-[#0B0E17]/95 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Zurück"
            className="w-9 h-9 -ml-1 rounded-full flex items-center justify-center text-slate-300 hover:bg-white/8 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <Sparkles className="w-5 h-5 text-[#FBBF24] shrink-0" />
          <h2 className="font-display font-semibold text-base text-white truncate">
            Yaki – dein KI-Assistent
          </h2>
        </div>

        {messages.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            title="Verlauf leeren"
            className="p-2 rounded-full text-slate-400 hover:text-white hover:bg-white/8 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </header>

      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 flex flex-col">
        {messages.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center max-w-md mx-auto">
            <p className="text-slate-300/85 text-sm sm:text-base leading-relaxed mb-6">
              Frag mich alles – z. B. „Formuliere eine nette Absage für Samstag“ oder „Übersetze ‚Guten Appetit‘ ins Spanische“.
            </p>

            <div className="flex flex-wrap justify-center gap-2">
              {SUGGESTION_PROMPTS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => sendPrompt(sample)}
                  className="px-3.5 py-2 rounded-2xl bg-[#131726] hover:bg-[#1A2036] border border-white/10 text-xs text-slate-200 transition-colors cursor-pointer text-left"
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-4 max-w-2xl w-full mx-auto">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${
                    msg.role === 'user'
                      ? 'bg-gradient-to-br from-[#6366F1] to-[#7C3AED] text-white'
                      : 'bg-[#131726] border border-white/10 text-slate-100'
                  }`}
                >
                  {msg.role === 'assistant' && (
                    <div className="flex items-center justify-between gap-4 mb-1.5">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#FBBF24]">
                        <Sparkles className="w-3 h-3" />
                        Yaki
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(msg.id, msg.text)}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-white cursor-pointer"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" />
                            <span>Kopiert</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Kopieren</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                  <p>{msg.text}</p>
                  <span className="block text-[10px] opacity-65 mt-1.5 text-right tabular-nums">
                    {msg.time}
                  </span>
                </div>
              </div>
            ))}

            {loading && (
              <div className="flex items-start">
                <div className="px-4 py-3 rounded-2xl bg-[#131726] border border-white/10 text-xs text-slate-300 flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-[#FBBF24] animate-spin" />
                  <span>Yaki denkt nach…</span>
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="px-4 py-3 rounded-2xl bg-rose-500/15 border border-rose-400/30 text-xs text-rose-200 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      <footer className="px-4 sm:px-8 py-4 border-t border-white/8 bg-[#0B0E17] shrink-0">
        <form
          onSubmit={handleSubmit}
          className="max-w-2xl mx-auto flex items-center gap-2.5"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Frag Yaki…"
            className="flex-1 px-4 py-3 rounded-full bg-[#131726] border border-white/12 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-[#8B9BFF]"
          />
          <button
            type="submit"
            disabled={!input.trim() || loading}
            aria-label="An Yaki senden"
            className="w-11 h-11 rounded-full bg-[#7C82F8] hover:bg-[#8B9BFF] disabled:opacity-50 text-[#0B0E17] flex items-center justify-center transition-colors cursor-pointer shrink-0 shadow-lg shadow-indigo-500/20"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </footer>
    </div>
  );
};
