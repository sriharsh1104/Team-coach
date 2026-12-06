type SessionExpiredListener = () => void;

let listener: SessionExpiredListener | null = null;
let handling = false;

export function setSessionExpiredListener(next: SessionExpiredListener | null) {
  listener = next;
}

export function emitSessionExpired() {
  if (handling || !listener) return;
  handling = true;
  try {
    listener();
  } finally {
    window.setTimeout(() => {
      handling = false;
    }, 1500);
  }
}
