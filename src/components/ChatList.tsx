import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BellOff, MessageCircle, Plus, Search, Star, Users } from 'lucide-react';
import type { ChatSummary } from '../types';
import { formatListTime } from '../lib/format';
import { lastActivity } from '../lib/readState';
import { Avatar } from './Avatar';
import { EmptyState, ErrorState } from './StateViews';

type Filter = 'all' | 'unread' | 'groups' | 'archived';

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: 'Alle' },
  { id: 'unread', label: 'Ungelesen' },
  { id: 'groups', label: 'Gruppen' },
  { id: 'archived', label: 'Archiv' },
];

interface ChatListProps {
  chats: ChatSummary[];
  currentUserId: string;
  loading: boolean;
  error: string | null;
  selectedChatId?: string | null;
  onSelect: (chatId: string) => void;
  onCreate: () => void;
  onRetry: () => void;
}

export function chatDisplayName(chat: ChatSummary): string {
  if (chat.kind === 'direct') return chat.other_name?.trim() || 'Direkter Chat';
  return chat.title?.trim() || 'Private Gruppe';
}

function previewText(chat: ChatSummary, currentUserId: string): string {
  if (chat.last_deleted) return 'Nachricht gelöscht';
  if (!chat.last_body) return 'Noch keine Nachrichten';
  return chat.last_sender_id === currentUserId ? `Du: ${chat.last_body}` : chat.last_body;
}

export const ChatList: React.FC<ChatListProps> = ({
  chats,
  currentUserId,
  loading,
  error,
  selectedChatId,
  onSelect,
  onCreate,
  onRetry,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const searchRef = useRef<HTMLInputElement | null>(null);

  // Strg+K springt in die Suche.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const needle = query.trim().toLowerCase();
  const hasArchive = chats.some((chat) => chat.archived);

  const visible = useMemo(() => {
    const matches = chats.filter((chat) => {
      if (needle) return chatDisplayName(chat).toLowerCase().includes(needle);
      if (filter === 'archived') return chat.archived;
      if (chat.archived) return false;
      if (filter === 'unread') return chat.unread_count > 0;
      if (filter === 'groups') return chat.kind === 'group';
      return true;
    });
    return matches.sort(
      (a, b) => Number(b.starred) - Number(a.starred) || lastActivity(b) - lastActivity(a)
    );
  }, [chats, needle, filter]);

  const reset = () => {
    setQuery('');
    setFilter('all');
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-3 px-4 pt-4">
        <h1 className="text-2xl font-extrabold text-snow">Chats</h1>
        <button type="button" onClick={onCreate} className="sse-btn-primary sy-tap">
          <Plus className="h-4 w-4" />
          Neuer Chat
        </button>
      </div>

      <div className="relative mx-4 mt-3 shrink-0">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-mist" />
        <input
          ref={searchRef}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Chats durchsuchen"
          aria-label="Chats durchsuchen"
          className="sse-input"
          style={{ paddingLeft: '2.75rem' }}
        />
      </div>

      <div className="flex shrink-0 gap-1.5 overflow-x-auto px-4 py-3" role="group" aria-label="Chats filtern">
        {FILTERS.filter((item) => item.id !== 'archived' || hasArchive).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setFilter(item.id)}
            aria-pressed={filter === item.id}
            className={`sy-tap min-h-[36px] shrink-0 rounded-full border px-3.5 text-sm font-bold transition-colors ${
              filter === item.id
                ? 'border-brand bg-brand/25 text-snow'
                : 'border-line text-mist hover:border-line-strong hover:text-snow'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="sse-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {loading && chats.length === 0 ? (
          <div className="flex flex-col gap-2" aria-label="Chats werden geladen">
            {[0, 1, 2, 3, 4].map((item) => (
              <div key={item} className="flex items-center gap-3 p-2">
                <div className="sse-skeleton h-10 w-10" style={{ borderRadius: 999 }} />
                <div className="flex flex-1 flex-col gap-2">
                  <div className="sse-skeleton h-3.5 w-2/5" />
                  <div className="sse-skeleton h-3 w-3/5" />
                </div>
              </div>
            ))}
          </div>
        ) : error && chats.length === 0 ? (
          <ErrorState title="Chats konnten nicht geladen werden" text={error} onRetry={onRetry} />
        ) : chats.length === 0 ? (
          <EmptyState
            icon={MessageCircle}
            title="Noch keine Chats"
            text="Starte deinen ersten Chat. Du brauchst nur den Benutzernamen der anderen Person."
          />
        ) : visible.length === 0 ? (
          <EmptyState
            icon={Search}
            title={needle ? 'Kein Chat gefunden' : 'Hier ist gerade nichts'}
            text={needle ? `Kein Chat passt zu „${query.trim()}“.` : 'In diesem Filter gibt es keine Chats.'}
            action={
              <button type="button" onClick={reset} className="sse-btn-secondary sy-tap">
                Alle Chats zeigen
              </button>
            }
          />
        ) : (
          <ul className="flex flex-col gap-0.5">
            {visible.map((chat) => {
              const selected = selectedChatId === chat.id;
              const title = chatDisplayName(chat);
              const unread = chat.unread_count > 0 && !selected;
              const time = chat.last_created_at || chat.last_message_at;
              return (
                <li key={chat.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(chat.id)}
                    aria-current={selected ? 'true' : undefined}
                    className={`sy-tap flex w-full items-center gap-3 rounded-2xl px-2.5 py-2.5 text-left transition-colors ${
                      selected ? 'bg-brand/25' : 'hover:bg-panel-2'
                    }`}
                  >
                    {chat.kind === 'direct' ? (
                      <Avatar name={title} src={chat.other_avatar} size="md" />
                    ) : (
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-panel-2 text-brand-soft ring-2 ring-line-strong">
                        <Users className="h-5 w-5" />
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-[15px] font-bold text-snow">{title}</span>
                        {chat.starred ? (
                          <Star className="h-3.5 w-3.5 shrink-0 fill-current text-brand-soft" aria-label="Favorit" />
                        ) : null}
                        {chat.muted ? (
                          <BellOff className="h-3.5 w-3.5 shrink-0 text-mist" aria-label="Stumm" />
                        ) : null}
                        <span className={`ml-auto shrink-0 pl-2 text-xs ${unread ? 'font-bold text-brand-soft' : 'text-mist'}`}>
                          {time ? formatListTime(time) : ''}
                        </span>
                      </span>
                      <span className="mt-0.5 flex items-center gap-2">
                        <span className={`min-w-0 flex-1 truncate text-sm ${unread ? 'font-semibold text-snow' : 'text-mist'}`}>
                          {previewText(chat, currentUserId)}
                        </span>
                        {unread ? (
                          <span
                            className={`grid h-5 min-w-5 shrink-0 place-items-center rounded-full px-1.5 text-[11px] font-extrabold ${
                              chat.muted ? 'bg-panel-2 text-mist' : 'bg-brand text-white'
                            }`}
                          >
                            {chat.unread_count > 99 ? '99+' : chat.unread_count}
                          </span>
                        ) : null}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};
