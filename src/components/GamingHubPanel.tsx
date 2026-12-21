import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ExternalLink,
  Gamepad2,
  Hash,
  Link2,
  Loader2,
  Phone,
  RefreshCw,
  Send,
  Unplug,
  Video,
  Volume2,
} from 'lucide-react';
import { MOBILE_ROUTE, isMobileRoute, supabase } from '../lib/supabase';
import { useCall } from '../state/CallContext';
import { formatTime } from '../lib/format';
import { Alert, EmptyState, ErrorState } from './StateViews';
import { DiscordVoiceOverlay } from './DiscordVoiceOverlay';

interface DiscordGuild {
  id: string;
  name: string;
  icon: string | null;
}

interface DiscordCandidate {
  id: string;
  name: string;
  icon: string | null;
  botPresent: boolean;
}

interface DiscordChannel {
  id: string;
  name: string;
  type: number;
  parent_id: string | null;
  position: number;
}

interface DiscordMessage {
  id: string;
  content: string;
  author: string;
  bot: boolean;
  created_at: string;
}

interface CallContact {
  conversationId: string;
  userId: string;
  name: string;
  avatar: string | null;
}

interface GamingHubPanelProps {
  variant: 'web' | 'mobile';
}

const OAUTH_STATE_KEY = 'staryak-discord-oauth-state';

let pendingOAuthReturn: { code: string; state: string } | null | undefined;

