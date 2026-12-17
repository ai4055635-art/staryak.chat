import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Lock,
  ShieldAlert,
  Unlock,
  Mic,
  MicOff,
  Video,
  VideoOff,
  MonitorUp,
  PhoneOff,
  QrCode,
  Copy,
  Check,
  Download,
  Upload,
  UserPlus,
  Users,
  Radio,
  Mail,
  Send,
  Cloud,
  LogOut,
  RefreshCw,
  Scale,
  LifeBuoy,
  ShieldCheck,
  Phone,
  Globe,
  KeyRound,
  MessageSquare,
  Gamepad2,
  FileText,
  Shield,
} from 'lucide-react';
import { ChatThread, FolderName, StarYakStore, UserProfile } from '../types';
import {
  exportEncryptedBackup,
  formatVoiceDuration,
  importEncryptedBackup,
} from '../utils/staryakUtils';
import {
  areFreshdeskFunctionsKnownUnavailable,
  fetchMyFreshdeskProfile,
  isFunctionsUnavailableError,
  resetFreshdeskFunctionsAvailability,
  saveMyFreshdeskProfile,
  sendSupportMessageToFreshdesk,
} from '../services/freshdeskFunctions';
import { isValidUsernameFormat } from '../services/firestoreSync';
import {
  buildMailtoHref,
  queueFirebaseTriggerEmail,
  reloadAndCheckEmailVerified,
  sendFirebasePasswordReset,
  sendFirebaseVerificationEmail,
} from '../services/firebaseEmail';

// 1. SECRET VAULT MODAL (PIN-protected Geheim-Chat-Ordner)
interface SecretVaultModalProps {
  chats: ChatThread[];
  correctPin: string;
  onClose: () => void;
  onOpenLockedChat: (chatId: string) => void;
  onUnlockChat: (chatId: string) => void;
}

export const SecretVaultModal: React.FC<SecretVaultModalProps> = ({
  chats,
  correctPin,
  onClose,
  onOpenLockedChat,
  onUnlockChat,
}) => {
  const [pinInput, setPinInput] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [error, setError] = useState('');

  const lockedChats = chats.filter((c) => c.isLocked);

  const handleDigit = (d: string) => {
    if (pinInput.length >= 4) return;
    const next = pinInput + d;
    setPinInput(next);
    setError('');

    if (next.length === 4) {
      if (next === correctPin) {
        setUnlocked(true);
      } else {
        setError('Falsche PIN. Bitte erneut versuchen.');
        setTimeout(() => setPinInput(''), 350);
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#131726] border border-white/12 rounded-3xl p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Lock className="w-5 h-5 text-[#FBBF24]" />
            <h3 className="font-display font-bold text-lg text-white">
              Geheim-Chat-Ordner
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Visual Anti-Screenshot Protection Notice */}
        <div className="mb-5 p-3 rounded-2xl bg-amber-500/12 border border-[#FBBF24]/30 flex items-start gap-2.5 text-xs text-amber-100">
          <ShieldAlert className="w-4 h-4 text-[#FBBF24] shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-[#FBBF24]">Anti-Screenshot-Schutz aktiv</p>
            <p className="opacity-85 mt-0.5">
              Geheime Chats werden in Benachrichtigungen und im App-Wechsler unkenntlich gemacht.
            </p>
          </div>
        </div>

        {!unlocked ? (
          <div className="space-y-5">
            <div className="text-center">
              <p className="text-sm text-slate-300 mb-3">
                Bitte 4-stellige Geheim-PIN eingeben
              </p>
              <div className="flex justify-center gap-3 mb-2">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className={`w-4 h-4 rounded-full border transition-all ${
                      i < pinInput.length
                        ? 'bg-[#FBBF24] border-[#FBBF24] scale-110'
                        : 'border-white/25 bg-[#0B0E17]'
                    }`}
                  />
                ))}
              </div>
              {error && <p className="text-xs text-rose-400">{error}</p>}
            </div>

            <div className="grid grid-cols-3 gap-2.5 max-w-[240px] mx-auto">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map(
                (key, idx) => {
                  if (!key) return <div key={idx} />;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        if (key === '⌫') setPinInput((p) => p.slice(0, -1));
                        else handleDigit(key);
                      }}
                      className="h-12 rounded-2xl bg-[#0B0E17] hover:bg-white/10 border border-white/8 text-white font-semibold text-base tabular-nums transition-colors cursor-pointer"
                    >
                      {key}
                    </button>
                  );
                }
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {lockedChats.length === 0 ? (
              <p className="text-sm text-slate-400 text-center py-6">
                Keine gesperrten Chats vorhanden. Du kannst jeden Chat über das Kontextmenü per PIN sperren.
              </p>
            ) : (
              lockedChats.map((chat) => (
                <div
                  key={chat.id}
                  className="p-3 rounded-2xl bg-[#0B0E17] border border-white/10 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onOpenLockedChat(chat.id);
                      onClose();
                    }}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div
                      className="w-10 h-10 rounded-full flex items-center justify-center text-white font-semibold text-sm shrink-0"
                      style={{ backgroundColor: chat.avatarColor }}
                    >
                      {chat.initials}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">
                        {chat.name}
                      </p>
                      <p className="text-xs text-slate-400 truncate">
                        {chat.lastPreview}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onUnlockChat(chat.id)}
                    title="Aus Geheim-Ordner entfernen"
                    className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 cursor-pointer"
                  >
                    <Unlock className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
};

// 2. CALL MODAL (Real Camera / Mic / Screen Share + Real Audio Message Recording)
interface CallModalProps {
  chat: ChatThread;
  initialMode: 'audio' | 'video';
  onClose: () => void;
  onLeaveAudioMessage: (params: {
    durationSec: number;
    audioUrl?: string;
    transcript: string;
    waveform: number[];
  }) => void;
}

