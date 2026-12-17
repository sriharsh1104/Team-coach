import { clearWebChatHistory } from '../chat/historyCache';

type CacheEntry<T> = { value: T; at: number };

const store = new Map<string, CacheEntry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();
const FRESH_MS = 60_000;

export const CacheKeys = {
  statsBundle: (mode: string) => `stats:bundle:${mode}`,
  scrimsList: (eventType: string) => `scrims:list:${eventType}`,
  scrimsAll: () => 'scrims:all',
};

export function cacheGet<T>(key: string): T | null {
  const hit = store.get(key);
  if (!hit) return null;
  return hit.value as T;
}

export function hasFreshEnough(key: string, maxAgeMs = FRESH_MS): boolean {
  const hit = store.get(key);
  if (!hit) return false;
  return Date.now() - hit.at < maxAgeMs;
}

export function cacheSet<T>(key: string, value: T) {
  store.set(key, { value, at: Date.now() });
}

export function cacheInvalidate(prefixOrKey: string) {
  if (store.has(prefixOrKey)) {
    store.delete(prefixOrKey);
  }
  for (const key of [...store.keys()]) {
    if (key.startsWith(prefixOrKey)) store.delete(key);
  }
  for (const key of [...inflight.keys()]) {
    if (key === prefixOrKey || key.startsWith(prefixOrKey)) {
      inflight.delete(key);
    }
  }
}

/** Dedupes concurrent fetches for the same key (React Strict Mode / fast tab switches). */
export function cacheFetch<T>(
  key: string,
  loader: () => Promise<T>,
  opts?: { force?: boolean; maxAgeMs?: number },
): Promise<T> {
  if (!opts?.force) {
    const hit = cacheGet<T>(key);
    if (hit && hasFreshEnough(key, opts?.maxAgeMs)) {
      return Promise.resolve(hit);
    }
  }
  const pending = inflight.get(key) as Promise<T> | undefined;
  if (pending) return pending;

  const request = loader()
    .then((value) => {
      cacheSet(key, value);
      return value;
    })
    .finally(() => {
      if (inflight.get(key) === request) inflight.delete(key);
    });
  inflight.set(key, request);
  return request;
}

/** Drop everything — called on login/logout so one account never sees another's cached data. */
export function cacheClear() {
  store.clear();
  inflight.clear();
  clearWebChatHistory();
}
