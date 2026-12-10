import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth/AuthContext';
import { postAuthPath } from './auth/postAuthPath';
import { AppShell } from './layout/AppShell';
import { AdminPage } from './pages/admin/AdminPage';
import { AnnouncementsPage } from './pages/AnnouncementsPage';
import { AchievementsPage } from './pages/AchievementsPage';
import { OrgSettingsPage } from './pages/OrgSettingsPage';
import { ChatPage } from './pages/ChatPage';
import { GuildSpacePage } from './pages/guild/GuildSpacePage';
import { HomePage } from './pages/HomePage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { MapsPage } from './pages/MapsPage';
import { MediaFeedPage } from './pages/MediaFeedPage';
import { MemberProfilePage } from './pages/MemberProfilePage';
import { MembersPage } from './pages/MembersPage';
import { PointsTablePage } from './pages/PointsTablePage';
import {
  CreateOrgPage,
  JoinOrgPage,
  OrgChoicePage,
} from './pages/OrgSetupPages';
import { PlayerStatsPage } from './pages/stats/PlayerStatsPage';
import { ProfilePage } from './pages/ProfilePage';
import { RuleBookPage } from './pages/RuleBookPage';
import { StatsPage } from './pages/StatsPage';
import { SocialHandlesPage } from './pages/SocialHandlesPage';
import { AboutPage } from './pages/settings/AboutPage';
import { AccountSettingsPage } from './pages/settings/AccountSettingsPage';
import { HelpSupportPage } from './pages/settings/HelpSupportPage';
import { PermissionsPage } from './pages/settings/PermissionsPage';
import { SettingsPage } from './pages/settings/SettingsPage';
import { TwoFactorPage } from './pages/TwoFactorPage';
import { TwoFactorSetupPage } from './pages/TwoFactorSetupPage';
import { InviteJoinPage } from './pages/InviteJoinPage';
import { VerifyEmailPage } from './pages/VerifyEmailPage';
import { DeleteAccountPage } from './pages/legal/DeleteAccountPage';
import { PrivacyPolicyPage } from './pages/legal/PrivacyPolicyPage';
import { TermsOfServicePage } from './pages/legal/TermsOfServicePage';
import {
  GuildVoicePage,
  TeamVoicePage,
} from './pages/voice/VoicePage';
import { DirectVoicePage } from './pages/voice/DirectVoicePage';
import { GamesHubPage } from './pages/games/GamesHubPage';
import { GameRoomPage } from './pages/games/GameRoomPage';
import { GoLivePage } from './pages/live/GoLivePage';
import { SesLoader } from './ui/SesLoader';

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { isLoading, user } = useAuth();
  if (isLoading) return <SesLoader label="Loading" fullscreen />;
  // Login/signup live on the home page's Guild tab now — no standalone
  // /login page to send people to.
  if (!user) return <Navigate to="/signin" replace />;
  return children;
}

function RequireProfileComplete({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  if (user && !user.profileComplete) {
    return <Navigate to="/profile" replace />;
  }
  return children;
}

/**
 * Platform admin area. This only hides the UI — it is not the security
 * boundary. Every /admin request is authorised server-side against the
 * database, so editing the flag in devtools gets you an empty page and 403s.
 */
function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { isLoading, user } = useAuth();
  if (isLoading) return <SesLoader label="Loading" fullscreen />;
  if (!user?.isPlatformAdmin) return <Navigate to="/app" replace />;
  return children;
}

function RequireOrg() {
  const { org } = useAuth();
  if (!org) return <Navigate to="/guild" replace />;
  return <Outlet />;
}

function GuildTools() {
  const { org, guild } = useAuth();
  if (org && !org.isOwner) return <Navigate to="/app" replace />;
  if (!org && !guild) return <Navigate to="/guild" replace />;
  return <Outlet />;
}