export const CallModal: React.FC<CallModalProps> = ({
  chat,
  initialMode,
  onClose,
  onLeaveAudioMessage,
}) => {
  const [seconds, setSeconds] = useState(0);
  const [muted, setMuted] = useState(false);
  const [videoOn, setVideoOn] = useState(initialMode === 'video');
  const [screenShare, setScreenShare] = useState(false);
  const [mediaStatus, setMediaStatus] = useState('');
  const [recordingVoicemail, setRecordingVoicemail] = useState(false);
  const [voicemailSec, setVoicemailSec] = useState(0);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const userStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    const id = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!recordingVoicemail) return;
    const id = window.setInterval(() => setVoicemailSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [recordingVoicemail]);

  // Real Microphone & Camera via getUserMedia
  useEffect(() => {
    let cancelled = false;

    const startMedia = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaStatus('Kamera/Mikrofon wird von diesem Browser nicht unterstützt.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: videoOn,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        userStreamRef.current?.getTracks().forEach((t) => t.stop());
        userStreamRef.current = stream;
        stream.getAudioTracks().forEach((t) => {
          t.enabled = !muted;
        });
        if (localVideoRef.current && videoOn) {
          localVideoRef.current.srcObject = stream;
        }
        setMediaStatus('');
      } catch {
        setMediaStatus('Kamera- oder Mikrofonzugriff wurde nicht erlaubt.');
      }
    };

    startMedia();

    return () => {
      cancelled = true;
    };
  }, [videoOn]);

  useEffect(() => {
    userStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !muted;
    });
  }, [muted]);

  // Cleanup all streams on unmount
  useEffect(() => {
    return () => {
      userStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const handleToggleScreenShare = async () => {
    if (screenShare) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      setScreenShare(false);
      return;
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      setMediaStatus('Bildschirmfreigabe wird von diesem Browser nicht unterstützt.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      screenStreamRef.current = stream;
      setScreenShare(true);
      setMediaStatus('');
      if (screenVideoRef.current) {
        screenVideoRef.current.srcObject = stream;
      }
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        setScreenShare(false);
        screenStreamRef.current = null;
      });
    } catch {
      setMediaStatus('Bildschirmfreigabe abgebrochen.');
    }
  };

  useEffect(() => {
    if (screenShare && screenVideoRef.current && screenStreamRef.current) {
      screenVideoRef.current.srcObject = screenStreamRef.current;
    }
  }, [screenShare]);

  const handleVoicemailAction = async () => {
    if (!recordingVoicemail) {
      try {
        const audioStream =
          userStreamRef.current && userStreamRef.current.getAudioTracks().length > 0
            ? new MediaStream(userStreamRef.current.getAudioTracks())
            : await navigator.mediaDevices.getUserMedia({ audio: true });

        const recorder = new MediaRecorder(audioStream);
        chunksRef.current = [];
        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunksRef.current.push(ev.data);
        };
        recorder.start();
        recorderRef.current = recorder;
        setVoicemailSec(0);
        setRecordingVoicemail(true);
      } catch {
        setMediaStatus('Für eine Audio-Nachricht wird Mikrofonzugriff benötigt.');
      }
    } else {
      const recorder = recorderRef.current;
      const duration = Math.max(1, voicemailSec);
      setRecordingVoicemail(false);
      if (!recorder) return;

      recorder.onstop = async () => {
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const reader = new FileReader();
        reader.onloadend = async () => {
          const dataUrl = typeof reader.result === 'string' ? reader.result : '';
          const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
          let transcript = 'Sprachnachricht nach Anruf';
          if (base64) {
            try {
              const res = await fetch('/api/yaki/transcribe', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ audioBase64: base64, mimeType }),
              });
              const d = (await res.json().catch(() => ({}))) as { transcript?: string };
              if (d.transcript) transcript = d.transcript;
            } catch {
              // Keep basic fallback label if transcription fails
            }
          }
          onLeaveAudioMessage({
            durationSec: duration,
            audioUrl: dataUrl || undefined,
            transcript,
            waveform: Array.from({ length: 16 }, () => Math.floor(30 + Math.random() * 60)),
          });
          onClose();
        };
        reader.readAsDataURL(blob);
      };
      recorder.stop();
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#070910]/95 backdrop-blur-lg flex flex-col items-center justify-between p-6 text-white">
      <div className="text-center mt-4">
        <p className="text-xs text-[#8B9BFF] font-medium mb-1">
          {`Verbunden · ${formatVoiceDuration(seconds)}`}
        </p>
        <h3 className="font-display text-2xl font-bold">{chat.name}</h3>
        {mediaStatus && <p className="text-xs text-amber-300 mt-1">{mediaStatus}</p>}
      </div>

      {/* Center Stage */}
      <div className="w-full max-w-lg flex flex-col items-center gap-4">
        {videoOn ? (
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className="w-64 h-48 sm:w-80 sm:h-56 rounded-3xl object-cover border-2 border-[#8B9BFF]/50 bg-black shadow-2xl"
          />
        ) : (
          <div
            className="w-32 h-32 rounded-full flex items-center justify-center text-4xl font-bold shadow-2xl border-2 border-[#8B9BFF]/40 relative"
            style={{ backgroundColor: chat.avatarColor }}
          >
            {chat.initials}
          </div>
        )}

        {screenShare && (
          <div className="w-full rounded-2xl overflow-hidden bg-[#131726] border border-[#8B9BFF]/40">
            <video
              ref={screenVideoRef}
              autoPlay
              playsInline
              className="w-full max-h-44 object-contain bg-black"
            />
            <p className="py-1.5 text-center text-xs text-slate-300">
              Bildschirmfreigabe aktiv
            </p>
          </div>
        )}
      </div>

      {/* Call Controls */}
      <div className="w-full max-w-md space-y-4 mb-4">
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className={`w-13 h-13 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              muted ? 'bg-white text-slate-900' : 'bg-[#131726] border border-white/15 text-white'
            }`}
            title={muted ? 'Mikrofon einschalten' : 'Stummschalten'}
          >
            {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={() => setVideoOn((v) => !v)}
            className={`w-13 h-13 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              videoOn ? 'bg-[#6366F1] text-white' : 'bg-[#131726] border border-white/15 text-white'
            }`}
            title="Kamera umschalten"
          >
            {videoOn ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={handleToggleScreenShare}
            className={`w-13 h-13 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              screenShare
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-[#131726] border border-white/15 text-white'
            }`}
            title="Bildschirm freigeben"
          >
            <MonitorUp className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="w-13 h-13 rounded-full bg-rose-500 hover:bg-rose-600 text-white flex items-center justify-center cursor-pointer shadow-lg shadow-rose-500/30"
            title="Anruf beenden"
          >
            <PhoneOff className="w-5 h-5" />
          </button>
        </div>

        <button
          type="button"
          onClick={handleVoicemailAction}
          className={`w-full py-3 rounded-full border text-xs font-medium cursor-pointer transition-colors ${
            recordingVoicemail
              ? 'bg-rose-500/20 border-rose-400 text-rose-200'
              : 'bg-[#131726] hover:bg-[#1B2136] border-white/12 text-[#FBBF24]'
          }`}
        >
          {recordingVoicemail
            ? `Aufnahme läuft (${formatVoiceDuration(voicemailSec)}) – Tippen zum Senden`
            : 'Nicht erreicht? Audio-Nachricht hinterlassen'}
        </button>
      </div>
    </div>
  );
};

// 3. NEW CHAT / GROUP MODAL
interface NewChatModalProps {
  onClose: () => void;
  onCreateChat: (params: {
    name: string;
    isGroup: boolean;
    isChannel: boolean;
    folder: FolderName;
    participants: string[];
  }) => void;
}

