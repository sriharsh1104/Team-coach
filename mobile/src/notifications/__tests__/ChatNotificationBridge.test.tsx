import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import { ChatNotificationBridge, startChatPushCapture } from '../ChatNotificationBridge';
import { subscribeOpenChat } from '../openChatChannel';

const mockNavigate = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));

jest.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ org: { id: 'org-1' } }),
}));

jest.mock('../../chat/prefetchChatHistories', () => ({
  prefetchChannelHistory: jest.fn().mockResolvedValue(undefined),
}));

const listeners: Array<(response: unknown) => void> = [];

jest.mock('expo-notifications', () => ({
  DEFAULT_ACTION_IDENTIFIER: 'DEFAULT',
  getLastNotificationResponseAsync: jest.fn().mockResolvedValue({
    actionIdentifier: 'DEFAULT',
    notification: {
      request: {
        identifier: 'n-1',
        content: {
          data: {
            type: 'chat_unread',
            channelKey: 'dm:a:b',
            senderName: 'Rhea',
            senderId: 'user-2',
          },
        },
      },
    },
  }),
  addNotificationResponseReceivedListener: jest.fn((cb) => {
    listeners.push(cb);
    return { remove: jest.fn() };
  }),
  clearLastNotificationResponseAsync: jest.fn().mockResolvedValue(undefined),
}));

describe('chat notification open', () => {
  it('queues the tapped channel immediately and jumps to the chat home tab', async () => {
    const opened: string[] = [];
    const unsub = subscribeOpenChat((req) => opened.push(req.channelKey));

    startChatPushCapture();
    render(<ChatNotificationBridge />);

    await waitFor(() => expect(opened).toContain('dm:a:b'));
    expect(mockNavigate).toHaveBeenCalledWith('OrgHome', { screen: 'Home' });
    unsub();
  });
});
