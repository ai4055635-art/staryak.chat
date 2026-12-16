import React, { useEffect, useState } from 'react';
import {
  X,
  Hash,
  Volume2,
  Video,
  Radio,
  Megaphone,
  MessageSquare,
  Plus,
  Trash2,
  Shield,
  Users,
  Link2,
  Copy,
  Check,
  Sparkles,
  RefreshCw,
  LogOut,
  ExternalLink,
  FolderPlus,
} from 'lucide-react';
import {
  DiscordAuthStatus,
  DiscordChannel,
  DiscordChannelType,
  DiscordPermissionKey,
  DiscordRole,
  DiscordServer,
  RemoteDiscordGuild,
} from '../types';
import {
  buildDiscordAvatarUrl,
  buildDiscordGuildIconUrl,
  connectDiscordDemo,
  createRealDiscordChannel,
  createRealDiscordInvite,
  createRealDiscordRole,
  deleteRealDiscordChannel,
  fetchRealDiscordGuildDetails,
  fetchRealDiscordGuilds,
} from '../services/discordClient';

interface DiscordServerSettingsModalProps {
  server: DiscordServer;
  initialTab?: 'overview' | 'channels' | 'roles' | 'members' | 'discord_sync';
  discordAuth: DiscordAuthStatus | null;
  connectingDiscord: boolean;
  onConnectDiscord: () => void;
  onDisconnectDiscord: () => void;
  onUpdateServer: (updater: (srv: DiscordServer) => DiscordServer) => void;
  onImportRealGuild: (
    guild: RemoteDiscordGuild,
    details: Awaited<ReturnType<typeof fetchRealDiscordGuildDetails>>
  ) => void;
  onDeleteServer: (serverId: string) => void;
  canDeleteServer: boolean;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

const PERMISSION_LABELS: Array<{ key: DiscordPermissionKey; label: string }> = [
  { key: 'admin', label: 'Administrator (Vollzugriff)' },
  { key: 'manage_server', label: 'Server verwalten' },
  { key: 'manage_channels', label: 'Kanäle & Kategorien verwalten' },
  { key: 'manage_roles', label: 'Rollen verwalten' },
  { key: 'moderate_members', label: 'Mitglieder moderieren / kicken' },
  { key: 'send_messages', label: 'Nachrichten & Threads senden' },
  { key: 'voice_video', label: 'Sprach- & Videoanrufe nutzen' },
  { key: 'screen_share', label: 'Bildschirm teilen & Soundboard' },
];

const CHANNEL_TYPE_META: Array<{
  type: DiscordChannelType;
  label: string;
  discordNumeric: number;
  icon: React.ReactNode;
}> = [
  { type: 'text', label: 'Textkanal (#)', discordNumeric: 0, icon: <Hash className="w-4 h-4" /> },
  {
    type: 'announcement',
    label: 'Ankündigungen',
    discordNumeric: 5,
    icon: <Megaphone className="w-4 h-4" />,
  },
  {
    type: 'forum',
    label: 'Forum / Suche',
    discordNumeric: 15,
    icon: <MessageSquare className="w-4 h-4" />,
  },
  {
    type: 'voice',
    label: 'Sprachkanal (Voice)',
    discordNumeric: 2,
    icon: <Volume2 className="w-4 h-4" />,
  },
  {
    type: 'video',
    label: 'Videokanal (Cam & Screen)',
    discordNumeric: 2,
    icon: <Video className="w-4 h-4" />,
  },
  {
    type: 'stage',
    label: 'Stage / Bühne',
    discordNumeric: 13,
    icon: <Radio className="w-4 h-4" />,
  },
];

export const DiscordServerSettingsModal: React.FC<DiscordServerSettingsModalProps> = ({
  server,
  initialTab = 'overview',
  discordAuth,
  connectingDiscord,
  onConnectDiscord,
  onDisconnectDiscord,
  onUpdateServer,
  onImportRealGuild,
  onDeleteServer,
  canDeleteServer,
  onNotify,
  onClose,
}) => {
  const [tab, setTab] = useState<'overview' | 'channels' | 'roles' | 'members' | 'discord_sync'>(
    initialTab
  );

  // Overview state
  const [srvName, setSrvName] = useState(server.name);
  const [srvEmoji, setSrvEmoji] = useState(server.iconEmoji);
  const [srvColor, setSrvColor] = useState(server.accentColor);
  const [srvDesc, setSrvDesc] = useState(server.description);
  const [srvRegion, setSrvRegion] = useState(server.region);

  // Channel & category creator state
  const [newCatName, setNewCatName] = useState('');
  const [newChName, setNewChName] = useState('');
  const [newChType, setNewChType] = useState<DiscordChannelType>('text');
  const [newChCatId, setNewChCatId] = useState(server.categories[0]?.id || '');
  const [newChTopic, setNewChTopic] = useState('');
  const [newChSlowmode, setNewChSlowmode] = useState(0);
  const [newChNsfw, setNewChNsfw] = useState(false);

  // Role creator state
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleColor, setNewRoleColor] = useState('#8B9BFF');

