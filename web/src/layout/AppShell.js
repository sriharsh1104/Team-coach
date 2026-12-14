import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Suspense, useEffect, useState } from 'react';
import { NavLink, Navigate, Outlet, useLocation, useSearchParams, } from 'react-router-dom';
import * as announcementsApi from '../api/announcements';
import { ANNOUNCEMENTS_READ_EVENT } from '../lib/announcementEvents';
import { useAuth } from '../auth/AuthContext';
import { AccountMenu } from './AccountMenu';
import { RouteTransition } from '../ui/RouteTransition';
import { SesLoader } from '../ui/SesLoader';
import { prefetchByPath } from '../routes/lazyPages';
import { SidebarSection, pathMatchesSection } from './SidebarSection';
const CHAT_NAV = [{ to: '/app', label: 'Chats', end: true }];
const ROSTER_NAV_BASE = [
    { to: '/app/voice', label: 'Team Voice' },
    { to: '/app/members', label: 'Roster' },
    { to: '/app/media', label: 'Media' },
    { to: '/app/stats', label: 'Stats & Schedule' },
    { to: '/app/maps', label: 'Maps' },
    { to: '/app/points-table', label: 'Points Table' },
    { to: '/app/rule-book', label: 'Rule Book' },
];
// Not under /app — open to guild-only members too, same as mobile.
const GAMES_NAV = [{ to: '/games', label: 'Play' }];
function NavItems({ items }) {
    return (_jsx(_Fragment, { children: items.map((item) => (_jsxs(NavLink, { to: item.to, end: item.end, className: ({ isActive }) => `nav-item${isActive ? ' active' : ''}`, onMouseEnter: () => prefetchByPath(item.to), onFocus: () => prefetchByPath(item.to), children: [item.label, item.badge ? (_jsx("span", { className: "badge nav-badge", children: item.badge })) : null] }, item.to))) }));
}
export function AppShell() {
    const { user, org, guild } = useAuth();
    const location = useLocation();
    const [searchParams] = useSearchParams();
    const profileTab = searchParams.get('tab');
    const showRoster = !!org;
    const showGuild = !!guild && (!org || org.isOwner);
    const isAdmin = !!user?.isPlatformAdmin;
    const inAGuild = !!org || !!guild;
    const rosterNav = ROSTER_NAV_BASE;
    const unreadAnnouncements = useUnreadAnnouncements(inAGuild, location.pathname);
    const needsProfile = !!user && !user.profileComplete && !isAdmin;
    if (needsProfile && location.pathname !== '/profile') {
        return _jsx(Navigate, { to: "/profile", replace: true });
    }
    if (!showRoster && !showGuild && !isAdmin) {
        return (_jsx(RouteTransition, { className: "auth-route-fade", children: _jsx(Suspense, { fallback: _jsx(SesLoader, { label: "Loading" }), children: _jsx(Outlet, {}) }) }));
    }
    const guildNav = org
        ? [{ to: '/guild', label: 'Guild Roster', end: true }]
        : [
            { to: '/guild/chat', label: 'Guild Chat' },
            { to: '/guild', label: 'Guild Roster', end: true },
        ];
    // 1-on-1 voice is not a sidebar item — holders get the headset on DM chat
    // (same as mobile). Routes stay for that join path.
    // Content Creators live under Guild (and Organization when on roster) —
    // same placement as mobile OrgHome / GuildHome drawers, not Streaming.
    const contentCreatorsNav = {
        to: '/app/content-creators',
        label: 'Content Creators',
    };
    const employeesNav = {
        to: '/app/employees',
        label: 'Employees',
    };
    const guildSection = [
        ...(showGuild ? guildNav : []),
        ...(inAGuild
            ? [
                { to: '/guild/voice', label: 'Guild Voice' },
                {
                    to: '/announcements',
                    label: 'Announcements',
                    badge: unreadAnnouncements,
                },
                {
                    to: '/achievements',
                    label: 'Achievements',
                },
                contentCreatorsNav,
            ]
            : []),
    ];
    const orgSection = showRoster
        ? [
            { to: '/social', label: 'Org Links' },
            contentCreatorsNav,
            employeesNav,
            ...(org?.isOwner
                ? [{ to: '/org-settings', label: 'Org Settings' }]
                : []),
        ]
        : [];
    const accountItems = [
        { to: '/settings', label: 'Settings', end: true },
        { to: '/profile', label: 'Profile', end: true },
        { to: '/profile?tab=social', label: 'My Social Handles' },
    ];
    const streamingItems = [{ to: '/app/go-live', label: 'Go Live' }];
    const platformItems = [{ to: '/admin', label: 'Dashboard' }];
    const search = location.search;
    const path = location.pathname;
    return (_jsxs("div", { className: "shell", children: [_jsx("div", { className: "brand-watermark", "aria-hidden": "true", children: _jsx("img", { src: "/sacred-logo-512.png", alt: "" }) }), _jsxs("aside", { className: "sidebar", children: [_jsxs("div", { className: "sidebar-brand", children: ["Sacred Esports", _jsx("small", { children: org?.name ??
                                    guild?.name ??
                                    (isAdmin ? 'Platform admin' : 'Team Coach') })] }), showRoster ? (_jsx(NavItems, { items: CHAT_NAV })) : null, showRoster ? (_jsx(SidebarSection, { id: "arena", label: "Esports Arena", collapsedByDefault: true, pathActive: pathMatchesSection(path, search, rosterNav), children: _jsx(NavItems, { items: rosterNav }) })) : null, inAGuild ? (_jsx(SidebarSection, { id: "games", label: "Games", split: true, collapsedByDefault: true, pathActive: pathMatchesSection(path, search, GAMES_NAV), children: _jsx(NavItems, { items: GAMES_NAV }) })) : null, guildSection.length > 0 ? (showRoster ? (_jsx(SidebarSection, { id: "guild", label: "Guild", split: true, collapsedByDefault: true, pathActive: pathMatchesSection(path, search, guildSection), children: _jsx(NavItems, { items: guildSection }) })) : (_jsxs(_Fragment, { children: [_jsx("div", { className: "sidebar-label", children: "Guild" }), _jsx(NavItems, { items: guildSection })] }))) : null, inAGuild ? (_jsx(SidebarSection, { id: "streaming", label: "Streaming", split: true, collapsedByDefault: true, pathActive: pathMatchesSection(path, search, streamingItems), children: _jsx(NavItems, { items: streamingItems }) })) : null, isAdmin ? (_jsx(SidebarSection, { id: "platform", label: "Platform", split: true, collapsedByDefault: true, pathActive: pathMatchesSection(path, search, platformItems), children: _jsx(NavItems, { items: platformItems }) })) : null, orgSection.length > 0 ? (_jsx(SidebarSection, { id: "organization", label: "Organization", split: true, collapsedByDefault: true, pathActive: pathMatchesSection(path, search, orgSection), children: _jsx(NavItems, { items: orgSection }) })) : null, _jsxs(SidebarSection, { id: "account", label: "Account", split: true, collapsedByDefault: false, pathActive: path.startsWith('/settings') ||
                            path === '/profile' ||
                            pathMatchesSection(path, search, accountItems), children: [_jsx(NavLink, { to: "/settings", viewTransition: true, className: () => `nav-item${location.pathname.startsWith('/settings') ? ' active' : ''}`, children: "Settings" }), _jsx(NavLink, { to: "/profile", end: true, viewTransition: true, className: () => `nav-item${location.pathname === '/profile' && profileTab !== 'social'
                                    ? ' active'
                                    : ''}`, children: "Profile" }), _jsx(NavLink, { to: "/profile?tab=social", viewTransition: true, className: () => `nav-item${location.pathname === '/profile' && profileTab === 'social'
                                    ? ' active'
                                    : ''}`, children: "My Social Handles" })] }), _jsx("div", { className: "sidebar-foot", children: _jsxs("div", { className: "muted", style: { padding: '0 10px 10px' }, children: [user?.name, _jsx("br", {}), _jsx("span", { style: { fontSize: 12 }, children: user?.email })] }) })] }), _jsxs("div", { className: "main", children: [_jsx("div", { className: "shell-header-actions", children: _jsx(AccountMenu, {}) }), _jsx(RouteTransition, { children: _jsx(Suspense, { fallback: _jsx(SesLoader, { label: "Loading" }), children: _jsx(Outlet, {}) }) })] })] }));
}
function useUnreadAnnouncements(enabled, pathname) {
    const [unread, setUnread] = useState(0);
    useEffect(() => {
        if (!enabled) {
            setUnread(0);
            return;
        }
        let cancelled = false;
        announcementsApi
            .getUnreadCount()
            .then((count) => {
            if (!cancelled)
                setUnread(count);
        })
            .catch(() => {
            if (!cancelled)
                setUnread(0);
        });
        return () => {
            cancelled = true;
        };
    }, [enabled, pathname]);
    useEffect(() => {
        const clear = () => setUnread(0);
        window.addEventListener(ANNOUNCEMENTS_READ_EVENT, clear);
        return () => window.removeEventListener(ANNOUNCEMENTS_READ_EVENT, clear);
    }, []);
    return unread;
}
