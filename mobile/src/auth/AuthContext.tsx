import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { AppState, Platform } from 'react-native';
import {
  deleteToken,
  getBiometricEnabled,
  getToken,
  setToken,
} from '../storage/tokenStorage';
import { isBiometricAvailable, promptBiometricAuth } from './biometrics';
import { setSessionExpiredListener } from './sessionExpiredBus';
import * as authApi from '../api/auth';
import {
  AuthResponse,
  AuthUser,
  GuildSummary,
  OrgSummary,
  PendingOrgCreation,
  TwoFactorChallengeResponse,
  EmailVerificationChallengeResponse,
} from '../api/types';
import {
  registerPushTokenWithBackend,
  unregisterPushTokenFromBackend,
} from '../notifications/registerPushToken';
import { setLiveCredentialsOwner } from '../live/streamKeys';
import { emitToast } from '../ui/toastBus';
import { clearAccountScopedLocalData } from './clearAccountScopedLocalData';
import {
  loadSessionSnapshot,
  saveSessionSnapshot,
} from './sessionSnapshot';

// Narrow check for "the server rejected this token" vs. any other failure
// (network error, timeout, 5xx, 429) — only the former means the saved
// session is actually dead and should be cleared.
function isUnauthorized(err: unknown): boolean {
  const status = (err as { response?: { status?: number } } | undefined)
    ?.response?.status;
  return status === 401;
}

function toAuthUser(me: AuthUser): AuthUser {
  return {
    id: me.id,
    email: me.email,
    name: me.name,
    avatarUrl: me.avatarUrl,
    phone: me.phone,
    profileComplete: me.profileComplete,
    hasPassword: me.hasPassword,
    hasGoogle: me.hasGoogle,
    twoFactorEnabled: me.twoFactorEnabled,
    isPlatformAdmin: me.isPlatformAdmin ?? false,
    canDirectVoice: me.canDirectVoice ?? false,
  };
}

interface AuthContextValue {
  isLoading: boolean;
  user: AuthUser | null;
  org: OrgSummary | null;
  guild: GuildSummary | null;
  /** Non-null while a create-org request waits on platform-admin approval. */
  pendingOrgCreation: PendingOrgCreation | null;
  // True when a saved session exists but biometric unlock (enabled by the
  // user in Account Settings) hasn't been passed yet this app open.
  needsBiometricUnlock: boolean;
  retryBiometricUnlock: () => Promise<void>;
  dismissBiometricLock: () => void;
  // Resolves to a challenge when a brand-new signup needs its email verified
  // (see completeEmailVerification) — void means the server skipped the gate
  // (shouldn't happen for a fresh signup, but keeps the type honest).
  signup: (
    email: string,
    password: string,
    name: string,
  ) => Promise<EmailVerificationChallengeResponse | void>;
  completeEmailVerification: (
    challengeToken: string,
    code: string,
  ) => Promise<void>;
  resendEmailVerification: (challengeToken: string) => Promise<void>;
  // Resolves to a challenge when the account has 2FA enabled — the caller
  // (LoginScreen) should navigate to the code-entry screen with it instead
  // of treating the login as complete. void means login finished normally.
  login: (
    email: string,
    password: string,
  ) => Promise<TwoFactorChallengeResponse | void>;
  loginWithGoogle: (
    idToken: string,
  ) => Promise<TwoFactorChallengeResponse | void>;
  completeTwoFactorLogin: (
    challengeToken: string,
    payload: { code?: string; backupCode?: string },
  ) => Promise<void>;
  // Applies a fresh accessToken/user/org — used after login/signup, 2FA
  // verification, and also after changing the password (which rotates the
  // session token) so the current session stays logged in.
  applyAuthResponse: (response: AuthResponse) => Promise<void>;
  logout: () => Promise<void>;
  refreshOrg: () => Promise<void>;
  refreshUser: () => Promise<void>;
  setOrg: (org: OrgSummary) => void;
  setGuild: (guild: GuildSummary) => void;
  setPendingOrgCreation: (pending: PendingOrgCreation | null) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [isLoading, setIsLoading] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [org, setOrgState] = useState<OrgSummary | null>(null);
  const [guild, setGuildState] = useState<GuildSummary | null>(null);
  const [pendingOrgCreation, setPendingOrgCreationState] =
    useState<PendingOrgCreation | null>(null);
  const [needsBiometricUnlock, setNeedsBiometricUnlock] = useState(false);

