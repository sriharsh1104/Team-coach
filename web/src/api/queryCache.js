const store = new Map();
const inflight = new Map();
const FRESH_MS = 60_000;
export const CacheKeys = {
    statsBundle: (mode) => `stats:bundle:${mode}`,
    scrimsList: (eventType) => `scrims:list:${eventType}`,
    scrimsAll: () => 'scrims:all',
};
export function cacheGet(key) {
    const hit = store.get(key);
    if (!hit)
        return null;
    return hit.value;
}
export function hasFreshEnough(key, maxAgeMs = FRESH_MS) {
    const hit = store.get(key);
    if (!hit)
        return false;
    return Date.now() - hit.at < maxAgeMs;
}
export function cacheSet(key, value) {
    store.set(key, { value, at: Date.now() });
}
export function cacheInvalidate(prefixOrKey) {
    if (store.has(prefixOrKey)) {
        store.delete(prefixOrKey);
    }
    for (const key of [...store.keys()]) {
        if (key.startsWith(prefixOrKey))
            store.delete(key);
    }
    for (const key of [...inflight.keys()]) {
        if (key === prefixOrKey || key.startsWith(prefixOrKey)) {
            inflight.delete(key);
        }
    }
}
/** Dedupes concurrent fetches for the same key (React Strict Mode / fast tab switches). */
export function cacheFetch(key, loader, opts) {
    if (!opts?.force) {
        const hit = cacheGet(key);
        if (hit && hasFreshEnough(key, opts?.maxAgeMs)) {
            return Promise.resolve(hit);
        }
    }
    const pending = inflight.get(key);
    if (pending)
        return pending;
    const request = loader()
        .then((value) => {
        cacheSet(key, value);
        return value;
    })
        .finally(() => {
        if (inflight.get(key) === request)
            inflight.delete(key);
    });
    inflight.set(key, request);
    return request;
}
/** Drop everything — called on login/logout so one account never sees another's cached data. */
export function cacheClear() {
    store.clear();
    inflight.clear();
}
