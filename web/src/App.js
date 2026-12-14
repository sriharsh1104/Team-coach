import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Suspense, useEffect } from 'react';
import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth/AuthContext';
import { postAuthPath } from './auth/postAuthPath';
import { AppShell } from './layout/AppShell';
import { HomePage } from './pages/HomePage';
import { SesLoader } from './ui/SesLoader';
import { AboutPage, AccountSettingsPage, AchievementsPage, AdminPage, AnnouncementsPage, ChatPage, CreateOrgPage, DeleteAccountPage, DirectVoicePage, ForgotPasswordPage, GameRoomPage, GamesHubPage, GoLivePage, ContentCreatorsPage, EmployeesPage, ContentCreatorProfilePage, GuildSpacePage, GuildVoicePage, HelpSupportPage, InviteJoinPage, JoinOrgPage, MapsPage, MediaFeedPage, MemberProfilePage, MembersPage, OrgChoicePage, OrgSettingsPage, PermissionsPage, PlayerStatsPage, PointsTablePage, PrivacyPolicyPage, ProfilePage, ResetPasswordPage, RuleBookPage, SettingsPage, SocialHandlesPage, StatsPage, TeamVoicePage, TermsOfServicePage, TwoFactorPage, TwoFactorSetupPage, VerifyEmailPage, prefetchCommonPages, } from './routes/lazyPages';
function RequireAuth({ children }) {
    const { isLoading, user } = useAuth();
    if (isLoading)
        return _jsx(SesLoader, { label: "Loading", fullscreen: true });
    // Login lives on the Home tab — no standalone
    // /login page to send people to.
    if (!user)
        return _jsx(Navigate, { to: "/", replace: true });
    return children;
}
function RequireProfileComplete({ children }) {
    const { user } = useAuth();
    if (user && !user.profileComplete) {
        return _jsx(Navigate, { to: "/profile", replace: true });
    }
    return children;
}
/**
 * Platform admin area. This only hides the UI — it is not the security
 * boundary. Every /admin request is authorised server-side against the
 * database, so editing the flag in devtools gets you an empty page and 403s.
 */
