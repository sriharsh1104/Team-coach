import { useEffect, useState } from 'react';

/** Discord-style call timer: 0:05, 12:04, 1:02:03. */
export function formatCallDuration(elapsedMs: number): string {
  const total = Math.max(0, Math.floor(elapsedMs / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${ss}`;
  }
  return `${minutes}:${ss}`;
}

/**
 * Ticks once a second while a session is live. `connectedAt` is set as soon
 * as this client joins, even if nobody else is in the room yet.
 */
export function useCallDuration(
  connectedAt: number | null | undefined,
  live: boolean,
): string | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live || !connectedAt) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [live, connectedAt]);
  if (!live || !connectedAt) return null;
  return formatCallDuration(now - connectedAt);
}
