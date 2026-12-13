import { useCallback, useEffect, useRef, useState } from 'react';
import { cacheFetch, cacheGet } from '../api/queryCache';
/**
 * Stale-while-revalidate fetch. Returns the last result for `key` instantly
 * (so revisiting a page shows content, not a spinner) and always re-fetches in
 * the background to bring it up to date. `loading` is only true when there is
 * nothing to show yet.
 *
 * Keys must identify the data fully (include ids/filters). The cache is wiped
 * on login and logout, so it never leaks between accounts.
 */
export function useCachedQuery(key, loader) {
    const [data, setData] = useState(() => cacheGet(key));
    const [error, setError] = useState(null);
    const loaderRef = useRef(loader);
    loaderRef.current = loader;
    const load = useCallback(() => {
        return cacheFetch(key, () => loaderRef.current(), { force: true }).then((value) => {
            setData(value);
            setError(null);
            return value;
        }, (err) => {
            setError(err);
            return null;
        });
    }, [key]);
    useEffect(() => {
        let cancelled = false;
        setData(cacheGet(key));
        setError(null);
        cacheFetch(key, () => loaderRef.current(), { force: true }).then((value) => {
            if (cancelled)
                return;
            setData(value);
        }, (err) => {
            if (!cancelled)
                setError(err);
        });
        return () => {
            cancelled = true;
        };
    }, [key]);
    return { data, error, loading: data == null && error == null, reload: load };
}
