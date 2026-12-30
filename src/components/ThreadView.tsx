import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  Check,
  ChevronLeft,
  Clock,
  Copy,
  Loader2,
  MessageCircle,
  Search,
  Users,
  X,
} from 'lucide-react';
import type { ChatSummary, ConnectionState, MessageRow, OutgoingMessage, PublicProfile } from '../types';
import { formatDayLabel, formatTime } from '../lib/format';
import { linkify } from '../lib/linkify';
import { Avatar } from './Avatar';
import { chatDisplayName } from './ChatList';
import { Composer } from './Composer';
import { ConnectionBanner, EmptyState, ErrorState } from './StateViews';

const GROUP_WINDOW_MS = 5 * 60_000;

interface Entry {
  key: string;
  senderKey: string;
  senderName: string;
  senderAvatar: string | null;
  mine: boolean;
  body: string;
  created_at: string;
  outgoing: OutgoingMessage | null;
}

export interface ThreadViewProps {
  chat: ChatSummary;
  currentUserId: string;
  messages: MessageRow[];
  outgoing: OutgoingMessage[];
  profiles: Record<string, PublicProfile>;
  loading: boolean;
  error: string | null;
  online: boolean;
  connection: ConnectionState;
  hasOlder: boolean;
  loadingOlder: boolean;
  mobile: boolean;
  actions?: React.ReactNode;
  notice?: React.ReactNode;
  onBack: () => void;
  onLoadOlder: () => void;
  onReload: () => void;
  onSend: (text: string) => void;
  onRetry: (localId: string) => void;
  onDiscard: (localId: string) => void;
}

