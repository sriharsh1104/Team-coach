jest.mock('expo-task-manager', () => ({
  defineTask: jest.fn(),
}));

jest.mock('expo-notifications', () => ({
  scheduleNotificationAsync: jest.fn().mockResolvedValue('id'),
  registerTaskAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('expo-constants', () => ({
  expoConfig: { extra: { apiBaseUrl: 'http://localhost:3000' } },
}));

jest.mock('../../storage/tokenStorage', () => ({
  getToken: jest.fn().mockResolvedValue('token'),
}));

import { chatPushPreview } from '../backgroundChatDelivery';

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
