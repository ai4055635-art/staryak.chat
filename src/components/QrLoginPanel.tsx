import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, RefreshCw } from 'lucide-react';
import { useAuth } from '../state/AuthContext';
import { supabase } from '../lib/supabase';
import { mapDataError } from '../lib/errors';
import { formatCountdown } from '../lib/format';
import {
  buildQrLoginContent,
  decryptSessionTokens,
  encryptSessionTokens,
  randomBytesHex,
  randomSecret,
} from '../lib/qrCrypto';
import { QrCodeImage } from './QrCodeImage';
import { Alert } from './StateViews';

type Direction = 'to-mobile' | 'from-mobile';
type Phase = 'idle' | 'generating' | 'pending' | 'processing' | 'confirmed' | 'expired' | 'error';

interface QrLoginPanelProps {
  direction: Direction;
  onClose?: () => void;
}

const QR_TTL_MS = 120_000;
const POLL_INTERVAL_MS = 1500;

interface QrState {
  token: string;
  secret: string;
  expiresAt: number;
}

interface PollRow {
  status?: string;
  payload?: string | null;
  expires_at?: string;
}

function firstRow(data: unknown): PollRow | null {
  if (!data) return null;
  if (Array.isArray(data)) return (data[0] as PollRow) ?? null;
  return data as PollRow;
}

