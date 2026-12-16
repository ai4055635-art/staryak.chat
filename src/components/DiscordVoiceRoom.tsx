import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  MonitorUp,
  PhoneOff,
  Volume2,
  VolumeX,
  HeadphoneOff,
  Headphones,
  Sparkles,
  MessageSquare,
  Users,
  Grid2x2,
  Maximize2,
  Radio,
  Hand,
  Wifi,
} from 'lucide-react';
import { DiscordChannel, DiscordMember, UserProfile } from '../types';
import { formatVoiceDuration } from '../utils/staryakUtils';

interface DiscordVoiceRoomProps {
  channel: DiscordChannel;
  serverName: string;
  profile: UserProfile;
  members: DiscordMember[];
  muted: boolean;
  deafened: boolean;
  cameraOn: boolean;
  screenShareOn: boolean;
  connectedSeconds: number;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onToggleCamera: () => void;
  onToggleScreenShare: () => void;
  onDisconnect: () => void;
  onOpenChannelChat?: () => void;
  onNotify: (msg: string) => void;
}

type SoundEffectId = 'ping' | 'gg' | 'airhorn' | 'levelup' | 'rimshot' | 'bell';

const SOUNDBOARD_ITEMS: Array<{ id: SoundEffectId; label: string; emoji: string }> = [
  { id: 'ping', label: 'Ready Ping', emoji: '⚡' },
  { id: 'gg', label: 'GG Fanfare', emoji: '🏆' },
  { id: 'levelup', label: 'Level Up', emoji: '✨' },
  { id: 'airhorn', label: 'Horn', emoji: '📣' },
  { id: 'rimshot', label: 'Ba-Dum-Tss', emoji: '🥁' },
  { id: 'bell', label: 'Stage Gong', emoji: '🔔' },
];

function playSynthesizedSound(id: SoundEffectId, mutedOut: boolean): void {
  if (mutedOut || typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (
      freq: number,
      start: number,
      duration: number,
      type: OscillatorType = 'triangle',
      gainVal = 0.14
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + start);
      gain.gain.setValueAtTime(0.001, now + start);
      gain.gain.exponentialRampToValueAtTime(gainVal, now + start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + duration + 0.03);
    };

    if (id === 'ping') {
      playTone(880, 0, 0.14, 'sine', 0.15);
      playTone(1318.5, 0.08, 0.2, 'sine', 0.14);
    } else if (id === 'gg') {
      playTone(523.25, 0, 0.14, 'triangle', 0.16);
      playTone(659.25, 0.11, 0.14, 'triangle', 0.16);
      playTone(783.99, 0.22, 0.16, 'triangle', 0.16);
      playTone(1046.5, 0.34, 0.35, 'triangle', 0.18);
    } else if (id === 'levelup') {
      [440, 554.37, 659.25, 880].forEach((f, idx) =>
        playTone(f, idx * 0.07, 0.15, 'sine', 0.14)
      );
    } else if (id === 'airhorn') {
      playTone(392, 0, 0.16, 'sawtooth', 0.09);
      playTone(392, 0.19, 0.36, 'sawtooth', 0.1);
    } else if (id === 'rimshot') {
      playTone(210, 0, 0.09, 'square', 0.08);
      playTone(180, 0.12, 0.09, 'square', 0.08);
      playTone(460, 0.25, 0.25, 'triangle', 0.12);
    } else if (id === 'bell') {
      playTone(698.46, 0, 0.45, 'sine', 0.16);
      playTone(1046.5, 0.02, 0.35, 'sine', 0.08);
    }

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1000);
  } catch {
    // Ignore WebAudio restrictions
  }
}

