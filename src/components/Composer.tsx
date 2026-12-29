import React, { useEffect, useRef, useState } from 'react';
import { Send, Smile } from 'lucide-react';
import { usePersistentString } from '../hooks/usePersistentString';
import { draftKey } from '../lib/safeStorage';
import { MESSAGE_MAX, sanitizeMessageBody } from '../lib/validation';

const EMOJIS = [
  '😀', '😂', '🤣', '😊', '😍', '😘', '😎', '🤔', '😅', '😉',
  '😢', '😭', '😡', '😴', '🥳', '🤯', '🙄', '😇', '🤗', '🫡',
  '👍', '👎', '👏', '🙏', '💪', '👋', '🤝', '✌️', '👀', '🔥',
  '❤️', '💜', '💔', '✨', '⭐', '🎉', '🎮', '🎧', '☕', '✅',
];


interface ComposerProps {
  chatId: string;
  chatName: string;
  online: boolean;
  mobile: boolean;
  onSend: (text: string) => void;
}

/** Wird mit key={chatId} eingebunden, damit jeder Chat seinen eigenen Entwurf behält. */
export const Composer: React.FC<ComposerProps> = ({ chatId, chatName, online, mobile, onSend }) => {
  const [draft, setDraft] = usePersistentString(draftKey('chat', chatId));
  const [showEmojis, setShowEmojis] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const pickerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 140)}px`;
  }, [draft]);

  useEffect(() => {
    if (!mobile) inputRef.current?.focus();
  }, [mobile]);

  useEffect(() => {
    if (!showEmojis) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') return;
      if (event.target instanceof Node && event.type === 'pointerdown' && pickerRef.current?.contains(event.target)) return;
      setShowEmojis(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [showEmojis]);

  const submit = () => {
    const text = sanitizeMessageBody(draft);
    if (!text || !online) return;
    onSend(text);
    setDraft('');
    inputRef.current?.focus();
  };

  const insertEmoji = (emoji: string) => {
    const input = inputRef.current;
    const start = input?.selectionStart ?? draft.length;
    const end = input?.selectionEnd ?? draft.length;
    const next = draft.slice(0, start) + emoji + draft.slice(end);
    if (next.length > MESSAGE_MAX) return;
    setDraft(next);
    window.requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  };

  const remaining = MESSAGE_MAX - draft.length;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="relative flex items-end gap-2"
    >
      <div className="relative flex min-w-0 flex-1 items-end rounded-3xl border border-line bg-night/70 transition-colors focus-within:border-brand focus-within:shadow-[0_0_0_3px_rgba(106,90,249,0.2)]">
        <div ref={pickerRef} className="shrink-0">
          <button
            type="button"
            onClick={() => setShowEmojis((value) => !value)}
            className="sse-icon-btn sy-tap m-0.5"
            aria-label="Emoji auswählen"
            aria-expanded={showEmojis}
          >
            <Smile className="h-5 w-5" />
          </button>
          {showEmojis ? (
            <div className="sy-pop absolute bottom-full left-0 z-20 mb-2 grid w-[min(20rem,calc(100vw-2rem))] grid-cols-8 gap-0.5 rounded-2xl border border-line-strong bg-panel p-2 shadow-[0_18px_50px_rgba(3,2,10,0.75)]">
              {EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => insertEmoji(emoji)}
                  className="sy-tap grid h-9 place-items-center rounded-xl text-xl hover:bg-panel-2"
                  aria-label={`Emoji ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <textarea
          ref={inputRef}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            // Am Handy macht Enter eine neue Zeile, am PC wird gesendet.
            if (mobile || event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            submit();
          }}
          placeholder={online ? 'Nachricht schreiben' : 'Offline – warte auf Verbindung'}
          rows={1}
          dir="auto"
          maxLength={MESSAGE_MAX}
          aria-label={`Nachricht an ${chatName}`}
          className="sse-scroll max-h-[140px] min-h-[48px] min-w-0 flex-1 resize-none bg-transparent py-3 pr-4 leading-snug text-snow outline-none placeholder:text-mist/60"
        />
        {remaining < 200 ? (
          <span className="pointer-events-none absolute -top-6 right-2 text-xs font-semibold text-warn">
            Noch {remaining} Zeichen
          </span>
        ) : null}
      </div>
      <button
        type="submit"
        disabled={!sanitizeMessageBody(draft) || !online}
        className="sse-btn-primary sse-btn-square sy-tap"
        aria-label="Nachricht senden"
      >
        <Send className="h-5 w-5" />
      </button>
    </form>
  );
};
