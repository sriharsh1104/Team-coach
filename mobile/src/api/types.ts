export type MembershipRole = 'PLAYER' | 'COACH' | 'ANALYST';

export type GuildRole = 'MEMBER' | 'ELDER' | 'ACTIVE_LEADER' | 'LEADER';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  phone: string | null;
  profileComplete: boolean;
  hasPassword: boolean;
  hasGoogle?: boolean;
  twoFactorEnabled: boolean;
  /**
   * Platform-wide admin. Display only — it decides whether the Admin drawer
   * item shows. Every /admin call is authorised server-side against the
   * database, so a faked flag here just yields a 403.
   */
  isPlatformAdmin?: boolean;
  /**
   * Admin-granted 1-on-1 voice. Display only — it decides whether the Direct
   * Voice section is drawn at all. The room token re-checks the permission on
   * BOTH people server-side, so a faked flag here reaches nobody.
   */
  canDirectVoice?: boolean;
  recoveryEmail?: string | null;
  recoveryEmailVerified?: boolean;
}

export interface OrgSummary {
  id: string;
  name: string;
  role: MembershipRole | null;
  isOwner: boolean;
}

export interface GuildSummary {
  id: string;
  name: string;
  role: GuildRole;
}

/** Queued create — platform admin must approve before the org exists. */
export interface PendingOrgCreation {
  id: string;
  name: string;
  game: string;
  freeFireGuildId: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  createdAt: string;
}

export interface AuthResponse {
  accessToken: string;
  user: AuthUser;
  org: OrgSummary | null;
  guild: GuildSummary | null;
  /** Set when Google just created the account and emailed the generated password. */
  passwordEmailSent?: boolean;
}

export interface TwoFactorChallengeResponse {
  requiresTwoFactor: true;
  challengeToken: string;
}

export type LoginResult = AuthResponse | TwoFactorChallengeResponse;

export interface EmailVerificationChallengeResponse {
  requiresEmailVerification: true;
  challengeToken: string;
}

export type SignupResult = AuthResponse | EmailVerificationChallengeResponse;

export interface OrgMember {
  userId: string;
  name: string;
  /** Present for in-org search (name + email). */
  email?: string | null;
  avatarUrl: string | null;
  role: MembershipRole | null;
  isOwner: boolean;
  /** FREE_FIRE | BGMI | … — which game this roster seat is for. */
  game: string;
  /** Free Fire IGN used to auto-match scoreboard OCR rows. */
  inGameName?: string | null;
  // In-game role tags (IGL/Sniper/...) — separate from the org role above.
  inGameRoles: string[];
}

export interface ChatReplyPreview {
  id: string;
  text: string | null;
  senderName: string;
  mediaType: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE' | null;
  deleted?: boolean;
}

export interface ChatReaction {
  emoji: string;
  count: number;
  userIds: string[];
  reactedByMe: boolean;
}

export interface ChatPollOption {
  id: string;
  text: string;
  voteCount: number;
  votedByMe: boolean;
}

export interface ChatPoll {
  id: string;
  question: string;
  allowMultipleAnswers: boolean;
  totalVotes: number;
  options: ChatPollOption[];
}

export interface ChatMessage {
  id: string;
  channelKey: string;
  senderId: string;
  senderName: string;
  // null when the sender has since left the org.
  senderRole: MembershipRole | null;
  senderIsOwner: boolean;
  /** Content-creator V badge. Absent on older payloads. Already respects hide. */
  senderIsCreator?: boolean;
  /** False when this person turned the PRO badge off. Absent = show. */
  senderShowPro?: boolean;
  /** False when this person turned the Owner badge off. Absent = show. */
  senderShowOwner?: boolean;
  /** MANAGER | EDITOR when that badge is still shown. */
  senderStaffRole?: 'MANAGER' | 'EDITOR' | null;
  /** FREE_FIRE | BGMI | … — Organization Chat tags bubbles with F / B. */
  senderGame?: string | null;
  text: string | null;
  mediaUrl: string | null;
  mediaType: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE' | null;
  createdAt: string;
  editedAt?: string | null;
  /** Soft-delete — clients render "This message has been deleted". */
  deletedAt?: string | null;
  deleted?: boolean;
  replyToId?: string | null;
  replyTo?: ChatReplyPreview | null;
  starred?: boolean;
  pinned?: boolean;
  /** True when this message was created via forward — client shows a label. */
  forwarded?: boolean;
  reactions?: ChatReaction[];
  /** WhatsApp-style poll attached to this message. */
  poll?: ChatPoll | null;
  /** Echoed from message:send so the sender can swap out an optimistic row. */
  clientId?: string;
  /** Local-only: optimistic send did not confirm. Tap retries. */
  sendFailed?: boolean;
  /** Local-only: still in the outbox, waiting for network / retry. */
  sendPending?: boolean;
  viewOnce?: boolean;
  viewOnceOpened?: boolean;
  encrypted?: boolean;
}

