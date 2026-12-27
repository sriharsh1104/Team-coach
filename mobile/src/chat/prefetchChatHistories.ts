import {
  CHAT_HISTORY_PAGE_SIZE,
  getChatChannels,
  getChatHistory,
} from '../api/chat';
import type { ChatChannel, ChatMessage } from '../api/types';
import {
  CacheKeys,
  MAX_CACHED_CHAT_MESSAGES,
  cacheGet,
  cacheSet,
  hydrateQueryCache,
} from '../api/queryCache';
import { upsertLocalMessages } from './localDb';
import { prefetchChatMediaFromMessages } from './chatMediaPrefetch';

/**
 * Warm every inbox thread on boot so opening a chat paints from disk.
 * Cap stays high enough for a full roster of DMs + group rooms without
 * downloading the entire org history in one go.
 */
export const MAX_PREFETCH_CHANNELS = 40;
const CONCURRENCY = 4;
const MIN_INTERVAL_MS = 8_000;

let inFlight: Promise<void> | null = null;
let lastRunAt = 0;

function newestDurableId(rows: ChatMessage[]): string | undefined {
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const id = rows[i]?.id;
    if (id && !id.startsWith('pending:')) return id;
  }
  return undefined;
}

export function mergeChatMessages(
  existing: ChatMessage[],
  incoming: ChatMessage[],
): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const m of existing) {
    if (!m.id.startsWith('pending:')) byId.set(m.id, m);
  }
  for (const m of incoming) {
    if (!m.id.startsWith('pending:')) byId.set(m.id, m);
  }
  const sorted = [...byId.values()].sort(
    (a, b) =>
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );
  return sorted.length > MAX_CACHED_CHAT_MESSAGES
    ? sorted.slice(-MAX_CACHED_CHAT_MESSAGES)
    : sorted;
}

function persistChannelHistory(channelKey: string, rows: ChatMessage[]) {
  if (!rows.length) return;
  cacheSet(CacheKeys.chatHistory(channelKey, false), rows);
  void upsertLocalMessages('', channelKey, rows as unknown as Array<Record<string, unknown>>);
  prefetchChatMediaFromMessages(rows);
}

/**
 * Prefer unread + org/guild, then fill with most recently active DMs.
 * Exported for unit tests.
 */
export function pickChannelsToPrefetch(
  channels: ChatChannel[],
  limit = MAX_PREFETCH_CHANNELS,
): string[] {
  const byKey = new Map(channels.map((c) => [c.channelKey, c]));
  const picked: string[] = [];
  const seen = new Set<string>();

  const add = (key: string) => {
    if (!key || seen.has(key) || picked.length >= limit) return;
    seen.add(key);
    picked.push(key);
  };

  // Always warm the main rooms when the inbox knows about them.
  if (byKey.has('org')) add('org');
  if (byKey.has('guild')) add('guild');

  const unread = channels
    .filter((c) => c.unreadCount > 0)
    .sort((a, b) => {
      const at = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
      const bt = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
      return bt - at;
    });
  for (const c of unread) add(c.channelKey);

  const recent = [...channels].sort((a, b) => {
    const at = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
    const bt = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
    return bt - at;
  });
  for (const c of recent) add(c.channelKey);

  // Guild-only / empty inbox still benefits from trying main rooms.
  if (picked.length === 0) {
    add('org');
    add('guild');
  }

  return picked;
}

/** Patch the inbox tip so a push preview is visible before HTTP returns. */
export function warmInboxPreviewFromPush(opts: {
  channelKey: string;
  preview?: string | null;
  unreadCount?: number | null;
}): void {
  const channelKey = opts.channelKey.trim();
  if (!channelKey) return;
  const inbox = cacheGet<{
    channels?: Array<{
      channelKey: string;
      lastPreview: string | null;
      unreadCount: number;
      lastMessageAt: string | null;
    }>;
  }>(CacheKeys.chatInbox());
  if (!inbox?.channels?.length) return;
  const preview = opts.preview?.trim() || null;
  const next = {
    ...inbox,
    channels: inbox.channels.map((row) =>
      row.channelKey === channelKey
        ? {
            ...row,
            lastPreview: preview ?? row.lastPreview,
            unreadCount:
              opts.unreadCount != null
                ? Math.max(row.unreadCount, opts.unreadCount)
                : Math.max(row.unreadCount, 1),
            lastMessageAt: new Date().toISOString(),
          }
        : row,
    ),
  };
  cacheSet(CacheKeys.chatInbox(), next);
}

/** Pull the latest page (or delta) for one channel into the durable cache. */
export async function prefetchChannelHistory(channelKey: string): Promise<void> {
  const key = channelKey.trim();
  if (!key) return;
  await hydrateQueryCache();
  await syncOneChannel(key);
}

async function syncOneChannel(channelKey: string): Promise<void> {
  const cacheKey = CacheKeys.chatHistory(channelKey, false);
  const cached = cacheGet<ChatMessage[]>(cacheKey) ?? [];
  const tip = newestDurableId(cached);

  if (tip) {
    let cursor = tip;
    let merged = cached;
    for (;;) {
      const page = await getChatHistory(channelKey, undefined, {
        after: cursor,
      });
      if (!page.length) break;
      merged = mergeChatMessages(merged, page);
      persistChannelHistory(channelKey, merged);
      if (page.length < CHAT_HISTORY_PAGE_SIZE) break;
      const next = newestDurableId(page);
      if (!next || next === cursor) break;
      cursor = next;
    }
    return;
  }

  const history = await getChatHistory(channelKey);
  if (history.length) {
    persistChannelHistory(
      channelKey,
      mergeChatMessages([], history),
    );
  }
}

async function mapPool<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let i = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i;
      i += 1;
      try {
        await worker(items[idx]!);
      } catch {
        /* one channel failure shouldn't abort the rest */
      }
    }
  });
  await Promise.all(runners);
}

/**
 * Append a live message into the durable history cache so opening that
 * thread later paints without waiting on HTTP.
 */
export function warmChatCacheFromLiveMessage(message: ChatMessage): void {
  const channelKey = message.channelKey?.trim();
  if (!channelKey || !message.id || message.id.startsWith('pending:')) return;
  const cacheKey = CacheKeys.chatHistory(channelKey, false);
  const cached = cacheGet<ChatMessage[]>(cacheKey) ?? [];
  if (cached.some((m) => m.id === message.id)) return;
  persistChannelHistory(channelKey, mergeChatMessages(cached, [message]));
}

/**
 * Boot / foreground: refresh inbox + pull recent history for priority
 * channels into the query cache. Idempotent + debounced.
 */
export function prefetchChatHistories(opts?: {
  force?: boolean;
}): Promise<void> {
  const now = Date.now();
  if (!opts?.force && now - lastRunAt < MIN_INTERVAL_MS && !inFlight) {
    return Promise.resolve();
  }
  if (inFlight) return inFlight;

  inFlight = (async () => {
    lastRunAt = Date.now();
    try {
      await hydrateQueryCache();
      const summary = await getChatChannels();
      cacheSet(CacheKeys.chatInbox(), summary);
      const keys = pickChannelsToPrefetch(summary.channels ?? []);
      await mapPool(keys, CONCURRENCY, syncOneChannel);
    } catch {
      /* offline / auth race — ChatScreen still falls back to network */
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
}

/** Test helper — reset debounce state between Jest cases. */
export function __resetPrefetchStateForTests() {
  inFlight = null;
  lastRunAt = 0;
}
