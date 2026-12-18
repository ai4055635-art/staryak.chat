import React, { useEffect, useState } from 'react';
import {
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogIn,
  MessageCircle,
  QrCode,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../state/AuthContext';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { IOS_INSTALL_URL, OPERATOR_URL, SITE_URL, supabase } from '../lib/supabase';
import { Logo } from '../components/Logo';
import { QrLoginPanel } from '../components/QrLoginPanel';
import { Alert, ConfigMissingState, ConnectionBanner } from '../components/StateViews';

type AuthTab = 'login' | 'register' | 'qr';

export const WebAuthScreen: React.FC = () => {
  const { status, signIn, signUp, resendConfirmation, requestPasswordReset } = useAuth();
  const online = useNetworkStatus();

  const [tab, setTab] = useState<AuthTab>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [resetMode, setResetMode] = useState(false);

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
    if (!email.trim() || !password) {
      setError('Bitte gib E-Mail-Adresse und Passwort ein.');
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await signIn(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Anmeldung fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !password) {
      setError('Bitte gib E-Mail-Adresse und Passwort ein.');
      return;
    }
    if (password.length < 6) {
      setError('Das Passwort muss mindestens 6 Zeichen lang sein.');
      return;
    }
    const cleanUsername = username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(cleanUsername)) {
      setError(
        'Der Benutzername muss 3 bis 20 Zeichen haben und darf nur Kleinbuchstaben, Zahlen und _ enthalten.'
      );
      return;
    }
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
          throw new Error('Dieser Benutzername ist bereits vergeben.');
        }
      }
      const result = await signUp(email, password, displayName, cleanUsername);
      if (result.needsEmailConfirmation) {
        setInfo(
          `Konto erstellt. Wir haben dir eine Bestätigungs-E-Mail an ${email.trim()} gesendet. Bitte bestätige deine Adresse und melde dich danach an.`
        );
        setTab('login');
        setPassword('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registrierung fehlgeschlagen.');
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

  const handleReset = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!email.trim()) {
      setError('Bitte gib deine E-Mail-Adresse ein.');
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await requestPasswordReset(email);
      setInfo(
        'Wenn ein Konto für diese E-Mail-Adresse existiert, senden wir dir einen Link zum Zurücksetzen des Passworts.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Link konnte nicht gesendet werden.');
    } finally {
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
    <div className="sse-shell-bg flex min-h-[100dvh] flex-col">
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
            Dein Messenger. <span className="text-brand-soft">Dunkel. Klar. Verbunden.</span>
          </h1>
          <p className="max-w-lg text-base leading-relaxed text-mist">
            StarYak Chat verbindet Web und Android-App in Echtzeit – mit Supabase als einziger
            Datenquelle, klarem Violett-Design und sicherem QR-Login.
          </p>
          <ul className="mt-2 grid gap-2.5 text-sm leading-relaxed text-mist sm:max-w-lg">
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand/20 text-brand-soft">
                <MessageCircle className="h-3.5 w-3.5" />
              </span>
              Private Chats nur für Mitglieder, Profile und Nachrichten direkt aus Supabase.
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand/20 text-brand-soft">
                <QrCode className="h-3.5 w-3.5" />
              </span>
              QR-Login zwischen Web-Anmeldung und der StarYak-App für Android.
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand/20 text-brand-soft">
                <ShieldCheck className="h-3.5 w-3.5" />
              </span>
              Klare Lade-, Leer- und Fehlerzustände – alle Inhalte kommen aus Supabase.
            </li>
          </ul>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
            <a
              href={IOS_INSTALL_URL}
              target="_blank"
              rel="noreferrer"
              className="sse-btn-secondary sy-tap inline-flex min-h-[48px] w-fit items-center justify-center gap-2 px-5 text-sm"
            >
              <Download className="h-4 w-4" />
              StarYak Chat für iOS installieren
            </a>
            <span className="text-xs leading-relaxed text-mist">
              Lädt das iOS-Installationsprofil für die mobile Ansicht herunter.
            </span>
          </div>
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
              </form>
            ) : (
              <form onSubmit={handleLogin} className="flex flex-col gap-3">
                <div>
                  <label className="sse-input-label" htmlFor="login-email">
                    E-Mail-Adresse
                  </label>
                  <input
                    id="login-email"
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
                <button
                  type="button"
                  onClick={() => void handleResend()}
                  disabled={busy || !online}
                  className="sse-btn-ghost sy-tap w-full text-sm"
                >
                  Bestätigungs-E-Mail erneut senden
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
                  Unter diesem Namen finden dich andere für private Chats. 3–20 Zeichen:
                  Kleinbuchstaben, Zahlen und _.
                </p>
              </div>
              <div>
                <label className="sse-input-label" htmlFor="register-email">
                  E-Mail-Adresse
                </label>
                <input
                  id="register-email"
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
              <p className="text-xs leading-relaxed text-mist">
                Nach der Registrierung senden wir dir eine Bestätigungs-E-Mail. Die Anmeldung ist
                erst nach der Bestätigung möglich.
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
