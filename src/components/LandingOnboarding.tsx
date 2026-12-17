import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart2,
  Calendar,
  Wallet,
  Mic,
  Sparkles,
  Lock,
  ArrowRight,
  ArrowLeft,
  Check,
  ShieldAlert,
  ShieldCheck,
  Mail,
  AtSign,
  Eye,
  EyeOff,
  LogIn,
  RefreshCw,
  MessageCircle,
  Users,
  Gamepad2,
} from 'lucide-react';
import { AgeGroup, UserProfile } from '../types';
import { calculateExactAge, getBerlinTodayISO, isDisposableEmail } from '../utils/ageAndEmail';
import {
  isUsernameAvailable,
  isValidUsernameFormat,
  normalizeUsername,
} from '../services/firestoreSync';
import {
  reloadAndCheckEmailVerified,
  sendFirebaseVerificationEmail,
} from '../services/firebaseEmail';
import { LegalModal, LegalTab, SupportSecurityModal } from './AppModals';

export interface RegisterAccountPayload {
  email: string;
  username: string;
  password: string;
  name: string;
  avatarColor: string;
  avatarEmoji?: string;
  secretPin: string;
  birthDate: string;
  ageGroup: AgeGroup;
  parentEmail?: string;
  ageConfirmed16: boolean;
}

interface LandingOnboardingProps {
  profile: UserProfile;
  authLoading?: boolean;
  awaitingEmailVerification?: boolean;
  onPasswordLogin: (identifier: string, password: string) => Promise<string | null>;
  onPasswordRegister: (
    payload: RegisterAccountPayload
  ) => Promise<{
    error: string | null;
    verificationSent: boolean;
    parentInviteSent?: boolean;
    parentInviteError?: string;
  }>;
  onCompleteRegistration: (verified?: boolean) => void;
  onPasswordReset: (identifier: string) => Promise<{ email?: string; error?: string }>;
  onResendParentInvite?: (parentEmail: string) => Promise<{ sent: boolean; error?: string }>;
  onReturnToChat?: () => void;
}

const AVATAR_COLORS = [
  '#4F5BD5',
  '#3E476E',
  '#5C3B4D',
  '#5B513A',
  '#2E564F',
  '#4C3F6E',
  '#364A63',
  '#7C3AED',
];

const FEATURE_ITEMS = [
  { icon: MessageCircle, label: 'Privat-Chats', desc: 'Direkt & geschützt chatten' },
  { icon: Users, label: 'Gruppen', desc: 'Gemeinsam austauschen' },
  { icon: BarChart2, label: 'Umfragen', desc: 'Schnell abstimmen' },
  { icon: Calendar, label: 'Termine', desc: 'Zusagen im Blick' },
  { icon: Wallet, label: 'Wer schuldet wem?', desc: 'Ausgaben fair teilen' },
  { icon: Mic, label: 'Sprachnachrichten', desc: 'Anhören & nachlesen' },
  { icon: Gamepad2, label: 'Optionaler Gaming-Modus', desc: 'Server, Rollen & Sprachräume' },
];

