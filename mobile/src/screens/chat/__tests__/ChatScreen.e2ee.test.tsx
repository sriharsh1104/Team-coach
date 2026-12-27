import React from 'react';
import * as SecureStore from 'expo-secure-store';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ChatScreen } from '../ChatScreen';
import { RecordingProvider } from '../../../recording/RecordingContext';
import * as chatApi from '../../../api/chat';
import { useAuth } from '../../../auth/AuthContext';
import { TOKEN_STORAGE_KEY } from '../../../api/client';
import { cacheClearAll } from '../../../api/queryCache';
import { resetNetworkStatus, startNetworkWatch } from '../../../net/networkStatus';
import { emitToast } from '../../../ui/toastBus';
import NetInfo from '@react-native-community/netinfo';

jest.mock('../../../ui/toastBus', () => ({
  emitToast: jest.fn(),
}));

jest.mock('../../../api/chat');
jest.mock('../../../auth/AuthContext');
const mockPlainStore = new Map<string, Record<string, string>>();
const mockE2eeStore = new Map<
  string,
  { enabled: boolean; peerPublicKey: string | null; lastPreview?: string | null; lastPreviewAt?: string | null }
>();

jest.mock('../../../crypto/chatE2ee', () => ({
  ensureChatKeyPair: jest.fn().mockResolvedValue({
    publicKey: 'mine',
    secretKey: new Uint8Array(32),
  }),
  preloadChatKeyPair: jest.fn().mockResolvedValue({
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
  getCachedChatEncryptionState: jest.fn(
    (channelKey: string) => mockE2eeStore.get(channelKey) ?? null,
  ),
  setCachedChatEncryptionState: jest.fn(
    (
      channelKey: string,
      state: { enabled?: boolean; peerPublicKey?: string | null; lastPreview?: string | null; lastPreviewAt?: string | null },
    ) => {
      const prev = mockE2eeStore.get(channelKey);
      mockE2eeStore.set(channelKey, {
        enabled: state.enabled ?? prev?.enabled ?? true,
        peerPublicKey:
          state.peerPublicKey !== undefined
            ? state.peerPublicKey
            : (prev?.peerPublicKey ?? null),
        lastPreview:
          state.lastPreview !== undefined
            ? state.lastPreview
            : (prev?.lastPreview ?? null),
        lastPreviewAt:
          state.lastPreviewAt !== undefined
            ? state.lastPreviewAt
            : (prev?.lastPreviewAt ?? null),
      });
    },
  ),
  getCachedPlainMap: jest.fn(
    (channelKey: string) => mockPlainStore.get(channelKey) ?? {},
  ),
  setCachedPlainEntries: jest.fn(
    (channelKey: string, entries: Record<string, string>) => {
      const prev = mockPlainStore.get(channelKey) ?? {};
      mockPlainStore.set(channelKey, { ...prev, ...entries });
    },
  ),
  setCachedPlainText: jest.fn(
    (channelKey: string, messageId: string, plain: string) => {
      if (!plain || plain.startsWith('e2e.v1.')) return;
      const prev = mockPlainStore.get(channelKey) ?? {};
      mockPlainStore.set(channelKey, { ...prev, [messageId]: plain });
    },
  ),
  setCachedLastPreview: jest.fn(),
  getCachedLastPreview: jest.fn(() => null),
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
  mockPlainStore.clear();
  mockE2eeStore.clear();
  resetNetworkStatus();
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
    expect(screen.getByText('End to end encryption')).toBeTruthy();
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
      expect(screen.getByText('End to end encryption')).toBeTruthy(),
    );

    fireEvent.changeText(screen.getByPlaceholderText('Message'), 'Yes bhej diya');
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Send'));
    });

    await waitFor(() =>
      expect(fakeSocket.emit).toHaveBeenCalledWith(
        'message:send',
        expect.objectContaining({
          text: 'Yes bhej diya',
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
      text: 'Yes bhej diya',
      encrypted: false,
      clientId: sent.clientId,
      createdAt: '2026-01-01T00:03:00.000Z',
    });

    await waitFor(() => {
      expect(screen.getByText('Yes bhej diya')).toBeTruthy();
    });
    expect(screen.queryByText('Encrypted message')).toBeNull();
  });

  it('never flashes "Encrypted message" while the peer key is still loading', async () => {
    let resolveEnc: (val: {
      channelKey: string;
      enabled: boolean;
      myPublicKey: string | null;
      peerPublicKey: string | null;
    }) => void = () => undefined;
    mockedChatApi.getChatEncryption = jest.fn(
      (_channelKey: string) =>
        new Promise((resolve) => {
          resolveEnc = resolve;
        }),
    );
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, 'token-123');
    render(
      <RecordingProvider>
        <ChatScreen channelKey="dm:user-1:user-2" />
      </RecordingProvider>,
    );

    await waitFor(() => {
      expect(mockedChatApi.getChatHistory).toHaveBeenCalled();
    });
    expect(screen.queryByText('Encrypted message')).toBeNull();

    resolveEnc({
      channelKey: 'dm:user-1:user-2',
      enabled: true,
      myPublicKey: 'mine',
      peerPublicKey: 'peer-key',
    });
    await waitFor(() => {
      expect(screen.getByText('Yes bhej diya')).toBeTruthy();
    });
    expect(screen.queryByText('Encrypted message')).toBeNull();
  });

  it('shows server-opened plaintext on a second device without a local key', async () => {
    mockedChatApi.getChatHistory.mockResolvedValue([
      {
        id: 'm-server',
        channelKey: 'dm:user-1:user-2',
        senderId: 'user-2',
        senderName: 'Love',
        text: 'donon phones pe same',
        encrypted: false,
        createdAt: '2026-01-01T00:04:00.000Z',
      },
    ] as any);
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, 'token-123');
    render(
      <RecordingProvider>
        <ChatScreen channelKey="dm:user-1:user-2" />
      </RecordingProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('donon phones pe same')).toBeTruthy();
    });
    expect(screen.queryByText('Encrypted message')).toBeNull();
    expect(screen.getByText('End to end encryption')).toBeTruthy();
  });

  it('shows cached plaintext even when offline and getChatEncryption fails', async () => {
    mockE2eeStore.set('dm:user-1:user-2', {
      enabled: true,
      peerPublicKey: 'peer-key',
    });
    mockPlainStore.set('dm:user-1:user-2', {
      'm-own': 'Yes bhej diya',
      'm-peer': 'peer says hi',
    });
    mockedChatApi.getChatEncryption = jest
      .fn()
      .mockRejectedValue(new Error('offline'));
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, 'token-123');
    render(
      <RecordingProvider>
        <ChatScreen channelKey="dm:user-1:user-2" />
      </RecordingProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Yes bhej diya')).toBeTruthy();
      expect(screen.getByText('peer says hi')).toBeTruthy();
    });
    expect(screen.queryByText('Encrypted message')).toBeNull();
  });

  it('queues an offline DM silently with a Pending clock icon and no error toast', async () => {
    const addEventListener = NetInfo.addEventListener as jest.Mock;
    const fetchNet = NetInfo.fetch as jest.Mock;
    addEventListener.mockReturnValue(jest.fn());
    fetchNet.mockResolvedValue({
      isConnected: false,
      isInternetReachable: false,
    });
    startNetworkWatch();
    const handler = addEventListener.mock.calls.at(-1)?.[0] as (s: {
      isConnected: boolean;
      isInternetReachable: boolean;
    }) => void;
    act(() => {
      handler?.({ isConnected: false, isInternetReachable: false });
    });

    mockedChatApi.getChatHistory.mockResolvedValue([]);
    await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, 'token-123');
    const fakeSocket = createFakeSocket();
    fakeSocket.connected = false;
    mockedChatApi.connectChatSocket.mockReturnValue(fakeSocket as any);
    render(
      <RecordingProvider>
        <ChatScreen channelKey="dm:user-1:user-2" />
      </RecordingProvider>,
    );

    fireEvent.changeText(screen.getByPlaceholderText('Message'), 'offline hi');
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Send'));
    });

    expect(await screen.findByText('offline hi')).toBeTruthy();
    expect(screen.getByLabelText('Pending')).toBeTruthy();
    expect(emitToast).not.toHaveBeenCalled();
    fetchNet.mockResolvedValue({
      isConnected: true,
      isInternetReachable: true,
    });
  });
});
