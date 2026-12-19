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
   * Platform-wide admin. Display only — it decides whether the Admin link is
   * shown. Every /admin call is re-checked against the database on the
   * server, so flipping this in devtools gets you a link and then a 403.
   */
  isPlatformAdmin?: boolean;
  /** Admin-granted 1-on-1 voice — both people need it + same guild. */
  canDirectVoice?: boolean;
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

export type GoogleLoginResult = AuthResponse | TwoFactorChallengeResponse;

export type LoginResult =
  | GoogleLoginResult
  | EmailVerificationChallengeResponse;

export interface EmailVerificationChallengeResponse {
  requiresEmailVerification: true;
  challengeToken: string;
}

export type SignupResult = AuthResponse | EmailVerificationChallengeResponse;

export interface OrgMember {
  userId: string;
  name: string;
  avatarUrl: string | null;
  role: MembershipRole | null;
  isOwner: boolean;
  inGameName?: string | null;
  inGameRoles: string[];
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
  /** Owner/coach only — distinct from guild orgCode. */
  rosterCode: string | null;
  /** Owner/coach only — `/join/<rosterToken>?seat=roster`. */
  rosterReferralLink: string | null;
  canInviteRoster: boolean;
  myRole: MembershipRole | null;
  isOwner: boolean;
  historyVisibleToNewMembers: boolean;
  /** Free Fire in-game guild ID — editable in Org Settings. */
  freeFireGuildId: string | null;
  socialHandles: OrgSocialHandles;
  members: OrgMember[];
}

/**
 * A code/invite link only finds the org directly and files a join request —
 * the owner still has to accept it (same as a browse-list request). Only
 * someone already seated here gets ALREADY_MEMBER back immediately.
 */
export type GuildJoinResponse =
  | { status: 'ALREADY_MEMBER'; id: string; name: string; role: GuildRole }
  | { status: 'PENDING'; id: string; name: string };

export interface GuildRosterMember {
  userId: string;
  name: string;
  inGameName: string | null;
  role: MembershipRole | null;
  isOwner: boolean;
}

export interface GuildMemberRow {
  userId: string;
  name: string;
  inGameName: string | null;
  guildRole: GuildRole;
  onRoster: boolean;
  rosterRole: MembershipRole | null;
  isOwner: boolean;
}

/** Tournament grand-final finish shown on the Guild Achievements tab. */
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
  orgCode: string | null;
  /** Free Fire in-game guild ID (digits), if the owner set one. */
  freeFireGuildId: string | null;
  socialHandles: OrgSocialHandles;
  isOwner: boolean;
  /** Personal /join/<token>?ref=<me> link — guild join only, not roster. */
  referralLink: string | null;
  /** How many guild members joined via this user's invite link. */
  myInviteCount: number;
  myGuildRole: GuildRole;
  onRoster: boolean;
  canManageRoster: boolean;
  achievements: GuildAchievement[];
  roster: GuildRosterMember[];
  members: GuildMemberRow[];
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
  text: string | null;
  mediaUrl: string | null;
  mediaType: 'IMAGE' | 'VIDEO' | 'AUDIO' | null;
  createdAt: string;
  deletedAt?: string | null;
  deleted?: boolean;
  poll?: ChatPoll | null;
  /** Client-generated send id so retries reuse the same server row. */
  clientId?: string;
  viewOnce?: boolean;
  viewOnceOpened?: boolean;
  encrypted?: boolean;
}

export interface ChatChannel {
  channelKey: string;
  type: 'ORG' | 'DM';
  title: string;
  peerUserId: string | null;
  peerAvatarUrl: string | null;
  memberCount?: number | null;
  unreadCount: number;
  lastMessageAt: string | null;
  lastPreview: string | null;
  muted?: boolean;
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

export interface Device {
  id: string;
  name: string;
  model: string;
}

export type GameId = 'FREE_FIRE' | 'BGMI' | 'MOBILE_LEGENDS' | 'LOL';

export interface GameProfile {
  game: GameId | string;
  inGameName: string | null;
  inGameUid: string | null;
  role: string | null;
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
  gameProfiles?: GameProfile[];
  devices: Device[];
  role: MembershipRole | null;
  isOwner: boolean;
  /** Content-creator V badge. Absent on older payloads. */
  isContentCreator?: boolean;
}

export interface UpdateProfileInput {
  name?: string;
  roles?: string[];
  inGameName?: string;
  inGameUid?: string;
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

export type StatMode = 'BR' | 'CS' | 'SCRIM' | 'TOURNAMENT';

export const STAT_MODES: Array<{ mode: StatMode; label: string }> = [
  { mode: 'BR', label: 'BR' },
  { mode: 'CS', label: 'CS' },
  { mode: 'SCRIM', label: 'Scrims' },
  { mode: 'TOURNAMENT', label: 'Tournament' },
];

export type ExtractionStatus =
  | 'QUEUED'
  | 'PROCESSING'
  | 'PENDING'
  | 'CONFIRMED'
  | 'REJECTED'
  | 'FAILED';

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

export interface PlayerStatEntry {
  id: string;
  userId: string;
  mode: StatMode;
  kills: number;
  deaths: number;
  assists: number;
  damage: number;
  recordedAt: string;
}

export interface PlayerStatsDetail {
  mode: StatMode;
  totals: { kills: number; deaths: number; assists: number; damage: number };
  matches: number;
  entries: PlayerStatEntry[];
  nextCursor: string | null;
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
