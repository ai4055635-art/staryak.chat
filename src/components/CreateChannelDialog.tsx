import React, { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import type { Channel } from '../types';
import { Alert } from './StateViews';

interface CreateChannelDialogProps {
  open: boolean;
  onClose: () => void;
  onCreate: (name: string, description: string) => Promise<Channel>;
}

export const CreateChannelDialog: React.FC<CreateChannelDialogProps> = ({
  open,
  onClose,
  onCreate,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName('');
      setDescription('');
      setError(null);
      setBusy(false);
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError('Bitte gib einen Namen für den Chat ein.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onCreate(name, description);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chat konnte nicht erstellt werden.');
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 p-4 backdrop-blur-sm sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="Neuen Chat erstellen"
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
          <h2 className="text-lg font-extrabold text-snow">Neuer Chat</h2>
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

        <p className="mb-4 text-sm leading-relaxed text-mist">
          Der Chat wird direkt in Supabase gespeichert und für alle angemeldeten Mitglieder sichtbar.
        </p>

        <div className="flex flex-col gap-3">
          <div>
            <label className="sse-input-label" htmlFor="new-chat-name">
              Name
            </label>
            <input
              id="new-chat-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="sse-input"
              placeholder="z. B. Allgemein"
              maxLength={60}
              autoFocus
              disabled={busy}
            />
          </div>
          <div>
            <label className="sse-input-label" htmlFor="new-chat-description">
              Beschreibung (optional)
            </label>
            <textarea
              id="new-chat-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              className="sse-input resize-none"
              placeholder="Worum geht es in diesem Chat?"
              rows={2}
              maxLength={240}
              disabled={busy}
            />
          </div>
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
            <button type="submit" disabled={busy || !name.trim()} className="sse-btn-primary sy-tap">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Chat erstellen
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
