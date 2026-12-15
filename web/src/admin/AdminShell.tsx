import { Suspense } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { AccountMenu } from '../layout/AccountMenu';
import { RouteTransition } from '../ui/RouteTransition';
import { SesLoader } from '../ui/SesLoader';

const SECTIONS = [
  { to: '/organization', label: 'Organization' },
  { to: '/voice', label: 'Voice' },
  { to: '/settings', label: 'Settings' },
] as const;

export function AdminShell() {
  const { user } = useAuth();
  const location = useLocation();
  const settingsActive =
    location.pathname.startsWith('/settings') ||
    location.pathname === '/profile';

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
        {SECTIONS.map((item) => {
          const current =
            item.to === '/settings'
              ? settingsActive
              : location.pathname === item.to;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to !== '/settings'}
              viewTransition
              className={() => `nav-item${current ? ' active' : ''}`}
              aria-current={current ? 'page' : undefined}
            >
              {item.label}
            </NavLink>
          );
        })}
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
          <Suspense fallback={<SesLoader label="Loading" />}>
            <Outlet />
          </Suspense>
        </RouteTransition>
      </div>
    </div>
  );
}
