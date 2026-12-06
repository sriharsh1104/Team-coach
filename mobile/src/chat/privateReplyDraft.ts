import type { ChatMessage } from '../api/types';

/**
 * Bridges Reply Privately across a channel switch (group → DM). Hub / stack
 * screens set the draft before opening the DM; ChatScreen consumes it once.
 */
let draft: { channelKey: string; message: ChatMessage } | null = null;

export function setPrivateReplyDraft(channelKey: string, message: ChatMessage) {
  const key = channelKey?.trim();
  if (!key || !message?.id) {
    draft = null;
    return;
  }
  draft = { channelKey: key, message };
}

export function takePrivateReplyDraft(channelKey: string): ChatMessage | null {
  if (!draft || draft.channelKey !== channelKey) return null;
  const message = draft.message;
  draft = null;
  return message;
}

export function clearPrivateReplyDraft() {
  draft = null;
}
