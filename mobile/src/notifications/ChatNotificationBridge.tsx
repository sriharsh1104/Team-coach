import { useCallback, useEffect } from 'react';
import { Platform } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../auth/AuthContext';
import { requestOpenChat } from './openChatChannel';
import { prefetchChannelHistory } from '../chat/prefetchChatHistories';
import { unwrapPushData } from './unwrapPushData';

/** Process-wide so remounts don't re-open the same notification. */
const handledKeys = new Set<string>();
let captureStarted = false;

type NotificationResponseLike = {
  actionIdentifier?: string;
  notification: {
    request: {
      identifier: string;
      content: { data?: Record<string, unknown> };
    };
  };
};

function isChatPush(data: Record<string, unknown> | undefined): data is {
  type: string;
  channelKey: string;
  senderName?: string;
  senderId?: string;
} {
  if (!data) return false;
  if (data.type !== 'chat_unread' && data.type !== 'chat_mention') return false;
  return typeof data.channelKey === 'string' && data.channelKey.length > 0;
}

function isDefaultTap(
  action: string | undefined,
  Notifications: typeof import('expo-notifications'),
): boolean {
  return (
    !action ||
    action === Notifications.DEFAULT_ACTION_IDENTIFIER ||
    action === 'expo.modules.notifications.actions.DEFAULT'
  );
}

function readChatPush(
  response: NotificationResponseLike | null | undefined,
  Notifications: typeof import('expo-notifications'),
): {
  channelKey: string;
  senderName?: string;
  senderId?: string;
  identifier: string;
} | null {
  if (!response) return null;
  if (!isDefaultTap(response.actionIdentifier, Notifications)) return null;
  const data = unwrapPushData(response.notification.request.content.data);
  if (!isChatPush(data)) return null;
  return {
    channelKey: data.channelKey,
    senderName:
      typeof data.senderName === 'string' ? data.senderName : undefined,
    senderId: typeof data.senderId === 'string' ? data.senderId : undefined,
    identifier: response.notification.request.identifier,
  };
}

function queueChatOpen(push: {
  channelKey: string;
  senderName?: string;
  senderId?: string;
}) {
  requestOpenChat({
    channelKey: push.channelKey,
    title: push.senderName,
    senderId: push.senderId,
  });
  void prefetchChannelHistory(push.channelKey).catch(() => undefined);
}

/**
 * Listen as early as App mount (including while auth is still restoring) so a
 * killed-app tap stores the target channel before ChatHub exists.
 */
export function startChatPushCapture() {
  if (Platform.OS === 'web' || captureStarted) return;
  captureStarted = true;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Notifications = require('expo-notifications') as typeof import('expo-notifications');
    const handle = (response: NotificationResponseLike | null | undefined) => {
      const push = readChatPush(response, Notifications);
      if (!push) return;
      queueChatOpen(push);
    };
    void Notifications.getLastNotificationResponseAsync?.()
      .then(handle)
      .catch(() => undefined);
    Notifications.addNotificationResponseReceivedListener(handle);
  } catch {
    captureStarted = false;
  }
}

/**
 * Renders nothing. Lives inside the signed-in navigator and opens the matching
 * chat when the user taps a chat push (not the inline Reply action — that is
 * handled in registerPushToken).
 */
export function ChatNotificationBridge() {
  const navigation = useNavigation<any>();
  const { org } = useAuth();

  const openFromPush = useCallback(
    (data: {
      channelKey: string;
      senderName?: string;
      senderId?: string;
    }) => {
      queueChatOpen(data);
      // ChatHub lives on the nested Home tab of OrgHome / GuildHome.
      try {
        navigation.navigate(org ? 'OrgHome' : 'GuildHome', { screen: 'Home' });
      } catch {
        // Navigator not ready — pending openChat still fires when hub mounts.
      }
    },
    [org, navigation],
  );

  useEffect(() => {
    if (Platform.OS === 'web') return;
    let remove: (() => void) | null = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Notifications = require('expo-notifications') as typeof import('expo-notifications');
      const handle = (response: NotificationResponseLike | null | undefined) => {
        const push = readChatPush(response, Notifications);
        if (!push) return;
        const key = `chat-push:${push.identifier}`;
        if (handledKeys.has(key)) return;
        handledKeys.add(key);
        openFromPush({
          channelKey: push.channelKey,
          senderName: push.senderName,
          senderId: push.senderId,
        });
        void Notifications.clearLastNotificationResponseAsync?.().catch(
          () => undefined,
        );
      };
      void Notifications.getLastNotificationResponseAsync?.()
        .then(handle)
        .catch(() => undefined);
      const sub = Notifications.addNotificationResponseReceivedListener(handle);
      remove = () => sub.remove();
    } catch {
      // expo-notifications unavailable (web / tests).
    }
    return () => remove?.();
  }, [openFromPush]);

  return null;
}
