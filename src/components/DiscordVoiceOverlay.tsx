import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, MicOff, PhoneCall, PhoneOff } from 'lucide-react';

interface DiscordVoiceOverlayProps {
  channelName: string;
  wsUrl: string;
  token: string;
  onClose: () => void;
}

type VoiceStatus = 'connecting' | 'connected' | 'error';

export const DiscordVoiceOverlay: React.FC<DiscordVoiceOverlayProps> = ({
  channelName,
  wsUrl,
  token,
  onClose,
}) => {
  const [status, setStatus] = useState<VoiceStatus>('connecting');
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const micTrackRef = useRef<MediaStreamTrack | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    let disposed = false;
    let finished = false;
    let pc: RTCPeerConnection | null = null;
    let ws: WebSocket | null = null;
    let localStream: MediaStream | null = null;
    let remoteStream: MediaStream | null = null;
    let remoteSet = false;
    const pendingCandidates: RTCIceCandidateInit[] = [];

    const cleanup = () => {
      if (disposed) return;
      disposed = true;
      try {
        ws?.close();
      } catch {
        // ignorieren
      }
      try {
        pc?.close();
      } catch {
        // ignorieren
      }
      localStream?.getTracks().forEach((track) => track.stop());
      micTrackRef.current = null;
      if (audioRef.current) audioRef.current.srcObject = null;
    };
    cleanupRef.current = cleanup;

    const fail = (message: string) => {
      if (finished) return;
      finished = true;
      cleanup();
      setError(message);
      setStatus('error');
    };

    (async () => {
      try {
        localStream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
      } catch {
        fail('Kein Zugriff auf das Mikrofon. Bitte erlaube den Mikrofonzugriff.');
        return;
      }
      if (disposed) {
        localStream.getTracks().forEach((track) => track.stop());
        return;
      }
      const micTrack = localStream.getAudioTracks()[0];
      if (!micTrack) {
        fail('Kein Mikrofon gefunden.');
        return;
      }
      micTrackRef.current = micTrack;
      if (muted) micTrack.enabled = false;

      pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
      pc.addTrack(micTrack, localStream);
      pc.addTransceiver('audio', { direction: 'recvonly' });
      remoteStream = new MediaStream();

      pc.ontrack = (event) => {
        if (!remoteStream) return;
        remoteStream.addTrack(event.track);
        const audio = audioRef.current;
        if (audio) {
          audio.srcObject = remoteStream;
          audio.play().catch(() => {
            // Autoplay wird nach der ersten Nutzeraktion erneut versucht.
          });
        }
      };
      pc.onicecandidate = (event) => {
        if (event.candidate && ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ice', candidate: event.candidate.toJSON() }));
        }
      };
      pc.onconnectionstatechange = () => {
        if (disposed || !pc) return;
        if (pc.connectionState === 'connected') {
          setStatus('connected');
        } else if (pc.connectionState === 'failed') {
          fail('Die Sprachverbindung ist fehlgeschlagen.');
        }
      };

      ws = new WebSocket(wsUrl);
      ws.onopen = () => {
        ws?.send(JSON.stringify({ type: 'join', token }));
      };
      ws.onerror = () => {
        fail('Der Sprachdienst ist nicht erreichbar.');
      };
      ws.onclose = () => {
        if (disposed) return;
        finished = true;
        cleanup();
        setError((prev) => prev ?? 'Die Sprachverbindung wurde beendet.');
        setStatus('error');
      };
      ws.onmessage = async (event) => {
        if (disposed || !pc) return;
        let msg: {
          type?: string;
          sdp?: string;
          candidate?: RTCIceCandidateInit;
          message?: string;
        };
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }
        try {
          if (msg.type === 'joined') {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            ws?.send(JSON.stringify({ type: 'offer', sdp: offer.sdp }));
          } else if (msg.type === 'answer') {
            if (!msg.sdp) return;
            await pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
            remoteSet = true;
            for (const candidate of pendingCandidates.splice(0)) {
              await pc.addIceCandidate(candidate).catch(() => undefined);
            }
          } else if (msg.type === 'ice') {
            if (!msg.candidate) return;
            if (remoteSet) await pc.addIceCandidate(msg.candidate).catch(() => undefined);
            else pendingCandidates.push(msg.candidate);
          } else if (msg.type === 'error') {
            fail(String(msg.message || 'Die Sprachverbindung konnte nicht aufgebaut werden.'));
          }
        } catch {
          fail('Die Sprachverbindung konnte nicht aufgebaut werden.');
        }
      };
    })();

    return cleanup;
    // muted wird nur beim Start gelesen; Änderungen danach steuern den Track direkt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wsUrl, token]);

  const toggleMute = () => {
    setMuted((prev) => {
      const next = !prev;
      if (micTrackRef.current) micTrackRef.current.enabled = !next;
      return next;
    });
  };

  const hangup = () => {
    cleanupRef.current?.();
    onClose();
  };

  return (
    <div className="fixed inset-x-0 bottom-0 z-50 flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="sse-card flex w-full max-w-md items-center gap-3 p-3 shadow-2xl">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line bg-brand/15 text-brand-soft">
          {status === 'connecting' ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <PhoneCall className="h-5 w-5" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-snow">Discord: {channelName}</p>
          <p className="truncate text-xs text-mist">
            {status === 'connecting'
              ? 'Verbindung wird aufgebaut …'
              : status === 'connected'
                ? muted
                  ? 'Verbunden · Mikrofon stumm'
                  : 'Verbunden · Mikrofon an'
                : error || 'Nicht verbunden'}
          </p>
        </div>
        <button
          type="button"
          onClick={toggleMute}
          disabled={status === 'error'}
          aria-label={muted ? 'Mikrofon einschalten' : 'Mikrofon stummschalten'}
          className="sse-btn-secondary sy-tap grid h-11 w-11 place-items-center rounded-full disabled:opacity-50"
        >
          {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
        </button>
        <button
          type="button"
          onClick={hangup}
          aria-label="Sprachverbindung beenden"
          className="sy-tap grid h-11 w-11 place-items-center rounded-full bg-red-500 text-white"
        >
          <PhoneOff className="h-5 w-5" />
        </button>
        <audio ref={audioRef} autoPlay playsInline className="hidden" />
      </div>
    </div>
  );
};
