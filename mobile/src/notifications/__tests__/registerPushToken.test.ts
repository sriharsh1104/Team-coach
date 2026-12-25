jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
  requestPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
  getExpoPushTokenAsync: jest.fn().mockResolvedValue({ data: 'fake-token' }),
  setNotificationHandler: jest.fn(),
  setNotificationCategoryAsync: jest.fn().mockResolvedValue(undefined),
  addNotificationResponseReceivedListener: jest.fn(),
  addNotificationReceivedListener: jest.fn(),
  dismissNotificationAsync: jest.fn().mockResolvedValue(undefined),
  getPresentedNotificationsAsync: jest.fn().mockResolvedValue([]),
  setBadgeCountAsync: jest.fn().mockResolvedValue(undefined),
  registerTaskAsync: jest.fn().mockResolvedValue(undefined),
  AndroidImportance: { MAX: 5 },
}));

/** Flushes the .catch().finally() microtask chain each action handler runs. */
function flushPromises() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

jest.mock('../../storage/tokenStorage', () => ({
  getToken: jest.fn(),
}));

jest.mock('../../api/users', () => ({
  setPushToken: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../api/chat', () => ({
  markChatRead: jest.fn().mockResolvedValue(undefined),
  markChatDelivered: jest.fn().mockResolvedValue(undefined),
  sendChatMessage: jest.fn().mockResolvedValue(undefined),
  setChannelMuted: jest.fn().mockResolvedValue(undefined),
  getUnreadSummary: jest.fn().mockResolvedValue({ totalUnread: 0 }),
  getChatHistory: jest.fn().mockResolvedValue([]),
  getChatChannels: jest.fn().mockResolvedValue({ channels: [] }),
  CHAT_HISTORY_PAGE_SIZE: 50,
}));

jest.mock('../../chat/prefetchChatHistories', () => ({
  prefetchChannelHistory: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../backgroundChatDelivery', () => ({
  registerBackgroundChatDeliveryTask: jest.fn(),
  BACKGROUND_CHAT_DELIVERY_TASK: 'BACKGROUND_CHAT_DELIVERY',
}));

import * as Notifications from 'expo-notifications';
import { getToken } from '../../storage/tokenStorage';
import * as usersApi from '../../api/users';
import * as chatApi from '../../api/chat';
import { registerPushTokenWithBackend } from '../registerPushToken';

