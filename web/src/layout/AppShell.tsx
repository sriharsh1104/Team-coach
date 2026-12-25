import { Suspense, useEffect, useState } from 'react';
import {
  NavLink,
  Navigate,
  Outlet,
  useLocation,
  useSearchParams,
} from 'react-router-dom';
import * as announcementsApi from '../api/announcements';
import { ANNOUNCEMENTS_READ_EVENT } from '../lib/announcementEvents';
import { useAuth } from '../auth/AuthContext';
import { AccountMenu } from './AccountMenu';
import { RouteTransition } from '../ui/RouteTransition';
import { SesLoader } from '../ui/SesLoader';
import { prefetchByPath } from '../routes/lazyPages';
import { SidebarSection, pathMatchesSection } from './SidebarSection';
import { DesktopLiveWidget } from '../live/DesktopLiveWidget';

type NavItem = { to: string; label: string; end?: boolean; badge?: number };

const CHAT_NAV: NavItem[] = [
  { to: '/app', label: 'Chats', end: true },
  { to: '/status', label: 'Updates' },
];

const ROSTER_NAV_BASE: NavItem[] = [
  { to: '/app/voice', label: 'Team Voice' },
  { to: '/app/members', label: 'Roster' },
  { to: '/app/media', label: 'Media' },
  { to: '/app/stats', label: 'Stats & Schedule' },
  { to: '/app/maps', label: 'Maps' },
  { to: '/app/points-table', label: 'Points Table' },
  { to: '/app/rule-book', label: 'Rule Book' },
];

// Not under /app — open to guild-only members too, same as mobile.
const GAMES_NAV: NavItem[] = [{ to: '/games', label: 'Play' }];

