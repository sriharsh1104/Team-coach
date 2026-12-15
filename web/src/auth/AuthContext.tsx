import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import * as authApi from '../api/auth';
import { TOKEN_STORAGE_KEY } from '../api/client';
import {
  AuthResponse,
  AuthUser,
  EmailVerificationChallengeResponse,
  GuildSummary,
  OrgSummary,
  PendingOrgCreation,
  TwoFactorChallengeResponse,
} from '../api/types';
import { cacheClear } from '../api/queryCache';
import { setSessionExpiredListener } from './sessionExpiredBus';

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

/**
 * Last known session, kept so a reload / desktop cold start can render the app
 * immediately instead of sitting on a loader until /auth/me answers. It is a
 * hint only: /auth/me still runs on every start and replaces it, and a 401
 * clears it through the normal session-expired path. Tied to the current
 * token so a different login can never pick up someone else's snapshot.
 */
const SNAPSHOT_KEY = 'team_coach_auth_snapshot';

type AuthSnapshot = {
  tokenTail: string;
  user: AuthUser;
  org: OrgSummary | null;
  guild: GuildSummary | null;
  pendingOrgCreation: PendingOrgCreation | null;
};

function readSnapshot(): AuthSnapshot | null {
  try {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    if (!token || !raw) return null;
    const snap = JSON.parse(raw) as AuthSnapshot;
    if (snap?.tokenTail !== token.slice(-16) || !snap.user?.id) return null;
    return snap;
  } catch {
    return null;
  }
}

function writeSnapshot(snap: Omit<AuthSnapshot, 'tokenTail'> | null) {
  try {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!snap || !token) {
      localStorage.removeItem(SNAPSHOT_KEY);
      return;
    }
    localStorage.setItem(
      SNAPSHOT_KEY,
      JSON.stringify({ ...snap, tokenTail: token.slice(-16) }),
    );
  } catch {
    // storage full / blocked — the app just boots the slower way
  }
}

interface AuthContextValue {
  isLoading: boolean;
  user: AuthUser | null;
  org: OrgSummary | null;
  guild: GuildSummary | null;
  pendingOrgCreation: PendingOrgCreation | null;
  signup: (
    email: string,
    password: string,
    name: string,
  ) => Promise<AuthResponse | EmailVerificationChallengeResponse>;
  completeEmailVerification: (
    challengeToken: string,
    code: string,
  ) => Promise<AuthResponse>;
  resendEmailVerification: (challengeToken: string) => Promise<void>;
  login: (
    email: string,
    password: string,
    options?: { adminPortal?: boolean },
  ) => Promise<
    | AuthResponse
    | TwoFactorChallengeResponse
    | EmailVerificationChallengeResponse
  >;
  loginWithGoogle: (
    idToken: string,
    options?: { adminPortal?: boolean },
  ) => Promise<AuthResponse | TwoFactorChallengeResponse>;
  completeTwoFactorLogin: (
    challengeToken: string,
    payload: { code?: string; backupCode?: string },
  ) => Promise<AuthResponse>;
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
  const [snapshot] = useState(readSnapshot);
  // With a snapshot we can render right away and let /auth/me confirm it.
  const [isLoading, setIsLoading] = useState(!snapshot);
  const [user, setUser] = useState<AuthUser | null>(snapshot?.user ?? null);
  const [org, setOrgState] = useState<OrgSummary | null>(snapshot?.org ?? null);
  const [guild, setGuildState] = useState<GuildSummary | null>(
    snapshot?.guild ?? null,
  );
  const [pendingOrgCreation, setPendingOrgCreationState] =
    useState<PendingOrgCreation | null>(snapshot?.pendingOrgCreation ?? null);

