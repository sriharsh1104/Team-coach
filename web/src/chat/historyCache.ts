import type { ChatMessage } from '../api/types';

const KEY = 'team-coach.web.chatHistory';
const MAX_CHANNELS = 12;
const MAX_MESSAGES = 200;

type Disk = Record<string, ChatMessage[]>;

function readDisk(): Disk {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Disk;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function loadWebChatHistory(): Map<string, ChatMessage[]> {
  const disk = readDisk();
  return new Map(
    Object.entries(disk).filter(([, rows]) => Array.isArray(rows)),
  );
}

export function persistWebChatHistory(cache: Map<string, ChatMessage[]>) {
  try {
    const entries = [...cache.entries()].slice(-MAX_CHANNELS);
    const payload: Disk = {};
    for (const [key, rows] of entries) {
      payload[key] = rows.slice(-MAX_MESSAGES);
    }
    localStorage.setItem(KEY, JSON.stringify(payload));
  } catch {
    /* private mode / quota */
  }
}

export function clearWebChatHistory() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