function PublicOnly({ children }: { children: React.ReactNode }) {
  const { isLoading, user, org } = useAuth();
  if (isLoading) return <SesLoader label="Loading" fullscreen />;
  if (user) {
    return <Navigate to={postAuthPath(user, org)} replace />;
  }
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      {/* Same component for every home tab — each gets its own path (see
          TAB_PATHS in home/homeTabs.ts) so refresh/back-button/deep-links
          land on that tab instead of resetting to Home. */}
      <Route path="/tournaments" element={<HomePage />} />
      <Route path="/records" element={<Navigate to="/" replace />} />
      <Route path="/roster" element={<HomePage />} />
      <Route path="/signin" element={<HomePage />} />

      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route
        path="/forgot-password"
        element={
          <PublicOnly>
            <ForgotPasswordPage />
          </PublicOnly>
        }
      />
      <Route
        path="/reset-password"
        element={
          <PublicOnly>
            <ResetPasswordPage />
          </PublicOnly>
        }
      />
      <Route path="/2fa" element={<TwoFactorPage />} />
      <Route path="/join/:token" element={<InviteJoinPage />} />
      <Route path="/privacy" element={<PrivacyPolicyPage />} />
      <Route path="/terms" element={<TermsOfServicePage />} />
      <Route path="/delete-account" element={<DeleteAccountPage />} />

      <Route
        path="/org"
        element={
          <RequireAuth>
            <RequireProfileComplete>
              <OrgChoicePage />
            </RequireProfileComplete>
          </RequireAuth>
        }
      />
      <Route
        path="/org/create"
        element={
          <RequireAuth>
            <RequireProfileComplete>
              <CreateOrgPage />
            </RequireProfileComplete>
          </RequireAuth>
        }
      />
      <Route
        path="/org/join"
        element={
          <RequireAuth>
            <RequireProfileComplete>
              <JoinOrgPage />
            </RequireProfileComplete>
          </RequireAuth>
        }
      />

      <Route
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route
          path="/guild"
          element={
            <RequireProfileComplete>
              <GuildSpacePage />
            </RequireProfileComplete>
          }
        />
        <Route
          element={
            <RequireProfileComplete>
              <GuildTools />
            </RequireProfileComplete>
          }
        >
          <Route path="/guild/chat" element={<ChatPage variant="guild" />} />
        </Route>
        <Route
          path="/guild/voice"
          element={
            <RequireProfileComplete>
              <GuildVoicePage />
            </RequireProfileComplete>
          }
        />
        {/* Games — open to guild-only members too, same as mobile (which
            registers the Games screen under both the guild and org drawers).
            Not nested under /app, which RequireOrg would otherwise block. */}
        <Route
          path="/games"
          element={
            <RequireProfileComplete>
              <GamesHubPage />
            </RequireProfileComplete>
          }
        />
        <Route
          path="/games/:roomId"
          element={
            <RequireProfileComplete>
              <GameRoomPage />
            </RequireProfileComplete>
          }
        />
        {/* 1-on-1 Contabo voice — guild-scoped, no org roster required. */}
        <Route
          path="/app/voice/direct"
          element={
            <RequireProfileComplete>
              <DirectVoicePage />
            </RequireProfileComplete>
          }
        />
        <Route
          path="/app/voice/direct/:peerId"
          element={
            <RequireProfileComplete>
              <DirectVoicePage />
            </RequireProfileComplete>
          }
        />
        {/* Desktop Go Live — also reachable without an org (guild-only). */}
        <Route
          path="/app/go-live"
          element={
            <RequireProfileComplete>
              <GoLivePage />
            </RequireProfileComplete>
          }
        />
        <Route
          path="/announcements"
          element={
            <RequireProfileComplete>
              <AnnouncementsPage />
            </RequireProfileComplete>
          }
        />
        <Route
          path="/achievements"
          element={
            <RequireProfileComplete>
              <AchievementsPage />
            </RequireProfileComplete>
          }
        />
        <Route
          path="/org-settings"
          element={
            <RequireProfileComplete>
              <OrgSettingsPage />
            </RequireProfileComplete>
          }
        />
        <Route path="/profile" element={<ProfilePage />} />
        <Route
          path="/admin"
          element={
            <RequireAdmin>
              <AdminPage />
            </RequireAdmin>
          }
        />
        <Route
          path="/members/:userId"
          element={
            <RequireProfileComplete>
              <MemberProfilePage />
            </RequireProfileComplete>
          }
        />
        <Route
          path="/settings"
          element={
            <RequireProfileComplete>
              <SettingsPage />
            </RequireProfileComplete>
          }
        />
        <Route
          path="/settings/account"
          element={
            <RequireProfileComplete>
              <AccountSettingsPage />
            </RequireProfileComplete>
          }
        />
        <Route
          path="/settings/account/:section"
          element={
            <RequireProfileComplete>
              <AccountSettingsPage />
            </RequireProfileComplete>
          }
        />
        <Route
          path="/settings/permissions"
          element={
            <RequireProfileComplete>
              <PermissionsPage />
            </RequireProfileComplete>
          }
        />
        <Route
          path="/settings/help"
          element={
            <RequireProfileComplete>
              <HelpSupportPage />
            </RequireProfileComplete>
          }
        />
        <Route
          path="/settings/about"
          element={
            <RequireProfileComplete>
              <AboutPage />
            </RequireProfileComplete>
          }
        />
        <Route
          path="/settings/2fa"
          element={
            <RequireProfileComplete>
              <TwoFactorSetupPage />
            </RequireProfileComplete>
          }
        />
        <Route
          path="/social"
          element={
            <RequireProfileComplete>
              <SocialHandlesPage />
            </RequireProfileComplete>
          }
        />

        <Route
          path="/app"
          element={
            <RequireProfileComplete>
              <RequireOrg />
            </RequireProfileComplete>
          }
        >
          <Route index element={<ChatPage />} />
          <Route path="members" element={<MembersPage />} />
          <Route path="media" element={<MediaFeedPage />} />
          <Route path="voice" element={<TeamVoicePage />} />
          <Route path="profile" element={<Navigate to="/profile" replace />} />
          <Route
            path="tournament-records"
            element={<Navigate to="/app/stats" replace />}
          />
          <Route path="stats" element={<StatsPage />} />
          <Route path="stats/players/:userId" element={<PlayerStatsPage />} />
          <Route path="scrims" element={<Navigate to="/app/stats" replace />} />
          <Route path="maps" element={<MapsPage />} />
          <Route path="points-table" element={<PointsTablePage />} />
          <Route path="rule-book" element={<RuleBookPage />} />
          <Route path="social" element={<Navigate to="/social" replace />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
