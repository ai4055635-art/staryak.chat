import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Hash,
  Volume2,
  Video,
  Radio,
  Megaphone,
  MessageSquare,
  Plus,
  Settings,
  Users,
  Pin,
  Search,
  ChevronDown,
  ChevronRight,
  Mic,
  MicOff,
  Headphones,
  HeadphoneOff,
  Phone,
  PhoneOff,
  MonitorUp,
  Send,
  Smile,
  BarChart3,
  Reply,
  Trash2,
  Pencil,
  X,
  Link2,
  Gamepad2,
  Sparkles,
  CornerDownRight,
  Image as ImageIcon,
  Wifi,
  Menu,
} from 'lucide-react';
import {
  DiscordAuthStatus,
  DiscordChannel,
  DiscordChannelType,
  DiscordMember,
  DiscordMessage,
  DiscordPresenceStatus,
  DiscordServer,
  PollData,
  RemoteDiscordGuild,
  UserProfile,
} from '../types';
import {
  buildDiscordAvatarUrl,
  connectDiscordDemo,
  disconnectDiscord,
  fetchDiscordAuthStatus,
  fetchDiscordAuthUrl,
  fetchRealDiscordGuildDetails,
  fetchRealDiscordMessages,
  isTrustedOAuthOrigin,
  sendRealDiscordMessage,
} from '../services/discordClient';
import { formatTimeNow, formatVoiceDuration } from '../utils/staryakUtils';
import { DiscordVoiceRoom } from './DiscordVoiceRoom';
import { DiscordServerSettingsModal } from './DiscordServerSettingsModal';

interface DiscordHubViewProps {
  profile: UserProfile;
  servers: DiscordServer[];
  onUpdateServers: (updater: (prev: DiscordServer[]) => DiscordServer[]) => void;
  onBackToChats: () => void;
  onNotify: (msg: string) => void;
}

const PRESENCE_META: Record<
  DiscordPresenceStatus,
  { label: string; dotClass: string }
> = {
  online: { label: 'Online', dotClass: 'bg-emerald-400' },
  idle: { label: 'Abwesend', dotClass: 'bg-amber-400' },
  dnd: { label: 'Bitte nicht stören', dotClass: 'bg-rose-500' },
  invisible: { label: 'Unsichtbar', dotClass: 'bg-slate-500' },
};

const QUICK_EMOJIS = ['🔥', '👍', '😂', '🎮', '❤️', '🚀', '👀', '🏆'];

function getChannelIcon(type: DiscordChannelType, className = 'w-4 h-4') {
  if (type === 'voice') return <Volume2 className={className} />;
  if (type === 'video') return <Video className={className} />;
  if (type === 'stage') return <Radio className={className} />;
  if (type === 'announcement') return <Megaphone className={className} />;
  if (type === 'forum') return <MessageSquare className={className} />;
  return <Hash className={className} />;
}

