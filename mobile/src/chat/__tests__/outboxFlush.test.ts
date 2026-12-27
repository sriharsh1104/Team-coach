jest.mock('../../api/chat', () => ({
  getChatEncryption: jest.fn().mockResolvedValue({ enabled: false }),
  sendChatMessage: jest.fn().mockResolvedValue({ ok: true, id: 'srv-1' }),
  uploadChatMedia: jest.fn(),
}));

jest.mock('../../crypto/chatE2ee', () => ({
  encryptChatText: jest.fn(),
  ensureChatKeyPair: jest.fn(),
  fetchPeerPublicKey: jest.fn(),
  getCachedChatEncryptionState: jest.fn(() => null),
  setCachedChatEncryptionState: jest.fn(),
  setCachedLastPreview: jest.fn(),
  setCachedPlainText: jest.fn(),
}));

const mockRows: Array<Record<string, unknown>> = [];

jest.mock('../localDb', () => ({
  listOutbox: jest.fn(async () => mockRows),
  removeOutbox: jest.fn(async (clientId: string) => {
    const idx = mockRows.findIndex((r) => r.clientId === clientId);
    if (idx >= 0) mockRows.splice(idx, 1);
  }),
  bumpOutboxAttempt: jest.fn(async () => undefined),
}));

import { sendChatMessage } from '../../api/chat';
import { flushOutbox, pendingMessagesFromOutbox } from '../outboxFlush';
import { resetNetworkStatus } from '../../net/networkStatus';

describe('outboxFlush', () => {
  beforeEach(() => {
    mockRows.length = 0;
    jest.clearAllMocks();
    resetNetworkStatus();
  });

  it('sends queued text and drops the outbox row', async () => {
    mockRows.push({
      id: 'pending:1',
      channelKey: 'org',
      clientId: 'pending:1',
      text: 'hello',
      mediaUri: null,
      mediaType: null,
      mediaFileName: null,
      replyToId: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      attempts: 1,
      lastError: 'offline',
    });

    await expect(flushOutbox()).resolves.toBe(1);
    expect(sendChatMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        channelKey: 'org',
        text: 'hello',
        clientId: 'pending:1',
      }),
    );
    expect(mockRows).toHaveLength(0);
  });

  it('rebuilds pending bubbles from the outbox', () => {
    const pending = pendingMessagesFromOutbox(
      [
        {
          id: 'pending:2',
          channelKey: 'dm:a:b',
          clientId: 'pending:2',
          text: 'queued',
          mediaUri: null,
          mediaType: null,
          mediaFileName: null,
          replyToId: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          attempts: 0,
          lastError: null,
        },
      ],
      { id: 'me', name: 'Me' },
    );
    expect(pending[0]).toMatchObject({
      id: 'pending:2',
      text: 'queued',
      senderId: 'me',
      sendPending: true,
    });
  });
});
