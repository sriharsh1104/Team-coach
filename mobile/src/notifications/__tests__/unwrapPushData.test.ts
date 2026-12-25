import { unwrapPushData } from '../unwrapPushData';

describe('unwrapPushData', () => {
  it('returns chat fields already on the payload', () => {
    expect(
      unwrapPushData({ type: 'chat_unread', channelKey: 'dm:a:b' }),
    ).toMatchObject({ channelKey: 'dm:a:b' });
  });

  it('reads channelKey out of Expo wrapped data.body JSON', () => {
    expect(
      unwrapPushData({
        title: '',
        message: '',
        body: JSON.stringify({
          type: 'chat_unread',
          channelKey: 'dm:a:b',
          preview: 'gg',
        }),
      }),
    ).toMatchObject({
      type: 'chat_unread',
      channelKey: 'dm:a:b',
      preview: 'gg',
    });
  });
});