export interface LinkPreview {
  url: string;
  title: string | null;
  description: string | null;
  image: string | null;
  siteName: string | null;
}

/** A trending/searched GIF from the chat attachment picker's GIF tab. */
export interface GifResult {
  id: string;
  /** Full-size GIF to actually send in the message. */
  url: string;
  /** Smaller rendition for the picker grid. */
  previewUrl: string;
  width: number;
  height: number;
}

export interface UserPresence {
  online: boolean;
  lastSeenAt: string | null;
}

export interface ChatChannelMeta {
  channelKey: string;
  description: string | null;
  avatarUrl: string | null;
  disappearAfterSec: number | null;
}

export interface ChatChannel {
  channelKey: string;
  type: 'ORG' | 'DM';
  title: string;
  peerUserId: string | null;
  /** Real peer name before any personal nickname overlay. */
  peerName?: string | null;
  peerAvatarUrl: string | null;
  /** Org group size (self included). Null for DMs. */
  memberCount?: number | null;
  unreadCount: number;
  lastMessageAt: string | null;
  lastPreview: string | null;
  muted?: boolean;
  /** Viewer-only alias for the DM peer. */
  nickname?: string | null;
}

export interface ChatTeammate {
  userId: string;
  name: string;
  /** Present for hub search (name + email). */
  email?: string | null;
  avatarUrl: string | null;
  /** Free Fire IGN — used for @mentions in chat. */
  inGameName: string | null;
  channelKey: string;
}

export interface ChatChannelsResponse {
  channels: ChatChannel[];
  /** Viewer-only aliases keyed by target user id. */
  nicknames?: Record<string, string>;
  teammates: ChatTeammate[];
  /** @deprecated Prefer rosterMentionables / guildMentionables by channel. */
  mentionables: ChatTeammate[];
  /** Esports / team chat (@) — roster only. */
  rosterMentionables?: ChatTeammate[];
  /** Guild chat (@) — guild seats only. */
  guildMentionables?: ChatTeammate[];
  /** User ids with a content-creator seat who still show the V badge. */
  creatorUserIds?: string[];
  /** Roster seats who still show the PRO badge. */
  proUserIds?: string[];
  /** Org owners who still show the Owner badge. */
  ownerUserIds?: string[];
  /** Managers who still show the Manager badge. */
  managerUserIds?: string[];
  /** Editors who still show the Editor badge. */
  editorUserIds?: string[];
  totalUnread: number;
}

export interface MediaPost {
  id: string;
  type: 'IMAGE' | 'VIDEO';
  url: string;
  caption: string | null;
  createdAt: string;
  uploaderId: string;
  uploaderName: string;
}

export interface Device {
  id: string;
  name: string;
  model: string;
}

export interface PersonalLink {
  id: string;
  label: string;
  url: string;
  sortOrder: number;
}

export type GameId = 'FREE_FIRE' | 'BGMI' | 'MOBILE_LEGENDS' | 'LOL';

export interface GameProfile {
  game: GameId | string;
  inGameName: string | null;
  inGameUid: string | null;
  role: string | null;
  /** Own profile only — peers get redacted values instead. */
  showNameToMembers?: boolean;
  showUidToMembers?: boolean;
}

export interface Profile {
  id: string;
  name: string;
  avatarUrl: string | null;
  roles: string[];
  inGameName: string | null;
  inGameUid: string | null;
  /** Set once at signup; locked afterward — owner changes via Members. */
  primaryGame?: GameId | string | null;
  phone: string | null;
  /** Null until proven via Telegram verification (temporarily disabled). */
  phoneVerifiedAt?: string | null;
  whatsappUrl: string | null;
  instagramUrl: string | null;
  discordUrl: string | null;
  youtubeUrl: string | null;
  kickUrl: string | null;
  /** Present on /users/me — what teammates can see. Omitted on peer profiles. */
  showPhoneToMembers?: boolean;
  showWhatsappToMembers?: boolean;
  showInstagramToMembers?: boolean;
  showDiscordToMembers?: boolean;
  showYoutubeToMembers?: boolean;
  showKickToMembers?: boolean;
  /** Which earned badges appear next to the name. Absent = show. */
  showCreatorBadge?: boolean;
  showProBadge?: boolean;
  showOwnerBadge?: boolean;
  showManagerBadge?: boolean;
  showEditorBadge?: boolean;
  /** Owner-assigned staff role. Null when they have none. */
  staffRole?: 'MANAGER' | 'EDITOR' | null;
  /** Per-title IGN / UID / role. Free Fire is also mirrored on the fields above. */
  gameProfiles?: GameProfile[];
  devices: Device[];
  // Org role/ownership — null when viewed somewhere with no org context.
  role: MembershipRole | null;
  isOwner: boolean;
  /** Content-creator V badge. Absent on older payloads. */
  isContentCreator?: boolean;
}

