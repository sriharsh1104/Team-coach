import { ScrimEvent, StatExtraction, StatMode } from '../api/types';

export type AuthStackParamList = {
  Login: undefined;
  Signup: undefined;
  TwoFactorChallenge: { challengeToken: string };
  EmailVerification: { challengeToken: string };
  ForgotPassword: undefined;
  ResetPassword: { email: string };
};

export type OrgSetupStackParamList = {
  OrgChoice: undefined;
  CreateOrg: undefined;
  JoinOrg: undefined;
};

export type ProfileSetupStackParamList = {
  CompleteProfile: undefined;
};

/** Nested screens under Settings → Account Settings. */
export type AccountSettingsSection =
  | 'password'
  | 'twoFactor'
  | 'biometric'
  | 'privacy'
  | 'sessions'
  | 'recovery'
  | 'danger';

export type MainStackParamList = {
  OrgHome: undefined;
  /** `edit: true` opens sections ready to save; `tab` jumps to a profile section. */
  Profile: { edit?: boolean; tab?: 'user' | 'game' | 'devices' | 'social' } | undefined;
  Members: undefined;
  GuildHome: undefined;
  Guild: undefined;
  OrgSettings: undefined;
  /** Public tryout applications — org owner only. */
  TryoutRequests: undefined;
  /** Unified settings hub (gear) — profile, security, theme, logout. */
  Settings: undefined;
  /** Hub when `section` omitted; each section is a pushed stack entry. */
  AccountSettings: { section?: AccountSettingsSection } | undefined;
  /** Self-service deactivate / permanent delete. */
  AccountLifecycle: undefined;
  /** In-app FAQ for Sacred Team Coach. */
  HelpSupport: undefined;
  /** App identity — version, publisher, support & legal links. */
  About: undefined;
  /** Private list of links the user saves for themselves. */
  PersonalSpace: undefined;
  /** Peer blocks from DM long-press — unblock here. */
  BlockedUsers: undefined;
  /** Guild announcements — read by everyone, posted by the owner. */
  Announcements: undefined;
  /** Guild trophy shelf — grand finals; owner adds, everyone reads. */
  Achievements: undefined;
  /** Platform admin — only reachable when the server says isPlatformAdmin. */
  Admin: undefined;
  /** 1-on-1 voice — only reachable when the server says canDirectVoice.
   * Optional peer jumps straight into a call (e.g. from a DM header). */
  DirectVoice:
    | {
        peerId: string;
        peerName?: string;
        peerAvatarUrl?: string | null;
        /** Start with the camera on, like a WhatsApp video call. */
        video?: boolean;
      }
    | undefined;
  /** Recent 1-on-1 voice / video calls. */
  CallHistory: undefined;
  TwoFactorSetup: undefined;
  Permissions: undefined;
  MemberProfile: { userId: string; name: string };
  MediaFeed: undefined;
  Chat: { channelKey?: string } | undefined;
  Scrims: undefined;
  AddEditScrim: {
    scrim?: ScrimEvent;
    defaultType?: 'SCRIM' | 'TOURNAMENT';
    /** After result upload: open editor ready to schedule the next round. */
    promptNextRound?: boolean;
  } | undefined;
  Stats: { mode?: StatMode } | undefined;
  ExtractionReview: {
    extraction: StatExtraction;
    scrimEvent?: ScrimEvent;
  };
  PlayerStats: { userId: string; name: string; mode: StatMode };
  Voice: undefined;
  GuildVoice: undefined;
  OrganizationVoice: undefined;
  /** Who creates content for this org — owner-managed; everyone can view. */
  ContentCreators: undefined;
  /** Managers and editors — owner assigns; everyone can view. */
  Employees: undefined;
  ContentCreatorProfile: { userId: string; name: string };
  Maps: undefined;
  RuleBook: undefined;
  PointsTable: undefined;
  SocialHandles: undefined;
  /** 24h personal status — text and/or image, stored on-device. */
  Status: undefined;
  Games: undefined;
  GamesLeaderboard: undefined;
  GameRoom: {
    roomId: string;
    game?:
      | 'rps'
      | 'ludo'
      | 'boots'
      | 'cut'
      | 'chess'
      | 'uno'
      | 'race'
      | 'colorstack'
      | 'pool'
      | 'carrom'
      | 'tictactoe'
      | 'sudoku';
  };
  GoLive: undefined;
  /** Placeholder under Streaming & Content Tools — feature TBD. */
  ContentEdit: undefined;
  /** Personal habit tracker — steps from the phone step sensor. */
  Health: undefined;
  /** Timed daily tasks with device alarms + mark-done. */
  DailyRoutine: undefined;
};
