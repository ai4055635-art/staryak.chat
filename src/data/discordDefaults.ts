import { DiscordServer } from '../types';

export const DEFAULT_DISCORD_SERVERS: DiscordServer[] = [
  {
    id: 'srv-staryak-gaming',
    name: 'StarYak Gaming Lounge',
    initials: 'SG',
    iconEmoji: '🎮',
    accentColor: '#5865F2',
    description:
      'Zentraler Community-Server für Voice-Lobbies, Video-Squads, Turniere und Team-Suche.',
    region: 'Frankfurt (EU-Central)',
    boostLevel: 1,
    boostCount: 2,
    categories: [
      { id: 'cat-info', name: 'INFO & START' },
      { id: 'cat-text', name: 'COMMUNITY' },
      { id: 'cat-voice', name: 'SPRACH- & VIDEOKANÄLE' },
    ],
    channels: [
      {
        id: 'ch-willkommen',
        categoryId: 'cat-info',
        name: 'willkommen',
        type: 'text',
        topic: 'Willkommen in der StarYak Gaming Lounge! Verbinde hier deine Kanäle oder starte direkte Squads.',
      },
      {
        id: 'ch-ankuendigungen',
        categoryId: 'cat-info',
        name: 'ankündigungen',
        type: 'announcement',
        topic: 'Offizielle Patch-Notes und Community-Updates.',
      },
      {
        id: 'ch-lounge',
        categoryId: 'cat-text',
        name: 'allgemein',
        type: 'text',
        topic: 'Allgemeiner Talk & Game-Diskussionen.',
        slowmodeSec: 0,
      },
      {
        id: 'ch-mitspieler',
        categoryId: 'cat-text',
        name: 'suche-mitspieler',
        type: 'forum',
        topic: 'LFG-Board: Finde Mitspieler für deine Games.',
      },
      {
        id: 'ch-voice-lobby',
        categoryId: 'cat-voice',
        name: 'Squad Voice 1',
        type: 'voice',
        topic: 'Offener Sprachkanal',
        bitrateKbps: 96,
        userLimit: 10,
      },
      {
        id: 'ch-video-call',
        categoryId: 'cat-voice',
        name: 'Kamera & Stream Room',
        type: 'video',
        topic: 'Live-Videoanruf & Bildschirmübertragung',
        bitrateKbps: 128,
        userLimit: 12,
      },
    ],
    roles: [
      {
        id: 'role-admin',
        name: 'Server-Admin',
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
        name: 'Du (Server-Gründer)',
        username: 'staryak_owner',
        avatarInitials: 'DU',
        avatarColor: '#5865F2',
        status: 'online',
        activity: 'Bereit für Voice & Video',
        roleIds: ['role-admin'],
        isOwner: true,
      },
      {
        id: 'mem-yaki-bot',
        name: 'Yaki Guard Bot',
        username: 'yaki_bot',
        avatarInitials: 'YB',
        avatarColor: '#F59E0B',
        status: 'online',
        activity: 'Moderiert Kanäle & Sync',
        roleIds: ['role-admin'],
        isBot: true,
      },
    ],
    messagesByChannel: {
      'ch-willkommen': [
        {
          id: 'dmsg-welcome-1',
          channelId: 'ch-willkommen',
          authorId: 'mem-yaki-bot',
          authorName: 'Yaki Guard Bot',
          authorInitials: 'YB',
          authorColor: '#F59E0B',
          authorRoleColor: '#34D399',
          isBot: true,
          text: 'Willkommen in der StarYak Gaming Lounge! Nutze den Gaming-Plan, um Kanäle, Rollen und echte Discord-Server zu verknüpfen.',
          time: 'Heute, 12:00',
          timestamp: Date.now() - 3600000,
          pinned: true,
          reactions: { '🎮': ['mem-me'] },
        },
      ],
      'ch-ankuendigungen': [
        {
          id: 'dmsg-ann-1',
          channelId: 'ch-ankuendigungen',
          authorId: 'mem-me',
          authorName: 'Server-Admin',
          authorInitials: 'DU',
          authorColor: '#5865F2',
          authorRoleColor: '#F59E0B',
          text: 'Gaming-Plan & Discord-Hub aktiv. Alle Sprach- und Videokanäle sind betriebsbereit.',
          time: 'Heute, 12:05',
          timestamp: Date.now() - 3000000,
          pinned: true,
        },
      ],
    },
    invites: [
      {
        id: 'inv-1',
        code: 'staryak-gaming-hub',
        url: 'https://www.staryak.chat/?invite=staryak-gaming-hub',
        channelName: '#willkommen',
        expiresInLabel: 'Läuft nicht ab',
        uses: 1,
        maxUses: 0,
        createdAt: 'Heute',
      },
    ],
  },
];

export const DISCORD_SERVERS_LOCAL_KEY = 'staryak_discord_servers_v1';

export function loadLocalDiscordServers(): DiscordServer[] {
  if (typeof window === 'undefined') return DEFAULT_DISCORD_SERVERS;
  try {
    const raw = window.localStorage.getItem(DISCORD_SERVERS_LOCAL_KEY);
    if (!raw) return DEFAULT_DISCORD_SERVERS;
    const parsed = JSON.parse(raw) as DiscordServer[];
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
    return DEFAULT_DISCORD_SERVERS;
  } catch {
    return DEFAULT_DISCORD_SERVERS;
  }
}

export function saveLocalDiscordServers(servers: DiscordServer[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DISCORD_SERVERS_LOCAL_KEY, JSON.stringify(servers));
  } catch {
    // Ignore storage quota errors
  }
}
