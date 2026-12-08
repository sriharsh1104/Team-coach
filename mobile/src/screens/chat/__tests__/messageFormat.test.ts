import { formatSenderLabel, gameTagLetter, senderGameTag } from '../messageFormat';
import { ChatMessage } from '../../../api/types';

function msg(over: Partial<ChatMessage>): ChatMessage {
  return {
    id: 'm1',
    channelKey: 'organization',
    senderId: 'u2',
    senderName: 'Teammate',
    senderRole: 'PLAYER',
    senderIsOwner: false,
    text: 'hi',
    mediaUrl: null,
    mediaType: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...over,
  };
}

describe('gameTagLetter', () => {
  it('maps Free Fire and BGMI to F / B', () => {
    expect(gameTagLetter('FREE_FIRE')).toBe('F');
    expect(gameTagLetter('BGMI')).toBe('B');
    expect(gameTagLetter(null)).toBeNull();
  });
});

describe('formatSenderLabel', () => {
  it('never includes the game tag — that is its own badge now', () => {
    expect(
      formatSenderLabel(msg({ senderGame: 'FREE_FIRE', senderRole: null })),
    ).toBe('Teammate');
    expect(
      formatSenderLabel(
        msg({ senderGame: 'BGMI', senderRole: 'COACH', senderIsOwner: false }),
      ),
    ).toBe('Teammate · Coach');
  });
});

describe('senderGameTag', () => {
  it('shows F / B on Organization Chat for other members', () => {
    expect(senderGameTag(msg({ senderGame: 'FREE_FIRE' }))).toBe('F');
    expect(senderGameTag(msg({ senderGame: 'BGMI' }))).toBe('B');
  });

  it('skips outside Organization Chat', () => {
    expect(
      senderGameTag(msg({ channelKey: 'guild', senderGame: 'BGMI' })),
    ).toBeNull();
  });

  it('skips on your own bubbles', () => {
    expect(senderGameTag(msg({ senderGame: 'FREE_FIRE' }), true)).toBeNull();
  });
});
