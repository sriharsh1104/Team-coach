/**
 * Drain SQLite outbox when connectivity returns.
 * Text sends go straight to REST; media rows upload then send.
 */
import { sendChatMessage, uploadChatMedia } from '../api/chat';
import {
  bumpOutboxAttempt,
  listOutbox,
  removeOutbox,
  type OutboxRow,
} from './localDb';

let flushing = false;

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
        if (row.mediaUri && row.mediaType) {
          const uploaded = await uploadChatMedia({
            uri: row.mediaUri,
            fileName: row.mediaFileName || `outbox-${Date.now()}`,
            mimeType: guessMime(row.mediaType, row.mediaFileName),
          });
          await sendChatMessage({
            channelKey: row.channelKey,
            text: row.text ?? undefined,
            mediaUrl: uploaded.mediaUrl,
            mediaType: uploaded.mediaType,
            replyToId: row.replyToId ?? undefined,
            clientId: row.clientId,
          });
        } else if (row.text?.trim()) {
          await sendChatMessage({
            channelKey: row.channelKey,
            text: row.text,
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
