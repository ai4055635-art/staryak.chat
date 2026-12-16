import React, { useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { UserProfile } from '../types';
import {
  sendParentalOtpEmail,
  verifyParentalOtpCode,
} from '../services/parentalClient';
import { maskEmailAddress } from '../utils/ageAndEmail';
import { LegalModal, LegalTab } from './AppModals';

interface PendingParentWaitingViewProps {
  profile: UserProfile;
  otpToken?: string | null;
  getIdToken: () => Promise<string | null>;
  onOtpTokenIssued: (token: string) => void;
  onParentOtpApproved: (details: {
    parentVerificationId: string;
    verifiedAt: number;
  }) => void;
  onSignOut: () => Promise<void>;
}

export const PendingParentWaitingView: React.FC<PendingParentWaitingViewProps> = ({
  profile,
  otpToken,
  getIdToken,
  onOtpTokenIssued,
  onParentOtpApproved,
  onSignOut,
}) => {
  const [consentChecked, setConsentChecked] = useState(false);
  const [otpInput, setOtpInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const [legalTab, setLegalTab] = useState<LegalTab | null>(null);

  const handleSendOtp = async () => {
    if (resending || !profile.parentEmail) return;
    setResending(true);
    setFeedback(null);
    try {
      const token = await getIdToken();
      if (!token) {
        setFeedback({
          ok: false,
          text: 'Sitzung abgelaufen. Bitte melde dich erneut an.',
        });
        return;
      }
      const res = await sendParentalOtpEmail(token, {
        childUsername: profile.username || profile.name,
        childEmail: profile.contact,
        parentEmail: profile.parentEmail,
        birthDate: profile.birthDate,
      });
      if (res.sent && res.otpToken) {
        onOtpTokenIssued(res.otpToken);
        const codeHint = res.mockOtpCode ? ` (Test-Code: ${res.mockOtpCode})` : '';
        setFeedback({
          ok: true,
          text: `Ein neuer 6-stelliger Bestätigungscode wurde an ${maskEmailAddress(
            profile.parentEmail
          )} gesendet${codeHint} (15 Minuten gültig).`,
        });
      } else {
        setFeedback({
          ok: false,
          text:
            res.error ||
            'Eltern-E-Mail konnte gerade nicht versendet werden. Bitte prüfe die Resend-Konfiguration.',
        });
      }
    } finally {
      setResending(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (verifying) return;

    if (!consentChecked) {
      setFeedback({
        ok: false,
        text: 'Bitte setze zuerst den Bestätigungshaken der Eltern bzw. Erziehungsberechtigten.',
      });
      return;
    }

    const cleanCode = otpInput.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setFeedback({
        ok: false,
        text: 'Bitte gib den vollständigen 6-stelligen Code aus der Eltern-E-Mail ein.',
      });
      return;
    }

    setVerifying(true);
    setFeedback(null);
    try {
      const idToken = await getIdToken();
      if (!idToken) {
        setFeedback({
          ok: false,
          text: 'Sitzung abgelaufen. Bitte melde dich erneut an.',
        });
        return;
      }

      const res = await verifyParentalOtpCode(idToken, {
        otp: cleanCode,
        otpToken: otpToken || undefined,
        consentChecked: true,
      });

      if (!res.verified || !res.parentVerificationId || !res.verifiedAt) {
        setFeedback({
          ok: false,
          text:
            res.error ||
            'Der 6-stellige Code ist ungültig oder abgelaufen. Bitte fordere einen neuen Code an.',
        });
        return;
      }

      onParentOtpApproved({
        parentVerificationId: res.parentVerificationId,
        verifiedAt: res.verifiedAt,
      });
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="min-h-screen w-full starry-canvas flex flex-col items-center justify-center px-5 py-10">
      <div className="w-full max-w-lg bg-[#131726]/95 border border-white/12 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/staryak-logo.png"
              alt="StarYak"
              className="w-10 h-10 object-contain"
            />
            <div>
              <h1 className="font-display text-lg font-bold text-white">
                Eltern-Bestätigung per 6-stelligem Code
              </h1>
              <p className="text-xs text-slate-400">
                Konto: <span className="text-[#8B9BFF]">@{profile.username}</span>
              </p>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full text-[11px] font-semibold bg-amber-500/15 text-[#FBBF24] border border-[#FBBF24]/30 flex items-center gap-1 shrink-0">
            <Lock className="w-3 h-3" />
            <span>Gesperrt</span>
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-[#6366F1]/12 border border-[#8B9BFF]/30 flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-[#8B9BFF] shrink-0 mt-0.5" />
          <div className="text-xs text-slate-200 leading-relaxed space-y-1">
            <p className="font-semibold text-white">
              Bestätigung durch Eltern / Erziehungsberechtigte erforderlich
            </p>
            <p>
              Wir haben einen <strong className="text-white">6-stelligen Bestätigungscode</strong>{' '}
              an{' '}
              <strong className="text-[#FBBF24]">
                {profile.parentEmail ? maskEmailAddress(profile.parentEmail) : 'deine Eltern-E-Mail'}
              </strong>{' '}
              gesendet. Bitte setzt gemeinsam den Bestätigungshaken und gebt den 6-stelligen Code
              ein, um den Chat freizuschalten.
            </p>
          </div>
        </div>

        <form onSubmit={handleVerifyOtp} className="space-y-4">
          <label className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-[#0B0E17] border border-white/12 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-white/25 bg-[#131726] text-[#6366F1] focus:ring-[#8B9BFF] cursor-pointer shrink-0"
              required
            />
            <span className="text-xs text-slate-200 leading-relaxed">
              Ich bestätige als Elternteil / Erziehungsberechtigter (mindestens 18 Jahre), dass{' '}
              <strong className="text-white">@{profile.username}</strong> StarYak Chat mit aktivem
              Jugendschutz nutzen darf.
            </span>
          </label>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-[#FBBF24]" />
              <span>6-stelliger Bestätigungscode aus der Eltern-E-Mail</span>
            </label>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              className="w-full px-4 py-3.5 rounded-xl bg-[#0B0E17] border border-white/15 text-center text-2xl font-bold font-mono tracking-[0.45em] text-white placeholder:text-slate-600 focus:outline-none focus:border-[#8B9BFF]"
              required
            />
          </div>

          {feedback && (
            <p
              className={`text-xs leading-relaxed ${
                feedback.ok ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {feedback.text}
            </p>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="submit"
              disabled={verifying || !consentChecked || otpInput.length !== 6}
              className="flex-1 min-h-[48px] px-4 py-2.5 rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{verifying ? 'Code wird geprüft…' : 'Bestätigen & freischalten'}</span>
            </button>

            <button
              type="button"
              disabled={resending || !profile.parentEmail}
              onClick={() => void handleSendOtp()}
              className="flex-1 min-h-[48px] px-4 py-2.5 rounded-full bg-[#0B0E17] border border-white/15 hover:border-[#8B9BFF] disabled:opacity-50 text-slate-200 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Mail className="w-4 h-4 text-[#FBBF24]" />
              <span>{resending ? 'Sendet…' : '6-stelligen Code senden'}</span>
            </button>
          </div>
        </form>

        <div className="p-3 rounded-xl bg-[#0B0E17] border border-white/8 text-[11px] text-slate-400 flex items-center justify-between gap-2">
          <span>Jugendschutz nach Freischaltung:</span>
          <span className="text-emerald-300 font-medium">
            Privates Profil · Kein Gaming-Modus
          </span>
        </div>

        <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
          <a
            href="mailto:support@sseasum.eu"
            className="text-[#8B9BFF] hover:underline"
          >
            Hilfe: support@sseasum.eu
          </a>
          <div className="flex items-center gap-3">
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
              className="inline-flex items-center gap-1 text-rose-300 hover:text-rose-200 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Abmelden</span>
            </button>
          </div>
        </div>
      </div>

      {legalTab && (
        <LegalModal initialTab={legalTab} onClose={() => setLegalTab(null)} />
      )}
    </div>
  );
};
