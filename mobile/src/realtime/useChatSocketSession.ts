import { useEffect } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { useAuth } from '../auth/AuthContext';
import { getToken } from '../storage/tokenStorage';
import {
  connectChatSocket,
  disconnectChatSocket,
  subscribeChatInbox,
  subscribeChatMessages,
} from '../api/chat';
import { getChatChannels } from '../api/chat';
import { CacheKeys, cacheSet } from '../api/queryCache';
import {
  prefetchChannelHistory,
  prefetchChatHistories,
  warmChatCacheFromLiveMessage,
} from '../chat/prefetchChatHistories';
import { startOutboxWatch } from '../chat/outboxFlush';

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
  const { user, org, guild } = useAuth();
  // Guild-only seats have no roster org — they still chat (guild/org/DMs).
  const ready = !!user && !!(org || guild);
  const userId = user?.id ?? null;
  const orgId = org?.id ?? guild?.id ?? null;

  useEffect(() => {
    if (!ready) {
      disconnectChatSocket();
      return;
    }
    let cancelled = false;
    void getToken().then((token) => {
      if (!token || cancelled) return;
      // Org/guild seat changes keep the same JWT — force a fresh handshake so
      // server socket.data.orgId matches the new seat (shared socket used to
      // reuse the old connection and fail organization/guild joins).
      disconnectChatSocket();
      connectChatSocket(token);
      void prefetchChatHistories({ force: true });
      startOutboxWatch();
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

  // Unread nudges (including unopened DMs) should warm that thread immediately.
  useEffect(() => {
    if (!ready) return;
    return subscribeChatInbox((channelKey) => {
      if (channelKey) {
        void prefetchChannelHistory(channelKey).catch(() => undefined);
      }
      // Keep inbox badges current even when ChatHub is not on screen.
      void getChatChannels()
        .then((summary) => cacheSet(CacheKeys.chatInbox(), summary))
        .catch(() => undefined);
    });
  }, [ready]);

  // Resume from background: catch up unread/recent threads without opening them.
  useEffect(() => {
    if (!ready) return;
    const onChange = (state: AppStateStatus) => {
      if (state === 'active') {
        void prefetchChatHistories({ force: true });
        startOutboxWatch();
      }
    };
    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
  }, [ready]);

  useEffect(() => () => disconnectChatSocket(), []);
}
