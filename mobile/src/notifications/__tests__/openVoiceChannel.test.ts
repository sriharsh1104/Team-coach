import {
  clearPendingOpenVoice,
  parseVoiceDeepLink,
  requestOpenVoice,
  subscribeOpenVoice,
} from '../openVoiceChannel';

describe('parseVoiceDeepLink', () => {
  it('parses team and guild links', () => {
    expect(parseVoiceDeepLink('teamcoach://voice/team')).toEqual({ room: 'team' });
    expect(parseVoiceDeepLink('teamcoach://voice/guild')).toEqual({ room: 'guild' });
    expect(parseVoiceDeepLink('teamcoach://voice/team/')).toEqual({ room: 'team' });
  });

  it('parses a game link, carrying the room id', () => {
    expect(parseVoiceDeepLink('teamcoach://voice/game?gameRoomId=abc123')).toEqual({
      room: 'game',
      gameRoomId: 'abc123',
    });
  });

  it('parses a direct link, carrying the peer id', () => {
    expect(parseVoiceDeepLink('teamcoach://voice/direct?peerId=u9')).toEqual({
      room: 'direct',
      peerId: 'u9',
    });
  });

  it('rejects a game/direct link missing its id — nothing to route to', () => {
    expect(parseVoiceDeepLink('teamcoach://voice/game')).toBeNull();
    expect(parseVoiceDeepLink('teamcoach://voice/direct')).toBeNull();
  });

  it('rejects anything else', () => {
    expect(parseVoiceDeepLink(null)).toBeNull();
    expect(parseVoiceDeepLink('teamcoach://voice/bogus')).toBeNull();
    expect(parseVoiceDeepLink('https://example.com')).toBeNull();
  });
});

describe('requestOpenVoice / subscribeOpenVoice', () => {
  afterEach(() => clearPendingOpenVoice());

  it('delivers a game request to a live listener as-is', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeOpenVoice(listener);
    requestOpenVoice({ room: 'game', gameRoomId: 'r1' });
    expect(listener).toHaveBeenCalledWith({ room: 'game', gameRoomId: 'r1' });
    unsubscribe();
  });

  it('delivers a direct request to a live listener as-is', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeOpenVoice(listener);
    requestOpenVoice({ room: 'direct', peerId: 'u2' });
    expect(listener).toHaveBeenCalledWith({ room: 'direct', peerId: 'u2' });
    unsubscribe();
  });

  it('queues a request made before any listener subscribes', async () => {
    requestOpenVoice({ room: 'game', gameRoomId: 'r2' });
    const listener = jest.fn();
    const unsubscribe = subscribeOpenVoice(listener);
    // subscribeOpenVoice flushes a queued request on a macrotask, not sync.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(listener).toHaveBeenCalledWith({ room: 'game', gameRoomId: 'r2' });
    unsubscribe();
  });
});
