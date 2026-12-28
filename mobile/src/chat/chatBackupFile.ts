import { Platform, Share } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';

export type ChatBackupSaveResult =
  | { status: 'saved'; uri: string }
  | { status: 'cancelled' };

export type ChatBackupPayload = {
  exportedAt?: string;
  messages?: unknown[];
  outbox?: unknown[];
};

const BACKUP_MIME = 'application/json';

export function chatBackupFileName(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `team-coach-chat-backup-${y}${m}${d}-${hh}${mm}.json`;
}

async function writeLocalBackup(json: string, fileName: string): Promise<string> {
  const dir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!dir) {
    throw new Error('Storage unavailable');
  }
  const path = `${dir}${fileName}`;
  await FileSystem.writeAsStringAsync(path, json);
  const info = await FileSystem.getInfoAsync(path);
  if (!info.exists) {
    throw new Error('Backup file was not saved');
  }
  return path;
}

async function confirmSaved(uri: string): Promise<void> {
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists) {
    throw new Error('Backup file was not saved');
  }
}

async function saveOnAndroid(
  json: string,
  fileName: string,
): Promise<ChatBackupSaveResult> {
  const localPath = await writeLocalBackup(json, fileName);
  const downloadUri =
    FileSystem.StorageAccessFramework.getUriForDirectoryInRoot('Download');
  const permissions =
    await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync(
      downloadUri,
    );
  if (!permissions.granted) {
    return { status: 'cancelled' };
  }

  try {
    const stem = fileName.replace(/\.json$/i, '');
    const dest = await FileSystem.StorageAccessFramework.createFileAsync(
      permissions.directoryUri,
      stem,
      BACKUP_MIME,
    );
    await FileSystem.writeAsStringAsync(dest, json);
    await confirmSaved(dest);
    return { status: 'saved', uri: dest };
  } catch {
    // Some folders (Drive, Downloads provider) are not writable through Expo SAF.
    // Share the real JSON file so the user can still save it from the sheet.
    const contentUri = await FileSystem.getContentUriAsync(localPath);
    await IntentLauncher.startActivityAsync('android.intent.action.SEND', {
      type: BACKUP_MIME,
      extra: {
        'android.intent.extra.STREAM': contentUri,
        'android.intent.extra.TITLE': fileName,
      },
      flags: 1,
    });
    // Share sheet does not report whether a file landed on disk.
    return { status: 'cancelled' };
  }
}

async function saveOnIos(
  json: string,
  fileName: string,
): Promise<ChatBackupSaveResult> {
  const dir = FileSystem.documentDirectory ?? FileSystem.cacheDirectory;
  if (!dir) {
    throw new Error('Storage unavailable');
  }
  const path = `${dir}${fileName}`;
  await FileSystem.writeAsStringAsync(path, json);
  await confirmSaved(path);
  const shared = await Share.share({
    url: path,
    title: 'Chat backup',
  });
  if (shared.action === Share.dismissedAction) {
    return { status: 'cancelled' };
  }
  return { status: 'saved', uri: path };
}

/**
 * Persist a chat backup JSON where the user can find it later for restore.
 * Cancelled save dialogs resolve as `cancelled` so callers skip the success toast.
 */
export async function saveChatBackupFile(
  json: string,
  fileName = chatBackupFileName(),
): Promise<ChatBackupSaveResult> {
  if (!json.trim()) {
    throw new Error('Backup file was not saved');
  }
  if (Platform.OS === 'android') {
    return saveOnAndroid(json, fileName);
  }
  if (Platform.OS === 'ios') {
    return saveOnIos(json, fileName);
  }
  throw new Error('Chat backup is not available on this device');
}

export function parseChatBackupJson(raw: string): ChatBackupPayload {
  const parsed = JSON.parse(raw) as ChatBackupPayload;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.messages)) {
    throw new Error('This file is not a chat backup');
  }
  return parsed;
}

/** Open the system file picker and return backup JSON, or null if cancelled. */
export async function pickChatBackupJson(): Promise<string | null> {
  const picked = await DocumentPicker.getDocumentAsync({
    type: [BACKUP_MIME, 'text/plain', 'application/octet-stream', '*/*'],
    copyToCacheDirectory: true,
  });
  if (picked.canceled || !picked.assets?.[0]?.uri) {
    return null;
  }
  return FileSystem.readAsStringAsync(picked.assets[0].uri);
}
