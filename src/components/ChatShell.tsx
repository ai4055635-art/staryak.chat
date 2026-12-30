import React from 'react';
import { Gamepad2, MessageCircle, Plus, UserRound, type LucideIcon } from 'lucide-react';
import type { ConnectionState } from '../types';
import type { MainTab } from '../hooks/useChatSession';
import { Avatar } from './Avatar';
import { ConnectionBanner } from './StateViews';

interface ChatShellProps {
  mobile: boolean;
  activeTab: MainTab;
  onTab: (tab: MainTab) => void;
  unreadTotal: number;
  userName: string;
  userAvatar: string | null;
  online: boolean;
  connection: ConnectionState;
  onRetry: () => void;
  onNew: () => void;
  list: React.ReactNode;
  thread: React.ReactNode;
  /** null blendet den Bereich „Spielen“ aus. */
  games: React.ReactNode;
  profile: React.ReactNode;
  banner?: React.ReactNode;
}

const TABS: Array<{ id: MainTab; label: string; icon: LucideIcon }> = [
  { id: 'chats', label: 'Chats', icon: MessageCircle },
  { id: 'games', label: 'Spielen', icon: Gamepad2 },
  { id: 'profile', label: 'Profil', icon: UserRound },
];

/**
 * Gerüst der App. Breiter Bildschirm: Leiste, Chatliste und Chat nebeneinander.
 * Handy: eine Ansicht nach der anderen, Navigation unten.
 */
export const ChatShell: React.FC<ChatShellProps> = (props) => {
  const { mobile, activeTab, thread } = props;
  const tabs = props.games ? TABS : TABS.filter((tab) => tab.id !== 'games');
  const wide = (classes: string) => (mobile ? '' : classes);
  const threadOpen = activeTab === 'chats' && Boolean(thread);

  const badge =
    props.unreadTotal > 0 ? (
      <span className="absolute -right-2.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-snow px-1 text-[11px] font-extrabold text-night">
        {props.unreadTotal > 99 ? '99+' : props.unreadTotal}
      </span>
    ) : null;

  return (
    <div className={`sy-mobile-root sse-shell-bg ${wide('lg:flex-row')}`}>
      {props.banner}

      <aside
        className={`hidden w-20 shrink-0 flex-col items-center gap-2 border-r border-line bg-night-2 py-4 ${wide('lg:flex')}`}
      >
        <img src="/icon-192.png" alt="StarYak Chat" className="mb-4 h-11 w-11 rounded-2xl" />
        <nav className="flex flex-col gap-2" aria-label="Hauptnavigation">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => props.onTab(id)}
              aria-current={activeTab === id ? 'page' : undefined}
              className={`sy-tap flex h-16 w-16 flex-col items-center justify-center gap-1 rounded-2xl text-xs font-bold transition-colors ${
                activeTab === id ? 'bg-brand text-white' : 'text-mist hover:bg-panel-2 hover:text-snow'
              }`}
            >
              <span className="relative">
                <Icon className="h-5 w-5" />
                {id === 'chats' ? badge : null}
              </span>
              {label}
            </button>
          ))}
        </nav>
        <button
          type="button"
          onClick={() => props.onTab('profile')}
          className="sy-tap mt-auto rounded-full"
          aria-label={`Profil von ${props.userName} öffnen`}
          title={props.userName}
        >
          <Avatar name={props.userName} src={props.userAvatar} size="md" />
        </button>
      </aside>

      {activeTab === 'chats' ? (
        <>
          <div
            className={`min-h-0 flex-1 flex-col bg-panel/60 ${threadOpen ? 'hidden' : 'flex'} ${wide(
              'lg:flex lg:w-[360px] lg:flex-none lg:border-r lg:border-line'
            )}`}
          >
            <div className="min-h-0 flex-1" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
              {!props.online || props.connection === 'reconnecting' ? (
                <div className="px-3 pt-3">
                  <ConnectionBanner online={props.online} connection={props.connection} onRetry={props.onRetry} />
                </div>
              ) : null}
              {props.list}
            </div>
          </div>
          <main className={`min-h-0 min-w-0 flex-1 ${threadOpen ? 'flex' : 'hidden'} ${wide('lg:flex')}`}>
            {thread ?? (
              <div className="m-auto flex max-w-sm flex-col items-center gap-3 p-8 text-center">
                <MessageCircle className="h-10 w-10 text-brand-soft" />
                <h2 className="text-lg font-extrabold text-snow">Wähle links einen Chat aus</h2>
                <p className="text-sm leading-relaxed text-mist">
                  Oder schreib jemandem, den du kennst. Du brauchst nur den Benutzernamen.
                </p>
                <button type="button" onClick={props.onNew} className="sse-btn-primary sy-tap mt-1">
                  <Plus className="h-4 w-4" />
                  Neuer Chat
                </button>
              </div>
            )}
          </main>
        </>
      ) : (
        <main
          className="sse-scroll min-h-0 min-w-0 flex-1 overflow-y-auto px-3 pb-4 sm:px-6"
          style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))' }}
        >
          {activeTab === 'games' ? props.games : props.profile}
        </main>
      )}

      {threadOpen ? null : (
        <nav
          className={`grid shrink-0 ${tabs.length === 3 ? 'grid-cols-3' : 'grid-cols-2'} border-t border-line bg-night-2 pt-1.5 ${wide('lg:hidden')}`}
          style={{ paddingBottom: 'max(0.375rem, env(safe-area-inset-bottom))' }}
          aria-label="Hauptnavigation"
        >
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => props.onTab(id)}
              aria-current={activeTab === id ? 'page' : undefined}
              className={`sy-tap flex min-h-[54px] flex-col items-center justify-center gap-1 text-xs font-bold ${
                activeTab === id ? 'text-snow' : 'text-mist'
              }`}
            >
              <span
                className={`relative grid h-7 w-14 place-items-center rounded-full ${
                  activeTab === id ? 'bg-brand text-white' : ''
                }`}
              >
                <Icon className="h-5 w-5" />
                {id === 'chats' ? badge : null}
              </span>
              {label}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
};
