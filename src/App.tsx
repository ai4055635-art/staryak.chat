import React, { useEffect } from 'react';
import { unlockCallAudio } from './lib/callSounds';
import { AuthProvider, useAuth } from './state/AuthContext';
import { CallProvider } from './state/CallContext';
import { CallOverlay } from './components/CallOverlay';
import { mobilePlatformForPath } from './lib/supabase';
import { ConfigMissingState, LoadingState } from './components/StateViews';
import { WebAuthScreen } from './web/WebAuthScreen';
import { WebApp } from './web/WebApp';
import { MobileAndroidApp } from './mobile/MobileAndroidApp';
import { GuestRoomApp } from './guest/GuestRoomApp';
import { AdminApp } from './admin/AdminApp';
import { guestTokenForPath } from './lib/guest';

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="sse-shell-bg flex min-h-[100dvh] items-center justify-center p-4">
          <div className="sse-card w-full max-w-md p-6 text-center">
            <h1 className="text-lg font-extrabold text-snow">Die Ansicht konnte nicht geladen werden</h1>
            <p className="mt-2 text-sm leading-relaxed text-mist">
              Bitte lade die Seite neu. Es werden keine Ersatzinhalte angezeigt.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="sse-btn-primary sy-tap mt-4"
            >
              Seite neu laden
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const RoutedApp: React.FC = () => {
  const { status } = useAuth();
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '';
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  if (cleanPath === '/admin' || cleanPath.startsWith('/admin/')) {
    return <AdminApp portal="admin" />;
  }
  if (cleanPath === '/support' || cleanPath.startsWith('/support/')) {
    return <AdminApp portal="support" />;
  }
  const guestToken = pathname ? guestTokenForPath(pathname) : null;
  if (guestToken) {
    return <GuestRoomApp token={guestToken} />;
  }

  const mobilePlatform =
    typeof window !== 'undefined' ? mobilePlatformForPath(pathname) : null;

  if (mobilePlatform) {
    return <MobileAndroidApp platform={mobilePlatform} />;
  }

  if (status === 'unconfigured') {
    return <ConfigMissingState />;
  }

  if (status === 'loading') {
    return (
      <div className="sse-shell-bg grid min-h-[100dvh] place-items-center">
        <LoadingState label="Sitzung wird geprüft…" />
      </div>
    );
  }

  if (status === 'anonymous') {
    return <WebAuthScreen />;
  }

  return <WebApp />;
};

export default function App() {
  // Tonausgabe beim ersten Kontakt freischalten, damit Klingeltöne auch mobil laufen.
  useEffect(() => {
    const handler = () => unlockCallAudio();
    window.addEventListener('pointerdown', handler, { passive: true });
    window.addEventListener('keydown', handler);
    window.addEventListener('touchstart', handler, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handler);
      window.removeEventListener('keydown', handler);
      window.removeEventListener('touchstart', handler);
    };
  }, []);

  return (
    <AppErrorBoundary>
      <AuthProvider>
        <CallProvider>
          <RoutedApp />
          <CallOverlay />
        </CallProvider>
      </AuthProvider>
    </AppErrorBoundary>
  );
}
