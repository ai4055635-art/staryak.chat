import React, { useEffect, useState } from 'react';
import { Check, Copy, Link2, Loader2, Share2, X } from 'lucide-react';
import { createGuestLink, getGuestLink, revokeGuestLink, type GuestLinkState } from '../lib/guest';
import { publicOrigin } from '../lib/supabase';

/** Leiste zum Erstellen, Kopieren und Abschalten eines Gast-Links. */
export const GuestLinkBar: React.FC<{ chatId: string; onClose: () => void }> = ({ chatId, onClose }) => {
  const [link, setLink] = useState<GuestLinkState | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getGuestLink(chatId)
      .then((state) => {
        if (!cancelled) setLink(state);
      })
      .catch(() => {
        if (!cancelled) setLink(null);
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [chatId]);

  const run = async (task: () => Promise<GuestLinkState>, fallback: string) => {
    setBusy(true);
    setError(null);
    try {
      setLink(await task());
    } catch (err) {
      setError(err instanceof Error ? err.message : fallback);
    } finally {
      setBusy(false);
    }
  };

  const url = link?.active && link.token ? `${publicOrigin()}/j/${link.token}` : '';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Kopieren ging nicht. Bitte markiere den Link und kopiere ihn von Hand.');
    }
  };

  const canShare = typeof navigator.share === 'function';
  const share = async () => {
    try {
      await navigator.share({
        title: 'StarYak Chat',
        text: 'Schreib mit! Einfach öffnen, ohne Konto und ohne Installation:',
        url,
      });
    } catch (err) {
      // Abbrechen ist kein Fehler.
      if ((err as { name?: string }).name !== 'AbortError') await copy();
    }
  };

  return (
    <div className="shrink-0 border-b border-line bg-night-2 px-3 py-2.5 sm:px-5">
      <div className="flex flex-wrap items-center gap-2">
        <Link2 className="h-4 w-4 shrink-0 text-brand-soft" />
        {url ? (
          <>
            <input
              readOnly
              value={url}
              aria-label="Gast-Link"
              onFocus={(event) => event.currentTarget.select()}
              className="sse-input min-h-[42px] min-w-[180px] flex-1 py-2"
            />
            <button type="button" onClick={() => void copy()} className="sse-btn-secondary sy-tap">
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? 'Kopiert' : 'Kopieren'}
            </button>
            {canShare ? (
              <button type="button" onClick={() => void share()} className="sse-btn-primary sy-tap">
                <Share2 className="h-4 w-4" />
                Teilen
              </button>
            ) : null}
            {link?.is_host ? (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await revokeGuestLink(chatId);
                    return { token: null, active: false, is_host: true };
                  }, 'Der Gast-Link konnte nicht abgeschaltet werden.')
                }
                className="sse-btn-ghost sy-tap"
              >
                Abschalten
              </button>
            ) : null}
          </>
        ) : (
          <>
            <p className="min-w-0 flex-1 text-sm text-mist">
              Mit einem Gast-Link schreiben Freunde im Browser mit, ohne Konto und ohne Installation. Sie sehen auch ältere Nachrichten.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => createGuestLink(chatId), 'Der Gast-Link konnte nicht erstellt werden.')}
              className="sse-btn-primary sy-tap"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Link erstellen
            </button>
          </>
        )}
        <button type="button" onClick={onClose} className="sse-icon-btn sy-tap" aria-label="Gast-Link schließen">
          <X className="h-5 w-5" />
        </button>
      </div>
      {error ? (
        <p className="mt-2 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
};
