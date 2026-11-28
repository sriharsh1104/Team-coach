import { Platform } from 'react-native';

// SecureStore only allows alphanumeric + ".", "-", "_" — no "/".
const STEP_DEVICE_ID_KEY = 'team-coach.stepDeviceId';
const PRIMARY_STEP_DEVICE_KEY = 'team-coach.isPrimaryStepDevice';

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

function randomId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

let cachedDeviceId: string | null = null;

/**
 * Stable per-install id so the backend can tell this phone's step sync apart
 * from another phone on the same account — generated once, persisted locally.
 */
export async function getStepDeviceId(): Promise<string> {
  if (cachedDeviceId) return cachedDeviceId;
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

/**
 * Whether THIS phone is the one allowed to push step counts for this account.
 * Only one device at a time pushes — this is what stops two phones under the
 * same login from overwriting each other's daily step total.
 * Returns null when this phone hasn't decided yet (first run).
 */
export async function getPrimaryStepDevice(): Promise<boolean | null> {
  const raw = await readKey(PRIMARY_STEP_DEVICE_KEY);
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return null;
}

export async function setPrimaryStepDevice(value: boolean): Promise<void> {
  await writeKey(PRIMARY_STEP_DEVICE_KEY, value ? 'true' : 'false');
}
