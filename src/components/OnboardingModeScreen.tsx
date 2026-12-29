import React, { useRef, useState } from 'react';
import { ArrowRight, Loader2 } from 'lucide-react';
import { useAuth } from '../state/AuthContext';
import { isAccountMode, type AccountMode } from '../lib/modes';
import { Logo } from './Logo';
import { ModeSelector } from './ModeSelector';
import { Alert } from './StateViews';
import { safeGetItem, safeSetItem } from '../lib/safeStorage';

const ONBOARDING_MODE_KEY = 'staryak-onboarding-mode';

export const OnboardingModeScreen: React.FC = () => {
  const { profile, setAccountMode } = useAuth();
  const [selected, setSelected] = useState<AccountMode | null>(() => {
    if (isAccountMode(profile?.account_mode)) return profile.account_mode;
    const stored = safeGetItem('local', ONBOARDING_MODE_KEY);
    return isAccountMode(stored) ? stored : null;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  const selectMode = (mode: AccountMode) => {
    setSelected(mode);
    safeSetItem('local', ONBOARDING_MODE_KEY, mode);
  };

  const handleConfirm = async () => {
    if (!selected || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await setAccountMode(selected);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Auswahl konnte nicht gespeichert werden.');
      setBusy(false);
      busyRef.current = false;
    }
  };

  return (
    <div className="sse-shell-bg sy-safe-x flex min-h-[100dvh] flex-col overflow-y-auto">
      <div
        className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-5 px-4 py-8 sm:px-6"
        style={{
          paddingTop: 'max(1.5rem, env(safe-area-inset-top))',
          paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))',
        }}
      >
        <Logo />
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.24em] text-brand-soft">
            Onboarding
          </p>
          <h1 className="mt-1 text-3xl font-extrabold leading-tight tracking-tight text-snow">
            Wähle deinen StarYak-Bereich
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-mist">
            {profile?.display_name ? `Hallo ${profile.display_name}. ` : ''}
            Alle Tarife sind kostenlos. Du kannst den Bereich jederzeit in den Einstellungen
            wechseln. Deine Chats bleiben erhalten.
          </p>
        </div>

        <ModeSelector value={selected} onSelect={selectMode} disabled={busy} />

        {error ? <Alert tone="error">{error}</Alert> : null}

        <button
          type="button"
          onClick={() => void handleConfirm()}
          disabled={!selected || busy}
          className="sse-btn-primary sy-tap min-h-[56px] w-full text-base"
        >
          {busy ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <ArrowRight className="h-5 w-5" />
          )}
          Auswahl übernehmen
        </button>
      </div>
    </div>
  );
};
