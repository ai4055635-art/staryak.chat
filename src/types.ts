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

export type AgeGroup = 'adult_16_plus' | 'under_16';
export type ParentVerificationStatus =
  | 'not_required'
  | 'pending'
  | 'in_review'
  | 'approved'
  | 'rejected';
export type AccountStatus = 'active' | 'locked_pending_parent';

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
