import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, PhoneOff, Video, VideoOff } from 'lucide-react';
import { useCall, type ActiveCall } from '../state/CallContext';
import { Avatar } from './Avatar';
import {
  playCallEndTone,
  startIncomingRingtone,
  startOutgoingRingtone,
} from '../lib/callSounds';

interface CallButtonProps {
  label: string;
  onClick: () => void;
  tone?: 'neutral' | 'danger' | 'success';
  disabled?: boolean;
  children: React.ReactNode;
}

const CallButton: React.FC<CallButtonProps> = ({
  label,
  onClick,
  tone = 'neutral',
  disabled = false,
  children,
}) => {
  const toneClass =
    tone === 'danger'
      ? 'bg-danger text-white shadow-[0_10px_30px_rgba(251,113,133,0.35)] hover:bg-danger/90'
      : tone === 'success'
        ? 'bg-success text-night shadow-[0_10px_30px_rgba(52,211,153,0.35)] hover:bg-success/90'
        : 'bg-panel-2 text-snow border border-line-strong hover:bg-panel';
  return (
    <div className="flex min-w-[72px] flex-col items-center gap-1.5">
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        title={label}
        className={`sy-tap grid h-16 w-16 place-items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${toneClass}`}
      >
        {children}
      </button>
      <span className="text-[11px] font-semibold text-mist">{label}</span>
    </div>
  );
};