function RequireAdmin({ children }) {
    const { isLoading, user } = useAuth();
    if (isLoading)
        return _jsx(SesLoader, { label: "Loading", fullscreen: true });
    if (!user?.isPlatformAdmin)
        return _jsx(Navigate, { to: "/app", replace: true });
    return children;
}
function RequireOrg() {
    const { org } = useAuth();
    if (!org)
        return _jsx(Navigate, { to: "/guild", replace: true });
    return _jsx(Outlet, {});
}
function GuildTools() {
    const { org, guild } = useAuth();
    if (org && !org.isOwner)
        return _jsx(Navigate, { to: "/app", replace: true });
    if (!org && !guild)
        return _jsx(Navigate, { to: "/guild", replace: true });
    return _jsx(Outlet, {});
}
function PublicOnly({ children }) {
    const { isLoading, user, org } = useAuth();
    if (isLoading)
        return _jsx(SesLoader, { label: "Loading", fullscreen: true });
    if (user) {
        return _jsx(Navigate, { to: postAuthPath(user, org), replace: true });
    }
    return children;
}
export default function App() {
    const { user } = useAuth();
    // Once signed in, quietly fetch the pages people open first.
    useEffect(() => {
        if (user)
            prefetchCommonPages();
    }, [user]);
    return (_jsx(Suspense, { fallback: _jsx(SesLoader, { label: "Loading", fullscreen: true }), children: _jsxs(Routes, { children: [_jsx(Route, { path: "/", element: _jsx(HomePage, {}) }), _jsx(Route, { path: "/tournaments", element: _jsx(HomePage, {}) }), _jsx(Route, { path: "/records", element: _jsx(Navigate, { to: "/", replace: true }) }), _jsx(Route, { path: "/roster", element: _jsx(HomePage, {}) }), _jsx(Route, { path: "/signin", element: _jsx(HomePage, {}) }), _jsx(Route, { path: "/verify-email", element: _jsx(VerifyEmailPage, {}) }), _jsx(Route, { path: "/forgot-password", element: _jsx(PublicOnly, { children: _jsx(ForgotPasswordPage, {}) }) }), _jsx(Route, { path: "/reset-password", element: _jsx(PublicOnly, { children: _jsx(ResetPasswordPage, {}) }) }), _jsx(Route, { path: "/2fa", element: _jsx(TwoFactorPage, {}) }), _jsx(Route, { path: "/join/:token", element: _jsx(InviteJoinPage, {}) }), _jsx(Route, { path: "/privacy", element: _jsx(PrivacyPolicyPage, {}) }), _jsx(Route, { path: "/terms", element: _jsx(TermsOfServicePage, {}) }), _jsx(Route, { path: "/delete-account", element: _jsx(DeleteAccountPage, {}) }), _jsx(Route, { path: "/org", element: _jsx(RequireAuth, { children: _jsx(RequireProfileComplete, { children: _jsx(OrgChoicePage, {}) }) }) }), _jsx(Route, { path: "/org/create", element: _jsx(RequireAuth, { children: _jsx(RequireProfileComplete, { children: _jsx(CreateOrgPage, {}) }) }) }), _jsx(Route, { path: "/org/join", element: _jsx(RequireAuth, { children: _jsx(RequireProfileComplete, { children: _jsx(JoinOrgPage, {}) }) }) }), _jsxs(Route, { element: _jsx(RequireAuth, { children: _jsx(AppShell, {}) }), children: [_jsx(Route, { path: "/guild", element: _jsx(RequireProfileComplete, { children: _jsx(GuildSpacePage, {}) }) }), _jsx(Route, { element: _jsx(RequireProfileComplete, { children: _jsx(GuildTools, {}) }), children: _jsx(Route, { path: "/guild/chat", element: _jsx(ChatPage, { variant: "guild" }) }) }), _jsx(Route, { path: "/guild/voice", element: _jsx(RequireProfileComplete, { children: _jsx(GuildVoicePage, {}) }) }), _jsx(Route, { path: "/games", element: _jsx(RequireProfileComplete, { children: _jsx(GamesHubPage, {}) }) }), _jsx(Route, { path: "/games/:roomId", element: _jsx(RequireProfileComplete, { children: _jsx(GameRoomPage, {}) }) }), _jsx(Route, { path: "/app/voice/direct", element: _jsx(RequireProfileComplete, { children: _jsx(DirectVoicePage, {}) }) }), _jsx(Route, { path: "/app/voice/direct/:peerId", element: _jsx(RequireProfileComplete, { children: _jsx(DirectVoicePage, {}) }) }), _jsx(Route, { path: "/app/go-live", element: _jsx(RequireProfileComplete, { children: _jsx(GoLivePage, {}) }) }), _jsx(Route, { path: "/app/content-creators", element: _jsx(RequireProfileComplete, { children: _jsx(ContentCreatorsPage, {}) }) }), _jsx(Route, { path: "/app/employees", element: _jsx(RequireProfileComplete, { children: _jsx(EmployeesPage, {}) }) }), _jsx(Route, { path: "/app/content-creators/:userId", element: _jsx(RequireProfileComplete, { children: _jsx(ContentCreatorProfilePage, {}) }) }), _jsx(Route, { path: "/announcements", element: _jsx(RequireProfileComplete, { children: _jsx(AnnouncementsPage, {}) }) }), _jsx(Route, { path: "/achievements", element: _jsx(RequireProfileComplete, { children: _jsx(AchievementsPage, {}) }) }), _jsx(Route, { path: "/org-settings", element: _jsx(RequireProfileComplete, { children: _jsx(OrgSettingsPage, {}) }) }), _jsx(Route, { path: "/profile", element: _jsx(ProfilePage, {}) }), _jsx(Route, { path: "/admin", element: _jsx(RequireAdmin, { children: _jsx(AdminPage, {}) }) }), _jsx(Route, { path: "/members/:userId", element: _jsx(RequireProfileComplete, { children: _jsx(MemberProfilePage, {}) }) }), _jsx(Route, { path: "/settings", element: _jsx(RequireProfileComplete, { children: _jsx(SettingsPage, {}) }) }), _jsx(Route, { path: "/settings/account", element: _jsx(RequireProfileComplete, { children: _jsx(AccountSettingsPage, {}) }) }), _jsx(Route, { path: "/settings/account/:section", element: _jsx(RequireProfileComplete, { children: _jsx(AccountSettingsPage, {}) }) }), _jsx(Route, { path: "/settings/permissions", element: _jsx(RequireProfileComplete, { children: _jsx(PermissionsPage, {}) }) }), _jsx(Route, { path: "/settings/help", element: _jsx(RequireProfileComplete, { children: _jsx(HelpSupportPage, {}) }) }), _jsx(Route, { path: "/settings/about", element: _jsx(RequireProfileComplete, { children: _jsx(AboutPage, {}) }) }), _jsx(Route, { path: "/settings/2fa", element: _jsx(RequireProfileComplete, { children: _jsx(TwoFactorSetupPage, {}) }) }), _jsx(Route, { path: "/social", element: _jsx(RequireProfileComplete, { children: _jsx(SocialHandlesPage, {}) }) }), _jsxs(Route, { path: "/app", element: _jsx(RequireProfileComplete, { children: _jsx(RequireOrg, {}) }), children: [_jsx(Route, { index: true, element: _jsx(ChatPage, {}) }), _jsx(Route, { path: "members", element: _jsx(MembersPage, {}) }), _jsx(Route, { path: "media", element: _jsx(MediaFeedPage, {}) }), _jsx(Route, { path: "voice", element: _jsx(TeamVoicePage, {}) }), _jsx(Route, { path: "profile", element: _jsx(Navigate, { to: "/profile", replace: true }) }), _jsx(Route, { path: "tournament-records", element: _jsx(Navigate, { to: "/app/stats", replace: true }) }), _jsx(Route, { path: "stats", element: _jsx(StatsPage, {}) }), _jsx(Route, { path: "stats/players/:userId", element: _jsx(PlayerStatsPage, {}) }), _jsx(Route, { path: "scrims", element: _jsx(Navigate, { to: "/app/stats", replace: true }) }), _jsx(Route, { path: "maps", element: _jsx(MapsPage, {}) }), _jsx(Route, { path: "points-table", element: _jsx(PointsTablePage, {}) }), _jsx(Route, { path: "rule-book", element: _jsx(RuleBookPage, {}) }), _jsx(Route, { path: "social", element: _jsx(Navigate, { to: "/social", replace: true }) })] })] }), _jsx(Route, { path: "*", element: _jsx(Navigate, { to: "/", replace: true }) })] }) }));
}
