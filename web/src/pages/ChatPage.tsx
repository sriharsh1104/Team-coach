import {
  FormEvent,
  Fragment,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type KeyboardEvent,
} from 'react';
import { Socket } from 'socket.io-client';
import * as chatApi from '../api/chat';
import { TOKEN_STORAGE_KEY, resolveMediaUrl } from '../api/client';
import { ChatChannel, ChatMessage, ChatPoll, ChatTeammate } from '../api/types';
import * as voiceApi from '../api/voice';
import type { VoiceRoomKind } from '../api/voice';
import { useAuth } from '../auth/AuthContext';
import { VoiceJoinHeaderButton } from '../chat/VoiceJoinHeaderButton';
import {
  CHAT_EMOJIS,
  activeMentionQuery,
  filterMentionables,
  insertMention,
  splitMentionParts,
  type MentionCandidate,
} from '../lib/chatMentions';
import { ImageEditDialog } from '../media/ImageEditDialog';
import { ListSkeleton } from '../ui/ListSkeleton';
import { AppDialog } from '../ui/AppDialog';
import { CreatorBadge, EditorBadge, ManagerBadge, OwnerBadge, ProBadge } from '../ui/GameBadge';
import { visibleMessageBadges } from '../ui/nameBadges';
import { useDateTimeFormat } from '../datetime/DateTimeFormatContext';
import { chatDayLabel } from '../chat/chatThread';
import {
  loadWebChatHistory,
  persistWebChatHistory,
} from '../chat/historyCache';
import {
  encryptChatText,
  ensureChatKeyPair,
  fetchPeerPublicKey,
  isEncryptedPayload,
  revealChatText,
} from '../crypto/chatE2ee';

const SEARCH_DEBOUNCE_MS = 300;

function nextClientId() {
  return `pending:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
}

function newestDurableId(rows: ChatMessage[]): string | undefined {
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const id = rows[i]?.id;
    if (id && !id.startsWith('pending:')) return id;
  }
  return undefined;
}

function mergeTeammates(
  ...lists: Array<ChatTeammate[] | undefined | null>
): ChatTeammate[] {
  const byId = new Map<string, ChatTeammate>();
  for (const list of lists) {
    for (const row of list ?? []) {
      if (!row?.userId) continue;
      const prev = byId.get(row.userId);
      byId.set(row.userId, prev ? { ...prev, ...row } : row);
    }
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function ContactAvatar({
  name,
  url,
}: {
  name: string;
  url: string | null | undefined;
}) {
  const src = url ? resolveMediaUrl(url) : null;
  const initial = (name.trim().charAt(0) || '?').toUpperCase();
  if (src) {
    return <img className="chat-contact-avatar" src={src} alt="" />;
  }
  return (
    <span className="chat-contact-avatar chat-contact-avatar--fallback" aria-hidden="true">
      {initial}
    </span>
  );
}

function messageCopyText(m: ChatMessage): string | null {
  if (m.deleted || m.deletedAt) return null;
  if (m.poll) {
    const body = [m.poll.question, ...m.poll.options.map((option) => option.text)]
      .map((line) => line.trim())
      .filter(Boolean)
      .join('\n');
    return body || null;
  }
  if (m.encrypted && m.text?.startsWith('e2e.v1.')) return null;
  return m.text?.trim() || null;
}

const copyTimers = new WeakMap<HTMLButtonElement, number>();
let lastCopyMessage = '';

function reportCopy(button: HTMLButtonElement, ok: boolean) {
  const tip = button.nextElementSibling;
  if (!(tip instanceof HTMLElement)) return;
  window.clearTimeout(copyTimers.get(button));
  button.removeAttribute('data-copied');
  button.removeAttribute('data-failed');
  let message = ok ? 'Copied' : 'Copy failed';
  if (message === lastCopyMessage) message += '\u00A0';
  lastCopyMessage = message;
  tip.textContent = '';
  void button.offsetWidth;
  button.setAttribute(ok ? 'data-copied' : 'data-failed', '');
  requestAnimationFrame(() => {
    tip.textContent = message;
  });
  copyTimers.set(
    button,
    window.setTimeout(() => {
      button.removeAttribute('data-copied');
      button.removeAttribute('data-failed');
      tip.textContent = '';
    }, 2000),
  );
}

async function copyFromButton(
  button: HTMLButtonElement,
  target: HTMLElement | null,
) {
  const text = button.dataset.copy?.trim() || target?.innerText.trim() || '';
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    reportCopy(button, true);
  } catch {
    reportCopy(button, false);
  }
}

function MessageBody({
  text,
  knownIgns,
}: {
  text: string | null;
  knownIgns: string[];
}) {
  if (!text) return null;
  const parts = splitMentionParts(text, knownIgns);
  return (
    <>
      {parts.map((p, i) =>
        p.type === 'mention' ? (
          <span key={i} className="chat-mention">
            {p.value}
          </span>
        ) : (
          <span key={i}>{p.value}</span>
        ),
      )}
    </>
  );
}

/** "4:49 pm" — local time the message was sent/received. */
function formatMessageTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const h = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${h % 12 || 12}:${minutes} ${h >= 12 ? 'pm' : 'am'}`;
}

