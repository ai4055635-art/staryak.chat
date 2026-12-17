import React, { useMemo, useState } from 'react';
import { Hash, MessageCircle, Plus, Search } from 'lucide-react';
import type { Channel, LatestMessage } from '../types';
import { formatListTime } from '../lib/format';
import { EmptyState, ErrorState } from './StateViews';

interface ChannelListProps {
  channels: Channel[];
  latestByChannel: Record<string, LatestMessage>;
  loading: boolean;
  error: string | null;
  selectedChannelId?: string | null;
  onSelect: (channelId: string) => void;
  onCreate: () => void;
  onRetry: () => void;
  variant?: 'web' | 'mobile';
}

export const ChannelList: React.FC<ChannelListProps> = ({
  channels,
  latestByChannel,
  loading,
  error,
  selectedChannelId,
  onSelect,
  onCreate,
  onRetry,
}) => {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return channels;
    return channels.filter(
      (channel) =>
        channel.name.toLowerCase().includes(needle) ||
        channel.description.toLowerCase().includes(needle)
    );
  }, [channels, query]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-extrabold tracking-tight text-snow">Chats</h2>
            <span className="sse-badge">{channels.length}</span>
          </div>
          <p className="mt-0.5 text-xs text-mist">Unterhaltungen aus Supabase</p>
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
        ) : error && channels.length === 0 ? (
          <ErrorState
            title="Chats konnten nicht geladen werden"
            text={error}
            onRetry={onRetry}
          />
        ) : channels.length === 0 ? (
          <EmptyState
            icon={MessageCircle}
            title="Noch keine Chats"
            text="In Supabase gibt es noch keine Unterhaltungen. Erstelle den ersten Chat und schreibe die erste Nachricht."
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
            {filtered.map((channel) => {
              const latest = latestByChannel[channel.id];
              const selected = selectedChannelId === channel.id;
              return (
                <button
                  key={channel.id}
                  type="button"
                  onClick={() => onSelect(channel.id)}
                  aria-current={selected ? 'true' : undefined}
                  className={`sy-tap flex w-full items-center gap-3 rounded-2xl border px-2.5 py-2.5 text-left transition-colors ${
                    selected
                      ? 'border-brand/60 bg-brand/15 shadow-[0_8px_26px_rgba(106,90,249,0.22)]'
                      : 'border-transparent hover:bg-panel-2'
                  }`}
                >
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-line bg-panel-2 text-brand-soft">
                    <Hash className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-snow">
                      {channel.name}
                    </span>
                    <span className="block truncate text-xs text-mist">
                      {latest ? latest.body : 'Noch keine Nachrichten'}
                    </span>
                  </span>
                  <span className="shrink-0 text-[11px] font-medium text-mist">
                    {latest ? formatListTime(latest.created_at) : ''}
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
