/**
 * Lightweight Status MVP — text + optional image, stored on-device for 24h.
 * Not synced to the server yet (full Stories backlog).
 */
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system';

const KEY = 'team-coach.status.mine';
const IMAGE_KEY = 'team-coach.status.mine.img';
const TTL_MS = 24 * 60 * 60 * 1000;
const MAX_TEXT = 700;

export type MyStatus = {
  text: string;
  /** Local file URI (native) or data/blob URI (web). */
  imageUri?: string | null;
  createdAt: string;
  expiresAt: string;
};

function nativePath() {
  return `${FileSystem.documentDirectory ?? ''}${KEY}.json`;
}

function nativeImagePath() {
  return `${FileSystem.documentDirectory ?? ''}${IMAGE_KEY}`;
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

async function deleteStoredImage(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const path = nativeImagePath();
    const info = await FileSystem.getInfoAsync(path);
    if (info.exists) await FileSystem.deleteAsync(path, { idempotent: true });
  } catch {
    // Best-effort cleanup — status JSON is the source of truth.
  }
}

async function persistImage(uri: string | null | undefined): Promise<string | null> {
  if (!uri) {
    await deleteStoredImage();
    return null;
  }
  if (Platform.OS === 'web') {
    if (uri.startsWith('data:') || uri.startsWith('http')) return uri;
    // Blob URLs die with the picker session — bake into a data URL so the
    // 24h status survives a refresh.
    try {
      const res = await fetch(uri);
      const blob = await res.blob();
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result ?? uri));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
    } catch {
      return uri;
    }
  }
  const dest = nativeImagePath();
  if (uri === dest) return dest;
  await deleteStoredImage();
  await FileSystem.copyAsync({ from: uri, to: dest });
  return dest;
}

async function wipeExpired(row: MyStatus): Promise<void> {
  await writeRaw(null);
  await deleteStoredImage();
  void row;
}

export async function getMyStatus(): Promise<MyStatus | null> {
  const row = await readRaw();
  if (!row) return null;
  if (new Date(row.expiresAt).getTime() <= Date.now()) {
    await wipeExpired(row);
    return null;
  }
  return row;
}

export async function setMyStatus(input: {
  text?: string;
  imageUri?: string | null;
}): Promise<MyStatus> {
  const cleaned = (input.text ?? '').trim().slice(0, MAX_TEXT);
  const imageUri = await persistImage(input.imageUri);
  if (!cleaned && !imageUri) {
    throw new Error('Add words or an image');
  }
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + TTL_MS).toISOString();
  const row: MyStatus = {
    text: cleaned,
    imageUri,
    createdAt,
    expiresAt,
  };
  await writeRaw(row);
  return row;
}

export async function clearMyStatus(): Promise<void> {
  await writeRaw(null);
  await deleteStoredImage();
}

const STATUS_TTL_MS = TTL_MS;

function parseTimestamp(value: unknown): number | null {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value instanceof Date) {
    const t = value.getTime();
    return Number.isFinite(t) ? t : null;
  }
  if (typeof value !== 'string') return null;
  const t = new Date(value).getTime();
  if (Number.isFinite(t)) return t;
  // Some engines reject "YYYY-MM-DD HH:mm:ss" unless the space is a "T".
  const normalized = new Date(value.trim().replace(' ', 'T')).getTime();
  return Number.isFinite(normalized) ? normalized : null;
}

/**
 * Expiry instant for a status item. Falls back to createdAt + 24h when the
 * expiry field is missing or unreadable, so the label never becomes NaN.
 */
export function statusExpiryMs(
  expiresAt: unknown,
  createdAt?: unknown,
): number | null {
  const expiry = parseTimestamp(expiresAt);
  if (expiry != null) return expiry;
  const created = parseTimestamp(createdAt);
  if (created != null) return created + STATUS_TTL_MS;
  return null;
}

export function statusIsExpired(
  expiresAt: unknown,
  createdAt?: unknown,
  now = Date.now(),
): boolean {
  const expiry = statusExpiryMs(expiresAt, createdAt);
  if (expiry == null) return false;
  return expiry <= now;
}

/** Human remaining-time label for the Status screen. Never returns NaN. */
export function statusTimeLeft(
  expiresAt: unknown,
  now = Date.now(),
  createdAt?: unknown,
): string {
  const expiry = statusExpiryMs(expiresAt, createdAt);
  if (expiry == null || !Number.isFinite(now)) return '';
  const ms = expiry - now;
  if (ms <= 0) return 'Expired';
  const totalMin = Math.max(1, Math.ceil(ms / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (!Number.isFinite(h) || !Number.isFinite(m)) return '';
  if (h <= 0) return `${m}m left`;
  return `${h}h ${m}m left`;
}

export const STATUS_MAX_TEXT = MAX_TEXT;

/** Deferred product areas — surfaced as "coming soon" in Settings. */
export const DEFERRED_CHAT_FEATURES = [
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