describe('registerPushTokenWithBackend', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('skips registering the push token when there is no signed-in session', async () => {
    // This is the exact path an AppState foreground fires through after
    // logout — the listener in registerPushToken.ts outlives sign-out, so
    // without this guard it kept PATCHing the push token with no session
    // and surfaced an "Unauthorized" toast.
    (getToken as jest.Mock).mockResolvedValue(null);
    await registerPushTokenWithBackend();
    expect(usersApi.setPushToken).not.toHaveBeenCalled();
  });

  it('registers the push token normally when a session exists', async () => {
    (getToken as jest.Mock).mockResolvedValue('real-token');
    await registerPushTokenWithBackend();
    expect(usersApi.setPushToken).toHaveBeenCalledWith(
      'fake-token',
      expect.anything(),
    );
  });

  // The listener is attached once (module-level guard) the first time
  // registerPushTokenWithBackend() actually completes, so it's captured
  // here in beforeAll rather than re-derived per test — a later
  // registerPushTokenWithBackend() call in this same test file never calls
  // addNotificationResponseReceivedListener again, and the outer
  // beforeEach's clearAllMocks() would otherwise wipe the call record this
  // relies on before each `it` runs.
  describe('notification category + action handling', () => {
    let actionIds: string[];
    let listener: (response: unknown) => void;

    beforeAll(async () => {
      (getToken as jest.Mock).mockResolvedValue('real-token');
      await registerPushTokenWithBackend();
      const [, actions] = (
        Notifications.setNotificationCategoryAsync as jest.Mock
      ).mock.calls[0];
      actionIds = actions.map((a: { identifier: string }) => a.identifier);
      listener = (
        Notifications.addNotificationResponseReceivedListener as jest.Mock
      ).mock.calls[0][0];
    });

    it('registers Mark as read, Mute, Reply as notification actions (in that order)', () => {
      // MARK_READ first so Android OEMs don't hide it when Reply (textInput) leads.
      expect(actionIds).toEqual(['MARK_READ', 'MUTE', 'REPLY']);
    });

    it('marks the chat read without sending a message when Mark as read is tapped', async () => {
      // Simulate two stacked notifications for the same channel.
      (Notifications.getPresentedNotificationsAsync as jest.Mock).mockResolvedValueOnce([
        {
          request: {
            identifier: 'notif-1',
            content: { data: { channelKey: 'org' } },
          },
        },
        {
          request: {
            identifier: 'notif-stacked',
            content: { data: { channelKey: 'org' } },
          },
        },
        {
          // Different channel — should NOT be dismissed.
          request: {
            identifier: 'notif-other',
            content: { data: { channelKey: 'dm:a:b' } },
          },
        },
      ]);
      listener({
        actionIdentifier: 'MARK_READ',
        notification: {
          request: { identifier: 'notif-1', content: { data: { channelKey: 'org' } } },
        },
      });
      expect(chatApi.markChatRead).toHaveBeenCalledWith('org');
      expect(chatApi.sendChatMessage).not.toHaveBeenCalled();
      // With opensAppToForeground: false there's no app UI to show this
      // finished — the OS's own "sending…" spinner on the action only clears
      // once the notification is dismissed, so without this the action chip
      // (and, for Reply, the whole notification) looked stuck forever.
      // Multiple flushes needed for the nested promise chain.
      await flushPromises();
      await flushPromises();
      await flushPromises();
      // Both notifications for the matched channel should be dismissed.
      expect(Notifications.dismissNotificationAsync).toHaveBeenCalledWith('notif-1');
      expect(Notifications.dismissNotificationAsync).toHaveBeenCalledWith('notif-stacked');
      expect(Notifications.dismissNotificationAsync).not.toHaveBeenCalledWith('notif-other');
    });

    it('mutes the channel when Mute is tapped', async () => {
      listener({
        actionIdentifier: 'MUTE',
        notification: {
          request: {
            identifier: 'notif-2',
            content: { data: { channelKey: 'organization' } },
          },
        },
      });
      expect(chatApi.setChannelMuted).toHaveBeenCalledWith(
        'organization',
        true,
      );
      expect(chatApi.sendChatMessage).not.toHaveBeenCalled();
      await flushPromises();
      expect(Notifications.dismissNotificationAsync).toHaveBeenCalledWith('notif-2');
    });

    it('sends the typed reply when Reply is submitted', async () => {
      listener({
        actionIdentifier: 'REPLY',
        userText: 'On my way',
        notification: {
          request: { identifier: 'notif-3', content: { data: { channelKey: 'dm:a:b' } } },
        },
      });
      expect(chatApi.sendChatMessage).toHaveBeenCalledWith({
        channelKey: 'dm:a:b',
        text: 'On my way',
      });
      await flushPromises();
      expect(Notifications.dismissNotificationAsync).toHaveBeenCalledWith('notif-3');
    });

    it('still dismisses matching notifications when the mark-as-read API fails', async () => {
      (chatApi.markChatRead as jest.Mock).mockRejectedValueOnce(new Error('offline'));
      (Notifications.getPresentedNotificationsAsync as jest.Mock).mockResolvedValueOnce([
        {
          request: {
            identifier: 'notif-4',
            content: { data: { channelKey: 'org' } },
          },
        },
      ]);
      listener({
        actionIdentifier: 'MARK_READ',
        notification: {
          request: { identifier: 'notif-4', content: { data: { channelKey: 'org' } } },
        },
      });
      await flushPromises();
      await flushPromises();
      await flushPromises();
      expect(Notifications.dismissNotificationAsync).toHaveBeenCalledWith('notif-4');
    });

    it('does nothing when the channelKey is missing', () => {
      listener({
        actionIdentifier: 'MARK_READ',
        notification: { request: { content: { data: {} } } },
      });
      expect(chatApi.markChatRead).not.toHaveBeenCalled();
    });
  });
});
