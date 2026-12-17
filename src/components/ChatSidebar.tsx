import React, { useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  MessageSquarePlus,
  MoreVertical,
  Search,
  X,
  Star,
  VolumeX,
  Archive,
  FolderInput,
  Lock,
  QrCode,
  Settings,
  Briefcase,
  User,
  Home,
  EyeOff,
  Check,
  Radio,
  ShieldCheck,
  Gamepad2,
} from 'lucide-react';
import {
  ChatFilterTab,
  ChatThread,
  FolderName,
  UserProfile,
  WorkspaceMode,
} from '../types';

interface ChatSidebarProps {
  profile: UserProfile;
  chats: ChatThread[];
  activeChatId: string | null;
  yakiOpen: boolean;
  onSelectChat: (chatId: string) => void;
  onOpenYaki: () => void;
  onOpenDiscordHub?: () => void;
  onOpenNewChat: () => void;
  onOpenSettings: () => void;
  onOpenQR: () => void;
  onOpenSecretVault: () => void;
  onOpenSupportSecurity: () => void;
  onOpenLegal: (tab: 'impressum' | 'datenschutz' | 'agb') => void;
  onBackToLanding: () => void;
  onToggleWorkspace: (mode: WorkspaceMode) => void;
  onToggleGhostMode: () => void;
  onToggleStar: (chatId: string) => void;
  onToggleMute: (chatId: string) => void;
  onToggleArchive: (chatId: string) => void;
  onMoveFolder: (chatId: string, folder: FolderName) => void;
  onLockChat: (chatId: string) => void;
}

const FOLDERS: Array<'Alle' | FolderName | 'Archiv'> = [
  'Alle',
  'Privat',
  'Arbeit',
  'Familie',
  'Kanäle',
  'Archiv',
];

