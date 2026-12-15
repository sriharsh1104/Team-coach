import { Suspense } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { AccountMenu } from '../layout/AccountMenu';
import { pathMatchesSection, SidebarSection } from '../layout/SidebarSection';
import { RouteTransition } from '../ui/RouteTransition';
import { ListSkeleton } from '../ui/ListSkeleton';

const ORG_NAV = [
  { to: '/organization/dashboard', label: 'Dashboard' },
  { to: '/organization/requests', label: 'Org requests' },
  { to: '/organization/guilds', label: 'Guilds' },
  { to: '/organization/voice', label: 'Voice access' },
  { to: '/organization/health', label: 'Health' },
] as const;

export function AdminShell() {
  const { user } = useAuth();
  const location = useLocation();
  const settingsActive =
    location.pathname.startsWith('/settings') ||
    location.pathname === '/profile';
  const audioActive = location.pathname.startsWith('/audio-service');

  return (
    <div className="shell admin-shell">
      <div className="brand-watermark" aria-hidden="true">
        <img src="/sacred-logo-512.png" alt="" />
      </div>
      <nav className="sidebar" aria-label="Admin">
        <div className="sidebar-brand">
          Sacred Esports
          <small>Platform admin</small>
        </div>
        <SidebarSection
          id="organization"
          label="Organization"
          collapsedByDefault={false}
          pathActive={pathMatchesSection(location.pathname, location.search, [
            ...ORG_NAV,
          ])}
        >
          {ORG_NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end
              viewTransition
              className={({ isActive }) =>
                `nav-item${isActive ? ' active' : ''}`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </SidebarSection>
        <NavLink
          to="/audio-service"
          viewTransition
          className={() => `nav-item${audioActive ? ' active' : ''}`}
          aria-current={audioActive ? 'page' : undefined}
        >
          Audio Service
        </NavLink>
        <NavLink
          to="/settings"
          viewTransition
          className={() => `nav-item${settingsActive ? ' active' : ''}`}
          aria-current={settingsActive ? 'page' : undefined}
        >
          Settings
        </NavLink>
        <div className="sidebar-foot">
          <div className="muted" style={{ padding: '0 10px 10px' }}>
            {user?.name}
            <br />
            <span style={{ fontSize: 12 }}>{user?.email}</span>
          </div>
        </div>
      </nav>
      <div className="main">
        <div className="shell-header-actions">
          <AccountMenu />
        </div>
        <RouteTransition>
          <Suspense
            fallback={
              <div className="admin-route-skeleton" aria-busy="true">
                <ListSkeleton rows={8} />
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </RouteTransition>
      </div>
    </div>
  );
}
