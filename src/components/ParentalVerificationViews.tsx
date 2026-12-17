import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Edit2,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { UserProfile } from '../types';
import {
  checkMyParentConsentStatus,
  fetchParentConsentTokenInfo,
  getLastParentDeliveryInfo,
  getLastParentMailId,
  ParentDeliveryInfo,
  respondToParentConsentToken,
  sendParentalConsentLink,
  sendParentalOtpEmail,
  verifyParentalOtpCode,
} from '../services/parentalClient';
import { getMailDeliveryStatus, MailDeliveryStatus } from '../services/firebaseEmail';
import { isValidEmailAddress, maskEmailAddress } from '../utils/ageAndEmail';
import { LegalModal, LegalTab } from './AppModals';

// ==========================================
// 1. External Parent Confirmation Page
// Route: /eltern-bestaetigung?token=...
// ==========================================
interface ParentConsentExternalViewProps {
  token?: string;
  onNavigateHome?: () => void;
}

export const ParentConsentExternalView: React.FC<ParentConsentExternalViewProps> = ({
  token: initialToken,
  onNavigateHome,
}) => {
  const [token, setToken] = useState<string>(initialToken || '');
  const [loading, setLoading] = useState(true);
  const [childName, setChildName] = useState<string>('');
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resultState, setResultState] = useState<'approved' | 'rejected' | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [legalTab, setLegalTab] = useState<LegalTab | null>(null);

  useEffect(() => {
    // If not supplied via props, read from URL search query
    let activeToken = initialToken;
    if (!activeToken && typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      activeToken = params.get('token') || '';
    }
    setToken(activeToken || '');

    if (!activeToken) {
      setLoading(false);
      setTokenError('Kein gültiges Token im Link angegeben. Bitte verwende den Link aus der E-Mail.');
      return;
    }

    let isMounted = true;
    (async () => {
      try {
        const info = await fetchParentConsentTokenInfo(activeToken);
        if (!isMounted) return;
        if (!info.valid) {
          setTokenError(
            info.error ||
              'Dieser Bestätigungslink ist ungültig oder nach 7 Tagen abgelaufen. Das Konto wurde möglicherweise bereits gelöscht oder freigeschaltet.'
          );
        } else {
          // Note requirement: "Die Seite zeigt: Name des Kindes (nur Anzeigename), Erklärung und zwei Buttons 'Ich stimme zu' und 'Ich lehne ab'."
          setChildName(info.childName || 'Dein Kind');
          if (info.expiresAt) setExpiresAt(info.expiresAt);
        }
      } catch {
        if (isMounted) {
          setTokenError('Der Status des Bestätigungslinks konnte nicht geladen werden.');
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [initialToken]);

  const handleRespond = async (decision: 'approved' | 'rejected') => {
    if (!token || submitting) return;

    if (
      decision === 'rejected' &&
      !window.confirm(
        `Möchtest du die Registrierung wirklich ablehnen? Das Konto von ${childName} und alle bisherigen Daten werden sofort unwiderruflich gelöscht.`
      )
    ) {
      return;
    }

    setSubmitting(true);
    setFeedback(null);

    try {
      const res = await respondToParentConsentToken(token, decision);
      if (!res.ok) {
        setFeedback(res.error || 'Aktion fehlgeschlagen. Bitte versuche es erneut.');
        return;
      }

      setResultState(decision);
      if (decision === 'approved') {
        setFeedback(
          `Vielen Dank! Du hast der Nutzung zugestimmt. Das Konto von ${
            res.childName || childName
          } wurde aktiviert. Alle Jugendschutzeinstellungen sind eingerichtet und deine E-Mail-Adresse wurde datenschutzkonform aus unserem System gelöscht.`
        );
      } else {
        setFeedback(
          `Die Registrierung wurde abgelehnt. Das Konto von ${
            res.childName || childName
          } und sämtliche Daten wurden unwiderruflich gelöscht. Deine E-Mail-Adresse wurde entfernt.`
        );
      }
    } catch {
      setFeedback('Netzwerkfehler. Bitte versuche es später erneut.');
    } finally {
      setSubmitting(false);
    }
  };

  const daysRemaining = expiresAt
    ? Math.max(0, Math.ceil((expiresAt - Date.now()) / (24 * 60 * 60 * 1000)))
    : null;

  return (
    <div className="min-h-screen w-full starry-canvas flex flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-xl bg-[#131726]/95 border border-white/12 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <img src="/staryak-logo.png" alt="StarYak" className="w-10 h-10 object-contain" />
            <div>
              <h1 className="font-display text-lg font-bold text-white">StarYak Chat</h1>
              <p className="text-xs text-slate-400">Einwilligung der Eltern / Erziehungsberechtigten</p>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full text-[11px] font-semibold bg-[#6366F1]/15 text-[#8B9BFF] border border-[#6366F1]/30 flex items-center gap-1.5 shrink-0">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Jugendschutz</span>
          </span>
        </div>

        {/* Loading */}
        {loading && (
          <div className="py-12 flex flex-col items-center justify-center gap-3 text-slate-300">
            <RefreshCw className="w-6 h-6 animate-spin text-[#8B9BFF]" />
            <p className="text-sm">Link wird verifiziert…</p>
          </div>
        )}

        {/* Invalid / Expired Token */}
        {!loading && tokenError && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-rose-500/12 border border-rose-500/30 flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="text-xs text-slate-200 leading-relaxed space-y-1">
                <p className="font-semibold text-rose-300">Bestätigungslink ungültig oder abgelaufen</p>
                <p>{tokenError}</p>
              </div>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Aus Sicherheits- und Datenschutzgründen sind Bestätigungslinks genau 7 Tage gültig und können nur einmal genutzt werden.
              Wenn keine Bestätigung erfolgte, wurde das Konto deines Kindes automatisch gelöscht. Dein Kind kann sich jederzeit neu registrieren.
            </p>
            {onNavigateHome && (
              <button
                type="button"
                onClick={onNavigateHome}
                className="w-full py-3 rounded-full bg-[#1E2438] hover:bg-[#28314D] text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Zur Startseite
              </button>
            )}
          </div>
        )}

        {/* Action completed: Approved or Rejected */}
        {!loading && !tokenError && resultState && (
          <div className="space-y-5">
            <div
              className={`p-5 rounded-2xl border flex items-start gap-3.5 ${
                resultState === 'approved'
                  ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-200'
                  : 'bg-rose-500/12 border-rose-500/30 text-rose-200'
              }`}
            >
              {resultState === 'approved' ? (
                <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-6 h-6 text-rose-400 shrink-0 mt-0.5" />
              )}
              <div className="text-xs sm:text-sm leading-relaxed space-y-2">
                <p className="font-bold text-white text-base">
                  {resultState === 'approved' ? 'Zustimmung erteilt' : 'Registrierung abgelehnt'}
                </p>
                <p>{feedback}</p>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#0B0E17] border border-white/8 text-xs text-slate-400 space-y-2">
              <p className="flex items-center gap-2 text-slate-300 font-medium">
                <Shield className="w-4 h-4 text-emerald-400" />
                <span>Datenschutz-Garantie</span>
              </p>
              <p>
                Deine E-Mail-Adresse wurde gemäß DSGVO unmittelbar nach dieser Entscheidung gelöscht und wird von uns nicht für Werbezwecke oder andere Zwecke gespeichert.
              </p>
            </div>

            {onNavigateHome && (
              <button
                type="button"
                onClick={onNavigateHome}
                className="w-full py-3 rounded-full bg-[#1E2438] hover:bg-[#28314D] text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Schließen
              </button>
            )}
          </div>
        )}

        {/* Decision Pending Form */}
        {!loading && !tokenError && !resultState && (
          <div className="space-y-5">
            {/* Child display name only (requirement: "Die Seite zeigt: Name des Kindes (nur Anzeigename)") */}
            <div className="p-4 rounded-2xl bg-[#6366F1]/10 border border-[#8B9BFF]/30 space-y-2">
              <div className="text-xs text-slate-400">Anfrage zur Registrierung für:</div>
              <div className="text-xl font-bold text-white tracking-wide">{childName}</div>
              <div className="text-xs text-slate-300">Altersgruppe: 13 bis 15 Jahre</div>
            </div>

            {/* Explanation */}
            <div className="space-y-3 text-xs sm:text-sm text-slate-300 leading-relaxed bg-[#0B0E17] p-4 sm:p-5 rounded-2xl border border-white/10">
              <p className="font-semibold text-white">
                Erklärung zum Jugendschutz &amp; Voreinstellungen (13–15 Jahre):
              </p>
              <ul className="space-y-2 text-xs text-slate-300 list-disc list-inside">
                <li>
                  <strong className="text-white">Profil ist privat:</strong> Dein Kind ist nicht öffentlich suchbar und Fremde können das Profil nicht einsehen.
                </li>
                <li>
                  <strong className="text-white">Keine Direktnachrichten von Unbekannten:</strong> Nur bestätigte Kontakte können Nachrichten senden.
                </li>
                <li>
                  <strong className="text-white">Gaming-Modus gesperrt:</strong> Spiele- und Wettkampf-Features sind erst ab 16 Jahren verfügbar.
                </li>
                <li>
                  <strong className="text-white">Meldefunktion stets aktiv:</strong> Unangemessene Inhalte oder Kontakte können jederzeit gemeldet werden.
                </li>
              </ul>
              <p className="text-xs text-slate-400 pt-2 border-t border-white/8">
                Mit deiner Zustimmung wird das Konto aktiviert. Deine E-Mail-Adresse wird sofort nach der Entscheidung gelöscht.
                Bei Ablehnung oder falls innerhalb von {daysRemaining !== null ? `${daysRemaining} Tagen` : '7 Tagen'} keine Entscheidung getroffen wird,
                werden das Konto und sämtliche Daten automatisch und unwiderruflich gelöscht.
              </p>
            </div>

            {feedback && <p className="text-xs text-rose-400 leading-relaxed">{feedback}</p>}

            {/* Two Action Buttons */}
            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleRespond('approved')}
                className="flex-1 min-h-[48px] px-6 py-3 rounded-full bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 disabled:opacity-50 text-white font-semibold text-sm shadow-lg shadow-emerald-500/20 inline-flex items-center justify-center gap-2 cursor-pointer transition-all"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{submitting ? 'Wird gespeichert…' : 'Ich stimme zu'}</span>
              </button>

              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleRespond('rejected')}
                className="flex-1 min-h-[48px] px-6 py-3 rounded-full bg-rose-950/60 hover:bg-rose-900/80 border border-rose-500/40 disabled:opacity-50 text-rose-200 font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer transition-all"
              >
                <XCircle className="w-4 h-4 text-rose-400" />
                <span>{submitting ? 'Wird verarbeitet…' : 'Ich lehne ab'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Footer info */}
        <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
          <a href="mailto:support@staryak.chat" className="text-[#8B9BFF] hover:underline">
            Support: support@staryak.chat
          </a>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setLegalTab('agb')}
              className="hover:text-white cursor-pointer"
            >
              AGB
            </button>
            <button
              type="button"
              onClick={() => setLegalTab('datenschutz')}
              className="hover:text-white cursor-pointer"
            >
              Datenschutz
            </button>
          </div>
        </div>
      </div>

      {legalTab && <LegalModal initialTab={legalTab} onClose={() => setLegalTab(null)} />}
    </div>
  );
};

// ==========================================
// 2. Child Waiting View
// Status: "wartet_auf_eltern"
// Required:
// - Title: "Wir warten auf die Bestätigung deiner Eltern"
// - Option "E-Mail ändern"
// - Option "Konto löschen"
// ==========================================
export interface PendingParentWaitingViewProps {
  profile: UserProfile;
  getIdToken?: () => Promise<string | null>;
  onParentApproved?: () => void;
  onUpdateParentEmail?: (newEmail: string, tokenInfo?: { token?: string; expiresAt?: number }) => Promise<void>;
  onDeleteAccount?: () => Promise<void>;
  onSignOut: () => Promise<void>;
  // Backwards compatibility props
  otpToken?: string | null;
  onOtpTokenIssued?: (token: string) => void;
  onParentOtpApproved?: (details: { parentVerificationId: string; verifiedAt: number }) => void;
}

export const PendingParentWaitingView: React.FC<PendingParentWaitingViewProps> = ({
  profile,
  getIdToken,
  onParentApproved,
  onUpdateParentEmail,
  onDeleteAccount,
  onSignOut,
}) => {
  const [editingEmail, setEditingEmail] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [emailSaving, setEmailSaving] = useState(false);
  const [resending, setResending] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [deliveryInfo, setDeliveryInfo] = useState<ParentDeliveryInfo | null>(() =>
    getLastParentDeliveryInfo()
  );
  const [deliveryStatus, setDeliveryStatus] = useState<MailDeliveryStatus | null>(null);
  const [smtpReady, setSmtpReady] = useState<boolean | null>(null);
  const [showOtpSection, setShowOtpSection] = useState(false);
  const [otpCodeInput, setOtpCodeInput] = useState('');
  const [otpTokenStored, setOtpTokenStored] = useState<string | null>(null);
  const [otpConsentChecked, setOtpConsentChecked] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalTab | null>(null);

  const inspectMailDelivery = async (mailId: string | null) => {
    if (!mailId) return;
    const st = await getMailDeliveryStatus(mailId);
    setDeliveryStatus(st);
  };

  useEffect(() => {
    let active = true;
    const info = getLastParentDeliveryInfo();
    if (info) setDeliveryInfo(info);

    void fetch('/api/parental/smtp-status')
      .then((r) => (r.ok ? r.json() : null))
      .then((status: { configured?: boolean; verified?: boolean } | null) => {
        if (!active || !status) return;
        const ready = Boolean(status.configured && status.verified);
        setSmtpReady(ready);
        if (ready && info && !info.delivered && info.via === 'firestore-outbox') {
          setDeliveryInfo(null);
        }
      })
      .catch(() => {});

    const mailId = info?.mailId || getLastParentMailId();
    if (!mailId || (info && info.delivered)) {
      return () => {
        active = false;
      };
    }
    const timer = setTimeout(() => {
      if (!active) return;
      void getMailDeliveryStatus(mailId).then((st) => {
        if (active) setDeliveryStatus(st);
      });
    }, 2200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [profile.parentConsentToken]);

  const handleCheckStatus = async () => {
    if (checkingStatus) return;
    setCheckingStatus(true);
    setFeedback(null);
    try {
      const idToken = getIdToken ? await getIdToken() : null;
      if (!idToken) {
        setFeedback({ ok: false, text: 'Sitzung abgelaufen. Bitte melde dich erneut an.' });
        return;
      }
      const info = getLastParentDeliveryInfo();
      if (info) setDeliveryInfo(info);
      const [res] = await Promise.all([
        checkMyParentConsentStatus(idToken, profile.parentConsentToken),
        info?.delivered ? Promise.resolve() : inspectMailDelivery(info?.mailId || getLastParentMailId()),
      ]);
      if (res.status === 'approved') {
        setFeedback({
          ok: true,
          text: 'Super! Deine Eltern haben zugestimmt. Dein Konto wird jetzt freigeschaltet!',
        });
        if (onParentApproved) {
          setTimeout(() => onParentApproved(), 1000);
        }
      } else if (res.status === 'rejected' || res.status === 'expired_deleted') {
        setFeedback({
          ok: false,
          text: 'Die Bestätigung wurde abgelehnt oder ist abgelaufen. Das Konto wird entfernt.',
        });
        if (onDeleteAccount) {
          setTimeout(() => void onDeleteAccount(), 2000);
        }
      } else {
        setFeedback({
          ok: true,
          text: 'Deine Eltern haben noch nicht reagiert. Wir warten weiterhin auf die Bestätigung.',
        });
      }
    } catch {
      setFeedback({ ok: false, text: 'Status konnte gerade nicht geprüft werden.' });
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleResendLink = async () => {
    const targetEmail = (profile.parentEmail || '').trim().toLowerCase();
    if (!isValidEmailAddress(targetEmail)) {
      setEditingEmail(true);
      setFeedback({ ok: false, text: 'Bitte gib unten die Eltern-E-Mail-Adresse ein und tippe auf „Neuen Link senden“.' });
      return;
    }
    if (resending) return;
    setResending(true);
    setFeedback(null);
    setDeliveryStatus(null);
    try {
      const idToken = getIdToken ? await getIdToken() : null;
      if (!idToken) {
        setFeedback({ ok: false, text: 'Sitzung abgelaufen. Bitte melde dich erneut an.' });
        return;
      }
      const linkRes = await sendParentalConsentLink(idToken, {
        childUsername: profile.username || profile.name,
        childName: profile.name || profile.username,
        parentEmail: targetEmail,
      });
      if (!linkRes.sent) {
        setFeedback({
          ok: false,
          text: linkRes.error || 'Bestätigungslink konnte nicht gesendet werden.',
        });
        return;
      }
      if (onUpdateParentEmail && linkRes.token) {
        await onUpdateParentEmail(targetEmail, { token: linkRes.token, expiresAt: linkRes.expiresAt });
      }
      const latestInfo = getLastParentDeliveryInfo();
      setDeliveryInfo(latestInfo);
      setFeedback({
        ok: true,
        text: `Bestätigungslink erneut an ${maskEmailAddress(targetEmail)} versendet!`,
      });
    } catch (err) {
      setFeedback({
        ok: false,
        text: (err as Error)?.message || 'Link konnte nicht erneut gesendet werden.',
      });
    } finally {
      setResending(false);
    }
  };

  const handleRequestOtp = async () => {
    const parentEmail = (profile.parentEmail || '').trim().toLowerCase();
    if (!isValidEmailAddress(parentEmail)) {
      setEditingEmail(true);
      setFeedback({ ok: false, text: 'Bitte gib zuerst eine gültige Eltern-E-Mail-Adresse an.' });
      return;
    }
    setOtpSending(true);
    setFeedback(null);
    try {
      const idToken = getIdToken ? await getIdToken() : null;
      if (!idToken) {
        setFeedback({ ok: false, text: 'Sitzung abgelaufen. Bitte melde dich erneut an.' });
        return;
      }
      const res = await sendParentalOtpEmail(idToken, {
        childUsername: profile.username || profile.name,
        childEmail: profile.contact,
        parentEmail,
      });
      if (!res.sent) {
        setFeedback({ ok: false, text: res.error || 'OTP-Code konnte nicht gesendet werden.' });
        return;
      }
      if (res.otpToken) setOtpTokenStored(res.otpToken);
      setShowOtpSection(true);
      if (res.mockOtpCode) {
        setOtpCodeInput(res.mockOtpCode);
        setFeedback({
          ok: true,
          text: `E-Mail-Dienst noch nicht konfiguriert. Dein Bestätigungscode lautet: ${res.mockOtpCode} (bereits eingetragen).`,
        });
      } else {
        setFeedback({
          ok: true,
          text: `6-stelliger Bestätigungscode wurde an ${maskEmailAddress(parentEmail)} gesendet!`,
        });
      }
    } catch (err) {
      setFeedback({ ok: false, text: (err as Error)?.message || 'Code konnte nicht gesendet werden.' });
    } finally {
      setOtpSending(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpConsentChecked) {
      setFeedback({ ok: false, text: 'Bitte setze zuerst den Haken für das Einverständnis der Eltern.' });
      return;
    }
    const cleanOtp = otpCodeInput.replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      setFeedback({ ok: false, text: 'Bitte gib den vollständigen 6-stelligen Code ein.' });
      return;
    }
    setOtpVerifying(true);
    setFeedback(null);
    try {
      const idToken = getIdToken ? await getIdToken() : null;
      if (!idToken) {
        setFeedback({ ok: false, text: 'Sitzung abgelaufen. Bitte melde dich erneut an.' });
        return;
      }
      const res = await verifyParentalOtpCode(idToken, {
        otp: cleanOtp,
        otpToken: otpTokenStored || undefined,
        consentChecked: true,
      });
      if (!res.verified) {
        setFeedback({ ok: false, text: res.error || 'Der 6-stellige Code ist nicht korrekt.' });
        return;
      }
      setFeedback({ ok: true, text: 'Super! Code erfolgreich bestätigt. Dein Konto wird aktiviert!' });
      if (onParentApproved) {
        setTimeout(() => onParentApproved(), 1000);
      }
    } catch (err) {
      setFeedback({ ok: false, text: (err as Error)?.message || 'OTP-Prüfung fehlgeschlagen.' });
    } finally {
      setOtpVerifying(false);
    }
  };

  const handleSaveEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newEmail.trim().toLowerCase();
    if (!isValidEmailAddress(clean)) {
      setFeedback({ ok: false, text: 'Bitte gib eine gültige Eltern-E-Mail-Adresse ein.' });
      return;
    }
    setEmailSaving(true);
    setFeedback(null);
    setDeliveryStatus(null);
    try {
      const idToken = getIdToken ? await getIdToken() : null;
      if (!idToken) {
        setFeedback({ ok: false, text: 'Sitzung abgelaufen. Bitte melde dich erneut an.' });
        return;
      }
      const linkRes = await sendParentalConsentLink(idToken, {
        childUsername: profile.username || profile.name,
        childName: profile.name || profile.username,
        parentEmail: clean,
      });
      if (!linkRes.sent) {
        setFeedback({
          ok: false,
          text: linkRes.error || 'Bestätigungslink konnte nicht gesendet werden.',
        });
        return;
      }
      if (onUpdateParentEmail) {
        await onUpdateParentEmail(clean, { token: linkRes.token, expiresAt: linkRes.expiresAt });
      }
      const latestInfo = getLastParentDeliveryInfo();
      setDeliveryInfo(latestInfo);
      if (linkRes.delivered) {
        setFeedback({
          ok: true,
          text: `Der Bestätigungslink wurde an ${maskEmailAddress(clean)} versendet!`,
        });
      } else {
        setFeedback({
          ok: false,
          text:
            linkRes.deliveryHint ||
            'Eltern-E-Mail wurde gespeichert, aber im Spark-Tarif ist noch kein aktiver E-Mail-Versand konfiguriert.',
        });
      }
      setEditingEmail(false);
      setNewEmail('');
      if (linkRes.emailId && !linkRes.delivered) {
        setTimeout(() => {
          void inspectMailDelivery(linkRes.emailId || null);
        }, 2500);
      }
    } catch (err) {
      setFeedback({
        ok: false,
        text: (err as Error)?.message || 'E-Mail konnte nicht aktualisiert werden.',
      });
    } finally {
      setEmailSaving(false);
    }
  };

  const handleDeleteAccountClick = async () => {
    if (
      !window.confirm(
        'Möchtest du dein Konto und alle bisherigen Daten wirklich unwiderruflich löschen?'
      )
    ) {
      return;
    }
    setDeleting(true);
    setFeedback(null);
    try {
      if (onDeleteAccount) {
        await onDeleteAccount();
      } else {
        await onSignOut();
      }
    } catch (err) {
      setFeedback({
        ok: false,
        text: (err as Error)?.message || 'Konto konnte nicht gelöscht werden.',
      });
      setDeleting(false);
    }
  };

  return (
    <div className="min-h-screen w-full starry-canvas flex flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-lg bg-[#131726]/95 border border-white/12 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/staryak-logo.png" alt="StarYak" className="w-10 h-10 object-contain" />
            <div>
              {/* Exact required title: "Wir warten auf die Bestätigung deiner Eltern" */}
              <h1 className="font-display text-base sm:text-lg font-bold text-white">
                Wir warten auf die Bestätigung deiner Eltern
              </h1>
              <p className="text-xs text-slate-400">
                Angemeldet als <span className="text-[#8B9BFF]">@{profile.username}</span>
              </p>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full text-[11px] font-semibold bg-amber-500/15 text-[#FBBF24] border border-[#FBBF24]/30 flex items-center gap-1 shrink-0">
            <Lock className="w-3 h-3" />
            <span>Gesperrt</span>
          </span>
        </div>

        {/* Info box */}
        <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
            <Sparkles className="w-4 h-4 text-emerald-400" />
            <span>6-stelliger Eltern-Bestätigungscode (OTP)</span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            Ein 6-stelliger Bestätigungscode wurde per E-Mail an{' '}
            <strong className="text-white">
              {profile.parentEmail ? maskEmailAddress(profile.parentEmail) : 'deine Eltern'}
            </strong>{' '}
            gesendet. Bitte gib den Code hier ein, um das Konto sofort zu aktivieren.
          </p>
        </div>

        {/* Feedback message */}
        {feedback && (
          <p
            className={`text-xs p-3 rounded-xl border leading-relaxed ${
              feedback.ok
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
            }`}
          >
            {feedback.text}
          </p>
        )}

        {/* Option 1: E-Mail ändern */}
        {editingEmail ? (
          <form onSubmit={handleSaveEmail} className="p-4 rounded-2xl bg-[#0B0E17] border border-white/12 space-y-3">
            <label className="block text-xs font-medium text-slate-200">
              Neue E-Mail-Adresse eines Elternteils:
            </label>
            <input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="eltern@beispiel.de"
              required
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#131726] border border-white/15 text-white text-xs placeholder:text-slate-500 focus:outline-none focus:border-[#8B9BFF]"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={emailSaving}
                className="flex-1 py-2 px-3 rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {emailSaving ? 'Speichert…' : 'Speichern'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingEmail(false);
                  setNewEmail('');
                }}
                className="py-2 px-3 rounded-full bg-[#1E2438] text-slate-300 text-xs cursor-pointer hover:bg-[#28314D]"
              >
                Abbrechen
              </button>
            </div>
          </form>
        ) : (
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => setEditingEmail(true)}
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-full bg-[#0B0E17] border border-white/15 hover:border-[#8B9BFF] text-slate-200 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Edit2 className="w-3.5 h-3.5 text-[#8B9BFF]" />
              <span>E-Mail ändern</span>
            </button>

            <button
              type="button"
              disabled={otpSending}
              onClick={() => void handleRequestOtp()}
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-full bg-[#0B0E17] border border-white/15 hover:border-emerald-500 text-slate-200 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
              <span>{otpSending ? 'Sendet…' : 'Code erneut senden'}</span>
            </button>
          </div>
        )}

        {/* OTP Entry Form */}
        <form onSubmit={handleVerifyOtp} className="p-4 rounded-2xl bg-[#0B0E17] border border-emerald-500/35 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-white mb-1.5">
              6-stelligen Bestätigungscode eingeben:
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={otpCodeInput}
              onChange={(e) => setOtpCodeInput(e.target.value.replace(/\D/g, ''))}
              placeholder="123456"
              required
              className="w-full px-4 py-3 rounded-xl bg-[#131726] border border-white/20 text-white font-mono text-center text-xl tracking-[10px] placeholder:text-slate-600 focus:outline-none focus:border-emerald-400"
            />
          </div>

          <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={otpConsentChecked}
              onChange={(e) => setOtpConsentChecked(e.target.checked)}
              required
              className="mt-0.5 h-4 w-4 rounded border-white/25 bg-[#131726] text-emerald-600 focus:ring-emerald-500 cursor-pointer shrink-0"
            />
            <span className="leading-snug">
              Ich bestätige als Elternteil / Erziehungsberechtigter die Registrierung und stimme den Schutzvorkehrungen zu.
            </span>
          </label>

          <button
            type="submit"
            disabled={otpVerifying || !otpConsentChecked || otpCodeInput.length !== 6}
            className="w-full min-h-[48px] rounded-full bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 disabled:opacity-50 text-white font-semibold text-sm shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 cursor-pointer transition-all"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{otpVerifying ? 'Prüft Code…' : 'Code bestätigen & Konto aktivieren'}</span>
          </button>
        </form>

        {/* Protection information */}
        <div className="p-3.5 rounded-xl bg-[#0B0E17] border border-white/8 text-[11px] text-slate-400 space-y-1">
          <p className="text-slate-300 font-medium flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>Voreinstellungen für 13 bis 15 Jahre nach Bestätigung:</span>
          </p>
          <p>• Profil privat · Keine DMs von Fremden · Gaming-Modus gesperrt · Meldefunktion aktiv</p>
        </div>

        {/* Option 2: Konto löschen */}
        <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-white/10 text-xs">
          <button
            type="button"
            disabled={deleting}
            onClick={() => void handleDeleteAccountClick()}
            className="inline-flex items-center gap-1.5 text-rose-400 hover:text-rose-300 cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{deleting ? 'Löscht…' : 'Konto löschen'}</span>
          </button>

          <div className="flex items-center gap-3 text-slate-400">
            <button
              type="button"
              onClick={() => setLegalTab('datenschutz')}
              className="hover:text-white cursor-pointer"
            >
              Datenschutz
            </button>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="inline-flex items-center gap-1 text-slate-300 hover:text-white cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Abmelden</span>
            </button>
          </div>
        </div>
      </div>

      {legalTab && <LegalModal initialTab={legalTab} onClose={() => setLegalTab(null)} />}
    </div>
  );
};