function takeOAuthReturn(): { code: string; state: string } | null {
  if (pendingOAuthReturn !== undefined) {
    const value = pendingOAuthReturn;
    pendingOAuthReturn = null;
    return value;
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    if (!code || !state) {
      pendingOAuthReturn = null;
      return null;
    }
    params.delete('code');
    params.delete('state');
    const rest = params.toString();
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${rest ? `?${rest}` : ''}${window.location.hash}`
    );
    pendingOAuthReturn = null;
    return { code, state };
  } catch {
    return null;
  }
}

function currentRedirectUri(): string {
  // Beide Mobil-Ansichten nutzen die bereits im Discord-Portal hinterlegte Rücksprung-Adresse.
  if (isMobileRoute(window.location.pathname)) {
    return `${window.location.origin}${MOBILE_ROUTE}`;
  }
  return `${window.location.origin}${window.location.pathname}`;
}

function makeState(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function callDiscord<T>(payload: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const { data, error } = await supabase.functions.invoke('discord-api', { body: payload });
  if (error) {
    let message = 'Discord konnte nicht erreicht werden.';
    try {
      const res = (error as { context?: Response }).context;
      if (res && typeof res.clone === 'function') {
        const body = (await res.clone().json()) as { error?: string } | null;
        if (body?.error) message = String(body.error);
      }
    } catch {
      // Standardmeldung behalten
    }
    throw new Error(message);
  }
  return data as T;
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export const GamingHubPanel: React.FC<GamingHubPanelProps> = ({ variant }) => {
  const [linkedGuild, setLinkedGuild] = useState<DiscordGuild | null>(null);
  const [botInviteUrl, setBotInviteUrl] = useState('');
  const [guildsLoading, setGuildsLoading] = useState(true);
  const [guildsError, setGuildsError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [candidates, setCandidates] = useState<DiscordCandidate[] | null>(null);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [unlinking, setUnlinking] = useState(false);

  const [channels, setChannels] = useState<DiscordChannel[]>([]);
  const [channelsLoading, setChannelsLoading] = useState(true);
  const [channelsError, setChannelsError] = useState<string | null>(null);
  const [channelReloadKey, setChannelReloadKey] = useState(0);

  const [activeChannel, setActiveChannel] = useState<DiscordChannel | null>(null);
  const [messages, setMessages] = useState<DiscordMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [messagesReloadKey, setMessagesReloadKey] = useState(0);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const [voiceCall, setVoiceCall] = useState<{
    channelName: string;
    wsUrl: string;
    token: string;
  } | null>(null);
  const [voiceConnectId, setVoiceConnectId] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const { startCall, active: activeCall } = useCall();
  const [callContacts, setCallContacts] = useState<CallContact[] | null>(null);
  const [callContactsError, setCallContactsError] = useState<string | null>(null);
  const [callError, setCallError] = useState<string | null>(null);
  const [callBusyId, setCallBusyId] = useState<string | null>(null);
  const [callReloadKey, setCallReloadKey] = useState(0);

  useEffect(() => {
    if (!supabase) {
      setCallContacts([]);
      return;
    }
    let cancelled = false;
    setCallContactsError(null);
    supabase
      .rpc('list_my_chats')
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setCallContactsError('Kontakte konnten nicht geladen werden.');
          setCallContacts([]);
          return;
        }
        const rows = (Array.isArray(data) ? data : []) as Array<{
          id?: string;
          kind?: string;
          other_user_id?: string | null;
          other_name?: string | null;
          other_avatar?: string | null;
        }>;
        const list: CallContact[] = [];
        for (const row of rows) {
          if (row.kind !== 'direct' || !row.id || !row.other_user_id) continue;
          list.push({
            conversationId: String(row.id),
            userId: String(row.other_user_id),
            name: String(row.other_name || 'Unbekannt'),
            avatar: row.other_avatar ? String(row.other_avatar) : null,
          });
        }
        setCallContacts(list);
      }, () => {
        if (!cancelled) {
          setCallContactsError('Kontakte konnten nicht geladen werden.');
          setCallContacts([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [callReloadKey]);

  useEffect(() => {
    let cancelled = false;
    setGuildsError(null);
    const oauthReturn = takeOAuthReturn();

    if (oauthReturn) {
      setGuildsLoading(true);
      const expected = sessionStorage.getItem(OAUTH_STATE_KEY);
      sessionStorage.removeItem(OAUTH_STATE_KEY);
      if (!expected || expected !== oauthReturn.state) {
        setOauthError('Die Discord-Anmeldung konnte nicht geprüft werden. Bitte versuche es erneut.');
        setGuildsLoading(false);
        return;
      }
      callDiscord<{
        linkedGuild: DiscordGuild | null;
        candidates: DiscordCandidate[];
        botInviteUrl?: string;
      }>({
        action: 'oauth_callback',
        code: oauthReturn.code,
        redirectUri: currentRedirectUri(),
      })
        .then((res) => {
          if (cancelled) return;
          setBotInviteUrl(res.botInviteUrl ?? '');
          if (res.linkedGuild) {
            setLinkedGuild(res.linkedGuild);
            setCandidates(null);
            setChannelReloadKey((key) => key + 1);
          } else {
            setLinkedGuild(null);
            setCandidates(res.candidates ?? []);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setOauthError(
              errorText(err, 'Die Discord-Anmeldung konnte nicht abgeschlossen werden.')
            );
          }
        })
        .finally(() => {
          if (!cancelled) setGuildsLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }

    setGuildsLoading(true);
    callDiscord<{ guilds: DiscordGuild[]; botInviteUrl?: string }>({ action: 'guilds' })
      .then((res) => {
        if (cancelled) return;
        setBotInviteUrl(res.botInviteUrl ?? '');
        setLinkedGuild(res.guilds?.[0] ?? null);
      })
      .catch((err) => {
        if (!cancelled) {
          setGuildsError(errorText(err, 'Discord-Kanäle konnten nicht geladen werden.'));
        }
      })
      .finally(() => {
        if (!cancelled) setGuildsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  useEffect(() => {
    const linkedId = linkedGuild?.id;
    if (!linkedId) {
      setChannels([]);
      setChannelsLoading(false);
      setChannelsError(null);
      setActiveChannel(null);
      return;
    }
    let cancelled = false;
    setChannelsLoading(true);
    setChannelsError(null);
    setActiveChannel(null);
    callDiscord<{ channels: DiscordChannel[] }>({ action: 'channels', guildId: linkedId })
      .then((res) => {
        if (!cancelled) setChannels(res.channels ?? []);
      })
      .catch((err) => {
        if (!cancelled) setChannelsError(errorText(err, 'Kanäle konnten nicht geladen werden.'));
      })
      .finally(() => {
        if (!cancelled) setChannelsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [linkedGuild?.id, channelReloadKey]);

  useEffect(() => {
    const channelId = activeChannel?.id;
    if (!channelId) return;
    let cancelled = false;
    setMessagesLoading(true);
    setMessagesError(null);
    callDiscord<{ messages: DiscordMessage[] }>({ action: 'messages', channelId })
      .then((res) => {
        if (!cancelled) setMessages(res.messages ?? []);
      })
      .catch((err) => {
        if (!cancelled) {
          setMessagesError(errorText(err, 'Nachrichten konnten nicht geladen werden.'));
        }
      })
      .finally(() => {
        if (!cancelled) setMessagesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeChannel?.id, messagesReloadKey]);

  const handleConnect = async () => {
    setOauthError(null);
    setOauthBusy(true);
    try {
      const state = makeState();
      const redirectUri = currentRedirectUri();
      const res = await callDiscord<{ url: string }>({
        action: 'oauth_url',
        redirectUri,
        state,
      });
      sessionStorage.setItem(OAUTH_STATE_KEY, state);
      window.location.assign(res.url);
    } catch (err) {
      setOauthError(errorText(err, 'Die Discord-Anmeldung konnte nicht gestartet werden.'));
      setOauthBusy(false);
    }
  };

  const handlePickCandidate = async (candidate: DiscordCandidate) => {
    if (!candidate.botPresent || linkingId) return;
    setLinkingId(candidate.id);
    setOauthError(null);
    try {
      const res = await callDiscord<{ guild: DiscordGuild }>({
        action: 'link',
        guildId: candidate.id,
      });
      setLinkedGuild(res.guild);
      setCandidates(null);
      setChannelReloadKey((key) => key + 1);
    } catch (err) {
      setOauthError(errorText(err, 'Der Server konnte nicht verbunden werden.'));
    } finally {
      setLinkingId(null);
    }
  };

  const handleUnlink = async () => {
    if (unlinking) return;
    setUnlinking(true);
    setOauthError(null);
    try {
      await callDiscord<{ unlinked: boolean }>({ action: 'unlink' });
      setLinkedGuild(null);
      setCandidates(null);
      setChannels([]);
      setActiveChannel(null);
    } catch (err) {
      setOauthError(errorText(err, 'Die Verbindung konnte nicht getrennt werden.'));
    } finally {
      setUnlinking(false);
    }
  };

  const handleSend = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeChannel || sending) return;
    const content = draft.trim();
    if (!content) return;
    if (content.length > 2000) {
      setSendError('Die Nachricht ist zu lang (max. 2000 Zeichen).');
      return;
    }
    setSending(true);
    setSendError(null);
    try {
      const res = await callDiscord<{ message: DiscordMessage }>({
        action: 'send',
        channelId: activeChannel.id,
        content,
      });
      if (res.message) {
        setMessages((prev) =>
          prev.some((item) => item.id === res.message.id) ? prev : [...prev, res.message]
        );
      }
      setDraft('');
    } catch (err) {
      setSendError(errorText(err, 'Nachricht konnte nicht gesendet werden.'));
    } finally {
      setSending(false);
    }
  };

  const handleStartCall = async (contact: CallContact, kind: 'audio' | 'video') => {
    if (callBusyId || activeCall) return;
    setCallError(null);
    setCallBusyId(contact.conversationId);
    try {
      await startCall({
        conversationId: contact.conversationId,
        kind,
        peer: { id: contact.userId, name: contact.name, avatar: contact.avatar },
      });
    } catch (err) {
      setCallError(errorText(err, 'Anruf konnte nicht gestartet werden.'));
    } finally {
      setCallBusyId(null);
    }
  };

  const handleJoinVoice = async (channel: DiscordChannel) => {
    if (voiceConnectId || voiceCall) return;
    setVoiceError(null);
    setVoiceConnectId(channel.id);
    try {
      const res = await callDiscord<{ wsUrl: string; token: string }>({
        action: 'voice_token',
        channelId: channel.id,
      });
      setVoiceCall({ channelName: channel.name, wsUrl: res.wsUrl, token: res.token });
    } catch (err) {
      setVoiceError(errorText(err, 'Die Sprachverbindung konnte nicht gestartet werden.'));
    } finally {
      setVoiceConnectId(null);
    }
  };

  const voiceOverlay = voiceCall ? (
    <DiscordVoiceOverlay
      channelName={voiceCall.channelName}
      wsUrl={voiceCall.wsUrl}
      token={voiceCall.token}
      onClose={() => setVoiceCall(null)}
    />
  ) : null;

  const textChannels = channels.filter((channel) => channel.type === 0 || channel.type === 5);
  const voiceChannels = channels.filter((channel) => channel.type === 2 || channel.type === 13);
  const compact = variant === 'mobile';

  if (activeChannel) {
    return (
      <div className="mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col gap-3">
        <section
          className="sse-card flex min-h-0 flex-1 flex-col overflow-hidden"
          aria-label={`Discord-Kanal ${activeChannel.name}`}
        >
          <header className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-3 sm:px-5">
            <button
              type="button"
              onClick={() => {
                setActiveChannel(null);
                setSendError(null);
                setDraft('');
              }}
              className="sse-icon-btn sy-tap"
              aria-label="Zurück zu den Kanälen"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-base font-extrabold text-snow">#{activeChannel.name}</h2>
              <p className="truncate text-xs text-mist">
                {linkedGuild ? `${linkedGuild.name} · ` : ''}Discord-Textkanal · Nachrichten über den
                StarYak-Bot
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMessagesReloadKey((key) => key + 1)}
              className="sse-icon-btn sy-tap"
              aria-label="Nachrichten aktualisieren"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </header>

          <div className="sse-scroll min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-5">
            {messagesLoading ? (
              <div className="flex flex-col gap-3">
                {[0, 1, 2, 3].map((item) => (
                  <div key={item} className="sse-skeleton h-14 w-3/4 rounded-2xl" />
                ))}
              </div>
            ) : messagesError ? (
              <ErrorState
                title="Nachrichten konnten nicht geladen werden"
                text={messagesError}
                onRetry={() => setMessagesReloadKey((key) => key + 1)}
              />
            ) : messages.length === 0 ? (
              <EmptyState
                icon={Hash}
                title="Noch keine Nachrichten"
                text={`Schreibe die erste Nachricht in #${activeChannel.name}.`}
              />
            ) : (
              <div className="flex flex-col gap-3">
                {messages.map((message) => (
                  <div
                    key={message.id}
                    className="rounded-2xl border border-line bg-panel-2 px-3.5 py-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-brand-soft">{message.author}</span>
                      {message.bot ? <span className="sse-badge">Bot</span> : null}
                      <span className="ml-auto text-[10px] text-mist">
                        {formatTime(message.created_at)}
                      </span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-snow">
                      {message.content}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="shrink-0 border-t border-line px-3 py-3 sm:px-5">
            {sendError ? (
              <div className="sse-alert sse-alert--error mb-2 text-xs" role="alert">
                {sendError}
              </div>
            ) : null}
            <form onSubmit={(event) => void handleSend(event)} className="flex items-end gap-2">
              <input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder={`Nachricht an #${activeChannel.name}…`}
                maxLength={2000}
                aria-label="Discord-Nachricht schreiben"
                className="sse-input min-h-[48px] flex-1 rounded-[1.5rem] py-3"
              />
              <button
                type="submit"
                disabled={!draft.trim() || sending}
                className="sse-btn-primary sse-btn-square sy-tap"
                aria-label="Nachricht senden"
              >
                {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
              </button>
            </form>
          </div>
        </section>
        {voiceOverlay}
      </div>
    );
  }

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-4xl flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.24em] text-brand-soft">
            StarYak Gaming Hub
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-snow">Discord-Kanäle</h1>
          <p className="mt-1 text-sm text-mist">
            Verbinde dein Discord-Konto und nutze deinen eigenen Server mit seinen Kanälen.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setReloadKey((key) => key + 1);
            setChannelReloadKey((key) => key + 1);
          }}
          className="sse-icon-btn sy-tap"
          aria-label="Discord-Kanäle aktualisieren"
          title="Aktualisieren"
        >
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>

      {oauthError ? (
        <div className="sse-alert sse-alert--error shrink-0 text-sm" role="alert">
          {oauthError}
        </div>
      ) : null}

      <div className="sse-scroll min-h-0 flex-1 overflow-y-auto pr-1">
        <section className="sse-card mb-4 flex flex-col gap-3 p-4" aria-label="StarYak-Anrufe">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-snow">In der App telefonieren</h2>
              <p className="mt-1 text-sm text-mist">
                Sprachanruf oder Videoanruf an andere StarYak-Nutzer, direkt per WebRTC ohne
                Discord.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCallReloadKey((key) => key + 1)}
              className="sse-icon-btn sy-tap shrink-0"
              aria-label="Kontakte aktualisieren"
              title="Aktualisieren"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
          {callError ? <Alert tone="error">{callError}</Alert> : null}
          {callContacts === null ? (
            <div className="flex flex-col gap-2" aria-label="Kontakte werden geladen">
              {[0, 1].map((item) => (
                <div key={item} className="sse-skeleton h-14 w-full rounded-2xl" />
              ))}
            </div>
          ) : callContactsError ? (
            <p className="text-sm text-danger">{callContactsError}</p>
          ) : callContacts.length === 0 ? (
            <p className="text-sm text-mist">
              Noch keine direkten Chats. Lege zuerst im Chat-Bereich einen privaten Direktchat an,
              dann kannst du hier anrufen.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {callContacts.map((contact) => {
                const disabled = Boolean(callBusyId) || Boolean(activeCall);
                return (
                  <div
                    key={contact.conversationId}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-panel-2 p-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand to-brand-soft text-sm font-extrabold text-white">
                        {contact.name.trim().charAt(0).toUpperCase() || '?'}
                      </span>
                      <span className="truncate text-sm font-bold text-snow">{contact.name}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleStartCall(contact, 'audio')}
                        disabled={disabled}
                        className="sse-btn-secondary sy-tap min-h-[44px] px-3 text-xs disabled:opacity-50"
                        aria-label={`Sprachanruf mit ${contact.name}`}
                        title="Sprachanruf"
                      >
                        {callBusyId === contact.conversationId ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Phone className="h-4 w-4" />
                        )}
                        Anrufen
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleStartCall(contact, 'video')}
                        disabled={disabled}
                        className="sse-btn-secondary sy-tap grid h-11 w-11 place-items-center rounded-full disabled:opacity-50"
                        aria-label={`Videoanruf mit ${contact.name}`}
                        title="Videoanruf"
                      >
                        {callBusyId === contact.conversationId ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Video className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {guildsLoading ? (
          <div className="flex flex-col gap-3" aria-label="Discord-Server werden geladen">
            {[0, 1, 2].map((item) => (
              <div key={item} className="sse-skeleton h-16 w-full rounded-2xl" />
            ))}
          </div>
        ) : guildsError ? (
          <div className="sse-card">
            <ErrorState
              title="StarYak Gaming Hub ist nicht erreichbar"
              text={guildsError}
              onRetry={() => setReloadKey((key) => key + 1)}
            />
          </div>
        ) : candidates !== null ? (
          <div className="sse-card flex flex-col gap-4 p-4">
            <div>
              <h2 className="text-base font-extrabold text-snow">Wähle deinen Discord-Server</h2>
              <p className="mt-1 text-sm text-mist">
                Das sind die Server aus deinem Discord-Konto, auf denen du Admin bist. Der
                StarYak-Bot muss auf dem Server sein, damit Kanäle und Nachrichten geladen werden.
              </p>
            </div>

            {candidates.length === 0 ? (
              <EmptyState
                icon={Gamepad2}
                title="Kein eigener Discord-Server gefunden"
                text="Dein Discord-Konto verwaltet noch keinen Server. Erstelle in Discord einen eigenen Server, lade den StarYak-Bot ein und verbinde Discord danach erneut."
                action={
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {botInviteUrl ? (
                      <a
                        href={botInviteUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="sse-btn-primary sy-tap min-h-[48px] text-sm"
                      >
                        <ExternalLink className="h-4 w-4" />
                        Bot in Discord einladen
                      </a>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void handleConnect()}
                      disabled={oauthBusy}
                      className="sse-btn-secondary sy-tap min-h-[48px] text-sm"
                    >
                      <RefreshCw className="h-4 w-4" />
                      Discord erneut verbinden
                    </button>
                  </div>
                }
              />
            ) : (
              <div className="flex flex-col gap-2">
                {candidates.map((candidate) => (
                  <div
                    key={candidate.id}
                    className="flex flex-col gap-3 rounded-2xl border border-line bg-panel-2 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-snow">{candidate.name}</p>
                      <p className="text-xs text-mist">
                        {candidate.botPresent
                          ? 'StarYak-Bot ist auf diesem Server.'
                          : 'StarYak-Bot fehlt auf diesem Server noch.'}
                      </p>
                    </div>
                    {candidate.botPresent ? (
                      <button
                        type="button"
                        onClick={() => void handlePickCandidate(candidate)}
                        disabled={Boolean(linkingId)}
                        className="sse-btn-primary sy-tap min-h-[48px] justify-center text-sm"
                      >
                        {linkingId === candidate.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Check className="h-4 w-4" />
                        )}
                        Server verbinden
                      </button>
                    ) : (
                      <a
                        href={`${botInviteUrl}${
                          botInviteUrl.includes('?') ? '&' : '?'
                        }guild_id=${candidate.id}&disable_guild_select=true`}
                        target="_blank"
                        rel="noreferrer"
                        className="sse-btn-secondary sy-tap min-h-[48px] justify-center text-sm"
                      >
                        <ExternalLink className="h-4 w-4" />
                        Bot einladen
                      </a>
                    )}
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleConnect()}
                    disabled={oauthBusy}
                    className="sse-btn-secondary sy-tap min-h-[44px] text-sm"
                  >
                    <RefreshCw className="h-4 w-4" />
                    Discord erneut verbinden
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCandidates(null);
                      setReloadKey((key) => key + 1);
                    }}
                    className="sse-btn-ghost sy-tap min-h-[44px] text-sm"
                  >
                    Abbrechen
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : !linkedGuild ? (
          <div className="sse-card flex flex-col items-center gap-4 p-6 text-center">
            <span className="grid h-16 w-16 place-items-center rounded-2xl border border-line-strong bg-brand/15 text-brand-soft shadow-[0_0_34px_rgba(106,90,249,0.25)]">
              <Link2 className="h-8 w-8" />
            </span>
            <div>
              <h2 className="text-lg font-extrabold text-snow">Kein Discord-Server verbunden</h2>
              <p className="mx-auto mt-1 max-w-md text-sm leading-relaxed text-mist">
                Jeder Nutzer nutzt seinen eigenen Discord-Server. Verbinde dein Discord-Konto,
                wähle deinen Server und lade den StarYak-Bot ein, falls er noch fehlt.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleConnect()}
              disabled={oauthBusy}
              className="sse-btn-primary sy-tap min-h-[52px] px-6 text-sm"
            >
              {oauthBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Link2 className="h-4 w-4" />
              )}
              Mit Discord verbinden
            </button>
            <p className="text-xs leading-relaxed text-mist">
              Du brauchst noch einen Server? Erstelle in Discord einen eigenen Server und lade den
              StarYak-Bot ein. Danach kannst du ihn hier auswählen.
            </p>
            {botInviteUrl ? (
              <a
                href={botInviteUrl}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-bold text-brand-soft underline decoration-brand/40 underline-offset-4 hover:text-snow"
              >
                StarYak-Bot in Discord einladen
              </a>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="sse-card flex flex-wrap items-center justify-between gap-3 p-3.5">
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-brand-soft">
                  Dein Discord-Server
                </p>
                <p className="truncate text-sm font-bold text-snow">{linkedGuild.name}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleConnect()}
                  disabled={oauthBusy}
                  className="sse-btn-secondary sy-tap min-h-[44px] text-xs"
                >
                  {oauthBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Link2 className="h-4 w-4" />
                  )}
                  Server wechseln
                </button>
                <button
                  type="button"
                  onClick={() => void handleUnlink()}
                  disabled={unlinking}
                  className="sse-btn-ghost sy-tap min-h-[44px] text-xs"
                >
                  {unlinking ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Unplug className="h-4 w-4" />
                  )}
                  Trennen
                </button>
              </div>
            </div>

            {channelsLoading ? (
              <div className="flex flex-col gap-2" aria-label="Kanäle werden geladen">
                {[0, 1, 2].map((item) => (
                  <div key={item} className="sse-skeleton h-14 w-full rounded-2xl" />
                ))}
              </div>
            ) : channelsError ? (
              <div className="sse-card">
                <ErrorState
                  title="Kanäle konnten nicht geladen werden"
                  text={channelsError}
                  onRetry={() => setChannelReloadKey((key) => key + 1)}
                />
              </div>
            ) : (
              <>
                <section className="flex flex-col gap-2">
                  <h2 className="text-sm font-extrabold uppercase tracking-wider text-brand-soft">
                    Textkanäle
                  </h2>
                  {textChannels.length === 0 ? (
                    <p className="text-sm text-mist">Keine Textkanäle gefunden.</p>
                  ) : (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {textChannels.map((channel) => (
                        <button
                          key={channel.id}
                          type="button"
                          onClick={() => {
                            setActiveChannel(channel);
                            setMessages([]);
                            setMessagesError(null);
                          }}
                          className={`sse-card sy-tap flex items-center gap-3 p-3.5 text-left transition-colors hover:border-line-strong ${
                            compact ? 'min-h-[56px]' : 'min-h-[52px]'
                          }`}
                        >
                          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line bg-brand/15 text-brand-soft">
                            <Hash className="h-5 w-5" />
                          </span>
                          <span className="truncate text-sm font-bold text-snow">
                            #{channel.name}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                <section className="flex flex-col gap-2">
                  <h2 className="text-sm font-extrabold uppercase tracking-wider text-brand-soft">
                    Sprachkanäle
                  </h2>
                  {voiceError ? <Alert tone="error">{voiceError}</Alert> : null}
                  {voiceChannels.length === 0 ? (
                    <p className="text-sm text-mist">Keine Sprachkanäle gefunden.</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {voiceChannels.map((channel) => {
                        const joinDisabled = Boolean(voiceConnectId) || Boolean(voiceCall);
                        return (
                          <div
                            key={channel.id}
                            role="button"
                            tabIndex={0}
                            aria-label={`Sprachkanal ${channel.name} beitreten`}
                            aria-disabled={joinDisabled}
                            onClick={() => {
                              if (!joinDisabled) void handleJoinVoice(channel);
                            }}
                            onKeyDown={(event) => {
                              if (event.target !== event.currentTarget) return;
                              if (event.key !== 'Enter' && event.key !== ' ') return;
                              event.preventDefault();
                              if (!joinDisabled) void handleJoinVoice(channel);
                            }}
                            className={`sse-card flex flex-col gap-3 p-4 transition-colors sm:flex-row sm:items-center sm:justify-between ${
                              joinDisabled
                                ? 'cursor-default'
                                : 'cursor-pointer hover:border-line-strong'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-3">
                              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line bg-brand/15 text-brand-soft">
                                {voiceConnectId === channel.id ? (
                                  <Loader2 className="h-5 w-5 animate-spin" />
                                ) : (
                                  <Volume2 className="h-5 w-5" />
                                )}
                              </span>
                              <span className="truncate text-sm font-bold text-snow">
                                {channel.name}
                              </span>
                            </span>
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void handleJoinVoice(channel);
                                }}
                                disabled={joinDisabled}
                                className="sse-btn-secondary sy-tap min-h-[48px] justify-center text-sm disabled:opacity-60"
                              >
                                {voiceConnectId === channel.id ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <Phone className="h-4 w-4" />
                                )}
                                {voiceConnectId === channel.id
                                  ? 'Verbinde …'
                                  : 'In der App sprechen'}
                              </button>
                              <a
                                href={`https://discord.com/channels/${linkedGuild.id}/${channel.id}`}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(event) => event.stopPropagation()}
                                className="sse-btn-primary sy-tap min-h-[48px] justify-center text-sm"
                              >
                                <ExternalLink className="h-4 w-4" />
                                Sprachkanal in Discord öffnen
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        )}
      </div>
      {voiceOverlay}
    </div>
  );
};