export interface UpsertGameProfileInput {
  game: GameId;
  inGameName?: string | null;
  inGameUid?: string | null;
  role?: string | null;
}

export interface GameProfileVisibilityInput {
  game: GameId;
  showNameToMembers?: boolean;
  showUidToMembers?: boolean;
}

export interface UpdateProfileInput {
  name?: string;
  roles?: string[];
  inGameName?: string;
  inGameUid?: string;
  /** Phone is set only via Telegram verification; the server refuses a new number here. */
  phone?: string;
  whatsappUrl?: string;
  instagramUrl?: string;
  discordUrl?: string;
  youtubeUrl?: string;
  kickUrl?: string;
  showPhoneToMembers?: boolean;
  showWhatsappToMembers?: boolean;
  showInstagramToMembers?: boolean;
  showDiscordToMembers?: boolean;
  showYoutubeToMembers?: boolean;
  showKickToMembers?: boolean;
  showCreatorBadge?: boolean;
  showProBadge?: boolean;
  showOwnerBadge?: boolean;
  showManagerBadge?: boolean;
  showEditorBadge?: boolean;
}

export interface OrgCreateJoinResponse {
  id: string;
  name: string;
  orgCode: string;
  referralLink: string;
  rosterCode: string | null;
  rosterReferralLink: string | null;
  myRole: MembershipRole | null;
  isOwner: boolean;
}

/** Per-org public contact / social links (Social Handles screen). */
export interface OrgSocialHandles {
  contactEmail: string | null;
  instagramUrl: string | null;
  discordUrl: string | null;
  youtubeUrl: string | null;
  kickUrl: string | null;
  telegramUrl: string | null;
}

export interface OrgDetail {
  id: string;
  name: string;
  orgCode: string;
  referralLink: string;
  /** Owner only — distinct from guild orgCode. */
  rosterCode: string | null;
  /** Owner only — `/join/<rosterToken>?seat=roster`. */
  rosterReferralLink: string | null;
  canInviteRoster: boolean;
  myRole: MembershipRole | null;
  isOwner: boolean;
  /** FREE_FIRE | BGMI | … — which game this org/roster is for. */
  game: string;
  historyVisibleToNewMembers: boolean;
  /** Free Fire in-game guild ID — editable in Org Settings. */
  freeFireGuildId: string | null;
  socialHandles: OrgSocialHandles;
  members: OrgMember[];
}

export interface GuildRosterMember {
  userId: string;
  name: string;
  email?: string | null;
  inGameName: string | null;
  role: MembershipRole | null;
  isOwner: boolean;
}

export interface GuildMemberRow {
  userId: string;
  name: string;
  email?: string | null;
  avatarUrl?: string | null;
  inGameName: string | null;
  guildRole: GuildRole;
  onRoster: boolean;
  rosterRole: MembershipRole | null;
  isOwner: boolean;
}

/** Tournament grand-final finish shown on the Guild Achievements screen. */
export interface GuildAchievement {
  id: string;
  name: string;
  /** YYYY-MM-DD */
  date: string;
  grandFinalLink: string | null;
  standing: string;
  /** Points-table screenshot URL, if the owner attached one. */
  pointsTableUrl: string | null;
}

export interface GuildDetail {
  id: string;
  name: string;
  /** Visible to every guild member — see GET /orgs/guild/me. */
  orgCode: string | null;
  /** Free Fire in-game guild ID (digits), if the owner set one. */
  freeFireGuildId: string | null;
  socialHandles: OrgSocialHandles;
  isOwner: boolean;
  /** Personal invite link (`?ref=`) — joins guild only, not roster. */
  referralLink: string | null;
  /** Guild joins attributed to this user's invite link. */
  myInviteCount: number;
  myGuildRole: GuildRole;
  /** FREE_FIRE | BGMI | … — which game this guild/clan is for. */
  game: string;
  onRoster: boolean;
  canManageRoster: boolean;
  achievements: GuildAchievement[];
  roster: GuildRosterMember[];
  members: GuildMemberRow[];
}

