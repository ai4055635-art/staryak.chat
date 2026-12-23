import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, Loader2, LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '../state/AuthContext';
import { WebAuthScreen } from '../web/WebAuthScreen';
import { Logo } from '../components/Logo';
import { SupportSessionBanner } from '../components/SupportBanner';
import {
  Alert,
  ConfigMissingState,
  LoadingState,
} from '../components/StateViews';
import {
  clearStoredSupportSessionId,
  endSupportSession,
  getMyStaffRole,
  getSupportSession,
  loadStoredSupportSessionId,
  redeemSupportPin,
  storeSupportSessionId,
  type SupportSessionInfo,
} from '../lib/support';
import { formatDate } from '../lib/format';

function formatDateTime(value: string | null | undefined): string {
  if (!value) return '–';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '–';
  return date.toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
}

function accountModeText(mode: string | null): string {
  if (mode === 'personal') return 'Nur Personal';
  if (mode === 'combo' || mode === 'gaming_hub') return 'StarYak Chat';
  return '–';
}

export const AdminApp: React.FC = () => {
  const { status, user, profile, signOut } = useAuth();
  const [role, setRole] = useState<string | null>(null);
  const [roleLoading, setRoleLoading] = useState(true);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [session, setSession] = useState<SupportSessionInfo | null>(null);
  const [email, setEmail] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);

  const loadRole = useCallback(async () => {
    setRoleLoading(true);
    setRoleError(null);
    try {
      const myRole = await getMyStaffRole();
      setRole(myRole);
      return myRole;
    } catch (err) {
      setRoleError(err instanceof Error ? err.message : 'Rolle konnte nicht geprüft werden.');
      setRole(null);
      return null;
    } finally {
      setRoleLoading(false);
    }
  }, []);

  useEffect(() => {
    if (status !== 'authenticated' || !user) return;
    let cancelled = false;
    void (async () => {
      const myRole = await loadRole();
      if (cancelled || !myRole) return;
      const storedId = loadStoredSupportSessionId();
      if (!storedId) return;
      try {
        const next = await getSupportSession(storedId);
        if (cancelled) return;
        if (next.active) {
          setSession(next);
        } else {
          clearStoredSupportSessionId();
          setInfo('Die Support-Sitzung ist abgelaufen.');
        }
      } catch {
        if (!cancelled) clearStoredSupportSessionId();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [status, user, loadRole]);

  useEffect(() => {
    if (!session) return;
    const timer = window.setInterval(() => {
      void getSupportSession(session.sessionId)
        .then((next) => {
          if (next.active) {
            setSession(next);
          } else {
            clearStoredSupportSessionId();
            setSession(null);
            setInfo('Die Support-Sitzung ist abgelaufen.');
          }
        })
        .catch(() => {
          clearStoredSupportSessionId();
          setSession(null);
        });
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [session]);

  const handleRedeem = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !/^\d{6}$/.test(pin.trim())) {
      setError('Bitte gib die E-Mail-Adresse und die 6-stellige Support-PIN ein.');
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const next = await redeemSupportPin(email, pin);
      storeSupportSessionId(next.sessionId);
      setSession(next);
      setPin('');
      setInfo('Support-Sitzung gestartet. Zugriff ist nur lesend.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Support-Zugriff konnte nicht gestartet werden.');
    } finally {
      setBusy(false);
    }
  };

  const handleEnd = async () => {
    if (!session) return;
    setEnding(true);
    setError(null);
    try {
      await endSupportSession(session.sessionId);
      clearStoredSupportSessionId();
      setSession(null);
      setInfo('Support-Sitzung beendet.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Support-Sitzung konnte nicht beendet werden.');
    } finally {
      setEnding(false);
    }
  };

  if (status === 'unconfigured') return <ConfigMissingState />;
  if (status === 'loading' || (status === 'authenticated' && roleLoading)) {
    return (
      <div className="sse-shell-bg grid min-h-[100dvh] place-items-center">
        <LoadingState label="Support-Zugriff wird geprüft…" />
      </div>
    );
  }
  if (status === 'anonymous' || !user) return <WebAuthScreen />;

  const target = session?.target;

  return (
    <div className="sse-shell-bg flex min-h-[100dvh] flex-col">
      {session ? (
        <div className="sticky top-0 z-20">
          <SupportSessionBanner session={session} onEnd={() => void handleEnd()} busy={ending} />
        </div>
      ) : null}

      <header
        className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 px-4 pb-2 sm:px-6"
        style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))' }}
      >
        <Logo />
        <div className="flex items-center gap-2">
          {role ? (
            <span className="sse-badge">
              <ShieldCheck className="h-3.5 w-3.5" />
              {role === 'admin' ? 'Admin' : 'Support'}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => window.location.assign('/')}
            className="sse-btn-ghost sy-tap min-h-[38px] px-3 text-xs"
          >
            <ArrowLeft className="h-4 w-4" />
            Zur App
          </button>
          <button
            type="button"
            onClick={() => void signOut()}
            className="sse-btn-ghost sy-tap min-h-[38px] px-3 text-xs"
          >
            <LogOut className="h-4 w-4" />
            Abmelden
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-4 py-4 sm:px-6">
        {roleError ? <Alert tone="error">{roleError}</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {info ? <Alert tone="success">{info}</Alert> : null}

        {roleLoading ? (
          <div className="sse-card p-5">
            <LoadingState label="Rolle wird geprüft…" />
          </div>
        ) : !role ? (
          <section className="sse-card flex flex-col gap-3 p-5">
            <h1 className="text-lg font-extrabold text-snow">Kein Zugriff auf das Admin-Portal</h1>
            <p className="text-sm leading-relaxed text-mist">
              Dieses Portal ist nur für Konten mit der Rolle „admin“ oder „support“.
              Angemeldet als {profile?.display_name || user.email}.
            </p>
            <div>
              <button
                type="button"
                onClick={() => window.location.assign('/')}
                className="sse-btn-secondary sy-tap"
              >
                Zurück zur App
              </button>
            </div>
          </section>
        ) : session && target ? (
          <>
            <section className="sse-card flex flex-col gap-3 p-5">
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-[0.24em] text-brand-soft">
                  Support-Ansicht · Nur-Lesen
                </p>
                <h1 className="mt-1 text-xl font-extrabold text-snow">
                  {target.display_name || target.email || 'Unbekannter Nutzer'}
                </h1>
                <p className="text-sm font-semibold text-brand-soft">
                  {target.username ? `@${target.username}` : 'Kein Benutzername'}
                </p>
              </div>
              <div className="grid gap-2 text-sm text-mist sm:grid-cols-2">
                <p>
                  <span className="font-semibold text-snow">E-Mail:</span> {target.email || '–'}
                </p>
                <p>
                  <span className="font-semibold text-snow">Bereich:</span>{' '}
                  {accountModeText(target.account_mode)}
                </p>
                <p>
                  <span className="font-semibold text-snow">Mitglied seit:</span>{' '}
                  {formatDate(target.created_at)}
                </p>
                <p>
                  <span className="font-semibold text-snow">Räume:</span> {target.room_count}
                </p>
                <p className="sm:col-span-2">
                  <span className="font-semibold text-snow">Über mich:</span> {target.about || '–'}
                </p>
              </div>
              <p className="text-xs leading-relaxed text-mist">
                Sitzung gültig bis {formatDateTime(session.expiresAt)}. Private Nachrichten sind in
                dieser Ansicht nicht zugänglich. Passwort- und E-Mail-Änderungen sowie eine
                Kontolöschung sind während der Sitzung serverseitig gesperrt.
              </p>
            </section>
            <section className="sse-card flex flex-col gap-3 p-5">
              <h2 className="text-base font-extrabold text-snow">Support-Sitzung beenden</h2>
              <p className="text-sm leading-relaxed text-mist">
                Der Zugriff endet sofort und automatisch spätestens nach 20 Minuten.
              </p>
              <div>
                <button
                  type="button"
                  onClick={() => void handleEnd()}
                  disabled={ending}
                  className="sse-btn-secondary sy-tap"
                >
                  {ending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <LogOut className="h-4 w-4" />
                  )}
                  Beenden
                </button>
              </div>
            </section>
          </>
        ) : (
          <section className="sse-card flex flex-col gap-3 p-5">
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-[0.24em] text-brand-soft">
                Admin-Portal
              </p>
              <h1 className="mt-1 text-xl font-extrabold text-snow">Support-Zugriff starten</h1>
              <p className="mt-1 text-sm leading-relaxed text-mist">
                Gib die E-Mail-Adresse des Nutzers und die 6-stellige Support-PIN ein, die der
                Nutzer in seinen Einstellungen erzeugt hat. Die PIN ist nur einmal gültig und
                läuft nach 15 Minuten ab.
              </p>
            </div>
            <form onSubmit={handleRedeem} className="flex flex-col gap-3">
              <div>
                <label className="sse-input-label" htmlFor="support-email">
                  E-Mail-Adresse des Nutzers
                </label>
                <input
                  id="support-email"
                  type="email"
                  autoComplete="off"
                  inputMode="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="sse-input"
                  placeholder="name@domain.de"
                  disabled={busy}
                  required
                />
              </div>
              <div>
                <label className="sse-input-label" htmlFor="support-pin">
                  6-stellige Support-PIN
                </label>
                <input
                  id="support-pin"
                  inputMode="numeric"
                  autoComplete="off"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  value={pin}
                  onChange={(event) => setPin(event.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                  className="sse-input"
                  placeholder="123456"
                  disabled={busy}
                  required
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busy}
                  className="sse-btn-primary sy-tap min-h-[48px]"
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <KeyRound className="h-4 w-4" />
                  )}
                  Support-Sitzung starten
                </button>
              </div>
            </form>
          </section>
        )}
      </main>
    </div>
  );
};