function PollCard({
  poll,
  onVote,
}: {
  poll: ChatPoll;
  onVote: (optionId: string) => void;
}) {
  const hasVoted = poll.options.some((o) => o.votedByMe);
  const total = Math.max(1, poll.totalVotes);
  return (
    <div className="chat-poll">
      <strong className="chat-poll-q">{poll.question}</strong>
      {poll.allowMultipleAnswers ? (
        <p className="muted chat-poll-hint">Select one or more</p>
      ) : null}
      <div className="chat-poll-options">
        {poll.options.map((opt) => {
          const pct = hasVoted
            ? Math.round((opt.voteCount / total) * 100)
            : 0;
          return (
            <button
              key={opt.id}
              type="button"
              className={`chat-poll-opt${opt.votedByMe ? ' is-voted' : ''}`}
              onClick={() => onVote(opt.id)}
            >
              {hasVoted ? (
                <span
                  className="chat-poll-fill"
                  style={{ width: `${pct}%` }}
                  aria-hidden
                />
              ) : null}
              <span className="chat-poll-opt-row">
                <span className="chat-poll-opt-text">{opt.text}</span>
                {hasVoted ? (
                  <span className="chat-poll-pct">{pct}%</span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
      <p className="muted chat-poll-footer">
        {poll.totalVotes === 0
          ? 'No votes yet'
          : `${poll.totalVotes} vote${poll.totalVotes === 1 ? '' : 's'}`}
      </p>
    </div>
  );
}

/**
 * One chat bubble. Memoised: typing in the composer re-renders ChatPage on
 * every keystroke, and without this every message in the thread re-rendered
 * with it (visible lag in long chats).
 */
const MessageBubble = memo(function MessageBubble({
  m,
  mine,
  highlighted,
  knownIgns,
  onVotePoll,
  onOpenViewOnce,
}: {
  m: ChatMessage;
  mine: boolean;
  highlighted: boolean;
  knownIgns: string[];
  onVotePoll: (optionId: string) => void;
  onOpenViewOnce?: (message: ChatMessage) => void;
}) {
  const mediaSrc = resolveMediaUrl(m.mediaUrl);
  const [photoOpen, setPhotoOpen] = useState(false);
  const copyText = messageCopyText(m);
  const copyTargetId = m.poll ? `msg-${m.id}` : `msg-copy-${m.id}`;
  const copyButtonAttrs = {
    command: '--copy',
    commandFor: copyTargetId,
  } as ButtonHTMLAttributes<HTMLButtonElement>;
  const hasCaption = !!m.text?.trim() && !m.poll;
  const mediaOnly =
    !m.poll &&
    !hasCaption &&
    (m.mediaType === 'IMAGE' ||
      m.mediaType === 'VIDEO' ||
      m.mediaType === 'AUDIO');
  return (
    <div
      id={`msg-${m.id}`}
      className={`bubble${mine ? ' mine' : ''}${
        mediaOnly ? ' media-only' : ''
      }${highlighted ? ' hit' : ''}`}
    >
      {!mine ? (
        <div className="sender name-with-badge">
          {visibleMessageBadges(m).creator ? <CreatorBadge compact /> : null}
          {visibleMessageBadges(m).pro ? <ProBadge compact /> : null}
          {visibleMessageBadges(m).owner ? <OwnerBadge compact /> : null}
          {visibleMessageBadges(m).manager ? <ManagerBadge compact /> : null}
          {visibleMessageBadges(m).editor ? <EditorBadge compact /> : null}
          <span>{m.senderName}</span>
        </div>
      ) : null}
      {m.viewOnce && !m.deleted && (!mediaSrc || (m.viewOnceOpened && !mine)) ? (
        <button
          type="button"
          className={`chat-view-once${m.viewOnceOpened && !mine ? ' opened' : ''}`}
          onClick={() => {
            if (m.viewOnceOpened && !mine) return;
            onOpenViewOnce?.(m);
          }}
        >
          {m.viewOnceOpened && !mine ? 'Opened' : 'View once photo'}
        </button>
      ) : null}
      {m.mediaType === 'IMAGE' && mediaSrc && !(m.viewOnce && m.viewOnceOpened && !mine) ? (
        <>
          <button
            type="button"
            className="chat-media-link"
            onClick={() => setPhotoOpen(true)}
            aria-label="Open photo"
          >
            <img src={mediaSrc} alt="" className="chat-media" />
          </button>
          {photoOpen ? (
            <AppDialog open wide title="Photo" onClose={() => setPhotoOpen(false)}>
              <img src={mediaSrc} alt="" className="media-viewer-image" />
            </AppDialog>
          ) : null}
        </>
      ) : null}
      {m.mediaType === 'VIDEO' && mediaSrc ? (
        <video
          className="chat-media"
          src={mediaSrc}
          controls
          preload="metadata"
        />
      ) : null}
      {m.mediaType === 'AUDIO' && mediaSrc ? (
        <audio
          className="chat-audio"
          src={mediaSrc}
          controls
          preload="metadata"
        />
      ) : null}
      {m.poll ? (
        <PollCard
          poll={m.poll}
          onVote={onVotePoll}
        />
      ) : hasCaption ? (
        <div id={`msg-copy-${m.id}`} className="bubble-copy">
          <MessageBody text={m.text} knownIgns={knownIgns} />
        </div>
      ) : null}
      {copyText ? (
        <span className="bubble-copy-slot">
          <button
            type="button"
            className="bubble-copy-btn"
            {...(m.poll ? { 'data-copy': copyText } : {})}
            {...copyButtonAttrs}
          >
            Copy
          </button>
          <span className="bubble-copy-tip" role="status" />
        </span>
      ) : null}
      <div className="bubble-time">{formatMessageTime(m.createdAt)}</div>
    </div>
  );
});

export function ChatPage({ variant = 'roster' }: { variant?: 'roster' | 'guild' }) {
  useEffect(() => {
    function onCommand(event: Event) {
      const commandEvent = event as Event & {
        command?: string;
        source?: EventTarget | null;
      };
      if (!commandEvent.command?.startsWith('--copy')) return;
      const button = commandEvent.source;
      if (!(button instanceof HTMLButtonElement)) return;
      const id = button.getAttribute('commandfor');
      const target = id ? document.getElementById(id) : null;
      void copyFromButton(button, target);
    }
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented) return;
      if (!(event.target instanceof Element)) return;
      const button = event.target.closest('button[command^="--copy"]');
      if (!(button instanceof HTMLButtonElement)) return;
      const id = button.getAttribute('commandfor');
      const target = id ? document.getElementById(id) : null;
      void copyFromButton(button, target);
    }
    if ('CommandEvent' in window) {
      document.addEventListener('command', onCommand, true);
      return () => document.removeEventListener('command', onCommand, true);
    }
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  const { user, org, guild } = useAuth();
  const { formatDate } = useDateTimeFormat();
  const canDirectVoice = !!user?.canDirectVoice;
  const [channels, setChannels] = useState<ChatChannel[]>([]);
  const [inboxReady, setInboxReady] = useState(false);
  const [teammates, setTeammates] = useState<ChatTeammate[]>([]);
  const [rosterMentionables, setRosterMentionables] = useState<ChatTeammate[]>(
    [],
  );
  const [guildMentionables, setGuildMentionables] = useState<ChatTeammate[]>(
    [],
  );
  const [creatorUserIds, setCreatorUserIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [proUserIds, setProUserIds] = useState<Set<string>>(() => new Set());
  const [ownerUserIds, setOwnerUserIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [managerUserIds, setManagerUserIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [editorUserIds, setEditorUserIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [directVoicePeerIds, setDirectVoicePeerIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [activeKey, setActiveKey] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('channel');
  });
  /** DMs opened via New chat before the first message lands in inbox. */
  const [startedDmKeys, setStartedDmKeys] = useState<Set<string>>(
    () => new Set(),
  );
  /** New-chat contact picker (mobile parity — pick a member to DM). */
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newDmQuery, setNewDmQuery] = useState('');
  const newDmSearchRef = useRef<HTMLInputElement | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [draft, setDraft] = useState('');
  const [caret, setCaret] = useState(0);
  const [showEmoji, setShowEmoji] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchDraft, setSearchDraft] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [matchIds, setMatchIds] = useState<string[]>([]);
  const [matchIndex, setMatchIndex] = useState(0);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [showAttach, setShowAttach] = useState(false);
  const [pollOpen, setPollOpen] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [pollMulti, setPollMulti] = useState(false);
  const [pollBusy, setPollBusy] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  /** Image waiting in the crop/effects editor before upload. */
  const [editImage, setEditImage] = useState<File | null>(null);
  const [viewOncePick, setViewOncePick] = useState(false);
  const viewOncePickRef = useRef(false);
  viewOncePickRef.current = viewOncePick;
  const [encryptOn, setEncryptOn] = useState(false);
  const encryptOnRef = useRef(false);
  encryptOnRef.current = encryptOn;
  const [peerChatKey, setPeerChatKey] = useState<string | null>(null);
  const peerChatKeyRef = useRef<string | null>(null);
  peerChatKeyRef.current = peerChatKey;
  const [plainById, setPlainById] = useState<Record<string, string>>({});
  const plainByIdRef = useRef(plainById);
  plainByIdRef.current = plainById;
  const sentPlainRef = useRef<Record<string, string>>({});
  const decryptingRef = useRef(false);
  const decryptAgainRef = useRef(false);
  const decryptAliveRef = useRef(true);
  const [viewOncePhoto, setViewOncePhoto] = useState<string | null>(null);
  const socketRef = useRef<Socket | null>(null);
  // Per-page (not module-level) so one account's messages can never leak into
  // another session's chat after a logout/login.
  const historyCacheRef = useRef(loadWebChatHistory());
  const stickToBottomRef = useRef(true);
  const [awayFromLatest, setAwayFromLatest] = useState(false);
  const [newWhileAway, setNewWhileAway] = useState(0);
  const openUnreadRef = useRef(0);
  const unreadLandedRef = useRef(false);
  useEffect(() => {
    void ensureChatKeyPair().catch(() => undefined);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setPlainById({});
    sentPlainRef.current = {};
    decryptAliveRef.current = true;
    if (!activeKey?.startsWith('dm:')) {
      setEncryptOn(false);
      setPeerChatKey(null);
      return;
    }
    setEncryptOn(true);
    void (async () => {
      try {
        await ensureChatKeyPair();
        const state = await chatApi.getChatEncryption(activeKey);
        if (cancelled) return;
        setEncryptOn(state.enabled);
        const peerId = activeKey
          .slice(3)
          .split(':')
          .find((id) => id && id !== user?.id);
        const key =
          state.peerPublicKey ??
          (peerId ? await fetchPeerPublicKey(peerId) : null);
        if (!cancelled) setPeerChatKey(key);
      } catch {
        if (!cancelled) setPeerChatKey(null);
      }
    })();
    return () => {
      cancelled = true;
      decryptAliveRef.current = false;
    };
  }, [activeKey, user?.id]);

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
          for (const message of messagesRef.current) {
            if (!message.encrypted || !message.text || !isEncryptedPayload(message.text)) {
              continue;
            }
            if (plainByIdRef.current[message.id] || next[message.id]) continue;
            const opened = await revealChatText(message.text, true, key);
            if (opened) next[message.id] = opened;
          }
          if (decryptAliveRef.current && Object.keys(next).length) {
            plainByIdRef.current = { ...plainByIdRef.current, ...next };
            setPlainById((prev) => ({ ...prev, ...next }));
          }
        } while (decryptAgainRef.current && decryptAliveRef.current);
      } finally {
        decryptingRef.current = false;
      }
    };
    void run();
  }, [messages, peerChatKey, activeKey]);

  async function sealOutgoingText(text: string | undefined) {
    if (!encryptOnRef.current || !text?.trim() || !activeKey?.startsWith('dm:')) {
      return { text, encrypted: false };
    }
    await ensureChatKeyPair();
    const peerId = activeKey
      ?.slice(3)
      .split(':')
      .find((id) => id && id !== user?.id);
    const key =
      peerChatKeyRef.current ??
      (peerId ? await fetchPeerPublicKey(peerId) : null);
    if (!key) {
      throw new Error(
        'The other person needs to open chat once before encryption can send',
      );
    }
    peerChatKeyRef.current = key;
    return { text: await encryptChatText(text, key), encrypted: true };
  }

  const onVotePoll = useCallback((optionId: string) => {
    void chatApi.voteChatPoll(optionId).then((res) => {
      setMessages((prev) =>
        prev.map((row) =>
          row.id === res.messageId ? { ...row, poll: res.poll } : row,
        ),
      );
    });
  }, []);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  messagesRef.current = messages;

  // Direct list opens teammate channelKeys that may not be in `channels`
  // yet (no prior messages). Synthesize a DM channel so the composer shows.
  const active = useMemo((): ChatChannel | null => {
    if (!activeKey) return null;
    const fromList = channels.find((c) => c.channelKey === activeKey);
    if (fromList) return fromList;
    const mate = teammates.find((t) => t.channelKey === activeKey);
    if (mate) {
      return {
        channelKey: mate.channelKey,
        type: 'DM',
        title: mate.name,
        peerUserId: mate.userId,
        peerAvatarUrl: mate.avatarUrl,
        memberCount: null,
        unreadCount: 0,
        lastMessageAt: null,
        lastPreview: null,
      };
    }
    if (activeKey === 'guild') {
      return {
        channelKey: 'guild',
        type: 'ORG',
        title: 'Guild Chat',
        peerUserId: null,
        peerAvatarUrl: null,
        memberCount: null,
        unreadCount: 0,
        lastMessageAt: null,
        lastPreview: null,
      };
    }
    if (activeKey.startsWith('dm:') && user?.id) {
      const parts = activeKey.split(':');
      const peerUserId = parts[1] === user.id ? parts[2] : parts[1];
      return {
        channelKey: activeKey,
        type: 'DM',
        title: 'Direct message',
        peerUserId: peerUserId ?? null,
        peerAvatarUrl: null,
        memberCount: null,
        unreadCount: 0,
        lastMessageAt: null,
        lastPreview: null,
      };
    }
    return null;
  }, [channels, teammates, activeKey, user?.id]);

  /** Same rules as mobile chat header headset. */
  const voiceTarget = useMemo((): {
    room: VoiceRoomKind;
    peerId?: string;
    peerName?: string;
  } | null => {
    if (!active) return null;
    if (active.channelKey === 'organization') {
      // Shared by members of every game guild in the organization.
      return { room: 'organization' };
    }
    if (
      active.channelKey === 'guild' ||
      active.channelKey.startsWith('guild:') ||
      variant === 'guild'
    ) {
      return { room: 'guild' };
    }
    if (active.channelKey === 'org' || active.type === 'ORG') {
      return { room: 'team' };
    }
    if (
      active.type === 'DM' &&
      active.peerUserId &&
      canDirectVoice &&
      directVoicePeerIds.has(active.peerUserId)
    ) {
      return {
        room: 'direct',
        peerId: active.peerUserId,
        peerName: active.title,
      };
    }
    return null;
  }, [active, variant, canDirectVoice, directVoicePeerIds]);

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
        setDirectVoicePeerIds(new Set((res.peers ?? []).map((p) => p.id)));
      })
      .catch(() => {
        if (!cancelled) setDirectVoicePeerIds(new Set());
      });
    return () => {
      cancelled = true;
    };
  }, [canDirectVoice]);

  const groupChannels = useMemo(
    () => channels.filter((c) => c.type === 'ORG'),
    [channels],
  );

  const dmChannels = useMemo(() => {
    const fromInbox = channels.filter((c) => c.type === 'DM');
    const byKey = new Map(fromInbox.map((c) => [c.channelKey, c]));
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
  }, [channels, startedDmKeys, teammates]);

  const peerIsPro = (userId: string | null | undefined) =>
    !!userId && proUserIds.has(userId);
  const peerIsOwner = (userId: string | null | undefined) =>
    !!userId && ownerUserIds.has(userId);
  const peerIsManager = (userId: string | null | undefined) =>
    !!userId && managerUserIds.has(userId);
  const peerIsEditor = (userId: string | null | undefined) =>
    !!userId && editorUserIds.has(userId);
  const peerIsCreator = (userId: string | null | undefined) =>
    !!userId && creatorUserIds.has(userId);

  const newChatCandidates = useMemo(() => {
    const open = new Set(dmChannels.map((d) => d.channelKey));
    return teammates.filter((t) => !open.has(t.channelKey));
  }, [teammates, dmChannels]);

  const filteredNewChatCandidates = useMemo(() => {
    const q = newDmQuery.trim().toLowerCase();
    if (!q) return newChatCandidates;
    return newChatCandidates.filter((t) => {
      const name = t.name.toLowerCase();
      const ign = (t.inGameName ?? '').toLowerCase();
      const email = (t.email ?? '').toLowerCase();
      return name.includes(q) || ign.includes(q) || email.includes(q);
    });
  }, [newChatCandidates, newDmQuery]);

  const [inboxQuery, setInboxQuery] = useState('');
  const [inboxFilter, setInboxFilter] = useState<
    'all' | 'unread' | 'favourites' | 'groups' | 'dms'
  >('all');
  const [favoriteKeys, setFavoriteKeys] = useState<Set<string>>(() => new Set());
  const inboxQ = inboxQuery.trim().toLowerCase();

  useEffect(() => {
    if (!user?.id) {
      setFavoriteKeys(new Set());
      return;
    }
    try {
      const raw = localStorage.getItem(`team-coach.chat.favourites.${user.id}`);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      setFavoriteKeys(
        new Set(
          Array.isArray(parsed)
            ? parsed.filter((item): item is string => typeof item === 'string')
            : [],
        ),
      );
    } catch {
      setFavoriteKeys(new Set());
    }
  }, [user?.id]);

  const toggleFavorite = (channelKey: string) => {
    setFavoriteKeys((prev) => {
      const next = new Set(prev);
      if (next.has(channelKey)) next.delete(channelKey);
      else next.add(channelKey);
      if (user?.id) {
        try {
          localStorage.setItem(
            `team-coach.chat.favourites.${user.id}`,
            JSON.stringify([...next]),
          );
        } catch {
          // Keep the choice for this session.
        }
      }
      return next;
    });
  };

  const passesInboxFilter = (channel: ChatChannel) => {
    if (inboxFilter === 'unread') return channel.unreadCount > 0;
    if (inboxFilter === 'favourites') return favoriteKeys.has(channel.channelKey);
    if (inboxFilter === 'groups') return channel.type === 'ORG';
    return true;
  };

  const filteredGroupChannels = useMemo(() => {
    if (inboxFilter === 'dms') return [];
    return groupChannels.filter((c) => {
      if (inboxQ && !c.title.toLowerCase().includes(inboxQ)) return false;
      return passesInboxFilter(c);
    });
  }, [groupChannels, inboxQ, inboxFilter, favoriteKeys]);
  const filteredDmChannels = useMemo(() => {
    if (inboxFilter === 'groups') return [];
    return dmChannels.filter((c) => {
      if (inboxQ && !c.title.toLowerCase().includes(inboxQ)) return false;
      return passesInboxFilter(c);
    });
  }, [dmChannels, inboxQ, inboxFilter, favoriteKeys]);

  const mentionables = useMemo(() => {
    const key = activeKey ?? (variant === 'guild' ? 'guild' : 'org');
    if (key === 'guild') return guildMentionables;
    if (key === 'org') return rosterMentionables;
    // A DM's peer may be roster or guild-only — `teammates` is the union of
    // both, unlike rosterMentionables.
    return teammates.filter((m) => m.channelKey === key);
  }, [activeKey, variant, guildMentionables, rosterMentionables, teammates]);

  const knownIgns = useMemo(
    () =>
      mentionables
        .map((m) => m.inGameName)
        .filter((v): v is string => !!v),
    [mentionables],
  );

  const mentionState = useMemo(
    () => activeMentionQuery(draft, caret),
    [draft, caret],
  );

  const mentionSuggestions = useMemo(() => {
    if (!mentionState) return [];
    return filterMentionables(mentionables, mentionState.query);
  }, [mentionState, mentionables]);

  useEffect(() => {
    setMentionIndex(0);
  }, [mentionState?.query, mentionState?.start]);

  useEffect(() => {
    const applyMentions = (data: {
      mentionables?: ChatTeammate[];
      teammates?: ChatTeammate[];
      rosterMentionables?: ChatTeammate[];
      guildMentionables?: ChatTeammate[];
    }) => {
      setRosterMentionables(
        data.rosterMentionables ?? data.mentionables ?? data.teammates ?? [],
      );
      setGuildMentionables(data.guildMentionables ?? []);
    };

    setInboxReady(false);
    if (variant === 'guild') {
      // Land straight in Guild Chat; channels/teammates still come from the
      // real API response below, same as the roster path — 1:1 chat is for
      // the whole guild now, not just the esports roster.
      setActiveKey('guild');
    }
    chatApi
      .getChatChannels()
      .then((data) => {
        setChannels(data.channels ?? []);
        // Same pool as mobile: teammates, with mentionable lists as fallback
        // so New chat is never empty when guild/roster seats exist.
        setTeammates(
          mergeTeammates(
            data.teammates,
            data.guildMentionables,
            data.rosterMentionables,
            data.mentionables,
          ),
        );
        applyMentions(data);
        setCreatorUserIds(new Set(data.creatorUserIds ?? []));
        setProUserIds(
          new Set(
            data.proUserIds ??
              (data.rosterMentionables ?? data.mentionables ?? []).map(
                (t) => t.userId,
              ),
          ),
        );
        setOwnerUserIds(new Set(data.ownerUserIds ?? []));
        setManagerUserIds(new Set(data.managerUserIds ?? []));
        setEditorUserIds(new Set(data.editorUserIds ?? []));
      })
      .catch(() => {
        if (variant === 'guild') {
          // Still let a guild-only user open the one channel they always
          // have, even if the full channel/teammate list failed to load.
          setChannels([
            {
              channelKey: 'guild',
              type: 'ORG',
              title: 'Guild Chat',
              peerUserId: null,
              peerAvatarUrl: null,
              memberCount: null,
              unreadCount: 0,
              lastMessageAt: null,
              lastPreview: null,
            },
          ]);
        } else {
          setChannels([]);
        }
        setTeammates([]);
        setRosterMentionables([]);
        setGuildMentionables([]);
        setCreatorUserIds(new Set());
      })
      .finally(() => setInboxReady(true));
  }, [variant]);

  // One socket for the whole page. Previously every channel switch tore the
  // socket down and reconnected only AFTER history + mark-read had finished,
  // which is what made switching chats feel slow.
  useEffect(() => {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!token) return;
    const socket = chatApi.connectChatSocket(token);
    socketRef.current = socket;
    return () => {
      socket.disconnect();
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!activeKey) return;
    const socket = socketRef.current;
    let cancelled = false;

    // Show what we already have for this channel straight away, then refresh.
    // (Avoids both a blank list and the previous channel's messages lingering.)
    const cached = historyCacheRef.current.get(activeKey) ?? [];
    setMessages(cached);
    setHistoryLoading(cached.length === 0);
    unreadLandedRef.current = false;
    const opened = channels.find((c) => c.channelKey === activeKey);
    openUnreadRef.current = opened?.unreadCount ?? 0;
    const landOnUnread = openUnreadRef.current > 0;
    stickToBottomRef.current = !landOnUnread;
    setAwayFromLatest(landOnUnread);
    setNewWhileAway(0);

    const markSeen = () => {
      socket?.emit('channel:join', { channelKey: activeKey });
      socket?.emit('channel:delivered', { channelKey: activeKey });
      socket?.emit('channel:read', { channelKey: activeKey });
    };
    let historyLoaded = false;
    const liveDuringFetch: ChatMessage[] = [];
    const onMessage = (message: ChatMessage) => {
      if (message.channelKey && message.channelKey !== activeKey) return;
      if (!historyLoaded) liveDuringFetch.push(message);
      if (message.clientId) {
        const kept = sentPlainRef.current[message.clientId];
        if (kept && !isEncryptedPayload(kept)) {
          sentPlainRef.current[message.id] = kept;
          setPlainById((current) =>
            current[message.id] ? current : { ...current, [message.id]: kept },
          );
        }
      }
      setMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev;
        if (message.clientId) {
          const idx = prev.findIndex(
            (m) => m.id === message.clientId || m.clientId === message.clientId,
          );
          if (idx >= 0) {
            const next = prev.slice();
            next[idx] = message;
            historyCacheRef.current.set(activeKey, next);
            persistWebChatHistory(historyCacheRef.current);
            return next;
          }
        }
        const next = [...prev, message];
        historyCacheRef.current.set(activeKey, next);
        persistWebChatHistory(historyCacheRef.current);
        if (!stickToBottomRef.current) setNewWhileAway((n) => n + 1);
        return next;
      });
      void chatApi.markChatRead(activeKey).catch(() => undefined);
      socket?.emit('channel:read', { channelKey: activeKey });
    };
    const onPoll = (payload: {
      messageId?: string;
      channelKey?: string;
      poll?: ChatMessage['poll'];
    }) => {
      if (payload.channelKey && payload.channelKey !== activeKey) return;
      if (!payload.messageId) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === payload.messageId
            ? { ...m, poll: payload.poll ?? null }
            : m,
        ),
      );
    };

    if (socket) {
      // Already connected → join now; otherwise (first load / reconnect) the
      // 'connect' handler does it.
      if (socket.connected) markSeen();
      socket.on('connect', markSeen);
      socket.on('message:new', onMessage);
      socket.on('poll:updated', onPoll);
    }

    // History and mark-read run in parallel with the socket join; mark-read
    // is fire-and-forget so it never delays the messages appearing.
    const afterId = newestDurableId(cached);
    const historyRequest = afterId
      ? chatApi.getChatHistory(activeKey, undefined, afterId).then((delta) => {
          const extra = Array.isArray(delta) ? delta : [];
          if (extra.length >= chatApi.CHAT_HISTORY_PAGE_SIZE) {
            return chatApi.getChatHistory(activeKey);
          }
          const seen = new Set(cached.map((row) => row.id));
          return [...cached, ...extra.filter((row) => !seen.has(row.id))];
        })
      : chatApi.getChatHistory(activeKey);
    void historyRequest
      .catch(() => cached)
      .then((history) => {
        if (cancelled) return;
        historyLoaded = true;
        setHistoryLoading(false);
        const base = Array.isArray(history) ? history : [];
        const pending = messagesRef.current.filter((m) =>
          m.id.startsWith('pending:'),
        );
        // Keep live rows and in-flight optimistic sends while history lands.
        const list = [
          ...base,
          ...liveDuringFetch.filter((m) => !base.some((h) => h.id === m.id)),
          ...pending.filter(
            (m) =>
              !base.some((h) => h.clientId === m.clientId || h.id === m.id) &&
              !liveDuringFetch.some(
                (h) => h.clientId === m.clientId || h.id === m.id,
              ),
          ),
        ];
        const restored: Record<string, string> = {};
        for (const row of list) {
          const kept =
            (row.clientId && sentPlainRef.current[row.clientId]) ||
            sentPlainRef.current[row.id];
          if (kept && !isEncryptedPayload(kept)) {
            sentPlainRef.current[row.id] = kept;
            restored[row.id] = kept;
          }
        }
        if (Object.keys(restored).length) {
          plainByIdRef.current = { ...plainByIdRef.current, ...restored };
          setPlainById((prev) => ({ ...prev, ...restored }));
        }
        historyCacheRef.current.set(activeKey, list);
        persistWebChatHistory(historyCacheRef.current);
        setMessages(list);
      });
    void chatApi.markChatRead(activeKey).catch(() => undefined);

    return () => {
      cancelled = true;
      if (socket) {
        socket.off('connect', markSeen);
        socket.off('message:new', onMessage);
        socket.off('poll:updated', onPoll);
        if (socket.connected) socket.emit('channel:leave', { channelKey: activeKey });
      }
    };
  }, [activeKey]);

  useEffect(() => {
    if (!activeKey) return;
    if (openUnreadRef.current > 0) return;
    const opened = channels.find((c) => c.channelKey === activeKey);
    if (opened?.unreadCount) openUnreadRef.current = opened.unreadCount;
  }, [activeKey, channels]);

  useEffect(() => {
    if (!searchOpen) {
      setSearchDraft('');
      setSearchQuery('');
      setMatchIds([]);
      setHighlightId(null);
      return;
    }
    const t = setTimeout(() => setSearchQuery(searchDraft.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [searchDraft, searchOpen]);

  useEffect(() => {
    if (!activeKey || !searchQuery) {
      setMatchIds([]);
      setHighlightId(null);
      return;
    }
    let cancelled = false;
    chatApi.searchChatMessages(activeKey, searchQuery).then((hits) => {
      if (cancelled) return;
      const ids = hits.map((h) => h.id);
      setMatchIds(ids);
      setMatchIndex(0);
      const first = ids[0];
      if (first) {
        setHighlightId(first);
        requestAnimationFrame(() => {
          document
            .getElementById(`msg-${first}`)
            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [searchQuery, activeKey]);

  useEffect(() => {
    if (searchQuery) return;
    const unreadCount = openUnreadRef.current;
    if (unreadCount > 0 && !unreadLandedRef.current && messages.length > 0) {
      unreadLandedRef.current = true;
      stickToBottomRef.current = false;
      setAwayFromLatest(true);
      const firstUnread =
        messages[Math.max(0, messages.length - unreadCount)] ?? messages[0];
      requestAnimationFrame(() => {
        document
          .getElementById(`msg-${firstUnread.id}`)
          ?.scrollIntoView({ block: 'start', behavior: 'auto' });
      });
      return;
    }
    if (!stickToBottomRef.current) return;
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages?.length ?? 0, searchQuery, activeKey]);

  function openChannel(channelKey: string) {
    const opened = channels.find((c) => c.channelKey === channelKey);
    openUnreadRef.current = opened?.unreadCount ?? 0;
    setActiveKey(channelKey);
  }

  function startDirectChat(channelKey: string) {
    setStartedDmKeys((prev) => {
      if (prev.has(channelKey)) return prev;
      const next = new Set(prev);
      next.add(channelKey);
      return next;
    });
    setActiveKey(channelKey);
    setNewChatOpen(false);
    setNewDmQuery('');
    setSearchOpen(false);
    setShowEmoji(false);
  }

  useEffect(() => {
    if (!newChatOpen) return;
    const id = requestAnimationFrame(() => newDmSearchRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [newChatOpen]);

  function syncCaret() {
    const el = inputRef.current;
    if (el) setCaret(el.selectionStart ?? el.value.length);
  }

  function applyDraft(next: string, nextCaret: number) {
    setDraft(next);
    setCaret(nextCaret);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(nextCaret, nextCaret);
    });
  }

  function pickEmoji(emoji: string) {
    const el = inputRef.current;
    const start = el?.selectionStart ?? draft.length;
    const end = el?.selectionEnd ?? draft.length;
    const next = draft.slice(0, start) + emoji + draft.slice(end);
    applyDraft(next, start + emoji.length);
  }

  function pickMention(mate: MentionCandidate) {
    if (!mentionState || !mate.inGameName) return;
    const { text, caret: nextCaret } = insertMention(
      draft,
      caret,
      mentionState.start,
      mate.inGameName,
    );
    applyDraft(text, nextCaret);
  }

  function onSend(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !socketRef.current || !activeKey || uploadPct != null) return;
    const clientId = nextClientId();
    sentPlainRef.current[clientId] = text;
    const optimistic: ChatMessage = {
      id: clientId,
      clientId,
      channelKey: activeKey,
      senderId: user?.id ?? '',
      senderName: user?.name ?? 'You',
      senderRole: null,
      senderIsOwner: false,
      text,
      mediaUrl: null,
      mediaType: null,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => {
      const next = prev.some((m) => m.id === clientId) ? prev : [...prev, optimistic];
      historyCacheRef.current.set(activeKey, next);
      persistWebChatHistory(historyCacheRef.current);
      return next;
    });
    stickToBottomRef.current = true;
    setAwayFromLatest(false);
    setNewWhileAway(0);
    void sealOutgoingText(text)
      .then((sealed) => {
        socketRef.current?.emit('message:send', {
          channelKey: activeKey,
          text: sealed.text,
          encrypted: sealed.encrypted,
          clientId,
        });
      })
      .catch((err: Error) => {
        setUploadError(err.message || 'Could not encrypt message');
        setMessages((prev) => prev.filter((m) => m.id !== clientId));
      });
    setDraft('');
    setCaret(0);
    setShowEmoji(false);
    setShowAttach(false);
  }

  async function sendMediaFile(file: File) {
    if (!socketRef.current || !activeKey || uploadPct != null) return;
    setUploadError(null);
    setShowAttach(false);
    setShowEmoji(false);
    setUploadPct(0);
    const caption = draft.trim();
    try {
      const viewOnce = viewOncePickRef.current && file.type.startsWith('image/');
      setViewOncePick(false);
      const uploaded = await chatApi.uploadChatMedia(file, {
        onProgress: setUploadPct,
        viewOnce,
      });
      const sealed = await sealOutgoingText(caption || undefined);
      socketRef.current.emit('message:send', {
        channelKey: activeKey,
        text: sealed.text,
        encrypted: sealed.encrypted,
        mediaUrl: uploaded.mediaUrl,
        mediaType: uploaded.mediaType,
        viewOnce,
        clientId: nextClientId(),
      });
      if (caption) {
        setDraft('');
        setCaret(0);
      }
    } catch (err) {
      const msg =
        (err as { response?: { data?: { message?: string | string[] } } })
          ?.response?.data?.message;
      setUploadError(
        Array.isArray(msg)
          ? msg.join(', ')
          : typeof msg === 'string'
            ? msg
            : (err as Error)?.message || 'Could not upload media',
      );
    } finally {
      setUploadPct(null);
    }
  }

  function onPickedFiles(files: FileList | null) {
    const file = files?.[0];
    if (!file) {
      setViewOncePick(false);
      return;
    }
    if (file.type.startsWith('image/')) {
      setEditImage(file);
      setShowAttach(false);
      return;
    }
    void sendMediaFile(file);
  }

  async function startVoiceNote() {
    if (recording || uploadPct != null) return;
    setViewOncePick(false);
    setUploadError(null);
    setShowAttach(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordStreamRef.current = stream;
      recordChunksRef.current = [];
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordChunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        recordStreamRef.current = null;
        const blob = new Blob(recordChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        recordChunksRef.current = [];
        if (blob.size < 256) {
          setUploadError('Voice note was too short');
          return;
        }
        const file = new File([blob], `voice-${Date.now()}.webm`, {
          type: blob.type || 'audio/webm',
        });
        void sendMediaFile(file);
      };
      recorder.start();
      setRecording(true);
    } catch {
      setUploadError('Microphone permission denied');
    }
  }

  function stopVoiceNote() {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') {
      setRecording(false);
      return;
    }
    recorder.stop();
    mediaRecorderRef.current = null;
    setRecording(false);
  }

  useEffect(() => {
    return () => {
      mediaRecorderRef.current?.stop();
      recordStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  function onComposerKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (mentionSuggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setMentionIndex((i) => (i + 1) % mentionSuggestions.length);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setMentionIndex(
        (i) => (i - 1 + mentionSuggestions.length) % mentionSuggestions.length,
      );
      return;
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
      const pick = mentionSuggestions[mentionIndex];
      if (pick) {
        e.preventDefault();
        pickMention(pick);
      }
    }
    if (e.key === 'Escape') {
      setCaret(draft.length);
    }
  }

  function goMatch(delta: number) {
    if (matchIds.length === 0) return;
    const next =
      ((matchIndex + delta) % matchIds.length + matchIds.length) %
      matchIds.length;
    setMatchIndex(next);
    const id = matchIds[next];
    setHighlightId(id);
    document
      .getElementById(`msg-${id}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  return (
    <>
      <div className="topbar">
        <div>
          <h1>
            {variant === 'guild'
              ? (guild?.name ?? 'Guild Chat')
              : (org?.name ?? 'Team Chat')}
          </h1>
          <p>{variant === 'guild' ? 'Guild chat' : 'Team chat'}</p>
        </div>
      </div>
      <div className="content flush chat-page">
        <div
          className={`chat-layout${
            activeKey ? ' chat-layout--thread' : ' chat-layout--inbox'
          }`}
        >
          <div className="chat-inbox">
            <div className="chat-inbox-head">
              <h2 className="chat-inbox-section chat-inbox-section-first">
                Chats
              </h2>
              <button
                type="button"
                className="chat-new-chat-btn"
                onClick={() => {
                  setNewDmQuery('');
                  setNewChatOpen(true);
                }}
              >
                New chat
              </button>
            </div>
            <label className="chat-inbox-search">
              <span className="sr-only">Search chats</span>
              <input
                type="search"
                value={inboxQuery}
                onChange={(e) => setInboxQuery(e.target.value)}
                placeholder="Search by name or email"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
              />
            </label>
            <div className="chat-filter-row" role="tablist" aria-label="Chat filters">
              {(
                [
                  ['all', 'All'],
                  ['unread', 'Unread'],
                  ['favourites', 'Favourites'],
                  ['groups', 'Groups'],
                  ['dms', 'DM'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={inboxFilter === id}
                  className={`chat-filter-chip${inboxFilter === id ? ' is-active' : ''}`}
                  onClick={() => setInboxFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            {!inboxReady ? (
              <ListSkeleton rows={7} />
            ) : (
              <>
                {inboxFilter !== 'dms' &&
                (inboxFilter !== 'groups' || filteredGroupChannels.length > 0) ? (
                <h2 className="chat-inbox-section">Group chats</h2>
                ) : null}
                <div className="list">
                  {filteredGroupChannels.map((ch) => (
                    <div className="chat-favourite-row" key={ch.channelKey}>
                    <button
                      type="button"
                      className={`list-row${
                        activeKey === ch.channelKey ? ' is-active' : ''
                      }`}
                      onClick={() => openChannel(ch.channelKey)}
                    >
                      <ContactAvatar name={ch.title} url={ch.peerAvatarUrl} />
                      <div className="chat-inbox-row-copy">
                        <strong>{ch.title}</strong>
                        <span>
                          {[
                            ch.memberCount != null
                              ? `${ch.memberCount} members`
                              : null,
                            ch.lastPreview ?? 'No messages yet',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </div>
                      {ch.unreadCount > 0 ? (
                        <span className="badge">{ch.unreadCount}</span>
                      ) : null}
                    </button>
                    <button
                      type="button"
                      className={`chat-favourite-btn${favoriteKeys.has(ch.channelKey) ? ' is-active' : ''}`}
                      aria-pressed={favoriteKeys.has(ch.channelKey)}
                      aria-label={
                        favoriteKeys.has(ch.channelKey)
                          ? `Remove ${ch.title} from favourites`
                          : `Add ${ch.title} to favourites`
                      }
                      onClick={() => toggleFavorite(ch.channelKey)}
                    >
                      ♥
                    </button>
                    </div>
                  ))}
                  {filteredGroupChannels.length === 0 && inboxFilter === 'all' ? (
                    <p className="muted chat-direct-hint">
                      {inboxQ ? 'No matching group chats.' : 'No group chats.'}
                    </p>
                  ) : null}
                  {filteredGroupChannels.length === 0 && inboxFilter === 'groups' ? (
                    <p className="muted chat-direct-hint">No group chats.</p>
                  ) : null}
                </div>
                {inboxFilter === 'groups' ? null : (
                <h2 className="chat-inbox-section">Direct messages</h2>
                )}
                {inboxFilter === 'groups' ? null : (
                <div className="list">
                  {filteredDmChannels.map((ch) => (
                    <div className="chat-favourite-row" key={ch.channelKey}>
                    <button
                      type="button"
                      className={`list-row${
                        activeKey === ch.channelKey ? ' is-active' : ''
                      }`}
                      onClick={() => openChannel(ch.channelKey)}
                    >
                      <ContactAvatar name={ch.title} url={ch.peerAvatarUrl} />
                      <div className="chat-inbox-row-copy">
                        <strong className="name-with-badge">
                          {peerIsCreator(ch.peerUserId) ? (
                            <CreatorBadge compact />
                          ) : null}
                          {peerIsPro(ch.peerUserId) ? <ProBadge compact /> : null}
                          {peerIsOwner(ch.peerUserId) ? <OwnerBadge compact /> : null}
                          {peerIsManager(ch.peerUserId) ? <ManagerBadge compact /> : null}
                          {peerIsEditor(ch.peerUserId) ? <EditorBadge compact /> : null}
                          <span>{ch.title}</span>
                        </strong>
                        <span>{ch.lastPreview ?? 'No messages yet'}</span>
                      </div>
                      {ch.unreadCount > 0 ? (
                        <span className="badge">{ch.unreadCount}</span>
                      ) : null}
                    </button>
                    <button
                      type="button"
                      className={`chat-favourite-btn${favoriteKeys.has(ch.channelKey) ? ' is-active' : ''}`}
                      aria-pressed={favoriteKeys.has(ch.channelKey)}
                      aria-label={
                        favoriteKeys.has(ch.channelKey)
                          ? `Remove ${ch.title} from favourites`
                          : `Add ${ch.title} to favourites`
                      }
                      onClick={() => toggleFavorite(ch.channelKey)}
                    >
                      ♥
                    </button>
                    </div>
                  ))}
                  {inboxFilter !== 'all' &&
                  filteredDmChannels.length === 0 &&
                  filteredGroupChannels.length === 0 ? (
                    <p className="muted chat-direct-hint">
                      {inboxFilter === 'unread'
                        ? 'No unread chats.'
                        : inboxFilter === 'favourites'
                          ? 'No favourite chats. Use the heart on a chat to add it to Favourites.'
                          : inboxFilter === 'dms'
                            ? 'No direct messages.'
                            : 'No chats.'}
                    </p>
                  ) : null}
                  {inboxFilter === 'all' &&
                  filteredDmChannels.length === 0 &&
                  newChatCandidates.length === 0 ? (
                    <p className="muted">
                      {teammates.length === 0
                        ? 'No teammates yet.'
                        : inboxQ
                          ? 'No matches.'
                          : 'Tap New chat to message someone.'}
                    </p>
                  ) : null}
                  {inboxFilter === 'all' &&
                  filteredDmChannels.length === 0 &&
                  newChatCandidates.length > 0 &&
                  !inboxQ ? (
                    <p className="muted chat-direct-hint">
                      Chats with messages show up here.
                    </p>
                  ) : null}
                </div>
                )}
              </>
            )}
          </div>

          <div className="chat-thread">
            {!activeKey || !active ? (
              <div className="content">
                <p className="muted">Select a chat to start messaging.</p>
              </div>
            ) : (
              <>
                <div className="chat-thread-header">
                  <button
                    type="button"
                    className="btn btn-icon"
                    onClick={() => setActiveKey(null)}
                    aria-label="Back"
                  >
                    ←
                  </button>
                  <h2 className="name-with-badge">
                    {active.type === 'DM' && peerIsCreator(active.peerUserId) ? (
                      <CreatorBadge compact />
                    ) : null}
                    {active.type === 'DM' && peerIsPro(active.peerUserId) ? (
                      <ProBadge compact />
                    ) : null}
                    {active.type === 'DM' && peerIsOwner(active.peerUserId) ? (
                      <OwnerBadge compact />
                    ) : null}
                    {active.type === 'DM' && peerIsManager(active.peerUserId) ? (
                      <ManagerBadge compact />
                    ) : null}
                    {active.type === 'DM' && peerIsEditor(active.peerUserId) ? (
                      <EditorBadge compact />
                    ) : null}
                    <span>{active.title}</span>
                  </h2>
                  {voiceTarget ? (
                    <VoiceJoinHeaderButton
                      room={voiceTarget.room}
                      peerId={voiceTarget.peerId}
                      peerName={voiceTarget.peerName}
                    />
                  ) : null}
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => setSearchOpen((v) => !v)}
                    aria-label="Search chat"
                  >
                    ⌕
                  </button>
                </div>
                {active.type === 'DM' ? (
                  <button
                    type="button"
                    className="chat-encrypt-toggle"
                    aria-pressed={encryptOn}
                    onClick={() => {
                      void (async () => {
                        try {
                          await ensureChatKeyPair();
                          const next = await chatApi.setChatEncryption(
                            active.channelKey,
                            !encryptOn,
                          );
                          setEncryptOn(next.enabled);
                        } catch (err) {
                          const msg = (
                            err as {
                              response?: { data?: { message?: string } };
                            }
                          )?.response?.data?.message;
                          setUploadError(
                            typeof msg === 'string'
                              ? msg
                              : 'Could not change encryption',
                          );
                        }
                      })();
                    }}
                  >
                    {encryptOn
                      ? 'Encryption on · messages are encrypted'
                      : 'Encryption off · tap to encrypt this chat'}
                  </button>
                ) : null}

                {searchOpen ? (
                  <div className="search-inline">
                    <input
                      value={searchDraft}
                      onChange={(e) => setSearchDraft(e.target.value)}
                      placeholder="Search in chat"
                      aria-label="Search in chat"
                    />
                    <span>
                      {searchQuery
                        ? matchIds.length
                          ? `${matchIndex + 1}/${matchIds.length}`
                          : '0'
                        : ''}
                    </span>
                    <button
                      type="button"
                      className="btn btn-icon"
                      onClick={() => goMatch(-1)}
                      disabled={matchIds.length < 2}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="btn btn-icon"
                      onClick={() => goMatch(1)}
                      disabled={matchIds.length < 2}
                    >
                      ↓
                    </button>
                  </div>
                ) : null}

                <div className="messages-wrap">
                <div
                  className="messages"
                  ref={listRef}
                  tabIndex={-1}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    const away =
                      el.scrollHeight - el.scrollTop - el.clientHeight > 80;
                    stickToBottomRef.current = !away;
                    setAwayFromLatest(away);
                    if (!away) setNewWhileAway(0);
                  }}
                >
                  <div className="chat-thread-watermark" aria-hidden="true">
                    <img src="/sacred-logo-512.png" alt="" />
                  </div>
                  {historyLoading && messages.length === 0 ? (
                    <ListSkeleton rows={7} />
                  ) : null}
                  {messages.map((m, index) => {
                    const prev = index > 0 ? messages[index - 1] : null;
                    const day = chatDayLabel(m.createdAt, formatDate);
                    const prevDay = prev
                      ? chatDayLabel(prev.createdAt, formatDate)
                      : '';
                    const unreadCount = openUnreadRef.current;
                    const firstUnread =
                      unreadCount > 0
                        ? messages[Math.max(0, messages.length - unreadCount)]
                        : null;
                    return (
                      <Fragment key={m.id}>
                        {day && day !== prevDay ? (
                          <div className="chat-date-sep">
                            <span>{day}</span>
                          </div>
                        ) : null}
                        {firstUnread?.id === m.id ? (
                          <div className="chat-unread-sep">
                            <span>
                              {unreadCount === 1
                                ? '1 unread message'
                                : `${unreadCount} unread messages`}
                            </span>
                          </div>
                        ) : null}
                        <MessageBubble
                          m={
                            plainById[m.id] ||
                            (m.clientId ? sentPlainRef.current[m.clientId] : undefined) ||
                            sentPlainRef.current[m.id]
                              ? {
                                  ...m,
                                  text:
                                    plainById[m.id] ||
                                    (m.clientId
                                      ? sentPlainRef.current[m.clientId]
                                      : undefined) ||
                                    sentPlainRef.current[m.id] ||
                                    m.text,
                                }
                              : m.encrypted && isEncryptedPayload(m.text)
                                ? { ...m, text: 'Encrypted message' }
                                : m
                          }
                          mine={m.senderId === user?.id}
                          highlighted={highlightId === m.id}
                          knownIgns={knownIgns}
                          onVotePoll={onVotePoll}
                          onOpenViewOnce={(message) => {
                            void chatApi
                              .openViewOncePhoto(message.id)
                              .then((opened) => {
                                const src = resolveMediaUrl(opened.mediaUrl);
                                if (!src) {
                                  setMessages((prev) =>
                                    prev.map((row) =>
                                      row.id === message.id
                                        ? {
                                            ...row,
                                            viewOnceOpened: true,
                                            mediaUrl: null,
                                          }
                                        : row,
                                    ),
                                  );
                                  return;
                                }
                                setViewOncePhoto(src);
                                if (message.senderId !== user?.id) {
                                  setMessages((prev) =>
                                    prev.map((row) =>
                                      row.id === message.id
                                        ? {
                                            ...row,
                                            viewOnceOpened: true,
                                            mediaUrl: null,
                                          }
                                        : row,
                                    ),
                                  );
                                }
                              })
                              .catch(() =>
                                setUploadError('Could not open that photo'),
                              );
                          }}
                        />
                      </Fragment>
                    );
                  })}
                </div>
                {awayFromLatest ? (
                  <button
                    type="button"
                    className="chat-jump-latest"
                    aria-label="Jump to latest messages"
                    onClick={() => {
                      stickToBottomRef.current = true;
                      setAwayFromLatest(false);
                      setNewWhileAway(0);
                      listRef.current?.scrollTo({
                        top: listRef.current.scrollHeight,
                        behavior: 'auto',
                      });
                    }}
                    onBlur={(e) => {
                      if (!awayFromLatest) return;
                      if (e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        return;
                      }
                      if (!e.relatedTarget) listRef.current?.focus();
                    }}
                  >
                    <span aria-hidden="true">↓</span>
                    {newWhileAway > 0 ? (
                      <span className="chat-jump-latest-badge">
                        {newWhileAway > 99 ? '99+' : newWhileAway}
                      </span>
                    ) : null}
                  </button>
                ) : null}
                </div>

                {showAttach ? (
                  <div className="chat-attach-menu" role="menu" aria-label="Attach">
                    <button
                      type="button"
                      role="menuitem"
                      className="chat-attach-item"
                      onClick={() => {
                        setViewOncePick(false);
                        imageInputRef.current?.click();
                      }}
                      disabled={uploadPct != null || recording}
                    >
                      <span className="chat-attach-glyph" aria-hidden>
                        🖼
                      </span>
                      Gallery
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="chat-attach-item"
                      onClick={() => {
                        setViewOncePick(true);
                        imageInputRef.current?.click();
                      }}
                      disabled={uploadPct != null || recording}
                    >
                      <span className="chat-attach-glyph" aria-hidden>
                        1️⃣
                      </span>
                      View once
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="chat-attach-item"
                      onClick={() => {
                        setViewOncePick(false);
                        videoInputRef.current?.click();
                      }}
                      disabled={uploadPct != null || recording}
                    >
                      <span className="chat-attach-glyph" aria-hidden>
                        🎬
                      </span>
                      Video
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="chat-attach-item"
                      onClick={() => {
                        setViewOncePick(false);
                        cameraInputRef.current?.click();
                      }}
                      disabled={uploadPct != null || recording}
                    >
                      <span className="chat-attach-glyph" aria-hidden>
                        📷
                      </span>
                      Camera
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="chat-attach-item"
                      onClick={() =>
                        recording ? stopVoiceNote() : void startVoiceNote()
                      }
                      disabled={uploadPct != null}
                    >
                      <span className="chat-attach-glyph" aria-hidden>
                        🎙
                      </span>
                      {recording ? 'Stop voice' : 'Voice note'}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="chat-attach-item"
                      onClick={() => {
                        setShowAttach(false);
                        setPollOpen(true);
                      }}
                      disabled={uploadPct != null || recording}
                    >
                      <span className="chat-attach-glyph" aria-hidden>
                        📊
                      </span>
                      Poll
                    </button>
                  </div>
                ) : null}

                {pollOpen ? (
                  <div className="chat-poll-composer" role="dialog" aria-label="Create poll">
                    <strong>Create poll</strong>
                    <input
                      className="input"
                      value={pollQuestion}
                      onChange={(e) => setPollQuestion(e.target.value)}
                      placeholder="Ask a question"
                      maxLength={200}
                    />
                    {pollOptions.map((opt, i) => (
                      <div key={`po-${i}`} className="chat-poll-composer-row">
                        <input
                          className="input"
                          value={opt}
                          onChange={(e) => {
                            const next = [...pollOptions];
                            next[i] = e.target.value;
                            setPollOptions(next);
                          }}
                          placeholder={`Option ${i + 1}`}
                          maxLength={100}
                        />
                        {pollOptions.length > 2 ? (
                          <button
                            type="button"
                            className="btn btn-ghost"
                            onClick={() =>
                              setPollOptions(
                                pollOptions.filter((_, idx) => idx !== i),
                              )
                            }
                          >
                            Remove
                          </button>
                        ) : null}
                      </div>
                    ))}
                    {pollOptions.length < 12 ? (
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => setPollOptions([...pollOptions, ''])}
                      >
                        Add option
                      </button>
                    ) : null}
                    <label className="chat-poll-multi">
                      <input
                        type="checkbox"
                        checked={pollMulti}
                        onChange={(e) => setPollMulti(e.target.checked)}
                      />
                      Allow multiple answers
                    </label>
                    <div className="chat-poll-composer-actions">
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => {
                          setPollOpen(false);
                          setPollQuestion('');
                          setPollOptions(['', '']);
                          setPollMulti(false);
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="btn"
                        disabled={
                          pollBusy ||
                          !pollQuestion.trim() ||
                          pollOptions.map((o) => o.trim()).filter(Boolean)
                            .length < 2
                        }
                        onClick={() => {
                          if (!activeKey) return;
                          setPollBusy(true);
                          void chatApi
                            .createChatPoll({
                              channelKey: activeKey,
                              question: pollQuestion.trim(),
                              options: pollOptions
                                .map((o) => o.trim())
                                .filter(Boolean),
                              allowMultipleAnswers: pollMulti,
                            })
                            .then((res) => {
                              setMessages((prev) =>
                                prev.some((m) => m.id === res.message.id)
                                  ? prev
                                  : [...prev, res.message],
                              );
                              setPollOpen(false);
                              setPollQuestion('');
                              setPollOptions(['', '']);
                              setPollMulti(false);
                            })
                            .finally(() => setPollBusy(false));
                        }}
                      >
                        {pollBusy ? 'Sending…' : 'Send poll'}
                      </button>
                    </div>
                  </div>
                ) : null}

                {showEmoji ? (
                  <div className="emoji-bar" role="listbox" aria-label="Emoji">
                    {CHAT_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        className="emoji-bar-btn"
                        onClick={() => pickEmoji(emoji)}
                      >
                        {emoji}
                      </button>
                    ))}
                    <span className="emoji-bar-hint muted">
                      Or type / paste any emoji
                    </span>
                  </div>
                ) : null}

                {mentionSuggestions.length > 0 ? (
                  <div className="mention-menu" role="listbox" aria-label="Mention">
                    {mentionSuggestions.map((mate, i) => (
                      <button
                        key={mate.userId}
                        type="button"
                        className={`mention-option${
                          i === mentionIndex ? ' active' : ''
                        }`}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          pickMention(mate);
                        }}
                      >
                        <strong>@{mate.inGameName}</strong>
                        <span>{mate.name}</span>
                      </button>
                    ))}
                  </div>
                ) : null}

                {uploadPct != null ? (
                  <div className="chat-upload-status" role="status">
                    Uploading… {Math.round(uploadPct * 100)}%
                    <progress
                      className="chat-upload-progress"
                      max={100}
                      value={Math.round(uploadPct * 100)}
                    />
                  </div>
                ) : null}
                {recording ? (
                  <div className="chat-upload-status recording" role="status">
                    Recording voice note…
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={stopVoiceNote}
                    >
                      Stop &amp; send
                    </button>
                  </div>
                ) : null}
                {uploadError ? (
                  <p className="error chat-upload-error">{uploadError}</p>
                ) : null}

                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => {
                    onPickedFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/*"
                  hidden
                  onChange={(e) => {
                    onPickedFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  hidden
                  onChange={(e) => {
                    onPickedFiles(e.target.files);
                    e.target.value = '';
                  }}
                />

                <form className="composer" onSubmit={onSend}>
                  <button
                    type="button"
                    className="btn btn-icon composer-attach-toggle"
                    onClick={() => {
                      setShowAttach((v) => !v);
                      setShowEmoji(false);
                    }}
                    aria-label="Attach"
                    aria-pressed={showAttach}
                    disabled={uploadPct != null}
                  >
                    +
                  </button>
                  <button
                    type="button"
                    className="btn btn-icon composer-emoji-toggle"
                    onClick={() => {
                      setShowEmoji((v) => !v);
                      setShowAttach(false);
                    }}
                    aria-label="Emoji"
                    aria-pressed={showEmoji}
                  >
                    😊
                  </button>
                  <input
                    ref={inputRef}
                    value={draft}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      setCaret(e.target.selectionStart ?? e.target.value.length);
                    }}
                    onClick={syncCaret}
                    onKeyUp={syncCaret}
                    onSelect={syncCaret}
                    onKeyDown={onComposerKeyDown}
                    placeholder={
                      recording
                        ? 'Recording…'
                        : 'Message… caption optional with media'
                    }
                    aria-label="Message"
                    disabled={recording}
                  />
                  <button
                    className="btn btn-primary"
                    type="submit"
                    disabled={!draft.trim() || uploadPct != null || recording}
                  >
                    Send
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      </div>

      {viewOncePhoto ? (
        <AppDialog
          open
          wide
          title="View once photo"
          onClose={() => setViewOncePhoto(null)}
        >
          <img src={viewOncePhoto} alt="" className="media-viewer-image" />
        </AppDialog>
      ) : null}

      {editImage ? (
        <ImageEditDialog
          file={editImage}
          doneLabel="Send"
          onCancel={() => {
            setEditImage(null);
            setViewOncePick(false);
          }}
          onDone={(next) => {
            setEditImage(null);
            void sendMediaFile(next);
          }}
        />
      ) : null}

      <AppDialog
        open={newChatOpen}
        title="New chat"
        onClose={() => {
          setNewChatOpen(false);
          setNewDmQuery('');
        }}
      >
        <p className="chat-new-dm-hint">Choose a contact to start messaging</p>
        <input
          ref={newDmSearchRef}
          type="search"
          className="chat-new-dm-search"
          value={newDmQuery}
          onChange={(e) => setNewDmQuery(e.target.value)}
          placeholder="Search by name or email"
          aria-label="Search contacts"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="search"
        />
        <div className="chat-new-dm-list" role="listbox" aria-label="Contacts">
          {filteredNewChatCandidates.map((t) => (
            <button
              key={t.userId}
              type="button"
              role="option"
              className="chat-new-dm-contact"
              onClick={() => startDirectChat(t.channelKey)}
            >
              <ContactAvatar name={t.name} url={t.avatarUrl} />
              <span className="chat-inbox-row-copy">
                <strong className="name-with-badge">
                  {peerIsCreator(t.userId) ? <CreatorBadge compact /> : null}
                  {peerIsPro(t.userId) ? <ProBadge compact /> : null}
                  {peerIsOwner(t.userId) ? <OwnerBadge compact /> : null}
                  {peerIsManager(t.userId) ? <ManagerBadge compact /> : null}
                  {peerIsEditor(t.userId) ? <EditorBadge compact /> : null}
                  <span>{t.name}</span>
                </strong>
                {t.inGameName ? <span>@{t.inGameName}</span> : null}
              </span>
            </button>
          ))}
          {filteredNewChatCandidates.length === 0 ? (
            <p className="muted chat-new-dm-empty">
              {newDmQuery.trim()
                ? 'No contacts match that search.'
                : teammates.length === 0
                  ? 'No teammates yet — invite members to your guild or roster first.'
                  : 'No contacts left to start.'}
            </p>
          ) : null}
        </div>
      </AppDialog>
    </>
  );
}
