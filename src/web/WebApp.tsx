import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MessageCircle,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../state/AuthContext';
import { useChats } from '../hooks/useChats';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { OPERATOR_URL, SITE_URL } from '../lib/supabase';
import { promptPushAfterLogin, syncPushSubscription } from '../lib/push';
import { onAppResume } from '../lib/appResume';
import {
  claimPendingGuestRoom,
  clearPendingClaim,
  loadPendingClaim,
} from '../lib/guest';
import {
  clearStoredSupportSessionId,
  endSupportSession,
  getSupportSession,
  loadStoredSupportSessionId,
  type SupportSessionInfo,
} from '../lib/support';
import { SupportSessionBanner } from '../components/SupportBanner';
import { Avatar } from '../components/Avatar';
import { ChatList } from '../components/ChatList';
import { ChatThread } from '../components/ChatThread';
import { CreateChatDialog } from '../components/CreateChatDialog';
import { Logo } from '../components/Logo';
import { OnboardingModeScreen } from '../components/OnboardingModeScreen';
import { ProfilePanel } from '../components/ProfilePanel';
import {
  ConnectionBadge,
  ConnectionBanner,
  LoadingState,
} from '../components/StateViews';

type WebTab = 'chats' | 'profile';

export const WebApp: React.FC = () => {
  const { user, profile, profileLoading } = useAuth();
  const online = useNetworkStatus();
  const {
    chats,
    loading,
    error,
    connection,
    reload,
    startDirect,
    createGroup,
  } = useChats(true);

  const [activeTab, setActiveTab] = useState<WebTab>('chats');
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [pendingChatId, setPendingChatId] = useState<string | null>(null);
  const [supportSession, setSupportSession] = useState<SupportSessionInfo | null>(null);
  const [supportEnding, setSupportEnding] = useState(false);
  const claimBusyRef = useRef(false);

  const mode = profile?.account_mode ?? null;

  const navItems = useMemo<Array<{ id: WebTab; label: string; icon: LucideIcon }>>(
    () => [
      { id: 'chats', label: 'Chats', icon: MessageCircle },
      { id: 'profile', label: 'Profil', icon: UserRound },
    ],
    []
  );

  useEffect(() => {
    if (!selectedChatId) return;
    if (loading) return;
    if (!chats.some((chat) => chat.id === selectedChatId)) {
      setSelectedChatId(null);
    }
  }, [chats, loading, selectedChatId]);

  useEffect(() => {
    if (!user) return;
    void promptPushAfterLogin();
    return onAppResume(() => {
      void syncPushSubscription();
    });
  }, [user]);

  // Aktive Support-Sitzung des Mitarbeiters als Banner anzeigen.
  useEffect(() => {
    if (!user) return;
    const storedId = loadStoredSupportSessionId();
    if (!storedId) {
      setSupportSession(null);
      return;
    }
    let cancelled = false;
    const refresh = async () => {
      try {
        const next = await getSupportSession(storedId);
        if (cancelled) return;
        if (next.active) {
          setSupportSession(next);
        } else {
          clearStoredSupportSessionId();
          setSupportSession(null);
        }
      } catch {
        if (!cancelled) {
          clearStoredSupportSessionId();
          setSupportSession(null);
        }
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 20_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [user]);

  const handleEndSupport = async () => {
    if (!supportSession) return;
    setSupportEnding(true);
    try {
      await endSupportSession(supportSession.sessionId);
    } catch {
      // Sitzung gilt lokal trotzdem als beendet.
    }
    clearStoredSupportSessionId();
    setSupportSession(null);
    setSupportEnding(false);
  };

  // Nach Registrierung/Anmeldung den Gast-Raum übernehmen und öffnen.
  useEffect(() => {
    if (!user || !profile) return;
    if (claimBusyRef.current || !loadPendingClaim()) return;
    claimBusyRef.current = true;
    void (async () => {
      try {
        const conversationId = await claimPendingGuestRoom();
        if (conversationId) setPendingChatId(conversationId);
      } catch {
        clearPendingClaim();
      } finally {
        claimBusyRef.current = false;
        reload();
      }
    })();
  }, [user, profile, reload]);

  useEffect(() => {
    if (!pendingChatId || loading) return;
    if (!chats.some((chat) => chat.id === pendingChatId)) return;
    setSelectedChatId(pendingChatId);
    setActiveTab('chats');
    setPendingChatId(null);
  }, [pendingChatId, chats, loading]);

  // Push-Benachrichtigungen öffnen den Chat über /?chat=<id>.
  useEffect(() => {
    if (!user || loading || chats.length === 0) return;
    let target: string | null = null;
    try {
      target = new URLSearchParams(window.location.search).get('chat');
    } catch {
      target = null;
    }
    if (!target || !chats.some((chat) => chat.id === target)) return;
    if (selectedChatId !== target) setSelectedChatId(target);
    setActiveTab('chats');
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('chat');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // Chat ist trotzdem geöffnet.
    }
  }, [user, chats, loading, selectedChatId]);

  if (!user) return null;

  if (profileLoading && !profile) {
    return (
      <div className="sse-shell-bg grid min-h-[100dvh] place-items-center">
        <LoadingState label="Profil wird geladen…" />
      </div>
    );
  }

  if (profile && !mode) {
    return <OnboardingModeScreen />;
  }

  const selectedChat = selectedChatId
    ? chats.find((chat) => chat.id === selectedChatId) ?? null
    : null;

  const openChat = (chatId: string) => {
    setSelectedChatId(chatId);
    setActiveTab('chats');
  };

  const avatarName = profile?.display_name || user.email || 'StarYak Nutzer';
  const showBanner = !online || connection === 'reconnecting';


  return (
    <div className="sse-shell-bg sy-safe-x flex h-[100dvh] flex-col overflow-hidden lg:flex-row">
      {supportSession ? (
        <div className="fixed inset-x-0 top-0 z-[70]">
          <SupportSessionBanner
            session={supportSession}
            onEnd={() => void handleEndSupport()}
            busy={supportEnding}
          />
        </div>
      ) : null}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-line bg-panel/70 px-4 py-5 backdrop-blur lg:flex">
        <Logo />
        <nav className="mt-7 flex flex-col gap-1.5" aria-label="Hauptnavigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`sy-tap flex min-h-[46px] items-center gap-3 rounded-full px-4 text-sm font-bold transition-colors ${
                  active
                    ? 'bg-brand text-white shadow-[0_10px_26px_rgba(106,90,249,0.35)]'
                    : 'text-mist hover:bg-panel-2 hover:text-snow'
                }`}
              >
                <Icon className="h-5 w-5" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="mt-auto flex flex-col gap-3">
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className="sy-tap flex items-center gap-3 rounded-2xl border border-line bg-night-2/70 p-3 text-left transition-colors hover:border-line-strong"
          >
            <Avatar name={avatarName} src={profile?.avatar_url} size="md" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold text-snow">
                {profile?.display_name || 'Mein Konto'}
              </span>
              <span className="block truncate text-xs text-mist">
                {profile?.username ? `@${profile.username}` : user.email}
              </span>
            </span>
          </button>
          <div className="flex items-center justify-between text-[11px] text-mist">
            <a
              href={SITE_URL}
              target="_blank"
              rel="noreferrer"
              className="hover:text-brand-soft"
            >
              www.staryak.chat
            </a>
            <a
              href={OPERATOR_URL}
              target="_blank"
              rel="noreferrer"
              className="hover:text-brand-soft"
            >
              sseasum.eu
            </a>
          </div>
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header
          className="flex shrink-0 items-center justify-between gap-3 border-b border-line bg-panel/80 px-4 pb-3 backdrop-blur lg:hidden"
          style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}
        >
          <button
            type="button"
            onClick={() => {
              setActiveTab('chats');
              setSelectedChatId(null);
            }}
            className="sy-tap"
            aria-label="Zur Startansicht"
          >
            <Logo compact />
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
        </header>

        <main className="min-h-0 flex-1 overflow-hidden p-3 pb-2 sm:p-5">
          {showBanner ? (
            <div className="mb-3">
              <ConnectionBanner online={online} connection={connection} onRetry={reload} />
            </div>
          ) : null}

          {activeTab === 'chats' ? (
            <div className="flex h-full min-h-0 flex-col gap-3 lg:flex-row">
              <div
                className={`sse-card min-h-0 p-4 ${
                  selectedChat
                    ? 'hidden lg:flex lg:w-[340px] lg:shrink-0 lg:flex-col'
                    : 'flex h-full flex-col lg:w-[340px] lg:shrink-0'
                }`}
              >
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

              <div
                className={`min-h-0 flex-1 ${selectedChat ? 'flex' : 'hidden lg:flex'}`}
              >
                {selectedChat ? (
                  <div className="h-full w-full min-w-0">
                    <ChatThread
                      chat={selectedChat}
                      currentUserId={user.id}
                      ownProfile={profile}
                      variant="web"
                      onBack={() => setSelectedChatId(null)}
                    />
                  </div>
                ) : (
                  <div className="sse-card hidden h-full w-full flex-col items-center justify-center gap-3 p-8 text-center lg:flex">
                    <span className="grid h-16 w-16 place-items-center rounded-2xl border border-line-strong bg-brand/15 text-brand-soft shadow-[0_0_34px_rgba(106,90,249,0.25)]">
                      <MessageCircle className="h-8 w-8" />
                    </span>
                    <h2 className="text-lg font-extrabold text-snow">Privaten Chat auswählen</h2>
                    <p className="max-w-sm text-sm leading-relaxed text-mist">
                      Wähle links einen privaten Chat aus oder starte einen neuen Chat über den
                      Benutzernamen einer Person. Nachrichten werden in Echtzeit über Supabase
                      geladen.
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="sse-scroll h-full overflow-y-auto pr-1">
              <ProfilePanel variant="web" />
            </div>
          )}
        </main>

        <nav
          className="shrink-0 border-t border-line bg-panel px-2 pt-2 lg:hidden"
          style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
          aria-label="Hauptnavigation"
        >
          <div
            className="grid gap-1.5"
            style={{ gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))` }}
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    if (item.id !== 'chats') setSelectedChatId(null);
                  }}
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
      </div>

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