export const NewChatModal: React.FC<NewChatModalProps> = ({ onClose, onCreateChat }) => {
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'chat' | 'group' | 'channel'>('chat');
  const [folder, setFolder] = useState<FolderName>('Privat');
  const [membersText, setMembersText] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const extraMembers =
      mode === 'group'
        ? membersText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [trimmed];
    onCreateChat({
      name: trimmed,
      isGroup: mode === 'group',
      isChannel: mode === 'channel',
      folder: mode === 'channel' ? 'Kanäle' : folder,
      participants: ['Ich', ...extraMembers],
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#131726] border border-white/12 rounded-3xl p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-display font-bold text-lg text-white">
            Neuer Chat oder Gruppe
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'chat', label: 'Einzelchat', icon: UserPlus },
                { id: 'group', label: 'Gruppe', icon: Users },
                { id: 'channel', label: 'Kanal', icon: Radio },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setMode(id)}
                className={`py-2.5 px-2 rounded-xl border text-xs font-medium flex flex-col items-center gap-1 cursor-pointer ${
                  mode === id
                    ? 'bg-[#6366F1]/25 border-[#8B9BFF] text-white'
                    : 'bg-[#0B0E17] border-white/10 text-slate-400'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1.5">
              {mode === 'chat' ? 'Kontaktname' : mode === 'group' ? 'Gruppenname' : 'Kanalname'}
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                mode === 'chat'
                  ? 'Name des Kontakts'
                  : mode === 'group'
                  ? 'Name der Gruppe'
                  : 'Name des Kanals'
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-[#8B9BFF]"
              required
              autoFocus
            />
          </div>

          {mode === 'group' && (
            <div>
              <label className="block text-xs text-slate-300 mb-1.5">
                Mitglieder (mit Komma getrennt)
              </label>
              <input
                type="text"
                value={membersText}
                onChange={(e) => setMembersText(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-[#8B9BFF]"
              />
            </div>
          )}

          {mode !== 'channel' && (
            <div>
              <label className="block text-xs text-slate-300 mb-1.5">Ordner</label>
              <select
                value={folder}
                onChange={(e) => setFolder(e.target.value as FolderName)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none"
              >
                <option value="Privat">Privat</option>
                <option value="Arbeit">Arbeit</option>
                <option value="Familie">Familie</option>
              </select>
            </div>
          )}

          <button
            type="submit"
            className="w-full py-2.5 rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] text-white font-semibold text-sm cursor-pointer"
          >
            Erstellen
          </button>
        </form>
      </div>
    </div>
  );
};

// 4. QR CODE MODAL
interface QRCodeModalProps {
  profile: UserProfile;
  onClose: () => void;
}

export const QRCodeModal: React.FC<QRCodeModalProps> = ({
  profile,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [sendingInvite, setSendingInvite] = useState(false);
  const [inviteFeedback, setInviteFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://staryak.chat';
  const inviteLink = `${origin}/?invite=${encodeURIComponent(profile.name || 'StarYak')}`;

  const handleSendEmailInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inviteEmail.trim();
    if (!trimmed || sendingInvite) return;
    setSendingInvite(true);
    setInviteFeedback(null);
    const subject = `${profile.name || 'Jemand'} lädt dich zu StarYak Chat ein`;
    const bodyText = `${profile.name || 'Jemand'} möchte direkt mit dir auf StarYak Chat schreiben.\n\nChat öffnen: ${inviteLink}`;
    try {
      await queueFirebaseTriggerEmail({
        toEmail: trimmed,
        subject,
        bodyText,
        senderName: profile.name || 'StarYak Nutzer',
        replyTo: profile.contact.includes('@') ? profile.contact : undefined,
        inviteUrl: inviteLink,
      });
      setInviteFeedback({
        ok: true,
        msg: `Einladung an ${trimmed} wurde zum Versand vorgemerkt.`,
      });
      setInviteEmail('');
    } catch (err) {
      setInviteFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'Einladung konnte nicht gespeichert werden.',
      });
    } finally {
      setSendingInvite(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-[#131726] border border-white/12 rounded-3xl p-6 shadow-2xl text-center">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-display font-bold text-lg text-white flex items-center gap-2">
            <QrCode className="w-5 h-5 text-[#8B9BFF]" />
            <span>Mein StarYak-QR</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clean crisp SVG QR visual */}
        <div className="mx-auto w-44 h-44 rounded-2xl bg-white p-3.5 mb-3 flex items-center justify-center">
          <svg viewBox="0 0 100 100" className="w-full h-full">
            <rect width="100" height="100" fill="#ffffff" />
            <rect x="6" y="6" width="24" height="24" rx="4" fill="#0B0E17" />
            <rect x="11" y="11" width="14" height="14" rx="2" fill="#ffffff" />
            <rect x="15" y="15" width="6" height="6" fill="#6366F1" />

            <rect x="70" y="6" width="24" height="24" rx="4" fill="#0B0E17" />
            <rect x="75" y="11" width="14" height="14" rx="2" fill="#ffffff" />
            <rect x="79" y="15" width="6" height="6" fill="#6366F1" />

            <rect x="6" y="70" width="24" height="24" rx="4" fill="#0B0E17" />
            <rect x="11" y="75" width="14" height="14" rx="2" fill="#ffffff" />
            <rect x="15" y="79" width="6" height="6" fill="#6366F1" />

            <path
              d="M36 8h6v6h-6zm12 0h10v6H48zm-12 12h12v6H36zm18 0h6v6h-6zM8 38h10v6H8zm16 0h12v6H24zm20 0h14v6H44zm22 0h12v6H66zm18 0h10v6H84zM12 50h14v6H12zm22 0h10v6H34zm18 0h12v6H52zm18 0h14v6H70zM38 64h8v6h-8zm16 0h12v6H54zm20 0h10v6H74zM38 78h14v6H38zm22 0h10v6H60zm18 0h14v6H78zM44 88h18v6H44zm28 0h12v6H72z"
              fill="#0B0E17"
            />
          </svg>
        </div>

        <p className="text-sm font-semibold text-white">{profile.name}</p>
        {profile.username && (
          <p className="text-xs text-[#8B9BFF] font-medium">@{profile.username}</p>
        )}
        <p className="text-xs text-slate-400 mb-3 mt-0.5">{profile.contact}</p>

        <div className="space-y-3 text-left">
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(inviteLink).catch(() => {});
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            }}
            className="w-full py-2.5 rounded-full bg-[#0B0E17] border border-white/12 text-xs text-slate-200 flex items-center justify-center gap-2 hover:border-[#8B9BFF] cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 text-emerald-400" />
                <span>Einladungslink kopiert</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 text-[#8B9BFF]" />
                <span>Einladungslink kopieren</span>
              </>
            )}
          </button>

          <form
            onSubmit={handleSendEmailInvite}
            className="pt-3 border-t border-white/10 space-y-2"
          >
            <label className="text-[11px] font-medium text-slate-300 flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-[#FBBF24]" />
              <span>Freund per E-Mail einladen</span>
            </label>
            <div className="flex gap-1.5">
              <input
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="freund@domain.de"
                className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#0B0E17] border border-white/12 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#8B9BFF]"
                required
              />
              <button
                type="submit"
                disabled={sendingInvite}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#6366F1] to-[#A855F7] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sendingInvite ? '…' : 'Senden'}</span>
              </button>
            </div>
            {inviteEmail.trim().includes('@') && (
              <a
                href={buildMailtoHref(
                  inviteEmail.trim(),
                  `${profile.name || 'Jemand'} lädt dich zu StarYak Chat ein`,
                  `Hallo,\n\nich möchte mit dir auf StarYak Chat schreiben:\n${inviteLink}`
                )}
                className="inline-block text-[11px] text-[#8B9BFF] hover:underline"
              >
                Oder direkt in deiner Mail-App öffnen
              </a>
            )}
            {inviteFeedback && (
              <p
                className={`text-[11px] ${
                  inviteFeedback.ok ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {inviteFeedback.msg}
              </p>
            )}
          </form>
        </div>
      </div>
    </div>
  );
};

