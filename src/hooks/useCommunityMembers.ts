import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { mapDataError } from '../lib/errors';
import { ensureRealtimeConnected, onAppResume } from '../lib/appResume';
import type { PublicProfile } from '../types';

export interface UseCommunityMembersResult {
  members: PublicProfile[];
  loading: boolean;
  error: string | null;
  reload: () => void;
}

type RealtimeChannelHandle = ReturnType<NonNullable<typeof supabase>['channel']>;

export function useCommunityMembers(enabled: boolean): UseCommunityMembersResult {
  const [members, setMembers] = useState<PublicProfile[]>([]);
  const [loading, setLoading] = useState<boolean>(enabled);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const client = supabase;
    if (!enabled || !client) {
      setMembers([]);
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    let realtimeChannel: RealtimeChannelHandle | null = null;

    const load = async (showLoader: boolean) => {
      if (showLoader) setLoading(true);
      try {
        const { data, error: rpcError } = await client.rpc('get_community_members');
        if (rpcError) throw rpcError;
        if (cancelled) return;
        setMembers((Array.isArray(data) ? data : []) as PublicProfile[]);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(mapDataError(err, 'Mitglieder konnten nicht geladen werden.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    const subscribeRealtime = () => {
      if (cancelled) return;
      realtimeChannel = client
        .channel('staryak-members-realtime')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => {
          void load(false);
        })
        .subscribe();
    };

    void load(true);
    subscribeRealtime();

    const stopResume = onAppResume(() => {
      if (cancelled) return;
      void (async () => {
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
        await load(false);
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

  const reload = useCallback(() => setReloadKey((key) => key + 1), []);

  return { members, loading, error, reload };
}
