export interface Channel {
  id: string;
  name: string;
  description: string;
  created_by: string | null;
  created_at: string;
}

export interface MessageRow {
  id: string;
  channel_id: string | null;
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

export type ConnectionState = 'connecting' | 'online' | 'reconnecting' | 'offline';

export interface LatestMessage {
  id: string;
  body: string;
  sender_id: string;
  created_at: string;
}
