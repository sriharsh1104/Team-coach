let listener = null;
let handling = false;
export function setSessionExpiredListener(next) {
    listener = next;
}
export function emitSessionExpired() {
    if (handling || !listener)
        return;
    handling = true;
    try {
        listener();
    }
    finally {
        window.setTimeout(() => {
            handling = false;
        }, 1500);
    }
}
