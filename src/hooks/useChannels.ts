import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { mapDataError } from '../lib/errors';
import type { Channel, ConnectionState, LatestMessage, MessageRow } from '../types';

export interface UseChannelsResult {
  channels: Channel[];
  latestByChannel: Record<string, LatestMessage>;
  loading: boolean;
  error: string | null;
  connection: ConnectionState;
  reload: () => void;
  createChannel: (name: string, description: string, userId: string) => Promise<Channel>;
}

export function useChannels(enabled: boolean): UseChannelsResult {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [latestByChannel, setLatestByChannel] = useState<Record<string, LatestMessage>>({});
  const [loading, setLoading] = useState<boolean>(enabled);
  const [error, setError] = useState<string | null>(null);
  const [connection, setConnection] = useState<ConnectionState>('connecting');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const client = supabase;
    if (!enabled || !client) {
      setChannels([]);
      setLatestByChannel({});
      setLoading(false);
      setError(null);
      setConnection('connecting');
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setConnection('connecting');

    const fetchAll = async (showError: boolean) => {
      try {
        const [channelsRes, messagesRes] = await Promise.all([
          client
            .from('channels')
            .select('id, name, description, created_by, created_at')
            .order('created_at', { ascending: true }),
          client
            .from('messages')
            .select('id, channel_id, sender_id, body, created_at')
            .not('channel_id', 'is', null)
            .order('created_at', { ascending: false })
            .limit(200),
        ]);
        if (cancelled) return;
        if (channelsRes.error) throw channelsRes.error;
        setChannels((channelsRes.data ?? []) as Channel[]);

        const nextLatest: Record<string, LatestMessage> = {};
        if (!messagesRes.error) {
          const rows = (messagesRes.data ?? []) as Array<
            Pick<MessageRow, 'id' | 'channel_id' | 'sender_id' | 'body' | 'created_at'>
          >;
          for (const row of rows) {
            if (row.channel_id && !nextLatest[row.channel_id]) {
              nextLatest[row.channel_id] = {
                id: row.id,
                body: row.body,
                sender_id: row.sender_id,
                created_at: row.created_at,
              };
            }
          }
        }
        setLatestByChannel(nextLatest);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        if (showError) setError(mapDataError(err, 'Chats konnten nicht geladen werden.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void fetchAll(true);

    const realtime = client
      .channel('staryak-channels-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'channels' },
        () => {
          void fetchAll(false);
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        (payload) => {
          const row = payload.new as Partial<MessageRow>;
          if (!row.channel_id || !row.id || !row.created_at) return;
          setLatestByChannel((prev) => {
            const existing = prev[row.channel_id as string];
            if (existing && existing.created_at > String(row.created_at)) return prev;
            return {
              ...prev,
              [row.channel_id as string]: {
                id: String(row.id),
                body: String(row.body || ''),
                sender_id: String(row.sender_id || ''),
                created_at: String(row.created_at),
              },
            };
          });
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
  }, [enabled, reloadKey]);

  const reload = useCallback(() => {
    setReloadKey((key) => key + 1);
  }, []);

  const createChannel = useCallback(
    async (name: string, description: string, userId: string): Promise<Channel> => {
      if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
      const cleanName = name.trim().replace(/\s+/g, ' ').slice(0, 60);
      if (!cleanName) throw new Error('Bitte gib einen Namen für den Chat ein.');
      const cleanDescription = description.trim().slice(0, 240);

      const { data, error: insertError } = await supabase
        .from('channels')
        .insert({ name: cleanName, description: cleanDescription, created_by: userId })
        .select('id, name, description, created_by, created_at')
        .single();
      if (insertError) {
        throw new Error(mapDataError(insertError, 'Chat konnte nicht erstellt werden.'));
      }
      const channel = data as Channel;
      setChannels((prev) =>
        prev.some((item) => item.id === channel.id) ? prev : [...prev, channel]
      );
      return channel;
    },
    []
  );

  return {
    channels,
    latestByChannel,
    loading,
    error,
    connection,
    reload,
    createChannel,
  };
}
