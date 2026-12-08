import { Platform } from 'react-native';

/** Per-device preference — same storage convention as the theme setting. */
const AUTO_JOIN_STORAGE_KEY = 'team-coach.gameVoiceAutoJoin';

function readNativeStore() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-secure-store') as typeof import('expo-secure-store');
}

/** Defaults to on — most people want voice the moment they open a game room. */
export async function loadGameVoiceAutoJoin(): Promise<boolean> {
  try {
    const raw =
      Platform.OS === 'web'
        ? localStorage.getItem(AUTO_JOIN_STORAGE_KEY)
        : await readNativeStore().getItemAsync(AUTO_JOIN_STORAGE_KEY);
    return raw !== 'false';
  } catch {
    return true;
  }
}

export async function setGameVoiceAutoJoin(value: boolean): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      localStorage.setItem(AUTO_JOIN_STORAGE_KEY, String(value));
      return;
    }
    const SecureStore = readNativeStore();
    await SecureStore.setItemAsync(AUTO_JOIN_STORAGE_KEY, String(value), {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
    });
  } catch {
    /* ignore — worst case the toggle doesn't persist across launches */
  }
}