/**
 * A code/invite link only finds the org directly and files a join request —
 * the owner still has to accept it (same as a browse-list request). Only
 * someone already seated here gets ALREADY_MEMBER back immediately.
 */
export type GuildJoinResponse =
  | { status: 'ALREADY_MEMBER'; id: string; name: string; role: GuildRole }
  | { status: 'PENDING'; id: string; name: string };

export type ScrimEventType = 'SCRIM' | 'TOURNAMENT';
export type ScrimRoundResult = 'PENDING' | 'QUALIFIED' | 'ELIMINATED';

export interface ScrimRound {
  id?: string;
  roundNumber: number;
  scheduledAt: string;
  result: ScrimRoundResult;
}

export interface ScrimEvent {
  id: string;
  type: ScrimEventType;
  title: string;
  scheduledAt: string;
  platform: string | null;
  notes: string | null;
  createdById: string;
  createdByName: string;
  remind30: boolean;
  remind10: boolean;
  rounds: ScrimRound[];
}

export interface ScrimEventInput {
  type: ScrimEventType;
  title: string;
  scheduledAt: string;
  platform?: string;
  notes?: string;
  remind30?: boolean;
  remind10?: boolean;
  rounds?: Array<{
    roundNumber: number;
    scheduledAt: string;
    result?: ScrimRoundResult;
  }>;
}

export interface VoiceRoom {
  id: string;
  name: string;
  url: string;
  token: string;
}

/** Someone already connected to a voice room (lobby / chat indicator). */
export interface VoiceOccupant {
  id: string;
  name: string;
  avatarUrl: string | null;
  /** mobile app | Tauri desktop | browser — display only. */
  platform?: 'mobile' | 'desktop' | 'web';
}

export interface VoiceOccupancy {
  room: 'team' | 'guild' | 'organization' | 'direct';
  max: number;
  count: number;
  participants: VoiceOccupant[];
}

export type VoiceConfig =
  | {
      mode: 'self';
      /** Team = 5, guild = 50, direct = 2. */
      max?: number;
      room?: 'team' | 'guild' | 'organization' | 'direct' | 'game';
    }
  | {
      mode: 'hosted';
      url: string;
      token: string;
      rooms?: VoiceRoom[];
      /** Which room the token is for (guild / team / direct). */
      room?: 'team' | 'guild' | 'organization' | 'direct' | 'game';
      /** Server says this user is a host (owner / coach / guild leader). */
      canModerate?: boolean;
      /** Participant cap (team = 5, guild = 50, direct = 2). */
      max?: number;
    };

export type ExtractionStatus =
  | 'QUEUED'
  | 'PROCESSING'
  | 'PENDING'
  | 'CONFIRMED'
  | 'REJECTED'
  | 'FAILED';

export type StatMode = 'BR' | 'CS' | 'SCRIM' | 'TOURNAMENT';

export const STAT_MODES: Array<{ mode: StatMode; label: string }> = [
  { mode: 'BR', label: 'BR' },
  { mode: 'CS', label: 'CS' },
  { mode: 'SCRIM', label: 'Scrims' },
  { mode: 'TOURNAMENT', label: 'Tournament' },
];

export interface ExtractionRow {
  rawName: string;
  matchedUserId: string | null;
  kills: number;
  deaths: number;
  assists: number;
  damage: number;
}

export interface StatExtraction {
  id: string;
  mode: StatMode;
  scrimEventId?: string | null;
  status: ExtractionStatus;
  failureReason: string | null;
  mediaUrl: string | null;
  rows: ExtractionRow[];
  createdAt: string;
}

export interface RequestExtractionsInput {
  mode: StatMode;
  mediaPostIds: string[];
  scrimEventId?: string;
}

export interface RequestExtractionsResponse {
  created: StatExtraction[];
  skipped: Array<{ mediaPostId: string; reason: string }>;
}

export interface LeaderboardRow {
  userId: string;
  name: string;
  mode?: StatMode;
  kills: number;
  deaths: number;
  assists: number;
  damage: number;
  matches: number;
}

export interface PlayerStatsResponse {
  mode: StatMode;
  totals: { kills: number; deaths: number; assists: number; damage: number };
  matches: number;
  entries: Array<{
    id: string;
    kills: number;
    deaths: number;
    assists: number;
    damage: number;
    recordedAt: string;
  }>;
  nextCursor: string | null;
}

export interface ModeHistoryEntry {
  id: string;
  userId: string;
  name: string;
  mode: StatMode;
  kills: number;
  deaths: number;
  assists: number;
  damage: number;
  recordedAt: string;
}

export interface ModeHistoryResponse {
  mode: StatMode;
  entries: ModeHistoryEntry[];
  nextCursor: string | null;
}