export const CallOverlay: React.FC = () => {
  const {
    active,
    localStream,
    remoteStream,
    acceptCall,
    declineCall,
    endCall,
    toggleMic,
    toggleCamera,
    closeCall,
  } = useCall();
  const [busy, setBusy] = useState(false);

  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);

  const activeId = active?.id ?? null;

  useEffect(() => {
    const element = remoteVideoRef.current;
    if (!element) return;
    if (element.srcObject !== remoteStream) element.srcObject = remoteStream;
    if (remoteStream) {
      void element.play().catch(() => undefined);
    }
  }, [remoteStream, activeId]);

  useEffect(() => {
    const element = localVideoRef.current;
    if (!element) return;
    if (element.srcObject !== localStream) element.srcObject = localStream;
    if (localStream) {
      void element.play().catch(() => undefined);
    }
  }, [localStream, activeId]);

  useEffect(() => {
    setBusy(false);
  }, [activeId]);

  // Klingelton bei eingehendem Anruf, Freizeichenton bei ausgehendem Anruf.
  const ringingPhase =
    active?.phase === 'incoming' ? 'incoming' : active?.phase === 'outgoing' ? 'outgoing' : null;
  useEffect(() => {
    if (!ringingPhase) return;
    const stop =
      ringingPhase === 'incoming' ? startIncomingRingtone() : startOutgoingRingtone();
    return stop;
  }, [ringingPhase, activeId]);

  // Ton beim Auflegen/Beenden: wenn ein Anruf ohne Fehler endet.
  const hadCallRef = useRef(false);
  const lastPhaseRef = useRef<ActiveCall['phase'] | null>(null);
  useEffect(() => {
    if (active) {
      hadCallRef.current = true;
      lastPhaseRef.current = active.phase;
      return;
    }
    const wasFailed = lastPhaseRef.current === 'failed';
    lastPhaseRef.current = null;
    if (hadCallRef.current) {
      hadCallRef.current = false;
      if (!wasFailed) playCallEndTone();
    }
  }, [active]);

  if (!active) return null;

  const isVideo = active.kind === 'video';
  const incoming = active.phase === 'incoming';
  const failed = active.phase === 'failed';
  const connected = active.phase === 'connected';
  const hasLocalMedia = Boolean(localStream);

  let subtitle = '';
  if (active.phase === 'incoming') {
    subtitle = isVideo ? 'Eingehender Videoanruf' : 'Eingehender Sprachanruf';
  } else if (active.phase === 'outgoing') {
    subtitle = 'Wird angerufen…';
  } else if (active.phase === 'connecting') {
    subtitle = 'Verbindung wird aufgebaut…';
  } else if (connected) {
    subtitle = 'Verbunden';
  } else {
    subtitle = active.error || 'Anruf beendet.';
  }

  const handleAccept = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await acceptCall();
    } finally {
      setBusy(false);
    }
  };

  const showRemoteAvatar = !isVideo || !remoteStream;

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col overflow-hidden bg-night text-snow"
      role="dialog"
      aria-modal="true"
      aria-label={`${isVideo ? 'Videoanruf' : 'Sprachanruf'} mit ${active.peerName}`}
    >
      <video
        ref={remoteVideoRef}
        autoPlay
        playsInline
        className={
          isVideo
            ? `absolute inset-0 h-full w-full bg-black object-cover transition-opacity ${
                remoteStream ? 'opacity-100' : 'opacity-0'
              }`
            : 'pointer-events-none absolute h-px w-px opacity-0'
        }
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-night/85 via-night/25 to-night/95" />

      <div
        className="relative z-10 flex shrink-0 flex-col items-center gap-2 px-5 pt-6 text-center"
        style={{ paddingTop: 'max(1.5rem, env(safe-area-inset-top))' }}
      >
        <p className="text-2xl font-extrabold text-snow drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)]">
          {active.peerName}
        </p>
        <p
          className={`text-sm font-semibold ${
            failed ? 'text-danger' : connected ? 'text-success' : 'text-mist'
          }`}
          role="status"
          aria-live="polite"
        >
          {subtitle}
        </p>
        {connected && isVideo ? (
          <span className="rounded-full border border-success/40 bg-success/15 px-3 py-0.5 text-[11px] font-bold text-success">
            Videoanruf läuft
          </span>
        ) : null}
      </div>

      <div className="relative z-10 flex min-h-0 flex-1 items-center justify-center px-6">
        {showRemoteAvatar ? (
          <div className="relative flex flex-col items-center">
            {incoming || active.phase === 'outgoing' || active.phase === 'connecting' ? (
              <span
                className={`absolute inset-[-22px] rounded-full border-2 ${
                  failed ? 'border-danger/50' : 'border-brand/60 animate-ping'
                }`}
                aria-hidden="true"
              />
            ) : null}
            <div className="rounded-full p-1 ring-2 ring-line-strong/60">
              <Avatar name={active.peerName} src={active.peerAvatar} size="xl" />
            </div>
            {failed ? (
              <button
                type="button"
                onClick={closeCall}
                className="sse-btn-secondary sy-tap mt-6"
              >
                Schließen
              </button>
            ) : null}
          </div>
        ) : null}

        {isVideo && !incoming && !failed ? (
          <div className="absolute bottom-4 right-4 sm:bottom-6 sm:right-6">
            <div className="relative h-36 w-28 overflow-hidden rounded-2xl border border-line-strong bg-black shadow-[0_12px_30px_rgba(0,0,0,0.55)] sm:h-48 sm:w-36">
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className={`h-full w-full object-cover ${
                  hasLocalMedia && active.cameraOn ? 'opacity-100' : 'opacity-0'
                }`}
              />
              {!hasLocalMedia || !active.cameraOn ? (
                <div className="absolute inset-0 grid place-items-center bg-night-2/90 text-center">
                  <div className="flex flex-col items-center gap-1 text-mist">
                    <VideoOff className="h-5 w-5" />
                    <span className="text-[10px] font-semibold">
                      {hasLocalMedia ? 'Kamera aus' : 'Kamera startet…'}
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      <div
        className="relative z-10 flex shrink-0 items-end justify-center gap-5 px-4 pt-4"
        style={{ paddingBottom: 'max(1.75rem, env(safe-area-inset-bottom))' }}
      >
        {incoming ? (
          <>
            <CallButton label="Ablehnen" tone="danger" onClick={() => void declineCall()}>
              <PhoneOff className="h-6 w-6" />
            </CallButton>
            <CallButton
              label="Annehmen"
              tone="success"
              disabled={busy}
              onClick={() => void handleAccept()}
            >
              {isVideo ? <Video className="h-6 w-6" /> : <Phone className="h-6 w-6" />}
            </CallButton>
          </>
        ) : failed ? null : (
          <>
            <CallButton
              label={active.micOn ? 'Mikro aus' : 'Mikro an'}
              disabled={!hasLocalMedia}
              onClick={toggleMic}
            >
              {active.micOn ? <Mic className="h-6 w-6" /> : <MicOff className="h-6 w-6" />}
            </CallButton>
            {isVideo ? (
              <CallButton
                label={active.cameraOn ? 'Kamera aus' : 'Kamera an'}
                disabled={!hasLocalMedia}
                onClick={toggleCamera}
              >
                {active.cameraOn ? (
                  <Video className="h-6 w-6" />
                ) : (
                  <VideoOff className="h-6 w-6" />
                )}
              </CallButton>
            ) : null}
            <CallButton label="Auflegen" tone="danger" onClick={() => void endCall()}>
              <PhoneOff className="h-6 w-6" />
            </CallButton>
          </>
        )}
      </div>
    </div>
  );
};
