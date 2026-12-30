import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Phone, UserPlus, Video } from 'lucide-react';
import type { CallKind, ChatSummary } from '../types';
import { useCall } from '../state/CallContext';
import { useMessages } from '../hooks/useMessages';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { getDiscordStatus, type DiscordStatus } from '../lib/discord';
import { DiscordBar } from './DiscordBar';
import { GuestLinkBar } from './GuestLinkBar';
import { ThreadView } from './ThreadView';

interface ChatThreadProps {
  chat: ChatSummary;
  currentUserId: string;
  mobile: boolean;
  onBack: () => void;
}

/** Verbindet die Chat-Ansicht mit Supabase, Anrufen und Gast-Links. */
export const ChatThread: React.FC<ChatThreadProps> = ({ chat, currentUserId, mobile, onBack }) => {
  const thread = useMessages(chat.id, true);
  const online = useNetworkStatus();
  const currentChat = useRef(chat.id);
  currentChat.current = chat.id;
  const { startCall, active: activeCall } = useCall();
  const [showGuestLink, setShowGuestLink] = useState(false);
  const [showDiscord, setShowDiscord] = useState(false);
  const [discord, setDiscord] = useState<DiscordStatus | null>(null);
  const [discordError, setDiscordError] = useState<string | null>(null);
  const [callError, setCallError] = useState<string | null>(null);

  useEffect(() => {
    setShowGuestLink(false);
    setCallError(null);
    setShowDiscord(false);
    setDiscord(null);
    setDiscordError(null);
  }, [chat.id]);

  const isGroup = chat.kind === 'group';
  const refreshDiscord = useCallback(async () => {
    try {
      const next = await getDiscordStatus(chat.id);
      if (currentChat.current !== chat.id) return;
      setDiscord(next);
      setDiscordError(null);
    } catch (err) {
      if (currentChat.current !== chat.id) return;
      setDiscordError(err instanceof Error ? err.message : 'Discord-Status konnte nicht geladen werden.');
    }
  }, [chat.id]);

  // Alle in der Gruppe sollen sehen, ob ihre Nachrichten auch nach Discord gehen.
  useEffect(() => {
    if (!isGroup) return;
    void refreshDiscord();
    const timer = window.setInterval(() => void refreshDiscord(), 60_000);
    return () => window.clearInterval(timer);
  }, [isGroup, refreshDiscord]);

  const call = async (kind: CallKind) => {
    if (!chat.other_user_id) return;
    setCallError(null);
    try {
      await startCall({
        conversationId: chat.id,
        kind,
        peer: {
          id: chat.other_user_id,
          name: chat.other_name?.trim() || 'Unbekannt',
          avatar: chat.other_avatar,
        },
      });
    } catch (err) {
      setCallError(err instanceof Error ? err.message : 'Anruf konnte nicht gestartet werden.');
    }
  };

  const canCall = chat.kind === 'direct' && Boolean(chat.other_user_id);

  return (
    <ThreadView
      chat={chat}
      currentUserId={currentUserId}
      messages={thread.messages}
      outgoing={thread.outgoing}
      profiles={thread.profiles}
      loading={thread.loading}
      error={thread.error}
      online={online}
      connection={thread.connection}
      hasOlder={thread.hasOlder}
      loadingOlder={thread.loadingOlder}
      mobile={mobile}
      onBack={onBack}
      onLoadOlder={() => void thread.loadOlder()}
      onReload={thread.reload}
      onSend={(text) => thread.sendMessage(text, currentUserId)}
      onRetry={thread.retryMessage}
      onDiscard={thread.discardMessage}
      actions={
        <>
          <button
            type="button"
            onClick={() => {
              setShowDiscord(false);
              setShowGuestLink((value) => !value);
            }}
            className="sse-icon-btn sy-tap"
            aria-label="Gast einladen"
            aria-expanded={showGuestLink}
            title="Gast einladen"
          >
            <UserPlus className="h-5 w-5" />
          </button>
          {isGroup ? (
            <button
              type="button"
              onClick={() => {
                setShowGuestLink(false);
                setShowDiscord((value) => !value);
              }}
              className={`sse-icon-btn sy-tap ${discord?.connected ? 'text-brand-soft' : ''}`}
              aria-label="Mit Discord verbinden"
              aria-expanded={showDiscord}
              title="Mit Discord verbinden"
            >
              <Bot className="h-5 w-5" />
            </button>
          ) : null}
          {canCall ? (
            <>
              <button
                type="button"
                onClick={() => void call('audio')}
                disabled={Boolean(activeCall)}
                className="sse-icon-btn sy-tap disabled:opacity-40"
                aria-label="Sprachanruf starten"
                title="Sprachanruf starten"
              >
                <Phone className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => void call('video')}
                disabled={Boolean(activeCall)}
                className="sse-icon-btn sy-tap disabled:opacity-40"
                aria-label="Videoanruf starten"
                title="Videoanruf starten"
              >
                <Video className="h-5 w-5" />
              </button>
            </>
          ) : null}
        </>
      }
      notice={
        <>
          {showGuestLink ? (
            <GuestLinkBar key={chat.id} chatId={chat.id} onClose={() => setShowGuestLink(false)} />
          ) : null}
          {isGroup && showDiscord ? (
            <DiscordBar
              key={`discord-${chat.id}`}
              chatId={chat.id}
              status={discord}
              error={discordError}
              onRefresh={refreshDiscord}
              onClose={() => setShowDiscord(false)}
            />
          ) : isGroup && discord?.connected ? (
            <p className="shrink-0 border-b border-line bg-night-2 px-3 py-1.5 text-center text-xs text-mist">
              Verbunden mit Discord: #{discord.channel_name}. Dort lesen alle mit.
            </p>
          ) : null}
          {callError ? (
            <div className="shrink-0 px-3 pt-3 sm:px-5">
              <div className="sse-alert sse-alert--error" role="alert">
                {callError}
              </div>
            </div>
          ) : null}
        </>
      }
    />
  );
};
