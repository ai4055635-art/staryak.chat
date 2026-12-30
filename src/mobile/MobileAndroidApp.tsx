import React, { useEffect } from 'react';
import { useChatSession } from '../hooks/useChatSession';
import { ChatList } from '../components/ChatList';
import { ChatShell } from '../components/ChatShell';
import { ChatThread } from '../components/ChatThread';
import { CreateChatDialog } from '../components/CreateChatDialog';
import { GamesPanel } from '../components/GamesPanel';
import { OnboardingModeScreen } from '../components/OnboardingModeScreen';
import { ProfilePanel } from '../components/ProfilePanel';
import { ConfigMissingState, LoadingState } from '../components/StateViews';
import { MobileLoginScreen } from './MobileLoginScreen';

interface MobileHistoryState {
  staryakMobileChat?: string;
}

const historyChat = () => (window.history.state as MobileHistoryState | null)?.staryakMobileChat;

export const MobileAndroidApp: React.FC<{ platform?: 'android' | 'ios' }> = ({ platform = 'android' }) => {
  const s = useChatSession();
  const { authenticated, selectedChat, setSelectedChatId } = s;
  const openId = selectedChat?.id ?? null;

  // Die Zurück-Taste schließt den offenen Chat statt der App.
  useEffect(() => {
    const onPopState = () => {
      if (!historyChat()) setSelectedChatId(null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [setSelectedChatId]);

  useEffect(() => {
    if (!openId || historyChat() === openId) return;
    const state: MobileHistoryState = { staryakMobileChat: openId };
    if (historyChat()) window.history.replaceState(state, '');
    else window.history.pushState(state, '');
  }, [openId]);

  useEffect(() => {
    if (authenticated && window.location.search.includes('qr=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [authenticated]);

  if (s.status === 'unconfigured') return <ConfigMissingState />;
  if (s.status === 'loading' || (authenticated && s.profileLoading && !s.profile)) {
    return (
      <div className="sy-mobile-root sse-shell-bg">
        <LoadingState label="Sitzung wird geprüft…" className="m-auto" />
      </div>
    );
  }
  if (!authenticated || !s.user) return <MobileLoginScreen platform={platform} />;
  if (s.needsOnboarding) {
    return (
      <div className="sy-mobile-root">
        <OnboardingModeScreen />
      </div>
    );
  }

  const closeChat = () => {
    if (historyChat()) window.history.back();
    else setSelectedChatId(null);
  };

  return (
    <>
      <ChatShell
        mobile
        activeTab={s.activeTab}
        onTab={s.setActiveTab}
        unreadTotal={s.unreadTotal}
        userName={s.displayName}
        userAvatar={s.profile?.avatar_url ?? null}
        online={s.online}
        connection={s.connection}
        onRetry={s.reload}
        onNew={() => s.setShowCreate(true)}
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
          selectedChat ? (
            <ChatThread chat={selectedChat} currentUserId={s.user.id} mobile onBack={closeChat} />
          ) : null
        }
        games={s.gamesVisible ? <GamesPanel onOpenChat={s.openNewChat} /> : null}
        profile={<ProfilePanel variant="mobile" platform={platform} />}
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
