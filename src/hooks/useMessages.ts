import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { mapDataError } from '../lib/errors';
import { ensureRealtimeConnected, onAppResume } from '../lib/appResume';
import { DEFAULT_TIMEOUT_MS, withTimeout } from '../lib/async';
import { MESSAGE_MAX, sanitizeMessageBody, unicodeLength } from '../lib/validation';
import type { ConnectionState, MessageRow, PublicProfile } from '../types';

export interface UseMessagesResult {
  messages: MessageRow[];
  profiles: Record<string, PublicProfile>;
  loading: boolean;
  error: string | null;
  connection: ConnectionState;
  reload: () => void;
  sendMessage: (body: string, senderId: string, ownProfile?: PublicProfile | null) => Promise<void>;
}

type RealtimeChannelHandle = ReturnType<NonNullable<typeof supabase>['channel']>;

const MESSAGE_COLUMNS =
  'id, conversation_id, sender_id, guest_id, guest_name, body, kind, created_at';
const MESSAGE_LIMIT = 300;
const RESUME_LIMIT = 100;

export function useMessages(conversationId: string | null, enabled: boolean): UseMessagesResult {
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [profiles, setProfiles] = useState<Record<string, PublicProfile>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connection, setConnection] = useState<ConnectionState>('connecting');
  const [reloadKey, setReloadKey] = useState(0);
  const knownProfileIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    knownProfileIds.current = new Set();
    const client = supabase;
    if (!conversationId || !enabled || !client) {
      setMessages([]);
      setProfiles({});
      setLoading(false);
      setError(null);
      setConnection('connecting');
      return;
    }

    let cancelled = false;
    let realtimeChannel: RealtimeChannelHandle | null = null;
    setMessages([]);
    setProfiles({});
    setLoading(true);
    setError(null);
    setConnection('connecting');

    const loadProfiles = async (ids: string[]) => {
      const missing = Array.from(new Set(ids)).filter(
        (id) => id && !knownProfileIds.current.has(id)
      );
      if (missing.length === 0) return;
      let profileResult: Awaited<ReturnType<typeof client.rpc>>;
      try {
        profileResult = await withTimeout(
          client.rpc('get_public_profiles', {
            p_ids: missing,
          }),
          DEFAULT_TIMEOUT_MS
        );
      } catch {
        return;
      }
      const { data, error: profileError } = profileResult;
      if (cancelled || profileError || !data) return;
      const rows = (Array.isArray(data) ? data : [data]) as PublicProfile[];
      if (rows.length === 0) return;
      rows.forEach((row) => knownProfileIds.current.add(row.id));
      setProfiles((prev) => {
        const next = { ...prev };
        for (const row of rows) next[row.id] = row;
        return next;
      });
    };

    const fetchLatest = async (limit: number): Promise<MessageRow[]> => {
      const { data, error: messageError } = await withTimeout(
        client
          .from('messages')
          .select(MESSAGE_COLUMNS)
          .eq('conversation_id', conversationId)
          .order('created_at', { ascending: false })
          .limit(limit),
        DEFAULT_TIMEOUT_MS
      );
      if (messageError) throw messageError;
      return ((data ?? []) as MessageRow[]).slice().reverse();
    };

    const mergeMessages = (incoming: MessageRow[]) => {
      if (incoming.length === 0) return;
      setMessages((prev) => {
        const byId = new Map(prev.map((item) => [item.id, item]));
        for (const row of incoming) byId.set(row.id, row);
        return Array.from(byId.values())
          .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0))
          .slice(-MESSAGE_LIMIT);
      });
    };

    const subscribeRealtime = () => {
      if (cancelled) return;
      realtimeChannel = client
        .channel(`staryak-messages-${conversationId}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'messages',
            filter: `conversation_id=eq.${conversationId}`,
          },
          (payload) => {
            const row = payload.new as MessageRow;
            if (!row || row.conversation_id !== conversationId) return;
            mergeMessages([row]);
            if (row.sender_id) void loadProfiles([row.sender_id]);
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

    void (async () => {
      try {
        const rows = await fetchLatest(MESSAGE_LIMIT);
        if (cancelled) return;
        setMessages(rows);
        setLoading(false);
        void loadProfiles(rows.map((row) => row.sender_id).filter((id): id is string => Boolean(id)));
      } catch (err) {
        if (cancelled) return;
        setError(mapDataError(err, 'Nachrichten konnten nicht geladen werden.'));
        setLoading(false);
      }
    })();

    subscribeRealtime();

    const stopResume = onAppResume(() => {
      if (cancelled) return;
      void (async () => {
        await reconnectRealtime();
        try {
          const rows = await fetchLatest(RESUME_LIMIT);
          if (cancelled) return;
          mergeMessages(rows);
          void loadProfiles(
            rows.map((row) => row.sender_id).filter((id): id is string => Boolean(id))
          );
          setError(null);
        } catch {
          // Vorhandene Nachrichten behalten; der Reconnect-Status bleibt sichtbar.
        }
      })();
    });

    return () => {
      cancelled = true;
      stopResume();
      if (realtimeChannel) {
        void client.removeChannel(realtimeChannel);
      }
    };
  }, [conversationId, enabled, reloadKey]);

  const reload = useCallback(() => {
    setReloadKey((key) => key + 1);
  }, []);

  const sendMessage = useCallback(
    async (body: string, senderId: string, ownProfile?: PublicProfile | null) => {
      if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
      if (!conversationId) throw new Error('Kein Chat ausgewählt.');
      const clean = sanitizeMessageBody(body);
      if (!clean) return;
      if (unicodeLength(body.trim()) > MESSAGE_MAX) {
        throw new Error('Die Nachricht ist zu lang (max. 4000 Zeichen).');
      }

      const { data, error: insertError } = await withTimeout(
        supabase
          .from('messages')
          .insert({
            conversation_id: conversationId,
            sender_id: senderId,
            kind: 'text',
            body: clean,
          })
          .select(MESSAGE_COLUMNS)
          .single(),
        DEFAULT_TIMEOUT_MS
      );
      if (insertError) {
        throw new Error(mapDataError(insertError, 'Nachricht konnte nicht gesendet werden.'));
      }
      const row = data as MessageRow;
      setMessages((prev) =>
        prev.some((item) => item.id === row.id)
          ? prev
          : [...prev, row].sort((a, b) =>
              a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0
            )
      );
      if (ownProfile && !knownProfileIds.current.has(ownProfile.id)) {
        knownProfileIds.current.add(ownProfile.id);
        setProfiles((prev) => ({ ...prev, [ownProfile.id]: ownProfile }));
      }
    },
    [conversationId]
  );

  return { messages, profiles, loading, error, connection, reload, sendMessage };
}
