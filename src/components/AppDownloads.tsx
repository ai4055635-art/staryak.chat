import React from 'react';
import { Download } from 'lucide-react';
import { SITE_URL } from '../lib/supabase';

/** Direkte Downloads. Im Browser ohne Installation geht alles auch. */
export const AppDownloads: React.FC<{ className?: string }> = ({ className = '' }) => (
  <section className={`flex flex-col gap-2 ${className}`} aria-label="StarYak aufs Handy holen">
    <p className="text-sm text-mist">Läuft im Browser ohne Installation. Für den Startbildschirm:</p>
    <div className="flex flex-wrap gap-2">
      <a href={`${SITE_URL}/StarYakChat.apk`} className="sse-btn-secondary sy-tap">
        <Download className="h-4 w-4" />
        Android (APK)
      </a>
      <a href={`${SITE_URL}/iosdown`} className="sse-btn-secondary sy-tap">
        <Download className="h-4 w-4" />
        iPhone (Profil)
      </a>
    </div>
    <details className="text-xs leading-relaxed text-mist">
      <summary className="sy-tap cursor-pointer py-1 font-semibold">So wird es installiert</summary>
      <p className="mt-1">
        Android: Datei öffnen und „Installation aus dieser Quelle“ erlauben. iPhone: Seite in Safari öffnen, Profil
        laden, dann in den Einstellungen auf „Profil geladen“ tippen und installieren.
      </p>
    </details>
  </section>
);
