import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  KeyRound,
  Loader2,
  LogOut,
  QrCode,
  Save,
  ScanLine,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../state/AuthContext';
import { OPERATOR_URL, SITE_URL, supabase } from '../lib/supabase';
import { mapDataError } from '../lib/errors';
import { formatDate } from '../lib/format';
import { encryptSessionTokens, parseQrLoginContent } from '../lib/qrCrypto';
import {
  createSupportPin,
  getSupportStatus,
  revokeSupportAccess,
  type SupportStatus,
} from '../lib/support';
import {
  disablePush,
  enablePush,
  getPushPermission,
  isPushEnabled,
  isNativePushAvailable,
  isPushSupported,
  type PushPermissionState,
} from '../lib/push';
import { accountModeLabel, type AccountMode } from '../lib/modes';
import { Avatar } from './Avatar';
import { AppDownloads } from './AppDownloads';
import { InviteCard } from './InviteCard';
import { ModeSelector } from './ModeSelector';
import { QrLoginPanel } from './QrLoginPanel';
import { QrScanner, type QrScanResult } from './QrScanner';
import { Alert, ErrorState } from './StateViews';
import {
  ABOUT_MAX,
  clampCodePoints,
  isValidUsername,
  sanitizeAbout,
  sanitizeDisplayName,
  sanitizeUsername,
  unicodeLength,
} from '../lib/validation';
import { isPrivateRelayEmail } from '../lib/validation';

interface ProfilePanelProps {
  variant: 'web' | 'mobile';
  platform?: 'android' | 'ios';
}

