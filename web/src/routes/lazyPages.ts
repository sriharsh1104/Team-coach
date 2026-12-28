import { lazy, type ComponentType } from 'react';

/**
 * Route-level code splitting. Every page used to be imported eagerly, so the
 * login screen shipped (and parsed) the whole app — admin, games, stats,
 * mediasoup — as one ~1 MB file. Each page below is its own chunk now and is
 * only fetched when its route opens (or is prefetched when the browser idles).
 */
function lazyNamed<M extends Record<K, ComponentType<any>>, K extends string>(
  load: () => Promise<M>,
  name: K,
) {
  return lazy(() => load().then((m) => ({ default: m[name] })));
}

const loaders = {
  chat: () => import('../pages/ChatPage'),
  announcements: () => import('../pages/AnnouncementsPage'),
  achievements: () => import('../pages/AchievementsPage'),
  orgSettings: () => import('../pages/OrgSettingsPage'),
  members: () => import('../pages/MembersPage'),
  media: () => import('../pages/MediaFeedPage'),
  memberProfile: () => import('../pages/MemberProfilePage'),
  maps: () => import('../pages/MapsPage'),
  pointsTable: () => import('../pages/PointsTablePage'),
  ruleBook: () => import('../pages/RuleBookPage'),
  stats: () => import('../pages/StatsPage'),
  playerStats: () => import('../pages/stats/PlayerStatsPage'),
  profile: () => import('../pages/ProfilePage'),
  social: () => import('../pages/SocialHandlesPage'),
  guildSpace: () => import('../pages/guild/GuildSpacePage'),
  voice: () => import('../pages/voice/VoicePage'),
  directVoice: () => import('../pages/voice/DirectVoicePage'),
  gamesHub: () => import('../pages/games/GamesHubPage'),
  gameRoom: () => import('../pages/games/GameRoomPage'),
  goLive: () => import('../pages/live/GoLivePage'),
  contentCreators: () => import('../pages/ContentCreatorsPage'),
  employees: () => import('../pages/EmployeesPage'),
  tryouts: () => import('../pages/TryoutsPage'),
  status: () => import('../pages/StatusPage'),
  contentCreatorProfile: () => import('../pages/ContentCreatorProfilePage'),
  admin: () => import('../pages/admin/AdminPage'),
  orgSetup: () => import('../pages/OrgSetupPages'),
  settings: () => import('../pages/settings/SettingsPage'),
  accountSettings: () => import('../pages/settings/AccountSettingsPage'),
  permissions: () => import('../pages/settings/PermissionsPage'),
  help: () => import('../pages/settings/HelpSupportPage'),
  about: () => import('../pages/settings/AboutPage'),
  twoFactorSetup: () => import('../pages/TwoFactorSetupPage'),
  twoFactor: () => import('../pages/TwoFactorPage'),
  verifyEmail: () => import('../pages/VerifyEmailPage'),
  forgotPassword: () => import('../pages/ForgotPasswordPage'),
  resetPassword: () => import('../pages/ResetPasswordPage'),
  inviteJoin: () => import('../pages/InviteJoinPage'),
  download: () => import('../pages/DownloadPage'),
  desktopGoogle: () => import('../pages/DesktopGooglePage'),
  privacy: () => import('../pages/legal/PrivacyPolicyPage'),
  terms: () => import('../pages/legal/TermsOfServicePage'),
  deleteAccount: () => import('../pages/legal/DeleteAccountPage'),
};

