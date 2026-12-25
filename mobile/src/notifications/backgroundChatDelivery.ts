/**
 * Background push delivery ACK task.
 *
 * iOS fires this when the backend sends a push with `_contentAvailable: true`
 * alongside the alert (APNs content-available = 1). The OS wakes the app in
 * the background so we can POST /chat/delivered without the user opening it —
 * this is what makes the sender's double grey tick appear promptly even when
 * the recipient's app is killed.
 *
 * Android: expo-task-manager's background notification task also covers the
 * "app backgrounded" case; Doze-mode devices with high-priority FCM (which
 * the backend already requests via priority: 'high') wake and run this.
 *
 * IMPORTANT: This file must be imported in mobile/index.ts BEFORE
 * registerRootComponent so TaskManager.defineTask runs at process start
 * (required by Expo's task manager).
 */

import { AppState, Platform } from 'react-native';
import * as TaskManager from 'expo-task-manager';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { getToken } from '../storage/tokenStorage';
import { unwrapPushData } from './unwrapPushData';

export const BACKGROUND_CHAT_DELIVERY_TASK = 'BACKGROUND_CHAT_DELIVERY';

/** Resolve the API base URL the same way the axios client does, but without
 *  importing the whole client (which may not be safe in a headless JS context). */
function resolveApiBase(): string {
  return (
    (Constants.expoConfig?.extra?.apiBaseUrl as string | undefined) ??
    'http://localhost:3000'
  );
}

/** Extract channelKey from the various payload shapes Expo / APNs / FCM produce. */
function extractChannelKey(
  taskData: TaskManager.TaskManagerTaskBody['data'],
): string | null {
  if (!taskData || typeof taskData !== 'object') return null;
  const d = taskData as Record<string, unknown>;

  // Shape 1: { notification: { request: { content: { data: { channelKey } } } } }
  const notif = d['notification'] as
    | { request?: { content?: { data?: Record<string, unknown> } } }
    | undefined;
  const notifData = unwrapPushData(
    notif?.request?.content?.data as Record<string, unknown> | undefined,
  );
  if (typeof notifData?.['channelKey'] === 'string') {
    return notifData['channelKey'] as string;
  }

  // Shape 2: { data: { channelKey } } (Expo bare data push)
  const inner = unwrapPushData(
    d['data'] as Record<string, unknown> | undefined,
  );
  if (typeof inner?.['channelKey'] === 'string') return inner['channelKey'];

  // Shape 3: top-level channelKey
  if (typeof d['channelKey'] === 'string') return d['channelKey'];

  // Shape 4: { body: { channelKey } } (some Android wrappers)
  const body = d['body'] as Record<string, unknown> | undefined;
  if (typeof body?.['channelKey'] === 'string') return body['channelKey'];

  return null;
}