export const ProfilePanel: React.FC<ProfilePanelProps> = ({ variant, platform = 'android' }) => {
  const {
    user,
    profile,
    profileLoading,
    profileError,
    updateProfile,
    updateUsername,
    setAccountMode,
    setRecoveryCode,
    refreshProfile,
    signOut,
  } = useAuth();

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [about, setAbout] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveOk, setSaveOk] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [modeSaving, setModeSaving] = useState(false);
  const [modeError, setModeError] = useState<string | null>(null);
  const [modeOk, setModeOk] = useState(false);
  const [pushPermission, setPushPermission] = useState<PushPermissionState | 'loading'>('loading');
  const [pushEnabled, setPushEnabled] = useState(false);
  const [nativePush, setNativePush] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);
  const [pushOk, setPushOk] = useState<string | null>(null);
  const [recoveryCode, setRecoveryCodeInput] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recoveryOk, setRecoveryOk] = useState(false);
  const [supportStatus, setSupportStatus] = useState<SupportStatus | null>(null);
  const [supportPin, setSupportPin] = useState<{ pin: string; expiresAt: string } | null>(null);
  const [supportBusy, setSupportBusy] = useState(false);
  const [supportError, setSupportError] = useState<string | null>(null);
  const [supportOk, setSupportOk] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    setDisplayName(profile.display_name || '');
    setUsername(profile.username || '');
    setAbout(profile.about || '');
    setAvatarUrl(profile.avatar_url || '');
  }, [profile]);

  useEffect(() => {
    let active = true;
    void getSupportStatus()
      .then((status) => {
        if (active) setSupportStatus(status);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!saveOk) return;
    const timer = window.setTimeout(() => setSaveOk(false), 3500);
    return () => window.clearTimeout(timer);
  }, [saveOk]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (isNativePushAvailable()) {
        if (active) {
          setNativePush(true);
          setPushPermission('granted');
          setPushEnabled(true);
        }
        return;
      }
      if (!isPushSupported()) {
        if (active) setPushPermission('unsupported');
        return;
      }
      const permission = getPushPermission();
      const enabled = await isPushEnabled();
      if (!active) return;
      setPushPermission(permission);
      setPushEnabled(enabled);
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const handleEnablePush = async () => {
    setPushBusy(true);
    setPushError(null);
    setPushOk(null);
    try {
      const permission = await enablePush();
      setPushPermission(permission);
      if (permission === 'granted') {
        setPushEnabled(true);
        setPushOk('Push-Benachrichtigungen sind aktiv.');
      } else if (permission === 'denied') {
        setPushEnabled(false);
        setPushError(
          'Benachrichtigungen sind im Browser blockiert. Erlaube sie in den Browser-Einstellungen für diese Seite und versuche es erneut.'
        );
      } else {
        setPushEnabled(false);
        setPushOk('Die Benachrichtigungs-Erlaubnis wurde nicht erteilt.');
      }
    } catch (err) {
      setPushError(
        err instanceof Error ? err.message : 'Push-Benachrichtigungen konnten nicht aktiviert werden.'
      );
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisablePush = async () => {
    setPushBusy(true);
    setPushError(null);
    setPushOk(null);
    try {
      await disablePush();
      setPushEnabled(false);
      setPushPermission(getPushPermission());
      setPushOk('Push-Benachrichtigungen sind ausgeschaltet.');
    } catch (err) {
      setPushError(
        err instanceof Error ? err.message : 'Push-Benachrichtigungen konnten nicht ausgeschaltet werden.'
      );
    } finally {
      setPushBusy(false);
    }
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (savingRef.current) return;
    const cleanName = sanitizeDisplayName(displayName);
    if (!cleanName) {
      setSaveError('Bitte gib einen Anzeigenamen ein.');
      return;
    }
    const cleanUsername = sanitizeUsername(username);
    if (!isValidUsername(cleanUsername)) {
      setSaveError(
        'Der Benutzername muss 3 bis 20 Zeichen haben und darf nur Kleinbuchstaben, Zahlen und _ enthalten.'
      );
      return;
    }
    const cleanAbout = sanitizeAbout(about);
    const cleanAvatar = clampCodePoints((avatarUrl || '').trim(), 500);
    if (cleanAvatar && !/^https?:\/\//i.test(cleanAvatar)) {
      setSaveError('Die Avatar-URL muss mit http:// oder https:// beginnen.');
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    setSaveOk(false);
    try {
      if (cleanUsername !== (profile?.username || '')) {
        await updateUsername(cleanUsername);
      }
      await updateProfile({ display_name: cleanName, about: cleanAbout, avatar_url: cleanAvatar });
      setDisplayName(cleanName);
      setAbout(cleanAbout);
      setSaveOk(true);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Profil konnte nicht gespeichert werden.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    setSignOutError(null);
    try {
      await signOut();
    } catch (err) {
      setSignOutError(err instanceof Error ? err.message : 'Abmelden fehlgeschlagen.');
      setSigningOut(false);
    }
  };

  const handleModeChange = async (mode: AccountMode) => {
    if (mode === profile?.account_mode || modeSaving) return;
    setModeSaving(true);
    setModeError(null);
    setModeOk(false);
    try {
      await setAccountMode(mode);
      setModeOk(true);
    } catch (err) {
      setModeError(
        err instanceof Error ? err.message : 'Bereich konnte nicht gespeichert werden.'
      );
    } finally {
      setModeSaving(false);
    }
  };

  const handleCreateSupportPin = async () => {
    setSupportBusy(true);
    setSupportError(null);
    setSupportOk(null);
    try {
      const result = await createSupportPin();
      setSupportPin(result);
      setSupportOk('Support-PIN erstellt. Sie ist 15 Minuten gültig und nur einmal nutzbar.');
      setSupportStatus(await getSupportStatus().catch(() => supportStatus));
    } catch (err) {
      setSupportError(
        err instanceof Error ? err.message : 'Support-PIN konnte nicht erstellt werden.'
      );
    } finally {
      setSupportBusy(false);
    }
  };

  const handleRevokeSupport = async () => {
    setSupportBusy(true);
    setSupportError(null);
    setSupportOk(null);
    try {
      await revokeSupportAccess();
      setSupportPin(null);
      setSupportOk('Support-Zugriff widerrufen. Aktive PIN und laufende Sitzung sind beendet.');
      setSupportStatus(await getSupportStatus().catch(() => null));
    } catch (err) {
      setSupportError(
        err instanceof Error ? err.message : 'Support-Zugriff konnte nicht widerrufen werden.'
      );
    } finally {
      setSupportBusy(false);
    }
  };

  const handleSaveRecoveryCode = async (event: React.FormEvent) => {
    event.preventDefault();
    const clean = recoveryCode.trim().toUpperCase();
    if (clean.length < 8 || clean.length > 32) {
      setRecoveryError('Der Wiederherstellungscode muss 8 bis 32 Zeichen haben.');
      setRecoveryOk(false);
      return;
    }
    setRecoveryBusy(true);
    setRecoveryError(null);
    setRecoveryOk(false);
    try {
      await setRecoveryCode(clean);
      setRecoveryCodeInput('');
      setRecoveryOk(true);
    } catch (err) {
      setRecoveryError(
        err instanceof Error ? err.message : 'Wiederherstellungscode konnte nicht gespeichert werden.'
      );
    } finally {
      setRecoveryBusy(false);
    }
  };

  const handleConfirmWebLogin = async (raw: string): Promise<QrScanResult> => {
    if (!supabase) return { ok: false, message: 'Supabase ist nicht konfiguriert.' };
    const credentials = parseQrLoginContent(raw);
    if (!credentials) {
      return { ok: false, message: 'Das ist kein gültiger StarYak-Login-Code.' };
    }
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const session = sessionData.session;
    if (sessionError || !session?.access_token || !session.refresh_token) {
      return {
        ok: false,
        message: 'Deine Sitzung konnte nicht gelesen werden. Bitte melde dich erneut an.',
      };
    }
    try {
      const payload = await encryptSessionTokens(
        { access_token: session.access_token, refresh_token: session.refresh_token },
        credentials.secret
      );
      const { data, error } = await supabase.rpc('qr_submit_session', {
        p_token: credentials.token,
        p_payload: payload,
      });
      if (error) {
        return {
          ok: false,
          message: mapDataError(error, 'Web-Anmeldung konnte nicht bestätigt werden.'),
        };
      }
      if (data !== true) {
        return {
          ok: false,
          message:
            'QR-Code ist abgelaufen oder wurde bereits verwendet. Generiere im Browser einen neuen Code.',
        };
      }
      return {
        ok: true,
        message: 'Web-Anmeldung bestätigt. Das Browser-Fenster wird jetzt angemeldet.',
      };
    } catch (err) {
      if (err instanceof Error && err.message === 'crypto_unavailable') {
        return {
          ok: false,
          message:
            'Die Verschlüsselung für den QR-Login benötigt eine sichere HTTPS-Verbindung.',
        };
      }
      return {
        ok: false,
        message: mapDataError(err, 'Web-Anmeldung konnte nicht bestätigt werden.'),
      };
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <div>
        <p className="text-[11px] font-extrabold uppercase tracking-[0.24em] text-brand-soft">
          Profil
        </p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-snow">Mein Konto</h1>
        <p className="mt-1 text-sm text-mist">So sehen dich andere in StarYak Chat.</p>
      </div>

      {profileLoading && !profile ? (
        <div className="sse-card flex flex-col gap-3 p-5">
          <div className="sse-skeleton h-16 w-16 rounded-full" />
          <div className="sse-skeleton h-4 w-1/3" />
          <div className="sse-skeleton h-3 w-1/2" />
        </div>
      ) : profileError && !profile ? (
        <div className="sse-card">
          <ErrorState
            title="Profil konnte nicht geladen werden"
            text={profileError}
            onRetry={() => void refreshProfile()}
          />
        </div>
      ) : (
        <section className="sse-card overflow-hidden">
          <div className="h-20 bg-gradient-to-r from-brand/70 via-brand to-brand-soft/70" />
          <div className="px-5 pb-5">
            <div className="-mt-9 flex items-end justify-between gap-3">
              <Avatar
                name={profile?.display_name || user?.email}
                src={profile?.avatar_url}
                size="xl"
                className="ring-4 ring-panel"
              />
              <span className="sse-badge mb-1">
                <ShieldCheck className="h-3.5 w-3.5" />
                StarYak-Konto
              </span>
            </div>
            <h2 className="mt-3 truncate text-xl font-extrabold text-snow" dir="auto">
              {profile?.display_name || 'Kein Anzeigename'}
            </h2>
            <p className="truncate text-sm font-semibold text-brand-soft">
              {profile?.username ? `@${profile.username}` : 'Kein Benutzername'}
            </p>
            <p className="truncate text-sm text-mist">
              {user?.email
                ? isPrivateRelayEmail(user.email)
                  ? `${user.email} (Apple Relay – verborgen)`
                  : user.email
                : '–'}
            </p>
            {profile?.about ? (
              <p className="sy-text-safe mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed text-mist" dir="auto">
                {profile.about}
              </p>
            ) : null}
            <p className="mt-3 text-xs text-mist">
              Mitglied seit {formatDate(profile?.created_at)}
            </p>
          </div>
        </section>
      )}

      <section className="sse-card flex flex-col gap-3 p-5">
        <h3 className="text-base font-extrabold text-snow">Profil bearbeiten</h3>
        {profileError && profile ? <Alert tone="warn">{profileError}</Alert> : null}
        <form onSubmit={handleSave} className="flex flex-col gap-3">
          <div>
            <label className="sse-input-label" htmlFor="profile-display-name">
              Anzeigename
            </label>
            <input
              id="profile-display-name"
              dir="auto"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              className="sse-input"
              placeholder="Dein Name"
              maxLength={60}
              disabled={saving}
            />
          </div>
          <div>
            <label className="sse-input-label" htmlFor="profile-username">
              Benutzername
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-brand-soft">
                @
              </span>
              <input
                id="profile-username"
                autoCapitalize="none"
                dir="ltr"
                value={username}
                onChange={(event) => setUsername(sanitizeUsername(event.target.value))}
                className="sse-input pl-8"
                placeholder="benutzername"
                maxLength={20}
                disabled={saving}
              />
            </div>
            <p className="mt-1 text-xs text-mist">
              Andere finden dich nur über diesen genauen Benutzernamen für private Chats.
            </p>
          </div>
          <div>
            <label className="sse-input-label" htmlFor="profile-about">
              Über mich
            </label>
            <textarea
              id="profile-about"
              dir="auto"
              value={about}
              onChange={(event) => setAbout(event.target.value)}
              className="sse-input sy-text-safe resize-none"
              placeholder="Kurz über dich (optional)"
              rows={2}
              maxLength={ABOUT_MAX}
              disabled={saving}
            />
            <p className="mt-1 text-right text-[11px] text-mist" aria-live="polite">
              {unicodeLength(about)}/{ABOUT_MAX} Zeichen
            </p>
          </div>
          <div>
            <label className="sse-input-label" htmlFor="profile-avatar-url">
              Avatar-URL (optional)
            </label>
            <input
              id="profile-avatar-url"
              type="url"
              inputMode="url"
              dir="ltr"
              value={avatarUrl}
              onChange={(event) => setAvatarUrl(event.target.value)}
              className="sse-input"
              placeholder="https://…"
              maxLength={500}
              disabled={saving}
            />
          </div>
          {saveError ? <Alert tone="error">{saveError}</Alert> : null}
          {saveOk ? <Alert tone="success">Profil gespeichert.</Alert> : null}
          <div className="flex justify-end">
            <button type="submit" disabled={saving || !user} className="sse-btn-primary sy-tap">
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Profil speichern
            </button>
          </div>
        </form>
      </section>

      <InviteCard username={profile?.username ?? null} />

      {variant === 'web' ? <AppDownloads className="sse-card p-5" /> : null}

      <section className="sse-card flex flex-col gap-3 p-5">
        <div>
          <h3 className="text-base font-extrabold text-snow">Wiederherstellungscode</h3>
          <p className="mt-1 text-sm leading-relaxed text-mist">
            Mit Benutzername und diesem Code kannst du dein Passwort ohne E-Mail zurücksetzen.
            Du kannst ihn hier setzen oder jederzeit ändern.
          </p>
        </div>
        <form onSubmit={(event) => void handleSaveRecoveryCode(event)} className="flex flex-col gap-3">
          <div>
            <label className="sse-input-label" htmlFor="profile-recovery-code">
              Neuer Wiederherstellungscode
            </label>
            <input
              id="profile-recovery-code"
              autoComplete="off"
              autoCapitalize="characters"
              value={recoveryCode}
              onChange={(event) => setRecoveryCodeInput(event.target.value.toUpperCase())}
              className="sse-input"
              placeholder="8 bis 32 Zeichen"
              minLength={8}
              maxLength={32}
              disabled={recoveryBusy}
              required
            />
            <p className="mt-1 text-xs text-mist">
              Merke dir den Code gut. Er wird verschlüsselt gespeichert und nicht angezeigt.
            </p>
          </div>
          {recoveryError ? <Alert tone="error">{recoveryError}</Alert> : null}
          {recoveryOk ? <Alert tone="success">Wiederherstellungscode gespeichert.</Alert> : null}
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={recoveryBusy || !user}
              className="sse-btn-primary sy-tap"
            >
              {recoveryBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <KeyRound className="h-4 w-4" />
              )}
              Code speichern
            </button>
          </div>
        </form>
      </section>

      <section className="sse-card flex flex-col gap-3 p-5">
        <div>
          <h3 className="text-base font-extrabold text-snow">Support-Zugriff</h3>
          <p className="mt-1 text-sm leading-relaxed text-mist">
            Erlaube dem Support einmalig einen lesenden Einblick in dein Konto. Die 6-stellige
            Support-PIN ist 15 Minuten gültig und nur einmal nutzbar. Teile sie nur dem Support
            mit, dem du Zugriff geben willst.
          </p>
        </div>
        {supportError ? <Alert tone="error">{supportError}</Alert> : null}
        {supportOk ? <Alert tone="success">{supportOk}</Alert> : null}
        {supportPin ? (
          <Alert tone="warn">
            <span className="font-extrabold">Support-PIN: {supportPin.pin}</span>
            <br />
            Gültig bis{' '}
            {new Date(supportPin.expiresAt).toLocaleTimeString('de-DE', {
              hour: '2-digit',
              minute: '2-digit',
            })}{' '}
            Uhr. Wird nur einmal angezeigt.
          </Alert>
        ) : supportStatus?.activePinExpiresAt ? (
          <p className="text-xs text-mist">
            Aktive Support-PIN bis{' '}
            {new Date(supportStatus.activePinExpiresAt).toLocaleTimeString('de-DE', {
              hour: '2-digit',
              minute: '2-digit',
            })}{' '}
            Uhr.
          </p>
        ) : null}
        {supportStatus?.activeSessionExpiresAt ? (
          <p className="text-xs text-mist">
            Eine Support-Sitzung ist aktiv bis{' '}
            {new Date(supportStatus.activeSessionExpiresAt).toLocaleTimeString('de-DE', {
              hour: '2-digit',
              minute: '2-digit',
            })}{' '}
            Uhr.
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCreateSupportPin()}
            disabled={supportBusy || !user}
            className="sse-btn-primary sy-tap min-h-[48px]"
          >
            {supportBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <KeyRound className="h-4 w-4" />
            )}
            Support-Zugriff erlauben
          </button>
          <button
            type="button"
            onClick={() => void handleRevokeSupport()}
            disabled={supportBusy || !user}
            className="sse-btn-secondary sy-tap min-h-[48px]"
          >
            Zugriff sofort widerrufen
          </button>
        </div>
        {supportStatus?.lastAccess ? (
          <p className="text-xs leading-relaxed text-mist">
            Letzter Support-Zugriff:{' '}
            {new Date(supportStatus.lastAccess.started_at).toLocaleString('de-DE', {
              dateStyle: 'medium',
              timeStyle: 'short',
            })}
            {supportStatus.lastAccess.staff_email
              ? ` durch ${supportStatus.lastAccess.staff_email}`
              : ''}
            {supportStatus.lastAccess.ended_at ? ' (beendet)' : ' (aktiv)'}
          </p>
        ) : (
          <p className="text-xs text-mist">Noch kein Support-Zugriff.</p>
        )}
      </section>

      <section className="sse-card flex flex-col gap-3 p-5">
        <div>
          <h3 className="text-base font-extrabold text-snow">Wofür nutzt du StarYak?</h3>
          <p className="mt-1 text-sm leading-relaxed text-mist">
            Aktuell: {accountModeLabel(profile?.account_mode ?? null)}. Alles ist
            kostenlos. Deine Chats bleiben erhalten.
          </p>
        </div>
        {modeError ? <Alert tone="error">{modeError}</Alert> : null}
        {modeOk ? <Alert tone="success">Bereich gespeichert.</Alert> : null}
        <ModeSelector
          value={profile?.account_mode ?? null}
          onSelect={(mode) => void handleModeChange(mode)}
          disabled={modeSaving}
        />
      </section>

      <section className="sse-card flex flex-col gap-3 p-5">
        <div>
          <h3 className="text-base font-extrabold text-snow">Benachrichtigungen</h3>
          <p className="mt-1 text-sm leading-relaxed text-mist">
            Push-Benachrichtigungen melden neue Nachrichten und verpasste Anrufe, auch wenn die App
            geschlossen ist. Sie gelten nur für diesen Browser auf diesem Gerät.
          </p>
        </div>
        {nativePush ? (
          <Alert tone="success">
            Push-Benachrichtigungen sind in dieser App aktiv und werden auch im Hintergrund
            zugestellt.
          </Alert>
        ) : pushPermission === 'loading' ? (
          <p className="text-sm text-mist">Status wird geprüft…</p>
        ) : pushPermission === 'unsupported' ? (
          <Alert tone="warn">
            Dieser Browser oder diese App-Ansicht unterstützt keine Push-Benachrichtigungen. Nutze
            dafür einen aktuellen Browser wie Chrome auf Android oder am Computer. Auf dem iPhone
            fügst du die Seite zuerst zum Home-Bildschirm hinzu, um Push zu erlauben.
          </Alert>
        ) : (
          <>
            {pushPermission === 'denied' ? (
              <Alert tone="warn">
                Benachrichtigungen sind für diese Seite im Browser blockiert. Erlaube sie in den
                Browser-Einstellungen und lade die Seite neu.
              </Alert>
            ) : null}
            {pushError ? <Alert tone="error">{pushError}</Alert> : null}
            {pushOk ? <Alert tone="success">{pushOk}</Alert> : null}
            <div className="flex flex-wrap items-center gap-3">
              <span
                className={`sse-badge ${pushEnabled ? 'text-success' : 'text-mist'}`}
              >
                {pushEnabled ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
                {pushEnabled ? 'Aktiv' : 'Aus'}
              </span>
              {pushEnabled ? (
                <button
                  type="button"
                  onClick={() => void handleDisablePush()}
                  disabled={pushBusy}
                  className="sse-btn-secondary sy-tap min-h-[48px]"
                >
                  {pushBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <BellOff className="h-4 w-4" />
                  )}
                  Benachrichtigungen ausschalten
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleEnablePush()}
                  disabled={pushBusy || pushPermission === 'denied'}
                  className="sse-btn-primary sy-tap min-h-[48px]"
                >
                  {pushBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Bell className="h-4 w-4" />
                  )}
                  Benachrichtigungen aktivieren
                </button>
              )}
            </div>
          </>
        )}
      </section>

      <section className="sse-card flex flex-col gap-3 p-5">
        <div>
          <h3 className="text-base font-extrabold text-snow">
            {variant === 'web' ? 'Mobilgerät per QR-Code anmelden' : 'Web-Anmeldung bestätigen'}
          </h3>
          <p className="mt-1 text-sm leading-relaxed text-mist">
            {variant === 'web'
              ? 'Öffne die StarYak-App auf deinem Android-Gerät und scanne den QR-Code. Der Code ist 2 Minuten gültig und nur einmal nutzbar.'
              : 'Scanne den QR-Code, der im Browser auf www.staryak.chat angezeigt wird, um die Web-Anmeldung zu bestätigen.'}
          </p>
        </div>

        {variant === 'web' ? (
          <>
            <div>
              <button
                type="button"
                onClick={() => setShowQr((value) => !value)}
                className="sse-btn-primary sy-tap"
              >
                <QrCode className="h-4 w-4" />
                {showQr ? 'QR-Code ausblenden' : 'QR-Code anzeigen'}
              </button>
            </div>
            {showQr ? (
              <div className="rounded-2xl border border-line bg-night-2/70 p-4">
                <QrLoginPanel direction="to-mobile" onClose={() => setShowQr(false)} />
              </div>
            ) : null}
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setShowScanner(true)}
              className="sse-btn-secondary sy-tap min-h-[52px] w-full text-base"
            >
              <ScanLine className="h-5 w-5" />
              QR-Code scannen
            </button>
            {showScanner ? (
              <QrScanner
                title="Web-Anmeldung bestätigen"
                hint="Scanne den QR-Code aus der Web-Ansicht auf www.staryak.chat."
                onCancel={() => setShowScanner(false)}
                onResult={handleConfirmWebLogin}
              />
            ) : null}
          </>
        )}
      </section>

      <section className="sse-card flex flex-col gap-2 p-5 text-sm">
        <h3 className="text-base font-extrabold text-snow">Über StarYak Chat</h3>
        <p className="text-mist">
          Betrieben durch{' '}
          <a
            href={OPERATOR_URL}
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-brand-soft hover:underline"
          >
            StarYak Studios Entwicklungen · sseasum.eu
          </a>
        </p>
        <a
          href={SITE_URL}
          target="_blank"
          rel="noreferrer"
          className="font-semibold text-brand-soft hover:underline"
        >
          www.staryak.chat
        </a>
        {variant === 'mobile' ? (
          <p className="text-xs text-mist">
            Du nutzt die StarYak-Ansicht für {platform === 'ios' ? 'iOS' : 'Android'}.
          </p>
        ) : null}
      </section>

      <section className="sse-card flex flex-col gap-3 p-5">
        <h3 className="text-base font-extrabold text-snow">Sitzung</h3>
        {signOutError ? <Alert tone="error">{signOutError}</Alert> : null}
        <button
          type="button"
          onClick={() => void handleSignOut()}
          disabled={signingOut}
          className="sse-btn-secondary sy-tap w-full min-h-[52px]"
        >
          {signingOut ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <LogOut className="h-4 w-4" />
          )}
          Abmelden
        </button>
      </section>
    </div>
  );
};
