import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { mapDataError } from '../lib/errors';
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

export function useMessages(channelId: string | null, enabled: boolean): UseMessagesResult {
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
    if (!channelId || !enabled || !client) {
      setMessages([]);
      setProfiles({});
      setLoading(false);
      setError(null);
      setConnection('connecting');
      return;
    }

    let cancelled = false;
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
      missing.forEach((id) => knownProfileIds.current.add(id));
      const { data, error: profileError } = await client.rpc('get_public_profiles', {
        p_ids: missing,
      });
      if (cancelled || profileError || !data) return;
      const rows = (Array.isArray(data) ? data : [data]) as PublicProfile[];
      if (rows.length === 0) return;
      setProfiles((prev) => {
        const next = { ...prev };
        for (const row of rows) next[row.id] = row;
        return next;
      });
    };

    (async () => {
      try {
        const { data, error: messageError } = await client
          .from('messages')
          .select('id, channel_id, sender_id, body, kind, created_at')
          .eq('channel_id', channelId)
          .order('created_at', { ascending: true })
          .limit(300);
        if (messageError) throw messageError;
        if (cancelled) return;
        const rows = (data ?? []) as MessageRow[];
        setMessages(rows);
        setLoading(false);
        void loadProfiles(rows.map((row) => row.sender_id));
      } catch (err) {
        if (cancelled) return;
        setError(mapDataError(err, 'Nachrichten konnten nicht geladen werden.'));
        setLoading(false);
      }
    })();

    const realtime = client
      .channel(`staryak-messages-${channelId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `channel_id=eq.${channelId}`,
        },
        (payload) => {
          const row = payload.new as MessageRow;
          if (!row || row.channel_id !== channelId) return;
          setMessages((prev) =>
            prev.some((item) => item.id === row.id) ? prev : [...prev, row]
          );
          void loadProfiles([row.sender_id]);
        }
      )
      .subscribe((status) => {
        if (cancelled) return;
        if (status === 'SUBSCRIBED') {
          setConnection('online');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setConnection('reconnecting');
        }
      });

    return () => {
      cancelled = true;
      void client.removeChannel(realtime);
    };
  }, [channelId, enabled, reloadKey]);

  const reload = useCallback(() => {
    setReloadKey((key) => key + 1);
  }, []);

  const sendMessage = useCallback(
    async (body: string, senderId: string, ownProfile?: PublicProfile | null) => {
      if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
      if (!channelId) throw new Error('Kein Chat ausgewählt.');
      const clean = body.trim();
      if (!clean) return;
      if (clean.length > 4000) throw new Error('Die Nachricht ist zu lang (max. 4000 Zeichen).');

      const { data, error: insertError } = await supabase
        .from('messages')
        .insert({ channel_id: channelId, sender_id: senderId, kind: 'text', body: clean })
        .select('id, channel_id, sender_id, body, kind, created_at')
        .single();
      if (insertError) {
        throw new Error(mapDataError(insertError, 'Nachricht konnte nicht gesendet werden.'));
      }
      const row = data as MessageRow;
      setMessages((prev) => (prev.some((item) => item.id === row.id) ? prev : [...prev, row]));
      if (ownProfile && !knownProfileIds.current.has(ownProfile.id)) {
        knownProfileIds.current.add(ownProfile.id);
        setProfiles((prev) => ({ ...prev, [ownProfile.id]: ownProfile }));
      }
    },
    [channelId]
  );

  return { messages, profiles, loading, error, connection, reload, sendMessage };
}
