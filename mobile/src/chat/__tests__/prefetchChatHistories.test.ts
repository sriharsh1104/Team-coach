import {
  __resetPrefetchStateForTests,
  pickChannelsToPrefetch,
  warmChatCacheFromLiveMessage,
} from '../prefetchChatHistories';
import type { ChatChannel, ChatMessage } from '../../api/types';
import { CacheKeys, cacheGet, cacheClearAll } from '../../api/queryCache';

function channel(
  partial: Partial<ChatChannel> & Pick<ChatChannel, 'channelKey'>,
): ChatChannel {
  return {
    type: 'DM',
    title: partial.channelKey,
    peerUserId: null,
    peerAvatarUrl: null,
    unreadCount: 0,
    lastMessageAt: null,
    lastPreview: null,
    ...partial,
  };
}

describe('pickChannelsToPrefetch', () => {
  it('prioritizes org/guild, then unread, then recent', () => {
    const keys = pickChannelsToPrefetch(
      [
        channel({
          channelKey: 'dm:old',
          lastMessageAt: '2024-01-01T00:00:00.000Z',
        }),
        channel({
          channelKey: 'dm:unread',
          unreadCount: 2,
          lastMessageAt: '2024-01-02T00:00:00.000Z',
        }),
        channel({
          channelKey: 'org',
          type: 'ORG',
          lastMessageAt: '2024-01-03T00:00:00.000Z',
        }),
        channel({
          channelKey: 'guild',
          type: 'ORG',
          lastMessageAt: '2024-01-04T00:00:00.000Z',
        }),
        channel({
          channelKey: 'dm:hot',
          lastMessageAt: '2024-06-01T00:00:00.000Z',
        }),
      ],
      4,
    );
    expect(keys[0]).toBe('org');
    expect(keys[1]).toBe('guild');
    expect(keys).toContain('dm:unread');
    expect(keys).toContain('dm:hot');
    expect(keys).not.toContain('dm:old');
  });

  it('falls back to org/guild when inbox is empty', () => {
    expect(pickChannelsToPrefetch([])).toEqual(['org', 'guild']);
  });

  it('warms every inbox thread by default so opening a chat is a cache hit', () => {
    const channels = Array.from({ length: 12 }, (_, i) =>
      channel({
        channelKey: `dm:${i}`,
        lastMessageAt: `2024-06-${String(i + 1).padStart(2, '0')}T00:00:00.000Z`,
      }),
    );
    expect(pickChannelsToPrefetch(channels)).toHaveLength(12);
  });
});

describe('warmChatCacheFromLiveMessage', () => {
  beforeEach(async () => {
    __resetPrefetchStateForTests();
    await cacheClearAll();
  });

  it('appends into chat history cache', () => {
    const message = {
      id: 'm1',
      channelKey: 'dm:abc',
      senderId: 'u1',
      senderName: 'A',
      senderRole: null,
      senderIsOwner: false,
      text: 'hi',
      createdAt: '2024-06-01T12:00:00.000Z',
      mediaUrl: null,
      mediaType: null,
    } satisfies ChatMessage;

    warmChatCacheFromLiveMessage(message);
    const cached = cacheGet<ChatMessage[]>(CacheKeys.chatHistory('dm:abc'));
    expect(cached?.map((m) => m.id)).toEqual(['m1']);

    warmChatCacheFromLiveMessage(message);
    expect(cacheGet<ChatMessage[]>(CacheKeys.chatHistory('dm:abc'))).toHaveLength(
      1,
    );
  });
});
