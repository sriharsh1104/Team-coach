/**
 * Lightweight Status / Stories MVP — text status only, stored on-device.
 * Not synced to the server yet (full Stories backlog).
 */
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system';

const KEY = 'team-coach.status.mine';
const TTL_MS = 24 * 60 * 60 * 1000;

export type MyStatus = {
  text: string;
  createdAt: string;
  expiresAt: string;
};

function nativePath() {
  return `${FileSystem.documentDirectory ?? ''}${KEY}.json`;
}

async function readRaw(): Promise<MyStatus | null> {
  try {
    if (Platform.OS === 'web') {
      const raw = localStorage.getItem(KEY);
      return raw ? (JSON.parse(raw) as MyStatus) : null;
    }
    const path = nativePath();
    const info = await FileSystem.getInfoAsync(path);
    if (!info.exists) return null;
    const raw = await FileSystem.readAsStringAsync(path);
    return JSON.parse(raw) as MyStatus;
  } catch {
    return null;
  }
}

async function writeRaw(value: MyStatus | null): Promise<void> {
  if (Platform.OS === 'web') {
    if (!value) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(value));
    return;
  }
  const path = nativePath();
  if (!value) {
    const info = await FileSystem.getInfoAsync(path);
    if (info.exists) await FileSystem.deleteAsync(path, { idempotent: true });
    return;
  }
  await FileSystem.writeAsStringAsync(path, JSON.stringify(value));
}

export async function getMyStatus(): Promise<MyStatus | null> {
  const row = await readRaw();
  if (!row) return null;
  if (new Date(row.expiresAt).getTime() <= Date.now()) {
    await writeRaw(null);
    return null;
  }
  return row;
}

export async function setMyStatus(text: string): Promise<MyStatus> {
  const cleaned = text.trim().slice(0, 140);
  if (cleaned.length < 1) throw new Error('Status text required');
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + TTL_MS).toISOString();
  const row: MyStatus = { text: cleaned, createdAt, expiresAt };
  await writeRaw(row);
  return row;
}

export async function clearMyStatus(): Promise<void> {
  await writeRaw(null);
}

/** Deferred product areas — surfaced as "coming soon" in Settings. */
export const DEFERRED_CHAT_FEATURES = [
  {
    id: 'e2ee',
    title: 'End-to-end encryption',
    blurb: 'Signal-style E2EE for DMs — server schema + key exchange still TBD.',
  },
  {
    id: 'channels',
    title: 'WhatsApp Channels',
    blurb: 'Broadcast channels / follow feeds — separate product surface.',
  },
  {
    id: 'contact-sync',
    title: 'Phone contact sync',
    blurb: 'Match address-book numbers to Team Coach accounts — needs consent UX.',
  },
] as const;
