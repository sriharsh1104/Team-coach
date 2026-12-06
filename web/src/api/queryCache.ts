type CacheEntry<T> = { value: T; at: number };

const store = new Map<string, CacheEntry<unknown>>();
const FRESH_MS = 60_000;

export const CacheKeys = {
  statsBundle: (mode: string) => `stats:bundle:${mode}`,
  scrimsList: (eventType: string) => `scrims:list:${eventType}`,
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
}