export const QrLoginPanel: React.FC<QrLoginPanelProps> = ({ direction, onClose }) => {
  const { session, user } = useAuth();
  const [phase, setPhase] = useState<Phase>('idle');
  const [qr, setQr] = useState<QrState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [timeLeft, setTimeLeft] = useState(0);

  const qrRef = useRef<QrState | null>(null);
  const phaseRef = useRef<Phase>('idle');
  const runIdRef = useRef(0);
  const pollTimerRef = useRef<number | null>(null);
  const realtimeRef = useRef<ReturnType<NonNullable<typeof supabase>['channel']> | null>(null);

  qrRef.current = qr;
  phaseRef.current = phase;

  const clearRuntime = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (realtimeRef.current && supabase) {
      void supabase.removeChannel(realtimeRef.current);
      realtimeRef.current = null;
    }
  };

  const invalidateCurrent = () => {
    const current = qrRef.current;
    if (!current || !supabase) return;
    if (direction === 'to-mobile') {
      void supabase.rpc('qr_finish_session', { p_token: current.token }).then(
        () => undefined,
        () => undefined
      );
    } else if (phaseRef.current === 'pending' || phaseRef.current === 'processing') {
      void supabase.rpc('qr_consume_session', { p_token: current.token }).then(
        () => undefined,
        () => undefined
      );
    }
  };

  const markConfirmed = (message: string) => {
    clearRuntime();
    if (direction === 'to-mobile' && qrRef.current && supabase) {
      void supabase.rpc('qr_finish_session', { p_token: qrRef.current.token }).then(
        () => undefined,
        () => undefined
      );
    }
    setStatusMessage(message);
    setPhase('confirmed');
  };

  const markExpired = () => {
    clearRuntime();
    setPhase('expired');
  };

  const generate = async () => {
    if (!supabase) {
      setError('Supabase ist nicht konfiguriert.');
      setPhase('error');
      return;
    }
    runIdRef.current += 1;
    const runId = runIdRef.current;
    clearRuntime();
    invalidateCurrent();

    setError(null);
    setStatusMessage('');
    setQr(null);
    setPhase('generating');

    const token = randomBytesHex(16);
    const secret = randomSecret(32);

    try {
      if (direction === 'to-mobile') {
        const accessToken = session?.access_token;
        const refreshToken = session?.refresh_token;
        if (!accessToken || !refreshToken || !user) {
          throw new Error('Deine Sitzung konnte nicht gelesen werden. Bitte melde dich erneut an.');
        }
        const payload = await encryptSessionTokens(
          { access_token: accessToken, refresh_token: refreshToken },
          secret
        );
        if (runId !== runIdRef.current) return;

        const expiresAtIso = new Date(Date.now() + QR_TTL_MS).toISOString();
        const { error: insertError } = await supabase.from('qr_login_challenges').insert({
          token,
          status: 'pending',
          payload,
          created_by: user.id,
          expires_at: expiresAtIso,
        });
        if (runId !== runIdRef.current) return;
        if (insertError) throw insertError;

        const localExpiresAt = new Date(expiresAtIso).getTime();
        setQr({ token, secret, expiresAt: localExpiresAt });
        setPhase('pending');

        const realtimeChannel = supabase
          .channel(`qr-watch-${token}`)
          .on(
            'postgres_changes',
            {
              event: 'UPDATE',
              schema: 'public',
              table: 'qr_login_challenges',
              filter: `token=eq.${token}`,
            },
            (event) => {
              if (runId !== runIdRef.current) return;
              const next = event.new as { status?: string };
              if (next?.status === 'confirmed') {
                markConfirmed('Erfolgreich verbunden – dein Mobilgerät ist angemeldet.');
              }
            }
          )
          .subscribe();
        realtimeRef.current = realtimeChannel;

        pollTimerRef.current = window.setInterval(() => {
          void (async () => {
            if (runId !== runIdRef.current || !supabase) return;
            if (phaseRef.current !== 'pending') return;
            const { data } = await supabase.rpc('qr_get_status', { p_token: token });
            if (runId !== runIdRef.current) return;
            const row = firstRow(data);
            if (row?.status === 'confirmed') {
              markConfirmed('Erfolgreich verbunden – dein Mobilgerät ist angemeldet.');
            } else if (row?.status === 'expired') {
              markExpired();
            }
          })();
        }, POLL_INTERVAL_MS);
      } else {
        const { data: expiresData, error: createError } = await supabase.rpc('qr_create_request', {
          p_token: token,
        });
        if (runId !== runIdRef.current) return;
        if (createError) throw createError;

        const parsedExpires = expiresData ? new Date(String(expiresData)).getTime() : NaN;
        const expiresAt = Number.isFinite(parsedExpires)
          ? parsedExpires
          : Date.now() + QR_TTL_MS;
        setQr({ token, secret, expiresAt });
        setPhase('pending');

        pollTimerRef.current = window.setInterval(() => {
          void (async () => {
            if (runId !== runIdRef.current || !supabase) return;
            if (phaseRef.current !== 'pending') return;
            const { data, error: pollError } = await supabase.rpc('qr_poll_session', {
              p_token: token,
            });
            if (runId !== runIdRef.current || pollError) return;
            const row = firstRow(data);
            if (!row) return;
            const rowExpires = row.expires_at ? new Date(row.expires_at).getTime() : expiresAt;

            if (row.status === 'ready' && row.payload) {
              clearRuntime();
              setPhase('processing');
              setStatusMessage('Anmeldung wird abgeschlossen…');
              try {
                const tokens = await decryptSessionTokens(row.payload, secret);
                if (runId !== runIdRef.current) return;
                const { error: sessionError } = await supabase.auth.setSession({
                  access_token: tokens.access_token,
                  refresh_token: tokens.refresh_token,
                });
                if (sessionError) throw sessionError;
                await supabase.rpc('qr_consume_session', { p_token: token });
                if (runId !== runIdRef.current) return;
                markConfirmed('Erfolgreich angemeldet.');
              } catch (err) {
                await supabase.rpc('qr_consume_session', { p_token: token });
                if (runId !== runIdRef.current) return;
                setError(
                  err instanceof Error && err.message === 'invalid_payload'
                    ? 'Der QR-Code ist beschädigt oder abgelaufen. Bitte generiere einen neuen Code.'
                    : mapDataError(err, 'QR-Login konnte nicht abgeschlossen werden.')
                );
                setPhase('error');
              }
              return;
            }
            if (row.status === 'confirmed') {
              setError('Dieser Code wurde bereits verwendet. Bitte generiere einen neuen Code.');
              setPhase('error');
              return;
            }
            if (rowExpires <= Date.now()) {
              markExpired();
            }
          })();
        }, POLL_INTERVAL_MS);
      }
    } catch (err) {
      if (runId !== runIdRef.current) return;
      clearRuntime();
      if (err instanceof Error && err.message === 'crypto_unavailable') {
        setError(
          'Die Verschlüsselung für den QR-Login ist nur über eine sichere HTTPS-Verbindung verfügbar.'
        );
      } else if (err instanceof Error && err.message.startsWith('Deine Sitzung')) {
        setError(err.message);
      } else {
        setError(mapDataError(err, 'QR-Code konnte nicht erstellt werden.'));
      }
      setPhase('error');
    }
  };

  useEffect(() => {
    void generate();
    return () => {
      runIdRef.current += 1;
      clearRuntime();
      invalidateCurrent();
    };
    // Der QR-Code wird beim Öffnen des Panels einmalig erzeugt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!qr) return;
    const update = () => {
      const remaining = Math.max(0, qr.expiresAt - Date.now());
      setTimeLeft(remaining);
      if (remaining <= 0) {
        setPhase((prev) => (prev === 'pending' || prev === 'processing' ? 'expired' : prev));
      }
    };
    update();
    const timer = window.setInterval(update, 500);
    return () => window.clearInterval(timer);
  }, [qr]);

  useEffect(() => {
    if (phase === 'expired') clearRuntime();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const subtitle =
    direction === 'to-mobile'
      ? 'Scanne diesen Code mit der StarYak-App auf deinem Android-Gerät. Der Code ist 2 Minuten gültig und nur einmal nutzbar.'
      : 'Öffne in der StarYak-App unter Profil → „Web-Anmeldung bestätigen“ und scanne diesen Code. Der Code ist 2 Minuten gültig und nur einmal nutzbar.';

  const showQr = qr && phase !== 'confirmed' && phase !== 'generating' && phase !== 'idle';

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h3 className="text-lg font-extrabold text-snow">QR-Code-Login</h3>
        <p className="mt-1 text-sm leading-relaxed text-mist">{subtitle}</p>
      </div>

      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        <div className="flex flex-col items-center gap-2">
          {phase === 'generating' || phase === 'idle' ? (
            <div className="grid h-[284px] w-[284px] place-items-center rounded-3xl border border-line bg-night-2">
              <Loader2 className="h-9 w-9 animate-spin text-brand-soft" />
            </div>
          ) : phase === 'confirmed' ? (
            <div className="flex h-[284px] w-[284px] flex-col items-center justify-center gap-3 rounded-3xl border border-success/40 bg-success/10 p-6 text-center">
              <CheckCircle2 className="h-14 w-14 text-success" />
              <p className="text-sm font-bold text-snow">
                {statusMessage || 'Erfolgreich verbunden.'}
              </p>
            </div>
          ) : showQr && qr ? (
            <div className={phase === 'expired' || phase === 'error' ? 'opacity-40 grayscale' : ''}>
              <QrCodeImage
                value={buildQrLoginContent({ token: qr.token, secret: qr.secret })}
                size={260}
              />
            </div>
          ) : (
            <div className="grid h-[284px] w-[284px] place-items-center rounded-3xl border border-line bg-night-2 px-5 text-center text-sm text-mist">
              Kein gültiger QR-Code
            </div>
          )}
          {qr && (phase === 'pending' || phase === 'processing') ? (
            <p className="text-xs text-mist">
              Gültig noch{' '}
              <span className="font-bold tabular-nums text-brand-soft">
                {formatCountdown(timeLeft)}
              </span>
            </p>
          ) : null}
        </div>

        <div className="flex w-full min-w-0 flex-1 flex-col gap-3">
          {phase === 'pending' ? (
            <div className="sse-alert" role="status">
              <span className="mt-1.5 h-2 w-2 shrink-0 animate-pulse rounded-full bg-brand-soft" />
              <span>
                {direction === 'to-mobile'
                  ? 'Warte auf Scan mit der StarYak-App…'
                  : 'Warte auf Bestätigung durch die StarYak-App…'}
              </span>
            </div>
          ) : null}
          {phase === 'processing' ? (
            <div className="sse-alert" role="status">
              <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />
              <span>{statusMessage || 'Anmeldung wird abgeschlossen…'}</span>
            </div>
          ) : null}
          {phase === 'confirmed' ? (
            <Alert tone="success">
              {statusMessage ||
                (direction === 'to-mobile'
                  ? 'Erfolgreich verbunden – dein Mobilgerät ist angemeldet.'
                  : 'Erfolgreich angemeldet.')}
            </Alert>
          ) : null}
          {phase === 'expired' ? (
            <Alert tone="warn">
              Code abgelaufen. Bitte generiere einen neuen QR-Code.
            </Alert>
          ) : null}
          {phase === 'error' && error ? <Alert tone="error">{error}</Alert> : null}

          <ul className="space-y-1.5 text-xs leading-relaxed text-mist">
            <li>• Gültigkeit: 2 Minuten, nur einmal nutzbar.</li>
            <li>
              •{' '}
              {direction === 'to-mobile'
                ? 'Die Sitzung wird verschlüsselt im QR-Code übertragen und nach dem Scan ungültig gemacht.'
                : 'Die App überträgt ihre Sitzung verschlüsselt. Der QR-Code enthält keinen lesbaren Schlüssel im Klartext.'}
            </li>
          </ul>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void generate()}
              disabled={phase === 'generating'}
              className="sse-btn-primary sy-tap"
            >
              <RefreshCw className={`h-4 w-4 ${phase === 'generating' ? 'animate-spin' : ''}`} />
              Neu generieren
            </button>
            {onClose ? (
              <button type="button" onClick={onClose} className="sse-btn-secondary sy-tap">
                Schließen
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};
