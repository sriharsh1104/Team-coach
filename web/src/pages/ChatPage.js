import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { memo, useCallback, useEffect, useMemo, useRef, useState, } from 'react';
import * as chatApi from '../api/chat';
import { TOKEN_STORAGE_KEY, resolveMediaUrl } from '../api/client';
import * as voiceApi from '../api/voice';
import { useAuth } from '../auth/AuthContext';
import { VoiceJoinHeaderButton } from '../chat/VoiceJoinHeaderButton';
import { CHAT_EMOJIS, activeMentionQuery, filterMentionables, insertMention, splitMentionParts, } from '../lib/chatMentions';
import { ImageEditDialog } from '../media/ImageEditDialog';
import { ListSkeleton } from '../ui/ListSkeleton';
import { AppDialog } from '../ui/AppDialog';
import { CreatorBadge, ProBadge } from '../ui/GameBadge';
const SEARCH_DEBOUNCE_MS = 300;
function mergeTeammates(...lists) {
    const byId = new Map();
    for (const list of lists) {
        for (const row of list ?? []) {
            if (!row?.userId)
                continue;
            const prev = byId.get(row.userId);
            byId.set(row.userId, prev ? { ...prev, ...row } : row);
        }
    }
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}
function ContactAvatar({ name, url, }) {
    const src = url ? resolveMediaUrl(url) : null;
    const initial = (name.trim().charAt(0) || '?').toUpperCase();
    if (src) {
        return _jsx("img", { className: "chat-contact-avatar", src: src, alt: "" });
    }
    return (_jsx("span", { className: "chat-contact-avatar chat-contact-avatar--fallback", "aria-hidden": "true", children: initial }));
}
function MessageBody({ text, knownIgns, }) {
    if (!text)
        return null;
    const parts = splitMentionParts(text, knownIgns);
    return (_jsx(_Fragment, { children: parts.map((p, i) => p.type === 'mention' ? (_jsx("span", { className: "chat-mention", children: p.value }, i)) : (_jsx("span", { children: p.value }, i))) }));
}
/** "4:49 pm" — local time the message was sent/received. */
function formatMessageTime(iso) {
    if (!iso)
        return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime()))
        return '';
    const h = d.getHours();
    const minutes = String(d.getMinutes()).padStart(2, '0');
    return `${h % 12 || 12}:${minutes} ${h >= 12 ? 'pm' : 'am'}`;
}
function PollCard({ poll, onVote, }) {
    const hasVoted = poll.options.some((o) => o.votedByMe);
    const total = Math.max(1, poll.totalVotes);
    return (_jsxs("div", { className: "chat-poll", children: [_jsx("strong", { className: "chat-poll-q", children: poll.question }), poll.allowMultipleAnswers ? (_jsx("p", { className: "muted chat-poll-hint", children: "Select one or more" })) : null, _jsx("div", { className: "chat-poll-options", children: poll.options.map((opt) => {
                    const pct = hasVoted
                        ? Math.round((opt.voteCount / total) * 100)
                        : 0;
                    return (_jsxs("button", { type: "button", className: `chat-poll-opt${opt.votedByMe ? ' is-voted' : ''}`, onClick: () => onVote(opt.id), children: [hasVoted ? (_jsx("span", { className: "chat-poll-fill", style: { width: `${pct}%` }, "aria-hidden": true })) : null, _jsxs("span", { className: "chat-poll-opt-row", children: [_jsx("span", { className: "chat-poll-opt-text", children: opt.text }), hasVoted ? (_jsxs("span", { className: "chat-poll-pct", children: [pct, "%"] })) : null] })] }, opt.id));
                }) }), _jsx("p", { className: "muted chat-poll-footer", children: poll.totalVotes === 0
                    ? 'No votes yet'
                    : `${poll.totalVotes} vote${poll.totalVotes === 1 ? '' : 's'}` })] }));
}
/**
 * One chat bubble. Memoised: typing in the composer re-renders ChatPage on
 * every keystroke, and without this every message in the thread re-rendered
 * with it (visible lag in long chats).
 */
