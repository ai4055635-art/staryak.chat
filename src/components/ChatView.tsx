import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Phone,
  Video,
  EyeOff,
  Palette,
  Sparkles,
  Plus,
  Send,
  Smile,
  Mic,
  Square,
  Play,
  Pause,
  FileText,
  Check,
  CheckCheck,
  Reply,
  Trash2,
  Languages,
  Bell,
  Clock,
  StickyNote,
  BarChart2,
  Calendar,
  Wallet,
  Image as ImageIcon,
  MapPin,
  Download,
  Eye,
  X,
  Edit3,
  Radio,
  Shield,
  Mail,
  Flag,
} from 'lucide-react';
import {
  ChatAccentColor,
  ChatMessage,
  ChatThread,
  DisappearingTimer,
  UserProfile,
} from '../types';
import {
  calculateExpensesSummary,
  downloadICSFile,
  formatTimeNow,
  formatVoiceDuration,
} from '../utils/staryakUtils';
import {
  buildMailtoHref,
  queueFirebaseTriggerEmail,
} from '../services/firebaseEmail';

interface ChatViewProps {
  chat: ChatThread;
  profile: UserProfile;
  onBack: () => void;
  onSendMessage: (chatId: string, msg: ChatMessage) => void;
  onUpdateMessage: (chatId: string, msgId: string, updater: (m: ChatMessage) => ChatMessage) => void;
  onUpdateChat: (chatId: string, updater: (c: ChatThread) => ChatThread) => void;
  onToggleGhostMode: () => void;
  onStartCall: (mode: 'audio' | 'video') => void;
  onNotify: (text: string) => void;
}

const ACCENT_MAP: Record<
  ChatAccentColor,
  { name: string; bubble: string; ring: string; swatch: string; glow: string }
> = {
  indigo: {
    name: 'Lavendel-Violett',
    bubble: 'bg-gradient-to-br from-[#5B63F6] to-[#7C3AED] text-white',
    ring: 'border-[#8B9BFF]/40',
    swatch: '#6366F1',
    glow: 'from-[#6366F1]/10',
  },
  emerald: {
    name: 'Smaragd',
    bubble: 'bg-gradient-to-br from-emerald-600 to-teal-700 text-white',
    ring: 'border-emerald-400/40',
    swatch: '#10B981',
    glow: 'from-emerald-500/10',
  },
  amber: {
    name: 'Goldstern',
    bubble: 'bg-gradient-to-br from-amber-500 to-orange-600 text-slate-950 font-medium',
    ring: 'border-amber-400/40',
    swatch: '#FBBF24',
    glow: 'from-amber-500/10',
  },
  rose: {
    name: 'Rosenholz',
    bubble: 'bg-gradient-to-br from-rose-500 to-pink-600 text-white',
    ring: 'border-rose-400/40',
    swatch: '#F43F5E',
    glow: 'from-rose-500/10',
  },
  sky: {
    name: 'Nachthimmel',
    bubble: 'bg-gradient-to-br from-sky-500 to-blue-600 text-white',
    ring: 'border-sky-400/40',
    swatch: '#0EA5E9',
    glow: 'from-sky-500/10',
  },
};

const QUICK_EMOJIS = ['👍', '❤️', '😂', '🎉', '🔥', '✨', '🙏', '🥳'];
const TIMER_LABELS: Record<DisappearingTimer, string> = {
  off: 'Aus',
  '24h': '24 Std.',
  '7d': '7 Tage',
  '90d': '90 Tage',
};

type ActiveWidgetModal =
  | null
  | 'starnote'
  | 'poll'
  | 'event'
  | 'expense'
  | 'photo'
  | 'location';

