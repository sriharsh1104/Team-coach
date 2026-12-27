import {
  isServerSealedChatText,
  openChatText,
  revealStoredChatText,
  sealChatText,
} from './chat-at-rest';

describe('chat-at-rest', () => {
  const originalJwt = process.env.JWT_SECRET;
  const originalChatKey = process.env.CHAT_MESSAGE_KEY;

  beforeAll(() => {
    process.env.JWT_SECRET = 'unit-test-chat-secret';
    delete process.env.CHAT_MESSAGE_KEY;
  });

  afterAll(() => {
    process.env.JWT_SECRET = originalJwt;
    if (originalChatKey === undefined) delete process.env.CHAT_MESSAGE_KEY;
    else process.env.CHAT_MESSAGE_KEY = originalChatKey;
  });

  it('seals and opens DM plaintext', () => {
    const sealed = sealChatText('haan kal milte hai');
    expect(isServerSealedChatText(sealed)).toBe(true);
    expect(sealed).not.toContain('haan kal milte hai');
    expect(openChatText(sealed)).toBe('haan kal milte hai');
  });

  it('reveals sealed text as plaintext for any logged-in reader', () => {
    const sealed = sealChatText('same account two phones');
    expect(revealStoredChatText(sealed, true)).toEqual({
      text: 'same account two phones',
      encrypted: false,
    });
  });

  it('leaves legacy device ciphertext untouched', () => {
    expect(revealStoredChatText('e2e.v1.abc', true)).toEqual({
      text: 'e2e.v1.abc',
      encrypted: true,
    });
  });
});
