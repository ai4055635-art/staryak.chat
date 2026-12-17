import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Inbox,
  Info,
  Loader2,
  RefreshCw,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import type { ConnectionState } from '../types';
import { SITE_URL } from '../lib/supabase';

export const LoadingState: React.FC<{ label?: string; className?: string }> = ({
  label = 'Wird geladen…',
  className = '',
}) => (
  <div className={`flex items-center justify-center gap-3 py-10 text-sm font-medium text-mist ${className}`}>
    <Loader2 className="h-5 w-5 animate-spin text-brand-soft" />
    <span>{label}</span>
  </div>
);

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  text: string;
  action?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon: Icon = Inbox,
  title,
  text,
  action,
  className = '',
}) => (
  <div className={`flex flex-col items-center justify-center gap-3 px-5 py-10 text-center ${className}`}>
    <span className="grid h-14 w-14 place-items-center rounded-2xl border border-line-strong bg-brand/15 text-brand-soft shadow-[0_0_30px_rgba(106,90,249,0.2)]">
      <Icon className="h-7 w-7" />
    </span>
    <div>
      <p className="text-base font-extrabold text-snow">{title}</p>
      <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-mist">{text}</p>
    </div>
    {action ? <div className="mt-1">{action}</div> : null}
  </div>
);

interface ErrorStateProps {
  title?: string;
  text: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title = 'Etwas ist schiefgelaufen',
  text,
  onRetry,
  retryLabel = 'Erneut versuchen',
  className = '',
}) => (
  <div className={`flex flex-col items-center justify-center gap-3 px-5 py-8 text-center ${className}`}>
    <span className="grid h-12 w-12 place-items-center rounded-2xl border border-danger/40 bg-danger/10 text-danger">
      <AlertTriangle className="h-6 w-6" />
    </span>
    <div>
      <p className="text-base font-extrabold text-snow">{title}</p>
      <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-mist">{text}</p>
    </div>
    {onRetry ? (
      <button type="button" onClick={onRetry} className="sse-btn-secondary sy-tap mt-1">
        <RefreshCw className="h-4 w-4" />
        {retryLabel}
      </button>
    ) : null}
  </div>
);

interface AlertProps {
  tone?: 'info' | 'error' | 'success' | 'warn';
  children: React.ReactNode;
  className?: string;
}

export const Alert: React.FC<AlertProps> = ({ tone = 'info', children, className = '' }) => {
  const toneClass =
    tone === 'error'
      ? 'sse-alert--error'
      : tone === 'success'
        ? 'sse-alert--success'
        : tone === 'warn'
          ? 'sse-alert--warn'
          : '';
  const Icon = tone === 'success' ? CheckCircle2 : tone === 'info' ? Info : AlertTriangle;
  return (
    <div
      className={`sse-alert ${toneClass} ${className}`}
      role={tone === 'error' || tone === 'warn' ? 'alert' : 'status'}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
};

export const ConfigMissingState: React.FC = () => (
  <div className="sse-shell-bg flex min-h-[100dvh] items-center justify-center px-4 py-10">
    <div className="sse-card w-full max-w-lg p-6 sm:p-8">
      <div className="mb-4 flex items-center gap-3">
        <span className="grid h-12 w-12 place-items-center rounded-2xl border border-warn/40 bg-warn/10 text-warn">
          <AlertTriangle className="h-6 w-6" />
        </span>
        <h1 className="text-xl font-extrabold text-snow">Supabase ist nicht konfiguriert</h1>
      </div>
      <p className="text-sm leading-relaxed text-mist">
        StarYak Chat benötigt eine Supabase-Verbindung. Bitte setze die folgenden Umgebungsvariablen
        in der Umgebung der Anwendung (z. B. bei Vercel) und baue die App neu:
      </p>
      <pre className="mt-4 overflow-x-auto rounded-2xl border border-line bg-night-2 p-4 text-xs leading-relaxed text-brand-soft">
        VITE_SUPABASE_URL=&quot;https://DEIN-PROJEKT.supabase.co&quot;{'\n'}
        VITE_SUPABASE_ANON_KEY=&quot;DEIN_PUBLISHABLE_KEY&quot;
      </pre>
      <p className="mt-4 text-xs leading-relaxed text-mist">
        Ohne gültige Supabase-Verbindung werden keine Ersatzinhalte angezeigt. Die offizielle Web-App läuft unter{' '}
        <a
          href={SITE_URL}
          className="font-semibold text-brand-soft hover:underline"
          target="_blank"
          rel="noreferrer"
        >
          www.staryak.chat
        </a>
        , die StarYak-App für Android nutzt eine eigene Ansicht.
      </p>
    </div>
  </div>
);

interface ConnectionBadgeProps {
  online: boolean;
  connection: ConnectionState;
}

export const ConnectionBadge: React.FC<ConnectionBadgeProps> = ({ online, connection }) => {
  if (!online) {
    return (
      <span className="sse-badge sse-badge--offline">
        <span className="h-1.5 w-1.5 rounded-full bg-danger" />
        Offline
      </span>
    );
  }
  if (connection === 'online') {
    return (
      <span className="sse-badge sse-badge--online">
        <span className="h-1.5 w-1.5 rounded-full bg-success" />
        Live
      </span>
    );
  }
  if (connection === 'reconnecting') {
    return (
      <span className="sse-badge sse-badge--warn">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-warn" />
        Verbinde neu…
      </span>
    );
  }
  return (
    <span className="sse-badge">
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand-soft" />
      Verbinde…
    </span>
  );
};

interface ConnectionBannerProps {
  online: boolean;
  connection: ConnectionState;
  onRetry?: () => void;
}

export const ConnectionBanner: React.FC<ConnectionBannerProps> = ({
  online,
  connection,
  onRetry,
}) => {
  if (online && connection !== 'reconnecting') return null;
  const offline = !online;
  return (
    <div
      className={`flex flex-wrap items-center gap-2 rounded-2xl border px-3.5 py-2.5 text-sm font-medium ${
        offline
          ? 'border-danger/40 bg-danger/10 text-rose-100'
          : 'border-warn/40 bg-warn/10 text-amber-100'
      }`}
      role="status"
    >
      {offline ? (
        <WifiOff className="h-4 w-4 shrink-0" />
      ) : (
        <RefreshCw className="h-4 w-4 shrink-0 animate-spin" />
      )}
      <span className="min-w-0 flex-1">
        {offline
          ? 'Offline – keine Internetverbindung. Nachrichten werden erst nach dem Verbinden gesendet.'
          : 'Verbindung zu Supabase unterbrochen – die App verbindet sich automatisch neu.'}
      </span>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="sy-tap shrink-0 rounded-full border border-current/30 px-3 py-1 text-xs font-bold hover:bg-white/10"
        >
          Jetzt versuchen
        </button>
      ) : null}
    </div>
  );
};
