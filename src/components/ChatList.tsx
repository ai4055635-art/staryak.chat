import React, { useMemo, useState } from 'react';
import { Lock, MessageCircle, Plus, Search, Users } from 'lucide-react';
import type { ChatSummary } from '../types';
import { formatListTime } from '../lib/format';
import { Avatar } from './Avatar';
import { EmptyState, ErrorState } from './StateViews';

interface ChatListProps {
  chats: ChatSummary[];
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

export const ChatList: React.FC<ChatListProps> = ({
  chats,
  loading,
  error,
  selectedChatId,
  onSelect,
  onCreate,
  onRetry,
}) => {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return chats;
    return chats.filter((chat) => chatDisplayName(chat).toLowerCase().includes(needle));
  }, [chats, query]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-extrabold tracking-tight text-snow">Private Chats</h2>
            <span className="sse-badge">{chats.length}</span>
          </div>
          <p className="mt-0.5 text-xs text-mist">Nur für Mitglieder sichtbar</p>
        </div>
        <button type="button" onClick={onCreate} className="sse-btn-primary sy-tap shrink-0">
          <Plus className="h-4 w-4" />
          Neu
        </button>
      </div>

      <div className="relative mt-3 shrink-0">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-mist" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Chats durchsuchen"
          aria-label="Chats durchsuchen"
          className="sse-input pl-10"
        />
      </div>

      <div className="sse-scroll mt-3 min-h-0 flex-1 overflow-y-auto pr-1">
        {loading ? (
          <div className="flex flex-col gap-2" aria-label="Chats werden geladen">
            {[0, 1, 2, 3].map((item) => (
              <div key={item} className="flex items-center gap-3 rounded-2xl p-1.5">
                <div className="sse-skeleton h-11 w-11 rounded-2xl" />
                <div className="flex flex-1 flex-col gap-2">
                  <div className="sse-skeleton h-3.5 w-2/5" />
                  <div className="sse-skeleton h-3 w-3/5" />
                </div>
              </div>
            ))}
          </div>
        ) : error && chats.length === 0 ? (
          <ErrorState
            title="Chats konnten nicht geladen werden"
            text={error}
            onRetry={onRetry}
          />
        ) : chats.length === 0 ? (
          <EmptyState
            icon={MessageCircle}
            title="Noch keine privaten Chats"
            text="Starte einen privaten Chat oder eine Gruppe. Füge Personen über ihren Benutzernamen hinzu – nur Mitglieder sehen den Chat."
            action={
              <button type="button" onClick={onCreate} className="sse-btn-primary sy-tap">
                <Plus className="h-4 w-4" />
                Chat starten
              </button>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Search}
            title="Keine Treffer"
            text={`Kein Chat passt zu „${query.trim()}“.`}
            action={
              <button type="button" onClick={() => setQuery('')} className="sse-btn-secondary sy-tap">
                Suche zurücksetzen
              </button>
            }
          />
        ) : (
          <div className="flex flex-col gap-1.5">
            {error ? (
              <div className="sse-alert sse-alert--warn mb-1 text-xs" role="status">
                {error}
              </div>
            ) : null}
            {filtered.map((chat) => {
              const selected = selectedChatId === chat.id;
              const title = chatDisplayName(chat);
              const preview = chat.last_body
                ? chat.last_deleted
                  ? 'Nachricht gelöscht'
                  : chat.last_body
                : 'Noch keine Nachrichten';
              const timeSource = chat.last_created_at || chat.last_message_at;
              return (
                <button
                  key={chat.id}
                  type="button"
                  onClick={() => onSelect(chat.id)}
                  aria-current={selected ? 'true' : undefined}
                  className={`sy-tap flex w-full items-center gap-3 rounded-2xl border px-2.5 py-2.5 text-left transition-colors ${
                    selected
                      ? 'border-brand/60 bg-brand/15 shadow-[0_8px_26px_rgba(106,90,249,0.22)]'
                      : 'border-transparent hover:bg-panel-2'
                  }`}
                >
                  {chat.kind === 'direct' ? (
                    <Avatar name={title} src={chat.other_avatar} size="md" />
                  ) : (
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-line bg-panel-2 text-brand-soft">
                      <Users className="h-5 w-5" />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-bold text-snow">{title}</span>
                      <Lock className="h-3 w-3 shrink-0 text-brand-soft" aria-label="Privat" />
                    </span>
                    <span className="block truncate text-xs text-mist">{preview}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-[11px] font-medium text-mist">
                      {timeSource ? formatListTime(timeSource) : ''}
                    </span>
                    {chat.unread_count > 0 ? (
                      <span className="grid h-5 min-w-5 place-items-center rounded-full bg-brand px-1.5 text-[10px] font-extrabold text-white">
                        {chat.unread_count > 99 ? '99+' : chat.unread_count}
                      </span>
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