  // Restores a saved session on app open. Pulled out of the effect so
  // retryBiometricUnlock can re-run the exact same sequence after a failed
  // or cancelled prompt, without duplicating the token/me() logic.
  const persistSnapshot = useCallback(
    (next: {
      user: AuthUser;
      org: OrgSummary | null;
      guild: GuildSummary | null;
      pendingOrgCreation: PendingOrgCreation | null;
    }) => {
      void saveSessionSnapshot(next);
    },
    [],
  );

  const bootstrap = useCallback(async () => {
    try {
      const token = await getToken();
      if (!token) return;

      if (Platform.OS !== 'web' && (await getBiometricEnabled())) {
        const available = await isBiometricAvailable();
        if (available) {
          const unlocked = await promptBiometricAuth('Unlock Team Coach');
          if (!unlocked) {
            // Don't touch the stored token — just block resuming the session
            // until the user either retries or falls back to password login.
            setNeedsBiometricUnlock(true);
            return;
          }
        }
        // If the hardware/enrollment went away since enabling (e.g. Face ID
        // turned off in OS settings), fall through and resume normally rather
        // than locking the user out permanently.
      }

      // Paint the signed-in shell from the last good session immediately so a
      // notification tap can open ChatHub without waiting on /auth/me.
      const cached = await loadSessionSnapshot();
      if (cached) {
        setUser(toAuthUser(cached.user));
        setOrgState(cached.org);
        setGuildState(cached.guild);
        setPendingOrgCreationState(cached.pendingOrgCreation);
        setIsLoading(false);
      }

      try {
        const me = await authApi.me();
        const user = toAuthUser(me);
        setUser(user);
        setOrgState(me.org);
        setGuildState(me.guild);
        setPendingOrgCreationState(me.pendingOrgCreation ?? null);
        persistSnapshot({
          user,
          org: me.org,
          guild: me.guild,
          pendingOrgCreation: me.pendingOrgCreation ?? null,
        });
        registerPushTokenWithBackend();
      } catch (err) {
        // Only a real "this token is no longer valid" response (401 — expired,
        // logged out elsewhere, password changed, etc.) should wipe the saved
        // session. A network blip, timeout, 5xx, or rate limit on cold start
        // must NOT log the user out — the token is still perfectly good, the
        // request just failed transiently. Previously any failure here
        // deleted the token, which looked like "I get randomly logged out
        // when reopening the app" on flaky mobile connections.
        if (isUnauthorized(err)) {
          await deleteToken();
          await clearAccountScopedLocalData();
          setUser(null);
          setOrgState(null);
          setGuildState(null);
          setPendingOrgCreationState(null);
        } else {
          console.warn('Auth bootstrap: /auth/me failed, keeping session:', err);
        }
      }
    } catch (err) {
      console.warn('Auth bootstrap failed:', err);
    } finally {
      setIsLoading(false);
    }
  }, [persistSnapshot]);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  const retryBiometricUnlock = useCallback(async () => {
    setNeedsBiometricUnlock(false);
    setIsLoading(true);
    await bootstrap();
  }, [bootstrap]);

  const dismissBiometricLock = useCallback(() => {
    setNeedsBiometricUnlock(false);
  }, []);

