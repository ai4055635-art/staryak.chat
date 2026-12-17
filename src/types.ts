export type FolderName = 'Privat' | 'Arbeit' | 'Familie' | 'Kanäle';
export type WorkspaceMode = 'Privat' | 'Arbeit';
export type DisappearingTimer = 'off' | '24h' | '7d' | '90d';
export type ChatAccentColor = 'indigo' | 'emerald' | 'amber' | 'rose' | 'sky';
export type ChatFilterTab = 'alle' | 'ungelesen' | 'gruppen' | 'stern';
export type MessageStatus = 'sent' | 'delivered' | 'read';

export interface FreshdeskProfile {
  contactId: string;
  name: string;
  email: string;
  phone: string;
  mobile: string;
  company: string;
  jobTitle: string;
  address: string;
}

export interface SupportSyncReply {
  messageId: string;
  ticketId: number;
  text: string;
  agentName: string;
  timestamp: number;
}

export type AgeGroup =
  | 'unter13'
  | '13-15'
  | 'ab16'
  | 'adult_16_plus'
  | 'under_16';
export type ParentVerificationStatus =
  | 'not_required'
  | 'pending'
  | 'in_review'
  | 'approved'
  | 'rejected'
  | 'wartet_auf_eltern';
export type AccountStatus =
  | 'aktiv'
  | 'wartet_auf_eltern'
  | 'active'
  | 'locked_pending_parent';

export interface ParentConsentTokenDoc {
  token: string;
  userId: string;
  childName: string;
  childUsername: string;
  parentEmail?: string;
  createdAt: number;
  expiresAt: number;
  used: boolean;
  decision?: 'approved' | 'rejected';
  decidedAt?: number;
}

export interface UserProfile {
  name: string;
  username: string;
  contact: string;
  avatarInitials: string;
  avatarColor: string;
  avatarEmoji?: string;
  workspace: WorkspaceMode;
  ghostMode: boolean;
  secretPin: string;
  onboarded: boolean;
  aiTone: 'locker' | 'sachlich' | 'kreativ';
  gamingMode?: boolean;
  gamingModeOnboardingDone?: boolean;
  ageConfirmed16?: boolean;
  birthDate?: string;
  ageGroup?: AgeGroup;
  parentEmail?: string;
  parentVerificationStatus?: ParentVerificationStatus;
  accountStatus?: AccountStatus;
  parentVerificationId?: string;
  parentRejectionReason?: string;
  verifiedAt?: number;
  minorSafetyMode?: boolean;
  termsVersion?: string;
  parentConsentToken?: string;
  parentTokenExpiresAt?: number;
  allowStrangersDM?: boolean;
}

export interface StarNote {
  text: string;
  author: string;
  updatedAt: string;
}

export interface PollOption {
  id: string;
  label: string;
  votes: number;
  votedByMe?: boolean;
}

export interface PollData {
  question: string;
  anonymous: boolean;
  options: PollOption[];
}

export interface EventData {
  title: string;
  dateISO: string;
  displayDate: string;
  location: string;
  rsvp: {
    yes: string[];
    maybe: string[];
    no: string[];
  };
}

export interface ExpenseEntry {
  id: string;
  title: string;
  amount: number;
  paidBy: string;
  splitBetween: string[];
  createdAt: string;
}

export interface VoiceData {
  durationSec: number;
  transcript: string;
  waveform: number[];
  audioUrl?: string;
}

export interface MediaData {
  url: string;
  caption?: string;
  viewOnce?: boolean;
  viewed?: boolean;
}

export interface LocationData {
  label: string;
  address: string;
  coords: string;
  liveMinutes?: number;
}

export interface ReplyRef {
  messageId: string;
  senderName: string;
  preview: string;
}

export interface ChatMessage {
  id: string;
  chatId: string;
  senderId: string;
  senderName: string;
  isMe: boolean;
  type: 'text' | 'voice' | 'image' | 'location' | 'poll' | 'event' | 'expense' | 'system';
  text: string;
  time: string;
  timestamp: number;
  status: MessageStatus;
  replyTo?: ReplyRef;
  reactions?: Record<string, string[]>;
  deletedForAll?: boolean;
  translatedText?: string;
  reminderText?: string;
  disappearing?: boolean;
  voice?: VoiceData;
  media?: MediaData;
  location?: LocationData;
  poll?: PollData;
  event?: EventData;
  expense?: ExpenseEntry;
}

