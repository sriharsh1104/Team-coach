import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  RefreshControl,
  Modal,
  Pressable,
  Alert,
  ScrollView,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { NavigationContext } from '@react-navigation/native';
import { registerBackInterceptor } from '../../navigation/backInterceptors';
import { AppIcon } from '../../ui/AppIcon';
import * as chatApi from '../../api/chat';
import * as voiceApi from '../../api/voice';
import { beginOutgoingDirectCall } from '../../voice/directCallSession';
import {
  CacheKeys,
  cacheInvalidate,
  hasFreshEnough,
  hydrateQueryCache,
  revalidate,
} from '../../api/queryCache';
import {
  ChatChannel,
  ChatMessage,
  ChatTeammate,
  UserPresence,
} from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { getToken } from '../../storage/tokenStorage';
import { useTheme } from '../../theme/ThemeContext';
import { opaqueDialogColor } from '../../ui/dialogSurface';
import { SoftPressable } from '../../ui/SoftPressable';
import { SkeletonList } from '../../ui/Skeleton';
import { ListSearchField } from '../../ui/ListSearchField';
import {
  matchesPersonQuery,
  usePagedSearch,
} from '../../ui/usePagedSearch';
import { ChatScreen } from './ChatScreen';
import { ChatMediaModal } from './ChatMediaModal';
import { ChatMembersPanel } from './ChatMembersPanel';
import { ChatMemberProfilePanel } from './ChatMemberProfilePanel';
import {
  ORGANIZATION_CHANNEL,
  dmChannelKey,
  isGuildChannelKey,
  isTeamChannelKey,
} from '../../api/channelKeys';
import {
  peekPendingOpenChat,
  subscribeOpenChat,
} from '../../notifications/openChatChannel';
import { prefetchChannelHistory } from '../../chat/prefetchChatHistories';
import { setPrivateReplyDraft } from '../../chat/privateReplyDraft';
import { searchLocalMessages } from '../../chat/localDb';
import {
  loadFavoriteChats,
  saveFavoriteChats,
} from '../../chat/favoriteChats';
import * as usersApi from '../../api/users';
import { ChatSettingsSheet } from './ChatSettingsSheet';
import { ConversationOptionsSheet } from './ConversationOptionsSheet';
import { ChatFlowHeader } from './ChatFlowHeader';
import { ChannelAvatar } from './ChannelAvatar';
import { CreatorBadge, EditorBadge, ManagerBadge, OwnerBadge, ProBadge } from '../../ui/GameBadge';
import { OnlineNowStrip } from './OnlineNowStrip';
import { VoiceJoinHeaderButton } from './VoiceJoinHeaderButton';
import { emitToast } from '../../ui/toastBus';
import { apiErrorMessage } from '../../api/apiErrorMessage';
import { confirmAsync } from '../../ui/confirmAsync';
import { setFloatingTabChatOpen } from '../../navigation/floatingTabVisibility';
import { getCachedLastPreview, isEncryptedPayload } from '../../crypto/chatE2ee';

interface Props {
  /** Called when loading the channel list fails — e.g. to surface a toast.
   * Without this, a load failure used to fail completely silently. */
  onLoadError?: (error: unknown) => void;
}

type ActiveChat = {
  channelKey: string;
  title: string;
  type: 'ORG' | 'DM';
  memberCount: number | null;
  peerUserId: string | null;
  muted: boolean;
  avatarUrl: string | null;
  unreadCount: number;
};

function activeFromOpenRequest(req: {
  channelKey: string;
  title?: string;
  senderId?: string;
}): ActiveChat {
  const isDm = req.channelKey.startsWith('dm:');
  return {
    channelKey: req.channelKey,
    title:
      req.title ||
      (req.channelKey === ORGANIZATION_CHANNEL
        ? 'Organization Chat'
        : isGuildChannelKey(req.channelKey)
          ? 'Guild Chat'
          : isTeamChannelKey(req.channelKey)
            ? 'Team Chat'
            : 'Chat'),
    type: isDm ? 'DM' : 'ORG',
    memberCount: null,
    peerUserId: req.senderId ?? null,
    muted: false,
    avatarUrl: null,
    unreadCount: 0,
  };
}

type PersonRow = { key: string; kind: 'dm'; channel: ChatChannel };

type MessageHit = {
  id: string;
  channelKey: string;
  senderName: string;
  text: string | null;
  createdAt: string;
};

type InboxRow =
  | { key: string; kind: 'section'; label: string; soft?: boolean }
  | { key: string; kind: 'group'; channel: ChatChannel }
  | PersonRow
  | { key: string; kind: 'message'; hit: MessageHit }
  | { key: string; kind: 'skeleton' }
  | { key: string; kind: 'empty' }
  | { key: string; kind: 'loadMore' };

/** Local steps on top of an open chat — back pops in reverse order. */
type ChatOverlay =
  | { kind: 'media' }
  | { kind: 'members' }
  | { kind: 'profile'; userId: string; name: string };

/**
 * Inbox + conversation: Team Chat (group) separate from 1:1 DMs.
 */
