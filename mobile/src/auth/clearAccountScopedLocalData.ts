import { cacheClearAll } from '../api/queryCache';
import { clearSessionSnapshot } from './sessionSnapshot';
import { clearLinkPreviewCache } from '../api/chat';
import { clearPendingOpenChat } from '../notifications/openChatChannel';
import { clearPendingOpenVoice } from '../notifications/openVoiceChannel';
import { setActiveChatChannel } from '../notifications/activeChatChannel';
import { clearPrivateReplyDraft } from '../chat/privateReplyDraft';
import { clearOrgHeaderCache } from '../ui/orgHeaderCache';
import { resetLocalDbConnection } from '../chat/localDb';
import { clearMyStatus } from '../chat/statusStories';

/**
 * Wipe device-local data that must not leak across accounts on the same
 * phone (chat inbox/history, org detail, pending deep-links, header cache).
 * Called on logout, session-expired, and before applying a different user.
 */
export async function clearAccountScopedLocalData(): Promise<void> {
  await cacheClearAll();
  await resetLocalDbConnection();
  await clearMyStatus();
  await clearSessionSnapshot();
  clearOrgHeaderCache();
  clearPendingOpenChat();
  clearPendingOpenVoice();
  setActiveChatChannel(null);
  clearPrivateReplyDraft();
  clearLinkPreviewCache();
}
