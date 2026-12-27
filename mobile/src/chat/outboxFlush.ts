/**
 * Drain SQLite outbox when connectivity returns.
 * Text sends go straight to REST; media rows upload then send.
 * WhatsApp-style: queued locally first, retried automatically on reconnect.
 */
import { sendChatMessage, uploadChatMedia } from '../api/chat';
import type { ChatMessage } from '../api/types';
import { setCachedLastPreview, setCachedPlainText } from '../crypto/chatE2ee';
import { isOnline, subscribeNetworkStatus } from '../net/networkStatus';
import {
  bumpOutboxAttempt,
  listOutbox,
  removeOutbox,
  type OutboxRow,
} from './localDb';

const MAX_ATTEMPTS = 40;

type OutboxListener = (event: {
  channelKey: string;
  clientId: string;
  sent: boolean;
}) => void;

let flushing = false;
let flushAgain = false;
const listeners = new Set<OutboxListener>();
let watchStarted = false;

function notify(event: { channelKey: string; clientId: string; sent: boolean }) {
  for (const listener of [...listeners]) listener(event);
}

export function subscribeOutbox(listener: OutboxListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function outboxPlainText(text: string | null): string | undefined {
  const plain = text?.trim();
  return plain || undefined;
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

export function pendingMessagesFromOutbox(
  rows: OutboxRow[],
  me: { id: string; name?: string | null },
): ChatMessage[] {
  return rows.map((row) => ({
    id: row.clientId,
    channelKey: row.channelKey,
    senderId: me.id,
    senderName: me.name ?? 'You',
    senderRole: null,
    senderIsOwner: false,
    text: row.text,
    mediaUrl: row.mediaUri,
    mediaType: row.mediaType,
    createdAt: row.createdAt,
    clientId: row.clientId,
    replyToId: row.replyToId,
    viewOnce: !!row.viewOnce,
    sendFailed: isOnline() && row.attempts > 0,
    sendPending: !isOnline() || row.attempts === 0,
  }));
}

export async function flushOutbox(): Promise<number> {
  if (flushing) {
    flushAgain = true;
    return 0;
  }
  if (!isOnline()) return 0;
  flushing = true;
  let sent = 0;
  try {
    const rows = await listOutbox();
    for (const row of rows) {
      if (row.attempts >= MAX_ATTEMPTS) continue;
      try {
        const plain = outboxPlainText(row.text);
        let serverId: string | undefined;
        if (row.mediaUri && row.mediaType) {
          const uploaded = await uploadChatMedia(
            {
              uri: row.mediaUri,
              fileName: row.mediaFileName || `outbox-${Date.now()}`,
              mimeType: guessMime(row.mediaType, row.mediaFileName),
            },
            { viewOnce: !!row.viewOnce },
          );
          const res = await sendChatMessage({
            channelKey: row.channelKey,
            text: plain,
            mediaUrl: uploaded.mediaUrl,
            mediaType: uploaded.mediaType,
            viewOnce: !!row.viewOnce,
            replyToId: row.replyToId ?? undefined,
            clientId: row.clientId,
          });
          serverId = res?.id;
        } else if (row.text?.trim()) {
          const res = await sendChatMessage({
            channelKey: row.channelKey,
            text: plain,
            replyToId: row.replyToId ?? undefined,
            clientId: row.clientId,
          });
          serverId = res?.id;
        } else {
          await removeOutbox(row.clientId);
          continue;
        }
        if (row.text?.trim()) {
          setCachedPlainText(row.channelKey, row.clientId, row.text);
          if (serverId) {
            setCachedPlainText(row.channelKey, serverId, row.text);
          }
          setCachedLastPreview(row.channelKey, row.text, row.createdAt);
        }
        await removeOutbox(row.clientId);
        sent += 1;
        notify({
          channelKey: row.channelKey,
          clientId: row.clientId,
          sent: true,
        });
      } catch (err) {
        if (isOnline()) {
          await bumpOutboxAttempt(
            row.clientId,
            err instanceof Error ? err.message : 'send failed',
          );
        }
        notify({
          channelKey: row.channelKey,
          clientId: row.clientId,
          sent: false,
        });
      }
    }
  } catch (err) {
    console.warn('[outbox] flush failed', err);
  } finally {
    flushing = false;
    if (flushAgain) {
      flushAgain = false;
      void flushOutbox();
    }
  }
  return sent;
}

/** Keep retrying queued sends whenever the radio or app comes back. */
export function startOutboxWatch(): () => void {
  if (watchStarted) {
    void flushOutbox();
    return () => undefined;
  }
  watchStarted = true;
  const unsub = subscribeNetworkStatus((online) => {
    if (online) void flushOutbox();
  });
  void flushOutbox();
  return () => {
    unsub();
    watchStarted = false;
  };
}
