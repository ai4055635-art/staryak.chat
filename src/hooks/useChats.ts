import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { mapDataError } from '../lib/errors';
import { ensureRealtimeConnected, onAppResume } from '../lib/appResume';
import { DEFAULT_TIMEOUT_MS, withTimeout } from '../lib/async';
import type { ChatSummary, ConnectionState } from '../types';

export interface UseChatsResult {
  chats: ChatSummary[];
  loading: boolean;
  error: string | null;
  connection: ConnectionState;
  reload: () => void;
  startDirect: (username: string) => Promise<string>;
  createGroup: (title: string, usernames: string[]) => Promise<string>;
}

type RealtimeChannelHandle = ReturnType<NonNullable<typeof supabase>['channel']>;

function normalizeChat(row: Partial<ChatSummary>): ChatSummary {
  return {
    id: String(row.id),
    kind: row.kind === 'group' ? 'group' : 'direct',
    title: row.title ? String(row.title) : null,
    avatar_url: row.avatar_url ? String(row.avatar_url) : null,
    last_message_at: row.last_message_at ? String(row.last_message_at) : null,
    starred: Boolean(row.starred),
    muted: Boolean(row.muted),
    archived: Boolean(row.archived),
    unread_count: Math.max(0, Math.floor(Number(row.unread_count ?? 0)) || 0),
    last_body: row.last_body ? String(row.last_body) : null,
    last_kind: row.last_kind ? String(row.last_kind) : null,
    last_sender_id: row.last_sender_id ? String(row.last_sender_id) : null,
    last_deleted: Boolean(row.last_deleted),
    last_created_at: row.last_created_at ? String(row.last_created_at) : null,
    other_user_id: row.other_user_id ? String(row.other_user_id) : null,
    other_name: row.other_name ? String(row.other_name) : null,
    other_avatar: row.other_avatar ? String(row.other_avatar) : null,
    member_count: Math.max(0, Math.floor(Number(row.member_count ?? 0)) || 0),
  };
}

export function useChats(enabled: boolean): UseChatsResult {
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [loading, setLoading] = useState<boolean>(enabled);
  const [error, setError] = useState<string | null>(null);
  const [connection, setConnection] = useState<ConnectionState>('connecting');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const client = supabase;
    if (!enabled || !client) {
      setChats([]);
      setLoading(false);
      setError(null);
      setConnection('connecting');
      return;
    }

    let cancelled = false;
    let realtimeChannel: RealtimeChannelHandle | null = null;
    setLoading(true);
    setError(null);
    setConnection('connecting');

    const fetchAll = async (showError: boolean) => {
      try {
        const { data, error: rpcError } = await withTimeout(
          client.rpc('list_my_chats'),
          DEFAULT_TIMEOUT_MS
        );
        if (rpcError) throw rpcError;
        if (cancelled) return;
        const rows = (Array.isArray(data) ? data : []) as Array<Partial<ChatSummary>>;
        setChats(rows.map(normalizeChat));
        setError(null);
      } catch (err) {
        if (cancelled) return;
        if (showError) setError(mapDataError(err, 'Chats konnten nicht geladen werden.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    const subscribeRealtime = () => {
      if (cancelled) return;
      realtimeChannel = client
        .channel('staryak-private-chats-realtime')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'messages' },
          () => {
            void fetchAll(false);
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'conversations' },
          () => {
            void fetchAll(false);
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'conversation_members' },
          () => {
            void fetchAll(false);
          }
        )
        .subscribe((status) => {
          if (cancelled) return;
          if (status === 'SUBSCRIBED') {
            setConnection('online');
          } else if (
            status === 'CHANNEL_ERROR' ||
            status === 'TIMED_OUT' ||
            status === 'CLOSED'
          ) {
            setConnection('reconnecting');
          }
        });
    };

    const reconnectRealtime = async () => {
      if (cancelled) return;
      setConnection('reconnecting');
      const previous = realtimeChannel;
      realtimeChannel = null;
      if (previous) {
        try {
          await client.removeChannel(previous);
        } catch {
          // ignore
        }
      }
      if (cancelled) return;
      ensureRealtimeConnected(client);
      subscribeRealtime();
    };

    void fetchAll(true);
    subscribeRealtime();

    const stopResume = onAppResume(() => {
      if (cancelled) return;
      void (async () => {
        await reconnectRealtime();
        await fetchAll(false);
      })();
    });

    return () => {
      cancelled = true;
      stopResume();
      if (realtimeChannel) {
        void client.removeChannel(realtimeChannel);
      }
    };
  }, [enabled, reloadKey]);

  const reload = useCallback(() => {
    setReloadKey((key) => key + 1);
  }, []);

  const startDirect = useCallback(async (username: string): Promise<string> => {
    if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
    const { data, error: rpcError } = await withTimeout(
      supabase.rpc('sy_create_direct_chat_by_username', {
        _username: username.trim().toLowerCase(),
      }),
      DEFAULT_TIMEOUT_MS
    );
    if (rpcError) {
      throw new Error(mapDataError(rpcError, 'Chat konnte nicht erstellt werden.'));
    }
    return String(data);
  }, []);

  const createGroup = useCallback(
    async (title: string, usernames: string[]): Promise<string> => {
      if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
      const { data, error: rpcError } = await withTimeout(
        supabase.rpc('sy_create_group_chat_by_usernames', {
          _title: title.trim(),
          _usernames: usernames.map((name) => name.trim().toLowerCase()),
        }),
        DEFAULT_TIMEOUT_MS
      );
      if (rpcError) {
        throw new Error(mapDataError(rpcError, 'Gruppe konnte nicht erstellt werden.'));
      }
      return String(data);
    },
    []
  );

  return {
    chats,
    loading,
    error,
    connection,
    reload,
    startDirect,
    createGroup,
  };
}
