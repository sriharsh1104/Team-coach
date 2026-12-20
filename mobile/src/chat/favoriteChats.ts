import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system';

function storageKey(userId: string) {
  return `team-coach.chat.favourites.${userId}`;
}

function nativePath(userId: string) {
  return `${FileSystem.documentDirectory ?? ''}${storageKey(userId)}.json`;
}

function parseKeys(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw) as unknown;
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

export async function loadFavoriteChats(userId: string): Promise<string[]> {
  try {
    if (Platform.OS === 'web') {
      return parseKeys(localStorage.getItem(storageKey(userId)));
    }
    const path = nativePath(userId);
    const info = await FileSystem.getInfoAsync(path);
    if (!info.exists) return [];
    return parseKeys(await FileSystem.readAsStringAsync(path));
  } catch {
    return [];
  }
}

export async function saveFavoriteChats(
  userId: string,
  keys: string[],
): Promise<void> {
  const raw = JSON.stringify([...new Set(keys)]);
  try {
    if (Platform.OS === 'web') {
      localStorage.setItem(storageKey(userId), raw);
      return;
    }
    await FileSystem.writeAsStringAsync(nativePath(userId), raw);
  } catch {
    // Favourites stay in memory for this session if storage is unavailable.
  }
}
