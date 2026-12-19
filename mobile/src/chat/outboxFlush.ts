/**
 * Drain SQLite outbox when connectivity returns.
 * Text sends go straight to REST; media rows upload then send.
 */
import {
  getChatEncryption,
  sendChatMessage,
  uploadChatMedia,
} from '../api/chat';
import {
  encryptChatText,
  ensureChatKeyPair,
  fetchPeerPublicKey,
} from '../crypto/chatE2ee';
import {
  bumpOutboxAttempt,
  listOutbox,
  removeOutbox,
  type OutboxRow,
} from './localDb';

let flushing = false;

async function sealOutboxText(
  channelKey: string,
  text: string | null,
): Promise<{ text?: string; encrypted?: boolean }> {
  const plain = text?.trim();
  if (!plain || !channelKey.startsWith('dm:')) {
    return { text: plain || undefined };
  }
  const state = await getChatEncryption(channelKey);
  if (!state.enabled) return { text: plain };
  const mine = await ensureChatKeyPair();
  let key = state.peerPublicKey;
  if (!key) {
    for (const id of channelKey.slice(3).split(':')) {
      if (!id) continue;
      const candidate = await fetchPeerPublicKey(id);
      if (candidate && candidate !== mine.publicKey) {
        key = candidate;
        break;
      }
    }
  }
  if (!key) throw new Error('Missing chat key');
  return { text: await encryptChatText(plain, key), encrypted: true };
}

function guessMime(
  mediaType: OutboxRow['mediaType'],
  fileName: string | null,
): string {
  const lower = (fileName ?? '').toLowerCase();
  if (mediaType === 'VIDEO' || lower.endsWith('.mp4') || lower.endsWith('.mov')) {
    return 'video/mp4';
  }
  if (mediaType === 'AUDIO' || lower.endsWith('.m4a') || lower.endsWith('.aac')) {
    return 'audio/mp4';
  }
  if (mediaType === 'FILE') {
    if (lower.endsWith('.pdf')) return 'application/pdf';
    if (lower.endsWith('.txt')) return 'text/plain';
    if (lower.endsWith('.zip')) return 'application/zip';
    return 'application/octet-stream';
  }
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

export async function flushOutbox(): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    const rows = await listOutbox();
    for (const row of rows) {
      if (row.attempts >= 8) continue;
      try {
        const sealed = await sealOutboxText(row.channelKey, row.text);
        if (row.mediaUri && row.mediaType) {
          const uploaded = await uploadChatMedia(
            {
              uri: row.mediaUri,
              fileName: row.mediaFileName || `outbox-${Date.now()}`,
              mimeType: guessMime(row.mediaType, row.mediaFileName),
            },
            { viewOnce: !!row.viewOnce },
          );
          await sendChatMessage({
            channelKey: row.channelKey,
            text: sealed.text,
            encrypted: sealed.encrypted,
            mediaUrl: uploaded.mediaUrl,
            mediaType: uploaded.mediaType,
            viewOnce: !!row.viewOnce,
            replyToId: row.replyToId ?? undefined,
            clientId: row.clientId,
          });
        } else if (row.text?.trim()) {
          await sendChatMessage({
            channelKey: row.channelKey,
            text: sealed.text,
            encrypted: sealed.encrypted,
            replyToId: row.replyToId ?? undefined,
            clientId: row.clientId,
          });
        } else {
          await removeOutbox(row.clientId);
          continue;
        }
        await removeOutbox(row.clientId);
        sent += 1;
      } catch (err) {
        await bumpOutboxAttempt(
          row.clientId,
          err instanceof Error ? err.message : 'send failed',
        );
      }
    }
  } catch (err) {
    console.warn('[outbox] flush failed', err);
  } finally {
    flushing = false;
  }
  return sent;
}
