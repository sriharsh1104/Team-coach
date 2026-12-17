import { Platform } from 'react-native';
import type {
  AuthUser,
  GuildSummary,
  OrgSummary,
  PendingOrgCreation,
} from '../api/types';

/** Last successful /auth/me (or login) shell — paints signed-in UI before network. */
export const SESSION_SNAPSHOT_KEY = 'team-coach.sessionSnapshot';

export type SessionSnapshot = {
  user: AuthUser;
  org: OrgSummary | null;
  guild: GuildSummary | null;
  pendingOrgCreation: PendingOrgCreation | null;
};

function nativeSecureStore() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-secure-store') as typeof import('expo-secure-store');
}

function isAuthUser(value: unknown): value is AuthUser {
  if (!value || typeof value !== 'object') return false;
  const u = value as AuthUser;
  return typeof u.id === 'string' && typeof u.email === 'string';
}

export async function loadSessionSnapshot(): Promise<SessionSnapshot | null> {
  try {
    const raw =
      Platform.OS === 'web'
        ? localStorage.getItem(SESSION_SNAPSHOT_KEY)
        : await nativeSecureStore().getItemAsync(SESSION_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SessionSnapshot;
    if (!isAuthUser(parsed?.user)) return null;
    return {
      user: parsed.user,
      org: parsed.org ?? null,
      guild: parsed.guild ?? null,
      pendingOrgCreation: parsed.pendingOrgCreation ?? null,
    };
  } catch {
    return null;
  }
}

export async function saveSessionSnapshot(
  snapshot: SessionSnapshot,
): Promise<void> {
  try {
    const raw = JSON.stringify(snapshot);
    if (Platform.OS === 'web') {
      localStorage.setItem(SESSION_SNAPSHOT_KEY, raw);
      return;
    }
    await nativeSecureStore().setItemAsync(SESSION_SNAPSHOT_KEY, raw, {
      keychainAccessible: nativeSecureStore().AFTER_FIRST_UNLOCK,
    });
  } catch {
    /* disk full / private mode — next successful /auth/me still hydrates RAM */
  }
}

export async function clearSessionSnapshot(): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      localStorage.removeItem(SESSION_SNAPSHOT_KEY);
      return;
    }
    await nativeSecureStore().deleteItemAsync(SESSION_SNAPSHOT_KEY);
  } catch {
    /* ignore */
  }
}
