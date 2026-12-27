import { stableChatMediaCacheId } from '../chatImageDownload';

describe('stableChatMediaCacheId', () => {
  it('ignores reminted download tokens so a cached file still hits', () => {
    const a = stableChatMediaCacheId(
      'http://localhost:3000/chat/files/abc123?token=one',
    );
    const b = stableChatMediaCacheId(
      'http://localhost:3000/chat/files/abc123?token=two',
    );
    expect(a).toBe('abc123');
    expect(b).toBe(a);
  });

  it('decodes encoded Cloudinary-style keys', () => {
    expect(
      stableChatMediaCacheId(
        '/chat/files/image%3Afolder%2Fpic?token=xyz',
      ),
    ).toBe('image:folder/pic');
  });
});