// 5. SETTINGS & ENCRYPTED BACKUP MODAL
interface SettingsModalProps {
  store: StarYakStore;
  cloudUser?: { uid: string; email?: string | null; displayName?: string | null } | null;
  onSignOut?: () => Promise<void>;
  onClose: () => void;
  onUpdateProfile: (updates: Partial<UserProfile>) => Promise<void> | void;
  onRestoreStore: (restored: StarYakStore) => void;
  onResetData: () => Promise<void> | void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  store,
  cloudUser,
  onSignOut,
  onClose,
  onUpdateProfile,
  onRestoreStore,
  onResetData,
}) => {
  const [name, setName] = useState(store.profile.name);
  const [username, setUsername] = useState(store.profile.username || '');
  const [pin, setPin] = useState(store.profile.secretPin);
  const [email, setEmail] = useState(cloudUser?.email || store.profile.contact || '');
  const [phone, setPhone] = useState('');
  const [mobile, setMobile] = useState('');
  const [company, setCompany] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [address, setAddress] = useState('');
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [freshdeskAvailable, setFreshdeskAvailable] = useState(
    () => !areFreshdeskFunctionsKnownUnavailable()
  );
  const [backupPass, setBackupPass] = useState('');
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [emailVerified, setEmailVerified] = useState<boolean>(false);
  const [checkingMailStatus, setCheckingMailStatus] = useState(false);
  const [sendingFirebaseMail, setSendingFirebaseMail] = useState(false);
  const importRef = useRef<HTMLInputElement | null>(null);

  const loadLiveFreshdeskProfile = async (explicit = false) => {
    if (!cloudUser) return;
    if (!explicit && areFreshdeskFunctionsKnownUnavailable()) {
      setFreshdeskAvailable(false);
      return;
    }
    if (explicit) {
      resetFreshdeskFunctionsAvailability();
    }
    setProfileLoading(true);
    try {
      const live = await fetchMyFreshdeskProfile();
      setFreshdeskAvailable(true);
      if (live.name) setName(live.name);
      if (live.email) setEmail(live.email);
      setPhone(live.phone || '');
      setMobile(live.mobile || '');
      setCompany(live.company || '');
      setJobTitle(live.jobTitle || '');
      setAddress(live.address || '');
    } catch (err) {
      if (isFunctionsUnavailableError(err)) {
        setFreshdeskAvailable(false);
        if (explicit) {
          setStatusMsg({
            ok: true,
            text: 'Live-Support-Sync ist noch nicht aktiv. Deine App-Stammdaten werden direkt in Firebase gespeichert.',
          });
        }
      } else {
        setStatusMsg({
          ok: false,
          text: err instanceof Error ? err.message : 'Stammdaten konnten nicht geladen werden.',
        });
      }
    } finally {
      setProfileLoading(false);
    }
  };

  const checkFirebaseMailStatus = async (showFeedback = false) => {
    if (!cloudUser) return;
    setCheckingMailStatus(true);
    try {
      const res = await reloadAndCheckEmailVerified();
      setEmailVerified(res.emailVerified);
      if (showFeedback) {
        setStatusMsg({
          ok: res.emailVerified,
          text: res.emailVerified
            ? 'Deine E-Mail-Adresse ist bestätigt.'
            : 'E-Mail noch nicht bestätigt. Bitte öffne den Link aus der Bestätigungs-Mail.',
        });
      }
    } catch {
      if (showFeedback) {
        setStatusMsg({ ok: false, text: 'E-Mail-Status konnte nicht geprüft werden.' });
      }
    } finally {
      setCheckingMailStatus(false);
    }
  };

  useEffect(() => {
    void checkFirebaseMailStatus(false);
    void loadLiveFreshdeskProfile();
  }, [cloudUser?.uid]);

  const handleSendFirebaseVerification = async () => {
    if (sendingFirebaseMail) return;
    setSendingFirebaseMail(true);
    setStatusMsg(null);
    try {
      await sendFirebaseVerificationEmail();
      setStatusMsg({
        ok: true,
        text: `Bestätigungs-E-Mail an ${cloudUser?.email || store.profile.contact} gesendet!`,
      });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Bestätigungs-E-Mail fehlgeschlagen.',
      });
    } finally {
      setSendingFirebaseMail(false);
    }
  };

  const handleSendFirebasePasswordReset = async () => {
    const target = cloudUser?.email || store.profile.contact;
    if (!target || sendingFirebaseMail) return;
    setSendingFirebaseMail(true);
    setStatusMsg(null);
    try {
      const sentTo = await sendFirebasePasswordReset(target);
      setStatusMsg({
        ok: true,
        text: `Passwort-Reset-E-Mail an ${sentTo} gesendet!`,
      });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Passwort-Reset-E-Mail fehlgeschlagen.',
      });
    } finally {
      setSendingFirebaseMail(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (profileSaving) return;
    const cleanedPin = pin.replace(/[^0-9]/g, '').slice(0, 4);
    const trimmedName = name.trim() || store.profile.name;
    const cleanHandle = username.trim().replace(/^@+/, '').toLowerCase();
    const trimmedEmail = email.trim().toLowerCase() || store.profile.contact;

    if (cleanedPin.length !== 4) {
      setStatusMsg({ ok: false, text: 'Die Geheim-PIN muss aus genau 4 Ziffern bestehen.' });
      return;
    }
    if (cleanHandle && !isValidUsernameFormat(cleanHandle)) {
      setStatusMsg({
        ok: false,
        text: 'Dein @benutzername muss 3–32 Zeichen lang sein (a-z, 0-9, _ oder .).',
      });
      return;
    }
    if (
      (store.profile.ageGroup === '13-15' || store.profile.ageGroup === 'under_16') &&
      store.profile.parentEmail &&
      trimmedEmail === store.profile.parentEmail.trim().toLowerCase()
    ) {
      setStatusMsg({
        ok: false,
        text: 'Deine E-Mail-Adresse darf nicht mit der Eltern-E-Mail identisch sein.',
      });
      return;
    }

    setProfileSaving(true);
    setStatusMsg(null);
    let syncedToFreshdesk = false;
    try {
      if (cloudUser && freshdeskAvailable) {
        try {
          const updated = await saveMyFreshdeskProfile({
            name: trimmedName,
            email: trimmedEmail,
            phone: phone.trim(),
            mobile: mobile.trim(),
            company: company.trim(),
            jobTitle: jobTitle.trim(),
            address: address.trim(),
          });
          syncedToFreshdesk = true;
          setName(updated.name || trimmedName);
          setEmail(updated.email || trimmedEmail);
          setPhone(updated.phone || '');
          setMobile(updated.mobile || '');
          setCompany(updated.company || '');
          setJobTitle(updated.jobTitle || '');
          setAddress(updated.address || '');
        } catch (fdErr) {
          if (isFunctionsUnavailableError(fdErr)) {
            setFreshdeskAvailable(false);
          } else {
            throw fdErr;
          }
        }
      }

      await onUpdateProfile({
        name: trimmedName,
        username: cleanHandle || store.profile.username,
        contact: trimmedEmail,
        avatarInitials: trimmedName
          .split(' ')
          .map((w) => w[0])
          .join('')
          .toUpperCase()
          .slice(0, 2),
        secretPin: cleanedPin,
      });

      setStatusMsg({
        ok: true,
        text: syncedToFreshdesk
          ? 'Profil & Support-Stammdaten gespeichert.'
          : cloudUser
          ? 'Profil in der Cloud gespeichert.'
          : 'Einstellungen lokal gespeichert.',
      });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Stammdaten konnten nicht gespeichert werden.',
      });
    } finally {
      setProfileSaving(false);
    }
  };

  const handleExport = async () => {
    try {
      const json = await exportEncryptedBackup(store, backupPass || 'staryak');
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `staryak-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setStatusMsg({ ok: true, text: 'Verschlüsseltes JSON-Backup heruntergeladen.' });
    } catch {
      setStatusMsg({ ok: false, text: 'Export fehlgeschlagen.' });
    }
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const text = String(reader.result || '');
        const restored = await importEncryptedBackup(text, backupPass || 'staryak');
        onRestoreStore(restored);
        setStatusMsg({ ok: true, text: 'Backup erfolgreich wiederhergestellt!' });
      } catch {
        setStatusMsg({ ok: false, text: 'Import fehlgeschlagen: Passwort oder Datei prüfen.' });
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-[#131726] border border-white/12 rounded-3xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto space-y-5">
        <div className="flex items-center justify-between">
          <h3 className="font-display font-bold text-lg text-white">
            Einstellungen &amp; Datensicherung
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Profile & Stammdaten (via getMyProfile / updateMyProfile) */}
        <form onSubmit={handleSaveProfile} className="space-y-3">
          {cloudUser && (
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>{profileLoading ? 'Lade Stammdaten…' : 'Stammdaten'}</span>
              <button
                type="button"
                disabled={profileLoading}
                onClick={() => void loadLiveFreshdeskProfile(true)}
                className="inline-flex items-center gap-1 text-[#8B9BFF] hover:underline cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${profileLoading ? 'animate-spin' : ''}`} />
                <span>Neu laden</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Profilname</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-[#8B9BFF]"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">@benutzername</label>
              <input
                type="text"
                value={username}
                onChange={(e) =>
                  setUsername(e.target.value.replace(/[^a-zA-Z0-9_.]/g, '').toLowerCase())
                }
                placeholder="benutzername"
                className="w-full px-3.5 py-2 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-[#8B9BFF]"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Geheim-PIN (4 Ziffern)
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, ''))}
                className="w-full px-3.5 py-2 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white font-mono tracking-widest focus:outline-none focus:border-[#8B9BFF]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">E-Mail</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@domain.de"
                className="w-full px-3.5 py-2 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-[#8B9BFF]"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Telefon</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+49 …"
                className="w-full px-3.5 py-2 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-[#8B9BFF]"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Mobil</label>
              <input
                type="tel"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                placeholder="+49 170 …"
                className="w-full px-3.5 py-2 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-[#8B9BFF]"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Unternehmen</label>
              <input
                type="text"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="Firma / Organisation"
                className="w-full px-3.5 py-2 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-[#8B9BFF]"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Position</label>
              <input
                type="text"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                placeholder="z. B. Projektleitung"
                className="w-full px-3.5 py-2 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-[#8B9BFF]"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Adresse</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Straße, PLZ Ort"
                className="w-full px-3.5 py-2 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-[#8B9BFF]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={profileSaving}
            className="px-5 py-2 rounded-full bg-[#6366F1] hover:bg-[#5254e0] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
          >
            {profileSaving ? 'Speichert…' : 'Profil & Stammdaten speichern'}
          </button>
        </form>

        {/* Gaming-Modus Toggle / Jugendschutz */}
        {store.profile.ageGroup === '13-15' || store.profile.ageGroup === 'under_16' ? (
          <div className="p-4 rounded-2xl bg-emerald-500/8 border border-emerald-400/25 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Jugendschutz (13–15 Jahre) aktiv</span>
              </p>
              <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                Schutz-Voreinstellungen aktiv: Profil privat, keine Direktnachrichten von
                Unbekannten, Meldefunktion aktiv. Der Gaming-Modus ist erst ab 16 Jahren verfügbar.
              </p>
            </div>
          </div>
        ) : (
          <div className="p-4 rounded-2xl bg-[#0B0E17] border border-white/10 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white flex items-center gap-2">
                <Gamepad2 className="w-4 h-4 text-[#8B9BFF] shrink-0" />
                <span>Gaming-Modus</span>
              </p>
              <p className="text-xs text-slate-400 mt-0.5">
                Ab 16 Jahren: Server, Rollen &amp; Sprachräume zusätzlich zum Privat-Bereich.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(store.profile.gamingMode)}
              onClick={() =>
                onUpdateProfile({
                  gamingMode: !store.profile.gamingMode,
                  gamingModeOnboardingDone: true,
                })
              }
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                store.profile.gamingMode
                  ? 'bg-gradient-to-r from-[#6366F1] to-[#A855F7] border-[#8B9BFF]'
                  : 'bg-[#131726] border-white/15'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  store.profile.gamingMode ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        )}

        {/* Cloud Database Sync */}
        <div className="p-4 rounded-2xl bg-[#0B0E17] border border-white/10 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-white flex items-center gap-2">
              <Cloud className="w-4 h-4 text-[#8B9BFF]" />
              <span>Cloud-Synchronisierung</span>
            </p>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                cloudUser
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                  : 'bg-slate-500/15 text-slate-300 border border-white/10'
              }`}
            >
              {cloudUser ? 'Verbunden' : 'Lokal'}
            </span>
          </div>
          {cloudUser ? (
            <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
              <span className="truncate">
                Angemeldet als{' '}
                <strong>
                  {store.profile.username ? `@${store.profile.username} · ` : ''}
                  {cloudUser.email || cloudUser.uid}
                </strong>
              </span>
              {onSignOut && (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/8 hover:bg-white/15 text-slate-200 cursor-pointer shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Abmelden</span>
                </button>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              Derzeit nur lokal gespeichert. Melde dich mit E-Mail oder @benutzername an, um deine Chats automatisch zu sichern.
            </p>
          )}
        </div>

        {/* Email Verification & Security */}
        <div className="p-4 rounded-2xl bg-[#0B0E17] border border-white/10 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-white flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#FBBF24]" />
              <span>E-Mail &amp; Kontosicherheit</span>
            </p>
            <div className="flex items-center gap-2">
              {cloudUser && (
                <button
                  type="button"
                  disabled={checkingMailStatus}
                  onClick={() => checkFirebaseMailStatus(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#131726] border border-white/12 hover:border-[#8B9BFF] text-[11px] text-slate-200 cursor-pointer disabled:opacity-50"
                  title="Verifizierungsstatus neu laden"
                >
                  <RefreshCw
                    className={`w-3 h-3 text-[#8B9BFF] ${checkingMailStatus ? 'animate-spin' : ''}`}
                  />
                  <span>Status prüfen</span>
                </button>
              )}
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                  !cloudUser
                    ? 'bg-slate-500/15 text-slate-300 border border-white/10'
                    : emailVerified
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                    : 'bg-amber-500/15 text-amber-300 border border-amber-400/30'
                }`}
              >
                {!cloudUser ? 'Nicht angemeldet' : emailVerified ? 'Bestätigt' : 'Unbestätigt'}
              </span>
            </div>
          </div>

          <p className="text-xs text-slate-400">
            E-Mail:{' '}
            <span className="text-slate-200">
              {cloudUser?.email || store.profile.contact || 'Keine hinterlegt'}
            </span>
          </p>

          {cloudUser && (
            <div className="flex flex-wrap gap-2 pt-0.5">
              {!emailVerified && (
                <button
                  type="button"
                  disabled={sendingFirebaseMail}
                  onClick={handleSendFirebaseVerification}
                  className="px-3.5 py-2 rounded-xl bg-[#131726] border border-white/12 hover:border-[#FBBF24] disabled:opacity-50 text-xs text-white font-medium cursor-pointer"
                >
                  {sendingFirebaseMail ? 'Sendet…' : 'Bestätigungs-E-Mail senden'}
                </button>
              )}
              <button
                type="button"
                disabled={sendingFirebaseMail}
                onClick={handleSendFirebasePasswordReset}
                className="px-3.5 py-2 rounded-xl bg-[#131726] border border-white/12 hover:border-[#8B9BFF] disabled:opacity-50 text-xs text-white font-medium cursor-pointer"
              >
                Passwort-Reset-E-Mail senden
              </button>
            </div>
          )}
        </div>

        {/* Encrypted JSON Backup */}
        <div className="p-4 rounded-2xl bg-[#0B0E17] border border-white/10 space-y-3">
          <div>
            <p className="text-sm font-semibold text-white">
              Verschlüsseltes JSON-Backup (AES-256)
            </p>
            <p className="text-xs text-slate-400">
              Alle Chats, Sternzettel und Ausgaben sicher exportieren oder wiederherstellen.
            </p>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">
              Backup-Passwort
            </label>
            <input
              type="password"
              value={backupPass}
              onChange={(e) => setBackupPass(e.target.value)}
              placeholder="Passwort für Ver-/Entschlüsselung eingeben"
              className="w-full px-3.5 py-2 rounded-xl bg-[#131726] border border-white/12 text-sm text-white placeholder:text-slate-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleExport}
              className="flex-1 min-w-[150px] py-2.5 px-4 rounded-full bg-[#131726] border border-white/12 hover:border-[#8B9BFF] text-xs font-medium text-white flex items-center justify-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4 text-[#8B9BFF]" />
              <span>Exportieren</span>
            </button>

            <input
              ref={importRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImport}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => importRef.current?.click()}
              className="flex-1 min-w-[150px] py-2.5 px-4 rounded-full bg-[#131726] border border-white/12 hover:border-[#FBBF24] text-xs font-medium text-white flex items-center justify-center gap-2 cursor-pointer"
            >
              <Upload className="w-4 h-4 text-[#FBBF24]" />
              <span>Importieren</span>
            </button>
          </div>
        </div>

        {statusMsg && (
          <p
            className={`text-xs font-medium ${
              statusMsg.ok ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {statusMsg.text}
          </p>
        )}

        <div className="pt-2 border-t border-white/8 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              void onResetData();
            }}
            className="text-xs text-rose-400 hover:underline cursor-pointer"
          >
            Lokale Daten zurücksetzen
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full bg-white/10 text-xs text-white hover:bg-white/15 cursor-pointer"
          >
            Schließen
          </button>
        </div>
      </div>
    </div>
  );
};

