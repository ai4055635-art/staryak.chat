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
  sender_id: string;
  body: string;
  kind: string;
  created_at: string;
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