export const DiscordVoiceRoom: React.FC<DiscordVoiceRoomProps> = ({
  channel,
  serverName,
  profile,
  members,
  muted,
  deafened,
  cameraOn,
  screenShareOn,
  connectedSeconds,
  onToggleMute,
  onToggleDeafen,
  onToggleCamera,
  onToggleScreenShare,
  onDisconnect,
  onOpenChannelChat,
  onNotify,
}) => {
  const [mediaWarning, setMediaWarning] = useState('');
  const [micLevel, setMicLevel] = useState(0);
  const [handRaised, setHandRaised] = useState(false);
  const [layoutMode, setLayoutMode] = useState<'grid' | 'focus'>('grid');
  const [showSoundboard, setShowSoundboard] = useState(false);
  const [noiseSuppression, setNoiseSuppression] = useState(true);
  const [floatingReaction, setFloatingReaction] = useState<string | null>(null);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const userStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  // Real microphone & camera capture + live speaking meter
  useEffect(() => {
    let cancelled = false;

    const setupMedia = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaWarning('Mikrofon/Kamera wird von diesem Browser nicht unterstützt.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            noiseSuppression,
            echoCancellation: true,
            autoGainControl: true,
          },
          video: cameraOn ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        userStreamRef.current?.getTracks().forEach((t) => t.stop());
        userStreamRef.current = stream;

        stream.getAudioTracks().forEach((t) => {
          t.enabled = !muted && !deafened;
        });

        if (localVideoRef.current && cameraOn) {
          localVideoRef.current.srcObject = stream;
        }

        // Start real-time RMS audio meter
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        if (audioCtxRef.current) {
          void audioCtxRef.current.close().catch(() => {});
          audioCtxRef.current = null;
        }

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx && stream.getAudioTracks().length > 0) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);

          const tick = () => {
            if (cancelled) return;
            analyser.getByteFrequencyData(dataArray);
            let sum = 0;
            for (let i = 0; i < dataArray.length; i += 1) {
              sum += dataArray[i];
            }
            const avg = sum / dataArray.length;
            setMicLevel(Math.min(100, Math.round(avg * 1.4)));
            rafRef.current = requestAnimationFrame(tick);
          };
          rafRef.current = requestAnimationFrame(tick);
        }

        setMediaWarning('');
      } catch {
        setMediaWarning(
          'Kamera oder Mikrofon nicht freigegeben – du bist im Zuhörer-Modus verbunden.'
        );
      }
    };

    void setupMedia();

    return () => {
      cancelled = true;
    };
  }, [cameraOn, noiseSuppression]);

  // Apply mute / deafen state immediately
  useEffect(() => {
    const active = !muted && !deafened;
    userStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = active;
    });
    if (!active) setMicLevel(0);
  }, [muted, deafened]);

  // Real Screen Share via getDisplayMedia
  useEffect(() => {
    let cancelled = false;

    const startOrStopScreen = async () => {
      if (!screenShareOn) {
        screenStreamRef.current?.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
        return;
      }

      if (!navigator.mediaDevices?.getDisplayMedia) {
        onNotify('Bildschirmfreigabe wird von diesem Browser nicht unterstützt.');
        onToggleScreenShare();
        return;
      }

      try {
        const displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: false,
        });
        if (cancelled) {
          displayStream.getTracks().forEach((t) => t.stop());
          return;
        }
        screenStreamRef.current = displayStream;
        if (screenVideoRef.current) {
          screenVideoRef.current.srcObject = displayStream;
        }
        displayStream.getVideoTracks()[0]?.addEventListener('ended', () => {
          screenStreamRef.current = null;
          onToggleScreenShare();
        });
      } catch {
        onNotify('Bildschirmfreigabe abgebrochen.');
        onToggleScreenShare();
      }
    };

    void startOrStopScreen();

    return () => {
      cancelled = true;
    };
  }, [screenShareOn]);

  // Cleanup all streams when unmounting room
  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (audioCtxRef.current) void audioCtxRef.current.close().catch(() => {});
      userStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const isSpeaking = !muted && !deafened && micLevel > 12;
  const activeGuests = members.filter((m) => !m.isOwner && !m.isBot && m.status !== 'invisible').slice(0, 3);

  const triggerReaction = (emoji: string) => {
    setFloatingReaction(emoji);
    window.setTimeout(() => {
      setFloatingReaction((prev) => (prev === emoji ? null : prev));
    }, 1800);
  };

  return (
    <div className="flex-1 flex flex-col bg-[#080B13] h-full overflow-hidden">
      {/* Top Voice / Video Bar */}
      <div className="px-5 py-3 border-b border-white/8 bg-[#0E121E]/95 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-400 shrink-0">
            {channel.type === 'video' ? (
              <Video className="w-4 h-4" />
            ) : channel.type === 'stage' ? (
              <Radio className="w-4 h-4" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-display font-bold text-base text-white truncate">
                {channel.name}
              </h2>
              <span className="text-xs text-emerald-400 font-medium inline-flex items-center gap-1 whitespace-nowrap">
                <Wifi className="w-3.5 h-3.5" />
                Live · {formatVoiceDuration(connectedSeconds)}
              </span>
            </div>
            <p className="text-xs text-slate-400 truncate">
              {serverName} · {channel.bitrateKbps || 96} kbps · {1 + activeGuests.length} verbunden
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setNoiseSuppression((v) => !v)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
              noiseSuppression
                ? 'bg-emerald-500/12 border-emerald-400/30 text-emerald-300'
                : 'bg-[#131726] border-white/10 text-slate-400'
            }`}
            title="Krisp-ähnliche Rauschunterdrückung"
          >
            Rauschfilter: {noiseSuppression ? 'An' : 'Aus'}
          </button>

          <button
            type="button"
            onClick={() => setLayoutMode((m) => (m === 'grid' ? 'focus' : 'grid'))}
            className="p-2 rounded-lg bg-[#131726] border border-white/10 text-slate-300 hover:text-white cursor-pointer"
            title={layoutMode === 'grid' ? 'Fokus-Ansicht' : 'Raster-Ansicht'}
          >
            {layoutMode === 'grid' ? <Maximize2 className="w-4 h-4" /> : <Grid2x2 className="w-4 h-4" />}
          </button>

          {onOpenChannelChat && (
            <button
              type="button"
              onClick={onOpenChannelChat}
              className="px-3 py-1.5 rounded-lg bg-[#131726] border border-white/10 text-xs font-medium text-slate-200 hover:border-white/25 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <MessageSquare className="w-3.5 h-3.5 text-[#8B9BFF]" />
              <span>Kanal-Chat</span>
            </button>
          )}
        </div>
      </div>

      {mediaWarning && (
        <div className="mx-5 mt-3 px-4 py-2 rounded-xl bg-amber-500/12 border border-amber-400/25 text-xs text-amber-200 flex items-center justify-between gap-2 shrink-0">
          <span>{mediaWarning}</span>
        </div>
      )}

      {/* Video / Voice Stage Grid */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 flex flex-col gap-4 relative">
        {floatingReaction && (
          <div className="pointer-events-none fixed top-24 right-12 z-40 text-5xl animate-bounce">
            {floatingReaction}
          </div>
        )}

        {/* Screen Share Focus Tile */}
        {screenShareOn && (
          <div className="w-full rounded-2xl overflow-hidden bg-black border border-emerald-400/40 shadow-2xl shrink-0">
            <div className="px-3.5 py-2 bg-[#131726] border-b border-white/10 flex items-center justify-between text-xs">
              <span className="font-semibold text-emerald-300 flex items-center gap-2">
                <MonitorUp className="w-4 h-4" />
                Dein Bildschirm wird live übertragen
              </span>
              <button
                type="button"
                onClick={onToggleScreenShare}
                className="text-rose-400 hover:text-rose-300 font-medium cursor-pointer"
              >
                Freigabe beenden
              </button>
            </div>
            <video
              ref={screenVideoRef}
              autoPlay
              playsInline
              className="w-full max-h-[340px] object-contain bg-black"
            />
          </div>
        )}

        <div
          className={`grid gap-4 flex-1 ${
            layoutMode === 'focus'
              ? 'grid-cols-1'
              : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3'
          }`}
        >
          {/* Local User Tile (Real Webcam + Real Mic Level Ring) */}
          <div
            className={`relative rounded-2xl overflow-hidden bg-[#121625] border-2 transition-colors flex flex-col items-center justify-center min-h-[220px] ${
              isSpeaking
                ? 'border-emerald-400 shadow-[0_0_24px_rgba(52,211,153,0.22)]'
                : 'border-white/10'
            }`}
          >
            {cameraOn ? (
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                className="w-full h-full object-cover min-h-[220px] max-h-[320px]"
              />
            ) : (
              <div className="flex flex-col items-center justify-center py-8 px-4">
                <div
                  className={`w-20 h-20 rounded-full flex items-center justify-center text-2xl font-bold text-white transition-transform ${
                    isSpeaking ? 'scale-105 ring-4 ring-emerald-400/50' : ''
                  }`}
                  style={{ backgroundColor: profile.avatarColor || '#5865F2' }}
                >
                  {profile.avatarEmoji || profile.avatarInitials || 'DU'}
                </div>
                <div className="mt-4 flex items-center gap-1 h-4">
                  {[0.3, 0.65, 1, 0.7, 0.35].map((mult, idx) => (
                    <span
                      key={idx}
                      className="w-1 rounded-full bg-emerald-400 transition-all duration-75"
                      style={{
                        height: `${Math.max(4, Math.round((micLevel / 100) * 16 * mult + 4))}px`,
                        opacity: isSpeaking ? 0.95 : 0.25,
                      }}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Contrast Scrim & Name Overlay */}
            <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/85 via-black/45 to-transparent flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-semibold text-white truncate">
                  {profile.name || 'Du'} (Du)
                </span>
                {handRaised && (
                  <span className="text-xs text-[#FBBF24] flex items-center gap-1">
                    <Hand className="w-3.5 h-3.5" />
                    Meldet sich
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 text-slate-200 shrink-0">
                {deafened ? (
                  <HeadphoneOff className="w-4 h-4 text-rose-400" />
                ) : muted ? (
                  <MicOff className="w-4 h-4 text-rose-400" />
                ) : (
                  <Mic className={`w-4 h-4 ${isSpeaking ? 'text-emerald-400' : 'text-slate-300'}`} />
                )}
                {cameraOn && <Video className="w-4 h-4 text-[#8B9BFF]" />}
              </div>
            </div>
          </div>

          {/* Active Channel Squad Tiles */}
          {activeGuests.map((member) => (
            <div
              key={member.id}
              className="relative rounded-2xl overflow-hidden bg-[#121625] border border-white/10 flex flex-col items-center justify-center min-h-[220px]"
            >
              <div className="flex flex-col items-center justify-center py-8 px-4">
                <div
                  className="w-20 h-20 rounded-full flex items-center justify-center text-2xl font-bold text-white"
                  style={{ backgroundColor: member.avatarColor }}
                >
                  {member.avatarInitials}
                </div>
                {member.activity && (
                  <p className="mt-3 text-xs text-slate-400 text-center max-w-[210px] truncate">
                    {member.activity}
                  </p>
                )}
              </div>

              <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/80 via-black/35 to-transparent flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white truncate">
                  {member.name}
                </span>
                <span className="text-[11px] text-slate-300 flex items-center gap-1 shrink-0">
                  <Users className="w-3.5 h-3.5 text-[#8B9BFF]" />
                  Bereit
                </span>
              </div>
            </div>
          ))}
        </div>

        {/* Optional Soundboard Drawer */}
        {showSoundboard && (
          <div className="rounded-2xl bg-[#131726] border border-white/12 p-4 shrink-0">
            <div className="flex items-center justify-between mb-3">
              <p className="text-xs font-semibold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#FBBF24]" />
                Discord Soundboard &amp; Live-Reaktionen
              </p>
              <div className="flex items-center gap-1.5">
                {['🔥', '🎉', '👏', '💀', '❤️'].map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => triggerReaction(emoji)}
                    className="w-8 h-8 rounded-lg bg-[#0B0E17] hover:bg-white/10 text-base cursor-pointer"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
              {SOUNDBOARD_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    playSynthesizedSound(item.id, deafened);
                    onNotify(`Soundboard: ${item.emoji} ${item.label}`);
                  }}
                  className="px-3 py-2.5 rounded-xl bg-[#0B0E17] hover:bg-[#5865F2]/25 border border-white/10 hover:border-[#5865F2]/50 text-xs font-medium text-slate-200 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <span>{item.emoji}</span>
                  <span className="truncate">{item.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Discord Call Control Dock */}
      <div className="px-4 py-3.5 border-t border-white/8 bg-[#0E121E] flex flex-wrap items-center justify-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={onToggleMute}
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
            muted || deafened
              ? 'bg-rose-500/20 border border-rose-400/40 text-rose-200'
              : 'bg-[#181D2F] border border-white/12 text-white hover:bg-[#222942]'
          }`}
        >
          {muted || deafened ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4 text-emerald-400" />}
          <span>{muted || deafened ? 'Stumm' : 'Mikrofon'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleDeafen}
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
            deafened
              ? 'bg-rose-500/20 border border-rose-400/40 text-rose-200'
              : 'bg-[#181D2F] border border-white/12 text-white hover:bg-[#222942]'
          }`}
        >
          {deafened ? <VolumeX className="w-4 h-4" /> : <Headphones className="w-4 h-4 text-[#8B9BFF]" />}
          <span>{deafened ? 'Taub' : 'Audio'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleCamera}
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
            cameraOn
              ? 'bg-[#5865F2] text-white'
              : 'bg-[#181D2F] border border-white/12 text-white hover:bg-[#222942]'
          }`}
        >
          {cameraOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
          <span>{cameraOn ? 'Kamera an' : 'Kamera'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleScreenShare}
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
            screenShareOn
              ? 'bg-emerald-500 text-slate-950'
              : 'bg-[#181D2F] border border-white/12 text-white hover:bg-[#222942]'
          }`}
        >
          <MonitorUp className="w-4 h-4" />
          <span>{screenShareOn ? 'Teilt Bildschirm' : 'Bildschirm'}</span>
        </button>

        <button
          type="button"
          onClick={() => setHandRaised((h) => !h)}
          className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
            handRaised
              ? 'bg-amber-500/25 border border-amber-400/50 text-amber-200'
              : 'bg-[#181D2F] border border-white/12 text-slate-200 hover:bg-[#222942]'
          }`}
          title="Hand heben"
        >
          <Hand className="w-4 h-4" />
          <span className="hidden sm:inline">Melden</span>
        </button>

        <button
          type="button"
          onClick={() => setShowSoundboard((s) => !s)}
          className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
            showSoundboard
              ? 'bg-[#FBBF24]/20 border border-[#FBBF24]/40 text-[#FBBF24]'
              : 'bg-[#181D2F] border border-white/12 text-slate-200 hover:bg-[#222942]'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          <span className="hidden sm:inline">Soundboard</span>
        </button>

        <button
          type="button"
          onClick={onDisconnect}
          className="px-4 py-2.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer shadow-lg shadow-rose-500/25"
        >
          <PhoneOff className="w-4 h-4" />
          <span>Trennen</span>
        </button>
      </div>
    </div>
  );
};
