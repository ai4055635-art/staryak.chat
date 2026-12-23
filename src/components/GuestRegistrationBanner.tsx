import React from 'react';

interface GuestRegistrationBannerProps {
  onRegister: () => void;
  onDismiss: () => void;
}

export const GuestRegistrationBanner: React.FC<GuestRegistrationBannerProps> = ({
  onRegister,
  onDismiss,
}) => (
  <div
    className="flex shrink-0 flex-wrap items-center gap-2 border-t border-line bg-brand/10 px-3 py-2.5 sm:px-5"
    role="status"
  >
    <span className="min-w-0 flex-1 text-xs font-semibold leading-snug text-snow sm:text-sm">
      Gefällt dir unsere Chat-App (Web &amp; App)? Registriere dich jetzt!
    </span>
    <div className="flex shrink-0 items-center gap-1">
      <button
        type="button"
        onClick={onRegister}
        className="sse-btn-primary sy-tap min-h-[36px] px-3 text-xs"
      >
        Jetzt registrieren
      </button>
      <button
        type="button"
        onClick={onDismiss}
        className="sse-btn-ghost sy-tap min-h-[36px] px-2.5 text-xs"
      >
        Später
      </button>
    </div>
  </div>
);