function NavItems({ items }: { items: NavItem[] }) {
  return (
    <>
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}
          onMouseEnter={() => prefetchByPath(item.to)}
          onFocus={() => prefetchByPath(item.to)}
        >
          {item.label}
          {item.badge ? (
            <span className="badge nav-badge">{item.badge}</span>
          ) : null}
        </NavLink>
      ))}
    </>
  );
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
  const rosterNav: NavItem[] = ROSTER_NAV_BASE;
  const unreadAnnouncements = useUnreadAnnouncements(
    inAGuild,
    location.pathname,
  );
  const needsProfile = !!user && !user.profileComplete && !isAdmin;

  if (needsProfile && location.pathname !== '/profile') {
    return <Navigate to="/profile" replace />;
  }

  if (!showRoster && !showGuild && !isAdmin) {
    return (
      <RouteTransition className="auth-route-fade">
        <Suspense fallback={<SesLoader label="Loading" />}>
          <Outlet />
        </Suspense>
      </RouteTransition>
    );
  }

  const guildNav: NavItem[] = org
    ? [{ to: '/guild', label: 'Guild Roster', end: true }]
    : [
        { to: '/guild/chat', label: 'Guild Chat' },
        { to: '/status', label: 'Updates' },
        { to: '/guild', label: 'Guild Roster', end: true },
      ];

  // 1-on-1 voice is not a sidebar item — holders get the headset on DM chat
  // (same as mobile). Routes stay for that join path.
  // Content Creators live under Guild (and Organization when on roster) —
  // same placement as mobile OrgHome / GuildHome drawers, not Streaming.
  const contentCreatorsNav: NavItem = {
    to: '/app/content-creators',
    label: 'Content Creators',
  };
  const employeesNav: NavItem = {
    to: '/app/employees',
    label: 'Employees',
  };

  const guildSection: NavItem[] = [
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

  const orgSection: NavItem[] = showRoster
    ? [
        { to: '/social', label: 'Org Links' },
        contentCreatorsNav,
        employeesNav,
        ...(org?.isOwner
          ? [
              { to: '/app/tryouts', label: 'Tryout requests' },
              { to: '/org-settings', label: 'Org Settings' },
            ]
          : []),
      ]
    : [];

  const accountItems: NavItem[] = [
    { to: '/settings', label: 'Settings', end: true },
    { to: '/profile', label: 'Profile', end: true },
    { to: '/profile?tab=social', label: 'My Social Handles' },
  ];

  const streamingItems: NavItem[] = [{ to: '/app/go-live', label: 'Go Live' }];
  const platformItems: NavItem[] = [{ to: '/admin', label: 'Dashboard' }];

  const search = location.search;
  const path = location.pathname;

  return (
    <div className="shell">
      <DesktopLiveWidget />
      <div className="brand-watermark" aria-hidden="true">
        <img src="/sacred-logo-512.png" alt="" />
      </div>
      <aside className="sidebar">
        <div className="sidebar-brand">
          Sacred Esports
          <small>
            {org?.name ??
              guild?.name ??
              (isAdmin ? 'Platform admin' : 'Team Coach')}
          </small>
        </div>

        {showRoster ? <NavItems items={CHAT_NAV} /> : null}

        {showRoster ? (
          <SidebarSection
            id="arena"
            label="Esports Arena"
            collapsedByDefault
            pathActive={pathMatchesSection(path, search, rosterNav)}
          >
            <NavItems items={rosterNav} />
          </SidebarSection>
        ) : null}

        {inAGuild ? (
          <SidebarSection
            id="games"
            label="Games"
            split
            collapsedByDefault
            pathActive={pathMatchesSection(path, search, GAMES_NAV)}
          >
            <NavItems items={GAMES_NAV} />
          </SidebarSection>
        ) : null}

        {guildSection.length > 0 ? (
          showRoster ? (
            <SidebarSection
              id="guild"
              label="Guild"
              split
              collapsedByDefault
              pathActive={pathMatchesSection(path, search, guildSection)}
            >
              <NavItems items={guildSection} />
            </SidebarSection>
          ) : (
            <>
              <div className="sidebar-label">Guild</div>
              <NavItems items={guildSection} />
            </>
          )
        ) : null}

        {inAGuild ? (
          <SidebarSection
            id="streaming"
            label="Streaming"
            split
            collapsedByDefault
            pathActive={pathMatchesSection(path, search, streamingItems)}
          >
            <NavItems items={streamingItems} />
          </SidebarSection>
        ) : null}

        {isAdmin ? (
          <SidebarSection
            id="platform"
            label="Platform"
            split
            collapsedByDefault
            pathActive={pathMatchesSection(path, search, platformItems)}
          >
            <NavItems items={platformItems} />
          </SidebarSection>
        ) : null}

        {orgSection.length > 0 ? (
          <SidebarSection
            id="organization"
            label="Organization"
            split
            collapsedByDefault
            pathActive={pathMatchesSection(path, search, orgSection)}
          >
            <NavItems items={orgSection} />
          </SidebarSection>
        ) : null}

        <SidebarSection
          id="account"
          label="Account"
          split
          collapsedByDefault={false}
          pathActive={
            path.startsWith('/settings') ||
            path === '/profile' ||
            pathMatchesSection(path, search, accountItems)
          }
        >
          <NavLink
            to="/settings"
            viewTransition
            className={() =>
              `nav-item${
                location.pathname.startsWith('/settings') ? ' active' : ''
              }`
            }
          >
            Settings
          </NavLink>
          <NavLink
            to="/profile"
            end
            viewTransition
            className={() =>
              `nav-item${
                location.pathname === '/profile' && profileTab !== 'social'
                  ? ' active'
                  : ''
              }`
            }
          >
            Profile
          </NavLink>
          <NavLink
            to="/profile?tab=social"
            viewTransition
            className={() =>
              `nav-item${
                location.pathname === '/profile' && profileTab === 'social'
                  ? ' active'
                  : ''
              }`
            }
          >
            My Social Handles
          </NavLink>
        </SidebarSection>

        <div className="sidebar-foot">
          <div className="muted" style={{ padding: '0 10px 10px' }}>
            {user?.name}
            <br />
            <span style={{ fontSize: 12 }}>{user?.email}</span>
          </div>
        </div>
      </aside>
      <div className="main">
        <div className="shell-header-actions">
          <AccountMenu />
        </div>
        <RouteTransition>
          <Suspense fallback={<SesLoader label="Loading" />}>
          <Outlet />
        </Suspense>
        </RouteTransition>
      </div>
    </div>
  );
}

function useUnreadAnnouncements(enabled: boolean, pathname: string) {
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
        if (!cancelled) setUnread(count);
      })
      .catch(() => {
        if (!cancelled) setUnread(0);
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
