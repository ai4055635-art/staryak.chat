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
} from 'lucide-react';
import { ChatThread, FolderName, StarYakStore, UserProfile } from '../types';
import {
  exportEncryptedBackup,
  formatVoiceDuration,
  importEncryptedBackup,
} from '../utils/staryakUtils';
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
              const d = (await res.json()) as { transcript?: string };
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
        msg: `Einladung an ${trimmed} in Firebase E-Mail-Ausgang gespeichert.`,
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
              <span>Freund per Firebase E-Mail einladen</span>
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
  onUpdateProfile: (updates: Partial<UserProfile>) => void;
  onRestoreStore: (restored: StarYakStore) => void;
  onResetData: () => void;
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
  const [backupPass, setBackupPass] = useState('');
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [emailVerified, setEmailVerified] = useState<boolean>(false);
  const [checkingMailStatus, setCheckingMailStatus] = useState(false);
  const [sendingFirebaseMail, setSendingFirebaseMail] = useState(false);
  const importRef = useRef<HTMLInputElement | null>(null);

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
            ? 'Deine E-Mail-Adresse ist über Firebase bestätigt.'
            : 'E-Mail noch nicht bestätigt. Bitte öffne den Link aus der Firebase-Mail.',
        });
      }
    } catch {
      if (showFeedback) {
        setStatusMsg({ ok: false, text: 'Firebase E-Mail-Status konnte nicht geprüft werden.' });
      }
    } finally {
      setCheckingMailStatus(false);
    }
  };

  useEffect(() => {
    checkFirebaseMailStatus(false);
  }, [cloudUser?.uid]);

  const handleSendFirebaseVerification = async () => {
    if (sendingFirebaseMail) return;
    setSendingFirebaseMail(true);
    setStatusMsg(null);
    try {
      await sendFirebaseVerificationEmail();
      setStatusMsg({
        ok: true,
        text: `Firebase-Bestätigungs-E-Mail an ${cloudUser?.email || store.profile.contact} gesendet!`,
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
        text: `Firebase-Passwort-Reset-E-Mail an ${sentTo} gesendet!`,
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

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedPin = pin.replace(/[^0-9]/g, '').slice(0, 4);
    const trimmedName = name.trim() || store.profile.name;
    const cleanHandle = username.trim().replace(/^@+/, '').toLowerCase();
    onUpdateProfile({
      name: trimmedName,
      username: cleanHandle || store.profile.username,
      avatarInitials: trimmedName
        .split(' ')
        .map((w) => w[0])
        .join('')
        .toUpperCase()
        .slice(0, 2),
      secretPin: cleanedPin.length === 4 ? cleanedPin : store.profile.secretPin,
    });
    setStatusMsg({ ok: true, text: 'Einstellungen gespeichert.' });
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

        {/* Profile & Secret PIN */}
        <form onSubmit={handleSaveProfile} className="space-y-3">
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

          <button
            type="submit"
            className="px-5 py-2 rounded-full bg-[#6366F1] hover:bg-[#5254e0] text-white text-xs font-semibold cursor-pointer"
          >
            Profil &amp; PIN speichern
          </button>
        </form>

        {/* Cloud Database Sync (Firebase Firestore) */}
        <div className="p-4 rounded-2xl bg-[#0B0E17] border border-white/10 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-white flex items-center gap-2">
              <Cloud className="w-4 h-4 text-[#8B9BFF]" />
              <span>Cloud-Datenbank (Firestore)</span>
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
              Derzeit nur lokal gespeichert. Melde dich mit E-Mail oder @benutzername an, um deine Daten in Firestore zu sichern.
            </p>
          )}
        </div>

        {/* Firebase Email Integration */}
        <div className="p-4 rounded-2xl bg-[#0B0E17] border border-white/10 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-white flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#FBBF24]" />
              <span>Firebase E-Mail</span>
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
              onResetData();
              setStatusMsg({ ok: true, text: 'Lokale Daten zurückgesetzt.' });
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

// 6. IMPRESSUM MODAL (§ 5 DDG)
interface ImpressumModalProps {
  onClose: () => void;
}

export const ImpressumModal: React.FC<ImpressumModalProps> = ({ onClose }) => {
  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[#131726] border border-white/12 rounded-3xl p-6 shadow-2xl max-h-[88vh] overflow-y-auto space-y-4 text-left"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
          <h3 className="font-display font-bold text-lg text-white flex items-center gap-2">
            <Scale className="w-5 h-5 text-[#8B9BFF] shrink-0" />
            <span>Impressum – Angaben gemäß § 5 DDG</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Impressum schließen"
            className="p-1.5 rounded-full hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4 text-sm text-slate-300 leading-relaxed">
          <section className="p-3.5 rounded-2xl bg-[#0B0E17] border border-white/8 space-y-1">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-[#FBBF24]">
              Anbieter
            </h4>
            <p className="text-white font-medium">
              StarYak Studios Entwicklungen – Apps, Software &amp; Mehr
            </p>
            <p>Alessio Leone</p>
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
