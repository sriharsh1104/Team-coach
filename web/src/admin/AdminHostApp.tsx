import { Suspense, useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import * as authApi from '../api/auth';
import { useAuth } from '../auth/AuthContext';
import { ListSkeleton } from '../ui/ListSkeleton';
import { ADMIN_DENIED_KEY } from './adminHost';
import {
  AboutPage,
  AccountSettingsPage,
  AdminPage,
  ForgotPasswordPage,
  HelpSupportPage,
  PermissionsPage,
  ProfilePage,
  ResetPasswordPage,
  SettingsPage,
  TwoFactorPage,
  TwoFactorSetupPage,
  VerifyEmailPage,
} from '../routes/lazyPages';
import { AdminLoginPage } from './AdminLoginPage';
import { AdminShell } from './AdminShell';
import { AudioServicePage } from './AudioServicePage';

/**
 * Login can succeed for any existing account. Stay only when /auth/me says
 * this row is a platform admin; otherwise end the session and say why.
 */
function usePlatformAdminGate() {
  const { isLoading, user, logout, refreshUser } = useAuth();

  useEffect(() => {
    if (isLoading || !user || user.isPlatformAdmin) return;
    let cancelled = false;
    (async () => {
      let allowed = false;
      try {
        const me = await authApi.me();
        allowed = me.isPlatformAdmin === true;
      } catch {
        allowed = false;
      }
      if (cancelled) return;
      if (allowed) {
        await refreshUser();
        return;
      }
      sessionStorage.setItem(ADMIN_DENIED_KEY, '1');
      await logout();
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoading, user, logout, refreshUser]);

  return {
    user,
    pending: isLoading || (!!user && !user.isPlatformAdmin),
  };
}

function AdminBootSkeleton({ fullscreen = false }: { fullscreen?: boolean }) {
  return (
    <div
      className={`admin-boot-skeleton${fullscreen ? ' admin-boot-skeleton--fullscreen' : ''}`}
      aria-busy="true"
    >
      <ListSkeleton rows={fullscreen ? 10 : 6} />
    </div>
  );
}

function AdminPublicOnly({ children }: { children: React.ReactNode }) {
  const { user, pending } = usePlatformAdminGate();
  if (pending) return <AdminBootSkeleton fullscreen />;
  if (user?.isPlatformAdmin) return <Navigate to="/organization/dashboard" replace />;
  return children;
}

function RequirePlatformAdmin({ children }: { children: React.ReactNode }) {
  const { user, pending } = usePlatformAdminGate();
  if (pending) return <AdminBootSkeleton fullscreen />;
  if (!user?.isPlatformAdmin) return <Navigate to="/" replace />;
  return children;
}

/**
 * www.admin.sacredesports.com. Login only — signup routes are not registered.
 * Organization holds dashboard, 1-on-1 voice access, org requests, guilds,
 * and health. Audio Service is a sidebar slot for a separate product.
 */
export function AdminHostApp() {
  return (
    <Suspense fallback={<AdminBootSkeleton fullscreen />}>
      <Routes>
        <Route
          path="/forgot-password"
          element={
            <AdminPublicOnly>
              <ForgotPasswordPage />
            </AdminPublicOnly>
          }
        />
        <Route
          path="/reset-password"
          element={
            <AdminPublicOnly>
              <ResetPasswordPage />
            </AdminPublicOnly>
          }
        />
        <Route path="/2fa" element={<TwoFactorPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route
          path="/admin"
          element={<Navigate to="/organization/dashboard" replace />}
        />

        <Route
          element={
            <RequirePlatformAdmin>
              <AdminShell />
            </RequirePlatformAdmin>
          }
        >
          <Route
            path="/organization"
            element={<Navigate to="/organization/dashboard" replace />}
          />
          <Route
            path="/organization/voice"
            element={
              <AdminPage
                section="voice"
                heading="Voice access"
                lede="Grant or revoke 1-on-1 voice for an account."
              />
            }
          />
          <Route
            path="/organization/dashboard"
            element={
              <AdminPage
                section="overview"
                heading="Dashboard"
                lede="People, guilds, and activity across the platform."
              />
            }
          />
          <Route
            path="/organization/requests"
            element={
              <AdminPage
                section="creates"
                heading="Org requests"
                lede="Organization creation requests. Review the list, then block or delete an account."
              />
            }
          />
          <Route
            path="/organization/guilds"
            element={
              <AdminPage
                section="guilds"
                heading="Guilds"
                lede="Every guild, its members, and moderation."
              />
            }
          />
          <Route
            path="/organization/health"
            element={
              <AdminPage
                section="health"
                heading="Health"
                lede="Backend and dependent services."
              />
            }
          />
          <Route path="/voice" element={<Navigate to="/organization/voice" replace />} />
          <Route path="/audio-service" element={<AudioServicePage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/settings/account" element={<AccountSettingsPage />} />
          <Route
            path="/settings/account/:section"
            element={<AccountSettingsPage />}
          />
          <Route path="/settings/permissions" element={<PermissionsPage />} />
          <Route path="/settings/help" element={<HelpSupportPage />} />
          <Route path="/settings/about" element={<AboutPage />} />
          <Route path="/settings/2fa" element={<TwoFactorSetupPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route
            path="*"
            element={<Navigate to="/organization/dashboard" replace />}
          />
        </Route>

        <Route
          path="/"
          element={
            <AdminPublicOnly>
              <AdminLoginPage />
            </AdminPublicOnly>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
