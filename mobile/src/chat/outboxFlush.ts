/**
 * Drain SQLite outbox when connectivity returns.
 * Text-only for now (media retries stay in ChatScreen's pending-upload UI).
 */
import { sendChatMessage } from '../api/chat';
import {
  bumpOutboxAttempt,
  listOutbox,
  removeOutbox,
} from './localDb';

let flushing = false;

export async function flushOutbox(): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    const rows = await listOutbox();
    for (const row of rows) {
      if (row.mediaUri || row.mediaType) continue;
      if (!row.text?.trim()) {
        await removeOutbox(row.clientId);
        continue;
      }
      if (row.attempts >= 8) continue;
      try {
        await sendChatMessage({
          channelKey: row.channelKey,
          text: row.text,
          replyToId: row.replyToId ?? undefined,
          clientId: row.clientId,
        });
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
