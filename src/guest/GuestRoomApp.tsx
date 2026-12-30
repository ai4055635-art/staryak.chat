import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, LogIn, MessageCircle, Send, UserPlus } from 'lucide-react';
import type { MessageRow } from '../types';
import { formatDayLabel, formatTime } from '../lib/format';
import {
  dismissGuestBanner,
  fetchGuestRoom,
  isGuestBannerDismissed,
  joinGuestRoom,
  loadGuestSession,
  savePendingClaim,
  sendGuestMessage,
  type GuestRoomState,
  type GuestSession,
} from '../lib/guest';
import { Avatar } from '../components/Avatar';
import { Logo } from '../components/Logo';
import { GuestRegistrationBanner } from '../components/GuestRegistrationBanner';
import { Alert, EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { usePersistentString } from '../hooks/usePersistentString';
import { MESSAGE_MAX, sanitizeGuestName, unicodeLength } from '../lib/validation';

interface GuestRoomAppProps {
  token: string;
}

const BANNER_DELAY_MS = 60_000;
const BANNER_MESSAGE_COUNT = 3;
const POLL_INTERVAL_MS = 2500;

function guestErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function isRoomInactive(message: string): boolean {
  return /nicht mehr aktiv|ungültig|deaktiviert/i.test(message);
}

const GuestJoinScreen: React.FC<{
  token: string;
  onJoined: (session: GuestSession) => void;
}> = ({ token, onJoined }) => {
  const [name, setName] = usePersistentString(`staryak-draft:guest-name:${token}`, '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busyRef.current) return;
    const clean = sanitizeGuestName(name);
    if (!clean) {
      setError('Bitte gib einen Spitznamen ein.');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const session = await joinGuestRoom(token, clean);
      onJoined(session);
    } catch (err) {
      setError(guestErrorMessage(err, 'Der Gast-Raum konnte nicht geöffnet werden.'));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="sse-shell-bg flex min-h-[100dvh] flex-col">
      <header
        className="mx-auto flex w-full max-w-md items-center justify-between px-4 pb-2 sm:px-6"
        style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))' }}
      >
        <Logo />
        <span className="sse-badge">Gast</span>
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 items-center px-4 py-6 sm:px-6">
        <section className="sse-card w-full p-5 sm:p-7">
          <div className="mb-4 flex items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-line-strong bg-brand/15 text-brand-soft">
              <MessageCircle className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h1 className="text-lg font-extrabold text-snow">Gast-Raum beitreten</h1>
              <p className="text-xs text-mist">Kein Konto, keine E-Mail, kein Download.</p>
            </div>
          </div>
          {error ? (
            <Alert tone="error" className="mb-3">
              {error}
            </Alert>
          ) : null}
          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <div>
              <label className="sse-input-label" htmlFor="guest-display-name">
                Spitzname
              </label>
              <input
                id="guest-display-name"
                dir="auto"
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="sse-input"
                placeholder="Dein Spitzname"
                maxLength={40}
                autoComplete="nickname"
                disabled={busy}
                required
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="sse-btn-primary sy-tap min-h-[52px] w-full text-base"
            >
              {busy ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <UserPlus className="h-5 w-5" />
              )}
              Beitreten
            </button>
          </form>
        </section>
      </main>
    </div>
  );
};

