import React, { useEffect, useState } from 'react';
import { useChatSession } from '../hooks/useChatSession';
import {
  clearStoredSupportSessionId,
  endSupportSession,
  getSupportSession,
  loadStoredSupportSessionId,
  type SupportSessionInfo,
} from '../lib/support';
import { ChatList } from '../components/ChatList';
import { ChatShell } from '../components/ChatShell';
import { ChatThread } from '../components/ChatThread';
import { CreateChatDialog } from '../components/CreateChatDialog';
import { GamesPanel } from '../components/GamesPanel';
import { OnboardingModeScreen } from '../components/OnboardingModeScreen';
import { ProfilePanel } from '../components/ProfilePanel';
import { LoadingState } from '../components/StateViews';
import { SupportSessionBanner } from '../components/SupportBanner';

/** Aktive Support-Sitzung eines Mitarbeiters, wird alle 20 Sekunden geprüft. */
function useSupportSession(userId: string | null) {
  const [session, setSession] = useState<SupportSessionInfo | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const storedId = userId ? loadStoredSupportSessionId() : null;
    setSession(null);
    if (!storedId) return;
    let cancelled = false;
    const refresh = async () => {
      let next: SupportSessionInfo | null = null;
      try {
        next = await getSupportSession(storedId);
      } catch {
        next = null;
      }
      if (cancelled) return;
      if (!next?.active) clearStoredSupportSessionId();
      setSession(next?.active ? next : null);
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 20_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [userId]);

  const end = async () => {
    if (!session) return;
    setBusy(true);
    try {
      await endSupportSession(session.sessionId);
    } catch {
      // Sitzung gilt lokal trotzdem als beendet.
    }
    clearStoredSupportSessionId();
    setSession(null);
    setBusy(false);
  };

  return { session, busy, end };
}

export const WebApp: React.FC = () => {
  const s = useChatSession();
  const support = useSupportSession(s.user?.id ?? null);

  if (!s.user) return null;
  if (s.profileLoading && !s.profile) {
    return (
      <div className="sse-shell-bg grid min-h-[100dvh] place-items-center">
        <LoadingState label="Profil wird geladen…" />
      </div>
    );
  }
  if (s.needsOnboarding) return <OnboardingModeScreen />;

  return (
    <>
      <ChatShell
        mobile={false}
        activeTab={s.activeTab}
        onTab={s.setActiveTab}
        unreadTotal={s.unreadTotal}
        userName={s.displayName}
        userAvatar={s.profile?.avatar_url ?? null}
        online={s.online}
        connection={s.connection}
        onRetry={s.reload}
        onNew={() => s.setShowCreate(true)}
        banner={
          support.session ? (
            <div className="fixed inset-x-0 top-0 z-[70]">
              <SupportSessionBanner session={support.session} onEnd={() => void support.end()} busy={support.busy} />
            </div>
          ) : null
        }
        list={
          <ChatList
            chats={s.chats}
            currentUserId={s.user.id}
            loading={s.loading}
            error={s.error}
            selectedChatId={s.selectedChatId}
            onSelect={s.openChat}
            onCreate={() => s.setShowCreate(true)}
            onRetry={s.reload}
          />
        }
        thread={
          s.selectedChat ? (
            <ChatThread
              chat={s.selectedChat}
              currentUserId={s.user.id}
              mobile={false}
              onBack={() => s.setSelectedChatId(null)}
            />
          ) : null
        }
        games={s.gamesVisible ? <GamesPanel onOpenChat={s.openNewChat} /> : null}
        profile={<ProfilePanel variant="web" />}
      />
      <CreateChatDialog
        open={s.showCreate}
        onClose={() => s.setShowCreate(false)}
        onStartDirect={s.startDirect}
        onCreateGroup={s.createGroup}
        onCreated={s.openChat}
      />
    </>
  );
};
