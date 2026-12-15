import { Suspense, useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { SesLoader } from '../ui/SesLoader';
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

function AdminPublicOnly({ children }: { children: React.ReactNode }) {
  const { isLoading, user, logout } = useAuth();

  useEffect(() => {
    if (!isLoading && user && !user.isPlatformAdmin) {
      void logout();
    }
  }, [isLoading, user, logout]);

  if (isLoading || (user && !user.isPlatformAdmin)) {
    return <SesLoader label="Loading" fullscreen />;
  }
  if (user?.isPlatformAdmin) {
    return <Navigate to="/organization" replace />;
  }
  return children;
}

function RequirePlatformAdmin({ children }: { children: React.ReactNode }) {
  const { isLoading, user, logout } = useAuth();

  useEffect(() => {
    if (!isLoading && user && !user.isPlatformAdmin) {
      void logout();
    }
  }, [isLoading, user, logout]);

  if (isLoading || (user && !user.isPlatformAdmin)) {
    return <SesLoader label="Loading" fullscreen />;
  }
  if (!user?.isPlatformAdmin) {
    return <Navigate to="/" replace />;
  }
  return children;
}

/**
 * www.admin.sacredesports.com. Login only — signup routes are not registered.
 * Organization is the current platform admin. Voice keeps 1-on-1 access;
 * the voice service itself is added in that section later.
 */
export function AdminHostApp() {
  return (
    <Suspense fallback={<SesLoader label="Loading" fullscreen />}>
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
        <Route path="/admin" element={<Navigate to="/organization" replace />} />

        <Route
          element={
            <RequirePlatformAdmin>
              <AdminShell />
            </RequirePlatformAdmin>
          }
        >
          <Route
            path="/organization"
            element={
              <AdminPage
                onlyTabs={['overview', 'creates', 'guilds', 'health']}
                heading="Organization"
                lede="Org requests, guilds, and platform health."
              />
            }
          />
          <Route
            path="/voice"
            element={
              <AdminPage
                onlyTabs={['voice']}
                heading="Voice"
                lede="1-on-1 voice access. The voice service is added in this section later."
              />
            }
          />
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
          <Route path="*" element={<Navigate to="/organization" replace />} />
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