const GuestRoomView: React.FC<{ token: string; session: GuestSession }> = ({
  token,
  session,
}) => {
  const [room, setRoom] = useState<GuestRoomState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inactive, setInactive] = useState<string | null>(null);
  const [draft, setDraft] = usePersistentString(`staryak-draft:guest-chat:${token}`, '');
  const online = useNetworkStatus();
  const sendingRef = useRef(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sentCount, setSentCount] = useState(0);
  const [delayReached, setDelayReached] = useState(false);
  const [dismissed, setDismissed] = useState(() =>
    isGuestBannerDismissed(session.guestId)
  );

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const previousCountRef = useRef(0);

  const scrollToBottom = useCallback((smooth = false) => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTo({ top: element.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  const loadRoom = useCallback(
    async (silent: boolean) => {
      try {
        const next = await fetchGuestRoom(token, session.guestId);
        setRoom(next);
        setError(null);
        setInactive(null);
      } catch (err) {
        const message = guestErrorMessage(err, 'Der Gast-Raum konnte nicht geladen werden.');
        if (isRoomInactive(message)) {
          setInactive(message);
        } else if (!silent) {
          setError(message);
        }
      } finally {
        setLoading(false);
      }
    },
    [token, session.guestId]
  );

  useEffect(() => {
    setLoading(true);
    void loadRoom(false);
    const timer = window.setInterval(() => void loadRoom(true), POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [loadRoom]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDelayReached(true), BANNER_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (loading || !room) return;
    const frame = window.requestAnimationFrame(() => scrollToBottom(false));
    return () => window.cancelAnimationFrame(frame);
  }, [loading, room?.roomId, scrollToBottom]);

  useEffect(() => {
    if (!room || room.messages.length === 0) return;
    if (room.messages.length !== previousCountRef.current) {
      const isInitial = previousCountRef.current === 0;
      previousCountRef.current = room.messages.length;
      const last = room.messages[room.messages.length - 1];
      const isMine = last?.guest_id === session.guestId;
      window.requestAnimationFrame(() => scrollToBottom(!isInitial && isMine));
    }
  }, [room, session.guestId, scrollToBottom]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 120)}px`;
  }, [draft]);

  const handleSend = async () => {
    const text = draft.trim();
    if (!text || sendingRef.current || sending || inactive) return;
    if (!online) {
      setSendError('Du bist offline. Bitte prüfe deine Internetverbindung und versuche es erneut.');
      return;
    }
    sendingRef.current = true;
    setSending(true);
    setSendError(null);
    try {
      const row = await sendGuestMessage(token, session.guestId, text);
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              messages: prev.messages.some((item) => item.id === row.id)
                ? prev.messages
                : [...prev.messages, row],
            }
          : prev
      );
      setDraft('');
      setSentCount((count) => count + 1);
      window.requestAnimationFrame(() => scrollToBottom(true));
    } catch (err) {
      const message = guestErrorMessage(err, 'Nachricht konnte nicht gesendet werden.');
      if (isRoomInactive(message)) {
        setInactive(message);
      } else {
        setSendError(message);
      }
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void handleSend();
    }
  };

  const handleRegister = () => {
    const displayName = room?.displayName || session.displayName;
    const roomId = room?.roomId || session.roomId;
    savePendingClaim({
      token,
      guestId: session.guestId,
      displayName,
      roomId,
    });
    const params = new URLSearchParams({
      register: '1',
      name: displayName,
      room: roomId,
    });
    window.location.assign(`/?${params.toString()}`);
  };

  const handleDismiss = () => {
    dismissGuestBanner(session.guestId);
    setDismissed(true);
  };

  const showBanner =
    !inactive &&
    !dismissed &&
    (sentCount >= BANNER_MESSAGE_COUNT || delayReached);

  if (inactive) {
    return (
      <div className="sse-shell-bg flex min-h-[100dvh] items-center justify-center px-4 py-10">
        <div className="sse-card w-full max-w-md p-6 text-center">
          <Logo compact />
          <h1 className="mt-4 text-lg font-extrabold text-snow">
            Gast-Link nicht mehr aktiv
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-mist">{inactive}</p>
          <a href="/" className="sse-btn-secondary sy-tap mt-4">
            <LogIn className="h-4 w-4" />
            Zur Anmeldung
          </a>
        </div>
      </div>
    );
  }

  const roomTitle = room?.roomTitle || 'Privater Chat';
  const displayName = room?.displayName || session.displayName;
  const messages = room?.messages ?? [];
  const canSend = draft.trim().length > 0 && !sending && online;

  return (
    <div className="sse-shell-bg sy-safe-x flex h-[100dvh] flex-col overflow-hidden">
      <header
        className="shrink-0 border-b border-line bg-panel/80 px-4 pb-3 backdrop-blur"
        style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}
      >
        <div className="mx-auto flex w-full max-w-3xl items-center gap-3">
          <Logo compact />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-extrabold text-snow sm:text-lg">
              {roomTitle}
            </h1>
            <p className="truncate text-xs text-mist">
              Gast-Zugang als {displayName} · nur Lesen und Schreiben in diesem Raum
            </p>
          </div>
          <span className="sse-badge shrink-0">Gast</span>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-hidden px-3 py-3 sm:px-5">
        <section
          className="sse-card mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col overflow-hidden"
          aria-label={`Gast-Raum ${roomTitle}`}
        >
          <div
            ref={scrollRef}
            className="sse-scroll min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-5"
            aria-live="polite"
            aria-busy={loading}
          >
            {loading ? (
              <LoadingState label="Nachrichten werden geladen…" />
            ) : error && messages.length === 0 ? (
              <ErrorState
                title="Nachrichten konnten nicht geladen werden"
                text={error}
                onRetry={() => void loadRoom(false)}
              />
            ) : messages.length === 0 ? (
              <EmptyState
                icon={MessageCircle}
                title="Noch keine Nachrichten"
                text={`Schreibe die erste Nachricht in „${roomTitle}“.`}
              />
            ) : (
              <div className="flex flex-col gap-2.5">
                {messages.map((message: MessageRow, index: number) => {
                  const previous = messages[index - 1];
                  const dayLabel = formatDayLabel(message.created_at);
                  const previousDayLabel = previous ? formatDayLabel(previous.created_at) : null;
                  const showDay = !previous || dayLabel !== previousDayLabel;
                  const mine = message.guest_id === session.guestId;
                  const senderName = mine
                    ? displayName
                    : message.sender_name?.trim() ||
                      message.guest_name?.trim() ||
                      'Mitglied';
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
                      <div
                        className={`flex items-end gap-2.5 ${
                          mine ? 'justify-end' : 'justify-start'
                        }`}
                      >
                        {!mine ? (
                          <Avatar name={senderName} src={null} size="sm" className="mb-0.5" />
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
                              {message.guest_name && !message.sender_id
                                ? message.discord_message_id
                                  ? ' (Discord)'
                                  : ' (Gast)'
                                : ''}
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

          {showBanner ? (
            <GuestRegistrationBanner onRegister={handleRegister} onDismiss={handleDismiss} />
          ) : null}

          <div
            className="shrink-0 border-t border-line bg-panel/95 px-3 pt-3 sm:px-5"
            style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
          >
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
                placeholder={`Nachricht an ${roomTitle}…`}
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
                title="Nachricht senden"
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
      </main>
    </div>
  );
};

export const GuestRoomApp: React.FC<GuestRoomAppProps> = ({ token }) => {
  const [session, setSession] = useState<GuestSession | null>(() => loadGuestSession(token));

  if (!session) {
    return <GuestJoinScreen token={token} onJoined={setSession} />;
  }
  return <GuestRoomView token={token} session={session} />;
};
