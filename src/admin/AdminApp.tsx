import { ACCOUNT_MODE_OPTIONS, accountModeLabel } from '../lib/modes';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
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
  applySupportAction,
  clearStoredSupportSessionId,
  endSupportSession,
  getMyStaffRole,
  getSupportSession,
  grantStaffRole,
  listStaffAccounts,
  loadStoredSupportSessionId,
  redeemSupportPin,
  requestSupportOtp,
  revokeStaffRole,
  setStaffBlocked,
  storeSupportSessionId,
  type AdminStaffAccount,
  type SupportAction,
  type SupportSessionInfo,
  type SupportTarget,
} from '../lib/support';
import {
  isValidEmail,
  isValidUsername,
  sanitizeAbout,
  sanitizeDisplayName,
  sanitizeUsername,
  validatePassword,
} from '../lib/validation';
import { formatDate } from '../lib/format';

export type PortalMode = 'admin' | 'support';

// /support ist für alle Mitarbeiter-Rollen, /admin nur für Admins.
const ALLOWED_ROLES: Record<PortalMode, readonly string[]> = {
  admin: ['admin'],
  support: ['admin', 'support', 'support_agent'],
};

export function isRoleAllowedForPortal(role: string | null, portal: PortalMode): boolean {
  return !!role && ALLOWED_ROLES[portal].includes(role);
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return '–';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '–';
  return date.toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
}

function accountModeText(mode: string | null): string {
  return mode ? accountModeLabel(mode) : '–';
}

function roleLabel(role: string | null | undefined): string {
  if (role === 'admin') return 'Admin';
  if (role === 'support_agent') return 'Support-Agent';
  if (role === 'support') return 'Support';
  return 'Keine';
}