  useEffect(() => {
    (async () => {
      const token = localStorage.getItem(TOKEN_STORAGE_KEY);
      if (!token) {
        setIsLoading(false);
        return;
      }
      try {
        const me = await authApi.me();
        setUser(toAuthUser(me));
        setOrgState(me.org);
        setGuildState(me.guild);
        setPendingOrgCreationState(me.pendingOrgCreation ?? null);
      } catch (err) {
        const status = (err as { response?: { status?: number } })?.response
          ?.status;
        // Offline / server hiccup while we already have a snapshot: stay
        // signed in on what we know. Anything else drops the session, as before.
        if (!snapshot || status === 401) {
          localStorage.removeItem(TOKEN_STORAGE_KEY);
          setUser(null);
          setOrgState(null);
          setGuildState(null);
          setPendingOrgCreationState(null);
        }
      } finally {
        setIsLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- boot once
  }, []);

  useEffect(() => {
    if (isLoading) return;
    writeSnapshot(user ? { user, org, guild, pendingOrgCreation } : null);
  }, [isLoading, user, org, guild, pendingOrgCreation]);

  const applyAuthResponse = useCallback(async (response: AuthResponse) => {
    cacheClear();
    localStorage.setItem(TOKEN_STORAGE_KEY, response.accessToken);
    setUser(response.user);
    setOrgState(response.org);
    setGuildState(response.guild);
    setPendingOrgCreationState(null);
  }, []);

  const signup = useCallback(
    async (email: string, password: string, name: string) => {
      const result = await authApi.signup(email, password, name);
      if ('requiresEmailVerification' in result) return result;
      await applyAuthResponse(result);
      return result;
    },
    [applyAuthResponse],
  );

  const completeEmailVerification = useCallback(
    async (challengeToken: string, code: string) => {
      const response = await authApi.verifyEmailSignup(challengeToken, code);
      await applyAuthResponse(response);
      return response;
    },
    [applyAuthResponse],
  );

  const resendEmailVerification = useCallback(async (challengeToken: string) => {
    await authApi.resendEmailVerification(challengeToken);
  }, []);

  const login = useCallback(
    async (
      email: string,
      password: string,
      options?: { adminPortal?: boolean },
    ) => {
      const result = await authApi.login(
        email,
        password,
        options?.adminPortal === true,
      );
      if ('requiresTwoFactor' in result || 'requiresEmailVerification' in result) {
        return result;
      }
      await applyAuthResponse(result);
      return result;
    },
    [applyAuthResponse],
  );

  const loginWithGoogle = useCallback(
    async (idToken: string, options?: { adminPortal?: boolean }) => {
      const result = await authApi.googleLogin(
        idToken,
        options?.adminPortal === true,
      );
      if ('requiresTwoFactor' in result) return result;
      await applyAuthResponse(result);
      return result;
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
      return response;
    },
    [applyAuthResponse],
  );

  const clearLocalSession = useCallback(() => {
    cacheClear();
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setUser(null);
    setOrgState(null);
    setGuildState(null);
    setPendingOrgCreationState(null);
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      /* still clear local session */
    }
    clearLocalSession();
  }, [clearLocalSession]);

  useEffect(() => {
    setSessionExpiredListener(() => {
      clearLocalSession();
    });
    return () => setSessionExpiredListener(null);
  }, [clearLocalSession]);

  const refreshOrg = useCallback(async () => {
    const me = await authApi.me();
    setOrgState(me.org);
    setGuildState(me.guild);
    setPendingOrgCreationState(me.pendingOrgCreation ?? null);
  }, []);

  const refreshUser = useCallback(async () => {
    const me = await authApi.me();
    setUser(toAuthUser(me));
    setOrgState(me.org);
    setGuildState(me.guild);
    setPendingOrgCreationState(me.pendingOrgCreation ?? null);
  }, []);

  const setOrg = useCallback((next: OrgSummary) => {
    setOrgState(next);
    setPendingOrgCreationState(null);
  }, []);

  const setGuild = useCallback((next: GuildSummary) => {
    setGuildState(next);
  }, []);

  const setPendingOrgCreation = useCallback(
    (pending: PendingOrgCreation | null) => {
      setPendingOrgCreationState(pending);
    },
    [],
  );

  // Stable identity: without this every provider render re-rendered every
  // component that calls useAuth().
  const value = useMemo<AuthContextValue>(
    () => ({
      isLoading,
      user,
      org,
      guild,
      pendingOrgCreation,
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
    }),
    [
      isLoading,
      user,
      org,
      guild,
      pendingOrgCreation,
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
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