export const ChatSidebar: React.FC<ChatSidebarProps> = ({
  profile,
  chats,
  activeChatId,
  yakiOpen,
  onSelectChat,
  onOpenYaki,
  onOpenDiscordHub,
  onOpenNewChat,
  onOpenSettings,
  onOpenQR,
  onOpenSecretVault,
  onOpenSupportSecurity,
  onOpenLegal,
  onBackToLanding,
  onToggleWorkspace,
  onToggleGhostMode,
  onToggleStar,
  onToggleMute,
  onToggleArchive,
  onMoveFolder,
  onLockChat,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<ChatFilterTab>('alle');
  const [folderFilter, setFolderFilter] = useState<'Alle' | FolderName | 'Archiv'>('Alle');
  const [menuOpen, setMenuOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    chatId: string;
    x: number;
    y: number;
    showFolders?: boolean;
  } | null>(null);

  const longPressTimer = useRef<number | null>(null);

  const archivedCount = useMemo(
    () => chats.filter((c) => c.isArchived && !c.isLocked).length,
    [chats]
  );

  const lockedCount = useMemo(
    () => chats.filter((c) => c.isLocked).length,
    [chats]
  );

  const filteredChats = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const list = chats.filter((chat) => {
      if (chat.isLocked) return false;

      if (folderFilter === 'Archiv') {
        if (!chat.isArchived) return false;
      } else {
        if (chat.isArchived) return false;
        if (folderFilter !== 'Alle' && chat.folder !== folderFilter) return false;
      }

      if (filterTab === 'ungelesen' && chat.unreadCount === 0) return false;
      if (filterTab === 'gruppen' && !chat.isGroup) return false;
      if (filterTab === 'stern' && !chat.isStarred) return false;

      if (!q) return true;
      if (chat.name.toLowerCase().includes(q)) return true;
      if (chat.lastPreview.toLowerCase().includes(q)) return true;
      return chat.messages.some(
        (m) =>
          !m.deletedForAll &&
          (m.text.toLowerCase().includes(q) ||
            m.voice?.transcript.toLowerCase().includes(q) ||
            m.media?.caption?.toLowerCase().includes(q) ||
            m.poll?.question.toLowerCase().includes(q) ||
            m.event?.title.toLowerCase().includes(q))
      );
    });

    // Always pin starred chats first, then sort by lastTimestamp desc
    return [...list].sort((a, b) => {
      if (a.isStarred !== b.isStarred) return a.isStarred ? -1 : 1;
      return b.lastTimestamp - a.lastTimestamp;
    });
  }, [chats, searchQuery, filterTab, folderFilter]);

  const getSearchMatchSnippet = (chat: ChatThread): string | null => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return null;
    const match = chat.messages.find(
      (m) =>
        !m.deletedForAll &&
        (m.text.toLowerCase().includes(q) ||
          m.voice?.transcript.toLowerCase().includes(q) ||
          m.media?.caption?.toLowerCase().includes(q))
    );
    if (!match) return null;
    if (match.voice?.transcript.toLowerCase().includes(q)) {
      return `🎙️ „${match.voice.transcript}“`;
    }
    if (match.media?.caption?.toLowerCase().includes(q)) {
      return `📷 ${match.media.caption}`;
    }
    return match.text;
  };

  const openContextAt = (chatId: string, clientX: number, clientY: number) => {
    const maxX = Math.max(12, Math.min(clientX, window.innerWidth - 236));
    const maxY = Math.max(12, Math.min(clientY, window.innerHeight - 290));
    setContextMenu({ chatId, x: maxX, y: maxY, showFolders: false });
  };

  const handleTouchStart = (chatId: string, e: React.TouchEvent) => {
    const touch = e.touches[0];
    longPressTimer.current = window.setTimeout(() => {
      openContextAt(chatId, touch.clientX, touch.clientY);
    }, 520);
  };

  const handleTouchEnd = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const contextChat = contextMenu
    ? chats.find((c) => c.id === contextMenu.chatId) || null
    : null;

  return (
    <aside className="w-full md:w-[370px] lg:w-[400px] shrink-0 h-full flex flex-col bg-[#0B0E17] border-r border-white/8 relative select-none">
      {/* Top Bar matching Screenshot 2 */}
      <header className="px-4 pt-4 pb-3 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/staryak-logo.png"
            alt="StarYak"
            className="w-8 h-8 object-contain shrink-0"
          />
          <span className="font-display font-bold text-xl tracking-tight text-white whitespace-nowrap">
            Star<span className="text-[#8B9BFF]">Yak</span>
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {/* Workspace Profile Switcher (Privat / Arbeit) */}
          <button
            type="button"
            onClick={() => {
              const next: WorkspaceMode =
                profile.workspace === 'Privat' ? 'Arbeit' : 'Privat';
              onToggleWorkspace(next);
              setFolderFilter(next);
            }}
            title={`Profil wechseln (aktuell: ${profile.workspace})`}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
              profile.workspace === 'Arbeit'
                ? 'bg-[#6366F1]/20 border-[#8B9BFF]/50 text-[#C7D2FE]'
                : 'bg-[#131726] border-white/10 text-slate-300 hover:border-white/20'
            }`}
          >
            {profile.workspace === 'Arbeit' ? (
              <Briefcase className="w-3.5 h-3.5 text-[#8B9BFF]" />
            ) : (
              <User className="w-3.5 h-3.5 text-[#8B9BFF]" />
            )}
            <span>{profile.workspace}</span>
          </button>

          {/* Discord & Gaming-Hub Button (Gaming Plan only & 16+) */}
          {onOpenDiscordHub && profile.ageGroup !== '13-15' && profile.ageGroup !== 'under_16' && profile.gamingMode && (
            <button
              type="button"
              onClick={onOpenDiscordHub}
              title="Gaming-Hub · Server, Kanäle, Sprach- & Videoanrufe"
              className="w-10 h-10 rounded-full flex items-center justify-center text-[#8B9BFF] hover:bg-[#5865F2]/20 transition-colors cursor-pointer"
            >
              <Gamepad2 className="w-5 h-5" />
            </button>
          )}

          {/* Yaki AI Sparkles Button */}
          <button
            type="button"
            onClick={onOpenYaki}
            title="Yaki – dein KI-Assistent"
            className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              yakiOpen
                ? 'bg-[#FBBF24]/20 text-[#FBBF24]'
                : 'text-[#FBBF24] hover:bg-white/8'
            }`}
          >
            <Sparkles className="w-5 h-5" />
          </button>

          {/* New Chat / Group Button */}
          <button
            type="button"
            onClick={onOpenNewChat}
            title="Neuer Chat oder Gruppe"
            className="w-10 h-10 rounded-full flex items-center justify-center text-slate-200 hover:bg-white/8 transition-colors cursor-pointer"
          >
            <MessageSquarePlus className="w-5 h-5" />
          </button>

          {/* Three Dots Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              title="Menü öffnen"
              className="w-10 h-10 rounded-full flex items-center justify-center text-slate-200 hover:bg-white/8 transition-colors cursor-pointer"
            >
              <MoreVertical className="w-5 h-5" />
            </button>

            {menuOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setMenuOpen(false)}
                />
                <div className="absolute right-0 top-11 z-40 w-64 rounded-2xl bg-[#131726] border border-white/12 shadow-2xl py-2 text-sm text-slate-200">
                  {profile.username && (
                    <div className="px-4 py-2 mb-1 border-b border-white/8">
                      <p className="font-semibold text-white text-sm truncate">
                        {profile.name || 'Mein Profil'}
                      </p>
                      <p className="text-xs text-[#8B9BFF] truncate">@{profile.username}</p>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenSecretVault();
                    }}
                    className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-white/8 transition-colors cursor-pointer text-left"
                  >
                    <span className="flex items-center gap-2.5">
                      <Lock className="w-4 h-4 text-[#FBBF24]" />
                      <span>Geheim-Chat-Ordner</span>
                    </span>
                    <span className="text-xs text-slate-400 tabular-nums">
                      {lockedCount}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenQR();
                    }}
                    className="w-full px-4 py-2.5 flex items-center gap-2.5 hover:bg-white/8 transition-colors cursor-pointer text-left"
                  >
                    <QrCode className="w-4 h-4 text-[#8B9BFF]" />
                    <span>QR-Code &amp; Freunde einladen</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onToggleGhostMode();
                    }}
                    className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-white/8 transition-colors cursor-pointer text-left"
                  >
                    <span className="flex items-center gap-2.5">
                      <EyeOff className="w-4 h-4 text-purple-400" />
                      <span>Ghost-Modus</span>
                    </span>
                    <span
                      className={`text-xs font-medium ${
                        profile.ghostMode ? 'text-emerald-400' : 'text-slate-500'
                      }`}
                    >
                      {profile.ghostMode ? 'Aktiv' : 'Aus'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenSettings();
                    }}
                    className="w-full px-4 py-2.5 flex items-center gap-2.5 hover:bg-white/8 transition-colors cursor-pointer text-left"
                  >
                    <Settings className="w-4 h-4 text-slate-300" />
                    <span>Einstellungen &amp; Backup</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenSupportSecurity();
                    }}
                    className="w-full px-4 py-2.5 flex items-center gap-2.5 hover:bg-white/8 transition-colors cursor-pointer text-left"
                  >
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>Support &amp; Sicherheit</span>
                  </button>

                  <div className="my-1.5 border-t border-white/8" />

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onBackToLanding();
                    }}
                    className="w-full px-4 py-2.5 flex items-center gap-2.5 text-slate-400 hover:text-white hover:bg-white/8 transition-colors cursor-pointer text-left"
                  >
                    <Home className="w-4 h-4" />
                    <span>Startseite anzeigen</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Search Bar */}
      <div className="px-4 pb-3 shrink-0">
        <div className="relative flex items-center">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Chats und Nachrichten durchsuchen"
            className="w-full pl-10 pr-9 py-2.5 rounded-2xl bg-[#131726] border border-white/8 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-[#8B9BFF]/60 transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Suche leeren"
              className="absolute right-2.5 p-1 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Filter Pills matching Screenshot 2 */}
      <div className="px-4 pb-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
        {(
          [
            { id: 'alle', label: 'Alle' },
            { id: 'ungelesen', label: 'Ungelesen' },
            { id: 'gruppen', label: 'Gruppen' },
            { id: 'stern', label: '☆ Stern' },
          ] as Array<{ id: ChatFilterTab; label: string }>
        ).map((tab) => {
          const active = filterTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterTab(tab.id)}
              className={`px-4 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer min-h-[34px] ${
                active
                  ? 'bg-[#4C6EF5] text-white shadow-sm shadow-indigo-500/25'
                  : 'bg-[#131726] text-slate-300 border border-white/8 hover:border-white/20'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Folder Strip */}
      <div className="px-4 pb-3 flex items-center gap-1.5 overflow-x-auto border-b border-white/6 shrink-0">
        {FOLDERS.map((folder) => {
          if (folder === 'Archiv' && archivedCount === 0 && folderFilter !== 'Archiv') {
            return null;
          }
          const active = folderFilter === folder;
          return (
            <button
              key={folder}
              type="button"
              onClick={() => setFolderFilter(folder)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'bg-white/12 text-[#8B9BFF]'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
              }`}
            >
              {folder === 'Alle' ? 'Alle Ordner' : folder}
              {folder === 'Archiv' && archivedCount > 0 ? ` (${archivedCount})` : ''}
            </button>
          );
        })}
      </div>

      {/* Global Ghost Mode Banner if active */}
      {profile.ghostMode && (
        <div className="mx-4 mt-2.5 px-3 py-2 rounded-xl bg-purple-500/12 border border-purple-400/25 flex items-center justify-between text-xs text-purple-200 shrink-0">
          <span className="flex items-center gap-2">
            <EyeOff className="w-3.5 h-3.5 text-purple-300" />
            <span>Ghost-Modus aktiv (keine Lesebestätigung)</span>
          </span>
          <button
            type="button"
            onClick={onToggleGhostMode}
            className="text-purple-300 hover:text-white underline cursor-pointer ml-2"
          >
            Aus
          </button>
        </div>
      )}

      {/* Discord Server & Voice/Video Hub Shortcut (Gaming Plan only & 16+) */}
      {onOpenDiscordHub && profile.ageGroup !== '13-15' && profile.ageGroup !== 'under_16' && profile.gamingMode && (
        <div className="mx-3 mt-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenDiscordHub}
            className="w-full px-3.5 py-2.5 rounded-2xl bg-[#5865F2]/15 hover:bg-[#5865F2]/25 border border-[#5865F2]/35 flex items-center justify-between gap-2 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-[#5865F2] flex items-center justify-center text-white shrink-0">
                <Gamepad2 className="w-4 h-4" />
              </span>
              <span className="text-left min-w-0">
                <span className="block text-xs font-bold text-white truncate">
                  Discord &amp; Server-Hub
                </span>
                <span className="block text-[11px] text-[#C7D2FE] truncate">
                  Server, Kanäle, Voice &amp; Videoanruf
                </span>
              </span>
            </span>
            <span className="text-xs font-semibold text-[#8B9BFF] shrink-0">Öffnen</span>
          </button>
        </div>
      )}

      {/* Chat List */}
      <div className="flex-1 overflow-y-auto px-2 py-2 space-y-0.5">
        {filteredChats.length === 0 ? (
          <div className="py-12 px-6 text-center space-y-3">
            <p className="text-sm text-slate-400">
              {chats.filter((c) => !c.isLocked).length === 0
                ? 'Noch keine Chats vorhanden. Starte jetzt deine erste Unterhaltung.'
                : 'Keine Chats für diese Auswahl gefunden.'}
            </p>
            {chats.filter((c) => !c.isLocked).length === 0 ? (
              <button
                type="button"
                onClick={onOpenNewChat}
                className="px-4 py-2 rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] text-xs font-semibold text-white cursor-pointer"
              >
                Ersten Chat starten
              </button>
            ) : (
              (searchQuery || filterTab !== 'alle' || folderFilter !== 'Alle') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setFilterTab('alle');
                    setFolderFilter('Alle');
                  }}
                  className="px-4 py-2 rounded-full bg-[#131726] border border-white/10 text-xs text-[#8B9BFF] hover:text-white cursor-pointer"
                >
                  Filter zurücksetzen
                </button>
              )
            )}
          </div>
        ) : (
          filteredChats.map((chat) => {
            const isSelected = !yakiOpen && activeChatId === chat.id;
            const matchSnippet = getSearchMatchSnippet(chat);

            return (
              <div
                key={chat.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectChat(chat.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectChat(chat.id);
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  openContextAt(chat.id, e.clientX, e.clientY);
                }}
                onTouchStart={(e) => handleTouchStart(chat.id, e)}
                onTouchEnd={handleTouchEnd}
                onTouchMove={handleTouchEnd}
                className={`group w-full px-3 py-3 rounded-2xl flex items-center gap-3.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#8B9BFF] ${
                  isSelected
                    ? 'bg-[#161B2E] border border-white/10'
                    : 'hover:bg-[#131726]/80 border border-transparent'
                }`}
              >
                {/* Muted Round Avatar */}
                <div
                  className="w-12 h-12 rounded-full flex items-center justify-center text-white font-semibold text-base shrink-0 relative"
                  style={{ backgroundColor: chat.avatarColor }}
                >
                  {chat.isChannel ? (
                    <Radio className="w-5 h-5 text-[#FBBF24]" />
                  ) : (
                    <span>{chat.initials}</span>
                  )}
                  {chat.isStarred && (
                    <span
                      title="Stern-Chat"
                      className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#0B0E17] flex items-center justify-center"
                    >
                      <Star className="w-3 h-3 text-[#FBBF24] fill-[#FBBF24]" />
                    </span>
                  )}
                </div>

                {/* Name & Preview */}
                <div className="flex-1 min-w-0 text-left">
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-semibold text-[15px] text-white truncate">
                        {chat.name}
                        {chat.isStarred ? ' ☆' : ''}
                      </span>
                      {chat.isMuted && (
                        <VolumeX className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      )}
                    </div>
                    <span
                      className={`text-xs tabular-nums shrink-0 ${
                        chat.unreadCount > 0 ? 'text-[#8B9BFF] font-medium' : 'text-slate-400'
                      }`}
                    >
                      {chat.lastTime}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[13px] text-slate-400 truncate">
                      {chat.isTyping ? (
                        <span className="text-[#8B9BFF]">schreibt…</span>
                      ) : (
                        matchSnippet || chat.lastPreview
                      )}
                    </p>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {chat.unreadCount > 0 && (
                        <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-gradient-to-br from-[#6366F1] to-[#8B5CF6] text-white text-[11px] font-semibold flex items-center justify-center tabular-nums">
                          {chat.unreadCount}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          openContextAt(chat.id, rect.right, rect.bottom);
                        }}
                        aria-label={`Optionen für ${chat.name}`}
                        className="opacity-70 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-opacity cursor-pointer"
                      >
                        <MoreVertical className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Bottom Tip & Legal Footer */}
      <footer className="px-4 py-2.5 text-center border-t border-white/6 shrink-0 space-y-1">
        <p className="text-[11px] text-slate-500 leading-snug">
          Tipp: Halte einen Chat gedrückt (oder Rechtsklick) für Stern, Stumm und Archiv.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
          <button
            type="button"
            onClick={() => onOpenLegal('impressum')}
            className="text-slate-400 hover:text-[#8B9BFF] hover:underline cursor-pointer"
          >
            Impressum
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onOpenLegal('datenschutz')}
            className="text-slate-400 hover:text-[#8B9BFF] hover:underline cursor-pointer"
          >
            Datenschutz
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onOpenLegal('agb')}
            className="text-slate-400 hover:text-[#8B9BFF] hover:underline cursor-pointer"
          >
            AGB
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={onOpenSupportSecurity}
            className="text-slate-400 hover:text-[#8B9BFF] hover:underline cursor-pointer"
          >
            Support &amp; Sicherheit
          </button>
        </div>
      </footer>

      {/* Context Menu */}
      {contextMenu && contextChat && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setContextMenu(null)}
          />
          <div
            style={{ left: contextMenu.x, top: contextMenu.y }}
            className="fixed z-50 w-56 rounded-2xl bg-[#131726] border border-white/12 shadow-2xl py-1.5 text-sm text-slate-200"
          >
            <button
              type="button"
              onClick={() => {
                onToggleStar(contextChat.id);
                setContextMenu(null);
              }}
              className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-white/8 text-left cursor-pointer"
            >
              <Star className="w-4 h-4 text-[#FBBF24]" />
              <span>
                {contextChat.isStarred ? 'Stern entfernen' : 'Als Stern-Chat markieren'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onToggleMute(contextChat.id);
                setContextMenu(null);
              }}
              className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-white/8 text-left cursor-pointer"
            >
              <VolumeX className="w-4 h-4 text-slate-300" />
              <span>{contextChat.isMuted ? 'Ton aktivieren' : 'Stummschalten'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onToggleArchive(contextChat.id);
                setContextMenu(null);
              }}
              className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-white/8 text-left cursor-pointer"
            >
              <Archive className="w-4 h-4 text-slate-300" />
              <span>
                {contextChat.isArchived ? 'Aus Archiv holen' : 'Archivieren'}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                setContextMenu((prev) =>
                  prev ? { ...prev, showFolders: !prev.showFolders } : null
                )
              }
              className="w-full px-3.5 py-2 flex items-center justify-between hover:bg-white/8 text-left cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <FolderInput className="w-4 h-4 text-[#8B9BFF]" />
                <span>In Ordner verschieben</span>
              </span>
              <span className="text-xs text-slate-400">▸</span>
            </button>

            {contextMenu.showFolders && (
              <div className="mx-2 my-1 p-1 rounded-xl bg-[#0B0E17] border border-white/8 space-y-0.5">
                {(['Privat', 'Arbeit', 'Familie', 'Kanäle'] as FolderName[]).map(
                  (folder) => (
                    <button
                      key={folder}
                      type="button"
                      onClick={() => {
                        onMoveFolder(contextChat.id, folder);
                        setContextMenu(null);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between hover:bg-white/8 text-left cursor-pointer"
                    >
                      <span>{folder}</span>
                      {contextChat.folder === folder && (
                        <Check className="w-3.5 h-3.5 text-[#8B9BFF]" />
                      )}
                    </button>
                  )
                )}
              </div>
            )}

            <div className="my-1 border-t border-white/8" />

            <button
              type="button"
              onClick={() => {
                onLockChat(contextChat.id);
                setContextMenu(null);
              }}
              className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[#FBBF24] hover:bg-white/8 text-left cursor-pointer"
            >
              <Lock className="w-4 h-4" />
              <span>In Geheim-Chat sperren</span>
            </button>
          </div>
        </>
      )}
    </aside>
  );
};
