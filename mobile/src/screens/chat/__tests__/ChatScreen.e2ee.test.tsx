import React from 'react';
import * as SecureStore from 'expo-secure-store';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ChatScreen } from '../ChatScreen';
import { RecordingProvider } from '../../../recording/RecordingContext';
import * as chatApi from '../../../api/chat';
import { useAuth } from '../../../auth/AuthContext';
import { TOKEN_STORAGE_KEY } from '../../../api/client';
import { cacheClearAll } from '../../../api/queryCache';

jest.mock('../../../api/chat');
jest.mock('../../../auth/AuthContext');
jest.mock('../../../crypto/chatE2ee', () => ({
  ensureChatKeyPair: jest.fn().mockResolvedValue({
    publicKey: 'mine',
    secretKey: new Uint8Array(32),
  }),
  fetchPeerPublicKey: jest.fn().mockResolvedValue('peer-key'),
  isEncryptedPayload: (text: string | null | undefined) =>
    !!text && text.startsWith('e2e.v1.'),
  revealChatText: jest.fn(async (text: string) =>
    text === 'e2e.v1.own' ? 'Yes bhej diya' : 'peer says hi',
  ),
  encryptChatText: jest.fn(async (plain: string) => `e2e.v1.${plain}`),
}));

const mockedChatApi = chatApi as jest.Mocked<typeof chatApi>;
const mockedUseAuth = useAuth as jest.Mock;

function createFakeSocket() {
  const handlers: Record<string, Array<(...args: any[]) => void>> = {};
  const socket = {
    connected: true,
    on: jest.fn((event: string, cb: (...args: any[]) => void) => {
      (handlers[event] ??= []).push(cb);
    }),
    once: jest.fn(),
    off: jest.fn(),
    connect: jest.fn(),
    emit: jest.fn(),
    timeout: jest.fn(() => ({
      emit: (
        event: string,
        payload: unknown,
        ack?: (err: unknown, res?: unknown) => void,
      ) => {
        socket.emit(event, payload);
        ack?.(null, { ok: true, id: 'srv-own' });
      },
    })),
    disconnect: jest.fn(),
    trigger: (event: string, ...args: any[]) => {
      act(() => {
        (handlers[event] ?? []).forEach((cb) => cb(...args));
      });
    },
  };
  return socket;
}

beforeEach(() => {
  jest.clearAllMocks();
  void cacheClearAll();
  mockedUseAuth.mockReturnValue({
    user: { id: 'user-1', email: 'me@example.com', name: 'Me', avatarUrl: null },
  });
  mockedChatApi.getChatHistory.mockResolvedValue([
    {
      id: 'm-own',
      channelKey: 'dm:user-1:user-2',
      senderId: 'user-1',
      senderName: 'Me',
      text: 'e2e.v1.own',
      encrypted: true,
      createdAt: '2026-01-01T00:01:00.000Z',
    },
    {
      id: 'm-peer',
      channelKey: 'dm:user-1:user-2',
      senderId: 'user-2',
      senderName: 'Love',
      text: 'e2e.v1.peer',
      encrypted: true,
      createdAt: '2026-01-01T00:02:00.000Z',
    },
  ] as any);
  mockedChatApi.getChatEncryption = jest.fn().mockResolvedValue({
    enabled: true,
    peerPublicKey: 'peer-key',
  });
  mockedChatApi.isChatSocketConnected = jest.fn(() => false);
  mockedChatApi.getChatChannels = jest.fn().mockResolvedValue({
    channels: [],
    teammates: [],
    mentionables: [],
    rosterMentionables: [],
    guildMentionables: [],
    totalUnread: 0,
  });
  mockedChatApi.listPinnedMessages = jest.fn().mockResolvedValue([]);
  mockedChatApi.markChatRead = jest.fn().mockResolvedValue({ unreadCount: 0 });
  mockedChatApi.getReadReceipts = jest.fn().mockResolvedValue([]);
  mockedChatApi.getDeliveryReceipts = jest.fn().mockResolvedValue([]);
  mockedChatApi.searchChatMessages = jest.fn().mockResolvedValue([]);
  mockedChatApi.resolveChatMediaUrl = jest.fn(() => null) as any;
  mockedChatApi.connectChatSocket.mockReturnValue(createFakeSocket() as any);
});

describe('ChatScreen encryption', () => {
  it('shows decrypted plaintext for the sender’s own encrypted DM', async () => {
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, 'token-123');
    render(
      <RecordingProvider>
        <ChatScreen channelKey="dm:user-1:user-2" />
      </RecordingProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Yes bhej diya')).toBeTruthy();
    });
    expect(screen.getByText('peer says hi')).toBeTruthy();
    expect(screen.queryByText('Encrypted message')).toBeNull();
    expect(screen.getByText('Lock on · messages are encrypted')).toBeTruthy();
  });

  it('keeps the sender’s own plaintext after the encrypted echo arrives', async () => {
    mockedChatApi.getChatHistory.mockResolvedValue([]);
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, 'token-123');
    const fakeSocket = createFakeSocket();
    mockedChatApi.connectChatSocket.mockReturnValue(fakeSocket as any);
    render(
      <RecordingProvider>
        <ChatScreen channelKey="dm:user-1:user-2" />
      </RecordingProvider>,
    );

    await waitFor(() =>
      expect(mockedChatApi.connectChatSocket).toHaveBeenCalled(),
    );
    fakeSocket.trigger('connect');
    await waitFor(() =>
      expect(screen.getByText('Lock on · messages are encrypted')).toBeTruthy(),
    );

    fireEvent.changeText(screen.getByPlaceholderText('Message'), 'Yes bhej diya');
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Send'));
    });

    await waitFor(() =>
      expect(fakeSocket.emit).toHaveBeenCalledWith(
        'message:send',
        expect.objectContaining({
          text: 'e2e.v1.Yes bhej diya',
          encrypted: true,
        }),
      ),
    );
    expect(screen.getByText('Yes bhej diya')).toBeTruthy();

    const sent = fakeSocket.emit.mock.calls.find(
      (call) => call[0] === 'message:send',
    )?.[1] as { clientId: string };
    fakeSocket.trigger('message:new', {
      id: 'srv-own',
      channelKey: 'dm:user-1:user-2',
      senderId: 'user-1',
      senderName: 'Me',
      text: 'e2e.v1.Yes bhej diya',
      encrypted: true,
      clientId: sent.clientId,
      createdAt: '2026-01-01T00:03:00.000Z',
    });

    await waitFor(() => {
      expect(screen.getByText('Yes bhej diya')).toBeTruthy();
    });
    expect(screen.queryByText('Encrypted message')).toBeNull();
  });
});
