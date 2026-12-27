import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

/** Server-sealed DM payload. Distinct from legacy device ciphertext `e2e.v1.`. */
export const SERVER_CHAT_PREFIX = 'srv.v1.';
export const LEGACY_E2EE_PREFIX = 'e2e.v1.';

const IV_LEN = 12;
const TAG_LEN = 16;

function chatAtRestKey(): Buffer {
  const material =
    process.env.CHAT_MESSAGE_KEY?.trim() || process.env.JWT_SECRET?.trim() || '';
  if (!material) {
    throw new Error(
      'CHAT_MESSAGE_KEY or JWT_SECRET is required to seal chat messages',
    );
  }
  return createHash('sha256').update(`sacred-chat-at-rest:${material}`).digest();
}

export function isServerSealedChatText(
  text: string | null | undefined,
): boolean {
  return !!text && text.startsWith(SERVER_CHAT_PREFIX);
}

export function isLegacyE2eeChatText(
  text: string | null | undefined,
): boolean {
  return !!text && text.startsWith(LEGACY_E2EE_PREFIX);
}

export function sealChatText(plain: string): string {
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv('aes-256-gcm', chatAtRestKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(plain, 'utf8'),
    cipher.final(),
  ]);
  const packed = Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
  return `${SERVER_CHAT_PREFIX}${packed.toString('base64')}`;
}

export function openChatText(payload: string): string | null {
  if (!isServerSealedChatText(payload)) return payload;
  try {
    const packed = Buffer.from(payload.slice(SERVER_CHAT_PREFIX.length), 'base64');
    if (packed.length < IV_LEN + TAG_LEN + 1) return null;
    const iv = packed.subarray(0, IV_LEN);
    const tag = packed.subarray(IV_LEN, IV_LEN + TAG_LEN);
    const data = packed.subarray(IV_LEN + TAG_LEN);
    const decipher = createDecipheriv('aes-256-gcm', chatAtRestKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString(
      'utf8',
    );
  } catch {
    return null;
  }
}

/**
 * Turn a stored row into what an authenticated chat participant should see.
 * Server-sealed text is opened here. Legacy device ciphertext is left intact
 * so an older phone that still has the matching key can open it.
 */
export function revealStoredChatText(
  text: string | null | undefined,
  encrypted?: boolean,
): { text: string | null; encrypted: boolean } {
  if (!text) return { text: text ?? null, encrypted: false };
  if (isServerSealedChatText(text)) {
    return { text: openChatText(text), encrypted: false };
  }
  if (isLegacyE2eeChatText(text) || encrypted) {
    return { text, encrypted: true };
  }
  return { text, encrypted: false };
}
