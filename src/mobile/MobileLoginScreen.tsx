import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  Loader2,
  LogIn,
  QrCode,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../state/AuthContext';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { OPERATOR_URL, SITE_URL, supabase } from '../lib/supabase';
import { mapAuthError, mapDataError } from '../lib/errors';
import { decryptSessionTokens, parseQrLoginContent } from '../lib/qrCrypto';
import { QrScanner, type QrScanResult } from '../components/QrScanner';
import { Alert, ConnectionBanner } from '../components/StateViews';

interface MobileLoginScreenProps {
  platform?: 'android' | 'ios';
}

export const MobileLoginScreen: React.FC<MobileLoginScreenProps> = ({ platform = 'android' }) => {
  const { signIn, signUp, resendConfirmation } = useAuth();
  const online = useNetworkStatus();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [qrStatus, setQrStatus] = useState<{ ok: boolean | null; text: string } | null>(null);
  const autoProcessedRef = useRef(false);

  const processMobileLogin = useCallback(async (raw: string): Promise<QrScanResult> => {
    if (!supabase) return { ok: false, message: 'Supabase ist nicht konfiguriert.' };
    const credentials = parseQrLoginContent(raw);
    if (!credentials) {
      return { ok: false, message: 'Das ist kein gültiger StarYak-Login-Code.' };
    }
    try {
      const { data, error: claimError } = await supabase.rpc('qr_claim_session', {
        p_token: credentials.token,
      });
      if (claimError) {
        return { ok: false, message: mapDataError(claimError, 'QR-Login fehlgeschlagen.') };
      }
      if (!data || typeof data !== 'string') {
        return {
          ok: false,
          message:
            'Der QR-Code ist abgelaufen oder wurde bereits verwendet. Generiere am Computer einen neuen Code.',
        };
      }
      const tokens = await decryptSessionTokens(data, credentials.secret);
      const { error: sessionError } = await supabase.auth.setSession({
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
      });
      if (sessionError) {
        return {
          ok: false,
          message: mapDataError(sessionError, 'Anmeldung über QR-Code fehlgeschlagen.'),
        };
      }
      return { ok: true, message: 'Erfolgreich angemeldet. Du wirst weitergeleitet…' };
    } catch (err) {
      if (err instanceof Error && err.message === 'invalid_payload') {
        return {
          ok: false,
          message:
            'Der QR-Code ist beschädigt oder abgelaufen. Generiere am Computer einen neuen Code.',
        };
      }
      if (err instanceof Error && err.message === 'crypto_unavailable') {
        return {
          ok: false,
          message: 'Die sichere Verschlüsselung ist nur über eine HTTPS-Verbindung verfügbar.',
        };
      }
      return {
        ok: false,
        message: mapDataError(err, 'Anmeldung über QR-Code fehlgeschlagen.'),
      };
    }
  }, []);

  useEffect(() => {
    if (autoProcessedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const qrParam = params.get('qr');
    if (!qrParam || !supabase) return;
    autoProcessedRef.current = true;
    try {
      window.history.replaceState({}, '', window.location.pathname);
    } catch {
      // ignore
    }
    setQrStatus({ ok: null, text: 'QR-Login wird verarbeitet…' });
    void processMobileLogin(qrParam).then((result) => {
      setQrStatus({ ok: result.ok, text: result.message });
    });
  }, [processMobileLogin]);

  const switchMode = (next: 'login' | 'register') => {
    setMode(next);
    setError(null);
    setInfo(null);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (mode === 'login') {
      if (!username.trim() || !password) {
        setError('Bitte gib Benutzername und Passwort ein.');
        return;
      }
    } else if (!email.trim() || !password) {
      setError('Bitte gib E-Mail-Adresse und Passwort ein.');
      return;
    }
    if (mode === 'register' && password.length < 6) {
      setError('Das Passwort muss mindestens 6 Zeichen lang sein.');
      return;
    }
    const cleanUsername = username.trim().toLowerCase();
    if (mode === 'register' && !/^[a-z0-9_]{3,20}$/.test(cleanUsername)) {
      setError(
        'Der Benutzername muss 3 bis 20 Zeichen haben und darf nur Kleinbuchstaben, Zahlen und _ enthalten.'
      );
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    setQrStatus(null);
    try {
      if (mode === 'login') {
        await signIn(username, password);
      } else {
        if (supabase) {
          const { data: available, error: checkError } = await supabase.rpc(
            'check_username_available',
            { p_username: cleanUsername }
          );
          if (checkError) throw new Error('Benutzername konnte nicht geprüft werden.');
          if (available !== true) throw new Error('Dieser Benutzername ist bereits vergeben.');
        }
        const result = await signUp(email, password, displayName, cleanUsername);
        if (result.needsEmailConfirmation) {
          setInfo(
            `Konto erstellt. Wir haben dir eine Bestätigungs-E-Mail an ${email.trim()} gesendet. Bitte bestätige deine Adresse und melde dich danach an.`
          );
          setMode('login');
          setPassword('');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    if (!email.trim()) {
      setError('Bitte gib zuerst deine E-Mail-Adresse ein.');
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    setQrStatus(null);
    try {
      await resendConfirmation(email);
      setInfo(
        `Wir haben dir eine neue Bestätigungs-E-Mail an ${email.trim()} gesendet. Bitte prüfe auch deinen Spam-Ordner.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'E-Mail konnte nicht gesendet werden.');
    } finally {
      setBusy(false);
    }
  };

  const tabClass = (active: boolean) =>
    `sy-tap flex-1 rounded-full px-2 py-2.5 text-xs font-bold transition-colors ${
      active
        ? 'bg-brand text-white shadow-[0_8px_20px_rgba(106,90,249,0.35)]'
        : 'text-mist'
    }`;

  return (
    <div className="sy-mobile-root">
      <div
        className="sy-mobile-scroll sse-shell-bg"
        style={{
          paddingTop: 'max(1rem, env(safe-area-inset-top))',
          paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))',
        }}
      >
        <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-5 py-3">
          <div className="flex flex-col items-center gap-2 text-center">
            <img
              src="/staryak-logo.png"
              alt="StarYak Chat Logo"
              className="h-16 w-16 rounded-2xl object-cover shadow-[0_0_40px_rgba(106,90,249,0.5)] ring-1 ring-line-strong"
            />
            <h1 className="text-2xl font-extrabold tracking-tight text-snow">StarYak Chat</h1>
            <p className="text-sm text-mist">
              Anmeldung für die {platform === 'ios' ? 'iOS-App' : 'Android-App'}
            </p>
          </div>

          {!online ? <ConnectionBanner online={online} connection="offline" /> : null}
          {qrStatus ? (
            <Alert
              tone={qrStatus.ok === true ? 'success' : qrStatus.ok === false ? 'error' : 'info'}
            >
              {qrStatus.text}
            </Alert>
          ) : null}
          {error ? <Alert tone="error">{error}</Alert> : null}
          {info ? <Alert tone="success">{info}</Alert> : null}

          <div className="sse-card flex flex-col gap-4 p-5">
            <div className="flex rounded-full border border-line bg-night-2 p-1" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => switchMode('login')}
                className={tabClass(mode === 'login')}
              >
                Anmelden
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                onClick={() => switchMode('register')}
                className={tabClass(mode === 'register')}
              >
                Konto erstellen
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col gap-3">
              {mode === 'register' ? (
                <>
                  <div>
                    <label className="sse-input-label" htmlFor="mobile-register-name">
                      Anzeigename
                    </label>
                    <input
                      id="mobile-register-name"
                      autoComplete="name"
                      value={displayName}
                      onChange={(event) => setDisplayName(event.target.value)}
                      className="sse-input"
                      placeholder="Dein Name"
                      maxLength={60}
                      disabled={busy}
                    />
                  </div>
                  <div>
                    <label className="sse-input-label" htmlFor="mobile-register-username">
                      Benutzername
                    </label>
                    <div className="relative">
                      <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-brand-soft">
                        @
                      </span>
                      <input
                        id="mobile-register-username"
                        autoComplete="username"
                        value={username}
                        onChange={(event) =>
                          setUsername(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
                        }
                        className="sse-input pl-8"
                        placeholder="benutzername"
                        maxLength={20}
                        disabled={busy}
                        required
                      />
                    </div>
                    <p className="mt-1 text-xs text-mist">
                      3–20 Zeichen: Kleinbuchstaben, Zahlen und _. Darüber finden dich andere für
                      private Chats.
                    </p>
                  </div>
                </>
              ) : null}
              {mode === 'register' ? (
                <div>
                  <label className="sse-input-label" htmlFor="mobile-email">
                    E-Mail-Adresse
                  </label>
                  <input
                    id="mobile-email"
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className="sse-input"
                    placeholder="name@domain.de"
                    disabled={busy}
                    required
                  />
                </div>
              ) : (
                <div>
                  <label className="sse-input-label" htmlFor="mobile-login-username">
                    Benutzername
                  </label>
                  <input
                    id="mobile-login-username"
                    autoComplete="username"
                    autoCapitalize="none"
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    className="sse-input"
                    placeholder="benutzername"
                    disabled={busy}
                    required
                  />
                </div>
              )}
              <div>
                <label className="sse-input-label" htmlFor="mobile-password">
                  Passwort
                </label>
                <div className="relative">
                  <input
                    id="mobile-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    className="sse-input pr-12"
                    placeholder={mode === 'register' ? 'Mindestens 6 Zeichen' : 'Dein Passwort'}
                    minLength={mode === 'register' ? 6 : undefined}
                    disabled={busy}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((value) => !value)}
                    className="sse-icon-btn sy-tap absolute right-1 top-1/2 -translate-y-1/2"
                    aria-label={showPassword ? 'Passwort verbergen' : 'Passwort anzeigen'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              {mode === 'register' ? (
                <p className="text-xs leading-relaxed text-mist">
                  Mindestens 6 Zeichen. Nach der Registrierung senden wir dir eine
                  Bestätigungs-E-Mail.
                </p>
              ) : null}
              <button
                type="submit"
                disabled={busy || !online}
                className="sse-btn-primary sy-tap min-h-[52px] w-full text-base"
              >
                {busy ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : mode === 'login' ? (
                  <LogIn className="h-5 w-5" />
                ) : (
                  <UserPlus className="h-5 w-5" />
                )}
                {mode === 'login' ? 'Anmelden' : 'Konto erstellen'}
              </button>
              {mode === 'register' ? (
                <button
                  type="button"
                  onClick={() => void handleResend()}
                  disabled={busy || !online}
                  className="sse-btn-ghost sy-tap w-full text-sm"
                >
                  Bestätigungs-E-Mail erneut senden
                </button>
              ) : null}
            </form>

            <p className="text-center text-xs leading-relaxed text-mist">
              Passwort vergessen? Nutze die Web-Ansicht auf{' '}
              <a
                href={SITE_URL}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-brand-soft"
              >
                www.staryak.chat
              </a>
              .
            </p>
          </div>

          <div className="flex items-center gap-3 text-[11px] font-bold uppercase tracking-widest text-mist">
            <span className="h-px flex-1 bg-line" />
            oder
            <span className="h-px flex-1 bg-line" />
          </div>

          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="sse-btn-secondary sy-tap min-h-[56px] w-full text-base"
          >
            <QrCode className="h-5 w-5" />
            QR-Code scannen
          </button>

          <p className="text-center text-xs leading-relaxed text-mist">
            Scanne den QR-Code aus der Web-Ansicht auf www.staryak.chat, um dich direkt anzumelden.
          </p>

          <p className="text-center text-[11px] leading-relaxed text-mist">
            Betrieben durch{' '}
            <a
              href={OPERATOR_URL}
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-brand-soft"
            >
              StarYak Studios Entwicklungen · sseasum.eu
            </a>
          </p>
        </div>
      </div>

      {scannerOpen ? (
        <QrScanner
          title="QR-Code scannen"
          hint="Scanne den QR-Code aus der Web-Ansicht auf www.staryak.chat."
          onCancel={() => setScannerOpen(false)}
          onResult={async (raw) => {
            const result = await processMobileLogin(raw);
            if (result.ok) setQrStatus({ ok: true, text: result.message });
            return result;
          }}
        />
      ) : null}
    </div>
  );
};