export const ChatView: React.FC<ChatViewProps> = ({
  chat,
  profile,
  onBack,
  onSendMessage,
  onUpdateMessage,
  onUpdateChat,
  onToggleGhostMode,
  onStartCall,
  onNotify,
}) => {
  const [inputText, setInputText] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showPlusMenu, setShowPlusMenu] = useState(false);
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [showTimerPicker, setShowTimerPicker] = useState(false);
  const [activeActionMsgId, setActiveActionMsgId] = useState<string | null>(null);
  const [widgetModal, setWidgetModal] = useState<ActiveWidgetModal>(null);

  // Voice playback & recording state
  const [playingMsgId, setPlayingMsgId] = useState<string | null>(null);
  const [playProgress, setPlayProgress] = useState<Record<string, number>>({});
  const [playSpeed, setPlaySpeed] = useState<1 | 1.5 | 2>(1);
  const [openTranscripts, setOpenTranscripts] = useState<Record<string, boolean>>({});
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  // View-once photo modal
  const [viewingMedia, setViewingMedia] = useState<{
    msgId: string;
    url: string;
    caption?: string;
    viewOnce?: boolean;
  } | null>(null);

  // AI group summary state
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryText, setSummaryText] = useState<string | null>(null);

  // Email composer state (Firebase Trigger Email)
  const [emailModalMsg, setEmailModalMsg] = useState<ChatMessage | null>(null);
  const [emailTo, setEmailTo] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [emailSending, setEmailSending] = useState(false);

  // Report / Meldefunktion state
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Unangemessene Nachricht / Belästigung');
  const [reportDetails, setReportDetails] = useState('');

  // Widget Form States
  const [starNoteDraft, setStarNoteDraft] = useState(chat.starNote?.text || '');
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [pollAnonymous, setPollAnonymous] = useState(true);

  const getDefaultEventDate = () => {
    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    d.setHours(19, 0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T19:00`;
  };

  const [eventTitle, setEventTitle] = useState('');
  const [eventDate, setEventDate] = useState(getDefaultEventDate);
  const [eventLocation, setEventLocation] = useState('');

  const [expenseTitle, setExpenseTitle] = useState('');
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expensePaidBy, setExpensePaidBy] = useState('Ich');

  const [photoUrl, setPhotoUrl] = useState('');
  const [photoCaption, setPhotoCaption] = useState('');
  const [photoViewOnce, setPhotoViewOnce] = useState(false);

  const [locLabel, setLocLabel] = useState('Mein Standort');
  const [locAddress, setLocAddress] = useState('');
  const [locCoords, setLocCoords] = useState('');
  const [locLoading, setLocLoading] = useState(false);
  const [locError, setLocError] = useState('');
  const [locMinutes, setLocMinutes] = useState(15);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const micStreamRef = useRef<MediaStream | null>(null);
  const recordLevelsRef = useRef<number[]>([]);
  const sampleTimerRef = useRef<number | null>(null);
  const recordingAudioCtxRef = useRef<AudioContext | null>(null);

  const accent = ACCENT_MAP[chat.accentColor || 'indigo'];

  const stopActiveRecordingCleanup = () => {
    if (sampleTimerRef.current !== null) {
      window.clearInterval(sampleTimerRef.current);
      sampleTimerRef.current = null;
    }
    if (recordingAudioCtxRef.current) {
      recordingAudioCtxRef.current.close().catch(() => {});
      recordingAudioCtxRef.current = null;
    }
    if (mediaRecorderRef.current) {
      mediaRecorderRef.current.onstop = null;
      if (mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore recorder stop errors during cleanup
        }
      }
      mediaRecorderRef.current = null;
    }
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
  };

  useEffect(() => {
    return () => {
      stopActiveRecordingCleanup();
      if (audioPlayerRef.current) {
        audioPlayerRef.current.pause();
        audioPlayerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chat.id, chat.messages.length]);

  useEffect(() => {
    setStarNoteDraft(chat.starNote?.text || '');
  }, [chat.id, chat.starNote?.text]);

  useEffect(() => {
    stopActiveRecordingCleanup();
    setIsRecording(false);
    setRecordSeconds(0);
    setSummaryText(null);
    setReplyTo(null);
    setShowPlusMenu(false);
    setShowEmojiPicker(false);
    setShowColorPicker(false);
    setShowTimerPicker(false);
    setActiveActionMsgId(null);
    setWidgetModal(null);
    setEmailModalMsg(null);
    setViewingMedia(null);
    setExpensePaidBy(chat.participants.length > 0 ? chat.participants[0] : 'Ich');
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current = null;
    }
    setPlayingMsgId(null);
  }, [chat.id]);

  // Real HTMLAudio playback synced with speed 1x / 1.5x / 2x
  useEffect(() => {
    if (audioPlayerRef.current) {
      audioPlayerRef.current.playbackRate = playSpeed;
    }
  }, [playSpeed]);

  useEffect(() => {
    if (!playingMsgId) {
      if (audioPlayerRef.current) {
        audioPlayerRef.current.pause();
        audioPlayerRef.current = null;
      }
      return;
    }
    const msg = chat.messages.find((m) => m.id === playingMsgId);
    if (!msg?.voice?.audioUrl) {
      onNotify('Für diese Nachricht liegt keine Audiodatei vor.');
      setPlayingMsgId(null);
      return;
    }

    const audio = new Audio(msg.voice.audioUrl);
    audio.playbackRate = playSpeed;
    audioPlayerRef.current = audio;

    const onTime = () => {
      if (audio.duration && isFinite(audio.duration)) {
        setPlayProgress((prev) => ({
          ...prev,
          [playingMsgId]: Math.min(1, audio.currentTime / audio.duration),
        }));
      }
    };
    const onEnd = () => {
      setPlayingMsgId(null);
      setPlayProgress((prev) => ({ ...prev, [playingMsgId]: 0 }));
    };

    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('ended', onEnd);
    audio.play().catch(() => {
      onNotify('Audio-Wiedergabe konnte nicht gestartet werden.');
      setPlayingMsgId(null);
    });

    return () => {
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('ended', onEnd);
      audio.pause();
    };
  }, [playingMsgId]);

  // Voice recording timer + live mic level sampling
  useEffect(() => {
    if (!isRecording) return;
    const interval = window.setInterval(() => {
      setRecordSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [isRecording]);

  // Fetch real GPS coordinates when Location modal opens
  const detectGeolocation = () => {
    if (!navigator.geolocation) {
      setLocError('Standortermittlung wird von diesem Browser nicht unterstützt.');
      return;
    }
    setLocLoading(true);
    setLocError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(5);
        const lon = pos.coords.longitude.toFixed(5);
        setLocCoords(`${lat}, ${lon}`);
        if (!locAddress) {
          setLocAddress(`Breitengrad ${lat}°, Längengrad ${lon}°`);
        }
        setLocLoading(false);
      },
      () => {
        setLocLoading(false);
        setLocError('Standortzugriff verweigert oder nicht verfügbar.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  useEffect(() => {
    if (widgetModal === 'location') {
      detectGeolocation();
    }
  }, [widgetModal]);

  const expensesSummary = useMemo(
    () => calculateExpensesSummary(chat.messages, 'Ich'),
    [chat.messages]
  );

  const buildBaseMessage = (
    type: ChatMessage['type'],
    text: string
  ): ChatMessage => ({
    id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    chatId: chat.id,
    senderId: 'me',
    senderName: profile.name || 'Ich',
    isMe: true,
    type,
    text,
    time: formatTimeNow(),
    timestamp: Date.now(),
    status: profile.ghostMode ? 'sent' : 'delivered',
    disappearing: chat.disappearingTimer !== 'off',
    replyTo: replyTo
      ? {
          messageId: replyTo.id,
          senderName: replyTo.isMe ? 'Du' : replyTo.senderName,
          preview: replyTo.text,
        }
      : undefined,
  });

  const handleSendText = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed) return;
    const msg = buildBaseMessage('text', trimmed);
    onSendMessage(chat.id, msg);
    setInputText('');
    setReplyTo(null);
    setShowEmojiPicker(false);
  };

  const handleToggleVoiceRecord = async () => {
    if (!isRecording) {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        onNotify('Mikrofonaufnahme wird in diesem Browser nicht unterstützt.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        micStreamRef.current = stream;
        const recorder = new MediaRecorder(stream);
        audioChunksRef.current = [];
        recordLevelsRef.current = [];

        // Sample real microphone amplitude levels for waveform
        try {
          const audioCtx = new AudioContext();
          recordingAudioCtxRef.current = audioCtx;
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);
          sampleTimerRef.current = window.setInterval(() => {
            if (recorder.state !== 'recording') {
              if (sampleTimerRef.current !== null) {
                clearInterval(sampleTimerRef.current);
                sampleTimerRef.current = null;
              }
              audioCtx.close().catch(() => {});
              if (recordingAudioCtxRef.current === audioCtx) {
                recordingAudioCtxRef.current = null;
              }
              return;
            }
            analyser.getByteFrequencyData(dataArray);
            const avg =
              dataArray.reduce((sum, v) => sum + v, 0) / Math.max(1, dataArray.length);
            recordLevelsRef.current.push(Math.min(95, Math.max(20, Math.round((avg / 128) * 90))));
          }, 180);
        } catch {
          // AudioContext optional
        }

        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
        };
        recorder.start();
        mediaRecorderRef.current = recorder;
        setRecordSeconds(0);
        setIsRecording(true);
        setShowPlusMenu(false);
      } catch {
        onNotify('Mikrofonzugriff verweigert oder kein Mikrofon gefunden.');
      }
    } else {
      const recorder = mediaRecorderRef.current;
      const targetChatId = chat.id;
      const dur = Math.max(1, recordSeconds);
      setIsRecording(false);
      setRecordSeconds(0);

      if (sampleTimerRef.current !== null) {
        clearInterval(sampleTimerRef.current);
        sampleTimerRef.current = null;
      }
      if (recordingAudioCtxRef.current) {
        recordingAudioCtxRef.current.close().catch(() => {});
        recordingAudioCtxRef.current = null;
      }

      if (!recorder) return;

      recorder.onstop = () => {
        micStreamRef.current?.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
        mediaRecorderRef.current = null;

        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        const reader = new FileReader();
        reader.onloadend = async () => {
          const dataUrl = typeof reader.result === 'string' ? reader.result : '';
          const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
          const rawLevels = recordLevelsRef.current;
          const waveform =
            rawLevels.length >= 16
              ? Array.from({ length: 16 }, (_, idx) =>
                  rawLevels[Math.floor((idx / 16) * rawLevels.length)]
                )
              : Array.from({ length: 16 }, (_, idx) => rawLevels[idx % Math.max(1, rawLevels.length)] || 40);

          const msgId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const initialMsg: ChatMessage = {
            ...buildBaseMessage('voice', `Sprachnachricht (${formatVoiceDuration(dur)})`),
            id: msgId,
            chatId: targetChatId,
            voice: {
              durationSec: dur,
              transcript: 'Transkription wird erstellt…',
              waveform,
              audioUrl: dataUrl || undefined,
            },
          };
          onSendMessage(targetChatId, initialMsg);

          if (base64) {
            try {
              const res = await fetch('/api/yaki/transcribe', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ audioBase64: base64, mimeType }),
              });
              const data = (await res.json().catch(() => ({}))) as {
                transcript?: string;
                error?: string;
              };
              onUpdateMessage(targetChatId, msgId, (m) => ({
                ...m,
                voice: m.voice
                  ? {
                      ...m.voice,
                      transcript:
                        data.transcript ||
                        data.error ||
                        'Transkription nicht verfügbar.',
                    }
                  : undefined,
              }));
            } catch {
              onUpdateMessage(targetChatId, msgId, (m) => ({
                ...m,
                voice: m.voice
                  ? { ...m.voice, transcript: 'Transkription fehlgeschlagen.' }
                  : undefined,
              }));
            }
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.stop();
    }
  };

  const handleTranslateMessage = async (msg: ChatMessage) => {
    if (msg.translatedText) {
      onUpdateMessage(chat.id, msg.id, (m) => ({ ...m, translatedText: undefined }));
      return;
    }

    try {
      const res = await fetch('/api/yaki/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: msg.text, targetLanguage: 'Deutsch' }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        translatedText?: string;
        error?: string;
      };
      if (!res.ok || data.error || !data.translatedText) {
        onNotify(data.error || 'Übersetzung fehlgeschlagen.');
      } else {
        onUpdateMessage(chat.id, msg.id, (m) => ({
          ...m,
          translatedText: data.translatedText,
        }));
      }
    } catch {
      onNotify('Übersetzungsdienst nicht erreichbar.');
    }
    setActiveActionMsgId(null);
  };

  const handleSummarizeGroup = async () => {
    setSummaryLoading(true);
    const items = chat.messages
      .filter((m) => !m.deletedForAll)
      .map((m) => ({ sender: m.senderName, text: m.text, time: m.time }));
    try {
      const res = await fetch('/api/yaki/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatName: chat.name, messages: items }),
      });
      const data = (await res.json().catch(() => ({}))) as { summary?: string; error?: string };
      if (!res.ok || data.error || !data.summary) {
        onNotify(data.error || 'Zusammenfassung fehlgeschlagen.');
      } else {
        setSummaryText(data.summary);
      }
    } catch {
      onNotify('KI-Zusammenfassung derzeit nicht erreichbar.');
    } finally {
      setSummaryLoading(false);
    }
  };

  const handleToggleReaction = (msgId: string, emoji: string) => {
    onUpdateMessage(chat.id, msgId, (m) => {
      const reactions = { ...(m.reactions || {}) };
      const users = reactions[emoji] || [];
      if (users.includes('Ich')) {
        const remaining = users.filter((u) => u !== 'Ich');
        if (remaining.length === 0) delete reactions[emoji];
        else reactions[emoji] = remaining;
      } else {
        reactions[emoji] = [...users, 'Ich'];
      }
      return { ...m, reactions };
    });
    setActiveActionMsgId(null);
  };

  const handleVotePoll = (msgId: string, optionId: string) => {
    onUpdateMessage(chat.id, msgId, (m) => {
      if (!m.poll) return m;
      const options = m.poll.options.map((opt) => {
        if (opt.id === optionId) {
          const already = Boolean(opt.votedByMe);
          return {
            ...opt,
            votedByMe: !already,
            votes: Math.max(0, opt.votes + (already ? -1 : 1)),
          };
        }
        return opt;
      });
      return { ...m, poll: { ...m.poll, options } };
    });
  };

  const handleRSVP = (msgId: string, status: 'yes' | 'maybe' | 'no') => {
    const me = profile.name || 'Ich';
    onUpdateMessage(chat.id, msgId, (m) => {
      if (!m.event) return m;
      const clean = (arr: string[]) => arr.filter((n) => n !== me && n !== 'Ich');
      const nextRsvp = {
        yes: clean(m.event.rsvp.yes),
        maybe: clean(m.event.rsvp.maybe),
        no: clean(m.event.rsvp.no),
      };
      nextRsvp[status].push(me);
      return { ...m, event: { ...m.event, rsvp: nextRsvp } };
    });
  };

  const handleSaveStarNote = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = starNoteDraft.trim();
    onUpdateChat(chat.id, (c) => ({
      ...c,
      starNote: cleaned
        ? {
            text: cleaned,
            author: profile.name || 'Ich',
            updatedAt: `Heute, ${formatTimeNow()}`,
          }
        : undefined,
    }));
    setWidgetModal(null);
    onNotify(cleaned ? 'Sternzettel oben angepinnt.' : 'Sternzettel entfernt.');
  };

  const handleCreatePoll = (e: React.FormEvent) => {
    e.preventDefault();
    const q = pollQuestion.trim();
    const validOpts = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (!q || validOpts.length < 2) return;

    const msg: ChatMessage = {
      ...buildBaseMessage('poll', `Umfrage: ${q}`),
      poll: {
        question: q,
        anonymous: pollAnonymous,
        options: validOpts.map((label, i) => ({
          id: `opt-${Date.now()}-${i}`,
          label,
          votes: 0,
          votedByMe: false,
        })),
      },
    };
    onSendMessage(chat.id, msg);
    setPollQuestion('');
    setPollOptions(['', '']);
    setWidgetModal(null);
  };

  const handleCreateEvent = (e: React.FormEvent) => {
    e.preventDefault();
    const t = eventTitle.trim();
    if (!t) return;
    const d = new Date(eventDate);
    const displayDate = isNaN(d.getTime())
      ? eventDate
      : d.toLocaleDateString('de-DE', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
        }) +
        ' · ' +
        d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) +
        ' Uhr';

    const msg: ChatMessage = {
      ...buildBaseMessage('event', `Termin: ${t}`),
      event: {
        title: t,
        dateISO: eventDate,
        displayDate,
        location: eventLocation.trim() || 'Wird noch bekanntgegeben',
        rsvp: {
          yes: [profile.name || 'Ich'],
          maybe: [],
          no: [],
        },
      },
    };
    onSendMessage(chat.id, msg);
    setEventTitle('');
    setEventLocation('');
    setWidgetModal(null);
  };

  const handleCreateExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const t = expenseTitle.trim();
    const amt = parseFloat(expenseAmount.replace(',', '.'));
    if (!t || isNaN(amt) || amt <= 0) return;

    const members = chat.participants.length > 0 ? chat.participants : ['Ich', chat.name];
    const msg: ChatMessage = {
      ...buildBaseMessage('expense', `${t} (${amt.toFixed(2)} €)`),
      expense: {
        id: `exp-${Date.now()}`,
        title: t,
        amount: Math.round(amt * 100) / 100,
        paidBy: expensePaidBy,
        splitBetween: members,
        createdAt: formatTimeNow(),
      },
    };
    onSendMessage(chat.id, msg);
    setExpenseTitle('');
    setExpenseAmount('');
    setWidgetModal(null);
  };

  const handleSendPhoto = (e: React.FormEvent) => {
    e.preventDefault();
    if (!photoUrl) return;
    const msg: ChatMessage = {
      ...buildBaseMessage('image', photoViewOnce ? 'Foto (Einmalansicht)' : 'Foto'),
      media: {
        url: photoUrl,
        caption: photoCaption.trim() || undefined,
        viewOnce: photoViewOnce,
        viewed: false,
      },
    };
    onSendMessage(chat.id, msg);
    setPhotoUrl('');
    setPhotoCaption('');
    setPhotoViewOnce(false);
    setWidgetModal(null);
  };

  const handleSendLocation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!locCoords && !locAddress.trim()) {
      setLocError('Bitte Standort ermitteln oder eine Adresse eingeben.');
      return;
    }
    const msg: ChatMessage = {
      ...buildBaseMessage('location', `Live-Standort: ${locLabel || 'Mein Standort'}`),
      location: {
        label: locLabel.trim() || 'Mein Standort',
        address: locAddress.trim() || locCoords,
        coords: locCoords || 'Adresse manuell angegeben',
        liveMinutes: locMinutes,
      },
    };
    onSendMessage(chat.id, msg);
    setWidgetModal(null);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify('Bitte wähle eine Bilddatei (JPG, PNG oder WebP) aus.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const rawDataUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 1280;
          const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            setPhotoUrl(rawDataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          setPhotoUrl(canvas.toDataURL('image/jpeg', 0.82));
        } catch {
          setPhotoUrl(rawDataUrl);
        }
      };
      img.onerror = () => setPhotoUrl(rawDataUrl);
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  const openEmailForMessage = (msg: ChatMessage) => {
    setEmailModalMsg(msg);
    setEmailTo('');
    if (msg.type === 'event' && msg.event) {
      setEmailSubject(`Einladung: ${msg.event.title}`);
      setEmailBody(
        `Hallo,\n\nhier sind die Details zu unserem Termin „${msg.event.title}“:\nZeit: ${msg.event.displayDate}\nOrt: ${msg.event.location || 'Nach Absprache'}`
      );
    } else {
      setEmailSubject(`Aus StarYak Chat (${chat.name})`);
      setEmailBody(
        msg.translatedText ? `${msg.text}\n\nÜbersetzung:\n${msg.translatedText}` : msg.text
      );
    }
  };

  const handleSendViaFirebaseEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailTo.trim() || emailSending) return;
    setEmailSending(true);
    try {
      await queueFirebaseTriggerEmail({
        toEmail: emailTo.trim(),
        subject: emailSubject.trim(),
        bodyText: emailBody.trim(),
        senderName: profile.name || 'StarYak Nutzer',
        replyTo: profile.contact.includes('@') ? profile.contact : undefined,
        eventDetails:
          emailModalMsg?.type === 'event' && emailModalMsg.event
            ? {
                title: emailModalMsg.event.title,
                dateDisplay: emailModalMsg.event.displayDate,
                location: emailModalMsg.event.location,
              }
            : undefined,
      });
      onNotify(`E-Mail an ${emailTo.trim()} wurde zum Versand vorgemerkt.`);
      setEmailModalMsg(null);
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : 'E-Mail konnte nicht über Firebase gespeichert werden.'
      );
    } finally {
      setEmailSending(false);
    }
  };

  return (
    <div className={`flex-1 h-full flex flex-col bg-[#0B0E17] relative overflow-hidden`}>
      {/* Subtle tinted background aura matching chat accent color */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 top-0 h-52 bg-gradient-to-b ${accent.glow} to-transparent`}
      />

      {/* Chat Header */}
      <header className="px-3 sm:px-5 py-3 border-b border-white/8 bg-[#0B0E17]/90 backdrop-blur-md flex items-center justify-between gap-2 relative z-20 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Zurück zur Chat-Liste"
            className="md:hidden w-10 h-10 -ml-1 rounded-full flex items-center justify-center text-slate-300 hover:bg-white/8 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div
            className="w-10 h-10 rounded-full flex items-center justify-center text-white font-semibold text-sm shrink-0"
            style={{ backgroundColor: chat.avatarColor }}
          >
            {chat.isChannel ? <Radio className="w-4 h-4 text-[#FBBF24]" /> : chat.initials}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="font-display font-semibold text-[15px] sm:text-base text-white truncate">
                {chat.name}
                {chat.isStarred ? ' ☆' : ''}
              </h2>
              {chat.isLocked && <Shield className="w-3.5 h-3.5 text-[#FBBF24] shrink-0" />}
            </div>
            <p className="text-xs text-slate-400 truncate">
              {chat.isTyping ? (
                <span className="text-[#8B9BFF] font-medium">wird geschrieben…</span>
              ) : profile.ghostMode ? (
                <span className="text-purple-300">Ghost-Modus aktiv · Unsichtbar</span>
              ) : (
                chat.statusText
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {chat.isGroup && (
            <button
              type="button"
              onClick={handleSummarizeGroup}
              disabled={summaryLoading}
              title="KI-Zusammenfassung: Was habe ich verpasst?"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#131726] border border-[#FBBF24]/30 text-xs font-medium text-[#FBBF24] hover:bg-[#FBBF24]/10 transition-colors cursor-pointer mr-1 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{summaryLoading ? 'Fasst zusammen…' : 'Was habe ich verpasst?'}</span>
            </button>
          )}

          {/* Disappearing Messages Timer */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowTimerPicker((v) => !v);
                setShowColorPicker(false);
              }}
              title={`Selbstlöschende Nachrichten: ${TIMER_LABELS[chat.disappearingTimer]}`}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                chat.disappearingTimer !== 'off'
                  ? 'bg-[#8B9BFF]/20 text-[#8B9BFF]'
                  : 'text-slate-300 hover:bg-white/8'
              }`}
            >
              <Clock className="w-4 h-4" />
            </button>
            {showTimerPicker && (
              <div className="absolute right-0 top-11 z-40 w-48 rounded-2xl bg-[#131726] border border-white/12 shadow-2xl p-2 text-xs">
                <p className="px-2 py-1 text-slate-400 font-medium">
                  Selbstlöschend nach:
                </p>
                {(['off', '24h', '7d', '90d'] as DisappearingTimer[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      onUpdateChat(chat.id, (c) => ({ ...c, disappearingTimer: t }));
                      setShowTimerPicker(false);
                      onNotify(`Timer für selbstlöschende Nachrichten: ${TIMER_LABELS[t]}`);
                    }}
                    className="w-full px-2.5 py-2 rounded-xl flex items-center justify-between hover:bg-white/8 text-slate-200 cursor-pointer"
                  >
                    <span>{TIMER_LABELS[t]}</span>
                    {chat.disappearingTimer === t && (
                      <Check className="w-3.5 h-3.5 text-[#8B9BFF]" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Ghost Mode Quick Toggle */}
          <button
            type="button"
            onClick={onToggleGhostMode}
            title="Ghost-Modus umschalten (Lesebestätigung & Status aus)"
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              profile.ghostMode
                ? 'bg-purple-500/25 text-purple-300'
                : 'text-slate-300 hover:bg-white/8'
            }`}
          >
            <EyeOff className="w-4 h-4" />
          </button>

          {/* Chat Color Accent Picker */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowColorPicker((v) => !v);
                setShowTimerPicker(false);
              }}
              title="Farbfenster ändern"
              className="w-9 h-9 rounded-full flex items-center justify-center text-slate-300 hover:bg-white/8 transition-colors cursor-pointer"
            >
              <Palette className="w-4 h-4" />
            </button>
            {showColorPicker && (
              <div className="absolute right-0 top-11 z-40 w-48 rounded-2xl bg-[#131726] border border-white/12 shadow-2xl p-3">
                <p className="text-xs text-slate-400 mb-2 font-medium">Chat-Akzentfarbe</p>
                <div className="flex items-center justify-between gap-1.5">
                  {(Object.keys(ACCENT_MAP) as ChatAccentColor[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        onUpdateChat(chat.id, (c) => ({ ...c, accentColor: key }));
                        setShowColorPicker(false);
                      }}
                      title={ACCENT_MAP[key].name}
                      className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-transform ${
                        chat.accentColor === key ? 'ring-2 ring-white scale-110' : ''
                      }`}
                      style={{ backgroundColor: ACCENT_MAP[key].swatch }}
                    >
                      {chat.accentColor === key && <Check className="w-3.5 h-3.5 text-white" />}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onStartCall('audio')}
            title="Sprachanruf"
            className="w-9 h-9 rounded-full flex items-center justify-center text-slate-300 hover:bg-white/8 transition-colors cursor-pointer"
          >
            <Phone className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onStartCall('video')}
            title="Videoanruf"
            className="w-9 h-9 rounded-full flex items-center justify-center text-slate-300 hover:bg-white/8 transition-colors cursor-pointer"
          >
            <Video className="w-4 h-4" />
          </button>

          {/* Meldefunktion (sichtbar für Jugendschutz & Sicherheit) */}
          {chat.id !== 'staryak-support' && (
            <button
              type="button"
              onClick={() => setReportModalOpen(true)}
              title="Chat oder Kontakt melden"
              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-full bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-xs font-medium transition-colors cursor-pointer ml-0.5"
            >
              <Flag className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Melden</span>
            </button>
          )}
        </div>
      </header>

      {/* Mobile Group Summary Button */}
      {chat.isGroup && (
        <div className="sm:hidden px-4 py-2 border-b border-white/6 bg-[#0B0E17] flex items-center justify-between">
          <span className="text-xs text-slate-400">
            {chat.participants.length} Teilnehmende
          </span>
          <button
            type="button"
            onClick={handleSummarizeGroup}
            disabled={summaryLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#131726] border border-[#FBBF24]/30 text-xs font-medium text-[#FBBF24] cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{summaryLoading ? 'Fasst zusammen…' : 'Was habe ich verpasst?'}</span>
          </button>
        </div>
      )}

      {/* Pinned Golden Sternzettel */}
      {chat.starNote && (
        <div className="mx-3 sm:mx-5 mt-3 px-4 py-2.5 rounded-2xl bg-[#FBBF24]/14 border border-[#FBBF24]/35 flex items-start justify-between gap-3 relative z-10 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <StickyNote className="w-4 h-4 text-[#FBBF24] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#FBBF24]">
                Sternzettel · {chat.starNote.author} ({chat.starNote.updatedAt})
              </p>
              <p className="text-xs sm:text-sm text-amber-50/95 leading-snug break-words">
                {chat.starNote.text}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                setStarNoteDraft(chat.starNote?.text || '');
                setWidgetModal('starnote');
              }}
              aria-label="Sternzettel bearbeiten"
              className="p-1.5 rounded-lg text-amber-200/80 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onUpdateChat(chat.id, (c) => ({ ...c, starNote: undefined }))}
              aria-label="Sternzettel lösen"
              className="p-1.5 rounded-lg text-amber-200/80 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* AI Group Summary Card */}
      {summaryText && (
        <div className="mx-3 sm:mx-5 mt-3 p-4 rounded-2xl bg-[#131726] border border-[#FBBF24]/35 relative z-10 shrink-0 shadow-lg">
          <div className="flex items-center justify-between mb-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FBBF24]">
              <Sparkles className="w-3.5 h-3.5" />
              Yaki-Zusammenfassung
            </span>
            <button
              type="button"
              onClick={() => setSummaryText(null)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs sm:text-sm text-slate-200 whitespace-pre-line leading-relaxed">
            {summaryText}
          </p>
        </div>
      )}

      {/* Live Expense Balance Bar if expenses exist in this chat */}
      {expensesSummary.count > 0 && (
        <div className="mx-3 sm:mx-5 mt-2.5 px-3.5 py-2 rounded-xl bg-[#131726]/90 border border-white/8 flex items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Wallet className="w-3.5 h-3.5 text-[#8B9BFF] shrink-0" />
            <span className="text-slate-300 truncate">
              Geteilte Ausgaben: <strong className="text-white tabular-nums">{expensesSummary.total.toFixed(2)} €</strong>
              {expensesSummary.settlements[0] && (
                <span className="text-slate-400">
                  {' '}
                  · {expensesSummary.settlements[0].from} schuldet {expensesSummary.settlements[0].to}{' '}
                  <span className="text-[#FBBF24] tabular-nums">
                    {expensesSummary.settlements[0].amount.toFixed(2)} €
                  </span>
                </span>
              )}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setWidgetModal('expense')}
            className="text-[#8B9BFF] hover:text-white font-medium whitespace-nowrap cursor-pointer"
          >
            + Ausgabe
          </button>
        </div>
      )}

      {/* Message Stream */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-3 relative z-10">
        {chat.disappearingTimer !== 'off' && (
          <div className="flex justify-center my-1">
            <span className="px-3 py-1 rounded-full bg-[#131726] border border-white/8 text-[11px] text-slate-400 inline-flex items-center gap-1.5">
              <Clock className="w-3 h-3 text-[#8B9BFF]" />
              Selbstlöschende Nachrichten aktiv ({TIMER_LABELS[chat.disappearingTimer]})
            </span>
          </div>
        )}

        {chat.messages.map((msg) => {
          const isPlaying = playingMsgId === msg.id;
          const progress = playProgress[msg.id] ?? 0;
          const transcriptOpen = Boolean(openTranscripts[msg.id]);

          return (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.isMe ? 'items-end' : 'items-start'} group relative`}
            >
              <div
                className={`max-w-[85%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 shadow-sm relative ${
                  msg.deletedForAll
                    ? 'bg-[#131726]/70 border border-white/8 text-slate-400 italic'
                    : msg.isMe
                    ? accent.bubble
                    : 'bg-[#131726] border border-white/8 text-slate-100'
                }`}
              >
                {/* Sender Name in Groups */}
                {chat.isGroup && !msg.isMe && !msg.deletedForAll && (
                  <p className="text-[11px] font-semibold text-[#8B9BFF] mb-1">
                    {msg.senderName}
                  </p>
                )}

                {/* Quoted Reply */}
                {msg.replyTo && !msg.deletedForAll && (
                  <div className="mb-2 px-2.5 py-1.5 rounded-xl bg-black/25 border border-white/10 text-xs">
                    <p className="font-semibold text-[#FBBF24]">{msg.replyTo.senderName}</p>
                    <p className="text-white/80 truncate">{msg.replyTo.preview}</p>
                  </div>
                )}

                {msg.deletedForAll ? (
                  <p className="text-xs sm:text-sm">Diese Nachricht wurde für alle gelöscht.</p>
                ) : (
                  <>
                    {/* TEXT */}
                    {msg.type === 'text' && (
                      <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                        {msg.text}
                      </p>
                    )}

                    {/* VOICE MESSAGE */}
                    {msg.type === 'voice' && msg.voice && (
                      <div className="w-64 sm:w-72 space-y-2">
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              setPlayingMsgId(isPlaying ? null : msg.id)
                            }
                            className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 cursor-pointer"
                            aria-label={isPlaying ? 'Pause' : 'Abspielen'}
                          >
                            {isPlaying ? (
                              <Pause className="w-4 h-4" />
                            ) : (
                              <Play className="w-4 h-4 ml-0.5" />
                            )}
                          </button>

                          <div className="flex-1 flex items-center gap-[3px] h-7">
                            {msg.voice.waveform.map((h, i) => {
                              const barPct = i / msg.voice!.waveform.length;
                              const activeBar = barPct <= progress;
                              return (
                                <div
                                  key={i}
                                  className={`flex-1 rounded-full transition-colors ${
                                    activeBar
                                      ? 'bg-[#FBBF24]'
                                      : msg.isMe
                                      ? 'bg-white/40'
                                      : 'bg-[#8B9BFF]/40'
                                  }`}
                                  style={{ height: `${Math.max(22, h)}%` }}
                                />
                              );
                            })}
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setPlaySpeed((s) => (s === 1 ? 1.5 : s === 1.5 ? 2 : 1))
                            }
                            className="px-2 py-0.5 rounded-full bg-black/25 text-[11px] font-mono tabular-nums cursor-pointer hover:bg-black/40"
                            title="Abspielgeschwindigkeit ändern"
                          >
                            {playSpeed}x
                          </button>
                        </div>

                        <div className="flex items-center justify-between text-[11px] opacity-80">
                          <span className="tabular-nums">
                            {formatVoiceDuration(msg.voice.durationSec)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setOpenTranscripts((prev) => ({
                                ...prev,
                                [msg.id]: !prev[msg.id],
                              }))
                            }
                            className="inline-flex items-center gap-1 hover:underline cursor-pointer"
                          >
                            <FileText className="w-3 h-3" />
                            <span>
                              {transcriptOpen ? 'Transkript ausblenden' : 'Transkript lesen'}
                            </span>
                          </button>
                        </div>

                        {transcriptOpen && (
                          <div className="p-2 rounded-xl bg-black/25 text-xs leading-relaxed">
                            „{msg.voice.transcript}“
                          </div>
                        )}
                      </div>
                    )}

                    {/* IMAGE / VIEW-ONCE MEDIA */}
                    {msg.type === 'image' && msg.media && (
                      <div className="space-y-1.5">
                        {msg.media.viewOnce ? (
                          <button
                            type="button"
                            disabled={msg.media.viewed}
                            onClick={() =>
                              setViewingMedia({
                                msgId: msg.id,
                                url: msg.media!.url,
                                caption: msg.media!.caption,
                                viewOnce: true,
                              })
                            }
                            className={`w-56 px-3.5 py-3 rounded-xl flex items-center gap-2.5 text-left transition-colors ${
                              msg.media.viewed
                                ? 'bg-black/20 opacity-60 cursor-default'
                                : 'bg-black/30 hover:bg-black/45 cursor-pointer'
                            }`}
                          >
                            <Eye className="w-4 h-4 text-[#FBBF24] shrink-0" />
                            <div>
                              <p className="text-xs font-semibold">
                                {msg.media.viewed ? 'Foto geöffnet' : 'Foto (Einmalansicht)'}
                              </p>
                              <p className="text-[11px] opacity-75">
                                {msg.media.viewed
                                  ? 'Nicht mehr anzeigbar'
                                  : 'Tippen zum einmaligen Ansehen'}
                              </p>
                            </div>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setViewingMedia({
                                msgId: msg.id,
                                url: msg.media!.url,
                                caption: msg.media!.caption,
                              })
                            }
                            className="block overflow-hidden rounded-xl cursor-pointer"
                          >
                            <img
                              src={msg.media.url}
                              alt={msg.media.caption || 'Geteiltes Foto'}
                              className="max-w-[260px] max-h-[200px] w-full object-cover rounded-xl"
                            />
                          </button>
                        )}
                        {msg.media.caption && (
                          <p className="text-xs opacity-90">{msg.media.caption}</p>
                        )}
                      </div>
                    )}

                    {/* LOCATION */}
                    {msg.type === 'location' && msg.location && (() => {
                      const coordParts = msg.location.coords.split(',').map((s) => s.trim());
                      const latNum = Number(coordParts[0]);
                      const lonNum = Number(coordParts[1]);
                      const hasValidCoords =
                        coordParts.length === 2 &&
                        coordParts[0] !== '' &&
                        coordParts[1] !== '' &&
                        !isNaN(latNum) &&
                        !isNaN(lonNum);
                      const osmHref = hasValidCoords
                        ? `https://www.openstreetmap.org/?mlat=${encodeURIComponent(
                            coordParts[0]
                          )}&mlon=${encodeURIComponent(
                            coordParts[1]
                          )}#map=16/${encodeURIComponent(
                            coordParts[0]
                          )}/${encodeURIComponent(coordParts[1])}`
                        : `https://www.openstreetmap.org/search?query=${encodeURIComponent(
                            msg.location.address || msg.location.label
                          )}`;
                      return (
                      <div className="w-64 space-y-2">
                        <a
                          href={osmHref}
                          target="_blank"
                          rel="noreferrer"
                          className="h-24 rounded-xl bg-gradient-to-br from-slate-800 to-indigo-950 border border-white/10 flex flex-col items-center justify-center relative overflow-hidden hover:border-[#8B9BFF]/60 transition-colors"
                        >
                          <MapPin className="w-6 h-6 text-[#FBBF24]" />
                          <span className="text-[10px] text-slate-300 mt-1 font-mono">
                            {msg.location.coords}
                          </span>
                          {msg.location.liveMinutes && (
                            <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-medium">
                              Live · {msg.location.liveMinutes} Min.
                            </span>
                          )}
                        </a>
                        <div>
                          <p className="text-xs font-semibold">{msg.location.label}</p>
                          <p className="text-[11px] opacity-80">{msg.location.address}</p>
                        </div>
                      </div>
                      );
                    })()}

                    {/* POLL */}
                    {msg.type === 'poll' && msg.poll && (
                      <div className="w-64 sm:w-72 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#FBBF24]">
                            <BarChart2 className="w-3.5 h-3.5" />
                            Umfrage {msg.poll.anonymous ? '· Anonym' : ''}
                          </span>
                        </div>
                        <p className="text-sm font-semibold leading-snug">
                          {msg.poll.question}
                        </p>
                        <div className="space-y-1.5">
                          {(() => {
                            const totalVotes = msg.poll.options.reduce(
                              (sum, o) => sum + o.votes,
                              0
                            );
                            return msg.poll.options.map((opt) => {
                              const pct =
                                totalVotes > 0
                                  ? Math.round((opt.votes / totalVotes) * 100)
                                  : 0;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => handleVotePoll(msg.id, opt.id)}
                                  className={`w-full relative overflow-hidden rounded-xl px-3 py-2 text-left border transition-colors cursor-pointer ${
                                    opt.votedByMe
                                      ? 'border-[#FBBF24] bg-black/30'
                                      : 'border-white/15 bg-black/20 hover:bg-black/30'
                                  }`}
                                >
                                  <div
                                    className="absolute inset-y-0 left-0 bg-[#8B9BFF]/25 transition-all"
                                    style={{ width: `${pct}%` }}
                                  />
                                  <div className="relative flex items-center justify-between gap-2 text-xs">
                                    <span className="font-medium flex items-center gap-1.5">
                                      {opt.votedByMe && (
                                        <Check className="w-3.5 h-3.5 text-[#FBBF24]" />
                                      )}
                                      {opt.label}
                                    </span>
                                    <span className="tabular-nums opacity-85">
                                      {pct}% ({opt.votes})
                                    </span>
                                  </div>
                                </button>
                              );
                            });
                          })()}
                        </div>
                      </div>
                    )}

                    {/* EVENT RSVP + ICS */}
                    {msg.type === 'event' && msg.event && (
                      <div className="w-64 sm:w-72 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#8B9BFF]">
                            <Calendar className="w-3.5 h-3.5" />
                            Termin &amp; Zusage
                          </span>
                          <div className="flex items-center gap-2.5">
                            <button
                              type="button"
                              onClick={() => openEmailForMessage(msg)}
                              className="inline-flex items-center gap-1 text-[11px] text-[#8B9BFF] hover:underline cursor-pointer"
                              title="Einladung per E-Mail senden"
                            >
                              <Mail className="w-3 h-3" />
                              <span>E-Mail</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                downloadICSFile(
                                  msg.event!.title,
                                  msg.event!.dateISO,
                                  msg.event!.location
                                )
                              }
                              className="inline-flex items-center gap-1 text-[11px] text-[#FBBF24] hover:underline cursor-pointer"
                              title="Als .ics Kalenderdatei speichern"
                            >
                              <Download className="w-3 h-3" />
                              <span>.ics</span>
                            </button>
                          </div>
                        </div>

                        <div>
                          <p className="text-sm font-bold leading-snug">{msg.event.title}</p>
                          <p className="text-xs opacity-85 mt-0.5">{msg.event.displayDate}</p>
                          <p className="text-xs opacity-75">{msg.event.location}</p>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5 pt-1">
                          {(
                            [
                              { id: 'yes', label: 'Zusage', count: msg.event.rsvp.yes.length },
                              { id: 'maybe', label: 'Evtl.', count: msg.event.rsvp.maybe.length },
                              { id: 'no', label: 'Absage', count: msg.event.rsvp.no.length },
                            ] as const
                          ).map((btn) => {
                            const me = profile.name || 'Ich';
                            const active =
                              msg.event!.rsvp[btn.id].includes(me) ||
                              msg.event!.rsvp[btn.id].includes('Ich');
                            return (
                              <button
                                key={btn.id}
                                type="button"
                                onClick={() => handleRSVP(msg.id, btn.id)}
                                className={`px-2 py-1.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[#6366F1] border-[#8B9BFF] text-white'
                                    : 'bg-black/25 border-white/12 text-slate-200 hover:bg-black/40'
                                }`}
                              >
                                {btn.label} ({btn.count})
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* EXPENSE */}
                    {msg.type === 'expense' && msg.expense && (
                      <div className="w-64 sm:w-72 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#FBBF24]">
                            <Wallet className="w-3.5 h-3.5" />
                            Geteilte Ausgabe
                          </span>
                          <span className="text-sm font-bold tabular-nums">
                            {msg.expense.amount.toFixed(2)} €
                          </span>
                        </div>
                        <p className="text-sm font-semibold">{msg.expense.title}</p>
                        <p className="text-xs opacity-80">
                          Bezahlt von <strong>{msg.expense.paidBy}</strong> · aufgeteilt auf{' '}
                          {msg.expense.splitBetween.length} Personen (je{' '}
                          <span className="tabular-nums">
                            {(
                              msg.expense.amount /
                              Math.max(1, msg.expense.splitBetween.length)
                            ).toFixed(2)}{' '}
                            €
                          </span>
                          )
                        </p>
                      </div>
                    )}

                    {/* Translated Text */}
                    {msg.translatedText && (
                      <div className="mt-2 pt-1.5 border-t border-white/15 text-xs opacity-90">
                        <span className="text-[10px] uppercase tracking-wider text-[#FBBF24] block">
                          Übersetzung
                        </span>
                        {msg.translatedText}
                      </div>
                    )}

                    {/* Reminder Badge */}
                    {msg.reminderText && (
                      <div className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-[#FBBF24]">
                        <Bell className="w-3 h-3" />
                        <span>{msg.reminderText}</span>
                      </div>
                    )}
                  </>
                )}

                {/* Meta Row (Time + Ticks) */}
                <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] opacity-75">
                  {msg.disappearing && <Clock className="w-2.5 h-2.5" />}
                  <span className="tabular-nums">{msg.time}</span>
                  {msg.isMe && !msg.deletedForAll && (
                    <span>
                      {msg.status === 'sent' && <Check className="w-3.5 h-3.5" />}
                      {msg.status === 'delivered' && <CheckCheck className="w-3.5 h-3.5" />}
                      {msg.status === 'read' && (
                        <CheckCheck className="w-3.5 h-3.5 text-sky-300" />
                      )}
                    </span>
                  )}
                </div>
              </div>

              {/* Reactions Row */}
              {msg.reactions && Object.keys(msg.reactions).length > 0 && !msg.deletedForAll && (
                <div className="flex flex-wrap gap-1 mt-1 px-1">
                  {Object.entries(msg.reactions).map(([emoji, users]) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => handleToggleReaction(msg.id, emoji)}
                      className={`px-2 py-0.5 rounded-full text-xs border transition-colors cursor-pointer ${
                        users.includes('Ich')
                          ? 'bg-[#6366F1]/25 border-[#8B9BFF] text-white'
                          : 'bg-[#131726] border-white/10 text-slate-200'
                      }`}
                    >
                      {emoji} <span className="tabular-nums">{users.length}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Hover / Tap Quick Actions */}
              {!msg.deletedForAll && (
                <div
                  className={`mt-1 flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity ${
                    activeActionMsgId === msg.id ? 'opacity-100' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setReplyTo(msg)}
                    title="Antworten"
                    className="p-1 rounded-lg bg-[#131726] border border-white/10 text-slate-300 hover:text-white cursor-pointer"
                  >
                    <Reply className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTranslateMessage(msg)}
                    title="Übersetzen"
                    className="p-1 rounded-lg bg-[#131726] border border-white/10 text-slate-300 hover:text-white cursor-pointer"
                  >
                    <Languages className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if ('Notification' in window && Notification.permission === 'default') {
                        Notification.requestPermission().catch(() => {});
                      }
                      onUpdateMessage(chat.id, msg.id, (m) => ({
                        ...m,
                        reminderText: 'Erinnerung: Morgen 08:00 Uhr',
                      }));
                      onNotify('Wecker-Erinnerung für morgen 08:00 Uhr gespeichert.');
                    }}
                    title="Erinnere mich morgen 8 Uhr"
                    className="p-1 rounded-lg bg-[#131726] border border-white/10 text-slate-300 hover:text-[#FBBF24] cursor-pointer"
                  >
                    <Bell className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEmailForMessage(msg)}
                    title="Per E-Mail senden"
                    className="p-1 rounded-lg bg-[#131726] border border-white/10 text-slate-300 hover:text-[#8B9BFF] cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveActionMsgId(activeActionMsgId === msg.id ? null : msg.id)
                    }
                    title="Reagieren"
                    className="p-1 rounded-lg bg-[#131726] border border-white/10 text-slate-300 hover:text-white cursor-pointer"
                  >
                    <Smile className="w-3.5 h-3.5" />
                  </button>
                  {msg.isMe && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateMessage(chat.id, msg.id, (m) => ({
                          ...m,
                          deletedForAll: true,
                        }))
                      }
                      title="Für alle löschen"
                      className="p-1 rounded-lg bg-[#131726] border border-white/10 text-rose-400 hover:bg-rose-500/20 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}

              {activeActionMsgId === msg.id && (
                <div className="mt-1 px-2 py-1 rounded-full bg-[#131726] border border-white/15 flex items-center gap-1 shadow-xl z-20">
                  {QUICK_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => handleToggleReaction(msg.id, em)}
                      className="w-7 h-7 rounded-full hover:bg-white/10 text-sm cursor-pointer"
                    >
                      {em}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>

      {/* Composer Area */}
      <footer className="px-3 sm:px-5 py-3 border-t border-white/8 bg-[#0B0E17]/95 relative z-20 shrink-0">
        {/* Reply Bar */}
        {replyTo && (
          <div className="mb-2 px-3 py-2 rounded-xl bg-[#131726] border border-white/10 flex items-center justify-between gap-2 text-xs">
            <div className="min-w-0">
              <p className="font-semibold text-[#8B9BFF]">
                Antwort an {replyTo.isMe ? 'dich' : replyTo.senderName}
              </p>
              <p className="text-slate-400 truncate">{replyTo.text}</p>
            </div>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              className="p-1 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Emoji Drawer */}
        {showEmojiPicker && (
          <div className="mb-2 p-2.5 rounded-2xl bg-[#131726] border border-white/10 flex flex-wrap gap-1.5">
            {['😀', '😂', '🥰', '🎉', '🔥', '👍', '🙏', '✨', '🥳', '🍕', '☕', '🚀', '💜', '⭐'].map(
              (em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setInputText((prev) => prev + em)}
                  className="w-9 h-9 rounded-xl hover:bg-white/10 text-lg cursor-pointer"
                >
                  {em}
                </button>
              )
            )}
          </div>
        )}

        {/* "+" StarYak Widgets Menu */}
        {showPlusMenu && (
          <div className="mb-2.5 p-3 rounded-2xl bg-[#131726] border border-white/12 shadow-2xl grid grid-cols-2 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                setShowPlusMenu(false);
                setWidgetModal('starnote');
              }}
              className="px-3 py-2.5 rounded-xl bg-[#0B0E17] hover:bg-white/8 border border-white/8 flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer text-left"
            >
              <StickyNote className="w-4 h-4 text-[#FBBF24] shrink-0" />
              <span>Sternzettel</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowPlusMenu(false);
                setWidgetModal('poll');
              }}
              className="px-3 py-2.5 rounded-xl bg-[#0B0E17] hover:bg-white/8 border border-white/8 flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer text-left"
            >
              <BarChart2 className="w-4 h-4 text-[#8B9BFF] shrink-0" />
              <span>Umfrage</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowPlusMenu(false);
                setWidgetModal('event');
              }}
              className="px-3 py-2.5 rounded-xl bg-[#0B0E17] hover:bg-white/8 border border-white/8 flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer text-left"
            >
              <Calendar className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Termin &amp; Zusage</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowPlusMenu(false);
                setWidgetModal('expense');
              }}
              className="px-3 py-2.5 rounded-xl bg-[#0B0E17] hover:bg-white/8 border border-white/8 flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer text-left"
            >
              <Wallet className="w-4 h-4 text-[#FBBF24] shrink-0" />
              <span>Wer schuldet wem?</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowPlusMenu(false);
                setWidgetModal('photo');
              }}
              className="px-3 py-2.5 rounded-xl bg-[#0B0E17] hover:bg-white/8 border border-white/8 flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer text-left"
            >
              <ImageIcon className="w-4 h-4 text-pink-400 shrink-0" />
              <span>Foto / Einmalansicht</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowPlusMenu(false);
                setWidgetModal('location');
              }}
              className="px-3 py-2.5 rounded-xl bg-[#0B0E17] hover:bg-white/8 border border-white/8 flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer text-left"
            >
              <MapPin className="w-4 h-4 text-sky-400 shrink-0" />
              <span>Live-Standort</span>
            </button>
          </div>
        )}

        <form onSubmit={handleSendText} className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPlusMenu((v) => !v)}
            aria-label="StarYak Extras öffnen"
            className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
              showPlusMenu
                ? 'bg-[#6366F1] text-white'
                : 'bg-[#131726] border border-white/10 text-slate-300 hover:text-white'
            }`}
          >
            <Plus className="w-5 h-5" />
          </button>

          {isRecording ? (
            <div className="flex-1 px-4 py-2.5 rounded-full bg-rose-500/15 border border-rose-400/40 flex items-center justify-between text-sm text-rose-200">
              <span className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
                <span>Aufnahme läuft…</span>
              </span>
              <span className="font-mono tabular-nums">{formatVoiceDuration(recordSeconds)}</span>
            </div>
          ) : (
            <div className="flex-1 flex items-center rounded-full bg-[#131726] border border-white/10 focus-within:border-[#8B9BFF]/60 px-3.5">
              <button
                type="button"
                onClick={() => setShowEmojiPicker((v) => !v)}
                aria-label="Emoji einfügen"
                className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
              >
                <Smile className="w-5 h-5" />
              </button>
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={
                  chat.isChannel
                    ? 'In Kanal posten…'
                    : `Nachricht an ${chat.name}…`
                }
                className="flex-1 bg-transparent py-2.5 px-2 text-sm text-white placeholder:text-slate-500 focus:outline-none"
              />
            </div>
          )}

          {inputText.trim() ? (
            <button
              type="submit"
              aria-label="Nachricht senden"
              className="w-10 h-10 rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] text-white flex items-center justify-center shadow-lg shadow-indigo-500/25 hover:brightness-110 transition-all cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleToggleVoiceRecord}
              aria-label={isRecording ? 'Aufnahme beenden und senden' : 'Sprachnachricht aufnehmen'}
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-all cursor-pointer shrink-0 ${
                isRecording
                  ? 'bg-rose-500 text-white shadow-lg shadow-rose-500/30'
                  : 'bg-[#131726] border border-white/10 text-[#8B9BFF] hover:bg-[#191F33]'
              }`}
            >
              {isRecording ? <Square className="w-4 h-4 fill-white" /> : <Mic className="w-5 h-5" />}
            </button>
          )}
        </form>
      </footer>

      {/* View-Once / Lightbox Media Modal */}
      {viewingMedia && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex flex-col items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#131726] border border-white/15 rounded-3xl overflow-hidden shadow-2xl">
            <div className="px-4 py-3 flex items-center justify-between border-b border-white/10">
              <span className="text-xs font-medium text-[#FBBF24] flex items-center gap-1.5">
                {viewingMedia.viewOnce ? (
                  <>
                    <Eye className="w-4 h-4" />
                    Einmalansicht – schließt sich nach dem Beenden
                  </>
                ) : (
                  'Fotoansicht'
                )}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (viewingMedia.viewOnce) {
                    onUpdateMessage(chat.id, viewingMedia.msgId, (m) => ({
                      ...m,
                      media: m.media ? { ...m.media, viewed: true } : undefined,
                    }));
                  }
                  setViewingMedia(null);
                }}
                className="p-1.5 rounded-full hover:bg-white/10 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={viewingMedia.url}
              alt={viewingMedia.caption || 'Foto'}
              className="w-full max-h-[65vh] object-contain bg-black"
            />
            {viewingMedia.caption && (
              <p className="px-4 py-3 text-sm text-slate-200">{viewingMedia.caption}</p>
            )}
          </div>
        </div>
      )}

      {/* Widget Creation Modals */}
      {widgetModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#131726] border border-white/12 rounded-3xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display font-bold text-lg text-white">
                {widgetModal === 'starnote' && 'Goldener Sternzettel'}
                {widgetModal === 'poll' && 'Umfrage erstellen'}
                {widgetModal === 'event' && 'Termin & Zusage planen'}
                {widgetModal === 'expense' && 'Wer schuldet wem?'}
                {widgetModal === 'photo' && 'Foto senden'}
                {widgetModal === 'location' && 'Live-Standort teilen'}
              </h3>
              <button
                type="button"
                onClick={() => setWidgetModal(null)}
                className="p-1.5 rounded-full hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {widgetModal === 'starnote' && (
              <form onSubmit={handleSaveStarNote} className="space-y-4">
                <p className="text-xs text-slate-400">
                  Dieser goldene Zettel bleibt dauerhaft oben in diesem Chat angepinnt (z. B. für WLAN-Passwort, Einkaufsliste oder Treffpunkt).
                </p>
                <textarea
                  rows={3}
                  value={starNoteDraft}
                  onChange={(e) => setStarNoteDraft(e.target.value)}
                  placeholder="Notiz eingeben…"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-[#FBBF24]/40 text-sm text-white placeholder:text-slate-500 focus:outline-none"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="flex-1 py-2.5 rounded-full bg-[#FBBF24] text-slate-950 font-semibold text-sm cursor-pointer"
                  >
                    Anpinnen
                  </button>
                </div>
              </form>
            )}

            {widgetModal === 'poll' && (
              <form onSubmit={handleCreatePoll} className="space-y-3">
                <input
                  type="text"
                  value={pollQuestion}
                  onChange={(e) => setPollQuestion(e.target.value)}
                  placeholder="Frage eingeben (z. B. Wann treffen wir uns?)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-[#8B9BFF]"
                  required
                />
                {pollOptions.map((opt, idx) => (
                  <input
                    key={idx}
                    type="text"
                    value={opt}
                    onChange={(e) =>
                      setPollOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                    }
                    placeholder={`Option ${idx + 1}`}
                    className="w-full px-3.5 py-2 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-[#8B9BFF]"
                    required={idx < 2}
                  />
                ))}
                {pollOptions.length < 5 && (
                  <button
                    type="button"
                    onClick={() => setPollOptions((prev) => [...prev, ''])}
                    className="text-xs text-[#8B9BFF] hover:underline cursor-pointer"
                  >
                    + Weitere Option hinzufügen
                  </button>
                )}
                <label className="flex items-center gap-2 text-xs text-slate-300 pt-1">
                  <input
                    type="checkbox"
                    checked={pollAnonymous}
                    onChange={(e) => setPollAnonymous(e.target.checked)}
                    className="rounded"
                  />
                  <span>Anonyme Abstimmung</span>
                </label>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] text-white font-semibold text-sm cursor-pointer"
                >
                  Umfrage posten
                </button>
              </form>
            )}

            {widgetModal === 'event' && (
              <form onSubmit={handleCreateEvent} className="space-y-3">
                <input
                  type="text"
                  value={eventTitle}
                  onChange={(e) => setEventTitle(e.target.value)}
                  placeholder="Titel des Termins"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-[#8B9BFF]"
                  required
                />
                <input
                  type="datetime-local"
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-[#8B9BFF]"
                  required
                />
                <input
                  type="text"
                  value={eventLocation}
                  onChange={(e) => setEventLocation(e.target.value)}
                  placeholder="Ort (optional)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-[#8B9BFF]"
                />
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] text-white font-semibold text-sm cursor-pointer"
                >
                  Termin senden
                </button>
              </form>
            )}

            {widgetModal === 'expense' && (
              <div className="space-y-4">
                {expensesSummary.settlements.length > 0 && (
                  <div className="p-3 rounded-2xl bg-[#0B0E17] border border-white/10 space-y-1.5">
                    <p className="text-xs font-semibold text-[#FBBF24]">
                      Aktueller Ausgleich ({expensesSummary.total.toFixed(2)} € gesamt)
                    </p>
                    {expensesSummary.settlements.map((s, idx) => (
                      <p key={idx} className="text-xs text-slate-200">
                        • <strong>{s.from}</strong> schuldet <strong>{s.to}</strong>{' '}
                        <span className="text-emerald-400 font-semibold tabular-nums">
                          {s.amount.toFixed(2)} €
                        </span>
                      </p>
                    ))}
                  </div>
                )}

                <form onSubmit={handleCreateExpense} className="space-y-3">
                  <input
                    type="text"
                    value={expenseTitle}
                    onChange={(e) => setExpenseTitle(e.target.value)}
                    placeholder="Wofür? (z. B. Pizza & Getränke)"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-[#8B9BFF]"
                    required
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={expenseAmount}
                      onChange={(e) => setExpenseAmount(e.target.value)}
                      placeholder="Betrag (€)"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-[#8B9BFF]"
                      required
                    />
                    <select
                      value={expensePaidBy}
                      onChange={(e) => setExpensePaidBy(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none"
                    >
                      {(chat.participants.length > 0 ? chat.participants : ['Ich', chat.name]).map(
                        (p) => (
                          <option key={p} value={p}>
                            Bezahlt: {p}
                          </option>
                        )
                      )}
                    </select>
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] text-white font-semibold text-sm cursor-pointer"
                  >
                    Ausgabe eintragen
                  </button>
                </form>
              </div>
            )}

            {widgetModal === 'photo' && (
              <form onSubmit={handleSendPhoto} className="space-y-3">
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full py-3 rounded-xl bg-[#0B0E17] border border-dashed border-white/20 text-xs text-slate-300 hover:border-[#8B9BFF] cursor-pointer"
                  >
                    {photoUrl ? 'Anderes Bild vom Gerät wählen…' : 'Bild vom Gerät auswählen…'}
                  </button>
                </div>

                {photoUrl && (
                  <img
                    src={photoUrl}
                    alt="Vorschau"
                    className="w-full h-36 object-cover rounded-xl border border-white/10"
                  />
                )}

                <input
                  type="text"
                  value={photoCaption}
                  onChange={(e) => setPhotoCaption(e.target.value)}
                  placeholder="Bildunterschrift (optional)"
                  className="w-full px-3.5 py-2 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none"
                />

                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={photoViewOnce}
                    onChange={(e) => setPhotoViewOnce(e.target.checked)}
                  />
                  <span>Als Einmalansicht senden (verschwindet nach dem Öffnen)</span>
                </label>

                <button
                  type="submit"
                  disabled={!photoUrl}
                  className="w-full py-2.5 rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] disabled:opacity-50 text-white font-semibold text-sm cursor-pointer"
                >
                  Foto senden
                </button>
              </form>
            )}

            {widgetModal === 'location' && (
              <form onSubmit={handleSendLocation} className="space-y-3">
                <div className="p-3 rounded-xl bg-[#0B0E17] border border-white/10 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="text-slate-300 font-medium">GPS-Position</p>
                    <p className="text-slate-400 font-mono truncate">
                      {locLoading
                        ? 'Standort wird ermittelt…'
                        : locCoords || 'Noch keine Koordinaten'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={detectGeolocation}
                    disabled={locLoading}
                    className="px-3 py-1.5 rounded-lg bg-[#6366F1]/20 text-[#8B9BFF] hover:text-white shrink-0 cursor-pointer"
                  >
                    Aktualisieren
                  </button>
                </div>

                {locError && <p className="text-xs text-amber-300">{locError}</p>}

                <input
                  type="text"
                  value={locLabel}
                  onChange={(e) => setLocLabel(e.target.value)}
                  placeholder="Bezeichnung (z. B. Treffpunkt)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none"
                />
                <input
                  type="text"
                  value={locAddress}
                  onChange={(e) => setLocAddress(e.target.value)}
                  placeholder="Adresse oder Koordinaten"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none"
                />
                <select
                  value={locMinutes}
                  onChange={(e) => setLocMinutes(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none"
                >
                  <option value={15}>Live-Standort für 15 Minuten teilen</option>
                  <option value={60}>Live-Standort für 1 Stunde teilen</option>
                  <option value={480}>Live-Standort für 8 Stunden teilen</option>
                </select>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] text-white font-semibold text-sm cursor-pointer"
                >
                  Standort teilen
                </button>
              </form>
            )}
          </div>
        </div>
      )}
      {/* Firebase Email Composer Modal */}
      {emailModalMsg && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#131726] border border-white/12 rounded-3xl p-5 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display font-bold text-base text-white flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#FBBF24]" />
                <span>Per E-Mail senden</span>
              </h3>
              <button
                type="button"
                onClick={() => setEmailModalMsg(null)}
                className="p-1.5 rounded-full hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSendViaFirebaseEmail} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Empfänger-E-Mail</label>
                <input
                  type="email"
                  value={emailTo}
                  onChange={(e) => setEmailTo(e.target.value)}
                  placeholder="empfaenger@domain.de"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-[#8B9BFF]"
                  required
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Betreff</label>
                <input
                  type="text"
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-[#8B9BFF]"
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Nachricht</label>
                <textarea
                  rows={4}
                  value={emailBody}
                  onChange={(e) => setEmailBody(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-[#8B9BFF] resize-none"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={emailSending}
                className="w-full py-2.5 rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] disabled:opacity-60 text-white font-semibold text-sm cursor-pointer"
              >
                {emailSending ? 'Wird gesendet…' : 'Per E-Mail senden'}
              </button>
              {emailTo.trim().includes('@') && (
                <a
                  href={buildMailtoHref(emailTo.trim(), emailSubject.trim(), emailBody.trim())}
                  className="block text-center text-xs text-[#8B9BFF] hover:underline pt-1"
                >
                  Direkt in eigener E-Mail-App öffnen
                </a>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Report / Meldefunktion Modal */}
      {reportModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setReportModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-[#131726] border border-rose-500/30 p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Flag className="w-4 h-4 text-rose-400" />
                <span>Chat / Kontakt melden</span>
              </h3>
              <button
                type="button"
                onClick={() => setReportModalOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Wenn du dich unwohl fühlst oder jemand gegen die StarYak-Regeln verstößt, kannst du{' '}
              <strong className="text-white">{chat.name}</strong> hier direkt melden.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setReportModalOpen(false);
                setReportDetails('');
                onNotify(
                  `Meldung zu „${chat.name}“ (${reportReason}) wurde an das StarYak Sicherheitsteam übermittelt.`
                );
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs text-slate-300 mb-1">Grund</label>
                <select
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-rose-400"
                >
                  <option value="Unangemessene Nachricht / Belästigung">
                    Unangemessene Nachricht / Belästigung
                  </option>
                  <option value="Unbekannter Kontakt / Spam">Unbekannter Kontakt / Spam</option>
                  <option value="Verdächtiger Link oder Betrug">
                    Verdächtiger Link oder Betrug
                  </option>
                  <option value="Sonstiger Verstoß gegen Jugendschutz">
                    Sonstiger Verstoß gegen Jugendschutz
                  </option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Optionale Hinweise
                </label>
                <textarea
                  rows={3}
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  placeholder="Was ist passiert?"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/12 text-sm text-white focus:outline-none focus:border-rose-400 resize-none"
                />
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setReportModalOpen(false)}
                  className="flex-1 py-2.5 rounded-full bg-[#1E2438] text-slate-300 text-sm font-medium cursor-pointer"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold cursor-pointer"
                >
                  Jetzt melden
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