  const applyAuthResponse = useCallback(
    async (response: AuthResponse) => {
      // Hold the root spinner until user + org/guild are applied together so
      // RootNavigator never flashes OrgChoice (and its "leave guild" toast)
      // for an account that already has a seat.
      setIsLoading(true);
      try {
        // Never paint the previous account's chat/org cache under a new email.
        if (!user || user.id !== response.user.id) {
          await clearAccountScopedLocalData();
        }
        await setToken(response.accessToken);
        // Through the same normaliser as the /auth/me paths so isPlatformAdmin
        // is always a real boolean, whichever way the session started.
        const nextUser = toAuthUser(response.user);
        setUser(nextUser);
        setOrgState(response.org);
        setGuildState(response.guild ?? null);
        // Login/signup payloads don't include pending create — clear stale local.
        setPendingOrgCreationState(null);
        persistSnapshot({
          user: nextUser,
          org: response.org,
          guild: response.guild ?? null,
          pendingOrgCreation: null,
        });
        registerPushTokenWithBackend();
      } finally {
        setIsLoading(false);
      }
    },
    [user, persistSnapshot],
  );

  const signup = useCallback(
    async (email: string, password: string, name: string) => {
      const result = await authApi.signup(email, password, name);
      if ('requiresEmailVerification' in result) {
        return result;
      }
      await applyAuthResponse(result);
    },
    [applyAuthResponse],
  );

  const completeEmailVerification = useCallback(
    async (challengeToken: string, code: string) => {
      const response = await authApi.verifyEmailSignup(challengeToken, code);
      await applyAuthResponse(response);
    },
    [applyAuthResponse],
  );

  const resendEmailVerification = useCallback(async (challengeToken: string) => {
    await authApi.resendEmailVerification(challengeToken);
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const result = await authApi.login(email, password);
      if ('requiresTwoFactor' in result) {
        return result;
      }
      await applyAuthResponse(result);
    },
    [applyAuthResponse],
  );

  const loginWithGoogle = useCallback(
    async (idToken: string) => {
      const result = await authApi.googleLogin(idToken);
      if ('requiresTwoFactor' in result) {
        return result;
      }
      await applyAuthResponse(result);
      if (result.passwordEmailSent) {
        emitToast(
          `Email login password sent to ${result.user.email}. Check inbox (and spam) — you can sign in without Google.`,
        );
      }
    },
    [applyAuthResponse],
  );

  const completeTwoFactorLogin = useCallback(
    async (
      challengeToken: string,
      payload: { code?: string; backupCode?: string },
    ) => {
      const response = await authApi.verifyTwoFactor(challengeToken, payload);
      await applyAuthResponse(response);
    },
    [applyAuthResponse],
  );

  const clearLocalSession = useCallback(async () => {
    await deleteToken();
    await clearAccountScopedLocalData();
    setUser(null);
    setOrgState(null);
    setGuildState(null);
    setPendingOrgCreationState(null);
    setNeedsBiometricUnlock(false);
  }, []);

  const logout = useCallback(async () => {
    // Brief loading gate so OrgChoice / Main don't paint over each other
    // while the session tears down (was causing stacked Join/Create buttons).
    setIsLoading(true);
    // Drop this device's push token while the JWT is still valid, so the
    // next account on the same phone does not keep getting the old user's
    // notifications. Best-effort — never blocks local logout.
    try {
      await Promise.race([
        unregisterPushTokenFromBackend(),
        new Promise<void>((_, reject) =>
          setTimeout(() => reject(new Error('push unregister timeout')), 3000),
        ),
      ]);
    } catch {
      // Offline / permission denied — claim-on-register still covers the
      // next login.
    }
    try {
      // 5-second timeout — if the server is sleeping or unreachable the
      // local session is cleared anyway; this prevents the loader from
      // hanging indefinitely on a network error.
      await Promise.race([
        authApi.logout(),
        new Promise<void>((_, reject) =>
          setTimeout(() => reject(new Error('logout timeout')), 5000),
        ),
      ]);
    } catch {
      // Best-effort server-side revocation — if we're offline or the call
      // otherwise fails, still clear the local token so the user isn't
      // stuck signed in on this device.
    }
    await clearLocalSession();
    setIsLoading(false);
  }, [clearLocalSession]);

