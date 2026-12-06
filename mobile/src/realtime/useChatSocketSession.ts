import { useEffect } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { useAuth } from '../auth/AuthContext';
import { getToken } from '../storage/tokenStorage';
import {
  connectChatSocket,
  disconnectChatSocket,
  subscribeChatMessages,
} from '../api/chat';
import {
  prefetchChatHistories,
  warmChatCacheFromLiveMessage,
} from '../chat/prefetchChatHistories';

/**
 * Keeps one chat socket open for the whole signed-in session (inside an org),
 * not per chat screen. Also warms inbox + recent/unread history on boot and
 * foreground so opening a thread paints from cache instead of waiting on HTTP.
 * Closed on sign-out.
 *
 * No in-app header toast — chat alerts while the app is open/backgrounded
 * come from Expo push banners only.
 */
export function useChatSocketSession() {
  const { user, org } = useAuth();
  const ready = !!user && !!org;
  const userId = user?.id ?? null;
  const orgId = org?.id ?? null;

  useEffect(() => {
    if (!ready) {
      disconnectChatSocket();
      return;
    }
    let cancelled = false;
    void getToken().then((token) => {
      if (!token || cancelled) return;
      connectChatSocket(token);
      void prefetchChatHistories({ force: true });
    });
    return () => {
      cancelled = true;
    };
  }, [ready, userId, orgId]);

  // Live messages while any screen is open → keep that channel's disk/RAM tip warm.
  useEffect(() => {
    if (!ready) return;
    return subscribeChatMessages((message) => {
      warmChatCacheFromLiveMessage(message);
    });
  }, [ready]);

  // Resume from background: catch up unread/recent threads without opening them.
  useEffect(() => {
    if (!ready) return;
    const onChange = (state: AppStateStatus) => {
      if (state === 'active') {
        void prefetchChatHistories();
      }
    };
    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
  }, [ready]);

  useEffect(() => () => disconnectChatSocket(), []);
}
