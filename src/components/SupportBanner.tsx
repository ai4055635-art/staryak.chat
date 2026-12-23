import React from 'react';
import { Loader2, ShieldAlert } from 'lucide-react';
import type { SupportSessionInfo } from '../lib/support';

interface SupportSessionBannerProps {
  session: SupportSessionInfo;
  onEnd: () => void;
  busy?: boolean;
}

export const SupportSessionBanner: React.FC<SupportSessionBannerProps> = ({
  session,
  onEnd,
  busy = false,
}) => {
  const targetLabel =
    session.target.display_name?.trim() || session.target.email || 'Unbekannter Nutzer';
  return (
    <div
      className="flex flex-wrap items-center gap-2 border-b border-warn/40 bg-warn/15 px-4 py-2.5 text-sm font-semibold text-amber-100 backdrop-blur"
      role="status"
    >
      <ShieldAlert className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1">
        Support-Ansicht aktiv (Nutzer: {targetLabel}
        {session.target.email && session.target.email !== targetLabel
          ? ` · ${session.target.email}`
          : ''}
        )
      </span>
      <button
        type="button"
        onClick={onEnd}
        disabled={busy}
        className="sy-tap shrink-0 rounded-full border border-current/30 px-3 py-1 text-xs font-bold hover:bg-white/10 disabled:opacity-50"
      >
        {busy ? <Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" /> : null}
        Beenden
      </button>
    </div>
  );
};