export interface ChatThread {
  id: string;
  name: string;
  initials: string;
  avatarColor: string;
  isGroup: boolean;
  isChannel?: boolean;
  isStarred: boolean;
  isMuted: boolean;
  isArchived: boolean;
  isLocked: boolean;
  folder: FolderName;
  unreadCount: number;
  lastPreview: string;
  lastTime: string;
  lastTimestamp: number;
  statusText: string;
  isTyping?: boolean;
  accentColor: ChatAccentColor;
  disappearingTimer: DisappearingTimer;
  starNote?: StarNote;
  participants: string[];
  messages: ChatMessage[];
}

export interface YakiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  time: string;
}

export interface StarYakStore {
  profile: UserProfile;
  chats: ChatThread[];
  yakiMessages: YakiMessage[];
}

export type DiscordChannelType =
  | 'text'
  | 'announcement'
  | 'voice'
  | 'video'
  | 'stage'
  | 'forum';

export type DiscordPresenceStatus = 'online' | 'idle' | 'dnd' | 'invisible';

export type DiscordPermissionKey =
  | 'admin'
  | 'manage_channels'
  | 'manage_roles'
  | 'manage_server'
  | 'send_messages'
  | 'voice_video'
  | 'screen_share'
  | 'moderate_members';

export interface DiscordRole {
  id: string;
  name: string;
  color: string;
  hoist: boolean;
  mentionable: boolean;
  permissions: DiscordPermissionKey[];
}

export interface DiscordMember {
  id: string;
  name: string;
  username: string;
  avatarInitials: string;
  avatarColor: string;
  status: DiscordPresenceStatus;
  activity?: string;
  roleIds: string[];
  isBot?: boolean;
  isOwner?: boolean;
  mutedInVoice?: boolean;
  deafenedInVoice?: boolean;
}

export interface DiscordCategory {
  id: string;
  name: string;
  collapsed?: boolean;
}

export interface DiscordChannel {
  id: string;
  categoryId: string;
  name: string;
  type: DiscordChannelType;
  topic: string;
  slowmodeSec?: number;
  nsfw?: boolean;
  bitrateKbps?: number;
  userLimit?: number;
  linkedDiscordChannelId?: string;
}

export interface DiscordThreadReply {
  id: string;
  authorName: string;
  authorInitials: string;
  authorColor: string;
  text: string;
  time: string;
}

export interface DiscordMessage {
  id: string;
  channelId: string;
  authorId: string;
  authorName: string;
  authorInitials: string;
  authorColor: string;
  authorRoleColor?: string;
  isMe?: boolean;
  isBot?: boolean;
  text: string;
  time: string;
  timestamp: number;
  pinned?: boolean;
  edited?: boolean;
  replyTo?: {
    messageId: string;
    authorName: string;
    preview: string;
  };
  attachmentUrl?: string;
  attachmentType?: 'image' | 'gif' | 'link';
  poll?: PollData;
  reactions?: Record<string, string[]>;
  threadReplies?: DiscordThreadReply[];
}

export interface DiscordInvite {
  id: string;
  code: string;
  url: string;
  channelName: string;
  expiresInLabel: string;
  uses: number;
  maxUses: number;
  createdAt: string;
}

export interface DiscordServer {
  id: string;
  name: string;
  initials: string;
  iconEmoji: string;
  accentColor: string;
  description: string;
  region: string;
  boostLevel: number;
  boostCount: number;
  linkedGuildId?: string;
  categories: DiscordCategory[];
  channels: DiscordChannel[];
  roles: DiscordRole[];
  members: DiscordMember[];
  messagesByChannel: Record<string, DiscordMessage[]>;
  invites: DiscordInvite[];
}

export interface DiscordAuthUser {
  id: string;
  username: string;
  global_name?: string | null;
  avatar?: string | null;
  email?: string | null;
  verified?: boolean;
  premium_type?: number;
}

export interface DiscordAuthStatus {
  connected: boolean;
  configured: boolean;
  botConfigured: boolean;
  redirectUri: string;
  botInviteUrl: string | null;
  user: DiscordAuthUser | null;
}

export interface RemoteDiscordGuild {
  id: string;
  name: string;
  icon: string | null;
  owner: boolean;
  canManage: boolean;
  memberCount: number;
  botInGuild: boolean;
  botInviteUrl: string | null;
}