export const AdminApp: React.FC<{ portal?: PortalMode }> = ({ portal = 'admin' }) => {
  const { status, user, profile, signOut } = useAuth();
  const [role, setRole] = useState<string | null>(null);
  const [roleLoading, setRoleLoading] = useState(true);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [session, setSession] = useState<SupportSessionInfo | null>(null);
  const [email, setEmail] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);

  // Support-Aktionen mit E-Mail-Code
  const [otp, setOtp] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpInfo, setOtpInfo] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const actionRef = useRef(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionOk, setActionOk] = useState<string | null>(null);
  const [editEmail, setEditEmail] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editDisplay, setEditDisplay] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editAbout, setEditAbout] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editMode, setEditMode] = useState('');
  const [editLastSeen, setEditLastSeen] = useState(true);
  const [editReadReceipts, setEditReadReceipts] = useState(true);
  const [editNotifications, setEditNotifications] = useState(true);

  // Admin: Mitarbeiter-Konten
  const [staff, setStaff] = useState<AdminStaffAccount[]>([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffError, setStaffError] = useState<string | null>(null);
  const [staffBusy, setStaffBusy] = useState<string | null>(null);
  const staffBusyRef = useRef(false);
  const [newStaff, setNewStaff] = useState('');
  const [newRole, setNewRole] = useState('support');

  const allowedRoles = ALLOWED_ROLES[portal];
  const hasAccess = isRoleAllowedForPortal(role, portal);
  const portalLabel = portal === 'admin' ? 'Admin-Portal' : 'Support-Portal';

  const fillTargetFields = (target: SupportTarget) => {
    setEditEmail(target.email || '');
    setEditDisplay(target.display_name || '');
    setEditUsername(target.username || '');
    setEditAbout(target.about || '');
    setEditPhone(target.phone || '');
    setEditMode(target.account_mode || '');
    setEditLastSeen(target.show_last_seen !== false);
    setEditReadReceipts(target.read_receipts !== false);
    setEditNotifications(target.notifications_enabled !== false);
  };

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
      if (cancelled || !myRole || !allowedRoles.includes(myRole)) return;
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
  }, [status, user, loadRole, allowedRoles]);

  useEffect(() => {
    if (!hasAccess) {
      setSession(null);
      setStaff([]);
    }
  }, [hasAccess]);

  useEffect(() => {
    if (!session || !hasAccess) return;
    const target = session.target;
    setEditEmail(target.email || '');
    setEditDisplay(target.display_name || '');
    setEditUsername(target.username || '');
    setEditAbout(target.about || '');
    setEditPhone(target.phone || '');
    setEditMode(target.account_mode || '');
    setEditLastSeen(target.show_last_seen !== false);
    setEditReadReceipts(target.read_receipts !== false);
    setEditNotifications(target.notifications_enabled !== false);
    // Nur beim Wechsel des Zielkontos neu befüllen, damit Eingaben beim Polling nicht verloren gehen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.target.id, hasAccess]);

  useEffect(() => {
    if (!session || !hasAccess) return;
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
  }, [session, hasAccess]);

  const loadStaff = useCallback(async () => {
    if (portal !== 'admin') return;
    setStaffLoading(true);
    setStaffError(null);
    try {
      setStaff(await listStaffAccounts());
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'Mitarbeiter konnten nicht geladen werden.');
    } finally {
      setStaffLoading(false);
    }
  }, [portal]);

  useEffect(() => {
    if (portal === 'admin' && hasAccess) void loadStaff();
  }, [portal, hasAccess, loadStaff]);

  const handleRedeem = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busyRef.current || !hasAccess) return;
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail.split('@')[0] || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setError('Bitte gib eine gültige E-Mail-Adresse ein.');
      return;
    }
    if (!/^\d{6}$/.test(pin.trim())) {
      setError('Bitte gib die 6-stellige Support-PIN ein.');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const next = await redeemSupportPin(cleanEmail, pin);
      storeSupportSessionId(next.sessionId);
      setSession(next);
      setPin('');
      setOtp('');
      setOtpInfo(null);
      setActionError(null);
      setActionOk(null);
      setInfo('Support-Sitzung gestartet.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Support-Zugriff konnte nicht gestartet werden.');
    } finally {
      busyRef.current = false;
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
      setOtp('');
      setOtpInfo(null);
      setActionError(null);
      setActionOk(null);
      setInfo('Support-Sitzung beendet.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Support-Sitzung konnte nicht beendet werden.');
    } finally {
      setEnding(false);
    }
  };

  const handleSendOtp = async () => {
    if (!session || otpBusy || actionBusy) return;
    setOtpBusy(true);
    setActionError(null);
    setActionOk(null);
    try {
      const result = await requestSupportOtp(session.sessionId);
      setOtpInfo(
        `Sicherheitscode an ${result.sentTo} gesendet.${
          result.expiresAt ? ` Gültig bis ${formatDateTime(result.expiresAt)}.` : ' Gültig 10 Minuten.'
        }`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Sicherheitscode konnte nicht gesendet werden.');
    } finally {
      setOtpBusy(false);
    }
  };

  const runSupportAction = async (
    action: SupportAction,
    payload: Record<string, unknown>,
    successText: string
  ) => {
    if (!session || actionRef.current || !hasAccess) return;
    if (!/^\d{6}$/.test(otp.trim())) {
      setActionError('Bitte sende einen Code und gib dann die 6 Ziffern aus der E-Mail ein.');
      return;
    }
    actionRef.current = true;
    setActionBusy(action);
    setActionError(null);
    setActionOk(null);
    try {
      const updated = await applySupportAction(session.sessionId, otp, action, payload);
      setSession((prev) => (prev ? { ...prev, target: updated } : prev));
      setOtp('');
      setOtpInfo(null);
      setEditPassword('');
      fillTargetFields(updated);
      setActionOk(successText);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Aktion konnte nicht ausgeführt werden.');
    } finally {
      actionRef.current = false;
      setActionBusy(null);
    }
  };

  const handleBlockToggle = () => {
    if (!session) return;
    const blocked = session.target.blocked;
    void runSupportAction(
      blocked ? 'unblock' : 'block',
      {},
      blocked ? 'Konto wurde entsperrt.' : 'Konto wurde gesperrt.'
    );
  };

  const handleChangeEmail = () => {
    const clean = editEmail.trim().toLowerCase();
    if (!isValidEmail(clean)) {
      setActionError('Bitte gib eine gültige E-Mail-Adresse ein.');
      return;
    }
    void runSupportAction('change_email', { email: clean }, 'E-Mail-Adresse wurde geändert.');
  };

  const handleChangePassword = () => {
    const pwError = validatePassword(editPassword);
    if (pwError) {
      setActionError(pwError);
      return;
    }
    if (!/[A-Za-z]/.test(editPassword) || !/[0-9]/.test(editPassword)) {
      setActionError('Das Passwort muss Buchstaben und Zahlen enthalten.');
      return;
    }
    void runSupportAction('change_password', { password: editPassword }, 'Passwort wurde geändert.');
  };

  const handleUpdateProfile = () => {
    const display = sanitizeDisplayName(editDisplay);
    if (!display) {
      setActionError('Der Anzeigename darf nicht leer sein.');
      return;
    }
    const username = sanitizeUsername(editUsername);
    if (!isValidUsername(username)) {
      setActionError(
        'Der Benutzername muss 3 bis 20 Zeichen lang sein und darf nur Kleinbuchstaben, Zahlen und Unterstrich enthalten.'
      );
      return;
    }
    void runSupportAction(
      'update_profile',
      {
        display_name: display,
        username,
        about: sanitizeAbout(editAbout),
        phone: editPhone.trim(),
        account_mode: editMode,
        show_last_seen: editLastSeen,
        read_receipts: editReadReceipts,
        notifications_enabled: editNotifications,
      },
      'Kontoeinstellungen wurden gespeichert.'
    );
  };

  const handleGrantStaff = async (event: React.FormEvent) => {
    event.preventDefault();
    if (staffBusyRef.current || !hasAccess) return;
    const ident = newStaff.trim();
    if (!ident) {
      setStaffError('Bitte gib E-Mail oder Benutzername ein.');
      return;
    }
    staffBusyRef.current = true;
    setStaffBusy('new');
    setStaffError(null);
    setActionOk(null);
    try {
      await grantStaffRole(ident.replace(/^@/, ''), newRole);
      setNewStaff('');
      setActionOk(`Mitarbeiter-Konto „${ident}“ wurde gespeichert (${roleLabel(newRole)}).`);
      await loadStaff();
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'Mitarbeiter konnte nicht gespeichert werden.');
    } finally {
      staffBusyRef.current = false;
      setStaffBusy(null);
    }
  };

  const handleStaffBlockToggle = async (row: AdminStaffAccount) => {
    if (staffBusyRef.current) return;
    staffBusyRef.current = true;
    setStaffBusy(row.userId);
    setStaffError(null);
    setActionOk(null);
    try {
      await setStaffBlocked(row.userId, !row.blocked);
      setActionOk(
        row.blocked
          ? `Mitarbeiter-Konto ${row.displayName || row.email} wurde entsperrt.`
          : `Mitarbeiter-Konto ${row.displayName || row.email} wurde gesperrt.`
      );
      await loadStaff();
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'Mitarbeiter-Konto konnte nicht geändert werden.');
    } finally {
      staffBusyRef.current = false;
      setStaffBusy(null);
    }
  };

  const handleStaffRevoke = async (row: AdminStaffAccount) => {
    if (staffBusyRef.current) return;
    if (!window.confirm(`Rolle von ${row.displayName || row.email} wirklich entfernen?`)) return;
    staffBusyRef.current = true;
    setStaffBusy(row.userId);
    setStaffError(null);
    setActionOk(null);
    try {
      await revokeStaffRole(row.userId);
      setActionOk(`Mitarbeiter-Rolle von ${row.displayName || row.email} wurde entfernt.`);
      await loadStaff();
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'Rolle konnte nicht entfernt werden.');
    } finally {
      staffBusyRef.current = false;
      setStaffBusy(null);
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

  const target = hasAccess && session ? session.target : null;
  const actionsDisabled = actionBusy !== null || otpBusy;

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
              {roleLabel(role)}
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
        ) : !hasAccess ? (
          <section className="sse-card flex flex-col gap-3 p-5">
            <h1 className="text-lg font-extrabold text-snow">Kein Zugriff auf das {portalLabel}</h1>
            <p className="text-sm leading-relaxed text-mist">
              {portal === 'admin'
                ? 'Dieses Portal ist nur für Konten mit der Rolle „admin“.'
                : 'Dieses Portal ist nur für Mitarbeiter-Konten mit der Rolle „support“ oder „support_agent“ (oder „admin“).'}{' '}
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
                <p className="sy-text-safe">
                  <span className="font-semibold text-snow">E-Mail:</span> {target.email || '–'}
                </p>
                <p>
                  <span className="font-semibold text-snow">Status:</span>{' '}
                  {target.blocked ? 'Gesperrt' : 'Aktiv'}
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
                <p className="sm:col-span-2 sy-text-safe">
                  <span className="font-semibold text-snow">Über mich:</span> {target.about || '–'}
                </p>
              </div>
              <p className="text-xs leading-relaxed text-mist">
                Sitzung gültig bis {formatDateTime(session.expiresAt)}. Private Nachrichten sind in
                dieser Ansicht nicht zugänglich. Jede Änderung am Konto braucht einen Sicherheitscode
                per E-Mail.
              </p>
            </section>

            <section className="sse-card flex flex-col gap-4 p-5">
              <div>
                <h2 className="text-base font-extrabold text-snow">Identität per E-Mail bestätigen</h2>
                <p className="mt-1 text-sm leading-relaxed text-mist">
                  Sende einen 6-stelligen Code an die E-Mail-Adresse des Kontos. Der Code ist 10
                  Minuten gültig und gilt für genau eine Aktion.
                </p>
              </div>
              {actionError ? <Alert tone="error">{actionError}</Alert> : null}
              {actionOk ? <Alert tone="success">{actionOk}</Alert> : null}
              {otpInfo ? <Alert tone="success">{otpInfo}</Alert> : null}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <label className="sse-input-label" htmlFor="support-otp">
                    6-stelliger Code aus der E-Mail
                  </label>
                  <input
                    id="support-otp"
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    autoComplete="one-time-code"
                    value={otp}
                    onChange={(event) => setOtp(event.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                    className="sse-input"
                    placeholder="123456"
                    disabled={actionsDisabled}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handleSendOtp()}
                  disabled={actionsDisabled}
                  className="sse-btn-secondary sy-tap min-h-[48px]"
                >
                  {otpBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                  Code senden
                </button>
              </div>

              <div className="border-t border-line pt-4">
                <h3 className="text-sm font-extrabold text-snow">Konto sperren</h3>
                <p className="mt-1 text-sm leading-relaxed text-mist">
                  {target.blocked
                    ? 'Das Konto ist gesperrt. Gesperrte Konten können sich nicht anmelden.'
                    : 'Sperrt die Anmeldung für dieses Konto und beendet bestehende Sitzungen.'}
                </p>
                <button
                  type="button"
                  onClick={handleBlockToggle}
                  disabled={actionsDisabled}
                  className="sse-btn-secondary sy-tap mt-3 min-h-[44px]"
                >
                  {actionBusy === 'block' || actionBusy === 'unblock' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : target.blocked ? (
                    <RefreshCw className="h-4 w-4" />
                  ) : (
                    <Ban className="h-4 w-4" />
                  )}
                  {target.blocked ? 'Konto entsperren' : 'Konto sperren'}
                </button>
              </div>

              <div className="border-t border-line pt-4">
                <h3 className="text-sm font-extrabold text-snow">E-Mail-Adresse ändern</h3>
                <label className="sse-input-label mt-2" htmlFor="support-new-email">
                  Neue E-Mail-Adresse
                </label>
                <input
                  id="support-new-email"
                  type="email"
                  inputMode="email"
                  autoComplete="off"
                  value={editEmail}
                  onChange={(event) => setEditEmail(event.target.value)}
                  className="sse-input"
                  disabled={actionsDisabled}
                />
                <button
                  type="button"
                  onClick={handleChangeEmail}
                  disabled={actionsDisabled}
                  className="sse-btn-secondary sy-tap mt-3 min-h-[44px]"
                >
                  {actionBusy === 'change_email' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Mail className="h-4 w-4" />
                  )}
                  E-Mail-Adresse ändern
                </button>
              </div>

              <div className="border-t border-line pt-4">
                <h3 className="text-sm font-extrabold text-snow">Passwort ändern</h3>
                <label className="sse-input-label mt-2" htmlFor="support-new-password">
                  Neues Passwort
                </label>
                <input
                  id="support-new-password"
                  type="password"
                  autoComplete="new-password"
                  value={editPassword}
                  onChange={(event) => setEditPassword(event.target.value)}
                  className="sse-input"
                  placeholder="Mindestens 6 Zeichen, Buchstaben und Zahlen"
                  disabled={actionsDisabled}
                />
                <button
                  type="button"
                  onClick={handleChangePassword}
                  disabled={actionsDisabled}
                  className="sse-btn-secondary sy-tap mt-3 min-h-[44px]"
                >
                  {actionBusy === 'change_password' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <KeyRound className="h-4 w-4" />
                  )}
                  Passwort setzen
                </button>
                <p className="mt-2 text-xs leading-relaxed text-mist">
                  Bestehende Sitzungen des Kontos werden danach beendet.
                </p>
              </div>

              <div className="border-t border-line pt-4">
                <h3 className="text-sm font-extrabold text-snow">Kontoeinstellungen ändern</h3>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="sse-input-label" htmlFor="support-display-name">
                      Anzeigename
                    </label>
                    <input
                      id="support-display-name"
                      type="text"
                      maxLength={60}
                      dir="auto"
                      value={editDisplay}
                      onChange={(event) => setEditDisplay(event.target.value)}
                      className="sse-input"
                      disabled={actionsDisabled}
                    />
                  </div>
                  <div>
                    <label className="sse-input-label" htmlFor="support-username">
                      Benutzername
                    </label>
                    <input
                      id="support-username"
                      type="text"
                      maxLength={20}
                      autoCapitalize="none"
                      autoCorrect="off"
                      value={editUsername}
                      onChange={(event) => setEditUsername(sanitizeUsername(event.target.value))}
                      className="sse-input"
                      disabled={actionsDisabled}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="sse-input-label" htmlFor="support-about">
                      Über mich
                    </label>
                    <textarea
                      id="support-about"
                      rows={3}
                      maxLength={160}
                      dir="auto"
                      value={editAbout}
                      onChange={(event) => setEditAbout(event.target.value)}
                      className="sse-input"
                      disabled={actionsDisabled}
                    />
                    <p className="mt-1 text-right text-xs text-mist">{editAbout.length}/160</p>
                  </div>
                  <div>
                    <label className="sse-input-label" htmlFor="support-phone">
                      Telefonnummer
                    </label>
                    <input
                      id="support-phone"
                      type="tel"
                      inputMode="tel"
                      maxLength={40}
                      value={editPhone}
                      onChange={(event) => setEditPhone(event.target.value)}
                      className="sse-input"
                      disabled={actionsDisabled}
                    />
                  </div>
                  <div>
                    <label className="sse-input-label" htmlFor="support-mode">
                      Kontobereich
                    </label>
                    <select
                      id="support-mode"
                      value={editMode}
                      onChange={(event) => setEditMode(event.target.value)}
                      className="sse-input"
                      disabled={actionsDisabled}
                    >
                      <option value="">Kein Bereich</option>
                      {ACCOUNT_MODE_OPTIONS.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="mt-3 flex flex-col gap-2 text-sm text-mist">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={editLastSeen}
                      onChange={(event) => setEditLastSeen(event.target.checked)}
                      disabled={actionsDisabled}
                    />
                    Zuletzt online anzeigen
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={editReadReceipts}
                      onChange={(event) => setEditReadReceipts(event.target.checked)}
                      disabled={actionsDisabled}
                    />
                    Lesebestätigungen senden
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={editNotifications}
                      onChange={(event) => setEditNotifications(event.target.checked)}
                      disabled={actionsDisabled}
                    />
                    Benachrichtigungen aktiviert
                  </label>
                </div>
                <button
                  type="button"
                  onClick={handleUpdateProfile}
                  disabled={actionsDisabled}
                  className="sse-btn-primary sy-tap mt-4 min-h-[48px]"
                >
                  {actionBusy === 'update_profile' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  Einstellungen speichern
                </button>
              </div>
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
                {portalLabel}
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

        {portal === 'admin' && hasAccess ? (
          <section className="sse-card flex flex-col gap-4 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-[0.24em] text-brand-soft">
                  Nur Admins
                </p>
                <h2 className="mt-1 text-base font-extrabold text-snow">Mitarbeiter-Konten</h2>
                <p className="mt-1 text-sm leading-relaxed text-mist">
                  Lege fest, wer im Support-Portal arbeitet. Gesperrte Mitarbeiter können sich nicht
                  mehr anmelden.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadStaff()}
                disabled={staffLoading}
                className="sse-btn-ghost sy-tap min-h-[38px] px-3 text-xs"
              >
                {staffLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                Aktualisieren
              </button>
            </div>
            {staffError ? <Alert tone="error">{staffError}</Alert> : null}

            <form onSubmit={handleGrantStaff} className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1">
                <label className="sse-input-label" htmlFor="staff-identifier">
                  E-Mail oder Benutzername
                </label>
                <input
                  id="staff-identifier"
                  type="text"
                  autoComplete="off"
                  value={newStaff}
                  onChange={(event) => setNewStaff(event.target.value)}
                  className="sse-input"
                  placeholder="mitarbeiter@staryak.chat oder @name"
                  disabled={staffBusy !== null}
                />
              </div>
              <div>
                <label className="sse-input-label" htmlFor="staff-role">
                  Rolle
                </label>
                <select
                  id="staff-role"
                  value={newRole}
                  onChange={(event) => setNewRole(event.target.value)}
                  className="sse-input"
                  disabled={staffBusy !== null}
                >
                  <option value="support">Support</option>
                  <option value="support_agent">Support-Agent</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={staffBusy !== null}
                className="sse-btn-primary sy-tap min-h-[48px]"
              >
                {staffBusy === 'new' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <UserPlus className="h-4 w-4" />
                )}
                Hinzufügen
              </button>
            </form>

            <div className="flex flex-col gap-2">
              {staffLoading && staff.length === 0 ? (
                <LoadingState label="Mitarbeiter werden geladen…" />
              ) : staff.length === 0 ? (
                <p className="text-sm text-mist">Noch keine Mitarbeiter-Konten vorhanden.</p>
              ) : (
                staff.map((row) => {
                  const isSelf = row.userId === user.id;
                  const rowBusy = staffBusy === row.userId;
                  return (
                    <div
                      key={row.userId}
                      className="flex flex-col gap-3 rounded-2xl border border-line bg-panel-2/60 p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-snow">
                          {row.displayName || 'Unbenannt'}{' '}
                          <span className="font-normal text-mist">
                            {row.username ? `· @${row.username}` : ''}
                          </span>
                        </p>
                        <p className="truncate text-xs text-mist">{row.email || '–'}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="sse-badge">{roleLabel(row.role)}</span>
                          {row.blocked ? (
                            <span className="sse-badge text-danger">Gesperrt</span>
                          ) : (
                            <span className="sse-badge">Aktiv</span>
                          )}
                          {isSelf ? <span className="sse-badge">Du</span> : null}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void handleStaffBlockToggle(row)}
                          disabled={staffBusy !== null || isSelf}
                          className="sse-btn-secondary sy-tap min-h-[38px] px-3 text-xs"
                        >
                          {rowBusy ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : row.blocked ? (
                            <RefreshCw className="h-4 w-4" />
                          ) : (
                            <Ban className="h-4 w-4" />
                          )}
                          {row.blocked ? 'Entsperren' : 'Sperren'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleStaffRevoke(row)}
                          disabled={staffBusy !== null || isSelf}
                          className="sse-btn-ghost sy-tap min-h-[38px] px-3 text-xs"
                        >
                          {rowBusy ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Trash2 className="h-4 w-4" />
                          )}
                          Rolle entfernen
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        ) : null}
      </main>
    </div>
  );
};
