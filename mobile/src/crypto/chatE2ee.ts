import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { apiClient } from '../api/client';

// tweetnacl is vendored so web + phone share the same NaCl box format.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nacl = require('./nacl-fast') as {
  setPRNG: (fn: (x: Uint8Array, n: number) => void) => void;
  box: {
    keyPair: (() => { publicKey: Uint8Array; secretKey: Uint8Array }) & {
      fromSecretKey: (sk: Uint8Array) => { publicKey: Uint8Array; secretKey: Uint8Array };
    };
    (msg: Uint8Array, nonce: Uint8Array, pk: Uint8Array, sk: Uint8Array): Uint8Array;
    open: (
      box: Uint8Array,
      nonce: Uint8Array,
      pk: Uint8Array,
      sk: Uint8Array,
    ) => Uint8Array | null;
    nonceLength: number;
  };
  randomBytes: (n: number) => Uint8Array;
};

const SECRET_KEY = 'team-coach.chat.e2ee.sk';
const PUBLIC_KEY = 'team-coach.chat.e2ee.pk';
export const E2EE_PREFIX = 'e2e.v1.';

let cachedPair: { publicKey: string; secretKey: Uint8Array } | null = null;
let publishPromise: Promise<void> | null = null;

function ensurePrng() {
  nacl.setPRNG((x, n) => {
    const bytes = Crypto.getRandomBytes(n);
    for (let i = 0; i < n; i += 1) x[i] = bytes[i];
  });
}

// tweetnacl's Node `crypto` fallback is stripped for Metro. Install the
// device PRNG as soon as this module loads.
ensurePrng();

function b64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromB64(value: string): Uint8Array {
  const bin = atob(value);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

async function readSecret(): Promise<string | null> {
  if (Platform.OS === 'web') return localStorage.getItem(SECRET_KEY);
  return SecureStore.getItemAsync(SECRET_KEY);
}

async function writeKeys(secretB64: string, publicB64: string) {
  if (Platform.OS === 'web') {
    localStorage.setItem(SECRET_KEY, secretB64);
    localStorage.setItem(PUBLIC_KEY, publicB64);
    return;
  }
  await SecureStore.setItemAsync(SECRET_KEY, secretB64);
  await SecureStore.setItemAsync(PUBLIC_KEY, publicB64);
}

async function loadLocalKeyPair(): Promise<{
  publicKey: string;
  secretKey: Uint8Array;
}> {
  ensurePrng();
  if (cachedPair) return cachedPair;
  const existing = await readSecret();
  if (existing) {
    const secretKey = fromB64(existing);
    const publicKey = b64(nacl.box.keyPair.fromSecretKey(secretKey).publicKey);
    cachedPair = { publicKey, secretKey };
    return cachedPair;
  }
  const pair = nacl.box.keyPair();
  const publicKey = b64(pair.publicKey);
  await writeKeys(b64(pair.secretKey), publicKey);
  cachedPair = { publicKey, secretKey: pair.secretKey };
  return cachedPair;
}

async function publishPublicKey(publicKey: string) {
  if (!publishPromise) {
    publishPromise = apiClient
      .put('/users/me/chat-key', { publicKey })
      .then(() => undefined)
      .catch((err) => {
        publishPromise = null;
        throw err;
      });
  }
  await publishPromise;
}

export async function ensureChatKeyPair(): Promise<{
  publicKey: string;
  secretKey: Uint8Array;
}> {
  const pair = await loadLocalKeyPair();
  await publishPublicKey(pair.publicKey);
  return pair;
}

export async function fetchPeerPublicKey(userId: string): Promise<string | null> {
  const res = await apiClient.get<{ publicKey: string | null }>(
    `/users/${encodeURIComponent(userId)}/chat-key`,
  );
  return res.data.publicKey;
}

export function isEncryptedPayload(text: string | null | undefined): boolean {
  return !!text && text.startsWith(E2EE_PREFIX);
}

export async function encryptChatText(
  plain: string,
  peerPublicKeyB64: string,
): Promise<string> {
  const { secretKey } = await ensureChatKeyPair();
  const nonce = nacl.randomBytes(nacl.box.nonceLength);
  const boxed = nacl.box(
    new TextEncoder().encode(plain),
    nonce,
    fromB64(peerPublicKeyB64),
    secretKey,
  );
  const packed = new Uint8Array(nonce.length + boxed.length);
  packed.set(nonce, 0);
  packed.set(boxed, nonce.length);
  return `${E2EE_PREFIX}${b64(packed)}`;
}

export async function revealChatText(
  text: string | null | undefined,
  encrypted: boolean | undefined,
  peerPublicKeyB64: string | null,
): Promise<string | null> {
  if (!text) return text ?? null;
  if (!encrypted && !isEncryptedPayload(text)) return text;
  if (!peerPublicKeyB64) return null;
  return decryptChatText(text, peerPublicKeyB64);
}

export async function decryptChatText(
  payload: string,
  peerPublicKeyB64: string,
): Promise<string | null> {
  if (!isEncryptedPayload(payload)) return payload;
  try {
    const { secretKey } = await loadLocalKeyPair();
    const packed = fromB64(payload.slice(E2EE_PREFIX.length));
    const nonce = packed.subarray(0, nacl.box.nonceLength);
    const boxed = packed.subarray(nacl.box.nonceLength);
    const opened = nacl.box.open(
      boxed,
      nonce,
      fromB64(peerPublicKeyB64),
      secretKey,
    );
    if (!opened) return null;
    return new TextDecoder().decode(opened);
  } catch {
    return null;
  }
}
