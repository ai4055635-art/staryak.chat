import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { mapDataError } from '../lib/errors';
import { ensureRealtimeConnected, onAppResume } from '../lib/appResume';
import { withTimeout } from '../lib/async';
import { MESSAGE_MAX, sanitizeMessageBody, unicodeLength } from '../lib/validation';
import type { ConnectionState, MessageRow, OutgoingMessage, PublicProfile } from '../types';

export interface UseMessagesResult {
  messages: MessageRow[];
  outgoing: OutgoingMessage[];
  profiles: Record<string, PublicProfile>;
  loading: boolean;
  error: string | null;
  connection: ConnectionState;
  hasOlder: boolean;
  loadingOlder: boolean;
  loadOlder: () => Promise<void>;
  reload: () => void;
  sendMessage: (body: string, senderId: string) => void;
  retryMessage: (localId: string) => void;
  discardMessage: (localId: string) => void;
}

type RealtimeChannelHandle = ReturnType<NonNullable<typeof supabase>['channel']>;

const MESSAGE_COLUMNS =
  'id, conversation_id, sender_id, guest_id, guest_name, discord_message_id, body, kind, created_at';
const PAGE_SIZE = 60;
const RESUME_LIMIT = 100;

function mergeRows(previous: MessageRow[], incoming: MessageRow[]): MessageRow[] {
  if (incoming.length === 0) return previous;
  const byId = new Map(previous.map((item) => [item.id, item]));
  for (const row of incoming) byId.set(row.id, row);
  return Array.from(byId.values()).sort((a, b) =>
    a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0
  );
}

const senderIds = (rows: MessageRow[]): string[] =>
  rows.map((row) => row.sender_id).filter((id): id is string => Boolean(id));

