type SessionExpiredListener = () => void;

let listener: SessionExpiredListener | null = null;
/** Prevents a burst of parallel 401s from clearing/toasting repeatedly. */
let handling = false;

/** Wired by AuthProvider so the axios interceptor can force a local logout. */
export function setSessionExpiredListener(next: SessionExpiredListener | null) {
  listener = next;
}

/**
 * Remote revoke / expired JWT — drop the local session and show Login.
 * Safe to call many times; only the first in a short window runs.
 */
export function emitSessionExpired() {
  if (handling || !listener) return;
  handling = true;
  try {
    listener();
  } finally {
    setTimeout(() => {
      handling = false;
    }, 1500);
  }
}
