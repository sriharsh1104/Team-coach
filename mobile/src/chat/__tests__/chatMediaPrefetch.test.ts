import {
  __resetChatMediaPrefetchForTests,
  prefetchChatMediaFromMessages,
} from '../chatMediaPrefetch';
import { ensureChatImageDownloaded } from '../chatImageDownload';
import type { ChatMessage } from '../../api/types';

jest.mock('../chatImageDownload', () => ({
  ensureChatImageDownloaded: jest.fn().mockResolvedValue('file://cached'),
  stableChatMediaCacheId: (uri: string) => uri.split('?')[0] ?? uri,
}));

jest.mock('../../api/chat', () => ({
  resolveChatMediaUrl: (url: string | null) =>
    url ? `http://localhost:3000${url}` : null,
}));

const mockedDownload = ensureChatImageDownloaded as jest.MockedFunction<
  typeof ensureChatImageDownloaded
>;

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'm1',
    channelKey: 'org',
    senderId: 'u2',
    senderName: 'Rhea',
    senderRole: 'PLAYER',
    senderIsOwner: false,
    text: null,
    mediaUrl: '/chat/files/shot.jpg?token=abc',
    mediaType: 'IMAGE',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('prefetchChatMediaFromMessages', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    __resetChatMediaPrefetchForTests();
  });

  it('downloads photos and videos in the background', async () => {
    prefetchChatMediaFromMessages([
      message(),
      message({
        id: 'm2',
        mediaUrl: '/chat/files/clip.mp4?token=abc',
        mediaType: 'VIDEO',
      }),
    ]);

    await Promise.resolve();
    await Promise.resolve();

    expect(mockedDownload).toHaveBeenCalledWith(
      'http://localhost:3000/chat/files/shot.jpg?token=abc',
    );
    expect(mockedDownload).toHaveBeenCalledWith(
      'http://localhost:3000/chat/files/clip.mp4?token=abc',
    );
  });

  it('skips view-once, deleted, and non media messages', async () => {
    prefetchChatMediaFromMessages([
      message({ id: 't1', mediaUrl: null, mediaType: null, text: 'hi' }),
      message({ id: 'v1', viewOnce: true }),
      message({ id: 'd1', deleted: true, deletedAt: '2026-01-01T00:00:00.000Z' }),
      message({
        id: 'a1',
        mediaType: 'AUDIO',
        mediaUrl: '/chat/files/note.m4a',
      }),
    ]);

    await Promise.resolve();
    expect(mockedDownload).not.toHaveBeenCalled();
  });
});
