import React, { useEffect, useRef, useState } from 'react';
import { Phone, UserPlus, Video } from 'lucide-react';
import type { CallKind, ChatSummary } from '../types';
import { useCall } from '../state/CallContext';
import { useMessages } from '../hooks/useMessages';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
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
  const [callError, setCallError] = useState<string | null>(null);

  useEffect(() => {
    setShowGuestLink(false);
    setCallError(null);
  }, [chat.id]);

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
            onClick={() => setShowGuestLink((value) => !value)}
            className="sse-icon-btn sy-tap"
            aria-label="Gast einladen"
            aria-expanded={showGuestLink}
            title="Gast einladen"
          >
            <UserPlus className="h-5 w-5" />
          </button>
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
