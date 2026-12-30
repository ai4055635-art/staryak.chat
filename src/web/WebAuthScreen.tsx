import React, { useEffect, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  Gamepad2,
  KeyRound,
  Link2,
  Loader2,
  LogIn,
  MessageCircle,
  QrCode,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../state/AuthContext';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { OPERATOR_URL, SITE_URL, supabase } from '../lib/supabase';
import { promptPushAfterLogin } from '../lib/push';
import { AppDownloads } from '../components/AppDownloads';
import { Logo } from '../components/Logo';
import { QrLoginPanel } from '../components/QrLoginPanel';
import { Alert, ConfigMissingState, ConnectionBanner } from '../components/StateViews';
import { DEFAULT_ACCOUNT_MODE, type AccountMode } from '../lib/modes';
import { RegisterExtras } from '../components/RegisterExtras';
import { usePersistentString } from '../hooks/usePersistentString';
import {
  isValidEmail,
  isValidUsername,
  sanitizeDisplayName,
  sanitizeUsername,
  validatePassword,
  validateRecoveryCode,
} from '../lib/validation';

type AuthTab = 'login' | 'register' | 'qr';

export const WebAuthScreen: React.FC = () => {
  const { status, signIn, signUp, requestPasswordReset, resetPasswordWithCode } = useAuth();
  const online = useNetworkStatus();

  const [tab, setTab] = useState<AuthTab>(() => {
    if (typeof window === 'undefined') return 'login';
    const params = new URLSearchParams(window.location.search);
    return params.get('register') === '1' ? 'register' : 'login';
  });
  const [email, setEmail] = useState('');
  // Eingaben (ohne Passwörter) über Rotation/Reload hinweg erhalten.
  const [loginUsername, setLoginUsername] = usePersistentString(
    'staryak-draft:auth:login-username',
    ''
  );
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = usePersistentString(
    'staryak-draft:auth:display-name',
    (() => {
      if (typeof window === 'undefined') return '';
      const params = new URLSearchParams(window.location.search);
      return sanitizeDisplayName(params.get('name') || '');
    })()
  );
  const [username, setUsername] = usePersistentString('staryak-draft:auth:username', '');
  const [showPassword, setShowPassword] = useState(false);
  const [registerEmail, setRegisterEmail] = useState('');
  const [accountMode, setAccountMode] = useState<AccountMode>(DEFAULT_ACCOUNT_MODE);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [resetUsername, setResetUsername] = usePersistentString(
    'staryak-draft:auth:reset-username',
    ''
  );
  const [resetCode, setResetCode] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [resetMode, setResetMode] = useState(false);
  const busyRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.location.hash) return;
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (!params.get('error') && !params.get('error_code')) return;
    setError(
      'Der Link in der E-Mail ist ungültig oder abgelaufen. Bitte fordere eine neue Bestätigungs-E-Mail an.'
    );
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }, []);

  if (status === 'unconfigured') return <ConfigMissingState />;

  const switchTab = (next: AuthTab) => {
    setTab(next);
    setError(null);
    setInfo(null);
    setResetMode(false);
  };

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busyRef.current) return;
    const cleanIdentifier = loginUsername.trim().toLowerCase();
    if (!cleanIdentifier || !password) {
      setError(
        cleanIdentifier
          ? 'Bitte gib dein Passwort ein.'
          : 'Bitte gib deinen Benutzernamen oder deine E-Mail-Adresse ein.'
      );
      return;
    }
    if (cleanIdentifier.includes('@') && !isValidEmail(cleanIdentifier)) {
      setError('Bitte gib eine gültige E-Mail-Adresse ein.');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await signIn(cleanIdentifier, password);
      void promptPushAfterLogin();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Anmeldung fehlgeschlagen.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const handleRegister = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busyRef.current) return;
    const passwordError = validatePassword(password);
    if (passwordError) {
      setError(passwordError);
      return;
    }
    const cleanUsername = sanitizeUsername(username);
    if (!isValidUsername(cleanUsername)) {
      setError(
        'Der Benutzername muss 3 bis 20 Zeichen haben und darf nur Kleinbuchstaben, Zahlen und _ enthalten.'
      );
      return;
    }
    const cleanRecoveryCode = recoveryCode.trim().toUpperCase();
    const recoveryError = validateRecoveryCode(cleanRecoveryCode);
    if (recoveryError) {
      setError(recoveryError);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (supabase) {
        const { data: available, error: checkError } = await supabase.rpc(
          'check_username_available',
          { p_username: cleanUsername }
        );
        if (checkError) throw new Error('Benutzername konnte nicht geprüft werden.');
        if (available !== true) {
          throw new Error('Dieser Benutzername ist bereits vergeben. Bitte wähle einen anderen.');
        }
      }
      const result = await signUp(
        registerEmail,
        password,
        sanitizeDisplayName(displayName),
        cleanUsername,
        cleanRecoveryCode,
        accountMode
      );
      if (result.needsEmailConfirmation) {
        setInfo('Konto erstellt. Du kannst dich jetzt anmelden.');
        setTab('login');
        setLoginUsername(cleanUsername);
        setUsername('');
        setPassword('');
      } else {
        void promptPushAfterLogin();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registrierung fehlgeschlagen.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const handleReset = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busyRef.current) return;
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError('Bitte gib deine E-Mail-Adresse ein.');
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      setError('Bitte gib eine gültige E-Mail-Adresse ein, z. B. name@domain.de.');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await requestPasswordReset(cleanEmail);
      setInfo(
        'Wenn ein Konto für diese E-Mail-Adresse existiert, senden wir dir einen Link zum Zurücksetzen des Passworts.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Link konnte nicht gesendet werden.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const handleCodeReset = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busyRef.current) return;
    if (!sanitizeUsername(resetUsername) || !resetCode.trim() || !resetNewPassword) {
      setError('Bitte gib Benutzername, Wiederherstellungscode und neues Passwort ein.');
      return;
    }
    const passwordError = validatePassword(resetNewPassword);
    if (passwordError) {
      setError(passwordError);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await resetPasswordWithCode(resetUsername, resetCode, resetNewPassword);
      setTab('login');
      setResetMode(false);
      setLoginUsername(sanitizeUsername(resetUsername));
      setPassword('');
      setResetUsername('');
      setResetCode('');
      setResetNewPassword('');
      setRecoveryCode('');
      setInfo('Passwort wurde geändert. Du kannst dich jetzt mit dem neuen Passwort anmelden.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Passwort konnte nicht zurückgesetzt werden.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const tabClass = (active: boolean) =>
    `sy-tap flex-1 rounded-full px-2 py-2.5 text-xs font-bold transition-colors ${
      active
        ? 'bg-brand text-white shadow-[0_8px_20px_rgba(106,90,249,0.35)]'
        : 'text-mist hover:text-snow'
    }`;

  return (
    <div className="sse-shell-bg sy-safe-x flex min-h-[100dvh] flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 pb-2 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6">
        <Logo />
        <span className="sse-badge hidden sm:inline-flex">www.staryak.chat</span>
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-8 px-4 py-6 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:py-10">
        <section className="flex flex-col gap-4">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.28em] text-brand-soft">
            StarYak Studios Entwicklungen
          </p>
          <h1 className="max-w-xl text-4xl font-extrabold leading-[1.05] tracking-tight text-snow sm:text-5xl">
            Ein Chat. <span className="text-brand-soft">Egal, welche App deine Freunde haben.</span>
          </h1>
          <p className="max-w-lg text-base leading-relaxed text-mist">
            Schick einen Link, und deine Freunde schreiben mit. Niemand muss etwas installieren.
          </p>
          <ul className="mt-2 grid gap-2.5 text-sm leading-relaxed text-mist sm:max-w-lg">
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand/20 text-brand-soft">
                <MessageCircle className="h-3.5 w-3.5" />
              </span>
              Private Chats und Gruppen für Mitglieder und eingeladene Gäste.
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand/20 text-brand-soft">
                <Link2 className="h-3.5 w-3.5" />
              </span>
              Freunde kommen per Gast-Link im Browser dazu, auch ohne Konto.
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand/20 text-brand-soft">
                <Gamepad2 className="h-3.5 w-3.5" />
              </span>
              Mitspieler finden und sofort im Gruppenchat schreiben.
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand/20 text-brand-soft">
                <QrCode className="h-3.5 w-3.5" />
              </span>
              Am PC anmelden, indem du einen QR-Code mit dem Handy scannst.
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand/20 text-brand-soft">
                <ShieldCheck className="h-3.5 w-3.5" />
              </span>
              Sprach- und Videoanrufe direkt im Chat.
            </li>
          </ul>
          <AppDownloads className="mt-2" />
        </section>

        <section className="sse-card w-full max-w-md justify-self-center p-5 sm:p-7 lg:justify-self-end">
          <div className="mb-5 flex rounded-full border border-line bg-night-2 p-1" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'login'}
              onClick={() => switchTab('login')}
              className={tabClass(tab === 'login')}
            >
              Anmelden
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'register'}
              onClick={() => switchTab('register')}
              className={tabClass(tab === 'register')}
            >
              Konto erstellen
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'qr'}
              onClick={() => switchTab('qr')}
              className={tabClass(tab === 'qr')}
            >
              QR-Login
            </button>
          </div>

          {!online ? (
            <ConnectionBanner online={online} connection="offline" />
          ) : null}
          {error ? (
            <Alert tone="error" className="mb-3">
              {error}
            </Alert>
          ) : null}
          {info ? (
            <Alert tone="success" className="mb-3">
              {info}
            </Alert>
          ) : null}

          {tab === 'login' ? (
            resetMode ? (
              <div className="flex flex-col gap-3">
              <form onSubmit={handleReset} className="flex flex-col gap-3">
                <div>
                  <label className="sse-input-label" htmlFor="reset-email">
                    E-Mail-Adresse
                  </label>
                  <input
                    id="reset-email"
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    dir="ltr"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className="sse-input"
                    placeholder="name@domain.de"
                    disabled={busy}
                    required
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy || !online}
                  className="sse-btn-primary sy-tap min-h-[52px] w-full text-base"
                >
                  {busy ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <KeyRound className="h-5 w-5" />
                  )}
                  Reset-Link senden
                </button>
              </form>
                <div className="my-1 flex items-center gap-3">
                  <span className="h-px flex-1 bg-line" />
                  <span className="text-[11px] font-semibold text-mist">oder ohne E-Mail</span>
                  <span className="h-px flex-1 bg-line" />
                </div>
                <form onSubmit={handleCodeReset} className="flex flex-col gap-3">
                  <div>
                    <label className="sse-input-label" htmlFor="reset-username">
                      Benutzername
                    </label>
                    <input
                      id="reset-username"
                      autoComplete="username"
                      autoCapitalize="none"
                      value={resetUsername}
                      onChange={(event) => setResetUsername(event.target.value)}
                      className="sse-input"
                      placeholder="benutzername"
                      disabled={busy}
                      required
                    />
                  </div>
                  <div>
                    <label className="sse-input-label" htmlFor="reset-code">
                      Wiederherstellungscode
                    </label>
                    <input
                      id="reset-code"
                      autoComplete="off"
                      autoCapitalize="characters"
                      value={resetCode}
                      onChange={(event) => setResetCode(event.target.value.toUpperCase())}
                      className="sse-input"
                      placeholder="Dein Wiederherstellungscode"
                      maxLength={32}
                      disabled={busy}
                      required
                    />
                  </div>
                  <div>
                    <label className="sse-input-label" htmlFor="reset-new-password">
                      Neues Passwort
                    </label>
                    <input
                      id="reset-new-password"
                      type="password"
                      autoComplete="new-password"
                      value={resetNewPassword}
                      onChange={(event) => setResetNewPassword(event.target.value)}
                      className="sse-input"
                      placeholder="Mindestens 6 Zeichen"
                      minLength={6}
                      disabled={busy}
                      required
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy || !online}
                    className="sse-btn-secondary sy-tap min-h-[52px] w-full text-base"
                  >
                    {busy ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      <KeyRound className="h-5 w-5" />
                    )}
                    Passwort zurücksetzen
                  </button>
                </form>
                <button
                  type="button"
                  onClick={() => {
                    setResetMode(false);
                    setError(null);
                    setInfo(null);
                  }}
                  className="sse-btn-ghost sy-tap w-full"
                >
                  Zurück zur Anmeldung
                </button>
              </div>
            ) : (
              <form onSubmit={handleLogin} className="flex flex-col gap-3">
                <div>
                  <label className="sse-input-label" htmlFor="login-username">
                    Benutzername
                  </label>
                                      <input
                      id="login-username"
                      autoComplete="username"
                      autoCapitalize="none"
                      dir="auto"
                      value={loginUsername}
                    onChange={(event) => setLoginUsername(event.target.value)}
                    className="sse-input"
                    placeholder="benutzername"
                    disabled={busy}
                    required
                  />
                </div>
                <div>
                  <label className="sse-input-label" htmlFor="login-password">
                    Passwort
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      className="sse-input pr-12"
                      placeholder="Dein Passwort"
                      disabled={busy}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((value) => !value)}
                      className="sse-icon-btn sy-tap absolute right-1 top-1/2 -translate-y-1/2"
                      aria-label={showPassword ? 'Passwort verbergen' : 'Passwort anzeigen'}
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setResetMode(true);
                      setError(null);
                      setInfo(null);
                    }}
                    className="text-xs font-semibold text-brand-soft hover:underline"
                  >
                    Passwort vergessen?
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={busy || !online}
                  className="sse-btn-primary sy-tap min-h-[52px] w-full text-base"
                >
                  {busy ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <LogIn className="h-5 w-5" />
                  )}
                  Anmelden
                </button>
              </form>
            )
          ) : null}

          {tab === 'register' ? (
            <form onSubmit={handleRegister} className="flex flex-col gap-3">
              <div>
                <label className="sse-input-label" htmlFor="register-name">
                  Anzeigename
                </label>
                <input
                  id="register-name"
                  autoComplete="name"
                  dir="auto"
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  className="sse-input"
                  placeholder="Dein Name"
                  maxLength={60}
                  disabled={busy}
                />
              </div>
              <div>
                <label className="sse-input-label" htmlFor="register-username">
                  Benutzername
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-brand-soft">
                    @
                  </span>
                  <input
                    id="register-username"
                    autoComplete="username"
                    autoCapitalize="none"
                    dir="ltr"
                    value={username}
                    onChange={(event) => setUsername(sanitizeUsername(event.target.value))}
                    className="sse-input pl-8"
                    placeholder="benutzername"
                    maxLength={20}
                    disabled={busy}
                    required
                  />
                </div>
                <p className="mt-1 text-xs text-mist">
                  Unter diesem Namen finden dich andere für private Chats. 3–20 Zeichen:
                  Kleinbuchstaben, Zahlen und _.
                </p>
              </div>
              <div>
                <label className="sse-input-label" htmlFor="register-password">
                  Passwort
                </label>
                <div className="relative">
                  <input
                    id="register-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    className="sse-input pr-12"
                    placeholder="Mindestens 6 Zeichen"
                    minLength={6}
                    disabled={busy}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((value) => !value)}
                    className="sse-icon-btn sy-tap absolute right-1 top-1/2 -translate-y-1/2"
                    aria-label={showPassword ? 'Passwort verbergen' : 'Passwort anzeigen'}
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
              <div>
                <label className="sse-input-label" htmlFor="register-recovery-code">
                  Wiederherstellungscode
                </label>
                <input
                  id="register-recovery-code"
                  autoComplete="off"
                  autoCapitalize="characters"
                  value={recoveryCode}
                  onChange={(event) => setRecoveryCode(event.target.value.toUpperCase())}
                  className="sse-input"
                  placeholder="Mindestens 8 Zeichen"
                  minLength={8}
                  maxLength={32}
                  disabled={busy}
                  required
                />
                <p className="mt-1 text-xs text-mist">
                  Merke dir diesen Code gut. Damit kannst du dein Passwort ohne E-Mail zurücksetzen.
                </p>
              </div>
              <RegisterExtras
                mode={accountMode}
                onMode={setAccountMode}
                email={registerEmail}
                onEmail={setRegisterEmail}
                disabled={busy}
              />
              <p className="text-xs leading-relaxed text-mist">
                Danach bist du direkt angemeldet und meldest dich künftig mit Benutzername und
                Passwort an.
              </p>
              <button
                type="submit"
                disabled={busy || !online}
                className="sse-btn-primary sy-tap min-h-[52px] w-full text-base"
              >
                {busy ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <UserPlus className="h-5 w-5" />
                )}
                Konto erstellen
              </button>
            </form>
          ) : null}

          {tab === 'qr' ? (
            <QrLoginPanel direction="from-mobile" />
          ) : null}
        </section>
      </main>

      <footer className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-2 px-4 py-5 text-center text-xs text-mist sm:flex-row sm:px-6 sm:text-left">
        <p>
          © {new Date().getFullYear()} StarYak Studios Entwicklungen ·{' '}
          <a
            href={OPERATOR_URL}
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-brand-soft hover:underline"
          >
            sseasum.eu
          </a>
        </p>
        <div className="flex flex-wrap justify-center gap-4">
          <a
            href={SITE_URL}
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-brand-soft hover:underline"
          >
            www.staryak.chat
          </a>
        </div>
      </footer>
    </div>
  );
};
