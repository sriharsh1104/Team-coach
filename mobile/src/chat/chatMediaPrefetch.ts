import { resolveChatMediaUrl } from '../api/chat';
import type { ChatMessage } from '../api/types';
import {
  ensureChatImageDownloaded,
  stableChatMediaCacheId,
} from './chatImageDownload';

const CONCURRENCY = 2;
const MAX_QUEUE = 80;

const queued = new Set<string>();
const queue: string[] = [];
let active = 0;

function isPrefetchable(message: ChatMessage): boolean {
  if (message.deleted || message.deletedAt || message.viewOnce) return false;
  if (message.id.startsWith('pending:')) return false;
  return message.mediaType === 'IMAGE' || message.mediaType === 'VIDEO';
}

function pump() {
  while (active < CONCURRENCY && queue.length > 0) {
    const uri = queue.shift();
    if (!uri) return;
    active += 1;
    void ensureChatImageDownloaded(uri)
      .catch(() => undefined)
      .finally(() => {
        queued.delete(stableChatMediaCacheId(uri));
        active -= 1;
        pump();
      });
  }
}

/** Queue one remote chat image/video for a background disk download. */
export function prefetchChatMediaUri(remoteUri: string | null | undefined) {
  const uri = remoteUri?.trim();
  if (!uri) return;
  if (/^(file|content|ph|assets-library|data|blob):/i.test(uri)) return;
  const id = stableChatMediaCacheId(uri);
  if (queued.has(id)) return;
  if (queue.length >= MAX_QUEUE) return;
  queued.add(id);
  queue.push(uri);
  pump();
}

/**
 * WhatsApp-style auto-download: as soon as a photo/video message is known
 * (history, live socket, inbox prefetch), pull the bytes onto disk so
 * opening the bubble or player does not wait on the network.
 */
export function prefetchChatMediaFromMessages(messages: ChatMessage[]) {
  // Newest first so the chat you're about to open is ready before older media.
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (!message || !isPrefetchable(message)) continue;
    prefetchChatMediaUri(resolveChatMediaUrl(message.mediaUrl));
  }
}

/** Test helper */
export function __resetChatMediaPrefetchForTests() {
  queued.clear();
  queue.length = 0;
  active = 0;
}
