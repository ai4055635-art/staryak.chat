import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  Copy,
  Link2,
  Loader2,
  MessageCircle,
  Phone,
  Send,
  UserPlus,
  Video,
} from 'lucide-react';
import type { CallKind, ChatSummary, PublicProfile } from '../types';
import type { Profile } from '../state/AuthContext';
import { useCall } from '../state/CallContext';
import { useMessages } from '../hooks/useMessages';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { formatDayLabel, formatTime } from '../lib/format';
import { usePersistentString } from '../hooks/usePersistentString';
import { MESSAGE_MAX, unicodeLength } from '../lib/validation';
import {
  createGuestLink,
  getGuestLink,
  revokeGuestLink,
  type GuestLinkState,
} from '../lib/guest';
import { Avatar } from './Avatar';
import { ConnectionBadge, ConnectionBanner, EmptyState, ErrorState } from './StateViews';

interface ChatThreadProps {
  chat: ChatSummary;
  currentUserId: string;
  ownProfile: Profile | null;
  variant: 'web' | 'mobile';
  onBack?: () => void;
}

export const ChatThread: React.FC<ChatThreadProps> = ({
  chat,
  currentUserId,
  ownProfile,
  variant,
  onBack,
}) => {
  const { messages, profiles, loading, error, connection, reload, sendMessage } = useMessages(
    chat.id,
    true
  );
  const chatName =
    chat.kind === 'direct'
      ? chat.other_name?.trim() || 'Direkter Chat'
      : chat.title?.trim() || 'Private Gruppe';
  const chatSubtitle =
    chat.kind === 'direct'
      ? 'Private Unterhaltung · nur für Mitglieder sichtbar'
      : `Private Gruppe · ${chat.member_count} Mitglied${chat.member_count === 1 ? '' : 'er'}`;
  const online = useNetworkStatus();
  // Entwurf pro Chat auch bei Rotation/Reload erhalten.
  const [draft, setDraft] = usePersistentString(`staryak-draft:chat:${chat.id}`, '');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [callError, setCallError] = useState<string | null>(null);
  const [guestLink, setGuestLink] = useState<GuestLinkState | null>(null);
  const [showGuestLink, setShowGuestLink] = useState(false);
  const [guestLinkBusy, setGuestLinkBusy] = useState(false);
  const [guestLinkError, setGuestLinkError] = useState<string | null>(null);
  const [guestLinkCopied, setGuestLinkCopied] = useState(false);
  const { startCall, active: activeCall } = useCall();

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const previousCountRef = useRef(0);

  const scrollToBottom = (smooth = false) => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTo({ top: element.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  };

  useEffect(() => {
    setSendError(null);
    setCallError(null);
    setGuestLink(null);
    setShowGuestLink(false);
    setGuestLinkError(null);
    setGuestLinkCopied(false);
    previousCountRef.current = 0;
  }, [chat.id]);

  useEffect(() => {
    let cancelled = false;
    getGuestLink(chat.id)
      .then((state) => {
        if (!cancelled) setGuestLink(state);
      })
      .catch(() => {
        if (!cancelled) setGuestLink(null);
      });
    return () => {
      cancelled = true;
    };
  }, [chat.id]);

  const guestLinkUrl = guestLink?.token
    ? `${window.location.origin}/j/${guestLink.token}`
    : '';

  const handleGuestLinkClick = async () => {
    if (guestLink?.active && guestLink.token) {
      setGuestLinkCopied(false);
      setShowGuestLink((value) => !value);
      return;
    }
    setGuestLinkBusy(true);
    setGuestLinkError(null);
    try {
      const state = await createGuestLink(chat.id);
      setGuestLink(state);
      setShowGuestLink(true);
      setGuestLinkCopied(false);
    } catch (err) {
      setGuestLinkError(
        err instanceof Error ? err.message : 'Gast-Link konnte nicht erstellt werden.'
      );
    } finally {
      setGuestLinkBusy(false);
    }
  };

  const handleCopyGuestLink = async () => {
    if (!guestLinkUrl) return;
    try {
      await navigator.clipboard.writeText(guestLinkUrl);
      setGuestLinkCopied(true);
      window.setTimeout(() => setGuestLinkCopied(false), 2000);
    } catch {
      setGuestLinkError(
        'Link konnte nicht automatisch kopiert werden. Bitte markiere den Link und kopiere ihn manuell.'
      );
    }
  };

  const handleRevokeGuestLink = async () => {
    setGuestLinkBusy(true);
    setGuestLinkError(null);
    try {
      await revokeGuestLink(chat.id);
      setGuestLink({ token: null, active: false, is_host: true });
      setShowGuestLink(false);
      setGuestLinkCopied(false);
    } catch (err) {
      setGuestLinkError(
        err instanceof Error ? err.message : 'Gast-Link konnte nicht deaktiviert werden.'
      );
    } finally {
      setGuestLinkBusy(false);
    }
  };

  useEffect(() => {
    if (loading) return;
    const frame = window.requestAnimationFrame(() => scrollToBottom(false));
    return () => window.cancelAnimationFrame(frame);
  }, [loading, chat.id]);

  useEffect(() => {
    if (messages.length === 0) return;
    if (messages.length !== previousCountRef.current) {
      const isInitial = previousCountRef.current === 0;
      previousCountRef.current = messages.length;
      const last = messages[messages.length - 1];
      const isMine = last?.sender_id === currentUserId;
      window.requestAnimationFrame(() => scrollToBottom(!isInitial && isMine));
    }
  }, [messages, currentUserId]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 120)}px`;
  }, [draft]);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const onResize = () => {
      window.setTimeout(() => scrollToBottom(false), 80);
    };
    viewport.addEventListener('resize', onResize);
    return () => viewport.removeEventListener('resize', onResize);
  }, []);

  const ownPublicProfile = useMemo<PublicProfile | null>(() => {
    if (!ownProfile) return null;
    return {
      id: ownProfile.id,
      display_name: ownProfile.display_name,
      avatar_url: ownProfile.avatar_url,
      about: ownProfile.about,
      last_seen_at: ownProfile.last_seen_at,
    };
  }, [ownProfile]);

  const handleSend = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    if (!online) {
      setSendError('Du bist offline. Bitte prüfe deine Internetverbindung und versuche es erneut.');
      return;
    }
    setSending(true);
    setSendError(null);
    try {
      await sendMessage(text, currentUserId, ownPublicProfile);
      setDraft('');
      window.requestAnimationFrame(() => scrollToBottom(true));
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Nachricht konnte nicht gesendet werden.');
    } finally {
      setSending(false);
    }
  };

  const handleStartCall = async (kind: CallKind) => {
    if (chat.kind !== 'direct' || !chat.other_user_id) return;
    setCallError(null);
    try {
      await startCall({
        conversationId: chat.id,
        kind,
        peer: {
          id: chat.other_user_id,
          name: chat.other_name?.trim() || 'Unbekannt',
          avatar: chat.other_avatar ?? null,
        },
      });
    } catch (err) {
      setCallError(err instanceof Error ? err.message : 'Anruf konnte nicht gestartet werden.');
    }
  };

  const canCall = chat.kind === 'direct' && Boolean(chat.other_user_id);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void handleSend();
    }
  };

  const canSend = draft.trim().length > 0 && !sending && online;

  const isMobile = variant === 'mobile';
  const rootClass = isMobile
    ? 'flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-night'
    : 'sse-card flex h-full min-h-0 flex-col overflow-hidden';

  return (
    <section className={rootClass} aria-label={`Chat ${chatName}`}>
      <header
        className={`flex shrink-0 items-center gap-2 border-b border-line px-3 pb-3 sm:px-5 ${
          isMobile ? 'sy-tap' : 'py-3.5'
        }`}
        style={isMobile ? { paddingTop: 'calc(env(safe-area-inset-top) + 0.65rem)' } : undefined}
      >
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            className="sse-icon-btn sy-tap"
            aria-label="Zurück zu Chats"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        ) : null}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-extrabold text-snow sm:text-lg">
            {chatName}
          </h2>
          <p className="truncate text-xs text-mist">{chatSubtitle}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => void handleGuestLinkClick()}
            disabled={guestLinkBusy}
            className="sse-btn-secondary sy-tap min-h-[38px] px-3 text-xs disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="Gast-Link erstellen"
            title="Gast-Link erstellen"
          >
            {guestLinkBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <UserPlus className="h-4 w-4" />
            )}
            <span className="hidden sm:inline">Gast-Link erstellen</span>
          </button>
        </div>
        {canCall ? (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => void handleStartCall('audio')}
              disabled={Boolean(activeCall)}
              className="sse-icon-btn sy-tap disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Sprachanruf starten"
              title={activeCall ? 'Es läuft bereits ein Anruf' : 'Sprachanruf starten'}
            >
              <Phone className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => void handleStartCall('video')}
              disabled={Boolean(activeCall)}
              className="sse-icon-btn sy-tap disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Videoanruf starten"
              title={activeCall ? 'Es läuft bereits ein Anruf' : 'Videoanruf starten'}
            >
              <Video className="h-5 w-5" />
            </button>
          </div>
        ) : null}
        <ConnectionBadge online={online} connection={connection} />
      </header>

      {guestLink?.active && guestLink.token && showGuestLink ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-night-2/70 px-3 py-2 sm:px-5">
          <Link2 className="h-4 w-4 shrink-0 text-brand-soft" />
          <input
            readOnly
            value={guestLinkUrl}
            aria-label="Gast-Link"
            onFocus={(event) => event.currentTarget.select()}
            className="sse-input min-h-[38px] min-w-[180px] flex-1 py-1.5 text-xs"
          />
          <button
            type="button"
            onClick={() => void handleCopyGuestLink()}
            className="sse-btn-secondary sy-tap min-h-[38px] px-3 text-xs"
          >
            {guestLinkCopied ? (
              <Check className="h-4 w-4" />
            ) : (
              <Copy className="h-4 w-4" />
            )}
            {guestLinkCopied ? 'Kopiert' : 'Kopieren'}
          </button>
          {guestLink.is_host ? (
            <button
              type="button"
              onClick={() => void handleRevokeGuestLink()}
              disabled={guestLinkBusy}
              className="sse-btn-ghost sy-tap min-h-[38px] px-3 text-xs disabled:cursor-not-allowed disabled:opacity-50"
            >
              Link deaktivieren
            </button>
          ) : null}
        </div>
      ) : null}

      {guestLinkError ? (
        <div className="shrink-0 px-3 pt-3 sm:px-5">
          <div className="sse-alert sse-alert--error text-xs" role="alert">
            {guestLinkError}
          </div>
        </div>
      ) : null}

      {!online || connection === 'reconnecting' ? (
        <div className="shrink-0 px-3 pt-3 sm:px-5">
          <ConnectionBanner online={online} connection={connection} onRetry={reload} />
        </div>
      ) : null}

      <div
        ref={scrollRef}
        className="sse-scroll min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-5"
        aria-live="polite"
        aria-busy={loading}
      >
        {loading ? (
          <div className="flex flex-col gap-3">
            {[0, 1, 2, 3, 4].map((item) => (
              <div
                key={item}
                className={`flex ${item % 2 === 0 ? 'justify-start' : 'justify-end'}`}
              >
                <div
                  className={`sse-skeleton h-14 rounded-2xl ${
                    item % 2 === 0 ? 'w-3/5' : 'w-2/5'
                  }`}
                />
              </div>
            ))}
          </div>
        ) : error ? (
          <ErrorState
            title="Nachrichten konnten nicht geladen werden"
            text={error}
            onRetry={reload}
          />
        ) : messages.length === 0 ? (
          <EmptyState
            icon={MessageCircle}
            title="Noch keine Nachrichten"
            text={`Schreibe die erste Nachricht in „${chatName}“.`}
          />
        ) : (
          <div className="flex flex-col gap-2.5">
            {messages.map((message, index) => {
              const previous = messages[index - 1];
              const dayLabel = formatDayLabel(message.created_at);
              const previousDayLabel = previous ? formatDayLabel(previous.created_at) : null;
              const showDay = !previous || dayLabel !== previousDayLabel;
              const mine = message.sender_id === currentUserId;
              const sender =
                mine && ownPublicProfile
                  ? ownPublicProfile
                  : message.sender_id
                    ? profiles[message.sender_id]
                    : undefined;
              const guestMessage = !message.sender_id && Boolean(message.guest_name);
              const senderName = mine
                ? sender?.display_name?.trim() || 'Ich'
                : guestMessage
                  ? `${message.guest_name?.trim()} (Gast)`
                  : sender?.display_name?.trim() || 'Unbekanntes Mitglied';

              return (
                <React.Fragment key={message.id}>
                  {showDay ? (
                    <div className="my-1 flex items-center gap-3">
                      <span className="h-px flex-1 bg-line" />
                      <span className="rounded-full border border-line bg-night-2 px-2.5 py-0.5 text-[11px] font-semibold text-mist">
                        {dayLabel}
                      </span>
                      <span className="h-px flex-1 bg-line" />
                    </div>
                  ) : null}
                  <div className={`flex items-end gap-2.5 ${mine ? 'justify-end' : 'justify-start'}`}>
                    {!mine ? (
                      <Avatar
                        name={senderName}
                        src={sender?.avatar_url}
                        size="sm"
                        className="mb-0.5"
                      />
                    ) : null}
                    <div
                      className={`max-w-[84%] rounded-2xl px-3.5 py-2.5 sm:max-w-[72%] ${
                        mine
                          ? 'rounded-br-md bg-brand text-white shadow-[0_10px_30px_rgba(106,90,249,0.3)]'
                          : 'rounded-bl-md border border-line bg-panel-2 text-snow'
                      }`}
                    >
                      {!mine ? (
                        <p className="sy-text-safe mb-0.5 text-[11px] font-bold text-brand-soft" dir="auto">
                          {senderName}
                        </p>
                      ) : null}
                      <p
                        className="sy-text-safe whitespace-pre-wrap break-words text-[15px] leading-relaxed"
                        dir="auto"
                      >
                        {message.body}
                      </p>
                      <p
                        className={`mt-1 text-right text-[10px] tabular-nums ${
                          mine ? 'text-white/75' : 'text-mist/80'
                        }`}
                      >
                        {formatTime(message.created_at)}
                      </p>
                    </div>
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        )}
      </div>

      <div
        className="shrink-0 border-t border-line bg-panel/95 px-3 pt-3 sm:px-5"
        style={
          isMobile
            ? { paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }
            : { paddingBottom: '0.9rem' }
        }
      >
        {callError ? (
          <div className="sse-alert sse-alert--error mb-2 text-xs" role="alert">
            {callError}
          </div>
        ) : null}
        {sendError ? (
          <div className="sse-alert sse-alert--error mb-2 text-xs" role="alert">
            {sendError}
          </div>
        ) : null}
        {unicodeLength(draft) > MESSAGE_MAX - 400 ? (
          <p className="mb-1 text-right text-[11px] text-mist" aria-live="polite">
            {unicodeLength(draft)}/{MESSAGE_MAX} Zeichen
          </p>
        ) : null}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void handleSend();
          }}
          className="flex items-end gap-2"
        >
          <textarea
            ref={textareaRef}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleKeyDown}
            onFocus={() => window.setTimeout(() => scrollToBottom(false), 250)}
            placeholder={`Nachricht an ${chatName}…`}
            rows={1}
            maxLength={MESSAGE_MAX}
            dir="auto"
            enterKeyHint="send"
            aria-label="Nachricht schreiben"
            className="sse-input sy-text-safe max-h-[120px] min-h-[48px] min-w-0 flex-1 resize-none rounded-[1.5rem] py-3 leading-snug"
          />
          <button
            type="submit"
            disabled={!canSend}
            className="sse-btn-primary sse-btn-square sy-tap"
            aria-label="Nachricht senden"
            title={online ? 'Nachricht senden' : 'Offline – Nachricht kann nicht gesendet werden'}
          >
            {sending ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Send className="h-5 w-5" />
            )}
          </button>
        </form>
      </div>
    </section>
  );
};
