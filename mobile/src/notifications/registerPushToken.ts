import { AppState, Platform } from 'react-native';
import Constants from 'expo-constants';
import * as usersApi from '../api/users';
import * as chatApi from '../api/chat';
import { getToken } from '../storage/tokenStorage';
import { registerBackgroundChatDeliveryTask } from './backgroundChatDelivery';
import {
  prefetchChannelHistory,
  warmInboxPreviewFromPush,
} from '../chat/prefetchChatHistories';
import { unwrapPushData } from './unwrapPushData';

const CHAT_REPLY_CATEGORY = 'chat_reply';
const CHAT_REPLY_ACTION = 'REPLY';
const CHAT_MARK_READ_ACTION = 'MARK_READ';
const CHAT_MUTE_ACTION = 'MUTE';

let replyListenerAttached = false;
let deliveryListenerAttached = false;
let appStateListenerAttached = false;
let registerInFlight: Promise<void> | null = null;

// Best-effort: push notifications need a real device and an EAS project id.
// Any failure here should never block the app.
export async function registerPushTokenWithBackend() {
  if (Platform.OS === 'web') return;
  if (registerInFlight) return registerInFlight;
  registerInFlight = doRegister().finally(() => {
    registerInFlight = null;
  });
  return registerInFlight;
}

async function doRegister() {
  try {
    // `ensureAppStateReregister` below attaches one AppState listener for the
    // life of the app process — it outlives logout entirely, so without this
    // check every later foreground (including ones after sign-out) tried to
    // PATCH the push token with no valid session and surfaced as an
    // "Unauthorized" toast.
    if (!(await getToken())) return;
    // require (not dynamic import) — Metro/tsc module settings vary across CI.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Notifications = require('expo-notifications') as typeof import('expo-notifications');
    Notifications.setNotificationHandler({
      handleNotification: async (notification) => {
        const data = unwrapPushData(
          notification.request.content.data as
            | Record<string, unknown>
            | undefined,
        ) as
          | { channelKey?: string; type?: string; voiceRoom?: string }
          | undefined;
        const isChatPush =
          data?.type === 'chat_unread' || data?.type === 'chat_mention';
        const isDirectCallPush =
          data?.type === 'voice_invite' && data?.voiceRoom === 'direct';
        // App is open: unread counts and the thread itself update over the
        // socket. A system banner on top of that is noise. Incoming 1-on-1
        // calls use the full-screen ringing UI instead of a banner.
        const appOpen = AppState.currentState === 'active';
        const suppress = (isChatPush || isDirectCallPush) && appOpen;

        return {
          shouldShowAlert: !suppress,
          shouldPlaySound: !suppress,
          shouldSetBadge: true,
          shouldShowBanner: !suppress,
          shouldShowList: !suppress,
        };
      },
    });

    if (Platform.OS === 'android') {
      // MAX helps Xiaomi / older Androids that demote HIGH channels in the tray.
      const channel = {
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250] as number[],
        lightColor: '#c9ccd1',
        sound: 'default' as const,
        enableVibrate: true,
        showBadge: true,
      };
      await Notifications.setNotificationChannelAsync('chat', {
        name: 'Chat',
        ...channel,
      });
      await Notifications.setNotificationChannelAsync('default', {
        name: 'General',
        ...channel,
      });
      // "X is waiting in Team Voice" — separate channel so people can keep
      // voice pings on while muting chat (or the other way round).
      await Notifications.setNotificationChannelAsync('voice', {
        name: 'Voice channel',
        ...channel,
      });
      await Notifications.setNotificationChannelAsync('missed-calls', {
        name: 'Missed Calls',
        ...channel,
      });
      // Guild announcements from the owner. Its own channel so people can
      // mute chat and still hear "scrim in 10 minutes" — the whole point of
      // an announcement is that it is the one thing you do not want muted
      // along with everything else.
      await Notifications.setNotificationChannelAsync('announcements', {
        name: 'Guild announcements',
        ...channel,
      });
      // Step-goal progress pushes are disabled. Keep the channel silent so
      // any leftover "Halfway there" / "Good work" alerts stay out of the tray.
      await Notifications.setNotificationChannelAsync('health', {
        name: 'Step goal progress',
        importance: Notifications.AndroidImportance.NONE,
        showBadge: false,
      });
    }

    // WhatsApp-style shade actions: Mark as read · Mute · Reply.
    // MARK_READ first — some Android OEMs hide sibling actions when a
    // text-input (Reply) action appears first, so keep it last.
    // categoryId on every chat push (chat.service.ts) must match this id.
    await Notifications.setNotificationCategoryAsync(CHAT_REPLY_CATEGORY, [
      {
        identifier: CHAT_MARK_READ_ACTION,
        buttonTitle: 'Mark as read',
        options: {
          opensAppToForeground: false,
          isAuthenticationRequired: false,
        },
      },
      {
        identifier: CHAT_MUTE_ACTION,
        buttonTitle: 'Mute',
        options: {
          opensAppToForeground: false,
          isAuthenticationRequired: false,
        },
      },
      {
        identifier: CHAT_REPLY_ACTION,
        buttonTitle: 'Reply',
        textInput: {
          submitButtonTitle: 'Send',
          placeholder: 'Message…',
        },
        options: {
          opensAppToForeground: false,
          isAuthenticationRequired: false,
        },
      },
    ]);
    attachReplyListener(Notifications);
    attachDeliveryListener(Notifications);
    // Register background task so iOS can POST /chat/delivered even when
    // the app is killed (content-available push wakes it).
    registerBackgroundChatDeliveryTask();

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== 'granted') return;

    const projectId = Constants.expoConfig?.extra?.eas?.projectId as
      | string
      | undefined;
    const tokenResponse = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined,
    );

    await usersApi.setPushToken(
      tokenResponse.data,
      Platform.OS === 'ios' || Platform.OS === 'android'
        ? Platform.OS
        : undefined,
    );
    ensureAppStateReregister();
  } catch (err) {
    console.warn('Push notification registration skipped:', err);
  }
}