export function ChatHubScreen({ onLoadError }: Props) {
  // Optional (no throw outside a navigator) — used for the voice shortcut.
  const navigation = useContext(NavigationContext);
  const { user } = useAuth();
  const canDirectVoice = !!user?.canDirectVoice;
  const { colors: theme, themeId } = useTheme();
  const [channels, setChannels] = useState<ChatChannel[]>([]);
  const [teammates, setTeammates] = useState<ChatTeammate[]>([]);
  const [proUserIds, setProUserIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [ownerUserIds, setOwnerUserIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [managerUserIds, setManagerUserIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [editorUserIds, setEditorUserIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [creatorUserIds, setCreatorUserIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [active, setActive] = useState<ActiveChat | null>(() => {
    const pending = peekPendingOpenChat();
    return pending ? activeFromOpenRequest(pending) : null;
  });
  const [overlayStack, setOverlayStack] = useState<ChatOverlay[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [starredOnly, setStarredOnly] = useState(false);
  const [inboxFilter, setInboxFilter] = useState<
    'all' | 'unread' | 'favourites' | 'groups' | 'dms'
  >('all');
  const [favoriteKeys, setFavoriteKeys] = useState<Set<string>>(
    () => new Set(),
  );

  useEffect(() => {
    const userId = user?.id;
    if (!userId) {
      setFavoriteKeys(new Set());
      return;
    }
    let cancelled = false;
    void loadFavoriteChats(userId).then((keys) => {
      if (!cancelled) setFavoriteKeys(new Set(keys));
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const toggleFavorite = useCallback(
    (channelKey: string) => {
      setFavoriteKeys((prev) => {
        const next = new Set(prev);
        if (next.has(channelKey)) next.delete(channelKey);
        else next.add(channelKey);
        if (user?.id) void saveFavoriteChats(user.id, [...next]);
        return next;
      });
    },
    [user?.id],
  );

  const passesInboxFilter = useCallback(
    (channel: ChatChannel) => {
      if (inboxFilter === 'unread') return channel.unreadCount > 0;
      if (inboxFilter === 'favourites') {
        return favoriteKeys.has(channel.channelKey);
      }
      if (inboxFilter === 'groups') return channel.type === 'ORG';
      return true;
    },
    [favoriteKeys, inboxFilter],
  );
  const [chatEpoch, setChatEpoch] = useState(0);
  /** Set when Reply Privately opens a DM — consumed once by ChatScreen. */
  const [pendingPrivateReply, setPendingPrivateReply] =
    useState<ChatMessage | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingInbox, setIsLoadingInbox] = useState(true);
  const [peerOnline, setPeerOnline] = useState(false);
  /** Live green-dot map for DM / teammate rows in the inbox. */
  const [onlineByUserId, setOnlineByUserId] = useState<Record<string, boolean>>(
    {},
  );
  /** Peer ids this user can 1-on-1 call (same guild + both granted). */
  const [directVoicePeerIds, setDirectVoicePeerIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [startedDmKeys, setStartedDmKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newChatQuery, setNewChatQuery] = useState('');
  /** Inbox long-press target for mute / nickname. */
  const [optionsChannel, setOptionsChannel] = useState<ChatChannel | null>(null);
  const [messageHits, setMessageHits] = useState<MessageHit[]>([]);

  useEffect(() => {
    setFloatingTabChatOpen(!!active);
    return () => setFloatingTabChatOpen(false);
  }, [active]);

  const load = useCallback(async (opts?: { force?: boolean }) => {
    await revalidate(
      CacheKeys.chatInbox(),
      () => chatApi.getChatChannels(),
      (data) => {
        setChannels(data.channels);
        setTeammates(data.teammates);
        setProUserIds(
          new Set(
            data.proUserIds ??
              (data.rosterMentionables ?? []).map((t) => t.userId),
          ),
        );
        setOwnerUserIds(new Set(data.ownerUserIds ?? []));
        setManagerUserIds(new Set(data.managerUserIds ?? []));
        setEditorUserIds(new Set(data.editorUserIds ?? []));
        setCreatorUserIds(new Set(data.creatorUserIds ?? []));
        setIsLoadingInbox(false);
      },
      opts,
    );
  }, []);

  useEffect(() => {
    // Returning to the inbox from a conversation shouldn't blank it out —
    // a cached list paints first and the refetch swaps in behind it.
    let cancelled = false;
    void (async () => {
      await hydrateQueryCache();
      if (cancelled) return;
      setIsLoadingInbox(!hasFreshEnough(CacheKeys.chatInbox()));
      try {
        await load();
      } catch (err) {
        onLoadError?.(err);
      } finally {
        if (!cancelled) setIsLoadingInbox(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [load, onLoadError]);

  // Live unread badges / previews: refetch the inbox when the shared chat
  // socket reports activity. Debounced so a burst of messages = one fetch.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = chatApi.subscribeChatInbox(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        load({ force: true }).catch(() => undefined);
      }, 400);
    });
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [load]);

  // Who we can place a 1-on-1 call to — drives the DM header call buttons.
  // Re-runs when canDirectVoice flips live (SSE / foreground refresh).
  useEffect(() => {
    if (!canDirectVoice) {
      setDirectVoicePeerIds(new Set());
      return;
    }
    let cancelled = false;
    void voiceApi
      .getDirectVoicePeers()
      .then((res) => {
        if (cancelled) return;
        setDirectVoicePeerIds(
          new Set(res.enabled ? res.peers.map((p) => p.id) : []),
        );
      })
      .catch(() => {
        if (!cancelled) setDirectVoicePeerIds(new Set());
      });
    return () => {
      cancelled = true;
    };
  }, [canDirectVoice]);

  const onRefresh = async () => {
    setIsRefreshing(true);
    await load({ force: true }).catch((err) => onLoadError?.(err));
    setIsRefreshing(false);
  };

  // Every group channel the user has (Team Chat and/or Guild Chat) — a
  // roster member who's also a guild member sees both, not just whichever
  // came first, so there's no longer a separate "Guild Chat" destination.
  const groupChannels = useMemo(
    () => channels.filter((c) => c.type === 'ORG'),
    [channels],
  );
  const dmChannels = useMemo(
    () => channels.filter((c) => c.type === 'DM'),
    [channels],
  );
  const visibleDmChannels = useMemo(() => {
    const byKey = new Map(dmChannels.map((c) => [c.channelKey, c]));
    for (const key of startedDmKeys) {
      if (byKey.has(key)) continue;
      const mate = teammates.find((t) => t.channelKey === key);
      if (!mate) continue;
      byKey.set(key, {
        channelKey: mate.channelKey,
        type: 'DM',
        title: mate.name,
        peerUserId: mate.userId,
        peerAvatarUrl: mate.avatarUrl,
        memberCount: null,
        unreadCount: 0,
        lastMessageAt: null,
        lastPreview: null,
      });
    }
    return [...byKey.values()];
  }, [dmChannels, startedDmKeys, teammates]);

  // Contacts not yet shown under Direct — pick one to start (WhatsApp-style).
  const startDmTeammates = useMemo(() => {
    const openKeys = new Set(visibleDmChannels.map((d) => d.channelKey));
    return teammates.filter((t) => !openKeys.has(t.channelKey));
  }, [teammates, visibleDmChannels]);

  const filteredNewChatTeammates = useMemo(() => {
    const q = newChatQuery.trim().toLowerCase();
    if (!q) return startDmTeammates;
    return startDmTeammates.filter((t) =>
      matchesPersonQuery(q, {
        name: t.name,
        email: t.email,
        inGameName: t.inGameName,
      }),
    );
  }, [startDmTeammates, newChatQuery]);

  const closeNewChat = () => {
    setNewChatQuery('');
    setNewChatOpen(false);
  };

  const personBadges = (userId: string | null | undefined, size: number) => {
    if (!userId) return null;
    const creator = creatorUserIds.has(userId);
    const pro = proUserIds.has(userId);
    const owner = ownerUserIds.has(userId);
    const manager = managerUserIds.has(userId);
    const editor = editorUserIds.has(userId);
    if (!creator && !pro && !owner && !manager && !editor) return null;
    return (
      <>
        {creator ? <CreatorBadge size={size} /> : null}
        {pro ? <ProBadge size={size} /> : null}
        {owner ? <OwnerBadge size={size} /> : null}
        {manager ? <ManagerBadge size={size} /> : null}
        {editor ? <EditorBadge size={size} /> : null}
      </>
    );
  };

  const teammateById = useMemo(() => {
    const map = new Map<string, ChatTeammate>();
    for (const t of teammates) map.set(t.userId, t);
    return map;
  }, [teammates]);

  const peopleRows = useMemo((): PersonRow[] => {
    return visibleDmChannels.map((ch) => ({
      key: `d:${ch.channelKey}`,
      kind: 'dm' as const,
      channel: ch,
    }));
  }, [visibleDmChannels]);

  const matchPerson = useCallback(
    (row: PersonRow, q: string) => {
      const mate = row.channel.peerUserId
        ? teammateById.get(row.channel.peerUserId)
        : undefined;
      return matchesPersonQuery(q, {
        name: row.channel.title,
        email: mate?.email,
        inGameName: mate?.inGameName,
      });
    },
    [teammateById],
  );

  const {
    draft: peopleDraft,
    setDraft: setPeopleDraft,
    query: peopleQuery,
    visible: visiblePeople,
    hasMore: peopleHasMore,
    loadMore: loadMorePeople,
    total: peopleTotal,
  } = usePagedSearch({ items: peopleRows, match: matchPerson });

  useEffect(() => {
    const q = peopleDraft.trim();
    if (q.length < 2) {
      setMessageHits([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      void searchLocalMessages(q, 20).then((rows) => {
        if (!cancelled) setMessageHits(rows);
      });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [peopleDraft]);

  // Presence for every teammate (inbox rows + Online strip), live via
  // presence:update — includes people you've never DM'd yet.
  useEffect(() => {
    const ids = [
      ...new Set(
        teammates
          .map((t) => t.userId)
          .filter((id) => !!id && id !== user?.id),
      ),
    ];
    if (ids.length === 0) return;

    let cancelled = false;
    let detachUpdate: (() => void) | null = null;
    let detachConnect: (() => void) | null = null;

    void getToken().then((token) => {
      if (!token || cancelled) return;
      const socket = chatApi.connectChatSocket(token);
      const fetchPresence = () => {
        socket.emit(
          'presence:get',
          { userIds: ids },
          (ack: {
            ok?: boolean;
            presence?: Record<string, UserPresence>;
          }) => {
            if (cancelled || !ack?.ok || !ack.presence) return;
            setOnlineByUserId((prev) => {
              const next = { ...prev };
              for (const [id, p] of Object.entries(ack.presence!)) {
                next[id] = !!p.online;
              }
              return next;
            });
          },
        );
      };
      if (socket.connected) fetchPresence();
      else {
        const onConnect = () => fetchPresence();
        socket.once('connect', onConnect);
        detachConnect = () => socket.off('connect', onConnect);
      }
      const onUpdate = (payload: {
        userId: string;
        online: boolean;
      }) => {
        setOnlineByUserId((prev) => ({
          ...prev,
          [payload.userId]: !!payload.online,
        }));
      };
      socket.on('presence:update', onUpdate);
      detachUpdate = () => socket.off('presence:update', onUpdate);
    });

    return () => {
      cancelled = true;
      detachConnect?.();
      detachUpdate?.();
    };
  }, [teammates, user?.id]);

  const onlineNow = useMemo(() => {
    return teammates
      .filter(
        (t) => t.userId !== user?.id && !!onlineByUserId[t.userId],
      )
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [teammates, onlineByUserId, user?.id]);

  const pushOverlay = (overlay: ChatOverlay) => {
    setOverlayStack((prev) => [...prev, overlay]);
  };

  const popOverlay = () => {
    setOverlayStack((prev) => prev.slice(0, -1));
  };

  const openChannel = useCallback((channel: {
    channelKey: string;
    title: string;
    type: 'ORG' | 'DM';
    memberCount?: number | null;
    peerUserId?: string | null;
    muted?: boolean;
    peerAvatarUrl?: string | null;
    avatarUrl?: string | null;
    unreadCount?: number;
  }) => {
    if (channel.type === 'DM') {
      setStartedDmKeys((prev) => {
        if (prev.has(channel.channelKey)) return prev;
        const next = new Set(prev);
        next.add(channel.channelKey);
        return next;
      });
    }
    setOverlayStack([]);
    setPeerOnline(false);
    setActive({
      channelKey: channel.channelKey,
      title: channel.title,
      type: channel.type,
      memberCount: channel.memberCount ?? null,
      peerUserId: channel.peerUserId ?? null,
      muted: !!channel.muted,
      avatarUrl: channel.peerAvatarUrl ?? channel.avatarUrl ?? null,
      unreadCount: channel.unreadCount ?? 0,
    });
  }, []);

  const startDirectFromContact = useCallback(
    (mate: ChatTeammate) => {
      setNewChatOpen(false);
      openChannel({
        channelKey: mate.channelKey,
        title: mate.name,
        type: 'DM',
        peerUserId: mate.userId,
        peerAvatarUrl: mate.avatarUrl,
      });
    },
    [openChannel],
  );

  const onReplyPrivately = useCallback(
    (message: ChatMessage) => {
      if (!user?.id || !message.senderId) return;
      if (message.senderId === user.id) return;
      const mate = teammates.find((t) => t.userId === message.senderId);
      const existing = channels.find(
        (c) =>
          c.type === 'DM' &&
          (c.peerUserId === message.senderId ||
            c.channelKey === dmChannelKey(user.id, message.senderId)),
      );
      const dmKey =
        existing?.channelKey ?? dmChannelKey(user.id, message.senderId);
      setPrivateReplyDraft(dmKey, message);
      setPendingPrivateReply(message);
      openChannel({
        channelKey: dmKey,
        title: mate?.name ?? message.senderName ?? 'Chat',
        type: 'DM',
        peerUserId: message.senderId,
        peerAvatarUrl: mate?.avatarUrl ?? existing?.peerAvatarUrl ?? null,
      });
    },
    [channels, openChannel, teammates, user?.id],
  );

  // Notification tap → open that exact thread (DM / team / guild).
  // Open immediately from the push payload — never wait on inbox HTTP first
  // (that was the lag between tap and the thread appearing).
  useEffect(() => {
    return subscribeOpenChat((req) => {
      void prefetchChannelHistory(req.channelKey).catch(() => undefined);
      const apply = (channelRows: ChatChannel[], mateRows: ChatTeammate[]) => {
        const existing = channelRows.find((c) => c.channelKey === req.channelKey);
        if (existing) {
          openChannel(existing);
          return;
        }
        const mate = mateRows.find((t) => t.channelKey === req.channelKey);
        if (mate) {
          openChannel({
            channelKey: mate.channelKey,
            title: mate.name,
            type: 'DM',
            peerUserId: mate.userId,
            peerAvatarUrl: mate.avatarUrl,
          });
          return;
        }
        const isDm = req.channelKey.startsWith('dm:');
        openChannel({
          channelKey: req.channelKey,
          title:
            req.title ||
            (req.channelKey === ORGANIZATION_CHANNEL
              ? 'Organization Chat'
              : isGuildChannelKey(req.channelKey)
                ? 'Guild Chat'
                : isTeamChannelKey(req.channelKey)
                  ? 'Team Chat'
                  : 'Chat'),
          type: isDm ? 'DM' : 'ORG',
          peerUserId: req.senderId ?? null,
        });
      };

      apply(channels, teammates);
      if (channels.some((c) => c.channelKey === req.channelKey)) return;
      if (teammates.some((t) => t.channelKey === req.channelKey)) return;
      // Background refresh so mute/avatar/title catch up without blocking open.
      void chatApi
        .getChatChannels()
        .then((data) => {
          setChannels(data.channels);
          setTeammates(data.teammates);
          setProUserIds(
            new Set(
              data.proUserIds ??
                (data.rosterMentionables ?? []).map((t) => t.userId),
            ),
          );
          setOwnerUserIds(new Set(data.ownerUserIds ?? []));
          setManagerUserIds(new Set(data.managerUserIds ?? []));
          setEditorUserIds(new Set(data.editorUserIds ?? []));
          setCreatorUserIds(new Set(data.creatorUserIds ?? []));
          const existing = data.channels.find(
            (c) => c.channelKey === req.channelKey,
          );
          if (existing) openChannel(existing);
          else {
            const mate = data.teammates.find(
              (t) => t.channelKey === req.channelKey,
            );
            if (mate) {
              openChannel({
                channelKey: mate.channelKey,
                title: mate.name,
                type: 'DM',
                peerUserId: mate.userId,
                peerAvatarUrl: mate.avatarUrl,
              });
            }
          }
        })
        .catch(() => undefined);
    });
  }, [channels, teammates, openChannel]);

  const applyMute = async (channelKey: string, next: boolean) => {
    setActive((prev) =>
      prev && prev.channelKey === channelKey ? { ...prev, muted: next } : prev,
    );
    setChannels((prev) =>
      prev.map((c) =>
        c.channelKey === channelKey ? { ...c, muted: next } : c,
      ),
    );
    setOptionsChannel((prev) =>
      prev && prev.channelKey === channelKey ? { ...prev, muted: next } : prev,
    );
    try {
      await chatApi.setChannelMuted(channelKey, next);
    } catch {
      setActive((prev) =>
        prev && prev.channelKey === channelKey
          ? { ...prev, muted: !next }
          : prev,
      );
      setChannels((prev) =>
        prev.map((c) =>
          c.channelKey === channelKey ? { ...c, muted: !next } : c,
        ),
      );
      setOptionsChannel((prev) =>
        prev && prev.channelKey === channelKey
          ? { ...prev, muted: !next }
          : prev,
      );
    }
  };

  const toggleMute = async () => {
    if (!active) return;
    await applyMute(active.channelKey, !active.muted);
  };

  /** Delete-for-me on a 1:1 — peer keeps their copy. */
  const deleteDmForMe = useCallback(
    (channel: ChatChannel) => {
      if (channel.type !== 'DM') return;
      void (async () => {
        const ok = await confirmAsync(
          'Delete Chat?',
          'This clears the conversation for you only. They keep their messages.',
          'Delete',
          'Cancel',
          true,
        );
        if (!ok) return;
        const key = channel.channelKey;
        try {
          await chatApi.clearChat(key);
          cacheInvalidate(CacheKeys.chatHistory(key));
          cacheInvalidate(CacheKeys.chatInbox());
          setChannels((prev) => prev.filter((c) => c.channelKey !== key));
          setStartedDmKeys((prev) => {
            if (!prev.has(key)) return prev;
            const next = new Set(prev);
            next.delete(key);
            return next;
          });
          setActive((prev) => (prev?.channelKey === key ? null : prev));
          emitToast('Chat deleted for you');
          void load({ force: true });
        } catch (err) {
          emitToast(apiErrorMessage(err, 'Could not delete chat'));
        }
      })();
    },
    [load],
  );

  /** Empty a group chat for this user only (guild / team / organization). */
  const clearGroupForMe = useCallback(
    (channel: ChatChannel) => {
      if (channel.type === 'DM') return;
      void (async () => {
        const ok = await confirmAsync(
          'Clear Chat?',
          'Messages will be hidden for you only. Everyone else keeps their history.',
          'Clear',
          'Cancel',
          true,
        );
        if (!ok) return;
        const key = channel.channelKey;
        try {
          await chatApi.clearChat(key);
          cacheInvalidate(CacheKeys.chatHistory(key));
          cacheInvalidate(CacheKeys.chatHistory(key, true));
          cacheInvalidate(CacheKeys.chatInbox());
          setChannels((prev) =>
            prev.map((c) =>
              c.channelKey === key
                ? {
                    ...c,
                    lastPreview: null,
                    lastMessageAt: null,
                    unreadCount: 0,
                  }
                : c,
            ),
          );
          if (active?.channelKey === key) {
            setStarredOnly(false);
            setChatEpoch((n) => n + 1);
          }
          emitToast('Chat cleared for you');
          void load({ force: true });
        } catch (err) {
          emitToast(apiErrorMessage(err, 'Could not clear chat'));
        }
      })();
    },
    [active?.channelKey, load],
  );

  const saveNickname = async (
    peerUserId: string,
    nickname: string | null,
    channelKey?: string,
  ) => {
    try {
      const res = await chatApi.setNickname(peerUserId, nickname);
      const nextNick = res.nickname;
      const peerName =
        channels.find((c) => c.peerUserId === peerUserId)?.peerName ??
        teammates.find((t) => t.userId === peerUserId)?.name ??
        null;
      setChannels((prev) =>
        prev.map((c) => {
          if (c.peerUserId !== peerUserId) return c;
          return {
            ...c,
            nickname: nextNick,
            title: nextNick ?? c.peerName ?? c.title,
            peerName: c.peerName ?? peerName,
          };
        }),
      );
      if (channelKey) {
        setActive((prev) =>
          prev && prev.channelKey === channelKey
            ? { ...prev, title: nextNick ?? peerName ?? prev.title }
            : prev,
        );
      }
      setOptionsChannel((prev) =>
        prev && prev.peerUserId === peerUserId
          ? {
              ...prev,
              nickname: nextNick,
              title: nextNick ?? prev.peerName ?? prev.title,
            }
          : prev,
      );
    } catch {
      // Toast comes from the API client.
    }
  };

  const applyChannelMeta = (meta: { channelKey: string; avatarUrl?: string | null }) => {
    setActive((prev) =>
      prev && prev.channelKey === meta.channelKey
        ? { ...prev, avatarUrl: meta.avatarUrl ?? prev.avatarUrl }
        : prev,
    );
    setChannels((prev) =>
      prev.map((c) =>
        c.channelKey === meta.channelKey
          ? { ...c, peerAvatarUrl: meta.avatarUrl ?? c.peerAvatarUrl }
          : c,
      ),
    );
  };

  const changeGroupPhoto = async () => {
    if (!active || active.type !== 'ORG') return;
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Permission needed', 'Allow gallery access to set a group photo.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.9,
      allowsEditing: false,
    });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    try {
      emitToast('Uploading group photo…', 10000);
      const next = await chatApi.uploadChannelAvatar(active.channelKey, {
        uri: asset.uri,
        fileName: asset.fileName ?? `group-${Date.now()}.jpg`,
        mimeType: asset.mimeType ?? 'image/jpeg',
      });
      applyChannelMeta(next);
      if (!next.avatarUrl) {
        Alert.alert(
          'Photo not saved',
          'The server did not return a link for the new group photo. Please try again.',
        );
        return;
      }
      emitToast('Group photo updated', 2500);
    } catch (err) {
      Alert.alert(
        'Upload failed',
        apiErrorMessage(err, 'Could not upload group photo'),
      );
    }
  };

  const backToInbox = () => {
    setOverlayStack([]);
    setSearchOpen(false);
    setSettingsOpen(false);
    setStarredOnly(false);
    setPeerOnline(false);
    setActive(null);
    // The inbox was loaded once on mount — without this, returning from a
    // conversation you just sent a message in still shows the stale
    // "No messages yet" preview until a manual pull-to-refresh.
    load({ force: true }).catch((err) => onLoadError?.(err));
  };

  // Android back inside the chat hub: peel off overlays, then the open
  // conversation, before the host screen's exit prompt ever sees the press.
  useEffect(() => {
    return registerBackInterceptor(() => {
      if (overlayStack.length > 0) {
        popOverlay();
        return true;
      }
      if (optionsChannel) {
        setOptionsChannel(null);
        return true;
      }
      if (settingsOpen) {
        setSettingsOpen(false);
        return true;
      }
      if (searchOpen) {
        setSearchOpen(false);
        return true;
      }
      if (active) {
        backToInbox();
        return true;
      }
      if (starredOnly) {
        setStarredOnly(false);
        return true;
      }
      return false;
    });
    // backToInbox / popOverlay are re-created each render; the deps that
    // matter are the flags the interceptor reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    overlayStack.length,
    optionsChannel,
    settingsOpen,
    searchOpen,
    active,
    starredOnly,
  ]);

  const openHeaderInfo = () => {
    if (!active) return;
    if (active.type === 'ORG') {
      pushOverlay({ kind: 'members' });
      return;
    }
    if (active.peerUserId) {
      pushOverlay({
        kind: 'profile',
        userId: active.peerUserId,
        name: active.title,
      });
    }
  };

  const inboxRows = useMemo((): InboxRow[] => {
    const rows: InboxRow[] = [];
    const shownHits = inboxFilter === 'all' ? messageHits : [];
    if (shownHits.length > 0) {
      rows.push({
        key: 'sec-msg',
        kind: 'section',
        label: 'Messages',
        soft: true,
      });
      for (const hit of shownHits) {
        rows.push({ key: `m:${hit.id}`, kind: 'message', hit });
      }
    }
    const matchingGroups =
      inboxFilter === 'dms'
        ? []
        : groupChannels.filter((ch) => {
            if (peopleQuery && !ch.title.toLowerCase().includes(peopleQuery)) {
              return false;
            }
            return passesInboxFilter(ch);
          });
    if (matchingGroups.length > 0) {
      rows.push({ key: 'sec-group', kind: 'section', label: 'Group Chats' });
      for (const ch of matchingGroups) {
        rows.push({ key: `g:${ch.channelKey}`, kind: 'group', channel: ch });
      }
    }

    const visibleDms =
      inboxFilter === 'groups'
        ? []
        : visiblePeople.filter(
            (r) => r.kind === 'dm' && passesInboxFilter(r.channel),
          );
    if (
      visibleDms.length > 0 ||
      (inboxFilter === 'all' && (peopleQuery || startDmTeammates.length > 0))
    ) {
      rows.push({ key: 'sec-dm', kind: 'section', label: 'Direct Messages' });
    }
    for (const row of visibleDms) rows.push(row);
    if (peopleHasMore && inboxFilter !== 'groups') {
      rows.push({ key: 'loadMore', kind: 'loadMore' });
    }
    const chatCount = matchingGroups.length + visibleDms.length;
    if (isLoadingInbox) {
      rows.push({ key: 'skeleton', kind: 'skeleton' });
    } else if (inboxFilter !== 'all') {
      if (chatCount === 0) {
        rows.push({
          key: 'filter-empty',
          kind: 'empty',
        });
      }
    } else if (teammates.length === 0 && shownHits.length === 0) {
      rows.push({ key: 'empty', kind: 'empty' });
    } else if (
      peopleQuery &&
      peopleTotal === 0 &&
      matchingGroups.length === 0 &&
      shownHits.length === 0
    ) {
      rows.push({ key: 'empty', kind: 'empty' });
    } else if (
      !peopleQuery &&
      visibleDms.length === 0 &&
      startDmTeammates.length > 0
    ) {
      rows.push({ key: 'empty', kind: 'empty' });
    }
    return rows;
  }, [
    groupChannels,
    visiblePeople,
    peopleHasMore,
    peopleQuery,
    peopleTotal,
    isLoadingInbox,
    teammates.length,
    startDmTeammates.length,
    messageHits,
    inboxFilter,
    passesInboxFilter,
  ]);

  const blockPeer = useCallback(
    (peerUserId: string, channelKey: string) => {
      void (async () => {
        const ok = await confirmAsync(
          'Block this person?',
          'You will not be able to message each other until you unblock them.',
          'Block',
          'Cancel',
          true,
        );
        if (!ok) return;
        try {
          await usersApi.blockUser(peerUserId);
          emitToast('Blocked');
          setChannels((prev) =>
            prev.filter((c) => c.channelKey !== channelKey),
          );
          setActive((prev) =>
            prev?.channelKey === channelKey ? null : prev,
          );
          void load({ force: true });
        } catch (err) {
          emitToast(apiErrorMessage(err, 'Could not block'));
        }
      })();
    },
    [load],
  );

  const reportPeer = useCallback(
    (peerUserId: string, channelKey: string) => {
      Alert.alert('Report', 'Why are you reporting this person?', [
        {
          text: 'Spam',
          onPress: () => {
            void usersApi
              .reportUser(peerUserId, 'Spam', { channelKey })
              .then(() => emitToast('Report submitted'))
              .catch((err) =>
                emitToast(apiErrorMessage(err, 'Could not report')),
              );
          },
        },
        {
          text: 'Harassment',
          onPress: () => {
            void usersApi
              .reportUser(peerUserId, 'Harassment', { channelKey })
              .then(() => emitToast('Report submitted'))
              .catch((err) =>
                emitToast(apiErrorMessage(err, 'Could not report')),
              );
          },
        },
        {
          text: 'Other',
          onPress: () => {
            void usersApi
              .reportUser(peerUserId, 'Inappropriate behaviour', {
                channelKey,
              })
              .then(() => emitToast('Report submitted'))
              .catch((err) =>
                emitToast(apiErrorMessage(err, 'Could not report')),
              );
          },
        },
        { text: 'Cancel', style: 'cancel' },
      ]);
    },
    [],
  );

  if (active) {
    const top = overlayStack[overlayStack.length - 1] ?? null;
    const mediaOpen = top?.kind === 'media';

    if (top?.kind === 'profile') {
      return (
        <ChatMemberProfilePanel
          userId={top.userId}
          name={top.name}
          onBack={popOverlay}
        />
      );
    }

    if (top?.kind === 'members') {
      return (
        <ChatMembersPanel
          title={active.title}
          channelKey={active.channelKey}
          onBack={popOverlay}
          onSelectMember={(member) =>
            pushOverlay({
              kind: 'profile',
              userId: member.userId,
              name: member.name,
            })
          }
        />
      );
    }

    const subtitle =
      active.type === 'ORG'
        ? active.memberCount
          ? `${active.memberCount} member${active.memberCount === 1 ? '' : 's'} · Tap for list`
          : 'Group chat · Tap for members'
        : peerOnline
          ? 'Tap for profile'
          : 'Direct message · Tap for profile';

    return (
      <View style={styles.flex}>
        <ChatFlowHeader
          title={active.title}
          subtitle={subtitle}
          onBack={backToInbox}
          onTitlePress={openHeaderInfo}
          titleAccessibilityLabel={
            active.type === 'ORG' ? 'Team members' : 'Member profile'
          }
          titleAdornment={
            active.type === 'DM' && personBadges(active.peerUserId, 18) ? (
              <View style={styles.nameLine}>
                {personBadges(active.peerUserId, 18)}
              </View>
            ) : null
          }
          leading={
            <ChannelAvatar
              uri={active.avatarUrl}
              size={34}
              fallback={active.type === 'ORG' ? '◈' : active.title.slice(0, 1)}
              online={active.type === 'DM' && peerOnline}
              onEditPress={
                active.type === 'ORG'
                  ? () => {
                      void changeGroupPhoto();
                    }
                  : undefined
              }
              editAccessibilityLabel="Change group photo"
            />
          }
          trailing={
            <>
              {isTeamChannelKey(active.channelKey) ? (
                <VoiceJoinHeaderButton
                  room="team"
                  onPress={() => (navigation as any)?.navigate('Voice')}
                />
              ) : null}
              {isGuildChannelKey(active.channelKey) ? (
                <VoiceJoinHeaderButton
                  room="guild"
                  onPress={() => (navigation as any)?.navigate('GuildVoice')}
                />
              ) : null}
              {/* Organization Chat and its voice include members of every
                  game guild in the org, through a roster or guild seat. */}
              {active.channelKey === ORGANIZATION_CHANNEL ? (
                <VoiceJoinHeaderButton
                  room="organization"
                  onPress={() =>
                    (navigation as any)?.navigate('OrganizationVoice')
                  }
                />
              ) : null}
              {active.type === 'DM' &&
              active.peerUserId &&
              directVoicePeerIds.has(active.peerUserId) ? (
                <>
                  <VoiceJoinHeaderButton
                    room="direct"
                    peerId={active.peerUserId}
                    onPress={() => {
                      beginOutgoingDirectCall({
                        id: active.peerUserId!,
                        name: active.title,
                        avatarUrl: active.avatarUrl,
                        video: false,
                      });
                      (navigation as any)?.navigate('DirectVoice', {
                        peerId: active.peerUserId,
                        peerName: active.title,
                        peerAvatarUrl: active.avatarUrl,
                      });
                    }}
                  />
                  <SoftPressable
                    onPress={() => {
                      beginOutgoingDirectCall({
                        id: active.peerUserId!,
                        name: active.title,
                        avatarUrl: active.avatarUrl,
                        video: true,
                      });
                      (navigation as any)?.navigate('DirectVoice', {
                        peerId: active.peerUserId,
                        peerName: active.title,
                        peerAvatarUrl: active.avatarUrl,
                        video: true,
                      });
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Video call"
                    hitSlop={8}
                    pressScale={0.92}
                    style={styles.iconBtn}
                  >
                    <AppIcon name="videocam-outline" size={22} color={theme.icon} />
                  </SoftPressable>
                </>
              ) : null}
              <SoftPressable
                style={styles.iconBtn}
                onPress={() => setSettingsOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="Chat settings"
                hitSlop={10}
                pressScale={0.92}
              >
                <AppIcon name="ellipsis-vertical" size={20} color={theme.icon} />
              </SoftPressable>
            </>
          }
        />
        {starredOnly ? (
          <View
            style={[
              styles.starredBanner,
              {
                backgroundColor: theme.surface,
                borderBottomColor: theme.border,
              },
            ]}
          >
            <Text style={[styles.starredBannerText, { color: theme.text }]}>
              Starred messages
            </Text>
            <SoftPressable
              onPress={() => setStarredOnly(false)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Show all messages"
              pressScale={0.95}
            >
              <Text style={[styles.starredBannerAction, { color: theme.link }]}>
                Show all
              </Text>
            </SoftPressable>
          </View>
        ) : null}
        <ChatScreen
          key={`${active.channelKey}:${starredOnly ? 'starred' : 'all'}:${chatEpoch}`}
          embedded
          channelKey={active.channelKey}
          searchActive={searchOpen}
          onCloseSearch={() => setSearchOpen(false)}
          starredOnly={starredOnly}
          memberCount={active.memberCount}
          initialUnreadCount={active.unreadCount}
          onPeerPresenceChange={(p: UserPresence | null) =>
            setPeerOnline(!!p?.online)
          }
          initialReplyTo={
            active.type === 'DM' ? pendingPrivateReply : null
          }
          onConsumedInitialReply={() => setPendingPrivateReply(null)}
          onReplyPrivately={
            active.type === 'ORG' ? onReplyPrivately : undefined
          }
        />
        <ChatMediaModal
          visible={mediaOpen}
          channelKey={active.channelKey}
          title={active.title}
          onClose={popOverlay}
        />
        <ChatSettingsSheet
          visible={settingsOpen}
          channelKey={active.channelKey}
          isGroup={active.type === 'ORG'}
          muted={!!active.muted}
          onClose={() => setSettingsOpen(false)}
          onCleared={() => {
            cacheInvalidate(CacheKeys.chatHistory(active.channelKey));
            cacheInvalidate(CacheKeys.chatHistory(active.channelKey, true));
            setStarredOnly(false);
            setChatEpoch((n) => n + 1);
          }}
          onStarredFilter={() => {
            setSettingsOpen(false);
            setStarredOnly(true);
          }}
          onSearch={() => setSearchOpen(true)}
          onToggleMute={() => void toggleMute()}
          onOpenMedia={() => pushOverlay({ kind: 'media' })}
          onMetaChanged={(meta) => {
            applyChannelMeta(meta);
          }}
        />
      </View>
    );
  }

  return (
    <View style={styles.flex}>
      <View style={styles.inboxHeader}>
        <Text style={[styles.inboxTitle, { color: theme.text }]}>Chats</Text>
        <View style={styles.inboxActions}>
          {canDirectVoice ? (
            <SoftPressable
              style={[styles.newChatBtn, { borderColor: theme.border }]}
              onPress={() => (navigation as any)?.navigate('CallHistory')}
              pressScale={0.96}
              accessibilityRole="button"
              accessibilityLabel="Call History"
            >
              <AppIcon name="phone" size={16} color={theme.link} />
              <Text style={[styles.newChatBtnText, { color: theme.link }]}>
                Calls
              </Text>
            </SoftPressable>
          ) : null}
          {startDmTeammates.length > 0 ? (
            <SoftPressable
              style={[styles.newChatBtn, { borderColor: theme.border }]}
              onPress={() => setNewChatOpen(true)}
              pressScale={0.96}
              accessibilityRole="button"
              accessibilityLabel="New chat"
            >
              <AppIcon name="person-add" size={16} color={theme.link} />
              <Text style={[styles.newChatBtnText, { color: theme.link }]}>
                New chat
              </Text>
            </SoftPressable>
          ) : null}
        </View>
      </View>
      <View style={{ paddingHorizontal: 16 }}>
        <ListSearchField
          value={peopleDraft}
          onChangeText={setPeopleDraft}
          placeholder="Search chats or messages"
          accessibilityLabel="Search chats"
        />
      </View>
      <ScrollView
        horizontal
        style={styles.filterScroller}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}
        accessibilityRole="tablist"
      >
        {(
          [
            ['all', 'All'],
            ['unread', 'Unread'],
            ['favourites', 'Favourites'],
            ['groups', 'Groups'],
            ['dms', 'DM'],
          ] as const
        ).map(([id, label]) => {
          const selected = inboxFilter === id;
          return (
            <SoftPressable
              key={id}
              style={[
                styles.filterChip,
                {
                  backgroundColor: selected ? theme.chrome : 'transparent',
                  borderColor: selected ? theme.chrome : theme.border,
                },
              ]}
              onPress={() => setInboxFilter(id)}
              pressScale={0.96}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={`${label} chats`}
            >
              <Text
                style={[
                  styles.filterChipText,
                  { color: selected ? theme.chromeInk : theme.textMuted },
                ]}
              >
                {label}
              </Text>
            </SoftPressable>
          );
        })}
      </ScrollView>
      <OnlineNowStrip
        users={onlineNow}
        onPressUser={startDirectFromContact}
      />
      <FlatList
        style={styles.flex}
        data={inboxRows}
        keyExtractor={(item) => item.key}
        contentContainerStyle={{ paddingBottom: 24 }}
        initialNumToRender={12}
        maxToRenderPerBatch={8}
        windowSize={7}
        removeClippedSubviews
        onEndReached={() => {
          if (peopleHasMore) loadMorePeople();
        }}
        onEndReachedThreshold={0.4}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={theme.chrome}
          />
        }
        renderItem={({ item }) => {
          if (item.kind === 'section') {
            return (
              <Text
                style={[
                  item.soft ? styles.sectionSoft : styles.section,
                  { color: theme.textMuted },
                ]}
              >
                {item.label}
              </Text>
            );
          }
          if (item.kind === 'message') {
            const hit = item.hit;
            const ch = channels.find((c) => c.channelKey === hit.channelKey);
            return (
              <SoftPressable
                style={[
                  styles.row,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
                onPress={() =>
                  openChannel({
                    channelKey: hit.channelKey,
                    title: ch?.title ?? hit.channelKey,
                    type: hit.channelKey.startsWith('dm:') ? 'DM' : 'ORG',
                    memberCount: ch?.memberCount ?? null,
                    peerUserId: ch?.peerUserId ?? null,
                    muted: ch?.muted ?? false,
                    peerAvatarUrl: ch?.peerAvatarUrl ?? null,
                    unreadCount: ch?.unreadCount ?? 0,
                  })
                }
                pressScale={0.985}
                accessibilityRole="button"
                accessibilityLabel={`Message from ${hit.senderName}`}
              >
                <View style={styles.rowMain}>
                  <Text style={[styles.rowTitle, { color: theme.text }]}>
                    {hit.senderName}
                    {ch?.title ? ` · ${ch.title}` : ''}
                  </Text>
                  <Text
                    style={[styles.preview, { color: theme.textMuted }]}
                    numberOfLines={2}
                  >
                    {hit.text}
                  </Text>
                </View>
              </SoftPressable>
            );
          }
          if (item.kind === 'loadMore') {
            return (
              <SoftPressable
                style={{ paddingVertical: 14, alignItems: 'center' }}
                onPress={loadMorePeople}
                pressScale={0.98}
                accessibilityRole="button"
                accessibilityLabel="Load more"
              >
                <Text style={{ color: theme.link, fontWeight: '700' }}>
                  Load more
                </Text>
              </SoftPressable>
            );
          }
          if (item.kind === 'skeleton') {
            return (
              <SkeletonList
                count={6}
                avatarSize={40}
                style={{ paddingHorizontal: 26 }}
              />
            );
          }
          if (item.kind === 'empty') {
            return (
              <Text style={[styles.empty, { color: theme.textMuted }]}>
                {item.key === 'filter-empty'
                  ? inboxFilter === 'unread'
                    ? 'No unread chats.'
                    : inboxFilter === 'favourites'
                      ? 'No favourite chats. Long-press a chat to add it to Favourites.'
                      : inboxFilter === 'groups'
                        ? 'No group chats.'
                        : inboxFilter === 'dms'
                          ? 'No direct messages.'
                          : 'No chats.'
                  : peopleQuery
                    ? 'No matches.'
                    : teammates.length === 0
                      ? 'No teammates yet.'
                      : 'Tap New chat to message someone.'}
              </Text>
            );
          }
          if (item.kind === 'group') {
            const ch = item.channel;
            return (
              <SoftPressable
                style={[
                  styles.row,
                  styles.teamRow,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
                onPress={() => openChannel(ch)}
                onLongPress={() => setOptionsChannel(ch)}
                delayLongPress={350}
                pressScale={0.985}
                haptic={false}
                accessibilityRole="button"
                accessibilityLabel={ch.title}
              >
                <ChannelAvatar uri={ch.peerAvatarUrl} size={40} />
                <View style={styles.rowMain}>
                  <Text style={[styles.rowTitle, { color: theme.text }]}>
                    {ch.title}
                  </Text>
                  <Text
                    style={[styles.preview, { color: theme.textMuted }]}
                    numberOfLines={1}
                  >
                    {ch.memberCount ? `${ch.memberCount} members` : 'Group'}
                    {ch.lastPreview
                      ? ` · ${ch.lastPreview}`
                      : ' · No messages yet'}
                  </Text>
                </View>
                {favoriteKeys.has(ch.channelKey) ? (
                  <AppIcon name="heart-outline" size={16} color={theme.link} />
                ) : null}
                {ch.muted ? (
                  <AppIcon
                    name="notifications-off"
                    size={16}
                    color={theme.textMuted}
                  />
                ) : null}
                {ch.unreadCount > 0 ? (
                  <View style={[styles.badge, { backgroundColor: theme.chrome }]}>
                    <Text style={[styles.badgeText, { color: theme.chromeInk }]}>
                      {ch.unreadCount}
                    </Text>
                  </View>
                ) : null}
              </SoftPressable>
            );
          }
          if (item.kind === 'dm') {
            const channel = item.channel;
            return (
              <SoftPressable
                style={[
                  styles.row,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
                onPress={() =>
                  openChannel({
                    ...channel,
                    peerUserId: channel.peerUserId,
                  })
                }
                onLongPress={() => setOptionsChannel(channel)}
                delayLongPress={350}
                pressScale={0.985}
                haptic={false}
              >
                <ChannelAvatar
                  uri={channel.peerAvatarUrl}
                  size={40}
                  fallback={(channel.title || '?').slice(0, 1).toUpperCase()}
                  previewable={!!channel.peerAvatarUrl}
                  online={
                    !!channel.peerUserId &&
                    !!onlineByUserId[channel.peerUserId]
                  }
                />
                <View style={styles.rowMain}>
                  <View style={styles.nameLine}>
                    {personBadges(channel.peerUserId, 16)}
                    <Text
                      style={[styles.rowTitle, styles.nameLineText, { color: theme.text }]}
                      numberOfLines={1}
                    >
                      {channel.title}
                    </Text>
                  </View>
                  {(() => {
                    const raw = channel.lastPreview;
                    const display =
                      raw && (raw === 'Encrypted message' || isEncryptedPayload(raw))
                        ? getCachedLastPreview(channel.channelKey)
                        : raw;
                    if (display) {
                      return (
                        <Text
                          style={[styles.preview, { color: theme.textMuted }]}
                          numberOfLines={1}
                        >
                          {display}
                        </Text>
                      );
                    }
                    if (raw && (raw === 'Encrypted message' || isEncryptedPayload(raw))) {
                      return (
                        <Text style={[styles.preview, { color: theme.textMuted }]}>
                          New message
                        </Text>
                      );
                    }
                    return (
                      <Text style={[styles.preview, { color: theme.textMuted }]}>
                        No messages yet
                      </Text>
                    );
                  })()}
                </View>
                {favoriteKeys.has(channel.channelKey) ? (
                  <AppIcon name="heart-outline" size={16} color={theme.link} />
                ) : null}
                {channel.muted ? (
                  <AppIcon
                    name="notifications-off"
                    size={16}
                    color={theme.textMuted}
                  />
                ) : null}
                {channel.unreadCount > 0 ? (
                  <View style={[styles.badge, { backgroundColor: theme.chrome }]}>
                    <Text style={[styles.badgeText, { color: theme.chromeInk }]}>
                      {channel.unreadCount}
                    </Text>
                  </View>
                ) : null}
              </SoftPressable>
            );
          }
          return null;
        }}
      />
      <Modal
        visible={newChatOpen}
        transparent
        animationType="fade"
        onRequestClose={closeNewChat}
      >
        <View style={styles.newChatRoot}>
          <Pressable
            style={styles.newChatBackdrop}
            onPress={closeNewChat}
            accessibilityLabel="Close New chat"
          />
          <View
            style={[
              styles.newChatSheet,
              // Opaque page bg — theme.surface is translucent and let the
              // inbox list bleed through the sheet (unreadable overlap).
              { backgroundColor: opaqueDialogColor(themeId), borderColor: theme.glassBorder },
            ]}
          >
            <Text style={[styles.newChatTitle, { color: theme.text }]}>
              New chat
            </Text>
            <Text style={[styles.newChatHint, { color: theme.textMuted }]}>
              Choose a contact to start messaging
            </Text>
            <View style={{ paddingHorizontal: 16 }}>
              <ListSearchField
                value={newChatQuery}
                onChangeText={setNewChatQuery}
                placeholder="Search by name or email"
                accessibilityLabel="Search contacts"
              />
            </View>
            <FlatList
              data={filteredNewChatTeammates}
              keyExtractor={(item) => item.userId}
              style={styles.newChatList}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item: mate }) => (
                <SoftPressable
                  style={[
                    styles.newChatRow,
                    { borderBottomColor: theme.border },
                  ]}
                  onPress={() => {
                    closeNewChat();
                    startDirectFromContact(mate);
                  }}
                  pressScale={0.98}
                >
                  <ChannelAvatar
                    uri={mate.avatarUrl}
                    size={36}
                    fallback={(mate.name || '?').slice(0, 1).toUpperCase()}
                    online={!!onlineByUserId[mate.userId]}
                  />
                  <View style={{ flex: 1 }}>
                    <View style={styles.nameLine}>
                      {personBadges(mate.userId, 16)}
                      <Text
                        style={[styles.rowTitle, styles.nameLineText, { color: theme.text }]}
                        numberOfLines={1}
                      >
                        {mate.name}
                      </Text>
                    </View>
                    {mate.inGameName ? (
                      <Text
                        style={[styles.preview, { color: theme.textMuted }]}
                      >
                        @{mate.inGameName}
                      </Text>
                    ) : null}
                  </View>
                </SoftPressable>
              )}
              ListEmptyComponent={
                <Text style={[styles.empty, { color: theme.textMuted }]}>
                  {newChatQuery.trim()
                    ? 'No matches.'
                    : 'No contacts left to start.'}
                </Text>
              }
            />
          </View>
        </View>
      </Modal>
      <ConversationOptionsSheet
        visible={!!optionsChannel}
        title={optionsChannel?.title ?? ''}
        muted={!!optionsChannel?.muted}
        favourite={
          !!optionsChannel && favoriteKeys.has(optionsChannel.channelKey)
        }
        onToggleFavourite={
          optionsChannel
            ? () => toggleFavorite(optionsChannel.channelKey)
            : undefined
        }
        peerUserId={
          optionsChannel?.type === 'DM' ? optionsChannel.peerUserId : null
        }
        nickname={optionsChannel?.nickname ?? null}
        onClose={() => setOptionsChannel(null)}
        onToggleMute={() => {
          if (!optionsChannel) return;
          void applyMute(optionsChannel.channelKey, !optionsChannel.muted);
        }}
        onSaveNickname={
          optionsChannel?.type === 'DM' && optionsChannel.peerUserId
            ? (nickname) =>
                void saveNickname(
                  optionsChannel.peerUserId!,
                  nickname,
                  optionsChannel.channelKey,
                )
            : undefined
        }
        onDeleteChat={
          optionsChannel?.type === 'DM'
            ? () => deleteDmForMe(optionsChannel)
            : undefined
        }
        onClearChat={
          optionsChannel && optionsChannel.type !== 'DM'
            ? () => clearGroupForMe(optionsChannel)
            : undefined
        }
        onBlockPeer={
          optionsChannel?.type === 'DM' && optionsChannel.peerUserId
            ? () =>
                blockPeer(
                  optionsChannel.peerUserId!,
                  optionsChannel.channelKey,
                )
            : undefined
        }
        onReportPeer={
          optionsChannel?.type === 'DM' && optionsChannel.peerUserId
            ? () =>
                reportPeer(
                  optionsChannel.peerUserId!,
                  optionsChannel.channelKey,
                )
            : undefined
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  inboxHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 8,
    gap: 12,
  },
  newChatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  newChatBtnText: { fontSize: 13, fontWeight: '700' },
  filterScroller: {
    flexGrow: 0,
    flexShrink: 0,
  },
  filterRow: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 4,
    gap: 8,
  },
  filterChip: {
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  filterChipText: { fontSize: 13, fontWeight: '700' },
  newChatRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  newChatBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.78)',
  },
  newChatSheet: {
    maxHeight: '72%',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    paddingTop: 14,
    paddingBottom: 24,
    // Keep sheet above the dimmed inbox; avoid relying on translucent surface.
    elevation: 12,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -4 },
  },
  newChatTitle: {
    fontSize: 17,
    fontWeight: '800',
    paddingHorizontal: 16,
  },
  newChatHint: {
    fontSize: 13,
    paddingHorizontal: 16,
    marginTop: 4,
    marginBottom: 8,
  },
  newChatList: { paddingHorizontal: 8 },
  newChatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 8,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  starredBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  starredBannerText: {
    fontWeight: '700',
    fontSize: 13,
  },
  starredBannerAction: {
    fontWeight: '700',
    fontSize: 13,
  },
  inboxTitle: {
    fontSize: 22,
    fontWeight: '700',
    paddingTop: 4,
    paddingBottom: 10,
    letterSpacing: -0.3,
    flexShrink: 0,
  },
  inboxActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginLeft: 'auto',
    paddingBottom: 6,
  },
  section: {
    fontWeight: '700',
    fontSize: 12,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    paddingHorizontal: 16,
    marginTop: 10,
    marginBottom: 8,
  },
  sectionSoft: {
    fontWeight: '600',
    fontSize: 12,
    paddingHorizontal: 16,
    marginTop: 8,
    marginBottom: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 12,
    marginBottom: 6,
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  teamRow: {},
  rowMain: { flex: 1, minWidth: 0 },
  rowTitle: { fontWeight: '700', fontSize: 16 },
  nameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  nameLineText: { flexShrink: 1 },
  preview: { marginTop: 2, fontSize: 13 },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  badgeText: { fontWeight: '700', fontSize: 12 },
  empty: {
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  iconBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
