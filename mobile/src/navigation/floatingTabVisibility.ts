import { useEffect, useState } from 'react';

/**
 * ChatHub sets this while a conversation is open so the docked floating
 * tab bar can hide and free the composer.
 */
let chatOpen = false;
/**
 * Transient overlays (bottom sheets / member pickers) that must sit above
 * the dock without the pill painting through them.
 */
let modalHide = false;
const listeners = new Set<() => void>();

function notifyFloatingTabListeners() {
  listeners.forEach((l) => {
    try {
      l();
    } catch {
      // ignore bad subscribers
    }
  });
}

export function setFloatingTabChatOpen(open: boolean): void {
  if (chatOpen === open) return;
  chatOpen = open;
  notifyFloatingTabListeners();
}

/** Hide the docked tab while a full-screen modal / sheet is open. */
export function setFloatingTabModalHide(hide: boolean): void {
  if (modalHide === hide) return;
  modalHide = hide;
  notifyFloatingTabListeners();
}

export function getFloatingTabChatOpen(): boolean {
  return chatOpen;
}

export function useFloatingTabChatOpen(): boolean {
  const [open, setOpen] = useState(chatOpen || modalHide);
  useEffect(() => {
    const sync = () => setOpen(chatOpen || modalHide);
    listeners.add(sync);
    sync();
    return () => {
      listeners.delete(sync);
    };
  }, []);
  return open;
}

/** Immersive routes where the docked tab bar should stay hidden. */
export function hideFloatingTabForRoute(routeName: string | null | undefined): boolean {
  if (!routeName) return false;
  return (
    routeName === 'GameRoom' ||
    routeName === 'DirectVoice' ||
    routeName === 'Chat'
  );
}

export function floatingTabActiveForRoute(
  routeName: string | null | undefined,
): 'chat' | 'games' | 'goLive' | 'call' {
  switch (routeName) {
    case 'Games':
    case 'GameRoom':
    case 'GamesLeaderboard':
      return 'games';
    case 'GoLive':
      return 'goLive';
    case 'GuildVoice':
      return 'call';
    default:
      return 'chat';
  }
}