/**
 * Best-effort: remove this device's Expo token from the signed-in user before
 * logout. Must run while the JWT is still valid. Failures never block logout.
 */
export async function unregisterPushTokenFromBackend() {
  if (Platform.OS === 'web') return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Notifications = require('expo-notifications') as typeof import('expo-notifications');
    const projectId = Constants.expoConfig?.extra?.eas?.projectId as
      | string
      | undefined;
    const tokenResponse = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined,
    );
    await usersApi.clearPushToken(tokenResponse.data);
  } catch (err) {
    console.warn('Push notification unregister skipped:', err);
  }
}

/** Old Android (MIUI etc.) often drops FCM until the app is foregrounded again. */
function ensureAppStateReregister() {
  if (appStateListenerAttached || Platform.OS === 'web') return;
  appStateListenerAttached = true;
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void registerPushTokenWithBackend();
  });
}

/**
 * When a push arrives while the app is foregrounded (or woken to foreground
 * by the OS), immediately POST /chat/delivered so the sender's double grey
 * tick updates without the recipient opening the channel.
 */
function attachDeliveryListener(
  Notifications: typeof import('expo-notifications'),
) {
  if (deliveryListenerAttached) return;
  deliveryListenerAttached = true;
  Notifications.addNotificationReceivedListener((notification) => {
    const data = unwrapPushData(
      notification.request.content.data as Record<string, unknown> | undefined,
    ) as
      | {
          channelKey?: string;
          type?: string;
          preview?: unknown;
          message?: unknown;
          unreadCount?: unknown;
        }
      | undefined;
    const isChatPush =
      data?.type === 'chat_unread' ||
      data?.type === 'chat_mention' ||
      !!data?.channelKey;
    if (!isChatPush) return;
    const channelKey =
      typeof data?.channelKey === 'string' ? data.channelKey : 'org';
    const content = notification.request.content;
    warmInboxPreviewFromPush({
      channelKey,
      preview:
        typeof content.body === 'string' && content.body.trim()
          ? content.body
          : typeof data?.preview === 'string'
            ? data.preview
            : typeof data?.message === 'string'
              ? data.message
              : null,
      unreadCount:
        typeof data?.unreadCount === 'number' ? data.unreadCount : null,
    });
    // Fire-and-forget — delivery tick is best-effort, never block anything.
    void chatApi
      .markChatDelivered(channelKey)
      .catch(() => undefined);
    // Warm this thread so a subsequent tap paints the new message from cache.
    void prefetchChannelHistory(channelKey).catch(() => undefined);
  });
}

function attachReplyListener(
  Notifications: typeof import('expo-notifications'),
) {
  if (replyListenerAttached) return;
  replyListenerAttached = true;
  Notifications.addNotificationResponseReceivedListener((response) => {
    const actionId = response.actionIdentifier;
    const data = unwrapPushData(
      response.notification.request.content.data as
        | Record<string, unknown>
        | undefined,
    );
    const channelKey =
      typeof data?.channelKey === 'string' ? data.channelKey : null;
    if (!channelKey) return;

    // With opensAppToForeground: false, the OS shows its own "sending…" spinner
    // on the action chip (and, for Reply, a RemoteInput progress state) until
    // this app tells it the action is done — there's no app UI to update
    // instead. Without an explicit dismiss here, the notification just sat
    // there with its spinner running forever, whether the request actually
    // succeeded or failed, with no way for the user to tell which.
    const identifier = response.notification.request.identifier;
    const settle = () =>
      void Notifications.dismissNotificationAsync(identifier).catch(() => undefined);

    if (actionId === CHAT_MARK_READ_ACTION) {
      void chatApi
        .markChatRead(channelKey)
        .catch((err) => console.warn('Notification mark-as-read failed:', err))
        .finally(() => {
          // Dismiss all tray notifications for the same channel — the user
          // has seen them, no point leaving stale banners around.
          void Notifications.getPresentedNotificationsAsync()
            .then((presented) => {
              const toRemove = presented.filter((n) => {
                const d = unwrapPushData(
                  n.request.content.data as Record<string, unknown> | undefined,
                );
                return d?.channelKey === channelKey;
              });
              return Promise.all(
                toRemove.map((n) =>
                  Notifications.dismissNotificationAsync(
                    n.request.identifier,
                  ).catch(() => undefined),
                ),
              );
            })
            .catch(() => undefined)
            .finally(() => {
              // Update badge count best-effort — don't block on it.
              void chatApi
                .getUnreadSummary()
                .then((s) =>
                  Notifications.setBadgeCountAsync(s.totalUnread ?? 0),
                )
                .catch(() => Notifications.setBadgeCountAsync(0).catch(() => undefined));
              settle();
            });
        });
      return;
    }

    if (actionId === CHAT_MUTE_ACTION) {
      void chatApi
        .setChannelMuted(channelKey, true)
        .catch((err) => console.warn('Notification mute failed:', err))
        .finally(settle);
      return;
    }

    if (actionId !== CHAT_REPLY_ACTION) return;
    const userText =
      // expo-notifications types this as `userText` on the response.
      (response as { userText?: string }).userText?.trim() || '';
    if (!userText) return;
    void chatApi
      .sendChatMessage({ channelKey, text: userText })
      .catch((err) => console.warn('Notification reply failed:', err))
      .finally(settle);
  });
}
