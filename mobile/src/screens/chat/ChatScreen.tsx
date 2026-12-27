import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  FlatList,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  Alert,
  ActivityIndicator,
  AppState,
} from 'react-native';
import { Image } from 'expo-image';
import * as Clipboard from 'expo-clipboard';
import { AppIcon } from '../../ui/AppIcon';
import { IconActionButton } from '../../ui/IconActionButton';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { Socket } from 'socket.io-client';
import { getToken } from '../../storage/tokenStorage';
import * as chatApi from '../../api/chat';
import { ReadReceipt, DeliveryReceipt } from '../../api/chat';
import {
  ORGANIZATION_CHANNEL,
  isGroupChannelKey,
  isGuildChannelKey,
  isTeamChannelKey,
} from '../../api/channelKeys';
import {
  CacheKeys,
  MAX_CACHED_CHAT_MESSAGES,
  cacheGet,
  cacheSet,
  hydrateQueryCache,
} from '../../api/queryCache';
import { ChatMessage, ChatReaction, ChatTeammate, GifResult, UserPresence } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { Screen } from '../../brand/Screen';
import { useSharedStyles } from '../shared';
import { useDateTimeFormat } from '../../datetime/DateTimeFormatContext';
import {
  buildThreadRows,
  invertedThreadRows,
  threadIndexForMessage,
  type ThreadRow,
} from '../../chat/chatThread';
import {
  enqueueOutbox,
  listOutboxForChannel,
  loadLocalChannelMessages,
  removeOutbox,
  upsertLocalMessages,
} from '../../chat/localDb';
import {
  flushOutbox,
  pendingMessagesFromOutbox,
  subscribeOutbox,
} from '../../chat/outboxFlush';
import { mergeChatMessages } from '../../chat/prefetchChatHistories';
import { AttachMenu, AttachOption } from './AttachMenu';
import { EmojiPanel } from './EmojiPanel';
import { MessageSelectMoreSheet } from './MessageSelectMoreSheet';
import { PollComposerModal } from './PollComposerModal';
import { CameraPreviewModal } from './CameraPreviewModal';
import { PointsCalculatorModal } from './PointsCalculatorModal';
import { ParsedSummary, parsePointsSummary } from '../../data/pointsCalculator';
import { ReminderComposer } from './ReminderComposer';
import { MediaViewerModal } from './MediaViewerModal';
import { MessageInfoModal } from './MessageInfoModal';
import { CustomSticker } from './stickerStorage';
import { ReactionPicker } from './ReactionPicker';
import { ForwardSheet } from './ForwardSheet';
import { ShareClipSheet } from './ShareClipSheet';
import { shareChatMessageExternally } from './shareChatMessage';
import { saveMediaToGallery } from './saveMediaToGallery';
import { VoiceRecorderButton } from './VoiceRecorderButton';
import { ChatStatusLine, presenceLabel, typingLabel } from './ChatStatusLine';
import {
  activeMentionQuery,
  filterMentionables,
  insertMention,
} from './chatMentions';
import { useTheme } from '../../theme/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { isOnline, subscribeNetworkStatus } from '../../net/networkStatus';
import { useOnlineStatus } from '../../net/useOnlineStatus';
import { haptic } from '../../ui/haptics';
import { emitToast } from '../../ui/toastBus';
import { apiErrorMessage } from '../../api/apiErrorMessage';
import { useRecording } from '../../recording/RecordingContext';
import { setActiveChatChannel } from '../../notifications/activeChatChannel';

import { chatStyles } from './chatStyles';
import { SkeletonList } from '../../ui/Skeleton';
import { MessageBubble } from './MessageBubble';
import { formatMessageTime } from './messageFormat';
import { PendingUpload } from './pendingUpload';
import { ImageCropModal, CroppedImage } from './ImageCropModal';
import {
  fetchPeerPublicKey,
  getCachedChatEncryptionState,
  getCachedPlainMap,
  isEncryptedPayload,
  preloadChatKeyPair,
  revealChatText,
  setCachedChatEncryptionState,
  setCachedLastPreview,
  setCachedPlainEntries,
  setCachedPlainText,
} from '../../crypto/chatE2ee';

// Re-exported from its own module so the message bubble can import it
// without pulling this whole screen in.
export { formatMessageTime };

const SEARCH_DEBOUNCE_MS = 300;

function visibleChatPlain(
  message: ChatMessage,
  plainById: Record<string, string>,
  sentPlain: Record<string, string>,
): string | undefined {
  return (
    plainById[message.id] ||
    (message.clientId ? plainById[message.clientId] : undefined) ||
    sentPlain[message.id] ||
    (message.clientId ? sentPlain[message.clientId] : undefined)
  );
}

function displayChatMessage(
  message: ChatMessage,
  plainById: Record<string, string>,
  sentPlain: Record<string, string>,
  failedDecryptIds: Record<string, boolean>,
): ChatMessage {
  const plain = visibleChatPlain(message, plainById, sentPlain);
  let next = message;
  if (plain) next = { ...next, text: plain };
  else if (isEncryptedPayload(message.text)) {
    // Never flash "Encrypted message" while loading/decrypting; only explain
    // if decryption actually ran with the peer key and failed.
    next = {
      ...next,
      text: failedDecryptIds[message.id] ? 'Unable to decrypt' : '',
    };
  }
  if (next.replyTo) {
    const replyPlain =
      plainById[next.replyTo.id] || sentPlain[next.replyTo.id];
    if (replyPlain) {
      next = { ...next, replyTo: { ...next.replyTo, text: replyPlain } };
    } else if (isEncryptedPayload(next.replyTo.text)) {
      next = {
        ...next,
        replyTo: {
          ...next.replyTo,
          text: failedDecryptIds[next.replyTo.id] ? 'Unable to decrypt' : '',
        },
      };
    }
  }
  return next;
}


