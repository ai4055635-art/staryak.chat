export interface ChatSummary {
  id: string;
  kind: 'direct' | 'group';
  title: string | null;
  avatar_url: string | null;
  last_message_at: string | null;
  starred: boolean;
  muted: boolean;
  archived: boolean;
  unread_count: number;
  last_body: string | null;
  last_kind: string | null;
  last_sender_id: string | null;
  last_deleted: boolean;
  last_created_at: string | null;
  other_user_id: string | null;
  other_name: string | null;
  other_avatar: string | null;
  member_count: number;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  sender_id: string | null;
  guest_id?: string | null;
  guest_name?: string | null;
  /** Gesetzt, wenn die Nachricht aus Discord kommt. */
  discord_message_id?: string | null;
  sender_name?: string | null;
  body: string;
  kind: string;
  created_at: string;
}

/** Eigene Nachricht, die noch gesendet wird oder nicht gesendet werden konnte. */
export interface OutgoingMessage {
  localId: string;
  conversationId: string;
  senderId: string;
  body: string;
  created_at: string;
  status: 'sending' | 'failed';
  error: string | null;
}

export interface PublicProfile {
  id: string;
  display_name: string;
  avatar_url: string | null;
  about: string;
  last_seen_at: string | null;
}

export interface FoundUser {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  about: string;
}

export type ConnectionState = 'connecting' | 'online' | 'reconnecting' | 'offline';

export type CallKind = 'audio' | 'video';

export type CallStatus =
  | 'ringing'
  | 'accepted'
  | 'declined'
  | 'ended'
  | 'canceled'
  | 'missed';

export interface PrivateCallRow {
  id: string;
  conversation_id: string;
  caller_id: string;
  callee_id: string;
  kind: CallKind;
  status: CallStatus;
  created_at: string;
  answered_at: string | null;
  ended_at: string | null;
}

export type CallSignalKind = 'offer' | 'answer' | 'ice';

export interface CallSignalRow {
  id: number;
  call_id: string;
  sender_id: string;
  recipient_id: string;
  kind: CallSignalKind;
  payload: unknown;
  created_at: string;
}