export const LandingOnboarding: React.FC<LandingOnboardingProps> = ({
  profile,
  authLoading = false,
  awaitingEmailVerification = false,
  onPasswordLogin,
  onPasswordRegister,
  onCompleteRegistration,
  onPasswordReset,
  onResendParentInvite,
  onReturnToChat,
}) => {
  const [view, setView] = useState<'landing' | 'login' | 'register'>(
    awaitingEmailVerification ? 'register' : 'landing'
  );
  const [step, setStep] = useState<1 | 2 | 3>(awaitingEmailVerification ? 3 : 1);

  // Login state
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [resetNotice, setResetNotice] = useState('');

  // Register state
  const [email, setEmail] = useState(profile.contact || '');
  const [username, setUsername] = useState(profile.username || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [name, setName] = useState(profile.name || '');
  const [secretPin, setSecretPin] = useState(profile.secretPin || '1234');
  const [birthYear, setBirthYear] = useState('');
  const [parentEmail, setParentEmail] = useState(profile.parentEmail || '');
  const [consentChecked, setConsentChecked] = useState(Boolean(profile.ageConfirmed16));
  const [selectedColor, setSelectedColor] = useState(profile.avatarColor || AVATAR_COLORS[0]);
  const [selectedEmoji, setSelectedEmoji] = useState<string>('');
  const [error, setError] = useState('');
  const [verificationStatus, setVerificationStatus] = useState('');
  const [parentInviteState, setParentInviteState] = useState<{
    sent: boolean;
    error?: string;
    email?: string;
  } | null>(null);
  const [legalTab, setLegalTab] = useState<LegalTab | null>(null);
  const [showSupportSecurity, setShowSupportSecurity] = useState(false);

  const CURRENT_YEAR = new Date().getFullYear();
  const selectedYearNum = birthYear ? parseInt(birthYear, 10) : null;
  const computedAge = selectedYearNum !== null ? CURRENT_YEAR - selectedYearNum : null;

  const ageRange: 'unter13' | '13-15' | 'ab16' | null =
    computedAge === null
      ? null
      : computedAge < 13
      ? 'unter13'
      : computedAge <= 15
      ? '13-15'
      : 'ab16';

  const isUnter13 = ageRange === 'unter13';
  const is13to15 = ageRange === '13-15';
  const isAb16 = ageRange === 'ab16';
  const prevAgeRangeRef = useRef(ageRange);

  useEffect(() => {
    if (prevAgeRangeRef.current !== ageRange) {
      prevAgeRangeRef.current = ageRange;
      setConsentChecked(false);
    }
  }, [ageRange]);

  useEffect(() => {
    if (awaitingEmailVerification) {
      setView('register');
      setStep(3);
    }
  }, [awaitingEmailVerification]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || authLoading) return;
    if (!loginIdentifier.trim() || !loginPassword) {
      setError('Bitte gib deine E-Mail oder deinen @benutzernamen und dein Passwort ein.');
      return;
    }
    setSubmitting(true);
    setError('');
    setResetNotice('');
    try {
      const errMsg = await onPasswordLogin(loginIdentifier.trim(), loginPassword);
      if (errMsg) {
        setError(errMsg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    if (submitting || authLoading) return;
    if (!loginIdentifier.trim()) {
      setError('Bitte gib zuerst oben deine E-Mail-Adresse oder deinen @benutzernamen ein.');
      return;
    }
    setSubmitting(true);
    setError('');
    setResetNotice('');
    try {
      const res = await onPasswordReset(loginIdentifier.trim());
      if (res.error) {
        setError(res.error);
      } else {
        setResetNotice(
          `Wir haben eine E-Mail zum Zurücksetzen des Passworts an ${res.email || 'deine Adresse'} gesendet. Bitte prüfe auch deinen Spam-Ordner.`
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleStep1Next = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');

    const trimmedEmail = email.trim().toLowerCase();
    const cleanHandle = normalizeUsername(username);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Bitte gib eine gültige E-Mail-Adresse ein.');
      return;
    }
    if (!isValidUsernameFormat(cleanHandle)) {
      setError('Dein @benutzername muss 3–32 Zeichen lang sein (a-z, 0-9, _ oder .).');
      return;
    }
    if (!password || password.length < 6) {
      setError('Bitte wähle ein Passwort mit mindestens 6 Zeichen.');
      return;
    }
    if (!birthYear || computedAge === null || !ageRange) {
      setError('Bitte wähle dein Geburtsjahr aus.');
      return;
    }
    if (isUnter13) {
      setError('Du musst mindestens 13 Jahre alt sein, um StarYak Chat zu nutzen.');
      return;
    }
    if (is13to15) {
      const cleanParentEmail = parentEmail.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanParentEmail)) {
        setError('Für Jugendliche von 13 bis 15 Jahren ist eine gültige E-Mail-Adresse eines Elternteils erforderlich.');
        return;
      }
      if (cleanParentEmail === trimmedEmail) {
        setError('Die Eltern-E-Mail darf nicht mit deiner eigenen Registrierungs-E-Mail identisch sein.');
        return;
      }
      if (isDisposableEmail(cleanParentEmail)) {
        setError('Wegwerf-E-Mail-Adressen sind für die Eltern-Bestätigung nicht zulässig.');
        return;
      }
    }
    if (!consentChecked) {
      setError(
        is13to15
          ? 'Bitte akzeptiere die AGB und Datenschutzerklärung.'
          : 'Bitte bestätige, dass du mindestens 16 Jahre alt bist und die AGB und Datenschutzerklärung akzeptierst.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const free = await isUsernameAvailable(cleanHandle);
      if (!free) {
        setError(`@${cleanHandle} ist leider schon vergeben. Bitte wähle einen anderen.`);
        return;
      }
      setStep(2);
    } catch {
      setError('Benutzername konnte gerade nicht geprüft werden. Bitte versuche es erneut.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStep2CreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || authLoading) return;
    if (!birthYear || computedAge === null || !ageRange) {
      setError('Bitte wähle zuerst in Schritt 1 dein Geburtsjahr aus.');
      setStep(1);
      return;
    }
    if (isUnter13) {
      setError('Du musst mindestens 13 Jahre alt sein, um StarYak Chat zu nutzen.');
      setStep(1);
      return;
    }
    const cleanChildEmail = email.trim().toLowerCase();
    const cleanParentEmail = parentEmail.trim().toLowerCase();
    if (is13to15) {
      if (
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanParentEmail) ||
        cleanParentEmail === cleanChildEmail ||
        isDisposableEmail(cleanParentEmail)
      ) {
        setError('Bitte prüfe die E-Mail-Adresse eines Elternteils in Schritt 1.');
        setStep(1);
        return;
      }
    }
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Bitte gib deinen Profilnamen ein.');
      return;
    }
    const cleanedPin = secretPin.replace(/[^0-9]/g, '');
    if (cleanedPin.length !== 4) {
      setError('Bitte wähle eine 4-stellige PIN für deinen Geheim-Chat-Ordner.');
      return;
    }

    setSubmitting(true);
    setError('');
    setVerificationStatus('');
    try {
      // User requirement: "Speichere nur den Altersbereich, nicht das Geburtsjahr: 'unter13', '13-15' oder 'ab16'."
      const ageGroup: AgeGroup = is13to15 ? '13-15' : 'ab16';
      const res = await onPasswordRegister({
        email: cleanChildEmail,
        username: normalizeUsername(username),
        password,
        name: trimmedName,
        avatarColor: selectedColor,
        avatarEmoji: selectedEmoji || undefined,
        secretPin: cleanedPin,
        birthDate: '', // Do NOT save birth year or birth date
        ageGroup,
        parentEmail: is13to15 ? cleanParentEmail : undefined,
        ageConfirmed16: isAb16,
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      const mailNote = res.verificationSent
        ? `Wir haben eine Bestätigungs-E-Mail an ${cleanChildEmail} gesendet.`
        : 'Konto erstellt! Du kannst deine Bestätigungs-E-Mail hier jederzeit erneut senden.';
      setVerificationStatus(mailNote);
      if (is13to15) {
        setParentInviteState({
          sent: Boolean(res.parentInviteSent),
          error: res.parentInviteError,
          email: cleanParentEmail,
        });
      } else {
        setParentInviteState(null);
      }
      setStep(3);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckFirebaseVerification = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const status = await reloadAndCheckEmailVerified();
      if (status.emailVerified) {
        onCompleteRegistration(true);
      } else {
        setVerificationStatus(
          'Noch nicht bestätigt. Bitte öffne den Link in deiner Bestätigungs-E-Mail und tippe erneut auf „Bestätigung prüfen“.'
        );
      }
    } catch {
      setError('Status konnte gerade nicht aktualisiert werden.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendFirebaseVerification = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError('');
    try {
      await sendFirebaseVerificationEmail();
      setVerificationStatus(
        `Neue Bestätigungs-E-Mail an ${email.trim().toLowerCase() || profile.contact} gesendet!`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'E-Mail konnte gerade nicht gesendet werden. Bitte warte einen Moment.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendParentInviteClick = async () => {
    const targetParent = (parentEmail || profile.parentEmail || '').trim().toLowerCase();
    if (!onResendParentInvite || !targetParent || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await onResendParentInvite(targetParent);
      setParentInviteState({
        sent: res.sent,
        error: res.error,
        email: targetParent,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full starry-canvas flex flex-col items-center justify-center px-5 py-10 relative overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-10 left-1/2 -translate-x-1/2 w-[520px] h-[300px] rounded-full bg-[#6366F1]/12 blur-[110px]"
      />

      <div className="w-full max-w-xl mx-auto flex flex-col items-center text-center relative z-10">
        <div className="mb-6 relative">
          <img
            src="/staryak-logo.png"
            alt="StarYak Logo"
            className="w-28 h-28 sm:w-32 sm:h-32 object-contain drop-shadow-[0_12px_32px_rgba(99,102,241,0.35)] select-none"
          />
        </div>

        {view === 'landing' && (
          <>
            <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.08] mb-4 text-balance">
              Star<span className="text-[#8B9BFF]">Yak</span>
              <br />
              Chat
            </h1>

            <p className="text-slate-300/90 text-base sm:text-lg leading-relaxed max-w-md mb-7">
              Vertraut wie dein Messenger. Mit mehr Privatsphäre – und Extras, die deinen Alltag leichter machen.
            </p>

            <div className="w-full max-w-lg grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-8 text-left">
              {FEATURE_ITEMS.map(({ icon: Icon, label, desc }, idx) => (
                <div
                  key={label}
                  className={`flex items-center gap-3 px-4 py-3 rounded-2xl bg-[#131726]/90 border border-white/10 shadow-sm ${
                    idx === FEATURE_ITEMS.length - 1 ? 'sm:col-span-2' : ''
                  }`}
                >
                  <div className="w-9 h-9 rounded-xl bg-[#6366F1]/18 border border-[#8B9BFF]/25 flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4 text-[#8B9BFF]" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white leading-tight">{label}</p>
                    <p className="text-xs text-slate-400 leading-snug">{desc}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="w-full max-w-sm flex flex-col gap-3">
              {onReturnToChat ? (
                <button
                  type="button"
                  onClick={onReturnToChat}
                  className="w-full min-h-[52px] px-6 py-3.5 rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] hover:brightness-110 active:scale-[0.99] transition-all text-white font-semibold text-base shadow-lg shadow-indigo-500/25 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Zurück zu meinen Chats</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setStep(1);
                      setView('register');
                    }}
                    className="w-full min-h-[52px] px-6 py-3.5 rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] hover:brightness-110 active:scale-[0.99] transition-all text-white font-semibold text-base shadow-lg shadow-indigo-500/25 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>Jetzt registrieren / Chat öffnen</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setResetNotice('');
                      setView('login');
                    }}
                    className="w-full min-h-[48px] px-6 py-3 rounded-full bg-[#131726]/95 border border-white/15 hover:border-[#8B9BFF] transition-all text-slate-100 font-medium text-sm flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <LogIn className="w-4 h-4 text-[#8B9BFF]" />
                    <span>Mit E-Mail oder @benutzername anmelden</span>
                  </button>
                </>
              )}
            </div>

            <p className="mt-6 text-xs text-slate-400 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#FBBF24]" />
              <span>Sicher mit E-Mail oder @benutzername · Werbefrei &amp; Cloud-Sync</span>
            </p>
          </>
        )}

        {view === 'login' && (
          <div className="w-full max-w-md bg-[#131726]/95 border border-white/10 rounded-3xl p-6 sm:p-8 text-left shadow-2xl">
            <div className="flex items-center justify-between mb-6">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setResetNotice('');
                  setView('landing');
                }}
                className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-white transition-colors min-h-[40px] px-2 -ml-2 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Zurück</span>
              </button>
              <span className="text-xs text-[#8B9BFF] font-medium">Anmelden</span>
            </div>

            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <h2 className="font-display text-xl font-bold text-white mb-1">
                  Willkommen zurück
                </h2>
                <p className="text-sm text-slate-400">
                  Melde dich mit deiner E-Mail-Adresse oder deinem @benutzernamen und deinem Passwort an.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  E-Mail oder @benutzername
                </label>
                <input
                  type="text"
                  value={loginIdentifier}
                  onChange={(e) => setLoginIdentifier(e.target.value)}
                  placeholder="name@domain.de oder @benutzername"
                  className="w-full px-4 py-3 rounded-xl bg-[#0B0E17] border border-white/12 text-white placeholder:text-slate-500 focus:outline-none focus:border-[#8B9BFF] text-sm"
                  autoFocus
                  required
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-300">Passwort</label>
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    disabled={submitting || authLoading}
                    className="text-xs text-[#8B9BFF] hover:underline cursor-pointer disabled:opacity-60"
                  >
                    Passwort vergessen?
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showLoginPassword ? 'text' : 'password'}
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Dein Passwort"
                    className="w-full px-4 py-3 pr-11 rounded-xl bg-[#0B0E17] border border-white/12 text-white placeholder:text-slate-500 focus:outline-none focus:border-[#8B9BFF] text-sm"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPassword((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                    aria-label="Passwort anzeigen"
                  >
                    {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {resetNotice && (
                <p className="text-xs text-emerald-400 leading-relaxed">{resetNotice}</p>
              )}
              {error && <p className="text-xs text-rose-400 leading-relaxed">{error}</p>}

              <button
                type="submit"
                disabled={submitting || authLoading}
                className="w-full min-h-[48px] rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] disabled:opacity-60 text-white font-semibold text-sm hover:brightness-110 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>{submitting || authLoading ? 'Anmeldung läuft…' : 'Anmelden'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <p className="text-center text-xs text-slate-400 pt-1">
                Noch kein Konto?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setResetNotice('');
                    setStep(1);
                    setView('register');
                  }}
                  className="text-[#8B9BFF] hover:underline cursor-pointer"
                >
                  Jetzt registrieren
                </button>
              </p>
            </form>
          </div>
        )}

        {view === 'register' && (
          <div className="w-full max-w-md bg-[#131726]/95 border border-white/10 rounded-3xl p-6 sm:p-8 text-left shadow-2xl">
            <div className="flex items-center justify-between mb-6">
              {step < 3 ? (
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    if (step === 1) {
                      setView('landing');
                    } else {
                      setStep(1);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-white transition-colors min-h-[40px] px-2 -ml-2 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Zurück</span>
                </button>
              ) : (
                <span className="text-xs text-[#FBBF24] font-medium inline-flex items-center gap-1">
                  <Mail className="w-3.5 h-3.5" />
                  <span>E-Mail-Bestätigung</span>
                </span>
              )}

              <div className="flex items-center gap-2">
                {[1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className={`h-2 rounded-full transition-all ${
                      idx === step
                        ? 'w-7 bg-gradient-to-r from-[#6366F1] to-[#A855F7]'
                        : idx < step
                        ? 'w-2 bg-[#8B9BFF]'
                        : 'w-2 bg-white/15'
                    }`}
                  />
                ))}
              </div>
              <span className="text-xs text-slate-400 tabular-nums">Schritt {step}/3</span>
            </div>

            {step === 1 && (
              <form onSubmit={handleStep1Next} className="space-y-4">
                <div>
                  <h2 className="font-display text-xl font-bold text-white mb-1">
                    Dein StarYak-Konto
                  </h2>
                  <p className="text-sm text-slate-400">
                    Registriere dich mit deiner E-Mail-Adresse, deinem persönlichen @benutzernamen und einem Passwort.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    E-Mail-Adresse
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@domain.de"
                    className="w-full px-4 py-3 rounded-xl bg-[#0B0E17] border border-white/12 text-white placeholder:text-slate-500 focus:outline-none focus:border-[#8B9BFF] text-sm"
                    autoFocus
                    required
                  />
                  <p className="mt-1.5 text-[11px] text-slate-400 flex items-center gap-1.5">
                    <Mail className="w-3 h-3 text-[#8B9BFF]" />
                    <span>Wir senden dir einen Bestätigungslink an deine E-Mail-Adresse.</span>
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Benutzername
                  </label>
                  <div className="flex items-center rounded-xl bg-[#0B0E17] border border-white/12 focus-within:border-[#8B9BFF] px-3.5">
                    <AtSign className="w-4 h-4 text-[#8B9BFF] shrink-0" />
                    <input
                      type="text"
                      value={username.replace(/^@+/, '')}
                      onChange={(e) =>
                        setUsername(e.target.value.replace(/[^a-zA-Z0-9_.]/g, '').toLowerCase())
                      }
                      placeholder="benutzername"
                      maxLength={32}
                      className="w-full py-3 pl-2 bg-transparent text-white placeholder:text-slate-500 focus:outline-none text-sm"
                      required
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Damit kannst du dich ebenfalls direkt mit Passwort einloggen.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Passwort (min. 6 Zeichen)
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Sicheres Passwort wählen"
                      minLength={6}
                      className="w-full px-4 py-3 pr-11 rounded-xl bg-[#0B0E17] border border-white/12 text-white placeholder:text-slate-500 focus:outline-none focus:border-[#8B9BFF] text-sm"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                      aria-label="Passwort anzeigen"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Geburtsjahr (Pflichtfeld)
                  </label>
                  <select
                    value={birthYear}
                    onChange={(e) => {
                      setBirthYear(e.target.value);
                      setError('');
                    }}
                    className="w-full px-4 py-3 rounded-xl bg-[#0B0E17] border border-white/12 text-white focus:outline-none focus:border-[#8B9BFF] text-sm cursor-pointer"
                    required
                  >
                    <option value="" disabled className="bg-[#131726] text-slate-400">
                      Bitte Geburtsjahr auswählen…
                    </option>
                    {Array.from({ length: 105 }, (_, i) => CURRENT_YEAR - i).map((yr) => (
                      <option key={yr} value={String(yr)} className="bg-[#131726] text-white">
                        {yr}
                      </option>
                    ))}
                  </select>

                  {isUnter13 && (
                    <div className="mt-2.5 p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs flex items-start gap-2.5">
                      <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p className="font-semibold text-rose-100">
                          Du musst mindestens 13 Jahre alt sein, um StarYak Chat zu nutzen.
                        </p>
                        <p className="text-[11px] text-rose-300/90">
                          Eine Registrierung ist leider nicht möglich. Es werden keine Daten gespeichert.
                        </p>
                      </div>
                    </div>
                  )}

                  {is13to15 && (
                    <p className="mt-1.5 text-[11px] text-[#FBBF24]">
                      Altersbereich 13–15 Jahre: Zusätzliche Bestätigung durch deine Eltern erforderlich.
                    </p>
                  )}

                  {isAb16 && (
                    <p className="mt-1.5 text-[11px] text-emerald-400">
                      Altersbereich ab 16 Jahre: Direkter Zugang nach Registrierung.
                    </p>
                  )}
                </div>

                {is13to15 && (
                  <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-[#FBBF24]/30 space-y-2.5">
                    <p className="text-[11px] text-amber-100 leading-relaxed">
                      <strong className="text-[#FBBF24]">Jugendschutz (13 bis 15 Jahre):</strong>{' '}
                      Bitte gib die E-Mail-Adresse eines Elternteils an. Wir senden einen Bestätigungslink
                      (7 Tage gültig). Nach der Entscheidung wird die E-Mail-Adresse der Eltern datenschutzkonform gelöscht.
                    </p>
                    <div>
                      <label className="block text-xs font-medium text-slate-200 mb-1">
                        E-Mail-Adresse eines Elternteils
                      </label>
                      <input
                        type="email"
                        value={parentEmail}
                        onChange={(e) => setParentEmail(e.target.value)}
                        placeholder="eltern@domain.de"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/15 text-white placeholder:text-slate-500 focus:outline-none focus:border-[#FBBF24] text-sm"
                        required
                      />
                    </div>
                  </div>
                )}

                {isAb16 && (
                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#0B0E17] border border-white/10 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={consentChecked}
                      onChange={(e) => setConsentChecked(e.target.checked)}
                      required
                      className="mt-0.5 h-4 w-4 rounded border-white/25 bg-[#131726] text-[#6366F1] focus:ring-[#8B9BFF] cursor-pointer shrink-0"
                    />
                    <span className="text-xs text-slate-200 leading-snug">
                      Ich bin mindestens 16 Jahre alt und akzeptiere AGB und Datenschutzerklärung.
                    </span>
                  </label>
                )}

                {is13to15 && (
                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#0B0E17] border border-white/10 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={consentChecked}
                      onChange={(e) => setConsentChecked(e.target.checked)}
                      required
                      className="mt-0.5 h-4 w-4 rounded border-white/25 bg-[#131726] text-[#6366F1] focus:ring-[#8B9BFF] cursor-pointer shrink-0"
                    />
                    <span className="text-xs text-slate-200 leading-snug">
                      Ich akzeptiere die AGB und Datenschutzerklärung und bestätige, dass meine Eltern der Registrierung zustimmen.
                    </span>
                  </label>
                )}

                {error && <p className="text-xs text-rose-400 leading-relaxed">{error}</p>}

                <button
                  type="submit"
                  disabled={submitting || !birthYear || isUnter13 || !consentChecked}
                  className="w-full min-h-[48px] rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-sm hover:brightness-110 transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>{submitting ? 'Wird geprüft…' : 'Weiter'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            )}

            {step === 2 && (
              <form onSubmit={handleStep2CreateAccount} className="space-y-4">
                <div>
                  <h2 className="font-display text-xl font-bold text-white mb-1">
                    Dein StarYak-Profil
                  </h2>
                  <p className="text-sm text-slate-400">
                    Konto: <span className="text-[#8B9BFF]">@{normalizeUsername(username)}</span>
                  </p>
                </div>

                <div className="flex items-center gap-4">
                  <div
                    className="w-16 h-16 rounded-full flex items-center justify-center text-white font-bold text-xl shrink-0 shadow-lg border border-white/15"
                    style={{ backgroundColor: selectedColor }}
                  >
                    {selectedEmoji ||
                      (name.trim()
                        ? name
                            .trim()
                            .split(' ')
                            .map((w) => w[0])
                            .join('')
                            .toUpperCase()
                            .slice(0, 2)
                        : 'SY')}
                  </div>
                  <div className="flex-1">
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Anzeigename
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Dein Name"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0B0E17] border border-white/12 text-white placeholder:text-slate-500 focus:outline-none focus:border-[#8B9BFF] text-sm"
                      autoFocus
                    />
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-slate-300 mb-2">
                    Avatar-Farbe
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {AVATAR_COLORS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setSelectedColor(color)}
                        className={`w-8 h-8 rounded-full flex items-center justify-center transition-transform cursor-pointer ${
                          selectedColor === color ? 'ring-2 ring-white scale-110' : 'opacity-80 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: color }}
                        aria-label={`Farbe ${color}`}
                      >
                        {selectedColor === color && <Check className="w-4 h-4 text-white" />}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-slate-300 mb-2">
                    Optional: Avatar-Symbol
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {['', '⭐', '🦊', '🚀', '🎧', '🌿', '⚡'].map((em) => (
                      <button
                        key={em || 'none'}
                        type="button"
                        onClick={() => setSelectedEmoji(em)}
                        className={`px-3 py-1.5 rounded-xl text-sm border transition-colors cursor-pointer ${
                          selectedEmoji === em
                            ? 'bg-[#6366F1]/25 border-[#8B9BFF] text-white'
                            : 'bg-[#0B0E17] border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        {em || 'Initialen'}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Geheim-Chat PIN (4 Ziffern)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={secretPin}
                    onChange={(e) => setSecretPin(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="4 Ziffern"
                    className="w-full px-4 py-2.5 rounded-xl bg-[#0B0E17] border border-white/12 text-white font-mono tracking-widest focus:outline-none focus:border-[#8B9BFF] text-sm"
                  />
                </div>

                {error && <p className="text-xs text-rose-400 leading-relaxed">{error}</p>}

                <button
                  type="submit"
                  disabled={submitting || authLoading}
                  className="w-full min-h-[48px] rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] disabled:opacity-60 text-white font-semibold text-sm hover:brightness-110 transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>{submitting || authLoading ? 'Konto wird erstellt…' : 'Konto erstellen'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <div>
                  <h2 className="font-display text-xl font-bold text-white mb-1">
                    E-Mail bestätigen
                  </h2>
                  <p className="text-sm text-slate-400">
                    Klicke auf den Bestätigungslink in deiner E-Mail an{' '}
                    <span className="text-slate-200">{email || profile.contact}</span>.
                  </p>
                </div>

                <div className="px-3.5 py-3 rounded-xl bg-[#6366F1]/15 border border-[#8B9BFF]/35 text-xs text-slate-200 flex items-start gap-2.5 leading-relaxed">
                  <Mail className="w-4 h-4 text-[#FBBF24] shrink-0 mt-0.5" />
                  <span>
                    {verificationStatus ||
                      'Wir haben dir einen Bestätigungslink gesendet. Bitte prüfe auch deinen Spam-Ordner.'}
                  </span>
                </div>

                {(is13to15 || profile.ageGroup === '13-15' || profile.ageGroup === 'under_16') && parentInviteState && (
                  <div
                    className={`px-3.5 py-3 rounded-xl border text-xs flex flex-col gap-2 leading-relaxed ${
                      parentInviteState.sent
                        ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-200'
                        : 'bg-rose-500/12 border-rose-500/35 text-rose-200'
                    }`}
                  >
                    <div>
                      {parentInviteState.sent
                        ? `Eltern-Bestätigungslink an ${parentInviteState.email || profile.parentEmail} wurde per SMTP versendet.`
                        : parentInviteState.error ||
                          'Der Eltern-Bestätigungslink konnte gerade nicht per E-Mail zugestellt werden.'}
                    </div>
                    {onResendParentInvite && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleResendParentInviteClick()}
                        className="self-start text-xs font-semibold text-white underline underline-offset-4 hover:opacity-85 cursor-pointer disabled:opacity-50"
                      >
                        Eltern-Link jetzt erneut senden
                      </button>
                    )}
                  </div>
                )}

                {error && <p className="text-xs text-rose-400 leading-relaxed">{error}</p>}

                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleCheckFirebaseVerification}
                  className="w-full min-h-[48px] rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] disabled:opacity-60 text-white font-semibold text-sm hover:brightness-110 transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${submitting ? 'animate-spin' : ''}`} />
                  <span>{submitting ? 'Wird geprüft…' : 'Bestätigung prüfen & starten'}</span>
                </button>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleResendFirebaseVerification}
                    className="text-xs text-[#8B9BFF] hover:underline cursor-pointer disabled:opacity-60"
                  >
                    Eigene E-Mail erneut senden
                  </button>
                  <button
                    type="button"
                    onClick={() => onCompleteRegistration(false)}
                    className="text-xs text-slate-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>
                      {is13to15 || profile.ageGroup === '13-15' || profile.ageGroup === 'under_16'
                        ? 'Weiter zur Eltern-Bestätigung'
                        : 'Später bestätigen & loschatten'}
                    </span>
                    <Sparkles className="w-3.5 h-3.5 text-[#FBBF24]" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <footer className="mt-10 pt-4 border-t border-white/8 w-full max-w-lg flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-xs text-slate-400 relative z-10">
        <span>© {new Date().getFullYear()} StarYak Studios Entwicklungen</span>
        <span aria-hidden="true" className="text-slate-600">·</span>
        <button
          type="button"
          onClick={() => setLegalTab('impressum')}
          className="text-slate-300 hover:text-[#8B9BFF] underline-offset-4 hover:underline transition-colors cursor-pointer"
        >
          Impressum
        </button>
        <span aria-hidden="true" className="text-slate-600">·</span>
        <button
          type="button"
          onClick={() => setLegalTab('datenschutz')}
          className="text-slate-300 hover:text-[#8B9BFF] underline-offset-4 hover:underline transition-colors cursor-pointer"
        >
          Datenschutz
        </button>
        <span aria-hidden="true" className="text-slate-600">·</span>
        <button
          type="button"
          onClick={() => setLegalTab('agb')}
          className="text-slate-300 hover:text-[#8B9BFF] underline-offset-4 hover:underline transition-colors cursor-pointer"
        >
          AGB
        </button>
        <span aria-hidden="true" className="text-slate-600">·</span>
        <button
          type="button"
          onClick={() => setShowSupportSecurity(true)}
          className="text-slate-300 hover:text-[#8B9BFF] underline-offset-4 hover:underline transition-colors cursor-pointer"
        >
          Support &amp; Sicherheit
        </button>
      </footer>

      {showSupportSecurity && (
        <SupportSecurityModal
          onClose={() => setShowSupportSecurity(false)}
        />
      )}
      {legalTab && <LegalModal initialTab={legalTab} onClose={() => setLegalTab(null)} />}
    </div>
  );
};
