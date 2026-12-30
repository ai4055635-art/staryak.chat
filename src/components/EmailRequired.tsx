import React, { useEffect, useState } from 'react';
import { Loader2, MailWarning } from 'lucide-react';
import { addEmail, loadEmailDeadline } from '../lib/emailRequired';
import { isValidEmail } from '../lib/validation';
import { Alert } from './StateViews';

/** Warnung für alte Konten ohne E-Mail. Erscheint bei jedem Öffnen der App. */
export const EmailRequired: React.FC<{ userId: string }> = ({ userId }) => {
  const [deadline, setDeadline] = useState<Date | null>(null);

  useEffect(() => {
    let active = true;
    setDeadline(null);
    // Ohne Netz keine Warnung, beim nächsten Öffnen wird wieder gefragt.
    loadEmailDeadline()
      .then((date) => active && setDeadline(date))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [userId]);

  return deadline ? <EmailRequiredDialog deadline={deadline} onClose={() => setDeadline(null)} onSave={addEmail} /> : null;
};

interface EmailRequiredDialogProps {
  deadline: Date;
  onClose: () => void;
  onSave: (email: string) => Promise<void>;
}

export const EmailRequiredDialog: React.FC<EmailRequiredDialogProps> = ({ deadline, onClose, onSave }) => {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const expired = deadline.getTime() <= Date.now();
  const day = deadline.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const clean = email.trim().toLowerCase();
    if (!isValidEmail(clean)) {
      setError('Bitte gib eine gültige E-Mail-Adresse ein.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSave(clean);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'E-Mail konnte nicht gespeichert werden.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-4 backdrop-blur-sm sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="email-required-title"
    >
      <form
        onSubmit={(event) => void submit(event)}
        className="sse-card sse-scroll flex max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col gap-4 overflow-y-auto p-5 sm:p-6"
        style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
      >
        <h2 id="email-required-title" className="flex items-center gap-2 text-lg font-extrabold text-snow">
          <MailWarning className="h-5 w-5 shrink-0 text-warn" />
          {saved ? 'E-Mail gespeichert' : 'Bitte trag deine E-Mail ein'}
        </h2>
        {saved ? (
          <>
            <p className="text-sm leading-relaxed text-mist" role="status">
              Danke! Dein Konto bleibt bestehen. Du kannst dich jetzt auch mit deiner E-Mail anmelden.
            </p>
            <button type="button" onClick={onClose} autoFocus className="sse-btn-primary sy-tap min-h-[48px] w-full">
              Weiter
            </button>
          </>
        ) : (
          <>
            <p className="text-sm leading-relaxed text-mist">
              Jedes Konto braucht jetzt eine E-Mail.{' '}
              <strong className="text-snow">
                {expired
                  ? `Deine Frist ist am ${day} abgelaufen. Ohne E-Mail wird dein Konto mit allen deinen Nachrichten gelöscht.`
                  : `Du hast bis zum ${day} Zeit. Danach wird dein Konto mit allen deinen Nachrichten gelöscht.`}
              </strong>
            </p>
            <div>
              <label className="sse-input-label" htmlFor="required-email">
                E-Mail
              </label>
              <input
                id="required-email"
                type="email"
                autoComplete="email"
                inputMode="email"
                dir="ltr"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="sse-input"
                placeholder="name@domain.de"
                disabled={busy}
                autoFocus
                required
              />
              <p className="mt-1 text-xs text-mist">
                Andere Nutzer sehen sie nicht. Prüfe, ob sie richtig geschrieben ist.
              </p>
            </div>
            {error ? <Alert tone="error">{error}</Alert> : null}
            <button type="submit" disabled={busy} className="sse-btn-primary sy-tap min-h-[48px] w-full">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              E-Mail speichern
            </button>
            {expired ? null : (
              <button type="button" onClick={onClose} disabled={busy} className="sse-btn-ghost sy-tap w-full">
                Später
              </button>
            )}
          </>
        )}
      </form>
    </div>
  );
};
