import * as SecureStore from 'expo-secure-store';
import { apiClient } from '../../api/client';
import {
  decryptChatText,
  encryptChatText,
  ensureChatKeyPair,
  revealChatText,
} from '../chatE2ee';

jest.mock('../../api/client', () => ({
  apiClient: {
    put: jest.fn().mockResolvedValue({ data: {} }),
    get: jest.fn(),
  },
}));

describe('chatE2ee', () => {
  beforeEach(() => {
    (SecureStore as unknown as { clear: () => void }).clear();
    jest.clearAllMocks();
    (apiClient.put as jest.Mock).mockResolvedValue({ data: {} });
  });

  it('lets both the sender and the recipient read a sealed DM', async () => {
    const alice = await ensureChatKeyPair();
    const bobSecret = new Uint8Array(32).map((_, i) => i + 3);
    // Recipient pair is independent of the device store used by ensureChatKeyPair.
    const nacl = require('../nacl-fast');
    nacl.setPRNG((x: Uint8Array, n: number) => {
      for (let i = 0; i < n; i += 1) x[i] = (i * 17 + 9) % 256;
    });
    const bob = nacl.box.keyPair.fromSecretKey(bobSecret);

    const sealed = await encryptChatText('haan kal milte hai', bobPublic(bob.publicKey));
    expect(sealed.startsWith('e2e.v1.')).toBe(true);

    await expect(decryptChatText(sealed, bobPublic(bob.publicKey))).resolves.toBe(
      'haan kal milte hai',
    );

    const packed = sealed.slice('e2e.v1.'.length);
    const raw = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
    const nonce = raw.subarray(0, nacl.box.nonceLength);
    const boxed = raw.subarray(nacl.box.nonceLength);
    const opened = nacl.box.open(
      boxed,
      nonce,
      fromB64(alice.publicKey),
      bob.secretKey,
    );
    expect(opened && new TextDecoder().decode(opened)).toBe('haan kal milte hai');
  });

  it('does not treat a missing peer key as decrypted plaintext', async () => {
    await expect(
      revealChatText('e2e.v1.abc', true, null),
    ).resolves.toBeNull();
  });
});

function bobPublic(bytes: Uint8Array) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromB64(value: string) {
  const bin = atob(value);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}