/** True when the push type or presence of a channelKey indicates a chat message. */
function isChatPush(
  taskData: TaskManager.TaskManagerTaskBody['data'],
): boolean {
  if (!taskData || typeof taskData !== 'object') return false;
  const d = taskData as Record<string, unknown>;

  const type =
    (d['type'] as string | undefined) ??
    ((d['data'] as Record<string, unknown> | undefined)?.['type'] as
      | string
      | undefined) ??
    ((d['notification'] as Record<string, unknown> | undefined)?.[
      'request'
    ] as Record<string, unknown> | undefined)?.['content'] as
      | Record<string, unknown>
      | undefined;

  if (type === 'chat_unread' || type === 'chat_mention') return true;
  // If we can find a channelKey, treat it as a chat push.
  return extractChannelKey(taskData) !== null;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** Visible title/body for a chat push, including Expo's wrapped data-only shape. */
export function chatPushPreview(
  taskData: TaskManager.TaskManagerTaskBody['data'],
): { title: string; body: string; data: Record<string, unknown> } | null {
  if (!taskData || typeof taskData !== 'object') return null;
  const root = taskData as Record<string, unknown>;
  const notif = asRecord(root['notification']);
  const request = asRecord(notif?.['request']);
  const content = asRecord(request?.['content']);
  const remote = asRecord(notif?.['remoteMessage']) ?? asRecord(asRecord(request?.['trigger'])?.['remoteMessage']);
  const remoteData = unwrapPushData(asRecord(remote?.['data']));
  const contentData = unwrapPushData(asRecord(content?.['data']));
  const inner = unwrapPushData(asRecord(root['data']));
  const data = contentData ?? remoteData ?? inner ?? unwrapPushData(root) ?? {};

  const title =
    (typeof content?.['title'] === 'string' && content['title'].trim()) ||
    (typeof data['title'] === 'string' && data['title'].trim()) ||
    (typeof data['senderName'] === 'string' && data['senderName'].trim()) ||
    '';
  const body =
    (typeof content?.['body'] === 'string' && content['body'].trim()) ||
    (typeof data['message'] === 'string' && data['message'].trim()) ||
    (typeof data['preview'] === 'string' && data['preview'].trim()) ||
    '';
  if (!title && !body) return null;
  return {
    title: title || 'Sacred Team Coach',
    body: body || 'New message',
    data,
  };
}

function isDataOnlyPush(
  taskData: TaskManager.TaskManagerTaskBody['data'],
): boolean {
  if (!taskData || typeof taskData !== 'object') return false;
  const root = taskData as Record<string, unknown>;
  const notif = asRecord(root['notification']);
  const request = asRecord(notif?.['request']);
  const content = asRecord(request?.['content']);
  const remote =
    asRecord(notif?.['remoteMessage']) ??
    asRecord(asRecord(request?.['trigger'])?.['remoteMessage']) ??
    asRecord(root['remoteMessage']);
  if (remote && remote['notification'] == null) return true;
  const title = typeof content?.['title'] === 'string' ? content['title'].trim() : '';
  const body = typeof content?.['body'] === 'string' ? content['body'].trim() : '';
  return !title && !body;
}

function presentedChannelKey(
  notification: Notifications.Notification,
): string | null {
  const data = unwrapPushData(
    notification.request.content.data as Record<string, unknown> | undefined,
  );
  return typeof data?.channelKey === 'string' ? data.channelKey : null;
}

function presentedHasChatActions(
  notification: Notifications.Notification,
): boolean {
  // categoryId inside the push data is not proof the tray entry actually
  // grew Reply / Mark as read / Mute. Only the built notification's
  // categoryIdentifier means those buttons were attached.
  const categoryIdentifier = (
    notification.request.content as { categoryIdentifier?: string | null }
  ).categoryIdentifier;
  return categoryIdentifier === 'chat_reply';
}

async function dismissOtherChannelNotifications(
  channelKey: string,
  keepIdentifier: string,
): Promise<void> {
  const presented = await Notifications.getPresentedNotificationsAsync();
  await Promise.all(
    presented
      .filter((notification) => {
        if (notification.request.identifier === keepIdentifier) return false;
        return presentedChannelKey(notification) === channelKey;
      })
      .map((notification) =>
        Notifications.dismissNotificationAsync(
          notification.request.identifier,
        ).catch(() => undefined),
      ),
  );
}

/** Show a data-only chat push with Reply / Mark as read / Mute attached. */
export async function presentChatPushIfNeeded(
  taskData: TaskManager.TaskManagerTaskBody['data'],
): Promise<void> {
  if (!isChatPush(taskData) || !isDataOnlyPush(taskData)) return;
  // Foreground delivery already updates the open thread over the socket.
  if (AppState.currentState === 'active') return;
  const preview = chatPushPreview(taskData);
  if (!preview) return;
  const channelKey =
    typeof preview.data.channelKey === 'string' ? preview.data.channelKey : 'org';
  const identifier = `chat-push:${channelKey}`;

  // Native presentation can finish a beat after this task starts. If that
  // tray entry already has the shade actions, leave it alone.
  await new Promise((resolve) => setTimeout(resolve, 350));
  const presented = await Notifications.getPresentedNotificationsAsync().catch(
    () => [],
  );
  const nativeWithActions = presented.find((notification) => {
    if (notification.request.identifier === identifier) return false;
    if (presentedChannelKey(notification) !== channelKey) return false;
    const body =
      typeof notification.request.content.body === 'string'
        ? notification.request.content.body.trim()
        : '';
    return !!body && presentedHasChatActions(notification);
  });
  if (nativeWithActions) {
    await dismissOtherChannelNotifications(
      channelKey,
      nativeWithActions.request.identifier,
    );
    return;
  }

  await Notifications.scheduleNotificationAsync({
    identifier,
    content: {
      title: preview.title,
      body: preview.body,
      data: preview.data,
      sound: 'default',
      categoryIdentifier: 'chat_reply',
      ...(Platform.OS === 'android' ? { channelId: 'chat' } : null),
    },
    trigger: null,
  });
  await dismissOtherChannelNotifications(channelKey, identifier);
}

TaskManager.defineTask(
  BACKGROUND_CHAT_DELIVERY_TASK,
  async ({ data, error }: TaskManager.TaskManagerTaskBody) => {
    if (error) {
      console.warn('[bgDelivery] task error:', error);
      return;
    }
    try {
      if (!isChatPush(data)) return;
      await presentChatPushIfNeeded(data).catch((err) => {
        console.warn('[bgDelivery] present chat push failed:', err);
      });
      const channelKey = extractChannelKey(data) ?? 'org';
      const token = await getToken();
      if (!token) return;

      const apiBase = resolveApiBase();
      // Use fetch directly — axios interceptors may not be safe in a headless
      // task context (no React Native bridge guarantees in background).
      await fetch(`${apiBase}/chat/delivered`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ channelKey }),
      });
      // Pull the new messages into SQLite while the app is still in the
      // background so opening the thread later paints them immediately
      // instead of waiting on HTTP after the chat is already on screen.
      const historyRes = await fetch(
        `${apiBase}/chat/messages?channelKey=${encodeURIComponent(channelKey)}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (historyRes.ok) {
        const rows = (await historyRes.json()) as Array<Record<string, unknown>>;
        if (Array.isArray(rows) && rows.length) {
          const { upsertLocalMessages } = await import('../chat/localDb');
          await upsertLocalMessages('', channelKey, rows);
        }
      }
    } catch (err) {
      // Soft-fail — a missed delivery tick is never fatal.
      console.warn('[bgDelivery] POST /chat/delivered failed:', err);
    }
  },
);

/**
 * Register the background task with expo-notifications.
 * Must be called after doRegister() sets up the category, inside doRegister.
 */
export function registerBackgroundChatDeliveryTask(): void {
  Notifications.registerTaskAsync(BACKGROUND_CHAT_DELIVERY_TASK).catch(
    (err: unknown) => {
      // Best-effort — may throw if the task wasn't defined yet or if the
      // platform doesn't support background tasks.
      console.warn('[bgDelivery] registerTaskAsync failed:', err);
    },
  );
}