/** Reine Darstellung eines Chats. Alle Daten kommen von außen. */
export const ThreadView: React.FC<ThreadViewProps> = (props) => {
  const { chat, currentUserId, messages, outgoing, profiles, loading, error, online, connection, mobile } = props;
  const chatName = chatDisplayName(chat);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const atBottomRef = useRef(true);
  const layoutRef = useRef({ firstId: '', lastKey: '', height: 0 });
  const [showJump, setShowJump] = useState(false);
  const [newCount, setNewCount] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const entries = useMemo<Entry[]>(() => {
    const sent = messages.map((message): Entry => {
      const mine = message.sender_id === currentUserId;
      const profile = message.sender_id ? profiles[message.sender_id] : undefined;
      const guest = !message.sender_id && message.guest_name ? `${message.guest_name.trim()} (${message.discord_message_id ? 'Discord' : 'Gast'})` : null;
      return {
        key: message.id,
        senderKey: message.sender_id ?? `gast:${message.guest_id ?? message.guest_name ?? ''}`,
        senderName:
          guest ??
          (profile?.display_name?.trim() ||
            (chat.kind === 'direct' && chat.other_name?.trim()) ||
            'Unbekanntes Mitglied'),
        senderAvatar: profile?.avatar_url ?? null,
        mine,
        body: message.body,
        created_at: message.created_at,
        outgoing: null,
      };
    });
    const waiting = outgoing.map((item): Entry => ({
      key: item.localId,
      senderKey: item.senderId,
      senderName: 'Ich',
      senderAvatar: null,
      mine: true,
      body: item.body,
      created_at: item.created_at,
      outgoing: item,
    }));
    return [...sent, ...waiting];
  }, [messages, outgoing, profiles, currentUserId, chat.kind, chat.other_name]);

  const needle = query.trim().toLowerCase();
  const visible = needle ? entries.filter((entry) => entry.body.toLowerCase().includes(needle)) : entries;

  const jumpToBottom = (smooth: boolean) => {
    const element = scrollRef.current;
    element?.scrollTo({ top: element.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  };

  useEffect(() => {
    atBottomRef.current = true;
    layoutRef.current = { firstId: '', lastKey: '', height: 0 };
    setShowJump(false);
    setNewCount(0);
    setSearchOpen(false);
    setQuery('');
  }, [chat.id]);

  // Position halten, wenn oben ältere Nachrichten dazukommen; unten bleiben, wenn man unten war.
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element || needle) return;
    const previous = layoutRef.current;
    const first = entries[0]?.key ?? '';
    const last = entries[entries.length - 1];
    const lastKey = last?.key ?? '';
    if (previous.firstId && first !== previous.firstId && lastKey === previous.lastKey) {
      element.scrollTop += element.scrollHeight - previous.height;
    } else if (lastKey !== previous.lastKey) {
      if (atBottomRef.current || last?.mine) element.scrollTop = element.scrollHeight;
      else setNewCount((count) => count + 1);
    }
    layoutRef.current = { firstId: first, lastKey, height: element.scrollHeight };
  }, [entries, needle]);

  // Bei Größenänderung (z. B. Handy-Tastatur) unten bleiben.
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      if (atBottomRef.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const handleScroll = () => {
    const element = scrollRef.current;
    if (!element) return;
    const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
    atBottomRef.current = atBottom;
    setShowJump(!atBottom);
    if (atBottom) setNewCount(0);
  };

  const closeSearch = () => {
    setSearchOpen(false);
    setQuery('');
    atBottomRef.current = true;
    window.requestAnimationFrame(() => jumpToBottom(false));
  };

  const copy = async (entry: Entry) => {
    try {
      await navigator.clipboard.writeText(entry.body);
      setCopiedKey(entry.key);
      window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // Der Text lässt sich weiterhin markieren und von Hand kopieren.
    }
  };

  const subtitle =
    chat.kind === 'group'
      ? `${chat.member_count} ${chat.member_count === 1 ? 'Mitglied' : 'Mitglieder'}`
      : !online
        ? 'Offline'
        : connection === 'online'
          ? 'Verbunden'
          : 'Verbinde…';

  return (
    <section className="relative flex h-full min-h-0 w-full flex-col overflow-hidden" aria-label={`Chat ${chatName}`}>
      <header
        className="flex shrink-0 items-center gap-2 border-b border-line bg-panel/80 px-2 pb-2.5 backdrop-blur sm:px-4"
        style={{ paddingTop: mobile ? 'calc(env(safe-area-inset-top) + 0.6rem)' : '0.625rem' }}
      >
        <button
          type="button"
          onClick={props.onBack}
          className={`sse-icon-btn sy-tap ${mobile ? '' : 'lg:hidden'}`}
          aria-label="Zurück zu den Chats"
        >
          <ChevronLeft className="h-6 w-6" />
        </button>
        {chat.kind === 'direct' ? (
          <Avatar name={chatName} src={chat.other_avatar} size="md" />
        ) : (
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-panel-2 text-brand-soft ring-2 ring-line-strong">
            <Users className="h-5 w-5" />
          </span>
        )}
        <div className="min-w-0 flex-1 pl-1">
          <h2 className="truncate text-base font-extrabold text-snow">{chatName}</h2>
          <p className="truncate text-xs text-mist">{subtitle}</p>
        </div>
        <div className="flex shrink-0 items-center">
          <button
            type="button"
            onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
            className="sse-icon-btn sy-tap"
            aria-label="In diesem Chat suchen"
            aria-expanded={searchOpen}
          >
            <Search className="h-5 w-5" />
          </button>
          {props.actions}
        </div>
      </header>

      {searchOpen ? (
        <div className="flex shrink-0 items-center gap-2 border-b border-line bg-night-2 px-3 py-2 sm:px-5">
          <input
            autoFocus
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') closeSearch();
            }}
            placeholder="In geladenen Nachrichten suchen"
            aria-label="In geladenen Nachrichten suchen"
            className="sse-input min-h-[42px] flex-1 py-2"
          />
          {needle ? (
            <span className="shrink-0 text-xs font-semibold text-mist" role="status">
              {visible.length} Treffer
            </span>
          ) : null}
          <button type="button" onClick={closeSearch} className="sse-icon-btn sy-tap" aria-label="Suche schließen">
            <X className="h-5 w-5" />
          </button>
        </div>
      ) : null}

      {props.notice}

      {!online || connection === 'reconnecting' ? (
        <div className="shrink-0 px-3 pt-3 sm:px-5">
          <ConnectionBanner online={online} connection={connection} onRetry={props.onReload} />
        </div>
      ) : null}

      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="sse-scroll h-full overflow-y-auto overscroll-contain px-3 py-4 sm:px-6"
          aria-live="polite"
          aria-busy={loading}
        >
          {loading ? (
            <div className="flex flex-col gap-3" aria-label="Nachrichten werden geladen">
              {['w-3/5', 'w-2/5', 'w-1/2', 'w-1/3', 'w-3/5'].map((width, index) => (
                <div key={index} className={`sse-skeleton h-12 ${width} ${index % 2 ? 'self-end' : ''}`} />
              ))}
            </div>
          ) : error && entries.length === 0 ? (
            <ErrorState title="Nachrichten konnten nicht geladen werden" text={error} onRetry={props.onReload} />
          ) : entries.length === 0 ? (
            <EmptyState
              icon={MessageCircle}
              title="Noch keine Nachrichten"
              text={`Schreib die erste Nachricht an ${chatName}.`}
            />
          ) : needle && visible.length === 0 ? (
            <EmptyState icon={Search} title="Nichts gefunden" text={`Keine geladene Nachricht enthält „${query.trim()}“.`} />
          ) : (
            <div className="mx-auto flex w-full max-w-3xl flex-col">
              {props.hasOlder && !needle ? (
                <button
                  type="button"
                  onClick={props.onLoadOlder}
                  disabled={props.loadingOlder}
                  className="sse-btn-secondary sy-tap mb-3 self-center text-xs"
                >
                  {props.loadingOlder ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Ältere Nachrichten laden
                </button>
              ) : null}
              {visible.map((entry, index) => {
                const previous = visible[index - 1];
                const next = visible[index + 1];
                const day = formatDayLabel(entry.created_at);
                const newDay = !previous || formatDayLabel(previous.created_at) !== day;
                const joined = (a: Entry | undefined, b: Entry | undefined): boolean =>
                  Boolean(
                    a && b &&
                      a.senderKey === b.senderKey &&
                      formatDayLabel(a.created_at) === formatDayLabel(b.created_at) &&
                      Math.abs(Date.parse(b.created_at) - Date.parse(a.created_at)) < GROUP_WINDOW_MS
                  );
                const startsGroup = !joined(previous, entry);
                const endsGroup = !joined(entry, next);
                const failed = entry.outgoing?.status === 'failed';
                return (
                  <React.Fragment key={entry.key}>
                    {newDay ? (
                      <div className="my-3 self-center rounded-full border border-line bg-night-2 px-3 py-1 text-xs font-semibold text-mist">
                        {day}
                      </div>
                    ) : null}
                    <div
                      className={`group flex items-end gap-2 ${entry.mine ? 'justify-end' : ''} ${
                        startsGroup && !newDay ? 'mt-3' : 'mt-0.5'
                      }`}
                    >
                      {!entry.mine && chat.kind === 'group' ? (
                        <span className="w-8 shrink-0">
                          {endsGroup ? <Avatar name={entry.senderName} src={entry.senderAvatar} size="sm" /> : null}
                        </span>
                      ) : null}
                      {entry.mine && !entry.outgoing ? (
                        <CopyButton copied={copiedKey === entry.key} onClick={() => void copy(entry)} />
                      ) : null}
                      <div
                        className={`max-w-[82%] rounded-[1.25rem] px-3.5 py-2 sm:max-w-[70%] ${
                          entry.mine
                            ? `text-white ${endsGroup ? 'rounded-br-md' : ''} ${failed ? 'bg-brand/40 ring-1 ring-danger' : 'bg-brand'}`
                            : `border border-line bg-panel-2 text-snow ${endsGroup ? 'rounded-bl-md' : ''}`
                        }`}
                      >
                        {!entry.mine && startsGroup && (chat.kind === 'group' || entry.senderKey.startsWith('gast:')) ? (
                          <p className="mb-0.5 text-xs font-bold text-brand-soft">{entry.senderName}</p>
                        ) : null}
                        <p className="whitespace-pre-wrap text-[15px] leading-relaxed [overflow-wrap:anywhere]">
                          {linkify(entry.body)}
                          <span
                            className={`float-right ml-3 mt-2 inline-flex items-center gap-1 text-[11px] leading-none tabular-nums ${
                              entry.mine ? 'text-white/80' : 'text-mist'
                            }`}
                          >
                            {formatTime(entry.created_at)}
                            {entry.mine ? (
                              failed ? (
                                <AlertCircle className="h-3 w-3" aria-label="Nicht gesendet" />
                              ) : entry.outgoing ? (
                                <Clock className="h-3 w-3" aria-label="Wird gesendet" />
                              ) : (
                                <Check className="h-3 w-3" aria-label="Gesendet" />
                              )
                            ) : null}
                          </span>
                        </p>
                      </div>
                      {!entry.mine ? (
                        <CopyButton copied={copiedKey === entry.key} onClick={() => void copy(entry)} />
                      ) : null}
                    </div>
                    {failed && entry.outgoing ? (
                      <div className="mt-1 flex flex-wrap items-center justify-end gap-3 text-xs" role="alert">
                        <span className="text-danger">{entry.outgoing.error}</span>
                        <button
                          type="button"
                          onClick={() => props.onRetry(entry.key)}
                          className="sy-tap min-h-[32px] font-bold text-brand-soft hover:underline"
                        >
                          Erneut senden
                        </button>
                        <button
                          type="button"
                          onClick={() => props.onDiscard(entry.key)}
                          className="sy-tap min-h-[32px] font-bold text-mist hover:underline"
                        >
                          Verwerfen
                        </button>
                      </div>
                    ) : null}
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </div>
        {showJump && !needle ? (
          <button
            type="button"
            onClick={() => jumpToBottom(true)}
            className="sy-tap absolute bottom-3 right-4 inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border border-line-strong bg-panel px-3 text-sm font-bold text-snow shadow-[0_10px_30px_rgba(3,2,10,0.7)] hover:bg-panel-2"
            aria-label="Zur neuesten Nachricht"
          >
            {newCount > 0 ? <span>{newCount} neu</span> : null}
            <ArrowDown className="h-5 w-5" />
          </button>
        ) : null}
      </div>

      <footer
        className="shrink-0 border-t border-line bg-panel/80 px-3 pt-3 sm:px-6"
        style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      >
        <div className="mx-auto w-full max-w-3xl">
          <Composer
            key={chat.id}
            chatId={chat.id}
            chatName={chatName}
            online={online}
            mobile={mobile}
            onSend={(text) => {
              if (searchOpen) closeSearch();
              props.onSend(text);
            }}
          />
        </div>
      </footer>
    </section>
  );
};

const CopyButton: React.FC<{ copied: boolean; onClick: () => void }> = ({ copied, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="hidden h-8 w-8 shrink-0 place-items-center self-center rounded-full text-mist opacity-0 transition-opacity hover:bg-panel-2 hover:text-snow focus-visible:opacity-100 group-hover:opacity-100 sm:grid"
    aria-label={copied ? 'Kopiert' : 'Nachricht kopieren'}
  >
    {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
  </button>
);
