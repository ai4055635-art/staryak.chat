import React, { useEffect, useState } from 'react';
import { Check, Copy, QrCode, Share2 } from 'lucide-react';
import { inviteUrl, loadReferrals, type Referrals } from '../lib/referral';
import { QrCodeImage } from './QrCodeImage';
import { ReferralStatus } from './ReferralStatus';
import { Alert } from './StateViews';

/** StarYak weiterempfehlen: teilen, kopieren, WhatsApp, Telegram oder QR-Code. */
export const InviteCard: React.FC<{ username: string | null; sample?: Referrals }> = ({
  username,
  sample,
}) => {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [referrals, setReferrals] = useState<Referrals | null>(sample ?? null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const link = inviteUrl(username);

  useEffect(() => {
    if (sample) return;
    let active = true;
    loadReferrals()
      .then((result) => active && setReferrals(result))
      .catch((error: unknown) => active && setLoadError((error as Error).message));
    return () => {
      active = false;
    };
  }, [sample]);

  const text = username
    ? `Schreib mir auf StarYak Chat! Mein Benutzername: ${username}`
    : 'Schreib mir auf StarYak Chat!';
  const message = `${text}\n${link}`;
  const canShare = typeof navigator.share === 'function';

  const copy = async () => {
    setFailed(false);
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setFailed(true);
    }
  };

  const share = async () => {
    try {
      await navigator.share({ title: 'StarYak Chat', text, url: link });
    } catch (error) {
      // Abbrechen ist kein Fehler.
      if ((error as { name?: string }).name !== 'AbortError') await copy();
    }
  };

  return (
    <section className="sse-card flex flex-col gap-3 p-5">
      <div className="flex items-center gap-2">
        <Share2 className="h-4 w-4 text-brand-soft" />
        <h3 className="text-base font-extrabold text-snow">Freunde einladen</h3>
      </div>
      <p className="text-sm leading-relaxed text-mist">
        Teile deinen persönlichen Link und sammle Ränge. Das wird verschickt:
      </p>
      <p className="select-text whitespace-pre-line rounded-2xl border border-line bg-night/70 px-4 py-3 text-sm leading-relaxed text-snow [overflow-wrap:anywhere]">
        {message}
      </p>
      <div className="flex flex-wrap gap-2">
        {canShare ? (
          <button type="button" onClick={() => void share()} className="sse-btn-primary sy-tap">
            <Share2 className="h-4 w-4" />
            Teilen
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => void copy()}
          className={`${canShare ? 'sse-btn-ghost' : 'sse-btn-primary'} sy-tap`}
        >
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          <span aria-live="polite">{copied ? 'Kopiert' : 'Einladung kopieren'}</span>
        </button>
        <a
          href={`https://wa.me/?text=${encodeURIComponent(message)}`}
          target="_blank"
          rel="noreferrer"
          className="sse-btn-ghost sy-tap"
        >
          WhatsApp
        </a>
        <a
          href={`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`}
          target="_blank"
          rel="noreferrer"
          className="sse-btn-ghost sy-tap"
        >
          Telegram
        </a>
        <button
          type="button"
          onClick={() => setShowQr((value) => !value)}
          aria-expanded={showQr}
          className="sse-btn-ghost sy-tap"
        >
          <QrCode className="h-4 w-4" />
          {showQr ? 'QR-Code ausblenden' : 'QR-Code zeigen'}
        </button>
      </div>
      {failed ? (
        <Alert tone="error">Kopieren hat nicht geklappt. Markiere den Text oben und kopiere ihn selbst.</Alert>
      ) : null}
      {showQr ? (
        <div className="flex flex-col items-center gap-2 pt-2">
          <QrCodeImage value={link} size={200} alt="QR-Code zur Anmeldung bei StarYak Chat" />
          <p className="text-center text-xs text-mist">Mit der Handykamera scannen und Konto erstellen.</p>
        </div>
      ) : null}
      {referrals ? <ReferralStatus referrals={referrals} /> : null}
      {loadError ? <Alert tone="error">{loadError}</Alert> : null}
    </section>
  );
};