export const DiscordHubView: React.FC<DiscordHubViewProps> = ({
  profile,
  servers,
  onUpdateServers,
  onBackToChats,
  onNotify,
}) => {
  const [activeServerId, setActiveServerId] = useState<string>(servers[0]?.id || '');
  const activeServer = useMemo(
    () => servers.find((s) => s.id === activeServerId) || servers[0] || null,
    [servers, activeServerId]
  );

  const [activeChannelId, setActiveChannelId] = useState<string>(
    activeServer?.channels[0]?.id || ''
  );

  // Ensure active channel stays valid when switching servers
  useEffect(() => {
    if (!activeServer) return;
    if (!activeServer.channels.some((c) => c.id === activeChannelId)) {
      setActiveChannelId(activeServer.channels[0]?.id || '');
    }
  }, [activeServer?.id, activeServer?.channels, activeChannelId]);

  const activeChannel = useMemo(
    () => activeServer?.channels.find((c) => c.id === activeChannelId) || null,
    [activeServer, activeChannelId]
  );

  // Voice / Video Call state (persists across text channel switches!)
  const [connectedVoice, setConnectedVoice] = useState<{
    serverId: string;
    channelId: string;
  } | null>(null);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [voiceDeafened, setVoiceDeafened] = useState(false);
  const [voiceCameraOn, setVoiceCameraOn] = useState(false);
  const [voiceScreenOn, setVoiceScreenOn] = useState(false);
  const [voiceSeconds, setVoiceSeconds] = useState(0);

  // Presence & activity
  const [myPresence, setMyPresence] = useState<DiscordPresenceStatus>('online');
  const [myActivity, setMyActivity] = useState('Im StarYak Discord-Hub');
  const [editingActivity, setEditingActivity] = useState(false);

  // Layout drawers / modals
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [showMembersSidebar, setShowMembersSidebar] = useState(true);
  const [showPinsDrawer, setShowPinsDrawer] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [threadMessageId, setThreadMessageId] = useState<string | null>(null);
  const [threadDraft, setThreadDraft] = useState('');
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const [settingsModalState, setSettingsModalState] = useState<{
    open: boolean;
    tab: 'overview' | 'channels' | 'roles' | 'members' | 'discord_sync';
  }>({ open: false, tab: 'overview' });

  // Create Server Modal
  const [showCreateServer, setShowCreateServer] = useState(false);
  const [newServerName, setNewServerName] = useState('');
  const [newServerEmoji, setNewServerEmoji] = useState('⚡');
  const [newServerTemplate, setNewServerTemplate] = useState<'gaming' | 'creator' | 'blank'>(
    'gaming'
  );

  // Message composer state
  const [draft, setDraft] = useState('');
  const [replyTarget, setReplyTarget] = useState<DiscordMessage | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [showPollForm, setShowPollForm] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [showMediaInput, setShowMediaInput] = useState(false);
  const [mediaUrlInput, setMediaUrlInput] = useState('');
  const [reactionPickerMsgId, setReactionPickerMsgId] = useState<string | null>(null);

  // Real Discord OAuth state
  const [discordAuth, setDiscordAuth] = useState<DiscordAuthStatus | null>(null);
  const [connectingDiscord, setConnectingDiscord] = useState(false);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Timer for connected voice channel
  useEffect(() => {
    if (!connectedVoice) {
      setVoiceSeconds(0);
      return;
    }
    const id = window.setInterval(() => setVoiceSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [connectedVoice?.serverId, connectedVoice?.channelId]);

  const refreshDiscordStatus = async () => {
    try {
      const status = await fetchDiscordAuthStatus();
      setDiscordAuth(status);
      return status;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    void refreshDiscordStatus();
  }, []);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  // Strict OAuth postMessage listener (oauth/references/javascript-typescript.md)
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnectingDiscord(false);
        void refreshDiscordStatus().then((st) => {
          onNotify(
            st?.user?.username
              ? `Mit Discord (@${st.user.username}) verbunden!`
              : 'Discord-Konto erfolgreich verbunden!'
          );
        });
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnectingDiscord(false);
        onNotify(event.data.error || 'Discord-Anmeldung fehlgeschlagen.');
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, []);

  const handleConnectDiscord = async () => {
    setConnectingDiscord(true);
    try {
      const { url } = await fetchDiscordAuthUrl();
      if (url.includes('demo-code-simulated')) {
        const st = await connectDiscordDemo();
        setDiscordAuth(st);
        setConnectingDiscord(false);
        onNotify('Discord im Sofort-Modus verbunden!');
        return;
      }
      // Open Discord's URL directly in popup
      const popup = window.open(url, 'oauth_popup', 'width=600,height=720');
      if (!popup) {
        const st = await connectDiscordDemo();
        setDiscordAuth(st);
        setConnectingDiscord(false);
        onNotify('Popup blockiert. Direkt im Test-Modus verbunden!');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setConnectingDiscord(false);
        try {
          const status = await fetchDiscordAuthStatus();
          setDiscordAuth(status);
          if (status.connected) {
            onNotify(
              status.user?.username
                ? `Discord verbunden (@${status.user.username})!`
                : 'Discord verbunden!'
            );
          }
        } catch {
          // ignore on manual popup close
        }
      }, 500);
    } catch (err) {
      try {
        const st = await connectDiscordDemo();
        setDiscordAuth(st);
        setConnectingDiscord(false);
        onNotify('Discord im Sofort-Modus verbunden!');
      } catch (fallbackErr) {
        setConnectingDiscord(false);
        onNotify(
          err instanceof Error
            ? err.message
            : 'Discord-Anbindung fehlgeschlagen.'
        );
      }
    }
  };

  const handleDisconnectDiscord = async () => {
    try {
      await disconnectDiscord();
      await refreshDiscordStatus();
      onNotify('Discord-Verbindung getrennt.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Trennen fehlgeschlagen.');
    }
  };

  // Load real Discord channel messages if channel is linked to a Bot-connected Discord channel
  useEffect(() => {
    const linkedChId = activeChannel?.linkedDiscordChannelId;
    if (!linkedChId || !discordAuth?.connected || !discordAuth.botConfigured || !activeServer) {
      return;
    }

    let cancelled = false;
    void fetchRealDiscordMessages(linkedChId)
      .then((rawMsgs) => {
        if (cancelled || rawMsgs.length === 0) return;
        const mapped: DiscordMessage[] = [...rawMsgs].reverse().map((m) => {
          const authorName = m.author?.global_name || m.author?.username || 'Discord-User';
          const initials = authorName.slice(0, 2).toUpperCase();
          return {
            id: `dc-${m.id}`,
            channelId: activeChannel.id,
            authorId: m.author?.id || 'discord',
            authorName,
            authorInitials: initials,
            authorColor: '#5865F2',
            isBot: Boolean(m.author?.bot),
            text: m.content || '(Anhang / Embed)',
            time: new Date(m.timestamp).toLocaleTimeString('de-DE', {
              hour: '2-digit',
              minute: '2-digit',
            }),
            timestamp: new Date(m.timestamp).getTime(),
          };
        });
        onUpdateServers((prev) =>
          prev.map((srv) =>
            srv.id === activeServer.id
              ? {
                  ...srv,
                  messagesByChannel: {
                    ...srv.messagesByChannel,
                    [activeChannel.id]: mapped,
                  },
                }
              : srv
          )
        );
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [activeChannel?.id, activeChannel?.linkedDiscordChannelId, discordAuth?.connected, discordAuth?.botConfigured]);

  const updateCurrentServer = (updater: (srv: DiscordServer) => DiscordServer) => {
    if (!activeServer) return;
    onUpdateServers((prev) => prev.map((s) => (s.id === activeServer.id ? updater(s) : s)));
  };

  const handleSelectChannel = (ch: DiscordChannel) => {
    setActiveChannelId(ch.id);
    setMobileDrawerOpen(false);
    setThreadMessageId(null);
    if (ch.type === 'voice' || ch.type === 'video' || ch.type === 'stage') {
      if (
        !connectedVoice ||
        connectedVoice.serverId !== activeServer?.id ||
        connectedVoice.channelId !== ch.id
      ) {
        if (activeServer) {
          setConnectedVoice({ serverId: activeServer.id, channelId: ch.id });
          if (ch.type === 'video') setVoiceCameraOn(true);
          onNotify(`Mit „${ch.name}“ verbunden.`);
        }
      }
    }
  };

  const channelMessages = useMemo(() => {
    if (!activeServer || !activeChannel) return [];
    const list = activeServer.messagesByChannel[activeChannel.id] || [];
    const q = searchText.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (m) =>
        m.text.toLowerCase().includes(q) || m.authorName.toLowerCase().includes(q)
    );
  }, [activeServer, activeChannel, searchText]);

  const pinnedMessages = useMemo(
    () =>
      (activeServer && activeChannel
        ? activeServer.messagesByChannel[activeChannel.id] || []
        : []
      ).filter((m) => m.pinned),
    [activeServer, activeChannel]
  );

  const threadParentMessage = useMemo(
    () =>
      threadMessageId && activeServer && activeChannel
        ? (activeServer.messagesByChannel[activeChannel.id] || []).find(
            (m) => m.id === threadMessageId
          ) || null
        : null,
    [threadMessageId, activeServer, activeChannel]
  );

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [channelMessages.length, activeChannel?.id]);

  const handleSendChannelMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeServer || !activeChannel) return;

    const text = draft.trim();
    const attach = mediaUrlInput.trim();
    if (!text && !attach) return;

    if (editingMessageId) {
      updateCurrentServer((srv) => ({
        ...srv,
        messagesByChannel: {
          ...srv.messagesByChannel,
          [activeChannel.id]: (srv.messagesByChannel[activeChannel.id] || []).map((m) =>
            m.id === editingMessageId ? { ...m, text, edited: true } : m
          ),
        },
      }));
      setEditingMessageId(null);
      setDraft('');
      return;
    }

    if (
      activeChannel.linkedDiscordChannelId &&
      discordAuth?.connected &&
      discordAuth.botConfigured &&
      text
    ) {
      void sendRealDiscordMessage(activeChannel.linkedDiscordChannelId, text).catch((err) => {
        onNotify(
          err instanceof Error ? `Discord-Sync Hinweis: ${err.message}` : 'Lokal gesendet.'
        );
      });
    }

    const myName =
      discordAuth?.user?.global_name ||
      discordAuth?.user?.username ||
      profile.name ||
      'Ich';
    const newMsg: DiscordMessage = {
      id: `dmsg-${Date.now()}`,
      channelId: activeChannel.id,
      authorId: 'mem-me',
      authorName: myName,
      authorInitials: profile.avatarInitials || myName.slice(0, 2).toUpperCase(),
      authorColor: profile.avatarColor || '#5865F2',
      authorRoleColor: '#F59E0B',
      isMe: true,
      text: text || 'Medienanhang',
      time: formatTimeNow(),
      timestamp: Date.now(),
      ...(replyTarget
        ? {
            replyTo: {
              messageId: replyTarget.id,
              authorName: replyTarget.authorName,
              preview: replyTarget.text.slice(0, 80),
            },
          }
        : {}),
      ...(attach
        ? {
            attachmentUrl: attach,
            attachmentType: attach.toLowerCase().includes('.gif') ? ('gif' as const) : ('image' as const),
          }
        : {}),
    };

    updateCurrentServer((srv) => ({
      ...srv,
      messagesByChannel: {
        ...srv.messagesByChannel,
        [activeChannel.id]: [...(srv.messagesByChannel[activeChannel.id] || []), newMsg],
      },
    }));

    setDraft('');
    setReplyTarget(null);
    setMediaUrlInput('');
    setShowMediaInput(false);
  };

  const handleSendPoll = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeServer || !activeChannel || !pollQuestion.trim()) return;
    const cleanOpts = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (cleanOpts.length < 2) {
      onNotify('Bitte mindestens 2 Antwortoptionen angeben.');
      return;
    }

    const poll: PollData = {
      question: pollQuestion.trim(),
      anonymous: false,
      options: cleanOpts.map((label, idx) => ({
        id: `opt-${idx}`,
        label,
        votes: 0,
        votedByMe: false,
      })),
    };

    const msg: DiscordMessage = {
      id: `dpoll-${Date.now()}`,
      channelId: activeChannel.id,
      authorId: 'mem-me',
      authorName: profile.name || 'Ich',
      authorInitials: profile.avatarInitials || 'DU',
      authorColor: profile.avatarColor || '#5865F2',
      authorRoleColor: '#F59E0B',
      isMe: true,
      text: `📊 Umfrage: ${poll.question}`,
      time: formatTimeNow(),
      timestamp: Date.now(),
      poll,
    };

    updateCurrentServer((srv) => ({
      ...srv,
      messagesByChannel: {
        ...srv.messagesByChannel,
        [activeChannel.id]: [...(srv.messagesByChannel[activeChannel.id] || []), msg],
      },
    }));

    setPollQuestion('');
    setPollOptions(['', '']);
    setShowPollForm(false);
  };

  const handleVotePoll = (msgId: string, optId: string) => {
    if (!activeChannel) return;
    updateCurrentServer((srv) => ({
      ...srv,
      messagesByChannel: {
        ...srv.messagesByChannel,
        [activeChannel.id]: (srv.messagesByChannel[activeChannel.id] || []).map((m) => {
          if (m.id !== msgId || !m.poll) return m;
          return {
            ...m,
            poll: {
              ...m.poll,
              options: m.poll.options.map((o) => {
                if (o.id !== optId) return o;
                const voted = !o.votedByMe;
                return {
                  ...o,
                  votedByMe: voted,
                  votes: Math.max(0, o.votes + (voted ? 1 : -1)),
                };
              }),
            },
          };
        }),
      },
    }));
  };

  const handleToggleReaction = (msgId: string, emoji: string) => {
    if (!activeChannel) return;
    updateCurrentServer((srv) => ({
      ...srv,
      messagesByChannel: {
        ...srv.messagesByChannel,
        [activeChannel.id]: (srv.messagesByChannel[activeChannel.id] || []).map((m) => {
          if (m.id !== msgId) return m;
          const prevUsers = m.reactions?.[emoji] || [];
          const hasMe = prevUsers.includes('mem-me');
          const nextUsers = hasMe
            ? prevUsers.filter((u) => u !== 'mem-me')
            : [...prevUsers, 'mem-me'];
          const nextReactions = { ...(m.reactions || {}) };
          if (nextUsers.length === 0) delete nextReactions[emoji];
          else nextReactions[emoji] = nextUsers;
          return { ...m, reactions: nextReactions };
        }),
      },
    }));
    setReactionPickerMsgId(null);
  };

  const handleSendThreadReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChannel || !threadParentMessage || !threadDraft.trim()) return;
    updateCurrentServer((srv) => ({
      ...srv,
      messagesByChannel: {
        ...srv.messagesByChannel,
        [activeChannel.id]: (srv.messagesByChannel[activeChannel.id] || []).map((m) => {
          if (m.id !== threadParentMessage.id) return m;
          return {
            ...m,
            threadReplies: [
              ...(m.threadReplies || []),
              {
                id: `th-${Date.now()}`,
                authorName: profile.name || 'Ich',
                authorInitials: profile.avatarInitials || 'DU',
                authorColor: profile.avatarColor || '#5865F2',
                text: threadDraft.trim(),
                time: formatTimeNow(),
              },
            ],
          };
        }),
      },
    }));
    setThreadDraft('');
  };

  const handleCreateServer = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newServerName.trim();
    if (!clean) return;

    const id = `srv-${Date.now()}`;
    const initials = clean
      .split(' ')
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);

    const isCreator = newServerTemplate === 'creator';
    const isBlank = newServerTemplate === 'blank';

    const newSrv: DiscordServer = {
      id,
      name: clean,
      initials: initials || 'SV',
      iconEmoji: newServerEmoji.trim() || '⚡',
      accentColor: isCreator ? '#A855F7' : '#5865F2',
      description: `${clean} Community-Server in StarYak`,
      region: 'Frankfurt (EU-Central)',
      boostLevel: 1,
      boostCount: 2,
      categories: isBlank
        ? [{ id: 'cat-general', name: 'ALLGEMEIN' }]
        : [
            { id: 'cat-text', name: 'TEXTKANÄLE' },
            { id: 'cat-voice', name: 'SPRACHE & VIDEO' },
          ],
      channels: isBlank
        ? [
            {
              id: `ch-${Date.now()}-1`,
              categoryId: 'cat-general',
              name: 'allgemein',
              type: 'text',
              topic: 'Hauptchat',
            },
            {
              id: `ch-${Date.now()}-2`,
              categoryId: 'cat-general',
              name: 'Voice Lounge',
              type: 'voice',
              topic: 'Sprachkanal',
              bitrateKbps: 96,
            },
          ]
        : [
            {
              id: `ch-${Date.now()}-1`,
              categoryId: 'cat-text',
              name: 'allgemein',
              type: 'text',
              topic: `Willkommen auf ${clean}!`,
            },
            {
              id: `ch-${Date.now()}-2`,
              categoryId: 'cat-text',
              name: isCreator ? 'live-ankündigungen' : 'squad-suche',
              type: isCreator ? 'announcement' : 'forum',
              topic: isCreator ? 'Stream-Updates & News' : 'Mitspieler finden',
            },
            {
              id: `ch-${Date.now()}-3`,
              categoryId: 'cat-voice',
              name: 'Sprach-Lobby',
              type: 'voice',
              topic: 'Voice Chat',
              bitrateKbps: 96,
            },
            {
              id: `ch-${Date.now()}-4`,
              categoryId: 'cat-voice',
              name: 'Video & Stream',
              type: 'video',
              topic: 'Videoanruf & Bildschirm teilen',
              bitrateKbps: 128,
            },
          ],
      roles: [
        {
          id: 'role-owner',
          name: 'Admin',
          color: '#F59E0B',
          hoist: true,
          mentionable: true,
          permissions: [
            'admin',
            'manage_channels',
            'manage_roles',
            'manage_server',
            'send_messages',
            'voice_video',
            'screen_share',
            'moderate_members',
          ],
        },
        {
          id: 'role-member',
          name: 'Mitglied',
          color: '#94A3B8',
          hoist: false,
          mentionable: false,
          permissions: ['send_messages', 'voice_video', 'screen_share'],
        },
      ],
      members: [
        {
          id: 'mem-me',
          name: profile.name || 'Du',
          username: profile.username || 'owner',
          avatarInitials: profile.avatarInitials || 'DU',
          avatarColor: profile.avatarColor || '#5865F2',
          status: myPresence,
          activity: myActivity,
          roleIds: ['role-owner'],
          isOwner: true,
        },
      ],
      messagesByChannel: {},
      invites: [],
    };

    onUpdateServers((prev) => [...prev, newSrv]);
    setActiveServerId(id);
    setActiveChannelId(newSrv.channels[0]?.id || '');
    setShowCreateServer(false);
    setNewServerName('');
    onNotify(`Server „${clean}“ erstellt!`);
  };

  const handleImportRealGuild = (
    guild: RemoteDiscordGuild,
    details: Awaited<ReturnType<typeof fetchRealDiscordGuildDetails>>
  ) => {
    const existing = servers.find((s) => s.linkedGuildId === guild.id);
    const categoriesMap = new Map<string, { id: string; name: string }>();
    const importedChannels: DiscordChannel[] = [];

    if (details.channels.length > 0) {
      for (const ch of details.channels) {
        if (ch.type === 4) {
          categoriesMap.set(ch.id, { id: `cat-${ch.id}`, name: ch.name.toUpperCase() });
        }
      }
      const fallbackCat = { id: 'cat-imported-root', name: 'KANÄLE' };
      for (const ch of details.channels) {
        if (ch.type === 4) continue;
        const catId = ch.parent_id && categoriesMap.has(ch.parent_id)
          ? categoriesMap.get(ch.parent_id)!.id
          : fallbackCat.id;
        if (catId === fallbackCat.id && !categoriesMap.has('__root')) {
          categoriesMap.set('__root', fallbackCat);
        }
        let type: DiscordChannelType = 'text';
        if (ch.type === 2) type = 'voice';
        else if (ch.type === 13) type = 'stage';
        else if (ch.type === 5) type = 'announcement';
        else if (ch.type === 15) type = 'forum';

        importedChannels.push({
          id: `ch-dc-${ch.id}`,
          categoryId: catId,
          name: ch.name,
          type,
          topic: ch.topic || `Discord Kanal #${ch.name}`,
          slowmodeSec: ch.rate_limit_per_user || 0,
          nsfw: Boolean(ch.nsfw),
          bitrateKbps: ch.bitrate ? Math.round(ch.bitrate / 1000) : 96,
          linkedDiscordChannelId: ch.id,
        });
      }
    }

    const finalCategories =
      categoriesMap.size > 0
        ? Array.from(categoriesMap.values())
        : [
            { id: 'cat-text', name: 'TEXTKANÄLE' },
            { id: 'cat-voice', name: 'SPRACHE & VIDEO' },
          ];

    const finalChannels =
      importedChannels.length > 0
        ? importedChannels
        : [
            {
              id: `ch-${Date.now()}-1`,
              categoryId: 'cat-text',
              name: 'allgemein',
              type: 'text' as const,
              topic: `Synchronisiert mit ${guild.name}`,
            },
            {
              id: `ch-${Date.now()}-2`,
              categoryId: 'cat-voice',
              name: 'Voice & Video Room',
              type: 'video' as const,
              topic: 'Live Audio & Kamera',
              bitrateKbps: 96,
            },
          ];

    const importedRoles =
      details.roles.length > 0
        ? details.roles
            .filter((r) => r.name !== '@everyone')
            .slice(0, 12)
            .map((r) => ({
              id: `role-${r.id}`,
              name: r.name,
              color: r.color ? `#${r.color.toString(16).padStart(6, '0')}` : '#94A3B8',
              hoist: r.hoist,
              mentionable: r.mentionable,
              permissions: ['send_messages', 'voice_video', 'screen_share'] as DiscordServer['roles'][number]['permissions'],
            }))
        : [
            {
              id: 'role-member',
              name: 'Mitglied',
              color: '#8B9BFF',
              hoist: false,
              mentionable: true,
              permissions: ['send_messages', 'voice_video', 'screen_share'] as DiscordServer['roles'][number]['permissions'],
            },
          ];

    const importedMembers: DiscordMember[] = [
      {
        id: 'mem-me',
        name:
          discordAuth?.user?.global_name ||
          discordAuth?.user?.username ||
          profile.name ||
          'Du',
        username: discordAuth?.user?.username || profile.username || 'me',
        avatarInitials: profile.avatarInitials || 'DU',
        avatarColor: '#5865F2',
        status: myPresence,
        activity: myActivity,
        roleIds: importedRoles[0] ? [importedRoles[0].id] : [],
        isOwner: guild.owner,
      },
      ...details.members.slice(0, 20).map((m, idx) => {
        const displayName = m.nick || m.user?.global_name || m.user?.username || `Mitglied ${idx + 1}`;
        return {
          id: `mem-${m.user?.id || idx}`,
          name: displayName,
          username: m.user?.username || `user_${idx}`,
          avatarInitials: displayName.slice(0, 2).toUpperCase(),
          avatarColor: '#4F5BD5',
          status: 'online' as const,
          roleIds: m.roles.map((r) => `role-${r}`),
          isBot: Boolean(m.user?.bot),
        };
      }),
    ];

    const serverId = existing?.id || `srv-dc-${guild.id}`;
    const importedServer: DiscordServer = {
      id: serverId,
      name: guild.name,
      initials: guild.name.slice(0, 2).toUpperCase(),
      iconEmoji: '👾',
      accentColor: '#5865F2',
      description: `Verknüpfter Discord-Server (${guild.memberCount || importedMembers.length} Mitglieder)`,
      region: 'Frankfurt (EU-Central)',
      boostLevel: 1,
      boostCount: 2,
      linkedGuildId: guild.id,
      categories: finalCategories,
      channels: finalChannels,
      roles: importedRoles,
      members: importedMembers,
      messagesByChannel: existing?.messagesByChannel || {},
      invites: existing?.invites || [],
    };

    onUpdateServers((prev) =>
      existing
        ? prev.map((s) => (s.id === serverId ? importedServer : s))
        : [...prev, importedServer]
    );
    setActiveServerId(serverId);
    setActiveChannelId(finalChannels[0]?.id || '');
  };

  const connectedVoiceServer = useMemo(
    () =>
      connectedVoice
        ? servers.find((s) => s.id === connectedVoice.serverId) || null
        : null,
    [connectedVoice, servers]
  );

  const connectedVoiceChannel = useMemo(
    () =>
      connectedVoice && connectedVoiceServer
        ? connectedVoiceServer.channels.find((c) => c.id === connectedVoice.channelId) || null
        : null,
    [connectedVoice, connectedVoiceServer]
  );

  const isViewingActiveVoiceRoom = Boolean(
    activeChannel &&
      (activeChannel.type === 'voice' ||
        activeChannel.type === 'video' ||
        activeChannel.type === 'stage')
  );

  const discordAvatar = buildDiscordAvatarUrl(discordAuth?.user);

  const onlineMembers = useMemo(
    () =>
      (activeServer?.members || []).filter(
        (m) => m.status !== 'invisible' && !m.isBot
      ),
    [activeServer]
  );
  const botMembers = useMemo(
    () => (activeServer?.members || []).filter((m) => m.isBot),
    [activeServer]
  );
  const offlineMembers = useMemo(
    () =>
      (activeServer?.members || []).filter(
        (m) => m.status === 'invisible' && !m.isBot
      ),
    [activeServer]
  );

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#0B0E17] text-slate-100 flex relative select-none">
      {/* Mobile Sidebar Backdrop */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/65 md:hidden"
          onClick={() => setMobileDrawerOpen(false)}
        />
      )}

      {/* Left Server Rail + Channel Sidebar */}
      <div
        className={`${
          mobileDrawerOpen ? 'fixed inset-y-0 left-0 z-40 flex' : 'hidden md:flex'
        } h-full shrink-0`}
      >
        {/* 1. Server Rail */}
        <nav
          aria-label="Discord Server"
          className="w-[68px] h-full bg-[#070910] border-r border-white/8 py-3 flex flex-col items-center gap-2.5 overflow-y-auto shrink-0"
        >
          <button
            type="button"
            onClick={onBackToChats}
            title="Zurück zu StarYak Chats"
            className="w-12 h-12 rounded-2xl bg-[#131726] hover:bg-[#5865F2] text-slate-200 hover:text-white border border-white/10 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="w-8 h-[1px] bg-white/12 my-0.5 shrink-0" />

          {servers.map((srv) => {
            const active = activeServer?.id === srv.id;
            return (
              <div key={srv.id} className="relative flex items-center justify-center w-full">
                {active && (
                  <span className="absolute left-0 w-1 h-8 rounded-r-full bg-white" />
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActiveServerId(srv.id);
                    setActiveChannelId(srv.channels[0]?.id || '');
                  }}
                  title={srv.name}
                  className={`w-12 h-12 flex items-center justify-center text-lg font-bold text-white transition-all cursor-pointer shrink-0 ${
                    active
                      ? 'rounded-2xl shadow-lg ring-2 ring-white/25'
                      : 'rounded-full hover:rounded-2xl opacity-85 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: srv.accentColor }}
                >
                  {srv.iconEmoji || srv.initials}
                </button>
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => setShowCreateServer(true)}
            title="Neuen Server erstellen"
            className="w-12 h-12 rounded-full hover:rounded-2xl bg-[#131726] hover:bg-emerald-500/25 border border-white/10 hover:border-emerald-400/50 text-emerald-400 flex items-center justify-center transition-all cursor-pointer shrink-0"
          >
            <Plus className="w-5 h-5" />
          </button>

          <div className="mt-auto pt-2 flex flex-col items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                setSettingsModalState({ open: true, tab: 'discord_sync' })
              }
              title={
                discordAuth?.connected
                  ? `Discord verbunden (@${discordAuth.user?.username || 'aktiv'})`
                  : 'Echtes Discord-Konto verbinden'
              }
              className={`w-12 h-12 rounded-2xl border flex items-center justify-center relative transition-colors cursor-pointer ${
                discordAuth?.connected
                  ? 'bg-[#5865F2] border-[#8B9BFF] text-white'
                  : 'bg-[#131726] border-white/12 text-[#8B9BFF] hover:bg-[#5865F2]/25'
              }`}
            >
              <Gamepad2 className="w-5 h-5" />
              <span
                className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-[#070910] ${
                  discordAuth?.connected ? 'bg-emerald-400' : 'bg-slate-500'
                }`}
              />
            </button>
          </div>
        </nav>

        {/* 2. Channel Sidebar */}
        {activeServer && (
          <aside className="w-[252px] h-full bg-[#0D101B] border-r border-white/8 flex flex-col shrink-0">
            {/* Server Header */}
            <div className="px-4 py-3.5 border-b border-white/8 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h2 className="font-display font-bold text-sm text-white truncate">
                    {activeServer.name}
                  </h2>
                  {activeServer.linkedGuildId && (
                    <span title="Mit Discord synchronisiert" className="shrink-0 inline-flex">
                      <Link2 className="w-3.5 h-3.5 text-[#8B9BFF]" />
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 truncate">
                  Boost Lvl {activeServer.boostLevel} · {activeServer.members.length} Mitglieder
                </p>
              </div>

              <button
                type="button"
                onClick={() =>
                  setSettingsModalState({ open: true, tab: 'overview' })
                }
                title="Server & Kanäle verwalten"
                className="p-2 rounded-xl bg-white/5 hover:bg-white/12 text-slate-300 hover:text-white cursor-pointer shrink-0"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Server Action Row */}
            <div className="px-3 py-2 border-b border-white/6 flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setSettingsModalState({ open: true, tab: 'channels' })
                }
                className="flex-1 py-1.5 px-2.5 rounded-lg bg-[#151A2B] hover:bg-[#1C2338] border border-white/8 text-[11px] font-medium text-slate-200 inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-[#8B9BFF]" />
                <span>Kanal</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setSettingsModalState({ open: true, tab: 'members' })
                }
                className="flex-1 py-1.5 px-2.5 rounded-lg bg-[#151A2B] hover:bg-[#1C2338] border border-white/8 text-[11px] font-medium text-slate-200 inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Link2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Einladen</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setSettingsModalState({ open: true, tab: 'discord_sync' })
                }
                className={`py-1.5 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center justify-center cursor-pointer whitespace-nowrap ${
                  discordAuth?.connected
                    ? 'bg-[#5865F2]/20 border-[#5865F2]/50 text-[#C7D2FE]'
                    : 'bg-[#151A2B] border-white/8 text-slate-300 hover:bg-[#1C2338]'
                }`}
                title="Discord OAuth & Sync"
              >
                {discordAuth?.connected ? 'Sync' : 'OAuth'}
              </button>
            </div>

            {/* Categories & Channels */}
            <div className="flex-1 overflow-y-auto px-2 py-2.5 space-y-3">
              {activeServer.categories.map((cat) => {
                const isCollapsed = Boolean(collapsedCategories[cat.id]);
                const catChannels = activeServer.channels.filter(
                  (c) => c.categoryId === cat.id
                );

                return (
                  <div key={cat.id} className="space-y-0.5">
                    <div className="px-1.5 py-1 flex items-center justify-between text-[11px] font-bold tracking-wider text-slate-400">
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedCategories((prev) => ({
                            ...prev,
                            [cat.id]: !isCollapsed,
                          }))
                        }
                        className="flex items-center gap-1 hover:text-white cursor-pointer truncate"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span className="truncate">{cat.name}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setSettingsModalState({ open: true, tab: 'channels' })
                        }
                        title="Kanal hinzufügen"
                        className="p-0.5 rounded hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {!isCollapsed &&
                      catChannels.map((ch) => {
                        const isSelected = activeChannel?.id === ch.id;
                        const isInThisVoice =
                          connectedVoice?.serverId === activeServer.id &&
                          connectedVoice?.channelId === ch.id;

                        return (
                          <div key={ch.id} className="space-y-1">
                            <button
                              type="button"
                              onClick={() => handleSelectChannel(ch)}
                              className={`w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 text-sm transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-[#5865F2]/22 text-white font-semibold border border-[#5865F2]/40'
                                  : 'text-slate-400 hover:text-slate-100 hover:bg-white/5 border border-transparent'
                              }`}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <span
                                  className={
                                    isInThisVoice
                                      ? 'text-emerald-400'
                                      : isSelected
                                      ? 'text-[#8B9BFF]'
                                      : 'text-slate-500'
                                  }
                                >
                                  {getChannelIcon(ch.type)}
                                </span>
                                <span className="truncate">{ch.name}</span>
                              </span>

                              {isInThisVoice && (
                                <span className="text-[10px] font-semibold text-emerald-400 shrink-0">
                                  LIVE
                                </span>
                              )}
                            </button>

                            {isInThisVoice && (
                              <div className="ml-6 pl-2.5 border-l border-emerald-400/35 py-1 flex items-center gap-2 text-xs text-slate-200">
                                <div
                                  className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0"
                                  style={{ backgroundColor: profile.avatarColor || '#5865F2' }}
                                >
                                  {profile.avatarInitials || 'DU'}
                                </div>
                                <span className="truncate flex-1">{profile.name || 'Du'}</span>
                                {voiceMuted && <MicOff className="w-3 h-3 text-rose-400" />}
                                {voiceCameraOn && <Video className="w-3 h-3 text-[#8B9BFF]" />}
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>
                );
              })}
            </div>

            {/* Active Voice Connection Bar (like Discord bottom status panel) */}
            {connectedVoice && connectedVoiceChannel && (
              <div className="px-3 py-2.5 bg-[#101624] border-t border-emerald-400/25 space-y-2 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
                      <Wifi className="w-3.5 h-3.5" />
                      <span>Verbunden · {formatVoiceDuration(voiceSeconds)}</span>
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveServerId(connectedVoice.serverId);
                        setActiveChannelId(connectedVoice.channelId);
                      }}
                      className="text-[11px] text-slate-300 hover:underline truncate block text-left cursor-pointer"
                    >
                      {connectedVoiceChannel.name} ({connectedVoiceServer?.name})
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setConnectedVoice(null);
                      setVoiceCameraOn(false);
                      setVoiceScreenOn(false);
                      onNotify('Sprachverbindung getrennt.');
                    }}
                    title="Verbindung trennen"
                    className="p-2 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 cursor-pointer shrink-0"
                  >
                    <PhoneOff className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setVoiceCameraOn((v) => !v)}
                    className={`py-1.5 rounded-lg text-[11px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      voiceCameraOn
                        ? 'bg-[#5865F2] text-white'
                        : 'bg-[#181D2F] text-slate-300 hover:text-white'
                    }`}
                  >
                    <Video className="w-3.5 h-3.5" />
                    <span>Video</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setVoiceScreenOn((v) => !v)}
                    className={`py-1.5 rounded-lg text-[11px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      voiceScreenOn
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-[#181D2F] text-slate-300 hover:text-white'
                    }`}
                  >
                    <MonitorUp className="w-3.5 h-3.5" />
                    <span>Screen</span>
                  </button>
                </div>
              </div>
            )}

            {/* Bottom User Bar */}
            <div className="px-3 py-2.5 bg-[#080A12] border-t border-white/8 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => {
                    const order: DiscordPresenceStatus[] = ['online', 'idle', 'dnd', 'invisible'];
                    const next = order[(order.indexOf(myPresence) + 1) % order.length];
                    setMyPresence(next);
                    onNotify(`Status: ${PRESENCE_META[next].label}`);
                  }}
                  title="Online-Status umschalten"
                  className="relative shrink-0 cursor-pointer"
                >
                  {discordAvatar ? (
                    <img
                      src={discordAvatar}
                      alt={profile.name}
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-full object-cover"
                    />
                  ) : (
                    <div
                      className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold text-white"
                      style={{ backgroundColor: profile.avatarColor || '#5865F2' }}
                    >
                      {profile.avatarEmoji || profile.avatarInitials || 'DU'}
                    </div>
                  )}
                  <span
                    className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#080A12] ${PRESENCE_META[myPresence].dotClass}`}
                  />
                </button>

                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-white truncate">
                    {discordAuth?.user?.global_name || profile.name || 'StarYak User'}
                  </p>
                  {editingActivity ? (
                    <input
                      type="text"
                      value={myActivity}
                      onChange={(e) => setMyActivity(e.target.value)}
                      onBlur={() => setEditingActivity(false)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') setEditingActivity(false);
                      }}
                      autoFocus
                      className="w-full bg-[#131726] text-[10px] text-white px-1.5 py-0.5 rounded outline-none border border-[#5865F2]"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditingActivity(true)}
                      className="text-[11px] text-slate-400 hover:text-slate-200 truncate block w-full text-left cursor-pointer"
                      title="Klicken um Spiel-Aktivität / Status zu ändern"
                    >
                      {myActivity || PRESENCE_META[myPresence].label}
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setVoiceMuted((m) => !m)}
                  title={voiceMuted ? 'Mikrofon einschalten' : 'Stummschalten'}
                  className={`p-1.5 rounded-lg cursor-pointer ${
                    voiceMuted || voiceDeafened
                      ? 'text-rose-400 bg-rose-500/15'
                      : 'text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {voiceMuted || voiceDeafened ? (
                    <MicOff className="w-4 h-4" />
                  ) : (
                    <Mic className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setVoiceDeafened((d) => !d)}
                  title={voiceDeafened ? 'Audio aktivieren' : 'Taub schalten'}
                  className={`p-1.5 rounded-lg cursor-pointer ${
                    voiceDeafened
                      ? 'text-rose-400 bg-rose-500/15'
                      : 'text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {voiceDeafened ? (
                    <HeadphoneOff className="w-4 h-4" />
                  ) : (
                    <Headphones className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* 3. Main Channel / Call Area */}
      <main className="flex-1 flex flex-col min-w-0 h-full bg-[#0B0E17]">
        {/* Mobile Top Bar for toggling Server/Channel drawer */}
        <div className="md:hidden px-3 py-2.5 border-b border-white/8 bg-[#0E121E] flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className="p-2 rounded-xl bg-white/8 text-white cursor-pointer"
          >
            <Menu className="w-4 h-4" />
          </button>
          <span className="text-sm font-bold text-white truncate">
            {activeServer?.name} · {activeChannel?.name || 'Discord Hub'}
          </span>
          <button
            type="button"
            onClick={onBackToChats}
            className="px-2.5 py-1.5 rounded-lg bg-white/8 text-xs text-slate-200 cursor-pointer"
          >
            Chats
          </button>
        </div>

        {!activeServer || !activeChannel ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <Gamepad2 className="w-14 h-14 text-[#5865F2] mb-4" />
            <h2 className="font-display text-xl font-bold text-white mb-2">
              StarYak Discord Hub
            </h2>
            <p className="text-sm text-slate-400 max-w-md mb-5">
              Erstelle deinen ersten Server oder verbinde dein echtes Discord-Konto für Kanäle, Rollen, Sprach- &amp; Videoanrufe.
            </p>
            <button
              type="button"
              onClick={() => setShowCreateServer(true)}
              className="px-5 py-2.5 rounded-xl bg-[#5865F2] text-white text-sm font-semibold cursor-pointer"
            >
              Server erstellen
            </button>
          </div>
        ) : isViewingActiveVoiceRoom ? (
          <DiscordVoiceRoom
            channel={activeChannel}
            serverName={activeServer.name}
            profile={profile}
            members={activeServer.members}
            muted={voiceMuted}
            deafened={voiceDeafened}
            cameraOn={voiceCameraOn}
            screenShareOn={voiceScreenOn}
            connectedSeconds={voiceSeconds}
            onToggleMute={() => setVoiceMuted((m) => !m)}
            onToggleDeafen={() => setVoiceDeafened((d) => !d)}
            onToggleCamera={() => setVoiceCameraOn((v) => !v)}
            onToggleScreenShare={() => setVoiceScreenOn((s) => !s)}
            onDisconnect={() => {
              setConnectedVoice(null);
              setVoiceCameraOn(false);
              setVoiceScreenOn(false);
              const firstText = activeServer.channels.find(
                (c) => c.type === 'text' || c.type === 'announcement'
              );
              if (firstText) setActiveChannelId(firstText.id);
            }}
            onOpenChannelChat={() => {
              const firstText = activeServer.channels.find(
                (c) => c.type === 'text' || c.type === 'announcement'
              );
              if (firstText) setActiveChannelId(firstText.id);
            }}
            onNotify={onNotify}
          />
        ) : (
          <div className="flex-1 flex min-h-0 overflow-hidden">
            {/* Text / Announcement / Forum Column */}
            <div className="flex-1 flex flex-col min-w-0 h-full">
              {/* Channel Header */}
              <header className="px-4 sm:px-5 py-3 border-b border-white/8 bg-[#0E121E]/90 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="text-[#8B9BFF] shrink-0">
                    {getChannelIcon(activeChannel.type, 'w-5 h-5')}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h1 className="font-display font-bold text-base text-white truncate">
                        {activeChannel.name}
                      </h1>
                      {activeChannel.linkedDiscordChannelId && (
                        <span className="text-[10px] font-semibold text-[#8B9BFF] bg-[#5865F2]/20 px-1.5 py-0.5 rounded">
                          Discord Sync
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 truncate">
                      {activeChannel.topic}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {/* Quick Voice & Video Call buttons in any text channel */}
                  <button
                    type="button"
                    onClick={() => {
                      const voiceCh =
                        activeServer.channels.find((c) => c.type === 'voice') ||
                        activeServer.channels.find((c) => c.type === 'video');
                      if (voiceCh) {
                        setVoiceCameraOn(false);
                        setConnectedVoice({ serverId: activeServer.id, channelId: voiceCh.id });
                        setActiveChannelId(voiceCh.id);
                      } else {
                        onNotify('Lege zuerst einen Sprachkanal in den Server-Einstellungen an.');
                      }
                    }}
                    title="Sprachanruf im Voice-Kanal starten"
                    className="p-2 rounded-xl bg-white/5 hover:bg-emerald-500/20 text-slate-300 hover:text-emerald-300 cursor-pointer"
                  >
                    <Phone className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const videoCh =
                        activeServer.channels.find((c) => c.type === 'video') ||
                        activeServer.channels.find((c) => c.type === 'voice');
                      if (videoCh) {
                        setVoiceCameraOn(true);
                        setConnectedVoice({ serverId: activeServer.id, channelId: videoCh.id });
                        setActiveChannelId(videoCh.id);
                      } else {
                        onNotify('Lege zuerst einen Videokanal in den Server-Einstellungen an.');
                      }
                    }}
                    title="Videoanruf starten"
                    className="p-2 rounded-xl bg-white/5 hover:bg-[#5865F2]/25 text-slate-300 hover:text-white cursor-pointer"
                  >
                    <Video className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowPinsDrawer((p) => !p)}
                    title="Angepinnte Nachrichten"
                    className={`p-2 rounded-xl cursor-pointer ${
                      showPinsDrawer
                        ? 'bg-[#FBBF24]/20 text-[#FBBF24]'
                        : 'bg-white/5 hover:bg-white/10 text-slate-300'
                    }`}
                  >
                    <Pin className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setSearchOpen((s) => !s)}
                    title="Nachrichten im Kanal durchsuchen"
                    className={`p-2 rounded-xl cursor-pointer ${
                      searchOpen
                        ? 'bg-[#5865F2]/25 text-white'
                        : 'bg-white/5 hover:bg-white/10 text-slate-300'
                    }`}
                  >
                    <Search className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowMembersSidebar((m) => !m)}
                    title="Mitgliederliste ein-/ausblenden"
                    className={`hidden lg:flex p-2 rounded-xl cursor-pointer ${
                      showMembersSidebar
                        ? 'bg-white/12 text-white'
                        : 'bg-white/5 text-slate-400 hover:text-white'
                    }`}
                  >
                    <Users className="w-4 h-4" />
                  </button>
                </div>
              </header>

              {/* Search Strip */}
              {searchOpen && (
                <div className="px-5 py-2.5 border-b border-white/8 bg-[#121625] flex items-center gap-2 shrink-0">
                  <Search className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder={`In #${activeChannel.name} suchen…`}
                    className="flex-1 bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
                    autoFocus
                  />
                  {searchText && (
                    <button
                      type="button"
                      onClick={() => setSearchText('')}
                      className="text-xs text-slate-400 hover:text-white cursor-pointer"
                    >
                      Leeren
                    </button>
                  )}
                </div>
              )}

              {/* Pinned Messages Strip */}
              {showPinsDrawer && (
                <div className="px-5 py-3 border-b border-white/8 bg-[#131726] space-y-2 max-h-48 overflow-y-auto shrink-0">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-[#FBBF24] flex items-center gap-1.5">
                      <Pin className="w-3.5 h-3.5" />
                      Angepinnte Nachrichten ({pinnedMessages.length})
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowPinsDrawer(false)}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {pinnedMessages.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      Noch keine Nachrichten in diesem Kanal angepinnt.
                    </p>
                  ) : (
                    pinnedMessages.map((pm) => (
                      <div
                        key={pm.id}
                        className="p-2.5 rounded-xl bg-[#0B0E17] border border-white/8 text-xs text-slate-200"
                      >
                        <span className="font-semibold text-white">{pm.authorName}: </span>
                        <span>{pm.text}</span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* Message Feed */}
              <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
                {/* Channel Welcome Intro */}
                <div className="pb-4 border-b border-white/6">
                  <div className="w-12 h-12 rounded-2xl bg-[#5865F2]/20 border border-[#5865F2]/40 flex items-center justify-center text-[#8B9BFF] mb-3">
                    {getChannelIcon(activeChannel.type, 'w-6 h-6')}
                  </div>
                  <h2 className="font-display text-xl font-bold text-white">
                    Willkommen in #{activeChannel.name}!
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    {activeChannel.topic}
                  </p>
                </div>

                {channelMessages.length === 0 ? (
                  <p className="text-sm text-slate-400 py-8 text-center">
                    Noch keine Nachrichten in #{activeChannel.name}. Schreib die erste Nachricht!
                  </p>
                ) : (
                  channelMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className="group relative rounded-2xl px-3 py-2 -mx-3 hover:bg-white/[0.03] transition-colors"
                    >
                      {msg.replyTo && (
                        <div className="ml-12 mb-1 flex items-center gap-1.5 text-[11px] text-slate-400">
                          <CornerDownRight className="w-3 h-3 text-slate-500" />
                          <span className="font-semibold text-slate-300">
                            @{msg.replyTo.authorName}
                          </span>
                          <span className="truncate max-w-xs">{msg.replyTo.preview}</span>
                        </div>
                      )}

                      <div className="flex items-start gap-3">
                        <div
                          className="w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 mt-0.5"
                          style={{ backgroundColor: msg.authorColor }}
                        >
                          {msg.authorInitials}
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className="text-sm font-semibold"
                              style={{ color: msg.authorRoleColor || '#FFFFFF' }}
                            >
                              {msg.authorName}
                            </span>
                            {msg.isBot && (
                              <span className="px-1.5 py-0.5 rounded bg-[#5865F2] text-[10px] font-bold text-white uppercase">
                                BOT
                              </span>
                            )}
                            <span className="text-[11px] text-slate-500 tabular-nums">
                              {msg.time}
                            </span>
                            {msg.edited && (
                              <span className="text-[10px] text-slate-500">(bearbeitet)</span>
                            )}
                            {msg.pinned && (
                              <Pin className="w-3 h-3 text-[#FBBF24]" />
                            )}
                          </div>

                          <p className="text-sm text-slate-200 whitespace-pre-wrap break-words mt-0.5 leading-relaxed">
                            {msg.text}
                          </p>

                          {msg.attachmentUrl && (
                            <div className="mt-2 max-w-sm rounded-xl overflow-hidden border border-white/10 bg-[#131726]">
                              <img
                                src={msg.attachmentUrl}
                                alt="Kanal-Anhang"
                                referrerPolicy="no-referrer"
                                className="w-full max-h-60 object-cover"
                              />
                            </div>
                          )}

                          {msg.poll && (
                            <div className="mt-2.5 p-3.5 rounded-2xl bg-[#131726] border border-white/10 max-w-md space-y-2">
                              <p className="text-xs font-bold text-white">{msg.poll.question}</p>
                              <div className="space-y-1.5">
                                {msg.poll.options.map((opt) => {
                                  const total = msg.poll!.options.reduce(
                                    (sum, item) => sum + item.votes,
                                    0
                                  );
                                  const pct =
                                    total > 0 ? Math.round((opt.votes / total) * 100) : 0;
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() => handleVotePoll(msg.id, opt.id)}
                                      className={`w-full px-3 py-2 rounded-xl border text-left text-xs relative overflow-hidden cursor-pointer transition-colors ${
                                        opt.votedByMe
                                          ? 'border-[#5865F2] bg-[#5865F2]/20 text-white'
                                          : 'border-white/10 bg-[#0B0E17] text-slate-300 hover:border-white/25'
                                      }`}
                                    >
                                      <div className="flex items-center justify-between relative z-10">
                                        <span>{opt.label}</span>
                                        <span className="tabular-nums font-semibold">
                                          {opt.votes} ({pct}%)
                                        </span>
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* Reactions */}
                          {msg.reactions && Object.keys(msg.reactions).length > 0 && (
                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                              {Object.entries(msg.reactions).map(([emoji, users]) => {
                                const reacted = users.includes('mem-me');
                                return (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() => handleToggleReaction(msg.id, emoji)}
                                    className={`px-2 py-0.5 rounded-lg text-xs border inline-flex items-center gap-1 cursor-pointer ${
                                      reacted
                                        ? 'bg-[#5865F2]/25 border-[#5865F2] text-white'
                                        : 'bg-[#131726] border-white/10 text-slate-300'
                                    }`}
                                  >
                                    <span>{emoji}</span>
                                    <span className="tabular-nums">{users.length}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {/* Thread Summary Pill */}
                          <div className="mt-1.5 flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => setThreadMessageId(msg.id)}
                              className="text-[11px] font-medium text-[#8B9BFF] hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <MessageSquare className="w-3 h-3" />
                              <span>
                                {msg.threadReplies && msg.threadReplies.length > 0
                                  ? `${msg.threadReplies.length} Antworten im Thread`
                                  : 'Thread starten'}
                              </span>
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Hover Quick Toolbar */}
                      <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity absolute right-3 -top-3 bg-[#131726] border border-white/12 rounded-xl shadow-lg p-1 flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            setReactionPickerMsgId((id) => (id === msg.id ? null : msg.id))
                          }
                          title="Reaktion"
                          className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 cursor-pointer"
                        >
                          <Smile className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setReplyTarget(msg)}
                          title="Antworten"
                          className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 cursor-pointer"
                        >
                          <Reply className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            updateCurrentServer((srv) => ({
                              ...srv,
                              messagesByChannel: {
                                ...srv.messagesByChannel,
                                [activeChannel.id]: (
                                  srv.messagesByChannel[activeChannel.id] || []
                                ).map((item) =>
                                  item.id === msg.id
                                    ? { ...item, pinned: !item.pinned }
                                    : item
                                ),
                              },
                            }));
                            onNotify(
                              msg.pinned ? 'Nachricht losgelöst.' : 'Nachricht angepinnt.'
                            );
                          }}
                          title={msg.pinned ? 'Loslösen' : 'Anpinnen'}
                          className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 cursor-pointer"
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        {msg.isMe && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMessageId(msg.id);
                                setDraft(msg.text);
                              }}
                              title="Bearbeiten"
                              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                updateCurrentServer((srv) => ({
                                  ...srv,
                                  messagesByChannel: {
                                    ...srv.messagesByChannel,
                                    [activeChannel.id]: (
                                      srv.messagesByChannel[activeChannel.id] || []
                                    ).filter((item) => item.id !== msg.id),
                                  },
                                }));
                              }}
                              title="Löschen"
                              className="p-1.5 rounded-lg hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>

                      {reactionPickerMsgId === msg.id && (
                        <div className="mt-2 ml-12 inline-flex items-center gap-1 p-1.5 rounded-xl bg-[#131726] border border-white/12 shadow-xl">
                          {QUICK_EMOJIS.map((em) => (
                            <button
                              key={em}
                              type="button"
                              onClick={() => handleToggleReaction(msg.id, em)}
                              className="w-7 h-7 rounded-lg hover:bg-white/10 text-base cursor-pointer"
                            >
                              {em}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Composer Area */}
              <div className="px-4 sm:px-5 pb-4 pt-2 shrink-0 space-y-2">
                {replyTarget && (
                  <div className="px-3.5 py-2 rounded-xl bg-[#131726] border border-white/10 flex items-center justify-between text-xs">
                    <span className="text-slate-300 truncate">
                      Antwort auf <strong className="text-white">@{replyTarget.authorName}</strong>:{' '}
                      {replyTarget.text}
                    </span>
                    <button
                      type="button"
                      onClick={() => setReplyTarget(null)}
                      className="text-slate-400 hover:text-white cursor-pointer ml-2"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {showPollForm && (
                  <form
                    onSubmit={handleSendPoll}
                    className="p-3.5 rounded-2xl bg-[#131726] border border-white/12 space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-white">Umfrage erstellen</span>
                      <button
                        type="button"
                        onClick={() => setShowPollForm(false)}
                        className="text-slate-400 hover:text-white cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={pollQuestion}
                      onChange={(e) => setPollQuestion(e.target.value)}
                      placeholder="Frage eingeben…"
                      className="w-full px-3 py-2 rounded-xl bg-[#0B0E17] border border-white/10 text-xs text-white focus:outline-none"
                      required
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {pollOptions.map((opt, idx) => (
                        <input
                          key={idx}
                          type="text"
                          value={opt}
                          onChange={(e) =>
                            setPollOptions((prev) =>
                              prev.map((item, i) => (i === idx ? e.target.value : item))
                            )
                          }
                          placeholder={`Option ${idx + 1}`}
                          className="px-3 py-1.5 rounded-xl bg-[#0B0E17] border border-white/10 text-xs text-white focus:outline-none"
                        />
                      ))}
                    </div>
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() =>
                          pollOptions.length < 4 && setPollOptions((p) => [...p, ''])
                        }
                        className="text-xs text-[#8B9BFF] hover:underline cursor-pointer"
                      >
                        + Option hinzufügen
                      </button>
                      <button
                        type="submit"
                        className="px-3.5 py-1.5 rounded-xl bg-[#5865F2] text-white text-xs font-semibold cursor-pointer"
                      >
                        Umfrage posten
                      </button>
                    </div>
                  </form>
                )}

                {showMediaInput && (
                  <div className="p-2.5 rounded-xl bg-[#131726] border border-white/10 flex items-center gap-2">
                    <input
                      type="url"
                      value={mediaUrlInput}
                      onChange={(e) => setMediaUrlInput(e.target.value)}
                      placeholder="Bild- oder GIF-URL einfügen (https://...)"
                      className="flex-1 bg-transparent text-xs text-white placeholder:text-slate-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setMediaUrlInput('');
                        setShowMediaInput(false);
                      }}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                <form
                  onSubmit={handleSendChannelMessage}
                  className="px-3 py-2 rounded-2xl bg-[#131726] border border-white/10 focus-within:border-[#5865F2] flex items-center gap-2"
                >
                  <button
                    type="button"
                    onClick={() => setShowMediaInput((v) => !v)}
                    title="Bild / GIF anhängen"
                    className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/8 cursor-pointer"
                  >
                    <ImageIcon className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowPollForm((v) => !v)}
                    title="Umfrage erstellen"
                    className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/8 cursor-pointer"
                  >
                    <BarChart3 className="w-4 h-4" />
                  </button>

                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder={
                      editingMessageId
                        ? 'Nachricht bearbeiten…'
                        : `Nachricht an #${activeChannel.name}`
                    }
                    className="flex-1 bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none min-w-0"
                  />

                  <button
                    type="button"
                    onClick={() => setDraft((d) => `${d} 🎮`)}
                    title="Emoji einfügen"
                    className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/8 cursor-pointer hidden sm:flex"
                  >
                    <Smile className="w-4 h-4" />
                  </button>

                  <button
                    type="submit"
                    className="px-3.5 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">
                      {editingMessageId ? 'Speichern' : 'Senden'}
                    </span>
                  </button>
                </form>
              </div>
            </div>

            {/* Thread Drawer (when active) */}
            {threadParentMessage && (
              <aside className="w-full sm:w-80 border-l border-white/8 bg-[#0E121E] flex flex-col shrink-0">
                <div className="px-4 py-3 border-b border-white/8 flex items-center justify-between">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <MessageSquare className="w-4 h-4 text-[#8B9BFF]" />
                    Thread-Antworten
                  </span>
                  <button
                    type="button"
                    onClick={() => setThreadMessageId(null)}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-3.5 border-b border-white/8 bg-[#131726]/60">
                  <p className="text-xs font-semibold text-white">
                    {threadParentMessage.authorName}
                  </p>
                  <p className="text-xs text-slate-300 mt-1">
                    {threadParentMessage.text}
                  </p>
                </div>

                <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
                  {(threadParentMessage.threadReplies || []).length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-6">
                      Noch keine Thread-Antworten.
                    </p>
                  ) : (
                    (threadParentMessage.threadReplies || []).map((rep) => (
                      <div key={rep.id} className="flex items-start gap-2.5">
                        <div
                          className="w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0"
                          style={{ backgroundColor: rep.authorColor }}
                        >
                          {rep.authorInitials}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white">
                            {rep.authorName}{' '}
                            <span className="text-[10px] text-slate-500 font-normal">
                              {rep.time}
                            </span>
                          </p>
                          <p className="text-xs text-slate-300 mt-0.5">{rep.text}</p>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <form
                  onSubmit={handleSendThreadReply}
                  className="p-3 border-t border-white/8 flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={threadDraft}
                    onChange={(e) => setThreadDraft(e.target.value)}
                    placeholder="Im Thread antworten…"
                    className="flex-1 px-3 py-2 rounded-xl bg-[#131726] border border-white/10 text-xs text-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="p-2 rounded-xl bg-[#5865F2] text-white cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </form>
              </aside>
            )}

            {/* Right Member List Sidebar */}
            {showMembersSidebar && !threadParentMessage && (
              <aside className="hidden lg:flex w-[224px] border-l border-white/8 bg-[#0D101B] flex-col overflow-y-auto p-3 space-y-4 shrink-0">
                <div>
                  <p className="px-2 text-[11px] font-bold tracking-wider text-slate-400 uppercase mb-1.5">
                    Online — {onlineMembers.length}
                  </p>
                  <div className="space-y-1">
                    {onlineMembers.map((member) => {
                      const topRole = activeServer.roles.find((r) =>
                        member.roleIds.includes(r.id)
                      );
                      return (
                        <div
                          key={member.id}
                          className="px-2 py-1.5 rounded-xl hover:bg-white/5 flex items-center gap-2.5"
                        >
                          <div className="relative shrink-0">
                            <div
                              className="w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold text-white"
                              style={{ backgroundColor: member.avatarColor }}
                            >
                              {member.avatarInitials}
                            </div>
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#0D101B] ${
                                PRESENCE_META[member.status].dotClass
                              }`}
                            />
                          </div>
                          <div className="min-w-0">
                            <p
                              className="text-xs font-semibold truncate"
                              style={{ color: topRole?.color || '#E2E8F0' }}
                            >
                              {member.name}
                            </p>
                            {member.activity && (
                              <p className="text-[10px] text-slate-400 truncate">
                                {member.activity}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {botMembers.length > 0 && (
                  <div>
                    <p className="px-2 text-[11px] font-bold tracking-wider text-slate-400 uppercase mb-1.5">
                      Bots &amp; Apps — {botMembers.length}
                    </p>
                    <div className="space-y-1">
                      {botMembers.map((bot) => (
                        <div
                          key={bot.id}
                          className="px-2 py-1.5 rounded-xl hover:bg-white/5 flex items-center gap-2.5"
                        >
                          <div
                            className="w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold text-white shrink-0"
                            style={{ backgroundColor: bot.avatarColor }}
                          >
                            {bot.avatarInitials}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate">
                              {bot.name}
                            </p>
                            <p className="text-[10px] text-[#8B9BFF] truncate">
                              BOT · Aktiv
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {offlineMembers.length > 0 && (
                  <div>
                    <p className="px-2 text-[11px] font-bold tracking-wider text-slate-400 uppercase mb-1.5">
                      Offline — {offlineMembers.length}
                    </p>
                    <div className="space-y-1 opacity-60">
                      {offlineMembers.map((m) => (
                        <div
                          key={m.id}
                          className="px-2 py-1.5 rounded-xl flex items-center gap-2.5"
                        >
                          <div
                            className="w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold text-white shrink-0"
                            style={{ backgroundColor: m.avatarColor }}
                          >
                            {m.avatarInitials}
                          </div>
                          <p className="text-xs text-slate-300 truncate">{m.name}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </aside>
            )}
          </div>
        )}
      </main>

      {/* Create Server Modal */}
      {showCreateServer && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateServer}
            className="w-full max-w-md bg-[#131726] border border-white/12 rounded-3xl p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg text-white flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-[#8B9BFF]" />
                Neuen Discord-Server erstellen
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateServer(false)}
                className="p-1.5 rounded-full hover:bg-white/10 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-4 gap-3">
              <div className="col-span-3">
                <label className="block text-xs text-slate-300 mb-1.5">Servername</label>
                <input
                  type="text"
                  value={newServerName}
                  onChange={(e) => setNewServerName(e.target.value)}
                  placeholder="z. B. Apex Clan EU"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/10 text-sm text-white focus:outline-none focus:border-[#5865F2]"
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1.5">Icon</label>
                <input
                  type="text"
                  value={newServerEmoji}
                  onChange={(e) => setNewServerEmoji(e.target.value)}
                  maxLength={4}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#0B0E17] border border-white/10 text-sm text-white text-center focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs text-slate-300">Vorlage wählen</label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'gaming', label: 'Gaming Squad' },
                    { id: 'creator', label: 'Creator Hub' },
                    { id: 'blank', label: 'Minimal' },
                  ] as const
                ).map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setNewServerTemplate(tpl.id)}
                    className={`py-2 px-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                      newServerTemplate === tpl.id
                        ? 'bg-[#5865F2]/25 border-[#5865F2] text-white'
                        : 'bg-[#0B0E17] border-white/10 text-slate-400'
                    }`}
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateServer(false)}
                className="px-4 py-2 rounded-xl bg-white/8 text-xs text-slate-300 cursor-pointer"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] text-white text-xs font-semibold cursor-pointer"
              >
                Server anlegen
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Server Management & Real Discord OAuth Modal */}
      {settingsModalState.open && activeServer && (
        <DiscordServerSettingsModal
          server={activeServer}
          initialTab={settingsModalState.tab}
          discordAuth={discordAuth}
          connectingDiscord={connectingDiscord}
          onConnectDiscord={handleConnectDiscord}
          onDisconnectDiscord={handleDisconnectDiscord}
          onUpdateServer={updateCurrentServer}
          onImportRealGuild={handleImportRealGuild}
          onDeleteServer={(id) => {
            onUpdateServers((prev) => prev.filter((s) => s.id !== id));
            const fallback = servers.find((s) => s.id !== id);
            if (fallback) {
              setActiveServerId(fallback.id);
              setActiveChannelId(fallback.channels[0]?.id || '');
            }
            onNotify('Server gelöscht.');
          }}
          canDeleteServer={servers.length > 1}
          onNotify={onNotify}
          onClose={() => setSettingsModalState({ open: false, tab: 'overview' })}
        />
      )}
    </div>
  );
};