  // "Sign out other devices" / End session on another phone: JWT is already
  // revoked server-side, so just clear local state and land on Login.
  useEffect(() => {
    setSessionExpiredListener(() => {
      void (async () => {
        await clearLocalSession();
        emitToast('Signed out — this session ended on another device');
      })();
    });
    return () => setSessionExpiredListener(null);
  }, [clearLocalSession]);

  const refreshOrg = useCallback(async () => {
    const me = await authApi.me();
    const nextUser = toAuthUser(me);
    setUser(nextUser);
    setOrgState(me.org);
    setGuildState(me.guild);
    setPendingOrgCreationState(me.pendingOrgCreation ?? null);
    persistSnapshot({
      user: nextUser,
      org: me.org,
      guild: me.guild,
      pendingOrgCreation: me.pendingOrgCreation ?? null,
    });
  }, [persistSnapshot]);

  // Re-fetches the user object itself — used after completing the forced
  // post-login profile gate, so `user.profileComplete` flips without
  // requiring a full logout/login round trip. Also used after changing
  // Security settings (password, 2FA) to refresh the displayed status.
  const refreshUser = useCallback(async () => {
    const me = await authApi.me();
    const nextUser = toAuthUser(me);
    setUser(nextUser);
    setOrgState(me.org);
    setGuildState(me.guild);
    setPendingOrgCreationState(me.pendingOrgCreation ?? null);
    persistSnapshot({
      user: nextUser,
      org: me.org,
      guild: me.guild,
      pendingOrgCreation: me.pendingOrgCreation ?? null,
    });
  }, [persistSnapshot]);

  // Go Live URL/keys stay on-device per account: logout → next email sees
  // empty; same user back → their saved presets return.
  useEffect(() => {
    setLiveCredentialsOwner(user?.id ?? null);
  }, [user?.id]);

  // Backup for missed SSE: if an admin granted 1-on-1 voice while the app
  // was backgrounded, the next foreground pass re-reads canDirectVoice so
  // the Private drawer + DM call icon appear without logout.
  const signedInUserId = user?.id;
  useEffect(() => {
    if (!signedInUserId) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshUser().catch(() => undefined);
    });
    return () => sub.remove();
  }, [signedInUserId, refreshUser]);

  const setOrg = useCallback(
    (nextOrg: OrgSummary) => {
      setOrgState(nextOrg);
      setPendingOrgCreationState(null);
      if (user) {
        persistSnapshot({
          user,
          org: nextOrg,
          guild,
          pendingOrgCreation: null,
        });
      }
    },
    [guild, persistSnapshot, user],
  );

  const setGuild = useCallback(
    (nextGuild: GuildSummary) => {
      setGuildState(nextGuild);
      if (user) {
        persistSnapshot({
          user,
          org,
          guild: nextGuild,
          pendingOrgCreation,
        });
      }
    },
    [org, pendingOrgCreation, persistSnapshot, user],
  );

  const setPendingOrgCreation = useCallback(
    (pending: PendingOrgCreation | null) => {
      setPendingOrgCreationState(pending);
    },
    [],
  );

  return (
    <AuthContext.Provider
      value={{
        isLoading,
        user,
        org,
        guild,
        pendingOrgCreation,
        needsBiometricUnlock,
        retryBiometricUnlock,
        dismissBiometricLock,
        signup,
        completeEmailVerification,
        resendEmailVerification,
        login,
        loginWithGoogle,
        completeTwoFactorLogin,
        applyAuthResponse,
        logout,
        refreshOrg,
        refreshUser,
        setOrg,
        setGuild,
        setPendingOrgCreation,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
