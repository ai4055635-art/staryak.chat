import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useAuth } from './AuthContext';
import { supabase } from '../lib/supabase';
import { mapDataError } from '../lib/errors';
import { onAppResume } from '../lib/appResume';
import { closeCallNotification } from '../lib/push';
import type {
  CallKind,
  CallSignalKind,
  CallSignalRow,
  CallStatus,
  PrivateCallRow,
} from '../types';

export type CallPhase = 'incoming' | 'outgoing' | 'connecting' | 'connected' | 'failed';

export interface ActiveCall {
  id: string;
  conversationId: string;
  kind: CallKind;
  role: 'caller' | 'callee';
  status: CallStatus;
  phase: CallPhase;
  peerId: string;
  peerName: string;
  peerAvatar: string | null;
  micOn: boolean;
  cameraOn: boolean;
  error: string | null;
}

export interface StartCallInput {
  conversationId: string;
  kind: CallKind;
  peer: { id: string; name: string; avatar: string | null };
}

interface CallContextValue {
  active: ActiveCall | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  startCall: (input: StartCallInput) => Promise<void>;
  acceptCall: () => Promise<void>;
  declineCall: () => Promise<void>;
  endCall: () => Promise<void>;
  toggleMic: () => void;
  toggleCamera: () => void;
  closeCall: () => void;
}

type ToggleStatus = 'accepted' | 'declined' | 'canceled' | 'ended' | 'missed';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

const RING_TIMEOUT_MS = 45_000;
const FAILED_CLOSE_MS = 4_000;
const SIGNAL_COLUMNS = 'id, call_id, sender_id, recipient_id, kind, payload, created_at';

function mediaErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return 'Mikrofon und Kamera konnten nicht gestartet werden.';
}

async function requestMedia(kind: CallKind): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Dieser Browser unterstützt keine Audio- und Videoanrufe.');
  }
  const constraints: MediaStreamConstraints =
    kind === 'video'
      ? {
          audio: true,
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        }
      : { audio: true, video: false };
  try {
    return await navigator.mediaDevices.getUserMedia(constraints);
  } catch (err) {
    const name = (err as { name?: string } | null)?.name ?? '';
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      throw new Error(
        'Mikrofon- oder Kamerazugriff wurde abgelehnt. Bitte erlaube den Zugriff in den Browser-Einstellungen und versuche es erneut.'
      );
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError') {
      throw new Error('Kein passendes Mikrofon oder keine Kamera gefunden.');
    }
    if (name === 'NotReadableError') {
      throw new Error('Mikrofon oder Kamera wird gerade von einer anderen App verwendet.');
    }
    throw new Error('Mikrofon und Kamera konnten nicht gestartet werden.');
  }
}

const CallContext = createContext<CallContextValue | null>(null);