export function ChatScreen({
  embedded = false,
  channelKey = 'org',
  searchActive = false,
  onCloseSearch,
  starredOnly = false,
  memberCount = null,
  initialUnreadCount = 0,
  onPeerPresenceChange,
  initialReplyTo = null,
  onConsumedInitialReply,
  onReplyPrivately,
}: {
  embedded?: boolean;
  channelKey?: string;
  /** Inline search bar under the hub header — scrolls matches in this list. */
  searchActive?: boolean;
  onCloseSearch?: () => void;
  /** When true, only starred / favourite messages are loaded. */
  starredOnly?: boolean;
  /** Group size including self — used for ticks when mentionables are still loading. */
  memberCount?: number | null;
  /** Unread count captured when the thread opened — drives the unread chip. */
  initialUnreadCount?: number;
  /** DM peer online/last-seen — hub uses this for the header avatar pip. */
  onPeerPresenceChange?: (presence: UserPresence | null) => void;
  /** Hub opens a DM after Reply Privately — seed the quote bar once. */
  initialReplyTo?: ChatMessage | null;
  onConsumedInitialReply?: () => void;
  /** Group chat only — open a DM with the sender quoting this message. */
  onReplyPrivately?: (message: ChatMessage) => void;
} = {}) {
  const shared = useSharedStyles();
  const { user } = useAuth();
  const { colors } = useTheme();
  const styles = useThemedStyles(chatStyles);
  const { formatDate } = useDateTimeFormat();
  const { startRecording, pendingShare, clearPendingShare } = useRecording();
  const online = useOnlineStatus();
  const isGroup = isGroupChannelKey(channelKey);
  // DM channel keys are `dm:{userA}:{userB}` (sorted) — the other id is the peer.
  const dmPeerId = useMemo(() => {
    if (!channelKey.startsWith('dm:') || !user?.id) return null;
    return channelKey.slice(3).split(':').find((id) => id !== user.id) ?? null;
  }, [channelKey, user?.id]);
  const [peerChatKey, setPeerChatKey] = useState<string | null>(
    () => getCachedChatEncryptionState(channelKey)?.peerPublicKey ?? null,
  );
  const peerChatKeyRef = useRef<string | null>(null);
  peerChatKeyRef.current = peerChatKey;
  const [plainById, setPlainById] = useState<Record<string, string>>(() =>
    getCachedPlainMap(channelKey),
  );
  const plainByIdRef = useRef(plainById);
  plainByIdRef.current = plainById;
  const [failedDecryptIds, setFailedDecryptIds] = useState<
    Record<string, boolean>
  >({});
  const failedDecryptIdsRef = useRef(failedDecryptIds);
  failedDecryptIdsRef.current = failedDecryptIds;
  const sentPlainRef = useRef<Record<string, string>>({});
  const decryptingRef = useRef(false);
  const decryptAgainRef = useRef(false);
  const decryptAliveRef = useRef(true);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  // Media bubbles that are still uploading / sending / failed, keyed by the
  // optimistic message id (clientId). The bubble shows the picked file from
  // the device right away with a progress ring (WhatsApp-style) instead of
  // nothing-then-a-toast; message:new swaps it for the real row.
  const [uploads, setUploads] = useState<Record<string, PendingUpload>>({});
  const uploadJobsRef = useRef<Map<string, PendingUpload>>(new Map());
  // onPressMessage is declared before the upload helpers; route through a ref.
  const onPressPendingMediaRef = useRef<(clientId: string) => void>(() => {});
  const retryFailedTextRef = useRef<(msg: ChatMessage) => void>(() => {});
  const clearPendingUpload = useCallback((clientId: string) => {
    uploadJobsRef.current.delete(clientId);
    setUploads((prev) => {
      if (!prev[clientId]) return prev;
      const next = { ...prev };
      delete next[clientId];
      return next;
    });
  }, []);
  const patchPendingUpload = useCallback(
    (clientId: string, patch: Partial<PendingUpload>) => {
      const job = uploadJobsRef.current.get(clientId);
      if (!job) return;
      const next = { ...job, ...patch };
      uploadJobsRef.current.set(clientId, next);
      setUploads((prev) => ({ ...prev, [clientId]: next }));
    },
    [],
  );
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [draft, setDraft] = useState('');
  const [caret, setCaret] = useState(0);
  const [rosterMentionables, setRosterMentionables] = useState<ChatTeammate[]>(
    [],
  );
  const [guildMentionables, setGuildMentionables] = useState<ChatTeammate[]>(
    [],
  );
  const [loadedMemberCount, setLoadedMemberCount] = useState<number | null>(
    memberCount ?? null,
  );
  const [remotePins, setRemotePins] = useState<ChatMessage[]>([]);
  // Prefer the already-warm shared socket so we don't flash "Connecting…"
  // while history loads (WhatsApp-style: messages first, live layer silent).
  const [isConnected, setIsConnected] = useState(() =>
    chatApi.isChatSocketConnected(),
  );
  // Why the live socket isn't up (shown under "Connecting…" so it's diagnosable).
  const [connectError, setConnectError] = useState<string | null>(null);
  const [showAttach, setShowAttach] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [selectMoreOpen, setSelectMoreOpen] = useState(false);
  const [voiceNoteActive, setVoiceNoteActive] = useState(false);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [pollOpen, setPollOpen] = useState(false);
  const [receipts, setReceipts] = useState<ReadReceipt[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryReceipt[]>([]);
  const [viewerMedia, setViewerMedia] = useState<{
    type: 'IMAGE' | 'VIDEO';
    uri: string;
  } | null>(null);
  const [infoMessageId, setInfoMessageId] = useState<string | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [searchDraft, setSearchDraft] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [matchIds, setMatchIds] = useState<string[]>([]);
  const [matchIndex, setMatchIndex] = useState(0);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  // userId -> userName, for everyone currently typing in this channel.
  const [typingUsers, setTypingUsers] = useState<Map<string, string>>(new Map());
  const [peerPresence, setPeerPresence] = useState<UserPresence | null>(null);
  const onPeerPresenceChangeRef = useRef(onPeerPresenceChange);
  onPeerPresenceChangeRef.current = onPeerPresenceChange;
  useEffect(() => {
    onPeerPresenceChangeRef.current?.(peerPresence);
  }, [peerPresence]);
  useEffect(() => {
    return () => onPeerPresenceChangeRef.current?.(null);
  }, [channelKey]);
  const [reactionTarget, setReactionTarget] = useState<ChatMessage | null>(null);
  const [forwardTarget, setForwardTarget] = useState<ChatMessage | null>(null);
  const [shareClipOpen, setShareClipOpen] = useState(false);
  const [shareClipTarget, setShareClipTarget] = useState<ChatMessage | null>(null);
  // Which pinned message the top banner currently shows, when more than one
  // is pinned — cycled with the chevron, same idea as WhatsApp's pinned bar.
  const [pinnedCursor, setPinnedCursor] = useState(0);
  const typingActiveRef = useRef(false);
  const typingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const listRef = useRef<FlatList<ThreadRow>>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  const hasOlderRef = useRef(false);
  const searchRequestId = useRef(0);
  const searchInputRef = useRef<TextInput>(null);
  /** Stick to latest unless the user scrolls up to read history. */
  const stickToBottomRef = useRef(true);
  const initialScrollDoneRef = useRef(false);
  /** Hide list until first non-animated bottom pin — avoids top→bottom scroll flash. */
  const [listReady, setListReady] = useState(false);
  const [awayFromLatest, setAwayFromLatest] = useState(false);
  const [newWhileAway, setNewWhileAway] = useState(0);
  const openUnreadRef = useRef(Math.max(0, initialUnreadCount));
  const unreadLandedRef = useRef(false);
  const threadRowsRef = useRef<ThreadRow[]>([]);

  messagesRef.current = messages;
  hasOlderRef.current = hasOlderMessages;

  const threadRowsNewestFirst = useMemo(() => {
    const rows = invertedThreadRows(
      buildThreadRows(messages, {
        unreadCount: starredOnly ? 0 : openUnreadRef.current,
        formatDate,
      }),
    );
    threadRowsRef.current = rows;
    return rows;
  }, [messages, starredOnly, formatDate, initialUnreadCount]);

  const scrollToLatest = useCallback((animated = false) => {
    // inverted FlatList: offset 0 is the newest messages (visual bottom).
    const useAnim = animated && initialScrollDoneRef.current;
    requestAnimationFrame(() => {
      listRef.current?.scrollToOffset({ offset: 0, animated: useAnim });
    });
  }, []);

  const pinToBottom = useCallback(() => {
    scrollToLatest(false);
  }, [scrollToLatest]);

  const mentionables = useMemo(() => {
    if (channelKey === ORGANIZATION_CHANNEL) {
      const byId = new Map(
        [...guildMentionables, ...rosterMentionables].map((m) => [
          m.userId,
          m,
        ]),
      );
      return [...byId.values()];
    }
    if (isGuildChannelKey(channelKey)) return guildMentionables;
    if (isTeamChannelKey(channelKey)) return rosterMentionables;
    // DM: only the peer (their channelKey matches this DM room).
    return rosterMentionables.filter((m) => m.channelKey === channelKey);
  }, [channelKey, guildMentionables, rosterMentionables]);

  const avatarByUserId = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const m of [...rosterMentionables, ...guildMentionables]) {
      if (!map.has(m.userId)) map.set(m.userId, m.avatarUrl);
    }
    return map;
  }, [rosterMentionables, guildMentionables]);

  // @all is only a thing in a group chat (team roster / guild) — a DM
  // already has just the one other person.
  const knownIgns = useMemo(
    () => [
      ...(isGroup ? ['all'] : []),
      ...mentionables.map((m) => m.inGameName).filter((v): v is string => !!v),
    ],
    [mentionables, isGroup],
  );

  const mentionState = useMemo(
    () => activeMentionQuery(draft, caret),
    [draft, caret],
  );

  const mentionSuggestions = useMemo(() => {
    if (!mentionState) return [];
    const filtered = filterMentionables(mentionables, mentionState.query);
    if (!isGroup) return filtered;
    if (!'all'.startsWith(mentionState.query.toLowerCase())) return filtered;
    const allCandidate: ChatTeammate = {
      userId: '__all__',
      name: 'Everyone',
      avatarUrl: null,
      inGameName: 'all',
      channelKey,
    };
    return [allCandidate, ...filtered];
  }, [mentionState, mentionables, isGroup, channelKey]);


  useEffect(() => {
    let cancelled = false;
    chatApi
      .getChatChannels()
      .then((data) => {
        if (cancelled) return;
        const roster =
          data.rosterMentionables ?? data.mentionables ?? data.teammates ?? [];
        const guild = data.guildMentionables ?? [];
        setRosterMentionables(roster);
        setGuildMentionables(guild);
        const row = data.channels?.find((c) => c.channelKey === channelKey);
        if (row?.memberCount != null) setLoadedMemberCount(row.memberCount);
      })
      .catch(() => {
        if (!cancelled) {
          setRosterMentionables([]);
          setGuildMentionables([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [channelKey]);

  // `replace` = cold open (no local tip). `merge` = delta / reconnect — keep
  // older scrolled-in pages and only upsert by id (incoming wins).
  const applyHistory = useCallback(
    (incoming: ChatMessage[], mode: 'replace' | 'merge') => {
      const restored: Record<string, string> = {};
      for (const m of incoming) {
        const kept =
          (m.clientId &&
            (sentPlainRef.current[m.clientId] ||
              plainByIdRef.current[m.clientId])) ||
          sentPlainRef.current[m.id] ||
          plainByIdRef.current[m.id];
        if (kept && !isEncryptedPayload(kept)) {
          sentPlainRef.current[m.id] = kept;
          restored[m.id] = kept;
        }
      }
      if (Object.keys(restored).length) {
        plainByIdRef.current = { ...plainByIdRef.current, ...restored };
        setPlainById((prev) => ({ ...prev, ...restored }));
        setCachedPlainEntries(channelKey, restored);
      }
      setMessages((prev) => {
        const pending = prev.filter(
          (m) =>
            m.id.startsWith('pending:') &&
            !incoming.some((h) => h.clientId === m.id),
        );
        const byId = new Map<string, ChatMessage>();
        if (mode === 'merge') {
          for (const m of prev) {
            if (!m.id.startsWith('pending:')) byId.set(m.id, m);
          }
        }
        for (const m of incoming) byId.set(m.id, m);
        for (const m of pending) byId.set(m.id, m);
        return [...byId.values()].sort(
          (a, b) =>
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
        );
      });
      if (mode === 'replace') {
        setHasOlderMessages(
          incoming.length >= chatApi.CHAT_HISTORY_PAGE_SIZE,
        );
      }
    },
    [channelKey],
  );

  const persistHistory = useCallback(
    (rows: ChatMessage[]) => {
      const durable = rows.filter((m) => !m.id.startsWith('pending:'));
      if (!durable.length) return;
      const trimmed =
        durable.length > MAX_CACHED_CHAT_MESSAGES
          ? durable.slice(-MAX_CACHED_CHAT_MESSAGES)
          : durable;
      cacheSet(CacheKeys.chatHistory(channelKey, starredOnly), trimmed);
      void upsertLocalMessages(
        '',
        channelKey,
        trimmed as unknown as Array<Record<string, unknown>>,
      );
    },
    [channelKey, starredOnly],
  );

  useEffect(() => {
    decryptAliveRef.current = true;
    const cachedPlains = getCachedPlainMap(channelKey);
    plainByIdRef.current = cachedPlains;
    setPlainById(cachedPlains);
    sentPlainRef.current = {};
    failedDecryptIdsRef.current = {};
    setFailedDecryptIds({});
    return () => {
      decryptAliveRef.current = false;
    };
  }, [channelKey]);

  useEffect(() => {
    let cancelled = false;
    void preloadChatKeyPair().catch(() => undefined);
    if (!dmPeerId) {
      setPeerChatKey(null);
      return;
    }
    const cached = getCachedChatEncryptionState(channelKey);
    if (cached?.peerPublicKey) setPeerChatKey(cached.peerPublicKey);
    else setPeerChatKey(null);
    void (async () => {
      try {
        const state = await chatApi.getChatEncryption(channelKey);
        if (cancelled) return;
        const key = state.peerPublicKey ?? (await fetchPeerPublicKey(dmPeerId));
        if (!cancelled) {
          setPeerChatKey(key);
          setCachedChatEncryptionState(channelKey, {
            enabled: state.enabled,
            peerPublicKey: key,
          });
          // Retry any messages that failed with a stale key.
          failedDecryptIdsRef.current = {};
          setFailedDecryptIds({});
        }
      } catch {
        // Offline or transient error: keep the cached key/state so previously
        // cached messages keep decrypting cleanly without flashing ciphertext.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [channelKey, dmPeerId]);

  useEffect(() => {
    const run = async () => {
      if (decryptingRef.current) {
        decryptAgainRef.current = true;
        return;
      }
      decryptingRef.current = true;
      try {
        do {
          decryptAgainRef.current = false;
          const key = peerChatKeyRef.current;
          if (!key) break;
          const next: Record<string, string> = {};
          const failed: Record<string, boolean> = {};
          let newestPlain: { text: string; createdAt: string } | null = null;
          for (const message of messagesRef.current) {
            if (message.text && isEncryptedPayload(message.text)) {
              if (!plainByIdRef.current[message.id] && !next[message.id]) {
                const opened = await revealChatText(message.text, true, key);
                if (opened) {
                  next[message.id] = opened;
                  if (
                    !newestPlain ||
                    new Date(message.createdAt).getTime() >=
                      new Date(newestPlain.createdAt).getTime()
                  ) {
                    newestPlain = { text: opened, createdAt: message.createdAt };
                  }
                } else if (!failedDecryptIdsRef.current[message.id]) {
                  failed[message.id] = true;
                }
              }
            }
            if (
              message.replyTo &&
              message.replyTo.text &&
              isEncryptedPayload(message.replyTo.text) &&
              !plainByIdRef.current[message.replyTo.id] &&
              !next[message.replyTo.id]
            ) {
              const openedReply = await revealChatText(
                message.replyTo.text,
                true,
                key,
              );
              if (openedReply) next[message.replyTo.id] = openedReply;
              else if (!failedDecryptIdsRef.current[message.replyTo.id]) {
                failed[message.replyTo.id] = true;
              }
            }
          }
          if (decryptAliveRef.current && Object.keys(next).length) {
            plainByIdRef.current = { ...plainByIdRef.current, ...next };
            setPlainById((prev) => ({ ...prev, ...next }));
            setCachedPlainEntries(channelKey, next);
            if (newestPlain) {
              setCachedLastPreview(
                channelKey,
                newestPlain.text,
                newestPlain.createdAt,
              );
            }
          }
          if (decryptAliveRef.current && Object.keys(failed).length) {
            failedDecryptIdsRef.current = {
              ...failedDecryptIdsRef.current,
              ...failed,
            };
            setFailedDecryptIds((prev) => ({ ...prev, ...failed }));
          }
        } while (decryptAgainRef.current && decryptAliveRef.current);
      } finally {
        decryptingRef.current = false;
      }
    };
    void run();
  }, [messages, peerChatKey, channelKey]);

  const newestDurableId = useCallback((rows: ChatMessage[]) => {
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      const id = rows[i]?.id;
      if (id && !id.startsWith('pending:')) return id;
    }
    return undefined;
  }, []);

  const syncNewerThan = useCallback(
    async (afterId: string) => {
      let cursor = afterId;
      for (;;) {
        const page = await chatApi.getChatHistory(channelKey, undefined, {
          starredOnly,
          after: cursor,
        });
        if (!page.length) return;
        applyHistory(page, 'merge');
        if (page.length < chatApi.CHAT_HISTORY_PAGE_SIZE) return;
        const next = newestDurableId(page);
        if (!next || next === cursor) return;
        cursor = next;
      }
    },
    [applyHistory, channelKey, newestDurableId, starredOnly],
  );

  const refreshHistory = useCallback(async () => {
    try {
      const tipId = newestDurableId(messagesRef.current);
      if (tipId) {
        await syncNewerThan(tipId);
      } else {
        const history = await chatApi.getChatHistory(channelKey, undefined, {
          starredOnly,
        });
        applyHistory(history, 'replace');
      }
      await chatApi.markChatRead(channelKey).catch(() => undefined);
    } catch {
      /* keep existing rows */
    }
  }, [
    applyHistory,
    channelKey,
    newestDurableId,
    starredOnly,
    syncNewerThan,
  ]);

  useEffect(() => {
    setActiveChatChannel(channelKey);
    openUnreadRef.current = Math.max(0, initialUnreadCount);
    unreadLandedRef.current = false;
    stickToBottomRef.current = openUnreadRef.current <= 0;
    initialScrollDoneRef.current = false;
    setAwayFromLatest(openUnreadRef.current > 0);
    setNewWhileAway(0);
    setTypingUsers(new Map());
    setPeerPresence(null);
    // Paint local tip immediately — never blank the list when cache hits
    // (that opacity:0 flash was the flicker between channels / reopen).
    let cancelled = false;
    void (async () => {
      await hydrateQueryCache();
      if (cancelled) return;
      const cached = cacheGet<ChatMessage[]>(
        CacheKeys.chatHistory(channelKey, starredOnly),
      );
      const sqliteRows = starredOnly
        ? []
        : ((await loadLocalChannelMessages(
            channelKey,
          )) as unknown as ChatMessage[]);
      const queued = starredOnly
        ? []
        : pendingMessagesFromOutbox(
            await listOutboxForChannel(channelKey),
            { id: user?.id ?? '', name: user?.name },
          );
      if (cancelled) return;
      const local = mergeChatMessages(
        mergeChatMessages(cached ?? [], sqliteRows),
        queued,
      );
      const pendingQueued = queued.filter(
        (m) => !local.some((row) => row.clientId === m.id || row.id === m.id),
      );
      const painted = [...local, ...pendingQueued];
      if (painted.length) {
        applyHistory(painted, 'replace');
        initialScrollDoneRef.current = true;
        setListReady(true);
        return;
      }
      setMessages((prev) => {
        const pending = prev.filter(
          (m) => m.id.startsWith('pending:') && m.channelKey === channelKey,
        );
        return pending;
      });
      setListReady(
        messagesRef.current.some(
          (m) => m.id.startsWith('pending:') && m.channelKey === channelKey,
        ),
      );
    })();
    return () => {
      cancelled = true;
      setActiveChatChannel(null);
    };
  }, [applyHistory, channelKey, starredOnly, user?.id, user?.name]);

  // Keep disk/RAM warm so the next open paints without waiting on HTTP.
  useEffect(() => {
    if (!listReady || messages.length === 0) return;
    persistHistory(messages);
  }, [listReady, messages, persistHistory]);

  useEffect(() => {
    let cancelled = false;
    // Listener removers for the shared socket; run on unmount / channel change.
    const detach: Array<() => void> = [];

    const revealList = () => {
      if (cancelled) return;
      initialScrollDoneRef.current = true;
      setListReady(true);
    };

    setIsConnected(chatApi.isChatSocketConnected());
    setConnectError(null);

    const loadHistory = async () => {
      await hydrateQueryCache();
      if (cancelled) return;
      const historyKey = CacheKeys.chatHistory(channelKey, starredOnly);
      const cached = cacheGet<ChatMessage[]>(historyKey);
      const sqliteRows = starredOnly
        ? []
        : ((await loadLocalChannelMessages(
            channelKey,
          )) as unknown as ChatMessage[]);
      const queued = starredOnly
        ? []
        : pendingMessagesFromOutbox(
            await listOutboxForChannel(channelKey),
            { id: user?.id ?? '', name: user?.name },
          );
      if (cancelled) return;
      const local = [
        ...mergeChatMessages(cached ?? [], sqliteRows),
        ...queued.filter(
          (m) =>
            !(cached ?? []).some(
              (row) => row.clientId === m.id || row.id === m.id,
            ) &&
            !sqliteRows.some((row) => row.clientId === m.id || row.id === m.id),
        ),
      ];
      const hadCache = local.length > 0;
      if (hadCache && !cancelled) {
        stickToBottomRef.current = openUnreadRef.current <= 0;
        applyHistory(local, 'replace');
        revealList();
      }
      try {
        const afterId = hadCache ? newestDurableId(local) : undefined;
        if (afterId) {
          // Local tip already on screen — only pull what we don't have.
          await syncNewerThan(afterId);
        } else {
          const history = await chatApi.getChatHistory(channelKey, undefined, {
            starredOnly,
          });
          if (cancelled) return;
          stickToBottomRef.current = openUnreadRef.current <= 0;
          applyHistory(history, 'replace');
        }
        if (cancelled) return;
        await chatApi.markChatRead(channelKey).catch(() => undefined);
        chatApi.getReadReceipts(channelKey).then((r) => {
          if (!cancelled) setReceipts(r);
        }).catch(() => undefined);
        chatApi.getDeliveryReceipts(channelKey).then((d) => {
          if (!cancelled) setDeliveries(d);
        }).catch(() => undefined);
      } catch {
        /* keep cache / empty — still reveal */
      }
      if (!cancelled) {
        // inverted list already shows newest at the bottom — no scroll-to-end flash.
        revealList();
      }
    };

    const attachSocket = async () => {
      const token = await getToken();
      if (!token || cancelled) return;

      // Shared app socket: attach our listeners, detach them on unmount.
      const socket = chatApi.connectChatSocket(token);
      if (cancelled) return;
      socketRef.current = socket;
      const listen = (event: string, handler: (...args: any[]) => void) => {
        socket.on(event, handler);
        detach.push(() => socket.off(event, handler));
      };
      const joinChannel = () => {
        socket.emit('channel:join', { channelKey });
        // Loading this channel's history means it's been delivered to this
        // device — fire before channel:read so the two stay conceptually
        // distinct even though they land almost together in this flow.
        socket.emit('channel:delivered', { channelKey });
        // Also broadcasts "Seen" live to anyone else currently in this channel.
        socket.emit('channel:read', { channelKey });
        if (dmPeerId) {
          socket.emit(
            'presence:get',
            { userIds: [dmPeerId] },
            (ack: { ok?: boolean; presence?: Record<string, UserPresence> }) => {
              if (cancelled) return;
              const peer = ack?.presence?.[dmPeerId];
              if (ack?.ok && peer) setPeerPresence(peer);
            },
          );
        }
      };

      setIsConnected(socket.connected);
      if (socket.connected) joinChannel();

      listen('connect_error', (err: { message?: string } | undefined) => {
        setConnectError(err?.message || 'connection failed');
      });
      listen('connect', () => {
        setIsConnected(true);
        setConnectError(null);
        joinChannel();
        void flushOutbox().then((n) => {
          if (n > 0) void refreshHistory();
        });
        // Catch up anything sent while we were offline / between the first
        // history fetch and this join — otherwise a late opener sees the
        // push badge but an empty/stale thread until remount.
        void refreshHistory().then(() => {
          if (stickToBottomRef.current) scrollToLatest(false);
        });
      });
      listen('disconnect', () => setIsConnected(false));
      listen('message:new', (message: ChatMessage) => {
        // Every socket is joined to the org room regardless of which
        // channel screen is open, so this can fire for a channel other than
        // the one being viewed — still mark it delivered (the device got
        // it), just don't render it here or mark it read.
        socket.emit('channel:delivered', { channelKey: message.channelKey });
        if (message.channelKey && message.channelKey !== channelKey) return;
        if (message.clientId) {
          const kept =
            sentPlainRef.current[message.clientId] ||
            plainByIdRef.current[message.clientId];
          if (kept && !isEncryptedPayload(kept)) {
            sentPlainRef.current[message.id] = kept;
            plainByIdRef.current = {
              ...plainByIdRef.current,
              [message.id]: kept,
            };
            setPlainById((current) =>
              current[message.id] ? current : { ...current, [message.id]: kept },
            );
            setCachedPlainText(channelKey, message.id, kept);
            setCachedLastPreview(channelKey, kept, message.createdAt);
          }
        }
        setMessages((prev) => {
          if (prev.some((m) => m.id === message.id)) return prev;
          // Swap optimistic pending row (matched by clientId) for the real one.
          if (message.clientId) {
            const idx = prev.findIndex((m) => m.id === message.clientId);
            if (idx >= 0) {
              const kept =
                sentPlainRef.current[message.clientId] ??
                plainByIdRef.current[message.clientId] ??
                prev[idx]?.text;
              if (kept && !isEncryptedPayload(kept)) {
                sentPlainRef.current[message.id] = kept;
                setCachedPlainText(channelKey, message.id, kept);
                setCachedLastPreview(channelKey, kept, message.createdAt);
              }
              const next = prev.slice();
              next[idx] = message;
              return next;
            }
          }
          return [...prev, message];
        });
        if (message.clientId) clearPendingUpload(message.clientId);
        // Warm disk cache so reopen / scroll-back hits local pixels, not the CDN.
        const warmUri = chatApi.resolveChatMediaUrl(message.mediaUrl);
        if (message.mediaType === 'IMAGE' && warmUri) {
          void Image.prefetch(warmUri, 'memory-disk');
        }
        void chatApi.markChatRead(channelKey);
        socket.emit('channel:read', { channelKey });
      });
      listen(
        'poll:updated',
        (payload: {
          messageId?: string;
          channelKey?: string;
          poll?: ChatMessage['poll'];
        }) => {
          if (payload.channelKey && payload.channelKey !== channelKey) return;
          if (!payload.messageId) return;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === payload.messageId
                ? { ...m, poll: payload.poll ?? null }
                : m,
            ),
          );
        },
      );
      listen(
        'message:deleted',
        (payload: { channelKey?: string; ids?: string[] }) => {
          if (payload.channelKey && payload.channelKey !== channelKey) return;
          const ids = payload.ids ?? [];
          if (ids.length === 0) return;
          const idSet = new Set(ids);
          const deletedAt = new Date().toISOString();
          // Soft-delete: keep the row so everyone sees the placeholder.
          setMessages((prev) =>
            prev.map((m) =>
              idSet.has(m.id)
                ? {
                    ...m,
                    deleted: true,
                    deletedAt,
                    text: null,
                    mediaUrl: null,
                    mediaType: null,
                    editedAt: null,
                    forwarded: false,
                    reactions: [],
                  }
                : m,
            ),
          );
          setSelectedIds((prev) => {
            if (prev.size === 0) return prev;
            const next = new Set(prev);
            for (const id of ids) next.delete(id);
            return next;
          });
        },
      );
      listen(
        'message:edited',
        (payload: { channelKey?: string; message?: ChatMessage }) => {
          if (payload.channelKey && payload.channelKey !== channelKey) return;
          const msg = payload.message;
          if (!msg?.id) return;
          setMessages((prev) =>
            prev.map((m) => (m.id === msg.id ? { ...m, ...msg } : m)),
          );
        },
      );
      listen(
        'chat:read',
        (payload: { userId: string; userName: string; channelKey: string; lastReadAt: string }) => {
          if (payload.channelKey !== channelKey) return;
          if (payload.userId === user?.id) return;
          setReceipts((prev) => {
            const others = prev.filter((r) => r.userId !== payload.userId);
            return [...others, { userId: payload.userId, name: payload.userName, lastReadAt: payload.lastReadAt }];
          });
        },
      );
      listen(
        'chat:delivered',
        (payload: { userId: string; userName: string; channelKey: string; lastDeliveredAt: string }) => {
          if (payload.channelKey !== channelKey) return;
          if (payload.userId === user?.id) return;
          setDeliveries((prev) => {
            const others = prev.filter((d) => d.userId !== payload.userId);
            return [
              ...others,
              { userId: payload.userId, name: payload.userName, lastDeliveredAt: payload.lastDeliveredAt },
            ];
          });
        },
      );
      listen(
        'typing:update',
        (payload: { channelKey?: string; userId: string; userName: string; typing: boolean }) => {
          if (payload.channelKey !== channelKey) return;
          if (payload.userId === user?.id) return;
          setTypingUsers((prev) => {
            const next = new Map(prev);
            if (payload.typing) next.set(payload.userId, payload.userName);
            else next.delete(payload.userId);
            return next;
          });
        },
      );
      listen(
        'message:reaction',
        (payload: { messageId: string; reactions: ChatReaction[] }) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === payload.messageId ? { ...m, reactions: payload.reactions } : m,
            ),
          );
        },
      );
      listen(
        'presence:update',
        (payload: { userId: string; online: boolean; lastSeenAt: string | null }) => {
          if (!dmPeerId || payload.userId !== dmPeerId) return;
          setPeerPresence({ online: payload.online, lastSeenAt: payload.lastSeenAt });
        },
      );
    };

    // History + socket in parallel — don't block the live layer on HTTP.
    void loadHistory();
    void attachSocket();

    return () => {
      cancelled = true;
      const sock = socketRef.current;
      // Leaving the channel while still "typing" would otherwise leave
      // everyone else stuck seeing "X is typing…" forever.
      if (typingStopTimerRef.current) {
        clearTimeout(typingStopTimerRef.current);
        typingStopTimerRef.current = null;
      }
      if (typingActiveRef.current && sock?.connected) {
        sock.emit('typing:stop', { channelKey });
      }
      typingActiveRef.current = false;
      if (sock?.connected) {
        sock.emit('channel:leave', { channelKey });
      }
      // Keep the shared socket open for the rest of the app; only drop our listeners.
      for (const off of detach) off();
      detach.length = 0;
    };
  }, [
    applyHistory,
    channelKey,
    clearPendingUpload,
    dmPeerId,
    newestDurableId,
    pinToBottom,
    refreshHistory,
    scrollToLatest,
    starredOnly,
    syncNewerThan,
    user?.id,
  ]);

  // Background → leave presence (resume pushes). Foreground → rejoin + catch up.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      const sock = socketRef.current;
      if (state === 'active') {
        setActiveChatChannel(channelKey);
        if (sock?.connected) {
          sock.emit('channel:join', { channelKey });
        }
        void refreshHistory().then(() => {
          if (stickToBottomRef.current) scrollToLatest(false);
        });
        return;
      }
      if (state === 'background' || state === 'inactive') {
        setActiveChatChannel(null);
        if (sock?.connected) {
          sock.emit('channel:leave', { channelKey });
        }
      }
    });
    return () => sub.remove();
  }, [channelKey, refreshHistory, scrollToLatest]);

  // Network back / outbox drain: WhatsApp-style auto-send without a tap.
  useEffect(() => {
    const retry = () => {
      void flushOutbox().then((n) => {
        if (n > 0) void refreshHistory();
      });
    };
    const unsubNet = subscribeNetworkStatus((online) => {
      if (!online) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id.startsWith('pending:')
              ? { ...m, sendPending: true, sendFailed: false }
              : m,
          ),
        );
        return;
      }
      retry();
    });
    const unsubOutbox = subscribeOutbox((event) => {
      if (event.channelKey !== channelKey) return;
      if (event.sent) {
        void refreshHistory();
        return;
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === event.clientId
            ? {
                ...m,
                sendFailed: isOnline(),
                sendPending: !isOnline(),
              }
            : m,
        ),
      );
    });
    return () => {
      unsubNet();
      unsubOutbox();
    };
  }, [channelKey, refreshHistory]);

  const prevLenRef = useRef(0);
  useEffect(() => {
    const grew = messages.length > prevLenRef.current;
    prevLenRef.current = messages.length;
    // Don't yank to bottom while the user is hunting older search hits.
    if (searchActive && searchQuery) return;
    if (messages.length === 0) return;
    if (
      listReady &&
      openUnreadRef.current > 0 &&
      !unreadLandedRef.current &&
      !starredOnly
    ) {
      const idx = threadRowsRef.current.findIndex((row) => row.kind === 'unread');
      if (idx >= 0) {
        unreadLandedRef.current = true;
        stickToBottomRef.current = false;
        setAwayFromLatest(true);
        const land = () => {
          try {
            listRef.current?.scrollToIndex({
              index: idx,
              animated: false,
              viewPosition: 0.15,
            });
          } catch {
            /* web inverted lists can ignore scrollToIndex */
          }
          // Offset fallback: inverted newest-first rows sit ~72px apart.
          listRef.current?.scrollToOffset({
            offset: Math.max(0, idx * 72),
            animated: false,
          });
        };
        // Inverted lists often ignore the first scrollToIndex before rows measure.
        requestAnimationFrame(land);
        setTimeout(land, 80);
        setTimeout(land, 220);
        return;
      }
    }
    if (!stickToBottomRef.current) {
      if (grew) setNewWhileAway((n) => n + 1);
      return;
    }
    // First paint: silent pin. Later live messages: soft animated follow.
    scrollToLatest(initialScrollDoneRef.current);
  }, [messages.length, searchActive, searchQuery, scrollToLatest, listReady, starredOnly]);

  useEffect(() => {
    if (!searchActive) {
      setSearchDraft('');
      setSearchQuery('');
      setMatchIds([]);
      setMatchIndex(0);
      setHighlightId(null);
      setIsSearching(false);
      return;
    }
    const t = setTimeout(() => searchInputRef.current?.focus(), 80);
    return () => clearTimeout(t);
  }, [searchActive]);

  useEffect(() => {
    if (!searchActive) return;
    const handle = setTimeout(
      () => setSearchQuery(searchDraft.trim()),
      SEARCH_DEBOUNCE_MS,
    );
    return () => clearTimeout(handle);
  }, [searchDraft, searchActive]);

  const scrollToMessageId = useCallback((messageId: string) => {
    const index = threadIndexForMessage(threadRowsRef.current, messageId);
    if (index < 0) return false;
    setHighlightId(messageId);
    requestAnimationFrame(() => {
      try {
        listRef.current?.scrollToIndex({
          index,
          animated: true,
          viewPosition: 0.35,
        });
      } catch {
        listRef.current?.scrollToOffset({
          offset: Math.max(0, index * 72),
          animated: true,
        });
      }
    });
    return true;
  }, []);

  const ensureMessageLoaded = useCallback(
    async (messageId: string) => {
      if (messagesRef.current.some((m) => m.id === messageId)) return true;

      let guard = 20;
      while (hasOlderRef.current && guard-- > 0) {
        const oldestId = messagesRef.current[0]?.id;
        if (!oldestId) break;
        const older = await chatApi.getChatHistory(channelKey, oldestId);
        const next = [...older, ...messagesRef.current];
        messagesRef.current = next;
        setMessages(next);
        const more = older.length === chatApi.CHAT_HISTORY_PAGE_SIZE;
        hasOlderRef.current = more;
        setHasOlderMessages(more);
        if (next.some((m) => m.id === messageId)) return true;
        if (older.length === 0) break;
      }
      return messagesRef.current.some((m) => m.id === messageId);
    },
    [],
  );

  const jumpToMatch = useCallback(
    async (messageId: string | undefined) => {
      if (!messageId) {
        setHighlightId(null);
        return;
      }
      const loaded = await ensureMessageLoaded(messageId);
      if (!loaded) {
        setHighlightId(null);
        return;
      }
      // FlatList needs a beat after prepended rows settle.
      setTimeout(() => scrollToMessageId(messageId), 50);
    },
    [ensureMessageLoaded, scrollToMessageId],
  );

  useEffect(() => {
    if (!searchActive) return;
    if (!searchQuery) {
      setMatchIds([]);
      setMatchIndex(0);
      setHighlightId(null);
      setIsSearching(false);
      return;
    }

    const req = ++searchRequestId.current;
    setIsSearching(true);
    chatApi
      .searchChatMessages(channelKey, searchQuery)
      .then(async (hits) => {
        if (req !== searchRequestId.current) return;
        const ids = hits.map((h) => h.id);
        setMatchIds(ids);
        setMatchIndex(0);
        await jumpToMatch(ids[0]);
      })
      .catch(() => {
        if (req !== searchRequestId.current) return;
        setMatchIds([]);
        setMatchIndex(0);
        setHighlightId(null);
      })
      .finally(() => {
        if (req !== searchRequestId.current) return;
        setIsSearching(false);
      });
  }, [searchQuery, searchActive, channelKey, jumpToMatch]);

  const goToMatch = useCallback(
    (nextIndex: number) => {
      if (matchIds.length === 0) return;
      const wrapped =
        ((nextIndex % matchIds.length) + matchIds.length) % matchIds.length;
      setMatchIndex(wrapped);
      void jumpToMatch(matchIds[wrapped]);
    },
    [matchIds, jumpToMatch],
  );

  const receiptsForMessage = useCallback(
    (messageId: string | null) => {
      const message = messages.find((m) => m.id === messageId);
      if (!message) return { seenBy: [] as ReadReceipt[], deliveredTo: [] as DeliveryReceipt[] };
      const sentAt = new Date(message.createdAt).getTime();
      return {
        seenBy: receipts.filter((r) => new Date(r.lastReadAt).getTime() >= sentAt),
        deliveredTo: deliveries.filter(
          (d) => new Date(d.lastDeliveredAt).getTime() >= sentAt,
        ),
      };
    },
    [messages, receipts, deliveries],
  );

  const infoReceipts = useMemo(
    () => receiptsForMessage(infoMessageId),
    [receiptsForMessage, infoMessageId],
  );

  // Members this message hasn't reached yet — everyone expected in the
  // channel minus whoever already shows as delivered or read. Groups use
  // mentionables; DMs fall back to the peer id + best-known name.
  const infoPending = useMemo(() => {
    const accountedFor = new Set([
      ...infoReceipts.deliveredTo.map((d) => d.userId),
      ...infoReceipts.seenBy.map((r) => r.userId),
    ]);
    let candidates = mentionables.map((m) => ({
      userId: m.userId,
      name: m.name,
    }));
    if (!isGroup && candidates.length === 0 && dmPeerId) {
      const fromMsg = messages.find((m) => m.senderId === dmPeerId)?.senderName;
      candidates = [{ userId: dmPeerId, name: fromMsg || 'Member' }];
    }
    return candidates.filter((m) => !accountedFor.has(m.userId));
  }, [isGroup, mentionables, infoReceipts, dmPeerId, messages]);

  // Fresh receipts whenever Message Info opens (and every few seconds while
  // open) so the sheet doesn't show stale delivered/read after a peer ACKed
  // while this screen was idle.
  useEffect(() => {
    if (!infoMessageId) return;
    let cancelled = false;
    const refresh = () => {
      void Promise.all([
        chatApi.getReadReceipts(channelKey),
        chatApi.getDeliveryReceipts(channelKey),
      ])
        .then(([r, d]) => {
          if (cancelled) return;
          setReceipts(r);
          setDeliveries(d);
        })
        .catch(() => undefined);
    };
    refresh();
    const timer = setInterval(refresh, 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [infoMessageId, channelKey]);

  const groupOtherCount = useMemo(() => {
    const groupOthers =
      mentionables.length > 0
        ? mentionables.length
        : Math.max(0, (loadedMemberCount ?? memberCount ?? 1) - 1);
    return isGroup ? groupOthers : 1;
  }, [isGroup, mentionables, loadedMemberCount, memberCount]);

  // single tick (sent) -> double grey (delivered) -> double blue (seen).
  // In a group (org/guild) chat this must mean ALL other members, not just
  // one — same as WhatsApp groups. `mentionables` is already "every other
  // member of this channel" (self excluded server-side), so it's the right
  // denominator with no extra plumbing. A DM only ever has one other member.
  const tickInfoForMessage = useCallback(
    (message: ChatMessage): {
      state: 'sent' | 'delivered' | 'seen';
      label: string;
    } => {
      const sentAt = new Date(message.createdAt).getTime();
      const seenCount = receipts.filter(
        (r) => new Date(r.lastReadAt).getTime() >= sentAt,
      ).length;
      const deliveredCount = deliveries.filter(
        (d) => new Date(d.lastDeliveredAt).getTime() >= sentAt,
      ).length;
      if (groupOtherCount > 0 && seenCount >= groupOtherCount) {
        return {
          state: 'seen',
          label: isGroup ? `Seen by ${seenCount}` : 'Seen',
        };
      }
      if (groupOtherCount > 0 && deliveredCount >= groupOtherCount) {
        return {
          state: 'delivered',
          label: isGroup ? `Delivered to ${deliveredCount}` : 'Delivered',
        };
      }
      return { state: 'sent', label: 'Sent' };
    },
    [deliveries, groupOtherCount, isGroup, receipts],
  );

  // `messages` is already chronological (oldest -> newest) — same order the
  // pinned banner cycles through.
  const pinnedMessages = useMemo(() => {
    const byId = new Map<string, ChatMessage>();
    for (const m of remotePins) byId.set(m.id, m);
    for (const m of messages) {
      if (m.pinned) byId.set(m.id, m);
      else if (byId.has(m.id) && m.pinned === false) byId.delete(m.id);
    }
    return [...byId.values()];
  }, [messages, remotePins]);

  const refreshPins = useCallback(() => {
    void chatApi
      .listPinnedMessages(channelKey)
      .then((rows) => setRemotePins(rows ?? []))
      .catch(() => undefined);
  }, [channelKey]);

  useEffect(() => {
    setRemotePins([]);
    refreshPins();
  }, [refreshPins]);

  useEffect(() => {
    setPinnedCursor((c) =>
      pinnedMessages.length === 0 ? 0 : Math.min(c, pinnedMessages.length - 1),
    );
  }, [pinnedMessages.length]);

  const pinnedPreviewFor = useCallback((m: ChatMessage | undefined) => {
    if (!m) return '';
    if (m.deleted || m.deletedAt) return 'This message has been deleted';
    if (m.viewOnce) return 'View once photo';
    if (m.encrypted || isEncryptedPayload(m.text)) {
      return (
        visibleChatPlain(m, plainById, sentPlainRef.current)?.trim() ||
        (failedDecryptIds[m.id] ? 'Unable to decrypt' : '…')
      );
    }
    if (m.text?.trim()) return m.text.trim();
    if (m.mediaType === 'VIDEO') return 'Video';
    if (m.mediaType === 'AUDIO') return 'Voice note';
    if (m.mediaType === 'FILE') return 'Document';
    if (m.mediaType === 'IMAGE') return 'Photo';
    return '';
  }, [failedDecryptIds, plainById]);

  const selectedList = useMemo(
    () => messages.filter((m) => selectedIds.has(m.id)),
    [messages, selectedIds],
  );

  const allSelectedAreMine = useMemo(
    () =>
      selectedList.length > 0 &&
      selectedList.every((m) => m.senderId === user?.id),
    [selectedList, user?.id],
  );

  const canShowInfo =
    selectedList.length === 1 &&
    selectedList[0]?.senderId === user?.id &&
    !selectedList[0].id.startsWith('pending:') &&
    !selectedList[0].deleted &&
    !selectedList[0].deletedAt;

  const canReply =
    selectedList.length === 1 &&
    !selectedList[0].id.startsWith('pending:') &&
    !selectedList[0].deleted &&
    !selectedList[0].deletedAt;

  const copyPayload = useMemo(() => {
    const rows = selectedList.flatMap((msg) => {
      if (msg.deleted || msg.deletedAt) return [];
      const body = msg.poll
        ? [msg.poll.question, ...msg.poll.options.map((option) => option.text)]
            .map((line) => line.trim())
            .filter(Boolean)
            .join('\n')
        : msg.encrypted
          ? (visibleChatPlain(msg, plainById, sentPlainRef.current)?.trim() ?? '')
          : (msg.text?.trim() ?? '');
      if (!body) return [];
      return [{ name: msg.senderName, body }];
    });
    if (rows.length === 0) return '';
    if (rows.length === 1) return rows[0].body;
    return rows.map((row) => `${row.name}: ${row.body}`).join('\n\n');
  }, [plainById, selectedList]);
  const canCopy = copyPayload.length > 0;

  // WhatsApp-style: group message from someone else → continue in their DM.
  const canReplyPrivately =
    !!onReplyPrivately &&
    isGroup &&
    canReply &&
    !!selectedList[0] &&
    selectedList[0].senderId !== user?.id;

  // Edit only while nobody else has read it (client hint; server enforces).
  const canEdit = useMemo(() => {
    if (selectedList.length !== 1) return false;
    const msg = selectedList[0];
    if (msg.senderId !== user?.id) return false;
    if (msg.id.startsWith('pending:')) return false;
    if (msg.deleted || msg.deletedAt) return false;
    if (msg.encrypted) return false;
    if (!msg.text?.trim()) return false;
    const { seenBy } = receiptsForMessage(msg.id);
    return seenBy.length === 0;
  }, [receiptsForMessage, selectedList, user?.id]);

  const exitSelectMode = useCallback(() => {
    setSelectMode(false);
    setSelectedIds(new Set());
    setSelectMoreOpen(false);
  }, []);

  const onCopySelected = useCallback(async () => {
    if (!copyPayload) return;
    await Clipboard.setStringAsync(copyPayload);
    emitToast('Copied');
    exitSelectMode();
  }, [copyPayload, exitSelectMode]);

  // Selection owns the chrome (top action bar + ⋮ sheet). Hide the composer
  // so the overflow sheet never stacks under the Message / mic row.
  useEffect(() => {
    if (!selectMode) return;
    Keyboard.dismiss();
    setShowAttach(false);
    setShowEmoji(false);
    setVoiceNoteActive(false);
  }, [selectMode]);

  const toggleSelect = useCallback(
    (msg: ChatMessage) => {
      // Soft-deleted rows are placeholders — no select actions on them.
      if (msg.deleted || msg.deletedAt) return;
      const mine = user?.id;
      const isMine = !!mine && msg.senderId === mine;
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(msg.id)) {
          next.delete(msg.id);
        } else if (isMine) {
          // Multi-select only among your own messages (delete-for-everyone).
          // Drop any previously selected peer messages first.
          for (const id of [...next]) {
            const row = messages.find((m) => m.id === id);
            if (row && row.senderId !== mine) next.delete(id);
          }
          next.add(msg.id);
        } else {
          // Peer message: single-select only (reply / star / forward) —
          // never batch-select someone else's bubbles for delete.
          next.clear();
          next.add(msg.id);
        }
        if (next.size === 0) setSelectMode(false);
        else setSelectMode(true);
        return next;
      });
    },
    [messages, user?.id],
  );

  const onLongPressMessage = useCallback(
    (msg: ChatMessage) => {
      if (msg.deleted || msg.deletedAt) return;
      if (selectMode) {
        toggleSelect(msg);
        return;
      }
      setSelectMode(true);
      setSelectedIds(new Set([msg.id]));
    },
    [selectMode, toggleSelect],
  );

  const onPressMessage = useCallback(
    (msg: ChatMessage) => {
      if (uploadJobsRef.current.has(msg.id)) {
        onPressPendingMediaRef.current(msg.id);
        return;
      }
      if (msg.sendFailed && msg.clientId) {
        retryFailedTextRef.current(msg);
        return;
      }
      if (!selectMode) return;
      // While batch-selecting your own messages, taps on peer bubbles are
      // ignored so delete selection can't accidentally mix in theirs.
      if (
        msg.senderId !== user?.id &&
        selectedList.length > 0 &&
        selectedList.every((m) => m.senderId === user?.id)
      ) {
        return;
      }
      toggleSelect(msg);
    },
    [selectMode, selectedList, toggleSelect, user?.id],
  );

  const onDeleteSelected = useCallback(async () => {
    if (!allSelectedAreMine || selectedList.length === 0) return;
    const pendingIds = selectedList
      .filter((m) => m.id.startsWith('pending:'))
      .map((m) => m.id);
    const realIds = selectedList
      .filter((m) => !m.id.startsWith('pending:'))
      .map((m) => m.id);
    const removeIds = [...pendingIds, ...realIds];
    for (const id of pendingIds) clearPendingUpload(id);
    const deletedAt = new Date().toISOString();
    // Pending uploads never reached the server — drop them. Real messages
    // become soft-deleted placeholders for everyone.
    setMessages((prev) =>
      prev
        .filter((m) => !pendingIds.includes(m.id))
        .map((m) =>
          realIds.includes(m.id)
            ? {
                ...m,
                deleted: true,
                deletedAt,
                text: null,
                mediaUrl: null,
                mediaType: null,
                editedAt: null,
                forwarded: false,
                reactions: [],
              }
            : m,
        ),
    );
    exitSelectMode();
    if (realIds.length === 0) return;
    try {
      const socket = socketRef.current;
      if (socket?.connected) {
        socket.emit('message:delete', { ids: realIds });
      } else {
        await chatApi.deleteMessages(realIds);
      }
    } catch {
      // Keep already-loaded pages; merge a fresh tip instead of replacing
      // the whole conversation (that jumped scroll and dropped older rows).
      void chatApi.getChatHistory(channelKey).then((history) => {
        applyHistory(history, 'merge');
      });
    }
  }, [
    allSelectedAreMine,
    applyHistory,
    channelKey,
    clearPendingUpload,
    exitSelectMode,
    selectedList,
  ]);

  const onInfoSelected = useCallback(() => {
    if (!canShowInfo) return;
    setInfoMessageId(selectedList[0].id);
    exitSelectMode();
  }, [canShowInfo, exitSelectMode, selectedList]);

  const onReplySelected = useCallback(() => {
    if (!canReply) return;
    setEditingId(null);
    setReplyTo(selectedList[0]);
    exitSelectMode();
  }, [canReply, exitSelectMode, selectedList]);

  const onReplyPrivatelySelected = useCallback(() => {
    if (!canReplyPrivately || !selectedList[0]) return;
    const msg = selectedList[0];
    exitSelectMode();
    onReplyPrivately?.(msg);
  }, [canReplyPrivately, exitSelectMode, onReplyPrivately, selectedList]);

  // Seed quote bar when hub navigates here after Reply Privately.
  useEffect(() => {
    if (!initialReplyTo) return;
    setEditingId(null);
    setReplyTo(initialReplyTo);
    onConsumedInitialReply?.();
  }, [initialReplyTo, onConsumedInitialReply]);

  const onReactSelected = useCallback(() => {
    if (!canReply) return;
    setReactionTarget(selectedList[0]);
    exitSelectMode();
  }, [canReply, exitSelectMode, selectedList]);

  const onSharePressSelected = useCallback(() => {
    if (!canReply) return;
    setShareClipTarget(selectedList[0]);
    setShareClipOpen(true);
  }, [canReply, selectedList]);

  const onShareOutside = useCallback(async () => {
    const msg = shareClipTarget;
    setShareClipOpen(false);
    setShareClipTarget(null);
    exitSelectMode();
    if (!msg) return;
    const mediaUrl = msg.viewOnce
      ? null
      : chatApi.resolveChatMediaUrl(msg.mediaUrl) ||
        uploads[msg.id]?.asset.uri ||
        null;
    try {
      await shareChatMessageExternally({
        text: msg.viewOnce
          ? 'View once photo'
          : msg.encrypted || isEncryptedPayload(msg.text)
            ? visibleChatPlain(msg, plainById, sentPlainRef.current) ||
              (failedDecryptIds[msg.id] ? 'Unable to decrypt' : '')
            : msg.text,
        mediaUrl,
        mediaType: msg.viewOnce ? null : msg.mediaType,
      });
    } catch {
      emitToast('Could not share');
    }
  }, [exitSelectMode, failedDecryptIds, plainById, shareClipTarget, uploads]);

  const onForwardFromShareClip = useCallback(() => {
    const msg = shareClipTarget;
    setShareClipOpen(false);
    setShareClipTarget(null);
    if (!msg) return;
    setForwardTarget(msg);
    exitSelectMode();
  }, [exitSelectMode, shareClipTarget]);

  const onEditSelected = useCallback(() => {
    if (!canEdit) return;
    const msg = selectedList[0];
    setReplyTo(null);
    setEditingId(msg.id);
    setDraft(msg.text ?? '');
    setCaret((msg.text ?? '').length);
    exitSelectMode();
  }, [canEdit, exitSelectMode, selectedList]);

  const canPinStar =
    selectedList.length === 1 && !selectedList[0].id.startsWith('pending:');

  const onPinSelected = useCallback(async () => {
    if (!canPinStar) return;
    const msg = selectedList[0];
    const next = !msg.pinned;
    setMessages((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, pinned: next } : m)),
    );
    exitSelectMode();
    try {
      await chatApi.setMessagePinned(channelKey, msg.id, next);
      refreshPins();
    } catch {
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, pinned: !next } : m)),
      );
      emitToast('Could not update pin');
    }
  }, [canPinStar, channelKey, exitSelectMode, refreshPins, selectedList]);

  const onStarSelected = useCallback(async () => {
    if (!canPinStar) return;
    const msg = selectedList[0];
    const next = !msg.starred;
    setMessages((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, starred: next } : m)),
    );
    exitSelectMode();
    try {
      await chatApi.setMessageStarred(channelKey, msg.id, next);
    } catch {
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, starred: !next } : m)),
      );
      emitToast('Could not update star');
    }
  }, [canPinStar, channelKey, exitSelectMode, selectedList]);

  const canSaveToGallery =
    selectedList.length === 1 &&
    (selectedList[0].mediaType === 'IMAGE' || selectedList[0].mediaType === 'VIDEO') &&
    !selectedList[0].viewOnce &&
    !!(
      chatApi.resolveChatMediaUrl(selectedList[0].mediaUrl) ||
      uploads[selectedList[0].id]?.asset.uri
    );

  const onSaveSelectedToGallery = useCallback(async () => {
    if (!canSaveToGallery) return;
    const msg = selectedList[0];
    const type = msg.mediaType === 'VIDEO' ? 'VIDEO' : 'IMAGE';
    const uri =
      chatApi.resolveChatMediaUrl(msg.mediaUrl) ||
      uploads[msg.id]?.asset.uri ||
      null;
    if (!uri) return;
    exitSelectMode();
    try {
      await saveMediaToGallery(uri, type);
    } catch {
      emitToast('Could not save to gallery');
    }
  }, [canSaveToGallery, exitSelectMode, selectedList, uploads]);

  const onLoadOlder = useCallback(async () => {
    if (!hasOlderMessages || isLoadingOlder || messages.length === 0) return;
    setIsLoadingOlder(true);
    try {
      const older = await chatApi.getChatHistory(channelKey, messages[0].id);
      setMessages((prev) => [...older, ...prev]);
      setHasOlderMessages(older.length === chatApi.CHAT_HISTORY_PAGE_SIZE);
    } finally {
      setIsLoadingOlder(false);
    }
  }, [channelKey, hasOlderMessages, isLoadingOlder, messages]);

  const waitForSocket = useCallback(async () => {
    const socket = socketRef.current;
    if (!socket) return null;
    if (socket.connected) return socket;
    // With no data connection the 8s reconnect window below can only ever
    // time out — give up now so the bubble flips to "failed" (and offers
    // retry) immediately instead of after an eight-second stall.
    if (!isOnline()) return null;
    return new Promise<typeof socket | null>((resolve) => {
      const timer = setTimeout(() => {
        socket.off('connect', onConnect);
        resolve(socket.connected ? socket : null);
      }, 8000);
      const onConnect = () => {
        clearTimeout(timer);
        resolve(socket);
      };
      socket.once('connect', onConnect);
      // Gallery/camera backgrounds the app and often drops the socket —
      // nudge a reconnect before we try to post the media message.
      try {
        socket.connect();
      } catch {
        /* ignore */
      }
    });
  }, []);

  const emitMessage = useCallback(
    async (payload: {
      text?: string;
      mediaUrl?: string;
      mediaType?: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE';
      clientId?: string;
      replyToId?: string;
      viewOnce?: boolean;
    }): Promise<{ ok: boolean; id?: string }> => {
      const rawPlain = payload.text;
      const text = payload.text;
      if (payload.clientId && text?.trim() && !isEncryptedPayload(text)) {
        sentPlainRef.current[payload.clientId] = text;
        setCachedPlainText(channelKey, payload.clientId, text);
      }
      // Offline: stay quietly in the SQLite outbox (clock icon) until reconnect.
      if (!isOnline()) {
        return { ok: false };
      }
      const socket = await waitForSocket();
      if (!socket?.connected) {
        if (isOnline()) {
          emitToast('Chat disconnected — try again in a moment');
        }
        return { ok: false };
      }
      // Server acks { ok, id } (or { ok: false, error }). A dropped socket or
      // a server-side rejection used to vanish silently; now the caller can
      // keep the bubble in a "failed" state with retry.
      return new Promise<{ ok: boolean; id?: string }>((resolve) => {
        socket
          .timeout(15_000)
          .emit(
            'message:send',
            { channelKey, ...payload, text, viewOnce: payload.viewOnce },
            (err: unknown, ack?: { ok?: boolean; id?: string; error?: string }) => {
              if (err) {
                if (isOnline()) {
                  emitToast('Message not confirmed — check your connection');
                }
                resolve({ ok: false });
                return;
              }
              if (ack && ack.ok === false) {
                emitToast(ack.error || 'Could not send message');
                resolve({ ok: false });
                return;
              }
              if (ack?.id && rawPlain?.trim() && !isEncryptedPayload(rawPlain)) {
                sentPlainRef.current[ack.id] = rawPlain;
                plainByIdRef.current = {
                  ...plainByIdRef.current,
                  [ack.id]: rawPlain,
                };
                setPlainById((prev) =>
                  prev[ack.id!] ? prev : { ...prev, [ack.id!]: rawPlain },
                );
                setCachedPlainText(channelKey, ack.id, rawPlain);
                setCachedLastPreview(channelKey, rawPlain);
              }
              resolve({ ok: true, id: ack?.id });
            },
          );
      });
    },
    [channelKey, dmPeerId, waitForSocket],
  );

  // Debounced typing:start, auto-clearing typing:stop after a pause — mirrors
  // WhatsApp's "stops showing typing… a few seconds after you stop typing".
  const notifyTyping = useCallback(() => {
    const socket = socketRef.current;
    if (!socket?.connected) return;
    if (!typingActiveRef.current) {
      typingActiveRef.current = true;
      socket.emit('typing:start', { channelKey });
    }
    if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
    typingStopTimerRef.current = setTimeout(() => {
      typingStopTimerRef.current = null;
      typingActiveRef.current = false;
      socketRef.current?.emit('typing:stop', { channelKey });
    }, 3000);
  }, [channelKey]);

  const clearTypingNow = useCallback(() => {
    if (typingStopTimerRef.current) {
      clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    if (typingActiveRef.current) {
      typingActiveRef.current = false;
      socketRef.current?.emit('typing:stop', { channelKey });
    }
  }, [channelKey]);

  const onToggleReaction = useCallback((messageId: string, emoji: string) => {
    const socket = socketRef.current;
    if (!socket?.connected) {
      emitToast('Chat disconnected — try again in a moment');
      return;
    }
    socket
      .timeout(8000)
      .emit(
        'message:react',
        { messageId, emoji },
        (err: unknown, ack?: { ok?: boolean; reactions?: ChatReaction[]; error?: string }) => {
          if (err || !ack?.ok) {
            emitToast(ack?.error || 'Could not react');
            return;
          }
          setMessages((prev) =>
            prev.map((m) => (m.id === messageId ? { ...m, reactions: ack.reactions } : m)),
          );
        },
      );
  }, []);

  const onForwardSelected = useCallback(
    async (toChannelKeys: string[]) => {
      const target = forwardTarget;
      if (!target) return;
      const socket = await waitForSocket();
      if (!socket?.connected) {
        throw new Error('Chat disconnected — try again in a moment');
      }
      await new Promise<void>((resolve, reject) => {
        socket
          .timeout(15_000)
          .emit(
            'message:forward',
            { messageId: target.id, toChannelKeys },
            (
              err: unknown,
              ack?: { ok?: boolean; error?: string; results?: Array<{ channelKey: string; ok: boolean; error?: string }> },
            ) => {
              if (err || !ack?.ok) {
                reject(new Error(ack?.error || 'Could not forward'));
                return;
              }
              const results = ack.results ?? [];
              if (results.length > 0 && results.every((r) => !r.ok)) {
                reject(new Error(results[0]?.error || 'Could not forward'));
                return;
              }
              resolve();
            },
          );
      });
      emitToast('Message forwarded');
    },
    [forwardTarget, waitForSocket],
  );

  retryFailedTextRef.current = (msg: ChatMessage) => {
    const clientId = msg.clientId ?? msg.id;
    if (!clientId.startsWith('pending:')) return;
    setMessages((prev) =>
      prev.map((m) =>
        m.id === clientId ? { ...m, sendFailed: false, sendPending: true } : m,
      ),
    );
    void flushOutbox().then((n) => {
      if (n > 0) {
        void refreshHistory();
        return;
      }
      if (!isOnline()) return;
      void emitMessage({
        text: msg.text ?? undefined,
        clientId,
        replyToId: msg.replyToId ?? undefined,
      }).then((res) => {
        if (res.ok) {
          void removeOutbox(clientId);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === clientId
                ? {
                    ...m,
                    id: res.id && !prev.some((x) => x.id === res.id) ? res.id : m.id,
                    clientId,
                    sendPending: false,
                    sendFailed: false,
                  }
                : m,
            ),
          );
          return;
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.id === clientId
              ? { ...m, sendFailed: isOnline(), sendPending: !isOnline() }
              : m,
          ),
        );
      });
    });
  };

  const onSend = useCallback(() => {
    const text = draft.trim();
    if (!text || !user) return;
    // Confirms the tap landed before the bubble animates in — the send
    // button sits under the thumb, where the eye usually isn't.
    haptic('light');

    // Edit path — update in place instead of sending a new bubble.
    if (editingId) {
      const id = editingId;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === id
            ? { ...m, text, editedAt: new Date().toISOString() }
            : m,
        ),
      );
      setDraft('');
      setCaret(0);
      setEditingId(null);
      clearTypingNow();
      const socket = socketRef.current;
      if (socket?.connected) {
        socket.emit('message:edit', { id, text });
      } else {
        void chatApi.editMessage(id, text).catch(() => {
          emitToast('Could not edit message');
          void refreshHistory();
        });
      }
      return;
    }

    const clientId = `pending:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
    const parent = replyTo;
    const optimistic: ChatMessage = {
      id: clientId,
      channelKey,
      senderId: user.id,
      senderName: user.name ?? 'You',
      senderRole: null,
      senderIsOwner: false,
      text,
      mediaUrl: null,
      mediaType: null,
      createdAt: new Date().toISOString(),
      clientId,
      sendPending: true,
      replyToId: parent?.id ?? null,
      replyTo: parent
        ? {
            id: parent.id,
            text:
              parent.encrypted || isEncryptedPayload(parent.text)
                ? visibleChatPlain(parent, plainById, sentPlainRef.current) ||
                  (failedDecryptIds[parent.id] ? 'Unable to decrypt' : '…')
                : parent.viewOnce
                  ? 'View once photo'
                  : parent.text,
            senderName: parent.senderName,
            mediaType: parent.mediaType,
          }
        : null,
    };
    // Show immediately so the sender never sees a vanished bubble while
    // waiting for message:new (or if the echo is dropped).
    sentPlainRef.current[clientId] = text;
    setCachedPlainText(channelKey, clientId, text);
    setCachedLastPreview(channelKey, text, optimistic.createdAt);
    stickToBottomRef.current = true;
    setListReady(true);
    setMessages((prev) =>
      prev.some((m) => m.id === clientId) ? prev : [...prev, optimistic],
    );
    setDraft('');
    setCaret(0);
    setReplyTo(null);
    clearTypingNow();
    void enqueueOutbox({
      id: clientId,
      channelKey,
      clientId,
      text,
      mediaUri: null,
      mediaType: null,
      mediaFileName: null,
      replyToId: parent?.id ?? null,
      createdAt: optimistic.createdAt,
    });
    // Offline: keep cleanly queued with clock icon; auto-flushes on reconnect.
    if (!isOnline()) return;
    void emitMessage({
      text,
      clientId,
      replyToId: parent?.id,
    }).then((res) => {
      if (res.ok) {
        void removeOutbox(clientId);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === clientId
              ? {
                  ...m,
                  id: res.id && !prev.some((x) => x.id === res.id) ? res.id : m.id,
                  clientId,
                  sendPending: false,
                  sendFailed: false,
                }
              : m,
          ),
        );
        return;
      }
      if (!isOnline()) return;
      void flushOutbox().then((sentCount) => {
        if (sentCount > 0) {
          void refreshHistory();
          return;
        }
        const stillOnline = isOnline();
        setMessages((prev) =>
          prev.map((m) =>
            m.id === clientId
              ? { ...m, sendFailed: stillOnline, sendPending: !stillOnline }
              : m,
          ),
        );
      });
    });
  }, [channelKey, clearTypingNow, draft, editingId, emitMessage, failedDecryptIds, plainById, refreshHistory, replyTo, user]);

  const pickMention = useCallback(
    (mate: ChatTeammate) => {
      if (!mentionState || !mate.inGameName) return;
      const { text, caret: nextCaret } = insertMention(
        draft,
        caret,
        mentionState.start,
        mate.inGameName,
      );
      setDraft(text);
      setCaret(nextCaret);
    },
    [mentionState, draft, caret],
  );

  const onPickStickerEmoji = useCallback(
    (emoji: string) => {
      setShowAttach(false);
      if (!user) return;
      const clientId = `pending:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
      const optimistic: ChatMessage = {
        id: clientId,
        channelKey,
        senderId: user.id,
        senderName: user.name ?? 'You',
        senderRole: null,
        senderIsOwner: false,
        text: emoji,
        mediaUrl: null,
        mediaType: null,
        createdAt: new Date().toISOString(),
        clientId,
        sendPending: true,
      };
      sentPlainRef.current[clientId] = emoji;
      setCachedPlainText(channelKey, clientId, emoji);
      stickToBottomRef.current = true;
      setMessages((prev) =>
        prev.some((m) => m.id === clientId) ? prev : [...prev, optimistic],
      );
      void enqueueOutbox({
        id: clientId,
        channelKey,
        clientId,
        text: emoji,
        mediaUri: null,
        mediaType: null,
        mediaFileName: null,
        replyToId: null,
        createdAt: optimistic.createdAt,
      });
      if (!isOnline()) return;
      void emitMessage({ text: emoji, clientId }).then((res) => {
        if (res.ok) {
          void removeOutbox(clientId);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === clientId
                ? {
                    ...m,
                    id: res.id && !prev.some((x) => x.id === res.id) ? res.id : m.id,
                    clientId,
                    sendPending: false,
                    sendFailed: false,
                  }
                : m,
            ),
          );
          return;
        }
        if (!isOnline()) return;
        void flushOutbox().then((sentCount) => {
          if (sentCount > 0) {
            void refreshHistory();
            return;
          }
          const stillOnline = isOnline();
          setMessages((prev) =>
            prev.map((m) =>
              m.id === clientId
                ? { ...m, sendFailed: stillOnline, sendPending: !stillOnline }
                : m,
            ),
          );
        });
      });
    },
    [channelKey, emitMessage, refreshHistory, user],
  );

  /**
   * Upload the picked file, then send the message — driving the bubble's
   * progress ring the whole way. Safe to call again for a retry.
   */
  const runPendingUpload = useCallback(
    async (clientId: string) => {
      const job = uploadJobsRef.current.get(clientId);
      // Only a fresh ('queued') or failed job may (re)start — never double-run.
      if (!job || (job.status !== 'queued' && job.status !== 'failed')) return;
      const controller = new AbortController();
      patchPendingUpload(clientId, {
        status: 'uploading',
        progress: 0,
        label: 'Preparing…',
        error: undefined,
        controller,
      });
      try {
        const uploaded = await chatApi.uploadChatMedia(job.asset, {
          viewOnce: !!job.viewOnce,
          signal: controller.signal,
          onProgress: ({ phase, fraction }) =>
            patchPendingUpload(clientId, {
              progress: fraction,
              label:
                phase === 'preparing'
                  ? 'Preparing…'
                  : phase === 'finalizing'
                    ? 'Almost done…'
                    : `${job.sizeLabel ? `${job.sizeLabel} · ` : ''}Uploading…`,
            }),
        });
        patchPendingUpload(clientId, { status: 'sending', progress: 1, label: 'Sending…' });
        stickToBottomRef.current = true;
        const sent = await emitMessage({
          mediaUrl: uploaded.mediaUrl,
          mediaType: uploaded.mediaType,
          viewOnce: !!job.viewOnce,
          text: job.text || undefined,
          replyToId: job.replyToId ?? undefined,
          clientId,
        });
        if (!sent.ok) {
          if (!isOnline()) {
            patchPendingUpload(clientId, {
              status: 'queued',
              label: 'Waiting for network…',
              error: undefined,
            });
          } else {
            patchPendingUpload(clientId, { status: 'failed', error: 'Could not send' });
          }
          void enqueueOutbox({
            id: clientId,
            channelKey,
            clientId,
            text: job.text ?? null,
            mediaUri: job.asset.uri,
            mediaType: job.mediaType,
            mediaFileName: job.asset.fileName,
            replyToId: job.replyToId,
            viewOnce: !!job.viewOnce,
            createdAt: new Date().toISOString(),
          });
          return;
        }
        void removeOutbox(clientId);
        // message:new (echo with clientId) swaps the bubble and clears the job.
        setTimeout(() => {
          void refreshHistory();
        }, 600);
      } catch (err: unknown) {
        // The user cancelled: the bubble is already gone, so do not bring it
        // back as a failure they have to dismiss.
        if (controller.signal.aborted) return;
        if (!isOnline()) {
          patchPendingUpload(clientId, {
            status: 'queued',
            label: 'Waiting for network…',
            error: undefined,
          });
        } else {
          patchPendingUpload(clientId, {
            status: 'failed',
            error: apiErrorMessage(err, 'Upload failed — file may be too large'),
          });
        }
        void enqueueOutbox({
          id: clientId,
          channelKey,
          clientId,
          text: job.text ?? null,
          mediaUri: job.asset.uri,
          mediaType: job.mediaType,
          mediaFileName: job.asset.fileName,
          replyToId: job.replyToId,
          viewOnce: !!job.viewOnce,
          createdAt: new Date().toISOString(),
        });
      }
    },
    [channelKey, emitMessage, patchPendingUpload, refreshHistory],
  );

  const startMediaSend = useCallback(
    (
      asset: PendingUpload['asset'],
      mediaType: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE',
      extras: {
        text?: string;
        replyTo?: ChatMessage | null;
        sizeLabel?: string | null;
        viewOnce?: boolean;
      } = {},
    ) => {
      if (!user) return;
      const clientId = `pending:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
      const parent = extras.replyTo ?? null;
      const optimistic: ChatMessage = {
        id: clientId,
        channelKey,
        senderId: user.id,
        senderName: user.name ?? 'You',
        senderRole: null,
        senderIsOwner: false,
        text: extras.text?.trim() || null,
        // Local on-device URI — resolveMediaUrl passes file:/content: through.
        mediaUrl: extras.viewOnce ? null : asset.uri,
        mediaType,
        viewOnce: !!extras.viewOnce,
        createdAt: new Date().toISOString(),
        clientId,
        replyToId: parent?.id ?? null,
        replyTo: parent
          ? {
              id: parent.id,
              text: parent.text,
              senderName: parent.senderName,
              mediaType: parent.mediaType,
            }
          : null,
      };
      const job: PendingUpload = {
        asset,
        mediaType,
        text: extras.text?.trim() || undefined,
        replyToId: parent?.id ?? null,
        viewOnce: !!extras.viewOnce,
        sizeLabel: extras.sizeLabel ?? null,
        status: 'queued',
        progress: 0,
        label: 'Preparing…',
      };
      uploadJobsRef.current.set(clientId, job);
      setUploads((prev) => ({ ...prev, [clientId]: job }));
      stickToBottomRef.current = true;
      setMessages((prev) =>
        prev.some((m) => m.id === clientId) ? prev : [...prev, optimistic],
      );
      void enqueueOutbox({
        id: clientId,
        channelKey,
        clientId,
        text: extras.text?.trim() || null,
        mediaUri: asset.uri,
        mediaType,
        mediaFileName: asset.fileName,
        replyToId: parent?.id ?? null,
        viewOnce: !!extras.viewOnce,
        createdAt: optimistic.createdAt,
      });
      void runPendingUpload(clientId);
    },
    [channelKey, runPendingUpload, user],
  );

  /**
   * Cancel an upload the user is tired of waiting on. Most of the "stuck"
   * cases sit at 95%: every byte is sent and the CDN has not answered yet, so
   * only aborting the request itself gets them out of it. The bubble goes
   * away with it — the file is still in their gallery to send again.
   */
  const onCancelPendingMedia = useCallback(
    (message: ChatMessage) => {
      const clientId = message.id;
      const job = uploadJobsRef.current.get(clientId);
      if (!job || job.status === 'failed') return;
      job.controller?.abort();
      uploadJobsRef.current.delete(clientId);
      setUploads((prev) => {
        const next = { ...prev };
        delete next[clientId];
        return next;
      });
      setMessages((prev) => prev.filter((m) => m.id !== clientId));
      void removeOutbox(clientId);
      emitToast('Upload cancelled');
    },
    [],
  );

  const onPressPendingMedia = useCallback(
    (clientId: string) => {
      const job = uploadJobsRef.current.get(clientId);
      if (!job) return;
      if (job.status !== 'failed') return; // still in flight — nothing to do
      // Tap the try-again icon → resend immediately (same local file).
      // Long-press → select → Delete still removes a stuck bubble.
      void runPendingUpload(clientId);
    },
    [runPendingUpload],
  );
  onPressPendingMediaRef.current = onPressPendingMedia;

  const onPickCustomSticker = useCallback(
    (sticker: CustomSticker) => {
      setShowAttach(false);
      startMediaSend(
        { uri: sticker.uri, fileName: sticker.fileName, mimeType: sticker.mimeType },
        'IMAGE',
      );
    },
    [startMediaSend],
  );

  // A Giphy GIF is already hosted — send its URL straight away instead of
  // going through the local-file upload pipeline startMediaSend/
  // runPendingUpload drive for a device asset.
  const onPickGif = useCallback(
    (gif: GifResult) => {
      setShowAttach(false);
      if (!user) return;
      const clientId = `pending:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
      const optimistic: ChatMessage = {
        id: clientId,
        channelKey,
        senderId: user.id,
        senderName: user.name ?? 'You',
        senderRole: null,
        senderIsOwner: false,
        text: null,
        mediaUrl: gif.url,
        mediaType: 'IMAGE',
        createdAt: new Date().toISOString(),
        clientId,
      };
      stickToBottomRef.current = true;
      setMessages((prev) =>
        prev.some((m) => m.id === clientId) ? prev : [...prev, optimistic],
      );
      void emitMessage({ mediaUrl: gif.url, mediaType: 'IMAGE', clientId }).then((ok) => {
        if (!ok) {
          setMessages((prev) => prev.filter((m) => m.id !== clientId));
        }
      });
    },
    [channelKey, emitMessage, user],
  );

  const [cameraShot, setCameraShot] = useState<{
    asset: ImagePicker.ImagePickerAsset;
    option: AttachOption;
  } | null>(null);

  // A screen recording started from this chat just finished — ask before sending.
  useEffect(() => {
    if (!pendingShare || pendingShare.channelKey !== channelKey) return;
    const name = `recording-${Date.now()}.mp4`;
    setCameraShot({
      asset: {
        uri: pendingShare.uri,
        width: 0,
        height: 0,
        type: 'video',
        mimeType: 'video/mp4',
        fileName: name,
      } as ImagePicker.ImagePickerAsset,
      option: 'record',
    });
    clearPendingShare();
  }, [pendingShare, channelKey, clearPendingShare]);

  const [pointsOpen, setPointsOpen] = useState(false);
  // Set when continuing a table that is already posted in this chat.
  const [pointsSeed, setPointsSeed] = useState<ParsedSummary | null>(null);

  /** "Add match" on the latest points-table bubble reopens the calculator. */
  const onAddMatch = useCallback((parsed: ParsedSummary) => {
    setPointsSeed(parsed);
    setPointsOpen(true);
  }, []);

  // Each points series (by title) keeps "Add match" on its newest bubble so a
  // freshly posted second table does not steal continue from the previous one.
  const latestPointsIds = useMemo(() => {
    const bestByTitle = new Map<string, ChatMessage>();
    for (const m of messages) {
      const parsed = parsePointsSummary(m.text);
      if (!parsed) continue;
      const prev = bestByTitle.get(parsed.title);
      if (!prev || new Date(m.createdAt).getTime() >= new Date(prev.createdAt).getTime()) {
        bestByTitle.set(parsed.title, m);
      }
    }
    return new Set([...bestByTitle.values()].map((m) => m.id));
  }, [messages]);

  const onPickMedia = async (option: AttachOption) => {
    setShowAttach(false);
    if (option === 'voiceNote') {
      setVoiceNoteActive(true);
      return;
    }
    if (option === 'document') {
      try {
        const result = await DocumentPicker.getDocumentAsync({
          copyToCacheDirectory: true,
          multiple: false,
          type: [
            'application/pdf',
            'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/vnd.ms-excel',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'application/zip',
            'text/plain',
            'text/csv',
            '*/*',
          ],
        });
        if (result.canceled || !result.assets?.[0]) return;
        const asset = result.assets[0];
        const sizeLabel = asset.size
          ? `${(asset.size / (1024 * 1024)).toFixed(1)} MB`
          : null;
        const caption = draft.trim();
        const parent = replyTo;
        setDraft('');
        setCaret(0);
        setReplyTo(null);
        startMediaSend(
          {
            uri: asset.uri,
            fileName: asset.name || `document-${Date.now()}`,
            mimeType: asset.mimeType || 'application/octet-stream',
          },
          'FILE',
          {
            text: caption || asset.name || undefined,
            replyTo: parent,
            sizeLabel,
          },
        );
      } catch (err) {
        Alert.alert(
          'Document',
          apiErrorMessage(err, 'Could not open the document picker'),
        );
      }
      return;
    }
    if (option === 'poll') {
      setPollOpen(true);
      return;
    }
    if (option === 'points') {
      setPointsSeed(null);
      setPointsOpen(true);
      return;
    }
    if (option === 'reminder') {
      setReminderOpen(true);
      return;
    }
    if (option === 'screenShare' || option === 'record') {
      // Start background screen recording — recording widget appears at top,
      // user switches to their game. Stop from the widget or notification.
      // Remember this chat so we can offer "send this recording?" when it stops.
      await startRecording(channelKey);
      return;
    }
    const fromCamera = option === 'camera';
    const viewOnce = option === 'viewOnce';
    const permission = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        'Permission needed',
        fromCamera
          ? 'Allow camera access to take a photo and send it.'
          : 'Allow gallery access to share media.',
      );
      return;
    }
    // Camera photo and video: confirm in a preview, then send. Gallery photo sends directly.
    const mediaTypes =
      option === 'video'
        ? ImagePicker.MediaTypeOptions.Videos
        : ImagePicker.MediaTypeOptions.Images;
    const result = fromCamera
      ? await ImagePicker.launchCameraAsync({
          mediaTypes,
          quality: 0.7,
          allowsEditing: false,
          exif: false,
        })
      : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: viewOnce
            ? ImagePicker.MediaTypeOptions.Images
            : mediaTypes,
          quality: 0.7,
          videoMaxDuration: 180,
        });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    // Ask "send this?" first for camera photos and videos instead of
    // sending the instant they're captured/picked.
    if (fromCamera || option === 'video') {
      setCameraShot({ asset, option });
      return;
    }
    // A picked photo opens the cropper, where Send is one tap away and an
    // untouched frame skips the work entirely.
    // Android needs the picker activity to finish before a full-screen
    // Modal can take over; opening immediately can drop the app to Recents.
    if (Platform.OS === 'android') {
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    setCropShot({ asset, option: viewOnce ? 'viewOnce' : option });
  };

  /** Gallery photo waiting in the cropper. */
  const [cropShot, setCropShot] = useState<{
    asset: ImagePicker.ImagePickerAsset;
    option: AttachOption;
  } | null>(null);

  const onCropDone = (out: CroppedImage) => {
    const shot = cropShot;
    setCropShot(null);
    if (!shot) return;
    sendPickedAsset(
      {
        ...shot.asset,
        uri: out.uri,
        width: out.width,
        height: out.height,
        // A cropped file is a fresh JPEG, so the original name/size no longer
        // describe it.
        fileName: shot.asset.fileName ?? `chat-${Date.now()}.jpg`,
        mimeType:
          out.uri === shot.asset.uri
            ? (shot.asset.mimeType ?? 'image/jpeg')
            : 'image/jpeg',
        fileSize: out.uri === shot.asset.uri ? shot.asset.fileSize : undefined,
      },
      shot.option,
    );
  };

  /** Bubble + upload for an asset the user picked (or confirmed from camera). */
  const sendPickedAsset = (asset: ImagePicker.ImagePickerAsset, option: AttachOption) => {
    const looksVideo =
      (asset.mimeType?.startsWith('video/') ?? false) ||
      option === 'video';
    const sizeLabel = asset.fileSize
      ? `${(asset.fileSize / (1024 * 1024)).toFixed(1)} MB`
      : null;
    const text = draft.trim();
    const parent = replyTo;
    // Bubble appears instantly with the local file + progress ring; the
    // composer is cleared right away like a text send.
    setDraft('');
    setCaret(0);
    setReplyTo(null);
    startMediaSend(
      {
        uri: asset.uri,
        fileName:
          asset.fileName ??
          (looksVideo ? `chat-${Date.now()}.mp4` : `chat-${Date.now()}.jpg`),
        mimeType: asset.mimeType ?? (looksVideo ? 'video/mp4' : 'image/jpeg'),
        width: asset.width,
        height: asset.height,
      },
      looksVideo ? 'VIDEO' : 'IMAGE',
      { text, replyTo: parent, sizeLabel, viewOnce: option === 'viewOnce' },
    );
  };

  // Android already resizes the window (app.config softwareKeyboardLayoutMode).
  // Using behavior="height" there double-shrinks the chat and often collapses
  // the layout after the first keyboard open / screen revisit.
  const body = (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: 'transparent' }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {selectMode ? (
        <View style={styles.selectBar} accessibilityRole="toolbar" pointerEvents="box-none">
          <IconActionButton
            plain
            icon="chevron-back"
            label="Cancel selection"
            tooltip="Back"
            color={colors.icon}
            iconSize={22}
            style={styles.selectBarClose}
            onPress={exitSelectMode}
          />
          <Text
            style={styles.selectBarCount}
            accessibilityLabel={`${selectedIds.size} selected`}
          >
            {selectedIds.size}
          </Text>
          <View style={styles.selectBarActions}>
            <IconActionButton
              plain
              icon="copy-outline"
              label="Copy"
              tooltip="Copy"
              color={colors.link}
              iconSize={20}
              style={styles.selectBarClose}
              disabled={!canCopy}
              onPress={() => void onCopySelected()}
            />
            <IconActionButton
              plain
              icon="arrow-undo"
              label="Reply"
              color={colors.link}
              iconSize={20}
              style={styles.selectBarClose}
              disabled={!canReply}
              onPress={onReplySelected}
            />
            <IconActionButton
              plain
              icon={selectedList[0]?.starred ? 'star' : 'star-outline'}
              label={selectedList[0]?.starred ? 'Unstar message' : 'Star message'}
              color={colors.link}
              iconSize={20}
              style={styles.selectBarClose}
              disabled={!canPinStar}
              onPress={() => void onStarSelected()}
            />
            <IconActionButton
              plain
              icon="trash-outline"
              label="Delete selected"
              tooltip="Delete"
              danger
              iconSize={20}
              style={styles.selectBarClose}
              disabled={!allSelectedAreMine}
              onPress={() => void onDeleteSelected()}
            />
            <IconActionButton
              plain
              icon="share-social-outline"
              label="Forward"
              tooltip="Forward"
              color={colors.link}
              iconSize={20}
              style={styles.selectBarClose}
              disabled={!canReply}
              onPress={onSharePressSelected}
            />
            <IconActionButton
              plain
              icon="ellipsis-vertical"
              label="More"
              tooltip="More"
              color={colors.link}
              iconSize={20}
              style={styles.selectBarClose}
              onPress={() => setSelectMoreOpen(true)}
            />
          </View>
        </View>
      ) : searchActive ? (
        <View style={styles.searchBar}>
          <Text style={styles.searchGlyph}>⌕</Text>
          <TextInput
            ref={searchInputRef}
            style={styles.searchInput}
            value={searchDraft}
            onChangeText={setSearchDraft}
            placeholder="Search in chat"
            placeholderTextColor={colors.textDim}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Search in chat"
          />
          {isSearching ? (
            <ActivityIndicator color={colors.chrome} size="small" />
          ) : searchQuery ? (
            <Text style={styles.searchCount} accessibilityLabel="Search match count">
              {matchIds.length === 0
                ? '0'
                : `${matchIndex + 1}/${matchIds.length}`}
            </Text>
          ) : null}
          <Pressable
            onPress={() => goToMatch(matchIndex - 1)}
            disabled={matchIds.length < 2}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Previous match"
            style={[
              styles.searchNavBtn,
              matchIds.length < 2 && styles.searchNavDisabled,
            ]}
          >
            <Text style={styles.searchNavText}>↑</Text>
          </Pressable>
          <Pressable
            onPress={() => goToMatch(matchIndex + 1)}
            disabled={matchIds.length < 2}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Next match"
            style={[
              styles.searchNavBtn,
              matchIds.length < 2 && styles.searchNavDisabled,
            ]}
          >
            <Text style={styles.searchNavText}>↓</Text>
          </Pressable>
          <Pressable
            onPress={() => onCloseSearch?.()}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Close search"
          >
            <Text style={styles.searchClose}>✕</Text>
          </Pressable>
        </View>
      ) : null}

      {!selectMode && !searchActive && pinnedMessages.length > 0 ? (
        <View style={styles.pinnedBar}>
          <Pressable
            style={styles.pinnedBody}
            onPress={() => scrollToMessageId(pinnedMessages[pinnedCursor]?.id)}
            accessibilityRole="button"
            accessibilityLabel="Pinned message, tap to jump to it"
          >
            <AppIcon name="pin" size={14} color={colors.link} />
            <View style={styles.pinnedTextCol}>
              <Text style={styles.pinnedLabel} numberOfLines={1}>
                {pinnedMessages.length > 1
                  ? `Pinned message ${pinnedCursor + 1}/${pinnedMessages.length}`
                  : 'Pinned message'}
              </Text>
              <Text style={styles.pinnedPreview} numberOfLines={1}>
                {pinnedPreviewFor(pinnedMessages[pinnedCursor])}
              </Text>
            </View>
          </Pressable>
          {pinnedMessages.length > 1 ? (
            <Pressable
              style={styles.pinnedNextBtn}
              onPress={() => setPinnedCursor((c) => (c + 1) % pinnedMessages.length)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Show next pinned message"
            >
              <Text style={styles.pinnedNextGlyph}>›</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {!listReady && messages.length === 0 ? (
        <SkeletonList
          count={7}
          avatar
          avatarSize={36}
          style={{ flex: 1, paddingHorizontal: 16, paddingTop: 12 }}
        />
      ) : null}
      <View style={styles.listWrap}>
      <FlatList
        ref={listRef}
        style={{
          flex: listReady ? 1 : 0,
          minWidth: 0,
          backgroundColor: 'transparent',
          height: listReady ? undefined : 0,
        }}
        contentContainerStyle={{ padding: 16 }}
        // Newest-first + inverted → latest sits at the bottom with no
        // scrollToEnd flash on open (big win on mid-range Android).
        inverted
        data={threadRowsNewestFirst}
        keyExtractor={(item) => item.id}
        onScroll={(e) => {
          // With inverted + newest-first, offset 0 is the visual bottom.
          const away = e.nativeEvent.contentOffset.y >= 100;
          stickToBottomRef.current = !away;
          setAwayFromLatest(away);
          if (!away) setNewWhileAway(0);
        }}
        scrollEventThrottle={16}
        onContentSizeChange={() => {
          if (!stickToBottomRef.current) return;
          scrollToLatest(false);
        }}
        onEndReached={onLoadOlder}
        onEndReachedThreshold={0.3}
        onScrollToIndexFailed={({ index }) => {
          listRef.current?.scrollToOffset({
            offset: Math.max(0, index * 72),
            animated: true,
          });
          setTimeout(() => {
            try {
              listRef.current?.scrollToIndex({
                index,
                animated: true,
                viewPosition: 0.35,
              });
            } catch {
              /* ignore */
            }
          }, 80);
        }}
        // inverted flips footer to the visual top (older history side).
        ListFooterComponent={
          isLoadingOlder ? (
            <ActivityIndicator color={colors.chrome} style={{ marginVertical: 8 }} />
          ) : null
        }
        initialNumToRender={8}
        maxToRenderPerBatch={6}
        updateCellsBatchingPeriod={50}
        windowSize={7}
        removeClippedSubviews={Platform.OS === 'android'}
        renderItem={({ item }) => {
          if (item.kind === 'date') {
            return (
              <View style={styles.dateSepWrap}>
                <View style={styles.dateSepChip}>
                  <Text style={styles.dateSepText}>{item.label}</Text>
                </View>
              </View>
            );
          }
          if (item.kind === 'unread') {
            return (
              <View style={styles.unreadSepWrap}>
                <View style={styles.unreadSepLine} />
                <Text style={styles.unreadSepText}>
                  {item.count === 1
                    ? '1 unread message'
                    : `${item.count} unread messages`}
                </Text>
                <View style={styles.unreadSepLine} />
              </View>
            );
          }
          const tickInfo =
            item.message.senderId === user?.id
              ? tickInfoForMessage(item.message)
              : { state: 'sent' as const, label: 'Sent' };
          return (
          // Every prop here is a primitive or an already-memoized value, so
          // the memoized bubble re-renders only when its own row changes —
          // not on every composer keystroke.
          <MessageBubble
            message={displayChatMessage(
              item.message,
              plainById,
              sentPlainRef.current,
              failedDecryptIds,
            )}
            styles={styles}
            colors={colors}
            isMine={item.message.senderId === user?.id}
            isSelected={selectedIds.has(item.message.id)}
            selectMode={selectMode}
            pending={uploads[item.message.id]}
            onCancelPending={onCancelPendingMedia}
            avatarUri={avatarByUserId.get(item.message.senderId)}
            knownIgns={knownIgns}
            showSeen={
              item.message.senderId === user?.id &&
              !item.message.sendFailed &&
              !item.message.sendPending &&
              !item.message.id.startsWith('pending:') &&
              !item.message.deleted &&
              !item.message.deletedAt
            }
            tickState={tickInfo.state}
            tickLabel={tickInfo.label}
            showAddMatch={latestPointsIds.has(item.message.id)}
            onPress={onPressMessage}
            onLongPress={onLongPressMessage}
            onOpenMedia={setViewerMedia}
            onOpenViewOnce={(message) => {
              void (async () => {
                try {
                  const opened = await chatApi.openViewOncePhoto(message.id);
                  const uri = chatApi.resolveChatMediaUrl(opened.mediaUrl);
                  if (!uri) {
                    emitToast('This photo was already opened');
                    setMessages((prev) =>
                      prev.map((row) =>
                        row.id === message.id
                          ? { ...row, viewOnceOpened: true, mediaUrl: null }
                          : row,
                      ),
                    );
                    return;
                  }
                  setViewerMedia({ type: 'IMAGE', uri });
                  if (message.senderId !== user?.id) {
                    setMessages((prev) =>
                      prev.map((row) =>
                        row.id === message.id
                          ? { ...row, viewOnceOpened: true, mediaUrl: null }
                          : row,
                      ),
                    );
                  }
                } catch (err) {
                  emitToast(apiErrorMessage(err, 'Could not open photo'));
                }
              })();
            }}
            onToggleReaction={onToggleReaction}
            onShowInfo={setInfoMessageId}
            onAddMatch={onAddMatch}
            onVotePoll={async (optionId) => {
              const res = await chatApi.voteChatPoll(optionId);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === res.messageId ? { ...m, poll: res.poll } : m,
                ),
              );
            }}
          />
          );
        }}
      />
      {listReady && awayFromLatest ? (
        <Pressable
          style={styles.jumpLatestBtn}
          onPress={() => {
            stickToBottomRef.current = true;
            setAwayFromLatest(false);
            setNewWhileAway(0);
            scrollToLatest(true);
          }}
          accessibilityRole="button"
          accessibilityLabel="Jump to latest messages"
        >
          <AppIcon name="chevron-down" size={22} color={colors.icon} />
          {newWhileAway > 0 ? (
            <View style={styles.jumpLatestBadge}>
              <Text style={styles.jumpLatestBadgeText}>
                {newWhileAway > 99 ? '99+' : String(newWhileAway)}
              </Text>
            </View>
          ) : null}
        </Pressable>
      ) : null}
      </View>
      {listReady && online && !isConnected && connectError && (
        <Text style={styles.connecting}>Please Try Again</Text>
      )}
      {!selectMode && dmPeerId ? (
        <Text
          style={{
            color: colors.textMuted,
            fontWeight: '700',
            paddingHorizontal: 16,
            paddingVertical: 6,
          }}
        >
          End to end encryption
        </Text>
      ) : null}
      {!selectMode && showAttach ? (
        <AttachMenu
          onPickMedia={(option) => {
            setShowAttach(false);
            void onPickMedia(option);
          }}
        />
      ) : null}
      {!selectMode && showEmoji ? (
        <EmojiPanel
          onPickEmoji={(emoji) => {
            setDraft((prev) => {
              const next = prev + emoji;
              setCaret(next.length);
              return next;
            });
          }}
          onPickStickerEmoji={onPickStickerEmoji}
          onPickCustomSticker={(stk) => {
            void onPickCustomSticker(stk);
          }}
          onPickGif={onPickGif}
          onBackspace={() => {
            setDraft((prev) => {
              const next = prev.slice(0, -1);
              setCaret(next.length);
              return next;
            });
          }}
        />
      ) : null}
      <MessageSelectMoreSheet
        visible={selectMoreOpen}
        onClose={() => setSelectMoreOpen(false)}
        actions={[
          {
            key: 'copy',
            label: 'Copy',
            icon: 'copy-outline',
            onPress: () => void onCopySelected(),
            disabled: !canCopy,
          },
          {
            key: 'reply-privately',
            label: 'Reply privately',
            icon: 'chatbubble-outline',
            onPress: onReplyPrivatelySelected,
            disabled: !canReplyPrivately,
          },
          {
            key: 'react',
            label: 'React',
            icon: 'happy-outline',
            onPress: onReactSelected,
            disabled: !canReply,
          },
          {
            key: 'pin',
            label: selectedList[0]?.pinned ? 'Unpin' : 'Pin',
            icon: selectedList[0]?.pinned ? 'pin' : 'pin-outline',
            onPress: () => void onPinSelected(),
            disabled: !canPinStar,
          },
          {
            key: 'save',
            label: 'Save to gallery',
            icon: 'download-outline',
            onPress: () => void onSaveSelectedToGallery(),
            disabled: !canSaveToGallery,
          },
          {
            key: 'edit',
            label: 'Edit',
            icon: 'pencil-outline',
            onPress: onEditSelected,
            disabled: !canEdit,
          },
          {
            key: 'info',
            label: 'Info',
            icon: 'information-circle-outline',
            onPress: onInfoSelected,
            disabled: !canShowInfo,
          },
        ]}
      />
      <PointsCalculatorModal
        // Remount on each open so a chat "Add match" seed never inherits
        // leftover matches from the last calculator session.
        key={
          pointsOpen
            ? pointsSeed
              ? `seed:${pointsSeed.title}:${pointsSeed.matches.map((m) => `${m.rank}-${m.kills}`).join(',')}`
              : 'open'
            : 'closed'
        }
        visible={pointsOpen}
        seed={pointsSeed}
        onClose={() => {
          setPointsOpen(false);
          setPointsSeed(null);
        }}
        // Same plain-text send path as a sticker/emoji message.
        onSendToChat={(text) => onPickStickerEmoji(text)}
      />
      <CameraPreviewModal
        uri={cameraShot?.asset.uri ?? null}
        isVideo={cameraShot?.option === 'video' || cameraShot?.option === 'record'}
        hideRetake={cameraShot?.option === 'record'}
        question={cameraShot?.option === 'record' ? 'Send this screen recording?' : undefined}
        onSend={() => {
          const shot = cameraShot;
          setCameraShot(null);
          if (shot) sendPickedAsset(shot.asset, shot.option);
        }}
        onRetake={() => {
          const option = cameraShot?.option ?? 'camera';
          setCameraShot(null);
          // Let the preview modal dismiss before reopening camera / gallery.
          setTimeout(() => void onPickMedia(option), 350);
        }}
        onCancel={() => setCameraShot(null)}
      />
      <ImageCropModal
        uri={cropShot?.asset.uri ?? null}
        width={cropShot?.asset.width}
        height={cropShot?.asset.height}
        onCancel={() => setCropShot(null)}
        onDone={onCropDone}
      />
      <PollComposerModal
        visible={pollOpen}
        onClose={() => setPollOpen(false)}
        onSubmit={async (input) => {
          const res = await chatApi.createChatPoll({
            channelKey,
            ...input,
          });
          setMessages((prev) => {
            if (prev.some((m) => m.id === res.message.id)) return prev;
            return [...prev, res.message];
          });
          scrollToLatest(true);
        }}
      />
      <ReminderComposer
        visible={reminderOpen}
        channelKey={channelKey}
        onClose={() => setReminderOpen(false)}
      />
      <ReactionPicker
        visible={!!reactionTarget}
        onClose={() => setReactionTarget(null)}
        onPick={(emoji) => {
          if (reactionTarget) onToggleReaction(reactionTarget.id, emoji);
        }}
      />
      <ShareClipSheet
        visible={shareClipOpen}
        onClose={() => {
          setShareClipOpen(false);
          setShareClipTarget(null);
        }}
        onShareOutside={() => void onShareOutside()}
        onForwardToChat={onForwardFromShareClip}
      />
      <ForwardSheet
        visible={!!forwardTarget}
        excludeChannelKey={channelKey}
        onClose={() => setForwardTarget(null)}
        onForward={onForwardSelected}
      />
      {!selectMode ? (
        <>
          {mentionSuggestions.length > 0 ? (
            <View style={styles.mentionMenu}>
              {mentionSuggestions.map((mate) => (
                <Pressable
                  key={mate.userId}
                  style={styles.mentionOption}
                  onPress={() => pickMention(mate)}
                >
                  <Text style={styles.mentionIgn}>@{mate.inGameName}</Text>
                  <Text style={styles.mentionName}>{mate.name}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {(replyTo || editingId) && (
            <View style={styles.composeBanner}>
              <View style={styles.composeBannerBody}>
                <Text style={styles.composeBannerTitle}>
                  {editingId
                    ? 'Edit message'
                    : replyTo &&
                        replyTo.channelKey &&
                        replyTo.channelKey !== channelKey
                      ? `Reply privately to ${replyTo.senderName}`
                      : `Reply to ${replyTo?.senderName}`}
                </Text>
                <Text style={styles.composeBannerPreview} numberOfLines={1}>
                  {editingId
                    ? draft
                    : replyTo &&
                        visibleChatPlain(replyTo, plainById, sentPlainRef.current)
                      ? visibleChatPlain(replyTo, plainById, sentPlainRef.current)
                      : replyTo?.encrypted || isEncryptedPayload(replyTo?.text)
                        ? failedDecryptIds[replyTo?.id ?? '']
                          ? 'Unable to decrypt'
                          : '…'
                        : replyTo?.viewOnce
                          ? 'View once photo'
                          : replyTo?.text?.trim() ||
                            (replyTo?.mediaType === 'VIDEO' ? 'Video' : 'Photo')}
                </Text>
              </View>
              <Pressable
                onPress={() => {
                  setReplyTo(null);
                  if (editingId) {
                    setEditingId(null);
                    setDraft('');
                    setCaret(0);
                  }
                }}
                hitSlop={8}
                accessibilityLabel="Cancel compose"
              >
                <Text style={styles.composeBannerClose}>✕</Text>
              </Pressable>
            </View>
          )}
          <ChatStatusLine
            label={
              typingLabel([...typingUsers.values()]) ??
              (!isGroup ? presenceLabel(peerPresence) : null)
            }
          />
          <View style={styles.inputRow}>
            {voiceNoteActive && !editingId ? (
              <VoiceRecorderButton
                autoStart
                onCancel={() => setVoiceNoteActive(false)}
                onRecorded={(note) => {
                  setVoiceNoteActive(false);
                  const parent = replyTo;
                  setReplyTo(null);
                  startMediaSend(
                    { uri: note.uri, fileName: note.fileName, mimeType: note.mimeType },
                    'AUDIO',
                    { replyTo: parent },
                  );
                }}
              />
            ) : (
              <>
                <Pressable
                  onPress={() => {
                    Keyboard.dismiss();
                    setShowAttach(false);
                    setShowEmoji((v) => !v);
                  }}
                  hitSlop={8}
                  accessibilityLabel={showEmoji ? 'Show keyboard' : 'Emoji'}
                  style={styles.attachBtn}
                  disabled={!!editingId}
                >
                  <AppIcon
                    name={showEmoji ? 'close' : 'happy-outline'}
                    size={26}
                    color={colors.textMuted}
                    style={editingId ? { opacity: 0.35 } : undefined}
                  />
                </Pressable>
                <View style={styles.composeField}>
                  <TextInput
                    style={[
                      shared.input,
                      styles.composeInput,
                      styles.composeInputInField,
                      // RN Web maps multiline → <textarea> with ~2 rows; force a
                      // one-line shell that grows only when text wraps.
                      Platform.OS === 'web'
                        ? ({
                            fieldSizing: 'content',
                            minBlockSize: 36,
                            maxBlockSize: 100,
                          } as Record<string, string | number>)
                        : null,
                    ]}
                    placeholder={
                      editingId
                        ? 'Edit message…'
                        : replyTo
                          ? 'Reply…'
                          : 'Message'
                    }
                    placeholderTextColor={colors.textDim}
                    value={draft}
                    multiline
                    numberOfLines={1}
                    textAlignVertical="center"
                    onFocus={() => {
                      setShowAttach(false);
                      setShowEmoji(false);
                    }}
                    onChangeText={(text) => {
                      setDraft(text);
                      setCaret(text.length);
                      if (text.trim()) notifyTyping();
                      else clearTypingNow();
                    }}
                    onSelectionChange={(e) => {
                      setCaret(e.nativeEvent.selection.end);
                    }}
                    onSubmitEditing={onSend}
                    blurOnSubmit={false}
                  />
                  {!editingId ? (
                    <View style={styles.composeFieldActions}>
                      <Pressable
                        onPress={() => {
                          Keyboard.dismiss();
                          setShowEmoji(false);
                          setShowAttach((v) => !v);
                        }}
                        hitSlop={6}
                        accessibilityLabel="Attach"
                        style={styles.composeFieldBtn}
                      >
                        <AppIcon
                          name={showAttach ? 'close' : 'add-circle-outline'}
                          size={22}
                          color={colors.textMuted}
                        />
                      </Pressable>
                      <Pressable
                        onPress={() => {
                          setShowAttach(false);
                          setShowEmoji(false);
                          void onPickMedia('camera');
                        }}
                        hitSlop={6}
                        accessibilityLabel="Camera"
                        style={styles.composeFieldBtn}
                      >
                        <AppIcon
                          name="camera-outline"
                          size={22}
                          color={colors.textMuted}
                        />
                      </Pressable>
                    </View>
                  ) : null}
                </View>
                {draft.trim() || editingId ? (
                  <Pressable
                    style={styles.sendIconBtn}
                    onPress={onSend}
                    accessibilityRole="button"
                    accessibilityLabel={editingId ? 'Save edit' : 'Send'}
                    hitSlop={8}
                  >
                    <AppIcon
                      name={editingId ? 'checkmark-circle' : 'send'}
                      size={24}
                      color={colors.icon}
                    />
                  </Pressable>
                ) : (
                  <Pressable
                    style={styles.micFab}
                    onPress={() => {
                      setShowAttach(false);
                      setShowEmoji(false);
                      setVoiceNoteActive(true);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Voice note"
                    hitSlop={8}
                  >
                    <AppIcon name="mic" size={22} color={colors.chromeInk} />
                  </Pressable>
                )}
              </>
            )}
          </View>
        </>
      ) : null}

      <MediaViewerModal
        visible={!!viewerMedia}
        type={viewerMedia?.type ?? null}
        uri={viewerMedia?.uri ?? null}
        onClose={() => setViewerMedia(null)}
      />
      <MessageInfoModal
        visible={!!infoMessageId}
        pending={infoPending}
        deliveredTo={infoReceipts.deliveredTo.map((d) => ({
          userId: d.userId,
          name: d.name,
        }))}
        readBy={infoReceipts.seenBy.map((r) => ({
          userId: r.userId,
          name: r.name,
        }))}
        onClose={() => setInfoMessageId(null)}
      />
    </KeyboardAvoidingView>
  );

  if (embedded) return body;
  return <Screen>{body}</Screen>;
}