export function useMessages(conversationId: string | null, enabled: boolean): UseMessagesResult {
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [allOutgoing, setAllOutgoing] = useState<OutgoingMessage[]>([]);
  const [profiles, setProfiles] = useState<Record<string, PublicProfile>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connection, setConnection] = useState<ConnectionState>('connecting');
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const knownProfileIds = useRef<Set<string>>(new Set());
  const currentChat = useRef<string | null>(conversationId);
  const olderBusy = useRef(false);
  currentChat.current = conversationId;

  const loadProfiles = useCallback(async (ids: string[]) => {
    const client = supabase;
    if (!client) return;
    const chatAtStart = currentChat.current;
    const missing = Array.from(new Set(ids)).filter((id) => !knownProfileIds.current.has(id));
    if (missing.length === 0) return;
    const result = await withTimeout(
      client.rpc('get_public_profiles', { p_ids: missing })
    ).catch(() => null);
    if (!result) return;
    const { data, error: profileError } = result;
    if (profileError || !data || currentChat.current !== chatAtStart) return;
    const rows = (Array.isArray(data) ? data : [data]) as PublicProfile[];
    rows.forEach((row) => knownProfileIds.current.add(row.id));
    setProfiles((prev) => ({ ...prev, ...Object.fromEntries(rows.map((row) => [row.id, row])) }));
  }, []);

  useEffect(() => {
    knownProfileIds.current = new Set();
    olderBusy.current = false;
    setMessages([]);
    setProfiles({});
    setError(null);
    setHasOlder(false);
    setLoadingOlder(false);
    setConnection('connecting');
    const client = supabase;
    if (!conversationId || !enabled || !client) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    let realtimeChannel: RealtimeChannelHandle | null = null;
    setLoading(true);

    const fetchLatest = async (limit: number): Promise<MessageRow[]> => {
      const { data, error: messageError } = await withTimeout(
        client
          .from('messages')
          .select(MESSAGE_COLUMNS)
          .eq('conversation_id', conversationId)
          .order('created_at', { ascending: false })
          .limit(limit)
      );
      if (messageError) throw messageError;
      return ((data ?? []) as MessageRow[]).slice().reverse();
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
            if (cancelled || !row || row.conversation_id !== conversationId) return;
            // Kommt die eigene Nachricht zuerst über Echtzeit an, die Vorschau ersetzen.
            setAllOutgoing((prev) => {
              const matches = (item: OutgoingMessage) =>
                item.conversationId === conversationId &&
                item.senderId === row.sender_id &&
                item.body === row.body;
              const sending = prev.findIndex((item) => item.status === 'sending' && matches(item));
              // Nach einer Zeitüberschreitung kann die Nachricht trotzdem noch ankommen.
              const index = sending >= 0 ? sending : prev.findIndex(matches);
              return index < 0 ? prev : prev.filter((_, i) => i !== index);
            });
            setMessages((prev) => mergeRows(prev, [row]));
            if (row.sender_id) void loadProfiles([row.sender_id]);
          }
        )
        .subscribe((status) => {
          if (cancelled) return;
          if (status === 'SUBSCRIBED') setConnection('online');
          else setConnection('reconnecting');
        });
    };

    const reconnectRealtime = async () => {
      setConnection('reconnecting');
      const previous = realtimeChannel;
      realtimeChannel = null;
      if (previous) {
        try {
          await client.removeChannel(previous);
        } catch {
          // Der alte Kanal ist bereits geschlossen.
        }
      }
      if (cancelled) return;
      ensureRealtimeConnected(client);
      subscribeRealtime();
    };

    void (async () => {
      try {
        const rows = await fetchLatest(PAGE_SIZE);
        if (cancelled) return;
        setMessages((prev) => mergeRows(prev, rows));
        setHasOlder(rows.length === PAGE_SIZE);
        void loadProfiles(senderIds(rows));
      } catch (err) {
        if (!cancelled) setError(mapDataError(err, 'Nachrichten konnten nicht geladen werden.'));
      } finally {
        if (!cancelled) setLoading(false);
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
          setMessages((prev) => mergeRows(prev, rows));
          void loadProfiles(senderIds(rows));
          setError(null);
        } catch {
          // Vorhandene Nachrichten behalten; der Verbindungsstatus bleibt sichtbar.
        }
      })();
    });

    return () => {
      cancelled = true;
      stopResume();
      if (realtimeChannel) void client.removeChannel(realtimeChannel);
    };
  }, [conversationId, enabled, reloadKey, loadProfiles]);

  const oldest = messages[0]?.created_at;

  const loadOlder = useCallback(async () => {
    if (!supabase || !conversationId || !oldest || olderBusy.current) return;
    olderBusy.current = true;
    setLoadingOlder(true);
    try {
      const { data, error: olderError } = await withTimeout(
        supabase
          .from('messages')
          .select(MESSAGE_COLUMNS)
          .eq('conversation_id', conversationId)
          .lt('created_at', oldest)
          .order('created_at', { ascending: false })
          .limit(PAGE_SIZE)
      );
      if (olderError) throw olderError;
      if (currentChat.current !== conversationId) return;
      const rows = (data ?? []) as MessageRow[];
      setMessages((prev) => mergeRows(prev, rows));
      setHasOlder(rows.length === PAGE_SIZE);
      void loadProfiles(senderIds(rows));
    } catch {
      // Der Knopf bleibt sichtbar, ein neuer Versuch ist jederzeit möglich.
    } finally {
      if (currentChat.current === conversationId) {
        olderBusy.current = false;
        setLoadingOlder(false);
      }
    }
  }, [conversationId, oldest, loadProfiles]);

  const deliver = useCallback(async (item: OutgoingMessage) => {
    try {
      if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
      const { data, error: insertError } = await withTimeout(
        supabase
          .from('messages')
          .insert({
            conversation_id: item.conversationId,
            sender_id: item.senderId,
            kind: 'text',
            body: item.body,
          })
          .select(MESSAGE_COLUMNS)
          .single()
      );
      if (insertError) throw insertError;
      setAllOutgoing((prev) => prev.filter((entry) => entry.localId !== item.localId));
      if (currentChat.current === item.conversationId) {
        setMessages((prev) => mergeRows(prev, [data as MessageRow]));
      }
    } catch (err) {
      const reason = mapDataError(err, 'Nachricht konnte nicht gesendet werden.');
      setAllOutgoing((prev) =>
        prev.map((entry) =>
          entry.localId === item.localId ? { ...entry, status: 'failed', error: reason } : entry
        )
      );
    }
  }, []);

  const sendMessage = useCallback(
    (body: string, senderId: string) => {
      const clean = sanitizeMessageBody(body);
      if (!clean || !conversationId || unicodeLength(body.trim()) > MESSAGE_MAX) return;
      const item: OutgoingMessage = {
        localId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        conversationId,
        senderId,
        body: clean,
        created_at: new Date().toISOString(),
        status: 'sending',
        error: null,
      };
      setAllOutgoing((prev) => [...prev, item]);
      void deliver(item);
    },
    [conversationId, deliver]
  );

  const retryMessage = useCallback(
    (localId: string) => {
      const item = allOutgoing.find((entry) => entry.localId === localId);
      if (!item || item.status === 'sending') return;
      const next: OutgoingMessage = { ...item, status: 'sending', error: null };
      setAllOutgoing((prev) => prev.map((entry) => (entry.localId === localId ? next : entry)));
      void deliver(next);
    },
    [allOutgoing, deliver]
  );

  const discardMessage = useCallback((localId: string) => {
    setAllOutgoing((prev) => prev.filter((entry) => entry.localId !== localId));
  }, []);

  const outgoing = useMemo(
    () => allOutgoing.filter((item) => item.conversationId === conversationId),
    [allOutgoing, conversationId]
  );

  const reload = useCallback(() => setReloadKey((key) => key + 1), []);

  return {
    messages,
    outgoing,
    profiles,
    loading,
    error,
    connection,
    hasOlder,
    loadingOlder,
    loadOlder,
    reload,
    sendMessage,
    retryMessage,
    discardMessage,
  };
}