// 6. RECHTLICHES MODAL (Impressum · Datenschutz · AGB)
export type LegalTab = 'impressum' | 'datenschutz' | 'agb';

interface LegalModalProps {
  initialTab?: LegalTab;
  onClose: () => void;
}

export const LegalModal: React.FC<LegalModalProps> = ({
  initialTab = 'impressum',
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<LegalTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[#131726] border border-white/12 rounded-3xl p-6 shadow-2xl max-h-[88vh] overflow-y-auto space-y-4 text-left"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
          <h3 className="font-display font-bold text-lg text-white flex items-center gap-2">
            <Scale className="w-5 h-5 text-[#8B9BFF] shrink-0" />
            <span>
              {activeTab === 'impressum'
                ? 'Impressum – Angaben gemäß § 5 DDG'
                : activeTab === 'datenschutz'
                ? 'Datenschutzerklärung (Stand: Dezember 2026)'
                : 'Allgemeine Geschäftsbedingungen (Stand: Dezember 2026)'}
            </span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Rechtliche Hinweise schließen"
            className="p-1.5 rounded-full hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-3 gap-2 p-1 rounded-2xl bg-[#0B0E17] border border-white/10">
          {(
            [
              { id: 'impressum', label: 'Impressum', icon: Scale },
              { id: 'datenschutz', label: 'Datenschutz', icon: Shield },
              { id: 'agb', label: 'AGB', icon: FileText },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === id
                  ? 'bg-gradient-to-r from-[#6366F1] to-[#A855F7] text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {activeTab === 'impressum' && (
          <div className="space-y-4 text-sm text-slate-300 leading-relaxed">
            <section className="p-3.5 rounded-2xl bg-[#0B0E17] border border-white/8 space-y-1">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#FBBF24]">
                Anbieter
              </h4>
              <p className="text-white font-medium">
                StarYak Studios Entwicklungen – Apps, Software &amp; Mehr
              </p>
              <p>Projektinhaber: Alessio Leone</p>
              <p>Watzmannstr. 20</p>
              <p>90471 Nürnberg</p>
              <p>Deutschland</p>
            </section>

            <section className="p-3.5 rounded-2xl bg-[#0B0E17] border border-white/8 space-y-1">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#FBBF24]">
                Kontakt
              </h4>
              <p>
                E-Mail:{' '}
                <a
                  href="mailto:support@sseasum.eu"
                  className="text-[#8B9BFF] hover:underline"
                >
                  support@sseasum.eu
                </a>
              </p>
              <p>
                Telefon:{' '}
                <a
                  href="tel:+4922194899503"
                  className="text-[#8B9BFF] hover:underline"
                >
                  0221 94899503
                </a>
              </p>
              <p>
                Website:{' '}
                <a
                  href="https://www.sseasum.eu"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#8B9BFF] hover:underline"
                >
                  www.sseasum.eu
                </a>
              </p>
            </section>

            <section className="space-y-1">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#8B9BFF]">
                Haftung für Inhalte
              </h4>
              <p className="text-xs text-slate-300 leading-relaxed">
                Als Diensteanbieter sind wir für eigene Inhalte auf diesen Seiten nach den
                allgemeinen Gesetzen verantwortlich. Wir sind jedoch nicht verpflichtet,
                übermittelte oder gespeicherte fremde Informationen zu überwachen oder nach
                Umständen zu forschen, die auf eine rechtswidrige Tätigkeit hinweisen.
                Verpflichtungen zur Entfernung oder Sperrung der Nutzung von Informationen nach
                den allgemeinen Gesetzen bleiben hiervon unberührt.
              </p>
            </section>

            <section className="space-y-1">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#8B9BFF]">
                Verbraucherstreitbeilegung
              </h4>
              <p className="text-xs text-slate-300 leading-relaxed">
                Wir sind nicht bereit oder verpflichtet, an Streitbeilegungsverfahren vor einer
                Verbraucherschlichtungsstelle teilzunehmen.
              </p>
            </section>

            <section className="space-y-1">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#8B9BFF]">
                Haftung für Links
              </h4>
              <p className="text-xs text-slate-300 leading-relaxed">
                Für die Inhalte externer Links ist ausschließlich der jeweilige Anbieter oder
                Betreiber verantwortlich. Zum Zeitpunkt der Verlinkung waren keine
                rechtswidrigen Inhalte erkennbar.
              </p>
            </section>
          </div>
        )}

        {activeTab === 'datenschutz' && (
          <div className="space-y-3.5 text-xs text-slate-300 leading-relaxed">
            <section className="p-3.5 rounded-2xl bg-[#0B0E17] border border-white/8 space-y-1">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#FBBF24]">
                1. Verantwortlicher (Stand: Dezember 2026)
              </h4>
              <p className="text-white font-medium">
                StarYak Studios Entwicklungen – Apps, Software &amp; Mehr
              </p>
              <p>Projektinhaber: Alessio Leone, Watzmannstr. 20, 90471 Nürnberg</p>
              <p>E-Mail: support@sseasum.eu · Telefon: 0221 94899503</p>
            </section>

            <section className="p-3.5 rounded-2xl bg-[#0B0E17] border border-white/8 space-y-1.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#8B9BFF]">
                2. Altersprüfung &amp; Eltern-Bestätigung unter 16 (Art. 8 DSGVO)
              </h4>
              <p>
                Bei der Registrierung erheben wir dein Geburtsdatum sowie einen verbindlichen
                Bestätigungshaken zur Altersangabe. Nutzerinnen und Nutzer ab 16 Jahren erhalten
                direkten Zugang zu StarYak Chat. Für Personen unter 16 Jahren ist zwingend die
                Zustimmung eines Elternteils bzw. Erziehungsberechtigten über eine gültige
                Eltern-E-Mail-Adresse (ohne Wegwerf-Domains) per Bestätigungshaken und{' '}
                <strong className="text-white">6-stelligem Einmal-Code (OTP)</strong> erforderlich;
                bis zur Eingabe des gültigen Codes bleibt der Chat-Zugang gesperrt.
              </p>
              <p>
                Nach erfolgreicher Eltern-Bestätigung per 6-stelligem Code werden automatisch
                strenge Jugendschutz-Voreinstellungen (privates Profil, eingeschränkte
                Sichtbarkeit, kein Gaming-Modus) aktiviert und eine Bestätigungs-ID sowie der
                Zeitstempel gespeichert. Bei falschen Altersangaben behalten wir uns die sofortige
                Sperrung und vollständige Kontolöschung vor. Widerspruch oder Missbrauchsmeldung
                jederzeit an support@sseasum.eu.
              </p>
            </section>

            <section className="p-3.5 rounded-2xl bg-[#0B0E17] border border-white/8 space-y-1.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#8B9BFF]">
                3. Serverstandort &amp; Datenübermittlung (Google Firebase – London)
              </h4>
              <p>
                Für Authentifizierung, Cloud-Datenbank und Backend-Funktionen nutzen wir{' '}
                <strong className="text-white">
                  Google Firebase in der Region London (Vereinigtes Königreich)
                </strong>
                . Die Datenverarbeitung im Vereinigten Königreich stützt sich auf den{' '}
                <strong className="text-white">
                  Angemessenheitsbeschluss der Europäischen Kommission gemäß Art. 45 DSGVO
                </strong>
                . Soweit konzernweite Verarbeitungen durch Google LLC (USA) erfolgen, sind diese
                zusätzlich durch das{' '}
                <strong className="text-white">EU-US Data Privacy Framework (DPF)</strong> sowie{' '}
                <strong className="text-white">Standardvertragsklauseln (SCC)</strong>{' '}
                abgesichert.
              </p>
            </section>

            <section className="p-3.5 rounded-2xl bg-[#0B0E17] border border-white/8 space-y-1.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#8B9BFF]">
                4. Eingesetzte Dienste &amp; Empfänger
              </h4>
              <ul className="list-disc list-inside space-y-1.5">
                <li>
                  <strong className="text-white">Vercel:</strong> Bereitstellung und Hosting der
                  Web-Anwendung, Serverless-API-Endpunkte sowie Edge-Auslieferung.
                </li>
                <li>
                  <strong className="text-white">Firebase (Google) &amp; Trigger Email:</strong> Kontoführung,
                  E-Mail-Bestätigung, Passwort-Reset, Eltern-Bestätigungslinks sowie Datenspeicherung in Firebase.
                </li>
                <li>
                  <strong className="text-white">Cloudflare:</strong> DNS-Verwaltung, Content
                  Delivery Network (CDN), DDoS-Schutz und Transportverschlüsselung.
                </li>
                <li>
                  <strong className="text-white">Lark Mail:</strong> Betrieb und Zustellung
                  geschäftlicher und administrativer E-Mail-Kommunikation.
                </li>
                <li>
                  <strong className="text-white">Freshdesk:</strong> Bearbeitung von
                  Support-Anfragen, Ticket-Verlauf sowie Kontakt- und Stammdatenabgleich im
                  Support-Chat.
                </li>
                <li>
                  <strong className="text-white">anny AI:</strong> Bereitstellung der optionalen
                  KI-Assistenz (Yaki) für Text-, Zusammenfassungs- und Sprachfunktionen.
                </li>
              </ul>
            </section>

            <section className="p-3.5 rounded-2xl bg-[#0B0E17] border border-white/8 space-y-1.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#8B9BFF]">
                5. Deine Rechte
              </h4>
              <p>
                Du hast jederzeit das Recht auf Auskunft (Art. 15 DSGVO), Berichtigung (Art. 16
                DSGVO), Löschung (Art. 17 DSGVO), Einschränkung der Verarbeitung (Art. 18 DSGVO),
                Datenübertragbarkeit (Art. 20 DSGVO), Widerspruch (Art. 21 DSGVO) sowie Beschwerde
                bei einer Datenschutzaufsichtsbehörde. Kontakt: support@sseasum.eu.
              </p>
            </section>
          </div>
        )}

        {activeTab === 'agb' && (
          <div className="space-y-3.5 text-xs text-slate-300 leading-relaxed">
            <section className="p-3.5 rounded-2xl bg-[#0B0E17] border border-white/8 space-y-1">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#FBBF24]">
                1. Geltungsbereich &amp; Anbieter (Stand: Dezember 2026)
              </h4>
              <p>
                Diese Allgemeinen Geschäftsbedingungen regeln die Nutzung von StarYak Chat
                (www.staryak.chat) durch Privatpersonen. Anbieter ist StarYak Studios Entwicklungen
                – Apps, Software &amp; Mehr, Projektinhaber: Alessio Leone, Watzmannstr. 20, 90471
                Nürnberg, Kontakt: support@sseasum.eu.
              </p>
            </section>

            <section className="p-3.5 rounded-2xl bg-[#0B0E17] border border-white/8 space-y-1.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#8B9BFF]">
                2. Altersregelung, Eltern-Bestätigung per OTP &amp; Kontolöschung
              </h4>
              <p>
                Nutzende ab 16 Jahren können StarYak Chat einschließlich des optionalen Gaming-Modus
                (Server, Rollen und Sprachräume) nach Setzen des Bestätigungshakens eigenständig
                nutzen. Für Nutzende unter 16 Jahren ist eine Eltern-Bestätigung über eine gültige
                Eltern-E-Mail (keine Wegwerf-Adresse) sowie die Bestätigung eines Elternteils
                über den per Firebase versendeten Bestätigungslink zwingend erforderlich. Solange diese Prüfung nicht abgeschlossen
                ist, bleibt der Chat-Zugang gesperrt. Bei Ablehnung oder nach 7 Tagen sowie bei falschen Altersangaben erfolgt die vollständige Kontolöschung.
              </p>
            </section>

            <section className="p-3.5 rounded-2xl bg-[#0B0E17] border border-white/8 space-y-1.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#8B9BFF]">
                3. Leistungsumfang &amp; Technische Dienste
              </h4>
              <p>
                StarYak Chat bietet Privat-Chats, Gruppen, Umfragen, Termine, die
                Kostenaufteilung „Wer schuldet wem?“, Sprachnachrichten, einen optionalen
                Gaming-Modus (ab 16 Jahren) sowie einen integrierten Support-Chat. Für Betrieb,
                Jugendschutz, E-Mail-Versand, Support und KI-Funktionen werden Google Firebase
                (Auth, Firestore &amp; Trigger Email), Cloudflare, Lark Mail, Freshdesk und Gemini AI
                eingesetzt.
              </p>
            </section>

            <section className="p-3.5 rounded-2xl bg-[#0B0E17] border border-white/8 space-y-1.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#8B9BFF]">
                4. Pflichten der Nutzenden &amp; Haftung
              </h4>
              <p>
                Nutzende verpflichten sich zu einem respektvollen Umgang und dazu, keine
                rechtswidrigen Inhalte zu verbreiten. Zugangsdaten sind geheim zu halten. Die
                Haftung des Anbieters für leichte Fahrlässigkeit ist – außer bei Verletzung von
                Leben, Körper, Gesundheit oder wesentlicher Vertragspflichten – ausgeschlossen.
              </p>
            </section>
          </div>
        )}

        <div className="pt-2 border-t border-white/8 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs text-white font-medium cursor-pointer"
          >
            Schließen
          </button>
        </div>
      </div>
    </div>
  );
};

interface ImpressumModalProps {
  onClose: () => void;
}

export const ImpressumModal: React.FC<ImpressumModalProps> = ({ onClose }) => (
  <LegalModal initialTab="impressum" onClose={onClose} />
);

// 6b. OPTIONAL GAMING-MODUS ONBOARDING MODAL (nach Login)
interface GamingOnboardingModalProps {
  onConfirm: (enableGamingMode: boolean) => void;
  onDecideLater: () => void;
}

export const GamingOnboardingModal: React.FC<GamingOnboardingModalProps> = ({
  onConfirm,
  onDecideLater,
}) => {
  const [selected, setSelected] = useState<'private' | 'gaming'>('private');

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#131726] border border-white/12 rounded-3xl p-6 shadow-2xl space-y-5 text-left">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FBBF24] mb-1.5">
            <Gamepad2 className="w-4 h-4" />
            <span>Willkommen bei StarYak Chat</span>
          </span>
          <h3 className="font-display text-xl font-bold text-white">
            Wie möchtest du StarYak nutzen?
          </h3>
          <p className="text-xs text-slate-400 mt-1 leading-relaxed">
            Du kannst deine Auswahl jederzeit später in den Einstellungen anpassen.
          </p>
        </div>

        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => setSelected('private')}
            className={`w-full p-4 rounded-2xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
              selected === 'private'
                ? 'bg-[#6366F1]/18 border-[#8B9BFF] shadow-lg shadow-indigo-500/10'
                : 'bg-[#0B0E17] border-white/10 hover:border-white/25'
            }`}
          >
            <div
              className={`w-5 h-5 rounded-full border mt-0.5 flex items-center justify-center shrink-0 ${
                selected === 'private'
                  ? 'border-[#8B9BFF] bg-[#6366F1]'
                  : 'border-white/30'
              }`}
            >
              {selected === 'private' && <Check className="w-3 h-3 text-white" />}
            </div>
            <div>
              <p className="text-sm font-semibold text-white">Privat</p>
              <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                Privat-Chats, Gruppen, Umfragen, Termine, Ausgaben &amp; Sprachnachrichten.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSelected('gaming')}
            className={`w-full p-4 rounded-2xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
              selected === 'gaming'
                ? 'bg-[#6366F1]/18 border-[#8B9BFF] shadow-lg shadow-indigo-500/10'
                : 'bg-[#0B0E17] border-white/10 hover:border-white/25'
            }`}
          >
            <div
              className={`w-5 h-5 rounded-full border mt-0.5 flex items-center justify-center shrink-0 ${
                selected === 'gaming'
                  ? 'border-[#8B9BFF] bg-[#6366F1]'
                  : 'border-white/30'
              }`}
            >
              {selected === 'gaming' && <Check className="w-3 h-3 text-white" />}
            </div>
            <div>
              <p className="text-sm font-semibold text-white">
                Privat + Gaming-Modus{' '}
                <span className="text-[#FBBF24] font-medium">
                  (ab 16 Jahren: Server, Rollen &amp; Sprachräume)
                </span>
              </p>
              <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                Alle Privat-Funktionen plus zusätzliche Bereiche für Gaming-Server, Rollen und Sprachräume.
              </p>
            </div>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => onConfirm(selected === 'gaming')}
            className="flex-1 min-h-[44px] px-5 py-2.5 rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] text-white text-sm font-semibold hover:brightness-110 transition-all cursor-pointer"
          >
            Auswahl speichern
          </button>
          <button
            type="button"
            onClick={onDecideLater}
            className="min-h-[44px] px-5 py-2.5 rounded-full bg-[#0B0E17] border border-white/12 text-slate-200 hover:border-white/25 text-sm font-medium transition-colors cursor-pointer"
          >
            Später entscheiden
          </button>
        </div>
      </div>
    </div>
  );
};