const MessageBubble = memo(function MessageBubble({ m, mine, highlighted, knownIgns, onVotePoll, }) {
    const mediaSrc = resolveMediaUrl(m.mediaUrl);
    const hasCaption = !!m.text?.trim() && !m.poll;
    const mediaOnly = !m.poll &&
        !hasCaption &&
        (m.mediaType === 'IMAGE' ||
            m.mediaType === 'VIDEO' ||
            m.mediaType === 'AUDIO');
    return (_jsxs("div", { id: `msg-${m.id}`, className: `bubble${mine ? ' mine' : ''}${mediaOnly ? ' media-only' : ''}${highlighted ? ' hit' : ''}`, children: [!mine ? (_jsxs("div", { className: "sender name-with-badge", children: [m.senderIsCreator ? _jsx(CreatorBadge, { compact: true }) : null, m.senderRole || m.senderIsOwner ? _jsx(ProBadge, { compact: true }) : null, _jsx("span", { children: m.senderName })] })) : null, m.mediaType === 'IMAGE' && mediaSrc ? (_jsx("a", { href: mediaSrc, target: "_blank", rel: "noreferrer", className: "chat-media-link", children: _jsx("img", { src: mediaSrc, alt: "", className: "chat-media" }) })) : null, m.mediaType === 'VIDEO' && mediaSrc ? (_jsx("video", { className: "chat-media", src: mediaSrc, controls: true, preload: "metadata" })) : null, m.mediaType === 'AUDIO' && mediaSrc ? (_jsx("audio", { className: "chat-audio", src: mediaSrc, controls: true, preload: "metadata" })) : null, m.poll ? (_jsx(PollCard, { poll: m.poll, onVote: onVotePoll })) : hasCaption ? (_jsx(MessageBody, { text: m.text, knownIgns: knownIgns })) : null, _jsx("div", { className: "bubble-time", children: formatMessageTime(m.createdAt) })] }));
});
export function ChatPage({ variant = 'roster' }) {
    const { user, org, guild } = useAuth();
    const canDirectVoice = !!user?.canDirectVoice;
    const [channels, setChannels] = useState([]);
    const [inboxReady, setInboxReady] = useState(false);
    const [teammates, setTeammates] = useState([]);
    const [rosterMentionables, setRosterMentionables] = useState([]);
    const [guildMentionables, setGuildMentionables] = useState([]);
    const [creatorUserIds, setCreatorUserIds] = useState(() => new Set());
    const [directVoicePeerIds, setDirectVoicePeerIds] = useState(() => new Set());
    const [activeKey, setActiveKey] = useState(null);
    /** DMs opened via New chat before the first message lands in inbox. */
    const [startedDmKeys, setStartedDmKeys] = useState(() => new Set());
    /** New-chat contact picker (mobile parity — pick a member to DM). */
    const [newChatOpen, setNewChatOpen] = useState(false);
    const [newDmQuery, setNewDmQuery] = useState('');
    const newDmSearchRef = useRef(null);
    const [messages, setMessages] = useState([]);
    const [draft, setDraft] = useState('');
    const [caret, setCaret] = useState(0);
    const [showEmoji, setShowEmoji] = useState(false);
    const [searchOpen, setSearchOpen] = useState(false);
    const [searchDraft, setSearchDraft] = useState('');
    const [searchQuery, setSearchQuery] = useState('');
    const [matchIds, setMatchIds] = useState([]);
    const [matchIndex, setMatchIndex] = useState(0);
    const [highlightId, setHighlightId] = useState(null);
    const [mentionIndex, setMentionIndex] = useState(0);
    const [showAttach, setShowAttach] = useState(false);
    const [pollOpen, setPollOpen] = useState(false);
    const [pollQuestion, setPollQuestion] = useState('');
    const [pollOptions, setPollOptions] = useState(['', '']);
    const [pollMulti, setPollMulti] = useState(false);
    const [pollBusy, setPollBusy] = useState(false);
    const [uploadPct, setUploadPct] = useState(null);
    const [uploadError, setUploadError] = useState(null);
    const [recording, setRecording] = useState(false);
    /** Image waiting in the crop/effects editor before upload. */
    const [editImage, setEditImage] = useState(null);
    const socketRef = useRef(null);
    // Per-page (not module-level) so one account's messages can never leak into
    // another session's chat after a logout/login.
    const historyCacheRef = useRef(new Map());
    const onVotePoll = useCallback((optionId) => {
        void chatApi.voteChatPoll(optionId).then((res) => {
            setMessages((prev) => prev.map((row) => row.id === res.messageId ? { ...row, poll: res.poll } : row));
        });
    }, []);
    const listRef = useRef(null);
    const inputRef = useRef(null);
    const imageInputRef = useRef(null);
    const videoInputRef = useRef(null);
    const cameraInputRef = useRef(null);
    const mediaRecorderRef = useRef(null);
    const recordChunksRef = useRef([]);
    const recordStreamRef = useRef(null);
    const messagesRef = useRef([]);
    messagesRef.current = messages;
    // Direct list opens teammate channelKeys that may not be in `channels`
    // yet (no prior messages). Synthesize a DM channel so the composer shows.
    const active = useMemo(() => {
        if (!activeKey)
            return null;
        const fromList = channels.find((c) => c.channelKey === activeKey);
        if (fromList)
            return fromList;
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
        return null;
    }, [channels, teammates, activeKey]);
    /** Same rules as mobile chat header headset. */
    const voiceTarget = useMemo(() => {
        if (!active)
            return null;
        if (active.channelKey === 'guild' ||
            active.channelKey.startsWith('guild:') ||
            variant === 'guild' ||
            // Organization Chat includes guild-only members. Team voice only
            // accepts roster seats and returns "You are not part of an org yet"
            // for everyone else, so this chat uses guild voice.
            active.channelKey === 'organization') {
            return { room: 'guild' };
        }
        if (active.channelKey === 'org' || active.type === 'ORG') {
            return { room: 'team' };
        }
        if (active.type === 'DM' &&
            active.peerUserId &&
            canDirectVoice &&
            directVoicePeerIds.has(active.peerUserId)) {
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
            if (cancelled)
                return;
            setDirectVoicePeerIds(new Set((res.peers ?? []).map((p) => p.id)));
        })
            .catch(() => {
            if (!cancelled)
                setDirectVoicePeerIds(new Set());
        });
        return () => {
            cancelled = true;
        };
    }, [canDirectVoice]);
    const groupChannels = useMemo(() => channels.filter((c) => c.type === 'ORG'), [channels]);
    const dmChannels = useMemo(() => {
        const fromInbox = channels.filter((c) => c.type === 'DM');
        const byKey = new Map(fromInbox.map((c) => [c.channelKey, c]));
        for (const key of startedDmKeys) {
            if (byKey.has(key))
                continue;
            const mate = teammates.find((t) => t.channelKey === key);
            if (!mate)
                continue;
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
    const rosterUserIds = useMemo(() => new Set(rosterMentionables.map((t) => t.userId)), [rosterMentionables]);
    const peerIsPro = (userId) => !!userId && rosterUserIds.has(userId);
    const peerIsCreator = (userId) => !!userId && creatorUserIds.has(userId);
    const newChatCandidates = useMemo(() => {
        const open = new Set(dmChannels.map((d) => d.channelKey));
        return teammates.filter((t) => !open.has(t.channelKey));
    }, [teammates, dmChannels]);
    const filteredNewChatCandidates = useMemo(() => {
        const q = newDmQuery.trim().toLowerCase();
        if (!q)
            return newChatCandidates;
        return newChatCandidates.filter((t) => {
            const name = t.name.toLowerCase();
            const ign = (t.inGameName ?? '').toLowerCase();
            const email = (t.email ?? '').toLowerCase();
            return name.includes(q) || ign.includes(q) || email.includes(q);
        });
    }, [newChatCandidates, newDmQuery]);
    const [inboxQuery, setInboxQuery] = useState('');
    const inboxQ = inboxQuery.trim().toLowerCase();
    const filteredGroupChannels = useMemo(() => {
        if (!inboxQ)
            return groupChannels;
        return groupChannels.filter((c) => c.title.toLowerCase().includes(inboxQ));
    }, [groupChannels, inboxQ]);
    const filteredDmChannels = useMemo(() => {
        if (!inboxQ)
            return dmChannels;
        return dmChannels.filter((c) => c.title.toLowerCase().includes(inboxQ));
    }, [dmChannels, inboxQ]);
    const mentionables = useMemo(() => {
        const key = activeKey ?? (variant === 'guild' ? 'guild' : 'org');
        if (key === 'guild')
            return guildMentionables;
        if (key === 'org')
            return rosterMentionables;
        // A DM's peer may be roster or guild-only — `teammates` is the union of
        // both, unlike rosterMentionables.
        return teammates.filter((m) => m.channelKey === key);
    }, [activeKey, variant, guildMentionables, rosterMentionables, teammates]);
    const knownIgns = useMemo(() => mentionables
        .map((m) => m.inGameName)
        .filter((v) => !!v), [mentionables]);
    const mentionState = useMemo(() => activeMentionQuery(draft, caret), [draft, caret]);
    const mentionSuggestions = useMemo(() => {
        if (!mentionState)
            return [];
        return filterMentionables(mentionables, mentionState.query);
    }, [mentionState, mentionables]);
    useEffect(() => {
        setMentionIndex(0);
    }, [mentionState?.query, mentionState?.start]);
    useEffect(() => {
        const applyMentions = (data) => {
            setRosterMentionables(data.rosterMentionables ?? data.mentionables ?? data.teammates ?? []);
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
            setTeammates(mergeTeammates(data.teammates, data.guildMentionables, data.rosterMentionables, data.mentionables));
            applyMentions(data);
            setCreatorUserIds(new Set(data.creatorUserIds ?? []));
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
            }
            else {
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
        if (!token)
            return;
        const socket = chatApi.connectChatSocket(token);
        socketRef.current = socket;
        return () => {
            socket.disconnect();
            if (socketRef.current === socket)
                socketRef.current = null;
        };
    }, []);
    useEffect(() => {
        if (!activeKey)
            return;
        const socket = socketRef.current;
        let cancelled = false;
        // Show what we already have for this channel straight away, then refresh.
        // (Avoids both a blank list and the previous channel's messages lingering.)
        setMessages(historyCacheRef.current.get(activeKey) ?? []);
        const markSeen = () => {
            socket?.emit('channel:join', { channelKey: activeKey });
            socket?.emit('channel:delivered', { channelKey: activeKey });
            socket?.emit('channel:read', { channelKey: activeKey });
        };
        let historyLoaded = false;
        const liveDuringFetch = [];
        const onMessage = (message) => {
            if (message.channelKey && message.channelKey !== activeKey)
                return;
            if (!historyLoaded)
                liveDuringFetch.push(message);
            setMessages((prev) => {
                if (prev.some((m) => m.id === message.id))
                    return prev;
                const next = [...prev, message];
                historyCacheRef.current.set(activeKey, next);
                return next;
            });
            void chatApi.markChatRead(activeKey).catch(() => undefined);
            socket?.emit('channel:read', { channelKey: activeKey });
        };
        const onPoll = (payload) => {
            if (payload.channelKey && payload.channelKey !== activeKey)
                return;
            if (!payload.messageId)
                return;
            setMessages((prev) => prev.map((m) => m.id === payload.messageId
                ? { ...m, poll: payload.poll ?? null }
                : m));
        };
        if (socket) {
            // Already connected → join now; otherwise (first load / reconnect) the
            // 'connect' handler does it.
            if (socket.connected)
                markSeen();
            socket.on('connect', markSeen);
            socket.on('message:new', onMessage);
            socket.on('poll:updated', onPoll);
        }
        // History and mark-read run in parallel with the socket join; mark-read
        // is fire-and-forget so it never delays the messages appearing.
        void chatApi
            .getChatHistory(activeKey)
            .catch(() => [])
            .then((history) => {
            if (cancelled)
                return;
            historyLoaded = true;
            const base = Array.isArray(history) ? history : [];
            // Keep any live message that arrived while history was in flight.
            const list = [
                ...base,
                ...liveDuringFetch.filter((m) => !base.some((h) => h.id === m.id)),
            ];
            historyCacheRef.current.set(activeKey, list);
            setMessages(list);
        });
        void chatApi.markChatRead(activeKey).catch(() => undefined);
        return () => {
            cancelled = true;
            if (socket) {
                socket.off('connect', markSeen);
                socket.off('message:new', onMessage);
                socket.off('poll:updated', onPoll);
                if (socket.connected)
                    socket.emit('channel:leave', { channelKey: activeKey });
            }
        };
    }, [activeKey]);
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
            if (cancelled)
                return;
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
        if (searchQuery)
            return;
        listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
    }, [messages?.length ?? 0, searchQuery]);
    function openChannel(channelKey) {
        setActiveKey(channelKey);
    }
    function startDirectChat(channelKey) {
        setStartedDmKeys((prev) => {
            if (prev.has(channelKey))
                return prev;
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
        if (!newChatOpen)
            return;
        const id = requestAnimationFrame(() => newDmSearchRef.current?.focus());
        return () => cancelAnimationFrame(id);
    }, [newChatOpen]);
    function syncCaret() {
        const el = inputRef.current;
        if (el)
            setCaret(el.selectionStart ?? el.value.length);
    }
    function applyDraft(next, nextCaret) {
        setDraft(next);
        setCaret(nextCaret);
        requestAnimationFrame(() => {
            const el = inputRef.current;
            if (!el)
                return;
            el.focus();
            el.setSelectionRange(nextCaret, nextCaret);
        });
    }
    function pickEmoji(emoji) {
        const el = inputRef.current;
        const start = el?.selectionStart ?? draft.length;
        const end = el?.selectionEnd ?? draft.length;
        const next = draft.slice(0, start) + emoji + draft.slice(end);
        applyDraft(next, start + emoji.length);
    }
    function pickMention(mate) {
        if (!mentionState || !mate.inGameName)
            return;
        const { text, caret: nextCaret } = insertMention(draft, caret, mentionState.start, mate.inGameName);
        applyDraft(text, nextCaret);
    }
    function onSend(e) {
        e.preventDefault();
        const text = draft.trim();
        if (!text || !socketRef.current || !activeKey || uploadPct != null)
            return;
        socketRef.current.emit('message:send', { channelKey: activeKey, text });
        setDraft('');
        setCaret(0);
        setShowEmoji(false);
        setShowAttach(false);
    }
    async function sendMediaFile(file) {
        if (!socketRef.current || !activeKey || uploadPct != null)
            return;
        setUploadError(null);
        setShowAttach(false);
        setShowEmoji(false);
        setUploadPct(0);
        const caption = draft.trim();
        try {
            const uploaded = await chatApi.uploadChatMedia(file, {
                onProgress: setUploadPct,
            });
            socketRef.current.emit('message:send', {
                channelKey: activeKey,
                text: caption || undefined,
                mediaUrl: uploaded.mediaUrl,
                mediaType: uploaded.mediaType,
            });
            if (caption) {
                setDraft('');
                setCaret(0);
            }
        }
        catch (err) {
            const msg = err
                ?.response?.data?.message;
            setUploadError(Array.isArray(msg)
                ? msg.join(', ')
                : typeof msg === 'string'
                    ? msg
                    : err?.message || 'Could not upload media');
        }
        finally {
            setUploadPct(null);
        }
    }
    function onPickedFiles(files) {
        const file = files?.[0];
        if (!file)
            return;
        if (file.type.startsWith('image/')) {
            setEditImage(file);
            setShowAttach(false);
            return;
        }
        void sendMediaFile(file);
    }
    async function startVoiceNote() {
        if (recording || uploadPct != null)
            return;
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
                if (e.data.size > 0)
                    recordChunksRef.current.push(e.data);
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
        }
        catch {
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
    function onComposerKeyDown(e) {
        if (mentionSuggestions.length === 0)
            return;
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setMentionIndex((i) => (i + 1) % mentionSuggestions.length);
            return;
        }
        if (e.key === 'ArrowUp') {
            e.preventDefault();
            setMentionIndex((i) => (i - 1 + mentionSuggestions.length) % mentionSuggestions.length);
            return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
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
    function goMatch(delta) {
        if (matchIds.length === 0)
            return;
        const next = ((matchIndex + delta) % matchIds.length + matchIds.length) %
            matchIds.length;
        setMatchIndex(next);
        const id = matchIds[next];
        setHighlightId(id);
        document
            .getElementById(`msg-${id}`)
            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: variant === 'guild'
                                ? (guild?.name ?? 'Guild Chat')
                                : (org?.name ?? 'Team Chat') }), _jsx("p", { children: variant === 'guild' ? 'Guild chat' : 'Team chat' })] }) }), _jsx("div", { className: "content flush chat-page", children: _jsxs("div", { className: `chat-layout${activeKey ? ' chat-layout--thread' : ' chat-layout--inbox'}`, children: [_jsxs("div", { className: "chat-inbox", children: [_jsxs("div", { className: "chat-inbox-head", children: [_jsx("h2", { className: "chat-inbox-section chat-inbox-section-first", children: "Chats" }), _jsx("button", { type: "button", className: "chat-new-chat-btn", onClick: () => {
                                                setNewDmQuery('');
                                                setNewChatOpen(true);
                                            }, children: "New chat" })] }), _jsxs("label", { className: "chat-inbox-search", children: [_jsx("span", { className: "sr-only", children: "Search chats" }), _jsx("input", { type: "search", value: inboxQuery, onChange: (e) => setInboxQuery(e.target.value), placeholder: "Search by name or email", autoCorrect: "off", autoCapitalize: "none", spellCheck: false })] }), !inboxReady ? (_jsx(ListSkeleton, { rows: 7 })) : (_jsxs(_Fragment, { children: [_jsx("h2", { className: "chat-inbox-section", children: "Group chats" }), _jsxs("div", { className: "list", children: [filteredGroupChannels.map((ch) => (_jsxs("button", { type: "button", className: `list-row${activeKey === ch.channelKey ? ' is-active' : ''}`, onClick: () => openChannel(ch.channelKey), children: [_jsx(ContactAvatar, { name: ch.title, url: ch.peerAvatarUrl }), _jsxs("div", { className: "chat-inbox-row-copy", children: [_jsx("strong", { children: ch.title }), _jsx("span", { children: [
                                                                        ch.memberCount != null
                                                                            ? `${ch.memberCount} members`
                                                                            : null,
                                                                        ch.lastPreview ?? 'No messages yet',
                                                                    ]
                                                                        .filter(Boolean)
                                                                        .join(' · ') })] }), ch.unreadCount > 0 ? (_jsx("span", { className: "badge", children: ch.unreadCount })) : null] }, ch.channelKey))), filteredGroupChannels.length === 0 ? (_jsx("p", { className: "muted chat-direct-hint", children: inboxQ ? 'No matching group chats.' : 'No group chats.' })) : null] }), _jsx("h2", { className: "chat-inbox-section", children: "Direct messages" }), _jsxs("div", { className: "list", children: [filteredDmChannels.map((ch) => (_jsxs("button", { type: "button", className: `list-row${activeKey === ch.channelKey ? ' is-active' : ''}`, onClick: () => openChannel(ch.channelKey), children: [_jsx(ContactAvatar, { name: ch.title, url: ch.peerAvatarUrl }), _jsxs("div", { className: "chat-inbox-row-copy", children: [_jsxs("strong", { className: "name-with-badge", children: [peerIsCreator(ch.peerUserId) ? (_jsx(CreatorBadge, { compact: true })) : null, peerIsPro(ch.peerUserId) ? _jsx(ProBadge, { compact: true }) : null, _jsx("span", { children: ch.title })] }), _jsx("span", { children: ch.lastPreview ?? 'No messages yet' })] }), ch.unreadCount > 0 ? (_jsx("span", { className: "badge", children: ch.unreadCount })) : null] }, ch.channelKey))), filteredDmChannels.length === 0 &&
                                                    newChatCandidates.length === 0 ? (_jsx("p", { className: "muted", children: teammates.length === 0
                                                        ? 'No teammates yet.'
                                                        : inboxQ
                                                            ? 'No matches.'
                                                            : 'Tap New chat to message someone.' })) : null, filteredDmChannels.length === 0 &&
                                                    newChatCandidates.length > 0 &&
                                                    !inboxQ ? (_jsx("p", { className: "muted chat-direct-hint", children: "Chats with messages show up here." })) : null] })] }))] }), _jsx("div", { className: "chat-thread", children: !activeKey || !active ? (_jsx("div", { className: "content", children: _jsx("p", { className: "muted", children: "Select a chat to start messaging." }) })) : (_jsxs(_Fragment, { children: [_jsxs("div", { className: "chat-thread-header", children: [_jsx("button", { type: "button", className: "btn btn-icon", onClick: () => setActiveKey(null), "aria-label": "Back", children: "\u2190" }), _jsxs("h2", { className: "name-with-badge", children: [active.type === 'DM' && peerIsCreator(active.peerUserId) ? (_jsx(CreatorBadge, { compact: true })) : null, active.type === 'DM' && peerIsPro(active.peerUserId) ? (_jsx(ProBadge, { compact: true })) : null, _jsx("span", { children: active.title })] }), voiceTarget ? (_jsx(VoiceJoinHeaderButton, { room: voiceTarget.room, peerId: voiceTarget.peerId, peerName: voiceTarget.peerName })) : null, _jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => setSearchOpen((v) => !v), "aria-label": "Search chat", children: "\u2315" })] }), searchOpen ? (_jsxs("div", { className: "search-inline", children: [_jsx("input", { value: searchDraft, onChange: (e) => setSearchDraft(e.target.value), placeholder: "Search in chat", "aria-label": "Search in chat" }), _jsx("span", { children: searchQuery
                                                    ? matchIds.length
                                                        ? `${matchIndex + 1}/${matchIds.length}`
                                                        : '0'
                                                    : '' }), _jsx("button", { type: "button", className: "btn btn-icon", onClick: () => goMatch(-1), disabled: matchIds.length < 2, children: "\u2191" }), _jsx("button", { type: "button", className: "btn btn-icon", onClick: () => goMatch(1), disabled: matchIds.length < 2, children: "\u2193" })] })) : null, _jsxs("div", { className: "messages", ref: listRef, children: [_jsx("div", { className: "chat-thread-watermark", "aria-hidden": "true", children: _jsx("img", { src: "/sacred-logo-512.png", alt: "" }) }), messages.map((m) => (_jsx(MessageBubble, { m: m, mine: m.senderId === user?.id, highlighted: highlightId === m.id, knownIgns: knownIgns, onVotePoll: onVotePoll }, m.id)))] }), showAttach ? (_jsxs("div", { className: "chat-attach-menu", role: "menu", "aria-label": "Attach", children: [_jsxs("button", { type: "button", role: "menuitem", className: "chat-attach-item", onClick: () => imageInputRef.current?.click(), disabled: uploadPct != null || recording, children: [_jsx("span", { className: "chat-attach-glyph", "aria-hidden": true, children: "\uD83D\uDDBC" }), "Gallery"] }), _jsxs("button", { type: "button", role: "menuitem", className: "chat-attach-item", onClick: () => videoInputRef.current?.click(), disabled: uploadPct != null || recording, children: [_jsx("span", { className: "chat-attach-glyph", "aria-hidden": true, children: "\uD83C\uDFAC" }), "Video"] }), _jsxs("button", { type: "button", role: "menuitem", className: "chat-attach-item", onClick: () => cameraInputRef.current?.click(), disabled: uploadPct != null || recording, children: [_jsx("span", { className: "chat-attach-glyph", "aria-hidden": true, children: "\uD83D\uDCF7" }), "Camera"] }), _jsxs("button", { type: "button", role: "menuitem", className: "chat-attach-item", onClick: () => recording ? stopVoiceNote() : void startVoiceNote(), disabled: uploadPct != null, children: [_jsx("span", { className: "chat-attach-glyph", "aria-hidden": true, children: "\uD83C\uDF99" }), recording ? 'Stop voice' : 'Voice note'] }), _jsxs("button", { type: "button", role: "menuitem", className: "chat-attach-item", onClick: () => {
                                                    setShowAttach(false);
                                                    setPollOpen(true);
                                                }, disabled: uploadPct != null || recording, children: [_jsx("span", { className: "chat-attach-glyph", "aria-hidden": true, children: "\uD83D\uDCCA" }), "Poll"] })] })) : null, pollOpen ? (_jsxs("div", { className: "chat-poll-composer", role: "dialog", "aria-label": "Create poll", children: [_jsx("strong", { children: "Create poll" }), _jsx("input", { className: "input", value: pollQuestion, onChange: (e) => setPollQuestion(e.target.value), placeholder: "Ask a question", maxLength: 200 }), pollOptions.map((opt, i) => (_jsxs("div", { className: "chat-poll-composer-row", children: [_jsx("input", { className: "input", value: opt, onChange: (e) => {
                                                            const next = [...pollOptions];
                                                            next[i] = e.target.value;
                                                            setPollOptions(next);
                                                        }, placeholder: `Option ${i + 1}`, maxLength: 100 }), pollOptions.length > 2 ? (_jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => setPollOptions(pollOptions.filter((_, idx) => idx !== i)), children: "Remove" })) : null] }, `po-${i}`))), pollOptions.length < 12 ? (_jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => setPollOptions([...pollOptions, '']), children: "Add option" })) : null, _jsxs("label", { className: "chat-poll-multi", children: [_jsx("input", { type: "checkbox", checked: pollMulti, onChange: (e) => setPollMulti(e.target.checked) }), "Allow multiple answers"] }), _jsxs("div", { className: "chat-poll-composer-actions", children: [_jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => {
                                                            setPollOpen(false);
                                                            setPollQuestion('');
                                                            setPollOptions(['', '']);
                                                            setPollMulti(false);
                                                        }, children: "Cancel" }), _jsx("button", { type: "button", className: "btn", disabled: pollBusy ||
                                                            !pollQuestion.trim() ||
                                                            pollOptions.map((o) => o.trim()).filter(Boolean)
                                                                .length < 2, onClick: () => {
                                                            if (!activeKey)
                                                                return;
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
                                                                setMessages((prev) => prev.some((m) => m.id === res.message.id)
                                                                    ? prev
                                                                    : [...prev, res.message]);
                                                                setPollOpen(false);
                                                                setPollQuestion('');
                                                                setPollOptions(['', '']);
                                                                setPollMulti(false);
                                                            })
                                                                .finally(() => setPollBusy(false));
                                                        }, children: pollBusy ? 'Sending…' : 'Send poll' })] })] })) : null, showEmoji ? (_jsxs("div", { className: "emoji-bar", role: "listbox", "aria-label": "Emoji", children: [CHAT_EMOJIS.map((emoji) => (_jsx("button", { type: "button", className: "emoji-bar-btn", onClick: () => pickEmoji(emoji), children: emoji }, emoji))), _jsx("span", { className: "emoji-bar-hint muted", children: "Or type / paste any emoji" })] })) : null, mentionSuggestions.length > 0 ? (_jsx("div", { className: "mention-menu", role: "listbox", "aria-label": "Mention", children: mentionSuggestions.map((mate, i) => (_jsxs("button", { type: "button", className: `mention-option${i === mentionIndex ? ' active' : ''}`, onMouseDown: (e) => {
                                                e.preventDefault();
                                                pickMention(mate);
                                            }, children: [_jsxs("strong", { children: ["@", mate.inGameName] }), _jsx("span", { children: mate.name })] }, mate.userId))) })) : null, uploadPct != null ? (_jsxs("div", { className: "chat-upload-status", role: "status", children: ["Uploading\u2026 ", Math.round(uploadPct * 100), "%", _jsx("progress", { className: "chat-upload-progress", max: 100, value: Math.round(uploadPct * 100) })] })) : null, recording ? (_jsxs("div", { className: "chat-upload-status recording", role: "status", children: ["Recording voice note\u2026", _jsx("button", { type: "button", className: "btn btn-ghost", onClick: stopVoiceNote, children: "Stop & send" })] })) : null, uploadError ? (_jsx("p", { className: "error chat-upload-error", children: uploadError })) : null, _jsx("input", { ref: imageInputRef, type: "file", accept: "image/*", hidden: true, onChange: (e) => {
                                            onPickedFiles(e.target.files);
                                            e.target.value = '';
                                        } }), _jsx("input", { ref: videoInputRef, type: "file", accept: "video/*", hidden: true, onChange: (e) => {
                                            onPickedFiles(e.target.files);
                                            e.target.value = '';
                                        } }), _jsx("input", { ref: cameraInputRef, type: "file", accept: "image/*", capture: "environment", hidden: true, onChange: (e) => {
                                            onPickedFiles(e.target.files);
                                            e.target.value = '';
                                        } }), _jsxs("form", { className: "composer", onSubmit: onSend, children: [_jsx("button", { type: "button", className: "btn btn-icon composer-attach-toggle", onClick: () => {
                                                    setShowAttach((v) => !v);
                                                    setShowEmoji(false);
                                                }, "aria-label": "Attach", "aria-pressed": showAttach, disabled: uploadPct != null, children: "+" }), _jsx("button", { type: "button", className: "btn btn-icon composer-emoji-toggle", onClick: () => {
                                                    setShowEmoji((v) => !v);
                                                    setShowAttach(false);
                                                }, "aria-label": "Emoji", "aria-pressed": showEmoji, children: "\uD83D\uDE0A" }), _jsx("input", { ref: inputRef, value: draft, onChange: (e) => {
                                                    setDraft(e.target.value);
                                                    setCaret(e.target.selectionStart ?? e.target.value.length);
                                                }, onClick: syncCaret, onKeyUp: syncCaret, onSelect: syncCaret, onKeyDown: onComposerKeyDown, placeholder: recording
                                                    ? 'Recording…'
                                                    : 'Message… caption optional with media', "aria-label": "Message", disabled: recording }), _jsx("button", { className: "btn btn-primary", type: "submit", disabled: !draft.trim() || uploadPct != null || recording, children: "Send" })] })] })) })] }) }), editImage ? (_jsx(ImageEditDialog, { file: editImage, doneLabel: "Send", onCancel: () => setEditImage(null), onDone: (next) => {
                    setEditImage(null);
                    void sendMediaFile(next);
                } })) : null, _jsxs(AppDialog, { open: newChatOpen, title: "New chat", onClose: () => {
                    setNewChatOpen(false);
                    setNewDmQuery('');
                }, children: [_jsx("p", { className: "chat-new-dm-hint", children: "Choose a contact to start messaging" }), _jsx("input", { ref: newDmSearchRef, type: "search", className: "chat-new-dm-search", value: newDmQuery, onChange: (e) => setNewDmQuery(e.target.value), placeholder: "Search by name or email", "aria-label": "Search contacts", autoCorrect: "off", autoCapitalize: "none", spellCheck: false, enterKeyHint: "search" }), _jsxs("div", { className: "chat-new-dm-list", role: "listbox", "aria-label": "Contacts", children: [filteredNewChatCandidates.map((t) => (_jsxs("button", { type: "button", role: "option", className: "chat-new-dm-contact", onClick: () => startDirectChat(t.channelKey), children: [_jsx(ContactAvatar, { name: t.name, url: t.avatarUrl }), _jsxs("span", { className: "chat-inbox-row-copy", children: [_jsxs("strong", { className: "name-with-badge", children: [peerIsCreator(t.userId) ? _jsx(CreatorBadge, { compact: true }) : null, peerIsPro(t.userId) ? _jsx(ProBadge, { compact: true }) : null, _jsx("span", { children: t.name })] }), t.inGameName ? _jsxs("span", { children: ["@", t.inGameName] }) : null] })] }, t.userId))), filteredNewChatCandidates.length === 0 ? (_jsx("p", { className: "muted chat-new-dm-empty", children: newDmQuery.trim()
                                    ? 'No contacts match that search.'
                                    : teammates.length === 0
                                        ? 'No teammates yet — invite members to your guild or roster first.'
                                        : 'No contacts left to start.' })) : null] })] })] }));
}