export const CallProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const userIdRef = useRef<string | null>(userId);
  userIdRef.current = userId;

  const [active, setActive] = useState<ActiveCall | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);

  const activeRef = useRef<ActiveCall | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const processedSignalsRef = useRef<Set<number>>(new Set());
  const ringTimerRef = useRef<number | null>(null);
  const autoCloseTimerRef = useRef<number | null>(null);
  const signalChannelRef = useRef<ReturnType<
    NonNullable<typeof supabase>['channel']
  > | null>(null);

  const patchActive = useCallback((patch: Partial<ActiveCall>) => {
    const current = activeRef.current;
    if (!current) return;
    const next = { ...current, ...patch };
    activeRef.current = next;
    setActive(next);
  }, []);

  const markCall = useCallback(async (callId: string, status: ToggleStatus) => {
    if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
    const { error } = await supabase.rpc('sy_update_call', {
      p_call_id: callId,
      p_status: status,
    });
    if (error) throw error;
  }, []);

  const disposeResources = useCallback(() => {
    if (ringTimerRef.current) {
      window.clearTimeout(ringTimerRef.current);
      ringTimerRef.current = null;
    }
    pendingCandidatesRef.current = [];
    processedSignalsRef.current.clear();
    const pc = pcRef.current;
    pcRef.current = null;
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      try {
        pc.close();
      } catch {
        // Verbindung war schon geschlossen
      }
    }
    const local = localStreamRef.current;
    localStreamRef.current = null;
    if (local) {
      local.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Spur war schon beendet
        }
      });
    }
    remoteStreamRef.current = null;
    const signalChannel = signalChannelRef.current;
    signalChannelRef.current = null;
    if (signalChannel && supabase) {
      void supabase.removeChannel(signalChannel);
    }
    setLocalStream(null);
    setRemoteStream(null);
  }, []);

  const cleanupCall = useCallback(() => {
    if (autoCloseTimerRef.current) {
      window.clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = null;
    }
    activeRef.current = null;
    setActive(null);
    disposeResources();
  }, [disposeResources]);

  const failCall = useCallback(
    (message: string) => {
      const current = activeRef.current;
      if (!current || current.phase === 'failed') return;
      disposeResources();
      const next: ActiveCall = { ...current, phase: 'failed', error: message };
      activeRef.current = next;
      setActive(next);
      if (autoCloseTimerRef.current) window.clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = window.setTimeout(() => {
        cleanupCall();
      }, FAILED_CLOSE_MS);
    },
    [cleanupCall, disposeResources]
  );

  const postSignal = useCallback(
    async (callId: string, recipientId: string, kind: CallSignalKind, payload: unknown) => {
      if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
      const sender = userIdRef.current;
      if (!sender) throw new Error('Nicht angemeldet.');
      const { error } = await supabase.from('call_signals').insert({
        call_id: callId,
        sender_id: sender,
        recipient_id: recipientId,
        kind,
        payload,
      });
      if (error) throw error;
    },
    []
  );

  const flushPendingCandidates = useCallback(async (pc: RTCPeerConnection) => {
    const pending = pendingCandidatesRef.current;
    pendingCandidatesRef.current = [];
    for (const candidate of pending) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ungültigen Kandidaten ignorieren; ICE findet weitere Wege.
      }
    }
  }, []);

  const processSignal = useCallback(
    async (signal: CallSignalRow, pc: RTCPeerConnection) => {
      const current = activeRef.current;
      if (!current || signal.call_id !== current.id) return;
      if (processedSignalsRef.current.has(signal.id)) return;
      processedSignalsRef.current.add(signal.id);
      if (signal.sender_id === userIdRef.current) return;
      if (signal.sender_id !== current.peerId) return;
      try {
        if (signal.kind === 'offer' || signal.kind === 'answer') {
          if (signal.kind === 'offer' && current.role !== 'callee') return;
          if (signal.kind === 'answer' && current.role !== 'caller') return;
          if (pc.remoteDescription) return;
          await pc.setRemoteDescription(signal.payload as RTCSessionDescriptionInit);
          await flushPendingCandidates(pc);
          if (signal.kind === 'offer' && !pc.localDescription) {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await postSignal(current.id, current.peerId, 'answer', {
              type: answer.type,
              sdp: answer.sdp,
            });
          }
        } else if (signal.kind === 'ice') {
          const init = signal.payload as RTCIceCandidateInit;
          if (!pc.remoteDescription) {
            pendingCandidatesRef.current.push(init);
          } else {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(init));
            } catch {
              // Ungültigen Kandidaten ignorieren.
            }
          }
        }
      } catch {
        failCall('Die Verbindung konnte nicht aufgebaut werden.');
      }
    },
    [failCall, flushPendingCandidates, postSignal]
  );

  const createPeer = useCallback(
    (callId: string, peerId: string) => {
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      const local = localStreamRef.current;
      if (local) {
        local.getTracks().forEach((track) => pc.addTrack(track, local));
      }
      pc.onicecandidate = (event) => {
        if (event.candidate && activeRef.current?.id === callId) {
          void postSignal(callId, peerId, 'ice', event.candidate.toJSON()).catch(() => undefined);
        }
      };
      pc.ontrack = (event) => {
        if (activeRef.current?.id !== callId) return;
        let remote = remoteStreamRef.current;
        if (!remote) {
          remote = new MediaStream();
          remoteStreamRef.current = remote;
        }
        if (event.track && !remote.getTracks().some((track) => track.id === event.track.id)) {
          remote.addTrack(event.track);
        }
        setRemoteStream(remote);
      };
      pc.onconnectionstatechange = () => {
        const current = activeRef.current;
        if (!current || current.id !== callId) return;
        if (pc.connectionState === 'connected') {
          if (autoCloseTimerRef.current) {
            window.clearTimeout(autoCloseTimerRef.current);
            autoCloseTimerRef.current = null;
          }
          patchActive({ phase: 'connected', error: null });
        } else if (pc.connectionState === 'failed') {
          void markCall(callId, 'ended').catch(() => undefined);
          failCall('Die Verbindung konnte nicht aufgebaut werden.');
        }
      };
      return pc;
    },
    [failCall, markCall, patchActive, postSignal]
  );

  const subscribeSignalChannel = useCallback(
    (callId: string) => {
      const client = supabase;
      if (!client) return;
      const previous = signalChannelRef.current;
      signalChannelRef.current = null;
      if (previous) void client.removeChannel(previous);
      const channel = client
        .channel(`staryak-call-signals-${callId}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'call_signals',
            filter: `call_id=eq.${callId}`,
          },
          (payload) => {
            const signal = payload.new as CallSignalRow;
            const pc = pcRef.current;
            if (pc && activeRef.current?.id === callId) {
              void processSignal(signal, pc);
            }
          }
        )
        .subscribe();
      signalChannelRef.current = channel;
    },
    [processSignal]
  );

  const handleIncomingRow = useCallback(
    async (row: PrivateCallRow) => {
      if (!row || row.callee_id !== userIdRef.current || row.caller_id === userIdRef.current) {
        return;
      }
      if (row.status !== 'ringing') return;
      if (activeRef.current) {
        void markCall(row.id, 'declined').catch(() => undefined);
        return;
      }
      const next: ActiveCall = {
        id: row.id,
        conversationId: row.conversation_id,
        kind: row.kind === 'video' ? 'video' : 'audio',
        role: 'callee',
        status: 'ringing',
        phase: 'incoming',
        peerId: row.caller_id,
        peerName: 'Unbekannt',
        peerAvatar: null,
        micOn: true,
        cameraOn: row.kind === 'video',
        error: null,
      };
      activeRef.current = next;
      setActive(next);
      if (!supabase) return;
      try {
        const { data, error } = await supabase.rpc('get_public_profiles', {
          p_ids: [row.caller_id],
        });
        if (error) return;
        const list = (Array.isArray(data) ? data : []) as Array<{
          id?: string;
          display_name?: string;
          avatar_url?: string | null;
        }>;
        const profile = list.find((item) => item.id === row.caller_id);
        if (profile && activeRef.current?.id === row.id) {
          patchActive({
            peerName: profile.display_name?.trim() || 'Unbekannt',
            peerAvatar: profile.avatar_url ?? null,
          });
        }
      } catch {
        // Name bleibt „Unbekannt“; der Anruf kann trotzdem angenommen werden.
      }
    },
    [markCall, patchActive]
  );

  const handleCallUpdate = useCallback(
    (row: PrivateCallRow) => {
      const current = activeRef.current;
      if (!current || row.id !== current.id) return;
      if (current.phase === 'failed') return;
      if (row.status === 'accepted') {
        if (current.role === 'caller' && current.phase === 'outgoing') {
          if (ringTimerRef.current) {
            window.clearTimeout(ringTimerRef.current);
            ringTimerRef.current = null;
          }
          patchActive({ phase: 'connecting', status: 'accepted', error: null });
        }
        return;
      }
      if (row.status === 'declined') {
        if (current.role === 'caller') failCall('Der Anruf wurde abgelehnt.');
        return;
      }
      if (row.status === 'canceled' || row.status === 'missed') {
        if (current.role === 'callee' && current.phase === 'incoming') {
          failCall(row.status === 'missed' ? 'Anruf verpasst.' : 'Der Anruf wurde abgebrochen.');
        }
        return;
      }
      if (row.status === 'ended') {
        failCall('Der Anruf wurde beendet.');
      }
    },
    [failCall, patchActive]
  );

  // Beim Start/Zurückkehren in die App und nach einem Anruf-Push prüfen,
  // ob gerade ein eingehender Anruf klingelt (z. B. wenn die PWA im Hintergrund war).
  useEffect(() => {
    if (!userId || !supabase) return;
    let cancelled = false;
    const syncIncomingCall = async () => {
      if (!supabase || activeRef.current) return;
      try {
        const { data, error } = await supabase
          .from('private_calls')
          .select('*')
          .eq('callee_id', userId)
          .eq('status', 'ringing')
          .gte('created_at', new Date(Date.now() - 60_000).toISOString())
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (error || !data || cancelled) return;
        void handleIncomingRow(data as PrivateCallRow);
      } catch {
        // Realtime und der nächste Fokus versuchen es erneut.
      }
    };
    void syncIncomingCall();
    const offResume = onAppResume(() => void syncIncomingCall());
    const onServiceWorkerMessage = (event: MessageEvent) => {
      const payload = event.data as { type?: string } | null;
      if (payload?.type === 'incoming-call-push') void syncIncomingCall();
    };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onServiceWorkerMessage);
    }
    return () => {
      cancelled = true;
      offResume();
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onServiceWorkerMessage);
      }
    };
  }, [userId, handleIncomingRow]);

  // Klingel-Benachrichtigung schließen, sobald der Anruf angenommen oder beendet ist.
  const ringingNotificationIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (active?.phase === 'incoming') {
      ringingNotificationIdRef.current = active.id;
      return;
    }
    if (ringingNotificationIdRef.current) {
      void closeCallNotification(ringingNotificationIdRef.current);
      ringingNotificationIdRef.current = null;
    }
  }, [active]);

  useEffect(() => {
    const client = supabase;
    if (!client || !userId) {
      cleanupCall();
      return;
    }
    const channel = client
      .channel(`staryak-private-calls-${userId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'private_calls' },
        (payload) => {
          void handleIncomingRow(payload.new as PrivateCallRow);
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'private_calls' },
        (payload) => {
          handleCallUpdate(payload.new as PrivateCallRow);
        }
      )
      .subscribe();
    return () => {
      void client.removeChannel(channel);
      cleanupCall();
    };
  }, [userId, handleIncomingRow, handleCallUpdate, cleanupCall]);

  const startCall = useCallback(
    async (input: StartCallInput) => {
      if (activeRef.current) throw new Error('Es läuft bereits ein Anruf.');
      if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error('Du bist offline. Bitte prüfe deine Internetverbindung.');
      }
      const { data, error } = await supabase.rpc('sy_start_call', {
        p_conversation_id: input.conversationId,
        p_kind: input.kind,
      });
      if (error) throw new Error(mapDataError(error, 'Anruf konnte nicht gestartet werden.'));
      const row = data as PrivateCallRow | null;
      if (!row?.id) throw new Error('Anruf konnte nicht gestartet werden.');
      const kind: CallKind = row.kind === 'video' ? 'video' : 'audio';
      const next: ActiveCall = {
        id: row.id,
        conversationId: row.conversation_id,
        kind,
        role: 'caller',
        status: 'ringing',
        phase: 'outgoing',
        peerId: input.peer.id,
        peerName: input.peer.name.trim() || 'Unbekannt',
        peerAvatar: input.peer.avatar,
        micOn: true,
        cameraOn: kind === 'video',
        error: null,
      };
      activeRef.current = next;
      setActive(next);
      subscribeSignalChannel(row.id);
      ringTimerRef.current = window.setTimeout(() => {
        const current = activeRef.current;
        if (!current || current.id !== row.id || current.phase !== 'outgoing') return;
        void markCall(row.id, 'missed').catch(() => undefined);
        failCall('Keine Antwort. Der Anruf wurde beendet.');
      }, RING_TIMEOUT_MS);
      try {
        const stream = await requestMedia(kind);
        if (activeRef.current?.id !== row.id) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        localStreamRef.current = stream;
        setLocalStream(stream);
        const pc = createPeer(row.id, input.peer.id);
        pcRef.current = pc;
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: kind === 'video',
        });
        await pc.setLocalDescription(offer);
        await postSignal(row.id, input.peer.id, 'offer', {
          type: offer.type,
          sdp: offer.sdp,
        });
      } catch (err) {
        if (activeRef.current?.id === row.id && activeRef.current.phase !== 'failed') {
          void markCall(row.id, 'canceled').catch(() => undefined);
          cleanupCall();
        }
        throw new Error(mediaErrorMessage(err));
      }
    },
    [cleanupCall, createPeer, failCall, markCall, postSignal, subscribeSignalChannel]
  );

  const acceptCall = useCallback(async () => {
    const current = activeRef.current;
    if (!current || current.role !== 'callee' || current.phase !== 'incoming') return;
    patchActive({ phase: 'connecting', error: null });
    try {
      if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
      const stream = await requestMedia(current.kind);
      if (activeRef.current?.id !== current.id) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      localStreamRef.current = stream;
      setLocalStream(stream);
      const pc = createPeer(current.id, current.peerId);
      pcRef.current = pc;
      try {
        await markCall(current.id, 'accepted');
      } catch {
        failCall('Der Anruf ist nicht mehr aktiv.');
        return;
      }
      if (activeRef.current?.id !== current.id) return;
      patchActive({ status: 'accepted' });
      subscribeSignalChannel(current.id);
      const { data, error } = await supabase
        .from('call_signals')
        .select(SIGNAL_COLUMNS)
        .eq('call_id', current.id)
        .order('id', { ascending: true });
      if (error) throw error;
      for (const signal of (data ?? []) as CallSignalRow[]) {
        if (activeRef.current?.id !== current.id) return;
        await processSignal(signal, pc);
      }
    } catch (err) {
      if (activeRef.current?.id === current.id && activeRef.current.phase !== 'failed') {
        void markCall(current.id, 'declined').catch(() => undefined);
        failCall(mediaErrorMessage(err));
      }
    }
  }, [createPeer, failCall, markCall, patchActive, processSignal, subscribeSignalChannel]);

  const declineCall = useCallback(async () => {
    const current = activeRef.current;
    if (!current) return;
    cleanupCall();
    if (current.role === 'callee') {
      await markCall(current.id, 'declined').catch(() => undefined);
    }
  }, [cleanupCall, markCall]);

  const endCall = useCallback(async () => {
    const current = activeRef.current;
    if (!current) return;
    if (current.phase === 'failed') {
      cleanupCall();
      return;
    }
    const status: ToggleStatus =
      current.role === 'caller' && current.phase === 'outgoing' ? 'canceled' : 'ended';
    cleanupCall();
    await markCall(current.id, status).catch(() => undefined);
  }, [cleanupCall, markCall]);

  const toggleMic = useCallback(() => {
    const current = activeRef.current;
    const local = localStreamRef.current;
    if (!current || !local) return;
    const next = !current.micOn;
    local.getAudioTracks().forEach((track) => {
      track.enabled = next;
    });
    patchActive({ micOn: next });
  }, [patchActive]);

  const toggleCamera = useCallback(() => {
    const current = activeRef.current;
    const local = localStreamRef.current;
    if (!current || !local) return;
    const videoTracks = local.getVideoTracks();
    if (videoTracks.length === 0) return;
    const next = !current.cameraOn;
    videoTracks.forEach((track) => {
      track.enabled = next;
    });
    patchActive({ cameraOn: next });
  }, [patchActive]);

  const closeCall = useCallback(() => {
    cleanupCall();
  }, [cleanupCall]);

  const value = useMemo<CallContextValue>(
    () => ({
      active,
      localStream,
      remoteStream,
      startCall,
      acceptCall,
      declineCall,
      endCall,
      toggleMic,
      toggleCamera,
      closeCall,
    }),
    [
      active,
      localStream,
      remoteStream,
      startCall,
      acceptCall,
      declineCall,
      endCall,
      toggleMic,
      toggleCamera,
      closeCall,
    ]
  );

  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
};

export function useCall(): CallContextValue {
  const context = useContext(CallContext);
  if (!context) {
    throw new Error('useCall muss innerhalb von CallProvider verwendet werden.');
  }
  return context;
}