  // Invites
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Real Discord Guilds state
  const [remoteGuilds, setRemoteGuilds] = useState<RemoteDiscordGuild[]>([]);
  const [loadingGuilds, setLoadingGuilds] = useState(false);
  const [guildsError, setGuildsError] = useState<string | null>(null);
  const [syncingGuildId, setSyncingGuildId] = useState<string | null>(null);

  const loadRemoteGuilds = async () => {
    if (!discordAuth?.connected) return;
    setLoadingGuilds(true);
    setGuildsError(null);
    try {
      const res = await fetchRealDiscordGuilds();
      setRemoteGuilds(res.guilds);
    } catch (err) {
      setGuildsError(err instanceof Error ? err.message : 'Serverliste konnte nicht geladen werden.');
    } finally {
      setLoadingGuilds(false);
    }
  };

  useEffect(() => {
    if (tab === 'discord_sync' && discordAuth?.connected) {
      void loadRemoteGuilds();
    }
  }, [tab, discordAuth?.connected]);

  const handleSaveOverview = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = srvName.trim() || server.name;
    const initials = cleanName
      .split(' ')
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
    onUpdateServer((prev) => ({
      ...prev,
      name: cleanName,
      initials: initials || prev.initials,
      iconEmoji: srvEmoji.trim() || '🎮',
      accentColor: srvColor,
      description: srvDesc.trim(),
      region: srvRegion,
    }));
    onNotify('Server-Einstellungen gespeichert.');
  };

  const handleAddCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    const catId = `cat-${Date.now()}`;
    onUpdateServer((prev) => ({
      ...prev,
      categories: [...prev.categories, { id: catId, name: newCatName.trim().toUpperCase() }],
    }));
    if (!newChCatId) setNewChCatId(catId);
    setNewCatName('');
    onNotify('Kategorie erstellt.');
  };

  const handleAddChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newChName.trim();
    if (!cleanName) return;

    const targetCategoryId = newChCatId || server.categories[0]?.id || 'cat-default';
    let linkedChannelId: string | undefined;

    if (server.linkedGuildId && discordAuth?.connected && discordAuth.botConfigured) {
      try {
        const meta = CHANNEL_TYPE_META.find((m) => m.type === newChType);
        const created = await createRealDiscordChannel(server.linkedGuildId, {
          name:
            newChType === 'voice' || newChType === 'video' || newChType === 'stage'
              ? cleanName
              : cleanName.toLowerCase().replace(/\s+/g, '-'),
          type: meta?.discordNumeric ?? 0,
          topic: newChTopic.trim() || undefined,
          nsfw: newChNsfw,
          rate_limit_per_user: newChSlowmode,
        });
        linkedChannelId = created.id;
      } catch (err) {
        onNotify(
          err instanceof Error
            ? `Lokal erstellt (Discord-Sync: ${err.message})`
            : 'Kanal lokal erstellt.'
        );
      }
    }

    const ch: DiscordChannel = {
      id: `ch-${Date.now()}`,
      categoryId: targetCategoryId,
      name:
        newChType === 'voice' || newChType === 'video' || newChType === 'stage'
          ? cleanName
          : cleanName.toLowerCase().replace(/\s+/g, '-'),
      type: newChType,
      topic: newChTopic.trim() || `${cleanName} Kanal`,
      slowmodeSec: newChSlowmode,
      nsfw: newChNsfw,
      bitrateKbps: 96,
      linkedDiscordChannelId: linkedChannelId,
    };

    onUpdateServer((prev) => {
      const hasCat = prev.categories.some((c) => c.id === targetCategoryId);
      return {
        ...prev,
        categories: hasCat
          ? prev.categories
          : [...prev.categories, { id: targetCategoryId, name: 'KANÄLE' }],
        channels: [...prev.channels, ch],
      };
    });

    setNewChName('');
    setNewChTopic('');
    onNotify(`Kanal „${ch.name}“ erstellt.`);
  };

  const handleDeleteChannel = async (ch: DiscordChannel) => {
    if (server.channels.length <= 1) {
      onNotify('Mindestens ein Kanal muss auf dem Server bleiben.');
      return;
    }
    if (ch.linkedDiscordChannelId && discordAuth?.connected && discordAuth.botConfigured) {
      await deleteRealDiscordChannel(ch.linkedDiscordChannelId).catch(() => {});
    }
    onUpdateServer((prev) => ({
      ...prev,
      channels: prev.channels.filter((item) => item.id !== ch.id),
    }));
    onNotify(`Kanal „${ch.name}“ gelöscht.`);
  };

  const handleAddRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoleName.trim()) return;
    if (server.linkedGuildId && discordAuth?.connected && discordAuth.botConfigured) {
      await createRealDiscordRole(server.linkedGuildId, newRoleName.trim(), newRoleColor).catch(
        () => {}
      );
    }
    const role: DiscordRole = {
      id: `role-${Date.now()}`,
      name: newRoleName.trim(),
      color: newRoleColor,
      hoist: true,
      mentionable: true,
      permissions: ['send_messages', 'voice_video', 'screen_share'],
    };
    onUpdateServer((prev) => ({
      ...prev,
      roles: [...prev.roles, role],
    }));
    setNewRoleName('');
    onNotify(`Rolle „${role.name}“ hinzugefügt.`);
  };

  const handleToggleRolePerm = (roleId: string, perm: DiscordPermissionKey) => {
    onUpdateServer((prev) => ({
      ...prev,
      roles: prev.roles.map((r) => {
        if (r.id !== roleId) return r;
        const exists = r.permissions.includes(perm);
        return {
          ...r,
          permissions: exists
            ? r.permissions.filter((p) => p !== perm)
            : [...r.permissions, perm],
        };
      }),
    }));
  };

  const handleCreateInvite = async () => {
    const firstChannel = server.channels[0];
    let code = Math.random().toString(36).slice(2, 8);
    let url = `${window.location.origin}/?invite=${encodeURIComponent(`${server.name}-${code}`)}`;

    if (
      firstChannel?.linkedDiscordChannelId &&
      discordAuth?.connected &&
      discordAuth.botConfigured
    ) {
      try {
        const real = await createRealDiscordInvite(firstChannel.linkedDiscordChannelId);
        code = real.code;
        url = real.url;
      } catch {
        // fallback to StarYak server invite
      }
    }

    onUpdateServer((prev) => ({
      ...prev,
      invites: [
        {
          id: `inv-${Date.now()}`,
          code,
          url,
          channelName: firstChannel ? `#${firstChannel.name}` : '#allgemein',
          expiresInLabel: '24 Stunden',
          uses: 0,
          maxUses: 25,
          createdAt: 'Gerade eben',
        },
        ...prev.invites,
      ],
    }));
    onNotify('Neuer Einladungslink erstellt.');
  };

  const handleCopyInvite = (code: string, url: string) => {
    void navigator.clipboard?.writeText(url);
    setCopiedCode(code);
    onNotify('Einladungslink kopiert.');
    window.setTimeout(() => setCopiedCode(null), 1800);
  };

  const handleSyncGuild = async (guild: RemoteDiscordGuild) => {
    setSyncingGuildId(guild.id);
    try {
      const details = await fetchRealDiscordGuildDetails(guild.id);
      onImportRealGuild(guild, details);
      onNotify(
        details.botInGuild
          ? `Server „${guild.name}“ mit ${details.channels.length} Kanälen synchronisiert!`
          : `Server „${guild.name}“ verknüpft! Lade den Bot ein, um Live-Kanäle zu verwalten.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Synchronisierung fehlgeschlagen.');
    } finally {
      setSyncingGuildId(null);
    }
  };

  const discordAvatar = buildDiscordAvatarUrl(discordAuth?.user);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-5">
      <div className="w-full max-w-4xl max-h-[90vh] bg-[#131726] border border-white/12 rounded-3xl shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-white/8 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center text-lg shrink-0"
              style={{ backgroundColor: server.accentColor }}
            >
              {server.iconEmoji || server.initials}
            </div>
            <div className="min-w-0">
              <h3 className="font-display font-bold text-base sm:text-lg text-white truncate">
                {server.name} · Verwaltung
              </h3>
              <p className="text-xs text-slate-400 truncate">
                Kanäle, Kategorien, Rollen, Einladungen &amp; Discord-Anbindung
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 pt-3 pb-2 border-b border-white/8 flex items-center gap-2 overflow-x-auto shrink-0">
          {(
            [
              { id: 'overview', label: 'Übersicht' },
              { id: 'channels', label: `Kanäle (${server.channels.length})` },
              { id: 'roles', label: `Rollen (${server.roles.length})` },
              { id: 'members', label: 'Mitglieder & Einladungen' },
              { id: 'discord_sync', label: 'Discord OAuth & Sync' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                tab === item.id
                  ? 'bg-[#5865F2] text-white'
                  : 'bg-[#0B0E17] text-slate-300 border border-white/8 hover:border-white/20'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {tab === 'overview' && (
            <form onSubmit={handleSaveOverview} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-slate-300 mb-1.5">Servername</label>
                  <input
                    type="text"
                    value={srvName}
                    onChange={(e) => setSrvName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/10 text-sm text-white focus:outline-none focus:border-[#5865F2]"
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-300 mb-1.5">Server-Icon (Emoji)</label>
                    <input
                      type="text"
                      value={srvEmoji}
                      onChange={(e) => setSrvEmoji(e.target.value)}
                      maxLength={4}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/10 text-sm text-white text-center focus:outline-none focus:border-[#5865F2]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1.5">Akzentfarbe</label>
                    <input
                      type="color"
                      value={srvColor}
                      onChange={(e) => setSrvColor(e.target.value)}
                      className="w-full h-[42px] rounded-xl bg-[#0B0E17] border border-white/10 p-1 cursor-pointer"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1.5">Beschreibung</label>
                <textarea
                  rows={2}
                  value={srvDesc}
                  onChange={(e) => setSrvDesc(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/10 text-sm text-white focus:outline-none focus:border-[#5865F2] resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-slate-300 mb-1.5">Sprach-Region</label>
                  <select
                    value={srvRegion}
                    onChange={(e) => setSrvRegion(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0E17] border border-white/10 text-sm text-white focus:outline-none focus:border-[#5865F2]"
                  >
                    <option value="Frankfurt (EU-Central)">Frankfurt (EU-Central)</option>
                    <option value="Rotterdam (EU-West)">Rotterdam (EU-West)</option>
                    <option value="Stockholm (EU-North)">Stockholm (EU-North)</option>
                    <option value="US East">US East</option>
                  </select>
                </div>

                <div className="p-3.5 rounded-xl bg-[#0B0E17] border border-white/10 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-fuchsia-400" />
                      Server-Boost Level {server.boostLevel}
                    </p>
                    <p className="text-[11px] text-slate-400 tabular-nums">
                      {server.boostCount} Boosts aktiv · HD-Video &amp; 128 kbps Audio
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateServer((prev) => {
                        const nextCount = prev.boostCount + 1;
                        return {
                          ...prev,
                          boostCount: nextCount,
                          boostLevel: nextCount >= 14 ? 3 : nextCount >= 7 ? 2 : nextCount >= 2 ? 1 : 0,
                        };
                      });
                      onNotify('Server geboostet!');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-fuchsia-500/20 border border-fuchsia-400/40 text-fuchsia-200 text-xs font-semibold cursor-pointer hover:bg-fuchsia-500/30"
                  >
                    Boosten
                  </button>
                </div>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                {canDeleteServer ? (
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteServer(server.id);
                      onClose();
                    }}
                    className="px-4 py-2 rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-rose-500/25"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Server löschen</span>
                  </button>
                ) : (
                  <span className="text-xs text-slate-500">Hauptserver kann nicht gelöscht werden</span>
                )}

                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] text-white text-xs font-semibold cursor-pointer"
                >
                  Änderungen speichern
                </button>
              </div>
            </form>
          )}

          {tab === 'channels' && (
            <div className="space-y-5">
              {/* Create Category */}
              <form
                onSubmit={handleAddCategory}
                className="p-4 rounded-2xl bg-[#0B0E17] border border-white/10 flex flex-col sm:flex-row gap-3 items-stretch sm:items-end"
              >
                <div className="flex-1">
                  <label className="block text-xs text-slate-300 mb-1.5">Neue Kategorie</label>
                  <input
                    type="text"
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    placeholder="z. B. TURNIERE & CLIPS"
                    className="w-full px-3.5 py-2 rounded-xl bg-[#131726] border border-white/10 text-sm text-white focus:outline-none focus:border-[#5865F2]"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <FolderPlus className="w-4 h-4" />
                  <span>Kategorie erstellen</span>
                </button>
              </form>

              {/* Create Channel */}
              <form
                onSubmit={handleAddChannel}
                className="p-4 rounded-2xl bg-[#0B0E17] border border-white/10 space-y-3"
              >
                <p className="text-xs font-semibold text-white">Neuen Kanal erstellen</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Kanaltyp</label>
                    <select
                      value={newChType}
                      onChange={(e) => setNewChType(e.target.value as DiscordChannelType)}
                      className="w-full px-3 py-2 rounded-xl bg-[#131726] border border-white/10 text-xs text-white focus:outline-none"
                    >
                      {CHANNEL_TYPE_META.map((m) => (
                        <option key={m.type} value={m.type}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Kategorie</label>
                    <select
                      value={newChCatId}
                      onChange={(e) => setNewChCatId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[#131726] border border-white/10 text-xs text-white focus:outline-none"
                    >
                      {server.categories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Kanalname</label>
                    <input
                      type="text"
                      value={newChName}
                      onChange={(e) => setNewChName(e.target.value)}
                      placeholder="z. B. valorant-squad"
                      className="w-full px-3 py-2 rounded-xl bg-[#131726] border border-white/10 text-xs text-white focus:outline-none focus:border-[#5865F2]"
                      required
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                  <input
                    type="text"
                    value={newChTopic}
                    onChange={(e) => setNewChTopic(e.target.value)}
                    placeholder="Kanalthema / Beschreibung (optional)"
                    className="sm:col-span-2 px-3 py-2 rounded-xl bg-[#131726] border border-white/10 text-xs text-white focus:outline-none"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <select
                      value={newChSlowmode}
                      onChange={(e) => setNewChSlowmode(Number(e.target.value))}
                      className="px-2.5 py-2 rounded-xl bg-[#131726] border border-white/10 text-xs text-white"
                      title="Slowmode"
                    >
                      <option value={0}>Slowmode: Aus</option>
                      <option value={5}>Slowmode: 5s</option>
                      <option value={15}>Slowmode: 15s</option>
                      <option value={60}>Slowmode: 60s</option>
                    </select>
                    <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newChNsfw}
                        onChange={(e) => setNewChNsfw(e.target.checked)}
                        className="accent-[#5865F2]"
                      />
                      18+
                    </label>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Kanal anlegen</span>
                  </button>
                </div>
              </form>

              {/* Channel List grouped by category */}
              <div className="space-y-3">
                {server.categories.map((cat) => {
                  const catChannels = server.channels.filter((c) => c.categoryId === cat.id);
                  return (
                    <div
                      key={cat.id}
                      className="rounded-2xl bg-[#0B0E17] border border-white/10 overflow-hidden"
                    >
                      <div className="px-4 py-2.5 bg-white/4 flex items-center justify-between">
                        <span className="text-xs font-bold tracking-wider text-slate-300">
                          {cat.name}
                        </span>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {catChannels.length} Kanäle
                        </span>
                      </div>
                      <div className="divide-y divide-white/6">
                        {catChannels.length === 0 ? (
                          <p className="px-4 py-3 text-xs text-slate-500">Noch keine Kanäle</p>
                        ) : (
                          catChannels.map((ch) => (
                            <div
                              key={ch.id}
                              className="px-4 py-2.5 flex items-center justify-between gap-3"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="text-slate-400">
                                  {CHANNEL_TYPE_META.find((m) => m.type === ch.type)?.icon || (
                                    <Hash className="w-4 h-4" />
                                  )}
                                </span>
                                <div className="min-w-0">
                                  <p className="text-sm font-medium text-white truncate">
                                    {ch.name}
                                    {ch.nsfw ? ' (18+)' : ''}
                                  </p>
                                  <p className="text-[11px] text-slate-400 truncate">
                                    {ch.topic}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleDeleteChannel(ch)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer shrink-0"
                                title="Kanal löschen"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'roles' && (
            <div className="space-y-5">
              <form
                onSubmit={handleAddRole}
                className="p-4 rounded-2xl bg-[#0B0E17] border border-white/10 flex flex-col sm:flex-row gap-3 items-stretch sm:items-end"
              >
                <div className="flex-1">
                  <label className="block text-xs text-slate-300 mb-1.5">Neue Rolle</label>
                  <input
                    type="text"
                    value={newRoleName}
                    onChange={(e) => setNewRoleName(e.target.value)}
                    placeholder="z. B. Turnier-Orga oder Streamer"
                    className="w-full px-3.5 py-2 rounded-xl bg-[#131726] border border-white/10 text-sm text-white focus:outline-none focus:border-[#5865F2]"
                    required
                  />
                </div>
                <div className="w-24">
                  <label className="block text-xs text-slate-300 mb-1.5">Farbe</label>
                  <input
                    type="color"
                    value={newRoleColor}
                    onChange={(e) => setNewRoleColor(e.target.value)}
                    className="w-full h-[38px] rounded-xl bg-[#131726] border border-white/10 p-1 cursor-pointer"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Shield className="w-4 h-4" />
                  <span>Rolle erstellen</span>
                </button>
              </form>

              <div className="space-y-3">
                {server.roles.map((role) => (
                  <div
                    key={role.id}
                    className="p-4 rounded-2xl bg-[#0B0E17] border border-white/10 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="w-3.5 h-3.5 rounded-full shrink-0"
                          style={{ backgroundColor: role.color }}
                        />
                        <span className="font-semibold text-sm text-white">{role.name}</span>
                      </div>
                      {server.roles.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateServer((prev) => ({
                              ...prev,
                              roles: prev.roles.filter((r) => r.id !== role.id),
                            }));
                            onNotify(`Rolle „${role.name}“ entfernt.`);
                          }}
                          className="text-xs text-slate-400 hover:text-rose-400 cursor-pointer"
                        >
                          Löschen
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {PERMISSION_LABELS.map((p) => {
                        const checked = role.permissions.includes(p.key);
                        return (
                          <label
                            key={p.key}
                            className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleToggleRolePerm(role.id, p.key)}
                              className="accent-[#5865F2]"
                            />
                            <span>{p.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'members' && (
            <div className="space-y-5">
              {/* Invites */}
              <div className="p-4 rounded-2xl bg-[#0B0E17] border border-white/10 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-white flex items-center gap-2">
                      <Link2 className="w-4 h-4 text-[#8B9BFF]" />
                      Server-Einladungen
                    </p>
                    <p className="text-xs text-slate-400">
                      Teile einen Einladungslink für Freunde oder deine Community.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCreateInvite}
                    className="px-3.5 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    + Link erzeugen
                  </button>
                </div>

                <div className="space-y-2">
                  {server.invites.map((inv) => (
                    <div
                      key={inv.id}
                      className="px-3.5 py-2.5 rounded-xl bg-[#131726] border border-white/8 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-mono text-white truncate">{inv.url}</p>
                        <p className="text-[11px] text-slate-400">
                          Kanal {inv.channelName} · {inv.expiresInLabel} · {inv.uses} Nutzungen
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyInvite(inv.code, inv.url)}
                        className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-xs text-white inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        {copiedCode === inv.code ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedCode === inv.code ? 'Kopiert' : 'Kopieren'}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Member Role Management */}
              <div className="p-4 rounded-2xl bg-[#0B0E17] border border-white/10 space-y-3">
                <p className="text-sm font-semibold text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#8B9BFF]" />
                  Mitglieder ({server.members.length})
                </p>

                <div className="divide-y divide-white/8">
                  {server.members.map((member) => (
                    <div
                      key={member.id}
                      className="py-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
                          style={{ backgroundColor: member.avatarColor }}
                        >
                          {member.avatarInitials}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">
                            {member.name}
                          </p>
                          <p className="text-xs text-slate-400 truncate">
                            @{member.username} · {member.activity || member.status}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {server.roles.map((role) => {
                          const hasRole = member.roleIds.includes(role.id);
                          return (
                            <button
                              key={role.id}
                              type="button"
                              onClick={() => {
                                onUpdateServer((prev) => ({
                                  ...prev,
                                  members: prev.members.map((m) => {
                                    if (m.id !== member.id) return m;
                                    const nextRoles = hasRole
                                      ? m.roleIds.filter((id) => id !== role.id)
                                      : [...m.roleIds, role.id];
                                    return {
                                      ...m,
                                      roleIds: nextRoles.length > 0 ? nextRoles : [role.id],
                                    };
                                  }),
                                }));
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors ${
                                hasRole
                                  ? 'border-white/30 text-white bg-white/12'
                                  : 'border-white/8 text-slate-500 hover:text-slate-300'
                              }`}
                              style={hasRole ? { borderColor: role.color, color: role.color } : undefined}
                            >
                              {role.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'discord_sync' && (
            <div className="space-y-4">
              {/* Discord Account Card */}
              <div className="p-4 rounded-2xl bg-[#0B0E17] border border-white/10 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  {discordAvatar ? (
                    <img
                      src={discordAvatar}
                      alt={discordAuth?.user?.username || 'Discord'}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-full object-cover border border-[#5865F2]"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-[#5865F2] flex items-center justify-center text-white font-bold text-lg shrink-0">
                      D
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white truncate">
                      {discordAuth?.connected
                        ? discordAuth.user?.global_name || discordAuth.user?.username || 'Discord verbunden'
                        : 'Discord-Konto verknüpfen'}
                    </p>
                    <p className="text-xs text-slate-400 truncate">
                      {discordAuth?.connected
                        ? `@${discordAuth.user?.username || 'discord'} · OAuth 2.0 aktiv`
                        : discordAuth?.configured === false
                        ? 'DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET in den App-Secrets hinterlegen'
                        : 'Verbinde dein echtes Discord-Profil & lade deine Server'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {discordAuth?.connected ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void loadRemoteGuilds()}
                        className="px-3.5 py-2 rounded-xl bg-white/8 hover:bg-white/14 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${loadingGuilds ? 'animate-spin' : ''}`} />
                        <span>Aktualisieren</span>
                      </button>
                      <button
                        type="button"
                        onClick={onDisconnectDiscord}
                        className="px-3.5 py-2 rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Trennen</span>
                      </button>
                    </>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={onConnectDiscord}
                        disabled={connectingDiscord}
                        className="px-4 py-2.5 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                      >
                        {connectingDiscord ? 'Verbinde…' : 'Mit Discord verbinden'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await connectDiscordDemo();
                            onNotify('Discord Test-Modus erfolgreich gestartet!');
                            window.location.reload();
                          } catch (err) {
                            onNotify(err instanceof Error ? err.message : 'Fehler im Test-Modus.');
                          }
                        }}
                        className="px-4 py-2.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/40 text-emerald-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>⚡ Test-Modus (Ohne Secrets)</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {!discordAuth?.botConfigured && (
                <div className="p-3.5 rounded-2xl bg-indigo-500/10 border border-[#8B9BFF]/25 text-xs text-slate-300 space-y-1">
                  <p className="font-semibold text-white">Hinweis zu Live-Kanälen &amp; Rollen auf Discord</p>
                  <p>
                    Mit OAuth2 (<code className="text-[#8B9BFF]">DISCORD_CLIENT_ID</code> &amp;{' '}
                    <code className="text-[#8B9BFF]">DISCORD_CLIENT_SECRET</code>) lädst du sofort dein Discord-Profil und alle deine Server. Wenn du zusätzlich einen{' '}
                    <code className="text-[#8B9BFF]">DISCORD_BOT_TOKEN</code> hinterlegst und den Bot auf deinen Server einlädst, synchronisiert StarYak echte Discord-Kanäle, Rollen, Einladungen &amp; Nachrichten bidirektional.
                  </p>
                </div>
              )}

              {guildsError && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/30 text-xs text-rose-200">
                  {guildsError}
                </div>
              )}

              {discordAuth?.connected && (
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Deine Discord-Server ({remoteGuilds.length})
                  </p>
                  {loadingGuilds ? (
                    <p className="text-xs text-slate-400 py-4">Lade Discord-Server…</p>
                  ) : remoteGuilds.length === 0 ? (
                    <p className="text-xs text-slate-400 py-4">
                      Keine Discord-Server in deinem Account gefunden.
                    </p>
                  ) : (
                    remoteGuilds.map((guild) => {
                      const iconUrl = buildDiscordGuildIconUrl(guild);
                      return (
                        <div
                          key={guild.id}
                          className="p-3.5 rounded-2xl bg-[#0B0E17] border border-white/10 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {iconUrl ? (
                              <img
                                src={iconUrl}
                                alt={guild.name}
                                referrerPolicy="no-referrer"
                                className="w-10 h-10 rounded-xl object-cover shrink-0"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-xl bg-[#5865F2]/25 border border-[#5865F2]/40 flex items-center justify-center text-white font-bold text-sm shrink-0">
                                {guild.name.slice(0, 2).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-white truncate">
                                {guild.name}
                              </p>
                              <p className="text-xs text-slate-400">
                                {guild.owner ? 'Eigentümer' : guild.canManage ? 'Verwalter' : 'Mitglied'}
                                {guild.memberCount > 0 ? ` · ${guild.memberCount} Mitglieder` : ''}
                                {guild.botInGuild ? ' · Bot aktiv' : ''}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {!guild.botInGuild && guild.canManage && guild.botInviteUrl && (
                              <a
                                href={guild.botInviteUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-3 py-1.5 rounded-xl bg-white/8 hover:bg-white/14 text-xs font-medium text-slate-200 inline-flex items-center gap-1"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span>Bot einladen</span>
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleSyncGuild(guild)}
                              disabled={syncingGuildId === guild.id}
                              className="px-3.5 py-1.5 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                            >
                              {syncingGuildId === guild.id ? 'Importiere…' : 'In Hub importieren'}
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
