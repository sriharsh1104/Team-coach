jest.mock('expo-task-manager', () => ({
  defineTask: jest.fn(),
}));

jest.mock('expo-notifications', () => ({
  scheduleNotificationAsync: jest.fn().mockResolvedValue('id'),
  registerTaskAsync: jest.fn().mockResolvedValue(undefined),
  getPresentedNotificationsAsync: jest.fn().mockResolvedValue([]),
  dismissNotificationAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('expo-constants', () => ({
  expoConfig: { extra: { apiBaseUrl: 'http://localhost:3000' } },
}));

jest.mock('../../storage/tokenStorage', () => ({
  getToken: jest.fn().mockResolvedValue('token'),
}));

import { AppState } from 'react-native';
import * as Notifications from 'expo-notifications';
import {
  chatPushPreview,
  presentChatPushIfNeeded,
} from '../backgroundChatDelivery';

const dataOnlyChatPush = {
  notification: {
    request: {
      trigger: {
        remoteMessage: { notification: null },
      },
      content: {
        title: '',
        body: '',
        data: {
          title: '',
          message: '',
          body: JSON.stringify({
            type: 'chat_unread',
            channelKey: 'dm:a:b',
            senderName: 'Rhea',
            title: 'Rhea',
            message: 'gg',
            preview: 'gg',
            categoryId: 'chat_reply',
          }),
        },
      },
    },
  },
};

describe('chatPushPreview', () => {
  it('reads sender and message from Expo wrapped data-only payloads', () => {
    expect(
      chatPushPreview({
        data: {
          title: '',
          message: '',
          body: JSON.stringify({
            type: 'chat_unread',
            channelKey: 'dm:a:b',
            senderName: 'Rhea',
            title: 'Rhea',
            message: 'gg',
            preview: 'gg',
          }),
        },
      }),
    ).toMatchObject({
      title: 'Rhea',
      body: 'gg',
      data: { channelKey: 'dm:a:b' },
    });
  });

  it('reads sender and message from a displayed notification content', () => {
    expect(
      chatPushPreview({
        notification: {
          request: {
            content: {
              title: 'Rhea',
              body: 'gg',
              data: { type: 'chat_unread', channelKey: 'dm:a:b' },
            },
          },
        },
      }),
    ).toMatchObject({ title: 'Rhea', body: 'gg' });
  });
});

describe('presentChatPushIfNeeded', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    Object.defineProperty(AppState, 'currentState', {
      configurable: true,
      value: 'background',
    });
    (Notifications.getPresentedNotificationsAsync as jest.Mock).mockResolvedValue(
      [],
    );
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('presents a data-only chat push with Reply actions', async () => {
    const pending = presentChatPushIfNeeded(dataOnlyChatPush);
    await jest.advanceTimersByTimeAsync(350);
    await pending;
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        identifier: 'chat-push:dm:a:b',
        content: expect.objectContaining({
          title: 'Rhea',
          body: 'gg',
          categoryIdentifier: 'chat_reply',
        }),
      }),
    );
  });

  it('leaves a native tray notification that already has shade actions', async () => {
    (Notifications.getPresentedNotificationsAsync as jest.Mock).mockResolvedValue([
      {
        request: {
          identifier: 'native-1',
          content: {
            title: 'Rhea',
            body: 'gg',
            categoryIdentifier: 'chat_reply',
            data: { channelKey: 'dm:a:b', type: 'chat_unread' },
          },
        },
      },
    ]);
    const pending = presentChatPushIfNeeded(dataOnlyChatPush);
    await jest.advanceTimersByTimeAsync(350);
    await pending;
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('does not present a second banner while the app is open', async () => {
    Object.defineProperty(AppState, 'currentState', {
      configurable: true,
      value: 'active',
    });
    await presentChatPushIfNeeded(dataOnlyChatPush);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });
});