export const ChatPage = lazyNamed(loaders.chat, 'ChatPage');
export const AnnouncementsPage = lazyNamed(loaders.announcements, 'AnnouncementsPage');
export const AchievementsPage = lazyNamed(loaders.achievements, 'AchievementsPage');
export const OrgSettingsPage = lazyNamed(loaders.orgSettings, 'OrgSettingsPage');
export const MembersPage = lazyNamed(loaders.members, 'MembersPage');
export const MediaFeedPage = lazyNamed(loaders.media, 'MediaFeedPage');
export const MemberProfilePage = lazyNamed(loaders.memberProfile, 'MemberProfilePage');
export const MapsPage = lazyNamed(loaders.maps, 'MapsPage');
export const PointsTablePage = lazyNamed(loaders.pointsTable, 'PointsTablePage');
export const RuleBookPage = lazyNamed(loaders.ruleBook, 'RuleBookPage');
export const StatsPage = lazyNamed(loaders.stats, 'StatsPage');
export const PlayerStatsPage = lazyNamed(loaders.playerStats, 'PlayerStatsPage');
export const ProfilePage = lazyNamed(loaders.profile, 'ProfilePage');
export const SocialHandlesPage = lazyNamed(loaders.social, 'SocialHandlesPage');
export const GuildSpacePage = lazyNamed(loaders.guildSpace, 'GuildSpacePage');
export const TeamVoicePage = lazyNamed(loaders.voice, 'TeamVoicePage');
export const GuildVoicePage = lazyNamed(loaders.voice, 'GuildVoicePage');
export const OrganizationVoicePage = lazyNamed(loaders.voice, 'OrganizationVoicePage');
export const DirectVoicePage = lazyNamed(loaders.directVoice, 'DirectVoicePage');
export const GamesHubPage = lazyNamed(loaders.gamesHub, 'GamesHubPage');
export const GameRoomPage = lazyNamed(loaders.gameRoom, 'GameRoomPage');
export const GoLivePage = lazyNamed(loaders.goLive, 'GoLivePage');
export const ContentCreatorsPage = lazyNamed(
  loaders.contentCreators,
  'ContentCreatorsPage',
);
export const EmployeesPage = lazyNamed(loaders.employees, 'EmployeesPage');
export const TryoutsPage = lazyNamed(loaders.tryouts, 'TryoutsPage');
export const StatusPage = lazyNamed(loaders.status, 'StatusPage');
export const ContentCreatorProfilePage = lazyNamed(
  loaders.contentCreatorProfile,
  'ContentCreatorProfilePage',
);
export const AdminPage = lazyNamed(loaders.admin, 'AdminPage');
export const OrgChoicePage = lazyNamed(loaders.orgSetup, 'OrgChoicePage');
export const CreateOrgPage = lazyNamed(loaders.orgSetup, 'CreateOrgPage');
export const JoinOrgPage = lazyNamed(loaders.orgSetup, 'JoinOrgPage');
export const SettingsPage = lazyNamed(loaders.settings, 'SettingsPage');
export const AccountSettingsPage = lazyNamed(loaders.accountSettings, 'AccountSettingsPage');
export const PermissionsPage = lazyNamed(loaders.permissions, 'PermissionsPage');
export const HelpSupportPage = lazyNamed(loaders.help, 'HelpSupportPage');
export const AboutPage = lazyNamed(loaders.about, 'AboutPage');
export const TwoFactorSetupPage = lazyNamed(loaders.twoFactorSetup, 'TwoFactorSetupPage');
export const TwoFactorPage = lazyNamed(loaders.twoFactor, 'TwoFactorPage');
export const VerifyEmailPage = lazyNamed(loaders.verifyEmail, 'VerifyEmailPage');
export const ForgotPasswordPage = lazyNamed(loaders.forgotPassword, 'ForgotPasswordPage');
export const ResetPasswordPage = lazyNamed(loaders.resetPassword, 'ResetPasswordPage');
export const InviteJoinPage = lazyNamed(loaders.inviteJoin, 'InviteJoinPage');
export const DownloadPage = lazyNamed(loaders.download, 'DownloadPage');
export const DesktopGooglePage = lazyNamed(
  loaders.desktopGoogle,
  'DesktopGooglePage',
);
export const PrivacyPolicyPage = lazyNamed(loaders.privacy, 'PrivacyPolicyPage');
export const TermsOfServicePage = lazyNamed(loaders.terms, 'TermsOfServicePage');
export const DeleteAccountPage = lazyNamed(loaders.deleteAccount, 'DeleteAccountPage');

/** Pages a signed-in member opens first — warmed up once the browser is idle. */
const COMMON = [
  loaders.chat,
  loaders.members,
  loaders.stats,
  loaders.settings,
  loaders.profile,
  loaders.guildSpace,
  loaders.announcements,
];

let warmed = false;

/**
 * Fetch the common page chunks in the background so clicking a sidebar item
 * feels instant. Errors are ignored: a failed prefetch just means the normal
 * on-demand load happens later.
 */
export function prefetchCommonPages() {
  if (warmed) return;
  warmed = true;
  const run = () => {
    for (const load of COMMON) void load().catch(() => undefined);
  };
  const w = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 4000 });
  else setTimeout(run, 1500);
}

/** Warm one page on hover/focus of its nav item. Same chunks as the routes. */
export function prefetchByPath(path: string) {
  const map: Array<[RegExp, () => Promise<unknown>]> = [
    [/^\/app\/voice|^\/guild\/voice/, loaders.voice],
    [/^\/app\/stats/, loaders.stats],
    [/^\/app\/members/, loaders.members],
    [/^\/app\/media/, loaders.media],
    [/^\/app\/maps/, loaders.maps],
    [/^\/app\/points-table/, loaders.pointsTable],
    [/^\/app\/rule-book/, loaders.ruleBook],
    [/^\/games/, loaders.gamesHub],
    [/^\/announcements/, loaders.announcements],
    [/^\/achievements/, loaders.achievements],
    [/^\/org-settings/, loaders.orgSettings],
    [/^\/app\/go-live/, loaders.goLive],
    [/^\/app\/content-creators/, loaders.contentCreators],
    [/^\/app\/employees/, loaders.employees],
    [/^\/app\/tryouts/, loaders.tryouts],
    [/^\/status/, loaders.status],
    [/^\/admin/, loaders.admin],
    [/^\/social|^\/profile/, loaders.profile],
    [/^\/guild/, loaders.guildSpace],
    [/^\/app$/, loaders.chat],
  ];
  const hit = map.find(([re]) => re.test(path));
  if (hit) void hit[1]().catch(() => undefined);
}
