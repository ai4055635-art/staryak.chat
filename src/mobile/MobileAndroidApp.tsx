import React, { useEffect, useState } from 'react';
import { MessageCircle, UserRound, type LucideIcon } from 'lucide-react';
import { useAuth } from '../state/AuthContext';
import { useChats } from '../hooks/useChats';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { Avatar } from '../components/Avatar';
import { ChatList } from '../components/ChatList';
import { ChatThread } from '../components/ChatThread';
import { CreateChatDialog } from '../components/CreateChatDialog';
import { ProfilePanel } from '../components/ProfilePanel';
import {
  ConfigMissingState,
  ConnectionBadge,
  ConnectionBanner,
  LoadingState,
} from '../components/StateViews';
import { MobileLoginScreen } from './MobileLoginScreen';

type MobileTab = 'chats' | 'profile';

const MOBILE_TABS: Array<{ id: MobileTab; label: string; icon: LucideIcon }> = [
  { id: 'chats', label: 'Chats', icon: MessageCircle },
  { id: 'profile', label: 'Profil', icon: UserRound },
];

interface MobileHistoryState {
  staryakMobileChat?: string;
}

export const MobileAndroidApp: React.FC = () => {
  const { status, user, profile } = useAuth();
  const online = useNetworkStatus();
  const authenticated = status === 'authenticated' && Boolean(user);

  const {
    chats,
    loading,
    error,
    connection,
    reload,
    startDirect,
    createGroup,
  } = useChats(authenticated);

  const [activeTab, setActiveTab] = useState<MobileTab>('chats');
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  useEffect(() => {
    const onPopState = () => {
      setSelectedChatId(null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (authenticated && window.location.search.includes('qr=')) {
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch {
        // ignore
      }
    }
  }, [authenticated]);

  if (status === 'unconfigured') return <ConfigMissingState />;
  if (status === 'loading') {
    return (
      <div className="sy-mobile-root sse-shell-bg">
        <LoadingState label="Sitzung wird geprüft…" className="m-auto" />
      </div>
    );
  }
  if (!authenticated || !user) return <MobileLoginScreen />;

  const selectedChat = selectedChatId
    ? chats.find((chat) => chat.id === selectedChatId) ?? null
    : null;

  const openChat = (chatId: string) => {
    setSelectedChatId(chatId);
    setActiveTab('chats');
    try {
      window.history.pushState(
        { staryakMobileChat: chatId } satisfies MobileHistoryState,
        ''
      );
    } catch {
      // ignore history errors in restricted WebViews
    }
  };

  const closeChat = () => {
    const state = window.history.state as MobileHistoryState | null;
    if (state && state.staryakMobileChat) {
      window.history.back();
    } else {
      setSelectedChatId(null);
    }
  };

  if (selectedChat) {
    return (
      <div className="sy-mobile-root">
        <ChatThread
          chat={selectedChat}
          currentUserId={user.id}
          ownProfile={profile}
          variant="mobile"
          onBack={closeChat}
        />
      </div>
    );
  }

  const avatarName = profile?.display_name || user.email || 'StarYak Nutzer';

  return (
    <div className="sy-mobile-root">
      <header
        className="shrink-0 border-b border-line bg-panel/85 px-4 pb-3 backdrop-blur"
        style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}
      >
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setActiveTab('chats')}
            className="sy-tap flex items-center gap-2.5"
            aria-label="Zu den Chats"
          >
            <img
              src="/staryak-logo.png"
              alt=""
              className="h-9 w-9 rounded-xl object-cover shadow-[0_0_20px_rgba(106,90,249,0.45)] ring-1 ring-line-strong"
            />
            <span className="text-left leading-tight">
              <span className="block text-base font-extrabold text-snow">StarYak</span>
              <span className="block text-[9px] font-bold uppercase tracking-[0.24em] text-brand-soft">
                Chat
              </span>
            </span>
          </button>
          <div className="flex items-center gap-2">
            <ConnectionBadge online={online} connection={connection} />
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className="sy-tap rounded-full"
              aria-label="Profil öffnen"
            >
              <Avatar name={avatarName} src={profile?.avatar_url} size="md" />
            </button>
          </div>
        </div>
      </header>

      {!online || connection === 'reconnecting' ? (
        <div className="shrink-0 px-4 pt-3">
          <ConnectionBanner online={online} connection={connection} onRetry={reload} />
        </div>
      ) : null}

      <main className="min-h-0 flex-1 overflow-hidden">
        {activeTab === 'chats' ? (
          <div className="h-full px-4 py-4">
            <div className="sse-card flex h-full min-h-0 flex-col p-4">
              <ChatList
                chats={chats}
                loading={loading}
                error={error}
                selectedChatId={selectedChatId}
                onSelect={openChat}
                onCreate={() => setShowCreate(true)}
                onRetry={reload}
              />
            </div>
          </div>
        ) : (
          <div className="sse-scroll h-full overflow-y-auto px-4 py-4">
            <ProfilePanel variant="mobile" />
          </div>
        )}
      </main>

      <nav
        className="shrink-0 border-t border-line bg-panel px-2 pt-2"
        style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
        aria-label="Hauptnavigation"
      >
        <div className="grid grid-cols-2 gap-1.5">
          {MOBILE_TABS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`sy-tap flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-full text-[11px] font-bold transition-colors ${
                  active
                    ? 'bg-brand text-white shadow-[0_10px_26px_rgba(106,90,249,0.35)]'
                    : 'text-mist active:bg-panel-2'
                }`}
              >
                <Icon className="h-5 w-5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </nav>

      <CreateChatDialog
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onStartDirect={startDirect}
        onCreateGroup={createGroup}
        onCreated={openChat}
      />
    </div>
  );
};
