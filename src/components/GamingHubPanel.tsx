import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ExternalLink,
  Gamepad2,
  Hash,
  Loader2,
  RefreshCw,
  Send,
  Volume2,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatTime } from '../lib/format';
import { Alert, EmptyState, ErrorState } from './StateViews';

interface DiscordGuild {
  id: string;
  name: string;
  icon: string | null;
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

interface GamingHubPanelProps {
  variant: 'web' | 'mobile';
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
  const [guilds, setGuilds] = useState<DiscordGuild[]>([]);
  const [guildsLoading, setGuildsLoading] = useState(true);
  const [guildsError, setGuildsError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [guildId, setGuildId] = useState('');

  const [channels, setChannels] = useState<DiscordChannel[]>([]);
  const [channelsLoading, setChannelsLoading] = useState(false);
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

  useEffect(() => {
    let cancelled = false;
    setGuildsLoading(true);
    setGuildsError(null);
    callDiscord<{ guilds: DiscordGuild[] }>({ action: 'guilds' })
      .then((res) => {
        if (cancelled) return;
        const list = res.guilds ?? [];
        setGuilds(list);
        setGuildId((prev) => (list.some((g) => g.id === prev) ? prev : list[0]?.id ?? ''));
      })
      .catch((err) => {
        if (!cancelled) setGuildsError(errorText(err, 'Discord-Kanäle konnten nicht geladen werden.'));
      })
      .finally(() => {
        if (!cancelled) setGuildsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  useEffect(() => {
    if (!guildId) {
      setChannels([]);
      setChannelsLoading(false);
      setChannelsError(null);
      return;
    }
    let cancelled = false;
    setChannelsLoading(true);
    setChannelsError(null);
    setActiveChannel(null);
    callDiscord<{ channels: DiscordChannel[] }>({ action: 'channels', guildId })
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
  }, [guildId, channelReloadKey]);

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
        if (!cancelled) setMessagesError(errorText(err, 'Nachrichten konnten nicht geladen werden.'));
      })
      .finally(() => {
        if (!cancelled) setMessagesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeChannel?.id, messagesReloadKey]);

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

  const textChannels = channels.filter((channel) => channel.type === 0 || channel.type === 5);
  const voiceChannels = channels.filter((channel) => channel.type === 2 || channel.type === 13);
  const compact = variant === 'mobile';

  if (activeChannel) {
    return (
      <div className="mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col gap-3">
        <section className="sse-card flex min-h-0 flex-1 flex-col overflow-hidden" aria-label={`Discord-Kanal ${activeChannel.name}`}>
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
                Discord-Textkanal · Nachrichten über den StarYak-Bot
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
            Schreibe in Textkanäle und öffne Sprachkanäle direkt in Discord.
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

      <div className="sse-scroll min-h-0 flex-1 overflow-y-auto pr-1">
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
        ) : guilds.length === 0 ? (
          <div className="sse-card">
            <EmptyState
              icon={Gamepad2}
              title="Kein Discord-Server verbunden"
              text="Der StarYak-Bot ist noch keinem Discord-Server hinzugefügt. Füge den Bot in Discord ein und lade danach neu."
              action={
                <button
                  type="button"
                  onClick={() => setReloadKey((key) => key + 1)}
                  className="sse-btn-primary sy-tap"
                >
                  <RefreshCw className="h-4 w-4" />
                  Erneut laden
                </button>
              }
            />
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {guilds.length > 1 ? (
              <div>
                <label className="sse-input-label" htmlFor="gaming-guild">
                  Discord-Server
                </label>
                <select
                  id="gaming-guild"
                  value={guildId}
                  onChange={(event) => setGuildId(event.target.value)}
                  className="sse-input"
                >
                  {guilds.map((guild) => (
                    <option key={guild.id} value={guild.id}>
                      {guild.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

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
                  {voiceChannels.length === 0 ? (
                    <p className="text-sm text-mist">Keine Sprachkanäle gefunden.</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {voiceChannels.map((channel) => (
                        <div
                          key={channel.id}
                          className="sse-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <span className="flex min-w-0 items-center gap-3">
                            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line bg-brand/15 text-brand-soft">
                              <Volume2 className="h-5 w-5" />
                            </span>
                            <span className="truncate text-sm font-bold text-snow">
                              {channel.name}
                            </span>
                          </span>
                          <a
                            href={`https://discord.com/channels/${guildId}/${channel.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="sse-btn-primary sy-tap min-h-[48px] justify-center text-sm"
                          >
                            <ExternalLink className="h-4 w-4" />
                            Sprachkanal in Discord öffnen
                          </a>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
