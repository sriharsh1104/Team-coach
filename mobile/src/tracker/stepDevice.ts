import { Platform } from 'react-native';

// SecureStore only allows alphanumeric + ".", "-", "_" — no "/".
const STEP_DEVICE_ID_KEY = 'team-coach.stepDeviceId';

// On web, never touch expo-secure-store — its native module is missing and
// importing/calling it throws. localStorage is fine for browser preview.
function nativeSecureStore() {
  // require (not dynamic import) so Jest can resolve the mocked module
  // without --experimental-vm-modules; Metro still tree-shakes this on web
  // because Platform.OS === 'web' never reaches here.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-secure-store') as typeof import('expo-secure-store');
}

async function readKey(key: string): Promise<string | null> {
  if (Platform.OS === 'web') return localStorage.getItem(key);
  return nativeSecureStore().getItemAsync(key);
}

async function writeKey(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    localStorage.setItem(key, value);
    return;
  }
  await nativeSecureStore().setItemAsync(key, value);
}

async function deleteKey(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    localStorage.removeItem(key);
    return;
  }
  await nativeSecureStore().deleteItemAsync(key);
}

function randomId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

let cachedDeviceId: string | null = null;

/**
 * Stable per-install id so the backend can tell this phone's step sync apart
 * from another phone on the same account — generated once, persisted locally.
 * Both phones push; the server merges totals (no "primary phone" gate).
 */
export async function getStepDeviceId(): Promise<string> {
  if (cachedDeviceId) return cachedDeviceId;
  // Drop the old primary-phone flag if a prior build left it around.
  void deleteKey('team-coach.isPrimaryStepDevice').catch(() => undefined);
  const existing = await readKey(STEP_DEVICE_ID_KEY);
  if (existing) {
    cachedDeviceId = existing;
    return existing;
  }
  const created = randomId();
  await writeKey(STEP_DEVICE_ID_KEY, created);
  cachedDeviceId = created;
  return created;
}
