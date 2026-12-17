import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { mapDataError } from '../lib/errors';
import type { PublicProfile } from '../types';

export interface UseCommunityMembersResult {
  members: PublicProfile[];
  loading: boolean;
  error: string | null;
  reload: () => void;
}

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

    void load(true);

    const realtime = client
      .channel('staryak-members-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => {
        void load(false);
      })
      .subscribe();

    return () => {
      cancelled = true;
      void client.removeChannel(realtime);
    };
  }, [enabled, reloadKey]);

  const reload = useCallback(() => setReloadKey((key) => key + 1), []);

  return { members, loading, error, reload };
}
