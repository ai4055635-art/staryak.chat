import { httpsCallable } from 'firebase/functions';
import { doc, onSnapshot, Unsubscribe } from 'firebase/firestore';
import { db, functions, handleFirestoreError, OperationType } from '../firebase';
import { ChatMessage, FreshdeskProfile, SupportSyncReply } from '../types';

export const SUPPORT_CHAT_ID = 'support-freshdesk';

export interface GetChatHistoryResponse {
  ticketId: number | null;
  status?: number | null;
  messages: Array<{
    id: string;
    senderName: string;
    isMe: boolean;
    text: string;
    timestamp: number;
  }>;
}

export interface SendChatMessageResponse {
  ticketId: number;
  createdNewTicket: boolean;
  replyId?: number | null;
  timestamp: number;
}

function mapFunctionsError(err: unknown, fallback: string): Error {
  const code = (err as { code?: string })?.code || '';
  if (code === 'functions/unauthenticated') {
    return new Error('Bitte melde dich zuerst mit deinem Firebase-Konto an.');
  }
  if (code === 'functions/not-found') {
    return new Error(
      'Die Firebase Cloud Function wurde noch nicht im Projekt deployed (firebase-backend/index.ts).'
    );
  }
  if (code === 'functions/unavailable') {
    return new Error('Der Support-Server (Firebase Functions) ist vorübergehend nicht erreichbar.');
  }
  if (err instanceof Error && err.message) {
    return new Error(err.message);
  }
  return new Error(fallback);
}

export async function fetchMyFreshdeskProfile(): Promise<FreshdeskProfile> {
  try {
    const callable = httpsCallable<Record<string, never>, FreshdeskProfile>(
      functions,
      'getMyProfile'
    );
    const result = await callable({});
    return result.data;
  } catch (err) {
    throw mapFunctionsError(err, 'Profil konnte nicht über getMyProfile geladen werden.');
  }
}

export async function saveMyFreshdeskProfile(
  payload: Partial<Omit<FreshdeskProfile, 'contactId'>>
): Promise<FreshdeskProfile> {
  try {
    const callable = httpsCallable<
      Partial<Omit<FreshdeskProfile, 'contactId'>>,
      FreshdeskProfile
    >(functions, 'updateMyProfile');
    const result = await callable(payload);
    return result.data;
  } catch (err) {
    throw mapFunctionsError(err, 'Profil konnte nicht über updateMyProfile gespeichert werden.');
  }
}

export async function sendSupportMessageToFreshdesk(
  message: string
): Promise<SendChatMessageResponse> {
  try {
    const callable = httpsCallable<{ message: string }, SendChatMessageResponse>(
      functions,
      'sendChatMessageToFreshdesk'
    );
    const result = await callable({ message });
    return result.data;
  } catch (err) {
    throw mapFunctionsError(
      err,
      'Nachricht konnte nicht an Freshdesk übermittelt werden.'
    );
  }
}

export async function fetchFreshdeskChatHistory(): Promise<{
  ticketId: number | null;
  messages: ChatMessage[];
}> {
  try {
    const callable = httpsCallable<Record<string, never>, GetChatHistoryResponse>(
      functions,
      'getChatHistory'
    );
    const result = await callable({});
    const rawList = Array.isArray(result.data?.messages) ? result.data.messages : [];
    const mapped: ChatMessage[] = rawList.map((item) => {
      const ts = Number(item.timestamp) || Date.now();
      return {
        id: String(item.id),
        chatId: SUPPORT_CHAT_ID,
        senderId: item.isMe ? 'me' : 'freshdesk-support',
        senderName: String(item.senderName || (item.isMe ? 'Ich' : 'StarYak Support')),
        isMe: Boolean(item.isMe),
        type: 'text',
        text: String(item.text || ''),
        time: new Date(ts).toLocaleTimeString('de-DE', {
          hour: '2-digit',
          minute: '2-digit',
        }),
        timestamp: ts,
        status: 'read',
      };
    });
    return {
      ticketId: result.data?.ticketId ?? null,
      messages: mapped,
    };
  } catch (err) {
    throw mapFunctionsError(err, 'Support-Chatverlauf konnte nicht geladen werden.');
  }
}

export function subscribeToSupportLatestReply(
  uid: string,
  onReply: (reply: SupportSyncReply) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `users/${uid}/support_sync/latest_reply`;
  const ref = doc(db, 'users', uid, 'support_sync', 'latest_reply');

  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data() as Record<string, unknown>;
      const text = typeof d.text === 'string' ? d.text.trim() : '';
      if (!text) return;
      onReply({
        messageId: String(d.messageId || `fd-reply-${Number(d.timestamp || Date.now())}`),
        ticketId: Number(d.ticketId || 0),
        text,
        agentName: String(d.agentName || 'StarYak Support'),
        timestamp: Number(d.timestamp || Date.now()),
      });
    },
    (error) => {
      if (onError) {
        onError(error);
        return;
      }
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}
