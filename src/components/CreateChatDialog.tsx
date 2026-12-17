import React, { useEffect, useState } from 'react';
import { Loader2, Lock, X } from 'lucide-react';
import { Alert } from './StateViews';

interface CreateChatDialogProps {
  open: boolean;
  onClose: () => void;
  onStartDirect: (username: string) => Promise<string>;
  onCreateGroup: (title: string, usernames: string[]) => Promise<string>;
  onCreated: (chatId: string) => void;
}

type Mode = 'direct' | 'group';

const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

export const CreateChatDialog: React.FC<CreateChatDialogProps> = ({
  open,
  onClose,
  onStartDirect,
  onCreateGroup,
  onCreated,
}) => {
  const [mode, setMode] = useState<Mode>('direct');
  const [username, setUsername] = useState('');
  const [title, setTitle] = useState('');
  const [members, setMembers] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setMode('direct');
      setUsername('');
      setTitle('');
      setMembers('');
      setError(null);
      setBusy(false);
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === 'direct') {
        const clean = username.trim().toLowerCase();
        if (!USERNAME_PATTERN.test(clean)) {
          setError('Bitte gib einen gültigen Benutzernamen ein (3–20 Zeichen: Kleinbuchstaben, Zahlen, _).');
          return;
        }
        const chatId = await onStartDirect(clean);
        onCreated(chatId);
        onClose();
      } else {
        if (!title.trim()) {
          setError('Bitte gib einen Namen für die Gruppe ein.');
          return;
        }
        const names = Array.from(
          new Set(
            members
              .split(/[\s,;]+/)
              .map((value) => value.trim().replace(/^@/, '').toLowerCase())
              .filter(Boolean)
          )
        );
        if (names.length === 0) {
          setError('Füge mindestens eine Person über ihren Benutzernamen hinzu.');
          return;
        }
        if (names.length > 50) {
          setError('Eine Gruppe kann hier maximal 50 Personen auf einmal hinzufügen.');
          return;
        }
        const invalid = names.find((value) => !USERNAME_PATTERN.test(value));
        if (invalid) {
          setError(`Ungültiger Benutzername: ${invalid} (3–20 Zeichen: Kleinbuchstaben, Zahlen, _).`);
          return;
        }
        const chatId = await onCreateGroup(title.trim(), names);
        onCreated(chatId);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chat konnte nicht erstellt werden.');
    } finally {
      setBusy(false);
    }
  };

  const tabClass = (active: boolean) =>
    `sy-tap flex-1 rounded-full px-3 py-2 text-xs font-bold transition-colors ${
      active
        ? 'bg-brand text-white shadow-[0_8px_20px_rgba(106,90,249,0.35)]'
        : 'text-mist hover:text-snow'
    }`;

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 p-4 backdrop-blur-sm sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="Neuen privaten Chat erstellen"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="sse-card sy-safe-bottom w-full max-w-md p-5 sm:p-6"
        style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold text-snow">Neuer privater Chat</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="sse-icon-btn"
            aria-label="Dialog schließen"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mb-4 flex rounded-full border border-line bg-night-2 p-1" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'direct'}
            onClick={() => {
              setMode('direct');
              setError(null);
            }}
            className={tabClass(mode === 'direct')}
          >
            Direktchat
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'group'}
            onClick={() => {
              setMode('group');
              setError(null);
            }}
            className={tabClass(mode === 'group')}
          >
            Gruppe
          </button>
        </div>

        <p className="mb-4 flex items-start gap-2 text-sm leading-relaxed text-mist">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-brand-soft" />
          Chats sind privat. Nur Mitglieder sehen Nachrichten. Personen findest du nur über ihren
          genauen Benutzernamen.
        </p>

        <div className="flex flex-col gap-3">
          {mode === 'direct' ? (
            <div>
              <label className="sse-input-label" htmlFor="new-chat-username">
                Benutzername
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-brand-soft">
                  @
                </span>
                <input
                  id="new-chat-username"
                  value={username}
                  onChange={(event) =>
                    setUsername(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
                  }
                  className="sse-input pl-8"
                  placeholder="benutzername"
                  maxLength={20}
                  autoFocus
                  disabled={busy}
                />
              </div>
            </div>
          ) : (
            <>
              <div>
                <label className="sse-input-label" htmlFor="new-group-title">
                  Gruppenname
                </label>
                <input
                  id="new-group-title"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  className="sse-input"
                  placeholder="z. B. Gaming Crew"
                  maxLength={60}
                  autoFocus
                  disabled={busy}
                />
              </div>
              <div>
                <label className="sse-input-label" htmlFor="new-group-members">
                  Mitglieder (Benutzernamen, mit Komma getrennt)
                </label>
                <textarea
                  id="new-group-members"
                  value={members}
                  onChange={(event) => setMembers(event.target.value)}
                  className="sse-input resize-none"
                  placeholder="z. B. max_gamer, lena_99"
                  rows={3}
                  maxLength={1200}
                  disabled={busy}
                />
              </div>
            </>
          )}
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className="mt-1 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="sse-btn-secondary sy-tap"
            >
              Abbrechen
            </button>
            <button type="submit" disabled={busy} className="sse-btn-primary sy-tap">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Chat erstellen
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
