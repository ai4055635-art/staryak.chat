import React, { useEffect, useState } from 'react';
import {
  MessageCircle,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../state/AuthContext';
import { useChannels } from '../hooks/useChannels';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { OPERATOR_URL, SITE_URL } from '../lib/supabase';
import { Avatar } from '../components/Avatar';
import { ChannelList } from '../components/ChannelList';
import { ChatThread } from '../components/ChatThread';
import { CommunityPanel } from '../components/CommunityPanel';
import { CreateChannelDialog } from '../components/CreateChannelDialog';
import { Logo } from '../components/Logo';
import { ProfilePanel } from '../components/ProfilePanel';
import {
  ConnectionBadge,
  ConnectionBanner,
} from '../components/StateViews';

type WebTab = 'chats' | 'community' | 'profile';

const NAV_ITEMS: Array<{ id: WebTab; label: string; icon: LucideIcon }> = [
  { id: 'chats', label: 'Chats', icon: MessageCircle },
  { id: 'community', label: 'Community', icon: Users },
  { id: 'profile', label: 'Profil', icon: UserRound },
];

export const WebApp: React.FC = () => {
  const { user, profile } = useAuth();
  const online = useNetworkStatus();
  const {
    channels,
    latestByChannel,
    loading,
    error,
    connection,
    reload,
    createChannel,
  } = useChannels(true);

  const [activeTab, setActiveTab] = useState<WebTab>('chats');
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  useEffect(() => {
    if (!selectedChannelId) return;
    if (loading) return;
    if (!channels.some((channel) => channel.id === selectedChannelId)) {
      setSelectedChannelId(null);
    }
  }, [channels, loading, selectedChannelId]);

  if (!user) return null;

  const selectedChannel = selectedChannelId
    ? channels.find((channel) => channel.id === selectedChannelId) ?? null
    : null;

  const handleCreateBase = async (name: string, description: string) => {
    return createChannel(name, description, user.id);
  };

  const handleCreateAndOpen = async (name: string, description: string) => {
    const channel = await handleCreateBase(name, description);
    setSelectedChannelId(channel.id);
    setActiveTab('chats');
    return channel;
  };

  const openChannel = (channelId: string) => {
    setSelectedChannelId(channelId);
    setActiveTab('chats');
  };

  const avatarName = profile?.display_name || user.email || 'StarYak Nutzer';
  const showBanner = !online || connection === 'reconnecting';

  return (
    <div className="sse-shell-bg flex h-[100dvh] flex-col overflow-hidden lg:flex-row">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-line bg-panel/70 px-4 py-5 backdrop-blur lg:flex">
        <Logo />
        <nav className="mt-7 flex flex-col gap-1.5" aria-label="Hauptnavigation">
          {NAV_ITEMS.map((item) => {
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
              <span className="block truncate text-xs text-mist">{user.email}</span>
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
              setSelectedChannelId(null);
            }}
            className="sy-tap"
            aria-label="Zu den Chats"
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
                  selectedChannel
                    ? 'hidden lg:flex lg:w-[340px] lg:shrink-0 lg:flex-col'
                    : 'flex h-full flex-col lg:w-[340px] lg:shrink-0'
                }`}
              >
                <ChannelList
                  channels={channels}
                  latestByChannel={latestByChannel}
                  loading={loading}
                  error={error}
                  selectedChannelId={selectedChannelId}
                  onSelect={openChannel}
                  onCreate={() => setShowCreate(true)}
                  onRetry={reload}
                  variant="web"
                />
              </div>

              <div
                className={`min-h-0 flex-1 ${selectedChannel ? 'flex' : 'hidden lg:flex'}`}
              >
                {selectedChannel ? (
                  <div className="h-full w-full min-w-0">
                    <ChatThread
                      channel={selectedChannel}
                      currentUserId={user.id}
                      ownProfile={profile}
                      variant="web"
                      onBack={() => setSelectedChannelId(null)}
                    />
                  </div>
                ) : (
                  <div className="sse-card hidden h-full w-full flex-col items-center justify-center gap-3 p-8 text-center lg:flex">
                    <span className="grid h-16 w-16 place-items-center rounded-2xl border border-line-strong bg-brand/15 text-brand-soft shadow-[0_0_34px_rgba(106,90,249,0.25)]">
                      <MessageCircle className="h-8 w-8" />
                    </span>
                    <h2 className="text-lg font-extrabold text-snow">Chat auswählen</h2>
                    <p className="max-w-sm text-sm leading-relaxed text-mist">
                      Wähle links einen Chat aus oder erstelle einen neuen Chat. Alle Nachrichten
                      werden in Echtzeit über Supabase geladen.
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : activeTab === 'community' ? (
            <div className="sse-scroll h-full overflow-y-auto pr-1">
              <CommunityPanel
                channels={channels}
                channelsLoading={loading}
                channelsError={error}
                onRetryChannels={reload}
                onOpenChannel={openChannel}
                onCreateChannel={handleCreateBase}
                currentUserId={user.id}
                variant="web"
              />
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
          <div className="grid grid-cols-3 gap-1.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    if (item.id !== 'chats') setSelectedChannelId(null);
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

      <CreateChannelDialog
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onCreate={handleCreateAndOpen}
      />
    </div>
  );
};
