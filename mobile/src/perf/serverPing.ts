import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { apiBaseUrl } from '../api/client';
import { isOnline, subscribeNetworkStatus } from '../net/networkStatus';

/**
 * Live round-trip time to the backend, game-style: GET /health every
 * PING_INTERVAL_MS while the app is in the foreground and at least one
 * component is showing it. One shared poller for the whole app, however
 * many headers subscribe.
 */
const PING_INTERVAL_MS = 3000;
const PING_TIMEOUT_MS = 5000;

export type PingSample = { ms: number | null; failed: boolean; offline?: boolean };

let sample: PingSample = isOnline()
  ? { ms: null, failed: false, offline: false }
  : { ms: null, failed: true, offline: true };
const listeners = new Set<(s: PingSample) => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let inflight = false;
let foreground = true;

function publish(next: PingSample) {
  sample = next;
  listeners.forEach((l) => l(sample));
}

function nowMs(): number {
  return typeof performance !== 'undefined' && performance.now
    ? performance.now()
    : Date.now();
}

async function pingOnce() {
  if (!isOnline()) {
    publish({ ms: null, failed: true, offline: true });
    return;
  }
  if (inflight) return;
  inflight = true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PING_TIMEOUT_MS);
  const started = nowMs();
  try {
    const res = await fetch(`${apiBaseUrl}/health`, {
      method: 'GET',
      signal: controller.signal,
      // Never serve this from any cache — we want the real round trip.
      headers: { 'Cache-Control': 'no-cache' },
    });
    const ms = Math.max(1, Math.round(nowMs() - started));
    publish({ ms, failed: !res.ok, offline: !isOnline() });
  } catch {
    publish({ ms: null, failed: true, offline: !isOnline() });
  } finally {
    clearTimeout(timeout);
    inflight = false;
  }
}

function schedule() {
  if (timer || !isOnline()) return;
  timer = setTimeout(async () => {
    timer = null;
    if (listeners.size === 0 || !foreground || !isOnline()) return;
    await pingOnce();
    schedule();
  }, PING_INTERVAL_MS);
}

function start() {
  if (listeners.size === 0 || !foreground) return;
  if (!isOnline()) {
    stop();
    publish({ ms: null, failed: true, offline: true });
    return;
  }
  if (!timer) {
    void pingOnce().then(schedule);
  }
}

function stop() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
}

subscribeNetworkStatus((online) => {
  if (!online) {
    stop();
    publish({ ms: null, failed: true, offline: true });
    return;
  }
  // Immediately measure latency again on reconnect instead of waiting 3s.
  stop();
  start();
});

AppState.addEventListener('change', (state) => {
  foreground = state === 'active';
  if (foreground) start();
  else stop();
});

/** Subscribe to the live server ping (starts the poller on first use). */
export function useServerPing(): PingSample {
  const [value, setValue] = useState<PingSample>(sample);
  useEffect(() => {
    listeners.add(setValue);
    setValue(sample);
    start();
    return () => {
      listeners.delete(setValue);
      if (listeners.size === 0) stop();
    };
  }, []);
  return value;
}

export function pingColor(ms: number | null, failed: boolean): string {
  if (failed || ms === null) return '#ef4444';
  if (ms < 100) return '#22c55e';
  if (ms < 250) return '#f59e0b';
  return '#ef4444';
}