// 7. SUPPORT & SICHERHEIT MODAL
interface SupportSecurityModalProps {
  onClose: () => void;
  isLoggedIn?: boolean;
  userEmail?: string;
  username?: string;
  ghostMode?: boolean;
  onToggleGhostMode?: () => void;
  onOpenSecretVault?: () => void;
  onOpenSettings?: () => void;
  onOpenSupportChat?: () => void;
}

export const SupportSecurityModal: React.FC<SupportSecurityModalProps> = ({
  onClose,
  isLoggedIn = false,
  userEmail = '',
  username = '',
  ghostMode = false,
  onToggleGhostMode,
  onOpenSecretVault,
  onOpenSettings,
  onOpenSupportChat,
}) => {
  const [tab, setTab] = useState<'security' | 'support'>('security');
  const [topic, setTopic] = useState('Technisches Problem');
  const [replyEmail, setReplyEmail] = useState(userEmail);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [securityFeedback, setSecurityFeedback] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  const supportSubject = `[StarYak Support – ${topic}]${username ? ` @${username}` : ''}`;
  const supportBody = `${message.trim() || 'Hallo StarYak Support-Team,'}\n\n---\nKontakt-E-Mail: ${
    replyEmail.trim() || userEmail || 'nicht angegeben'
  }${username ? `\nBenutzername: @${username}` : ''}`;
  const mailtoHref = buildMailtoHref('support@sseasum.eu', supportSubject, supportBody);

  const handleSendSupportRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim() || sending) return;
    setFeedback(null);

    if (!isLoggedIn) {
      window.location.href = mailtoHref;
      setFeedback({
        ok: true,
        text: 'E-Mail-Programm wurde für deine Support-Anfrage geöffnet.',
      });
      return;
    }

    setSending(true);
    try {
      const formatted = `[${topic}] ${message.trim()}`;
      if (!areFreshdeskFunctionsKnownUnavailable()) {
        try {
          await sendSupportMessageToFreshdesk(formatted);
          setFeedback({
            ok: true,
            text: 'Deine Nachricht wurde direkt an den StarYak Support gesendet. Antworten erscheinen im Support-Chat.',
          });
          setMessage('');
          return;
        } catch (fdErr) {
          if (!isFunctionsUnavailableError(fdErr)) {
            throw fdErr;
          }
        }
      }

      await queueFirebaseTriggerEmail({
        toEmail: 'support@sseasum.eu',
        subject: supportSubject,
        bodyText: supportBody,
        senderName: username ? `@${username}` : 'StarYak Nutzer',
        replyTo: replyEmail.trim() || userEmail || undefined,
      });
      setFeedback({
        ok: true,
        text: 'Deine Support-Anfrage wurde über Firebase an support@sseasum.eu übermittelt.',
      });
      setMessage('');
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : 'Anfrage konnte nicht übermittelt werden. Nutze alternativ den direkten Mail-Link.',
      });
    } finally {
      setSending(false);
    }
  };

  const handlePasswordReset = async () => {
    const target = userEmail || username;
    if (!target) return;
    setSecurityFeedback(null);
    try {
      const sentTo = await sendFirebasePasswordReset(target);
      setSecurityFeedback({
        ok: true,
        text: `Passwort-Reset-E-Mail wurde über Firebase an ${sentTo} gesendet.`,
      });
    } catch (err) {
      setSecurityFeedback({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : 'Passwort-Reset-E-Mail konnte nicht gesendet werden.',
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[#131726] border border-white/12 rounded-3xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto space-y-4 text-left"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
          <h3 className="font-display font-bold text-lg text-white flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#8B9BFF] shrink-0" />
            <span>Support &amp; Sicherheit</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Support & Sicherheit schließen"
            className="p-1.5 rounded-full hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-[#0B0E17] border border-white/10">
          <button
            type="button"
            onClick={() => setTab('security')}
            className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              tab === 'security'
                ? 'bg-gradient-to-r from-[#6366F1] to-[#A855F7] text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Sicherheit</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('support')}
            className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              tab === 'support'
                ? 'bg-gradient-to-r from-[#6366F1] to-[#A855F7] text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <LifeBuoy className="w-4 h-4" />
            <span>Support</span>
          </button>
        </div>

        {tab === 'security' && (
          <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
            <div className="p-3.5 rounded-2xl bg-[#0B0E17] border border-white/10 space-y-1.5">
              <p className="text-sm font-semibold text-white flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#FBBF24]" />
                <span>Konto- &amp; Datensicherheit</span>
              </p>
              <p>
                Alle Chats und Profildaten werden per Firebase Authentication geschützt und in
                Cloud Firestore strikt pro Konto isoliert. Es gibt keine Werbung und kein
                Tracking durch Dritte.
              </p>
            </div>

            {isLoggedIn && (
              <div className="p-3.5 rounded-2xl bg-[#0B0E17] border border-white/10 space-y-2.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#8B9BFF]">
                  Schnelle Sicherheits-Aktionen
                </p>

                {onToggleGhostMode && (
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-white font-medium">Ghost-Modus</p>
                      <p className="text-[11px] text-slate-400">
                        Lesebestätigungen &amp; Online-Status pausieren
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onToggleGhostMode}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer ${
                        ghostMode
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                          : 'bg-[#131726] text-slate-300 border border-white/12'
                      }`}
                    >
                      {ghostMode ? 'Aktiv' : 'Aus'}
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  {onOpenSecretVault && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSecretVault();
                      }}
                      className="px-3.5 py-2 rounded-xl bg-[#131726] border border-white/12 hover:border-[#FBBF24] text-xs text-white font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5 text-[#FBBF24]" />
                      <span>Geheim-Chat-Ordner</span>
                    </button>
                  )}

                  {onOpenSettings && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSettings();
                      }}
                      className="px-3.5 py-2 rounded-xl bg-[#131726] border border-white/12 hover:border-[#8B9BFF] text-xs text-white font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[#8B9BFF]" />
                      <span>Backup &amp; PIN ändern</span>
                    </button>
                  )}

                  {(userEmail || username) && (
                    <button
                      type="button"
                      onClick={handlePasswordReset}
                      className="px-3.5 py-2 rounded-xl bg-[#131726] border border-white/12 hover:border-[#8B9BFF] text-xs text-white font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-[#8B9BFF]" />
                      <span>Passwort-Reset senden</span>
                    </button>
                  )}
                </div>

                {securityFeedback && (
                  <p
                    className={`text-[11px] font-medium ${
                      securityFeedback.ok ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {securityFeedback.text}
                  </p>
                )}
              </div>
            )}

            <div className="p-3.5 rounded-2xl bg-[#0B0E17] border border-white/10 space-y-1.5">
              <p className="text-xs font-semibold text-[#FBBF24]">
                Schutzfunktionen im Chat
              </p>
              <ul className="list-disc list-inside space-y-1 text-slate-300">
                <li>4-stellige PIN für vertrauliche Chats im Geheim-Ordner</li>
                <li>Einmalansicht für Fotos &amp; einstellbare selbstlöschende Nachrichten</li>
                <li>AES-256 verschlüsselter JSON-Export für lokale Datensicherung</li>
              </ul>
            </div>
          </div>
        )}

        {tab === 'support' && (
          <div className="space-y-3 text-xs text-slate-300">
            <div className="p-3.5 rounded-2xl bg-[#0B0E17] border border-white/10 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#FBBF24]">
                  Direkter Support-Kontakt
                </p>
                {onOpenSupportChat && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenSupportChat();
                    }}
                    className="px-3 py-1.5 rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Support-Chat öffnen</span>
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-0.5">
                <a
                  href="mailto:support@sseasum.eu"
                  className="inline-flex items-center gap-1.5 text-[#8B9BFF] hover:underline"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>support@sseasum.eu</span>
                </a>
                <a
                  href="tel:+4922194899503"
                  className="inline-flex items-center gap-1.5 text-[#8B9BFF] hover:underline"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>0221 94899503</span>
                </a>
                <a
                  href="https://www.sseasum.eu"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-[#8B9BFF] hover:underline"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>www.sseasum.eu</span>
                </a>
              </div>
            </div>

            <form
              onSubmit={handleSendSupportRequest}
              className="p-3.5 rounded-2xl bg-[#0B0E17] border border-white/10 space-y-2.5"
            >
              <p className="text-sm font-semibold text-white">Nachricht an den Support</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Thema</label>
                  <select
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#131726] border border-white/12 text-xs text-white focus:outline-none"
                  >
                    <option value="Technisches Problem">Technisches Problem</option>
                    <option value="Sicherheit & Konto">Sicherheit &amp; Konto</option>
                    <option value="Datenschutz / Meldung">Datenschutz / Meldung</option>
                    <option value="Feedback & Wunsch">Feedback &amp; Wunsch</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Deine E-Mail (für Antwort)
                  </label>
                  <input
                    type="email"
                    value={replyEmail}
                    onChange={(e) => setReplyEmail(e.target.value)}
                    placeholder="name@domain.de"
                    className="w-full px-3 py-2 rounded-xl bg-[#131726] border border-white/12 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#8B9BFF]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Wie können wir helfen?
                </label>
                <textarea
                  rows={3}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Beschreibe kurz dein Anliegen oder Sicherheitsproblem…"
                  className="w-full px-3 py-2 rounded-xl bg-[#131726] border border-white/12 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#8B9BFF] resize-none"
                  required
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="submit"
                  disabled={sending}
                  className="px-4 py-2 rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{sending ? 'Wird gesendet…' : 'Support kontaktieren'}</span>
                </button>
                <a
                  href={mailtoHref}
                  className="text-[11px] text-[#8B9BFF] hover:underline"
                >
                  In Mail-App öffnen
                </a>
              </div>

              {feedback && (
                <p
                  className={`text-[11px] font-medium ${
                    feedback.ok ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {feedback.text}
                </p>
              )}
            </form>

            <div className="p-3.5 rounded-2xl bg-[#0B0E17] border border-white/10 space-y-1 text-[11px] text-slate-400">
              <p className="font-semibold text-slate-200">Schnelle Hilfe</p>
              <p>
                • <strong className="text-slate-300">Geheim-PIN ändern:</strong> In
                Einstellungen &amp; Backup (Standard-PIN ist 1234).
              </p>
              <p>
                • <strong className="text-slate-300">Passwort vergessen:</strong> Im Login auf
                „Passwort vergessen?“ tippen.
              </p>
            </div>
          </div>
        )}

        <div className="pt-2 border-t border-white/8 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs text-white font-medium cursor-pointer"
          >
            Schließen
          </button>
        </div>
      </div>
    </div>
  );
};
